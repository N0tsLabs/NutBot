import { api } from './api.js';

// 为了让首句尽快出声：首段超过 32 字时优先在第一个句末标点切分，后续按 180~1200 字切段。
export function speechParts(text) {
  const parts = [];
  let rest = String(text || '').trim();
  if (!rest) return parts;

  if (rest.length > 32) {
    const firstEnd = rest.slice(0, 90).search(/[。！？.!?；;\n]/);
    if (firstEnd >= 6) {
      parts.push(rest.slice(0, firstEnd + 1).trim());
      rest = rest.slice(firstEnd + 1).trim();
    }
  }

  while (rest.length > 1200) {
    const end = rest.slice(0, 1200).search(/[。！？.!?；;\n][^。！？.!?；;\n]*$/);
    let cut = end >= 600 ? end + 1 : 1200;
    if (/[\uD800-\uDBFF]/.test(rest[cut - 1])) cut--;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.trim()) parts.push(rest);
  return parts;
}

// 每次打断都使旧队列失效，包括还在合成、尚未交给播放器的音频。
export function createVoicePlayback(clientId, config, warn) {
  let batch = new AbortController();
  let queue = Promise.resolve();
  let warmKey = '';
  let warmAudio;

  const synthesize = async (text, local, signal, { fastAck = false } = {}) => {
    const attempt = () => api('/api/voice/tts', {
      method: 'POST', binary: true, signal, timeoutMs: local ? 3000 : (fastAck ? 1800 : 9000),
      body: { text, local, voice: config.edgeVoice, rate: config.edgeRate },
    }).catch(() => null);

    const retries = local || fastAck ? 1 : 3;
    for (let i = 0; i < retries; i += 1) {
      if (signal?.aborted) return null;
      const blob = await attempt();
      if (blob) return blob;
      if (i + 1 < retries) {
        await new Promise((r) => setTimeout(r, 220 * (i + 1)));
      }
    }
    return null;
  };

  function warm() {
    if (!config.enabled || !config.wakeReply || !config.consoleOpen) return;
    const useSystem = config.ttsProvider === 'system';
    // 预热唤醒应答（「在的」）也使用你选中的神经音色，既零延迟又不再变机械音
    const key = [config.wakeReply, config.ttsProvider, config.edgeVoice, config.edgeRate].join('|');
    if (key === warmKey) return;
    warmKey = key;
    warmAudio = synthesize(config.wakeReply, useSystem).then((blob) => {
      if (!blob && key === warmKey) warmKey = '';
      return blob;
    });
  }

  function play(blob, text, signal) {
    return new Promise((resolve, reject) => {
      const url = blob && URL.createObjectURL(blob);
      const player = url ? new Audio(url) : new SpeechSynthesisUtterance(text);
      const timer = setTimeout(() => finish(false), Math.max(8000, text.length * 650));
      let finished = false;
      function finish(ok) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        player.onended = player.onend = player.onerror = null;
        if (url) {
          player.pause();
          URL.revokeObjectURL(url);
        } else if (!ok) window.speechSynthesis.cancel();
        if (ok || signal.aborted) resolve();
        else reject(new Error('无法播放语音，请检查音频输出或点击中控台允许播放'));
      }
      const cancel = () => finish(false);
      signal.addEventListener('abort', cancel, { once: true });
      player.onerror = cancel;
      if (url) {
        player.onended = () => finish(true);
        player.play().catch(cancel);
      } else {
        player.lang = 'zh-CN';
        player.onend = () => finish(true);
        window.speechSynthesis.speak(player);
      }
    });
  }

  function stop() {
    batch.abort();
    batch = new AbortController();
    queue = Promise.resolve();
  }

  function receive(event) {
    if (event.type === 'voice.stop') return stop();
    if (!event.consoleOpen || (event.clientId && event.clientId !== clientId)) return;
    const { speechId, text, ack } = event;
    const { signal } = batch;
    // 唤醒应答不再强制降级 local=true，统一遵循用户选中的 ttsProvider（默认 Edge 神经语音）
    const local = Boolean(config.ttsProvider === 'system' || (event.local && !ack));
    const parts = speechParts(text);
    const load = (part) => ack && warmKey && part === config.wakeReply
      ? warmAudio : synthesize(part, local, signal, { fastAck: Boolean(ack) });
    const prefetchedFirst = parts.length ? load(parts[0]) : null;
    queue = queue.then(async () => {
      if (signal.aborted || !parts.length) return;
      try {
        let audio = prefetchedFirst;
        for (const [i, part] of parts.entries()) {
          const blob = await audio;
          if (signal.aborted) return;
          if (i + 1 < parts.length) audio = load(parts[i + 1]);
          if (blob) {
            try { await play(blob, part, signal); continue; }
            catch { /* 浏览器语音兜底 */ }
          }
          if (signal.aborted) return;
          await play(null, part, signal);
        }
      } catch (err) {
        if (!signal.aborted) warn(err.message);
      } finally {
        if (!signal.aborted) {
          await api('/api/voice/spoken', { method: 'POST', body: { speechId }, timeoutMs: 3000 })
            .catch(() => warn('播放结束，但未能确认语音状态'));
        }
      }
    });
  }

  return { warm, receive, stop };
}
