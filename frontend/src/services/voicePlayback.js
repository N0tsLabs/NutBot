import { api } from './api.js';

// 单次合成上限为 1200 个 UTF-16 码元。优先在标点处换段，完整播完才回执。
export function speechParts(text) {
  const parts = [];
  while (text.length > 1200) {
    const end = text.slice(0, 1200).search(/[。！？.!?；;\n][^。！？.!?；;\n]*$/);
    let cut = end >= 600 ? end + 1 : 1200;
    if (/[\uD800-\uDBFF]/.test(text[cut - 1])) cut--;
    parts.push(text.slice(0, cut));
    text = text.slice(cut);
  }
  if (text.trim()) parts.push(text);
  return parts;
}

// 每次打断都使旧队列失效，包括还在合成、尚未交给播放器的音频。
export function createVoicePlayback(clientId, config, warn) {
  let batch = new AbortController();
  let queue = Promise.resolve();
  let warmKey = '';
  let warmAudio;

  const synthesize = async (text, local, signal) => {
    const attempt = () => api('/api/voice/tts', {
      method: 'POST', binary: true, signal, timeoutMs: local ? 3500 : 10000,
      body: { text, local, voice: config.edgeVoice, rate: config.edgeRate },
    }).catch(() => null);
    const first = await attempt();
    if (first || local || signal?.aborted) return first;
    return attempt();
  };

  function warm() {
    if (!config.enabled || !config.wakeReply || !config.consoleOpen) return;
    const key = [config.wakeReply, config.edgeRate].join('|');
    if (key === warmKey) return;
    warmKey = key;
    warmAudio = synthesize(config.wakeReply, true).then((blob) => {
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
    const local = Boolean(ack || event.local || config.ttsProvider === 'system');
    const parts = speechParts(text);
    const load = (part) => ack && warmKey && part === config.wakeReply
      ? warmAudio : synthesize(part, local, signal);
    // 立即并行预合成首段：流式回复的下一句在前一句播放期间即已完成合成，消除句间卡顿。
    const prefetchedFirst = parts.length ? load(parts[0]) : null;
    queue = queue.then(async () => {
      if (signal.aborted || !parts.length) return;
      try {
        let audio = prefetchedFirst;
        for (const [i, part] of parts.entries()) {
          const blob = await audio;
          if (signal.aborted) return;
          // 只预取下一段，打断后不再合成后面的长回答。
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
