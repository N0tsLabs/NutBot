import { api } from './api.js';

/**
 * 浏览器端 WebRTC AEC3 + 多档降噪（off / standard / high）麦克风采集器。
 *
 * 在 Electron 中控台内使用 Chromium 的 WebRTC APM 采集音频，自动抵消本软件播出的
 * TTS 回复与唤醒应答，按降噪等级叠加高通/带通滤波与自适应底噪门限，
 * 降采样为 16kHz s16le PCM 后以 base64 JSON 送给本地 sherpa-onnx，
 * 同时通过 onSpectrum 回调提供 32 频段实时音频能量给中控台频谱条。
 */
export function createAecMicCapture({ onSpectrum, noiseLevel = 'standard' } = {}) {
  let stream = null;
  let ctx = null;
  let source = null;
  let highpass = null;
  let lowpass = null;
  let analyser = null;
  let processor = null;
  let rafId = 0;
  let active = false;
  let sending = false;
  let pendingChunks = [];
  let currentLevel = normalizeLevel(noiseLevel);
  let noiseFloor = 0.0035;
  let gateGain = 1;

  function normalizeLevel(level) {
    return ['off', 'standard', 'high'].includes(level) ? level : 'standard';
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  function applyNoiseGate(float32) {
    if (currentLevel === 'off') return float32;
    let sumSq = 0;
    for (let i = 0; i < float32.length; i += 1) {
      sumSq += float32[i] * float32[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, float32.length));
    if (currentLevel === 'high') {
      // 自适应底噪跟踪：环境安静时缓慢收敛底噪基准，低于门限时平滑衰减
      const alpha = rms < noiseFloor ? 0.08 : 0.012;
      noiseFloor = Math.max(0.002, Math.min(0.035, noiseFloor * (1 - alpha) + rms * alpha));
      const threshold = Math.max(0.0075, noiseFloor * 1.85);
      const targetGain = rms >= threshold ? 1 : Math.max(0.08, (rms / threshold) * 0.55);
      gateGain = gateGain * 0.65 + targetGain * 0.35;
    } else {
      // standard：轻量门限，压掉空调/风扇持续底噪但绝不吞唤醒词首字轻音
      const threshold = 0.0025;
      const targetGain = rms >= threshold ? 1 : Math.max(0.45, rms / threshold);
      gateGain = gateGain * 0.7 + targetGain * 0.3;
    }
    if (gateGain >= 0.995) return float32;
    const out = new Float32Array(float32.length);
    for (let i = 0; i < float32.length; i += 1) {
      out[i] = float32[i] * gateGain;
    }
    return out;
  }

  function downsampleTo16k(float32, inputRate) {
    const gated = applyNoiseGate(float32);
    if (inputRate === 16000) {
      const out = new Int16Array(gated.length);
      for (let i = 0; i < gated.length; i += 1) {
        const s = Math.max(-1, Math.min(1, gated[i]));
        out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
      }
      return out;
    }
    const ratio = inputRate / 16000;
    const newLen = Math.floor(gated.length / ratio);
    const out = new Int16Array(newLen);
    for (let i = 0; i < newLen; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(gated.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j += 1) {
        sum += gated[j];
        count += 1;
      }
      const s = Math.max(-1, Math.min(1, count ? sum / count : 0));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }

  async function flush() {
    if (sending || !active || !pendingChunks.length) return;
    sending = true;
    try {
      while (active && pendingChunks.length) {
        const batch = pendingChunks;
        pendingChunks = [];
        let totalBytes = 0;
        for (const chunk of batch) totalBytes += chunk.byteLength;
        const merged = new Uint8Array(totalBytes);
        let offset = 0;
        for (const chunk of batch) {
          merged.set(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength), offset);
          offset += chunk.byteLength;
        }
        await api('/api/voice/pcm', {
          method: 'POST',
          body: { pcm: bytesToBase64(merged) },
          timeoutMs: 2500,
        }).catch(() => {});
      }
    } finally {
      sending = false;
    }
  }

  function pumpSpectrum() {
    if (!active || !analyser) return;
    const freq = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(freq);
    const bins = new Array(32);
    const usable = Math.min(freq.length, 64);
    const step = Math.max(1, Math.floor(usable / 32));
    for (let i = 0; i < 32; i += 1) {
      let sum = 0;
      for (let j = 0; j < step; j += 1) sum += freq[Math.min(freq.length - 1, i * step + j)] || 0;
      bins[i] = Math.min(1, (sum / step) / 215);
    }
    onSpectrum?.(bins);
    rafId = requestAnimationFrame(pumpSpectrum);
  }

  async function start(levelOverride) {
    if (levelOverride !== undefined) currentLevel = normalizeLevel(levelOverride);
    if (active) return true;
    if (!navigator?.mediaDevices?.getUserMedia) return false;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: currentLevel !== 'off',
          autoGainControl: currentLevel !== 'off',
          channelCount: 1,
        },
        video: false,
      });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
      source = ctx.createMediaStreamSource(stream);
      let chain = source;

      if (currentLevel !== 'off') {
        highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = currentLevel === 'high' ? 120 : 85;
        highpass.Q.value = 0.707;
        chain.connect(highpass);
        chain = highpass;
      }
      if (currentLevel === 'high') {
        lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 6800;
        lowpass.Q.value = 0.707;
        chain.connect(lowpass);
        chain = lowpass;
      }

      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.76;
      processor = ctx.createScriptProcessor(2048, 1, 1);
      active = true;
      noiseFloor = 0.0035;
      gateGain = 1;

      processor.onaudioprocess = (event) => {
        if (!active) return;
        const input = event.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16k(input, ctx.sampleRate);
        if (!pcm16.length) return;
        pendingChunks.push(pcm16);
        if (pendingChunks.length > 25) pendingChunks.shift();
        void flush();
      };
      chain.connect(analyser);
      analyser.connect(processor);
      // 静音输出节点避免浏览器把麦音直通回扬声器
      const mute = ctx.createGain();
      mute.gain.value = 0;
      processor.connect(mute);
      mute.connect(ctx.destination);
      if (onSpectrum) rafId = requestAnimationFrame(pumpSpectrum);
      return true;
    } catch {
      stop();
      return false;
    }
  }

  function stop() {
    active = false;
    pendingChunks = [];
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    try { processor?.disconnect(); } catch { /* ignore */ }
    try { analyser?.disconnect(); } catch { /* ignore */ }
    try { lowpass?.disconnect(); } catch { /* ignore */ }
    try { highpass?.disconnect(); } catch { /* ignore */ }
    try { source?.disconnect(); } catch { /* ignore */ }
    try { ctx?.close(); } catch { /* ignore */ }
    try { stream?.getTracks?.().forEach((t) => t.stop()); } catch { /* ignore */ }
    processor = null;
    analyser = null;
    lowpass = null;
    highpass = null;
    source = null;
    ctx = null;
    stream = null;
  }

  async function setNoiseLevel(level) {
    const next = normalizeLevel(level);
    if (next === currentLevel) return;
    currentLevel = next;
    if (active) {
      stop();
      await start(next);
    }
  }

  return { start, stop, setNoiseLevel, isActive: () => active };
}
