/**
 * 中控台语音的重型识别后台线程。
 *
 * KWS 热词留在 sherpa-listen.mjs 的主线程：只用 3.3M 小模型，先初始化、先听。
 * 这个线程负责流式预览、Silero VAD 和 Paraformer 整句识别；加载慢、解码重，都不能
 * 阻塞关键词命中。两个线程共享同一个 PCM 流（主线程 transfer 过来），不再重复采麦。
 *
 * 输出事件由主线程写回原 JSON-lines 协议；本线程从不写 stdout。
 */
import { parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const sampleRate = 16000;
const mode = workerData?.mode === 'ptt' ? 'ptt' : 'wake';
const streamDir = workerData?.streamDir || '';
const offlineDir = workerData?.offlineDir || '';
const vadModel = workerData?.vadModel || '';
const speakerModel = workerData?.speakerModel || '';
const speakerThreshold = Number(process.env.N0TS_SPEAKER_THRESHOLD) || 0.42;
const SPEAKER_LOCK_MS = 120_000;
const debugDir = String(workerData?.voiceDebugDir || '');
const SPECTRUM_BINS = 32;
const SPECTRUM_REFRESH_MS = 100;
const LEVEL_REFRESH_MS = 200;
const HISTORY_SECONDS = 35;

let streamRecognizer = null;
let streamSession = null;
let offlineRecognizer = null;
let vad = null;
let speakerExtractor = null;
let wakeSpeakerEmbedding = null;
let wakeSpeakerAt = 0;
let sherpaModule = null;
let ready = false;
let closing = false;
let finishing = false;
const pendingAudio = [];
let vadBuffer = new Float32Array(0);
let lastPartial = '';
let lastPartialSample = -Infinity;
let levelAt = 0;
let spectrumAt = 0;
const historyChunks = [];
let totalSamples = 0;
const spectrumTables = new Map();

function send(payload) {
  try {
    parentPort?.postMessage(payload);
  } catch {
    /* 主线程已退出 */
  }
}

/** 每个窗长只算一次 Hann 窗和正余弦表，避免在实时音频回调里做几十万次三角函数。 */
function spectrumTable(size) {
  if (spectrumTables.has(size)) return spectrumTables.get(size);
  const window = new Float64Array(size);
  for (let n = 0; n < size; n += 1) window[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (size - 1));
  const cos = [];
  const sin = [];
  for (let k = 1; k <= SPECTRUM_BINS; k += 1) {
    const c = new Float64Array(size);
    const s = new Float64Array(size);
    for (let n = 0; n < size; n += 1) {
      const angle = (2 * Math.PI * k * n) / size;
      c[n] = Math.cos(angle);
      s[n] = Math.sin(angle);
    }
    cos.push(c);
    sin.push(s);
  }
  const table = { window, cos, sin };
  if (spectrumTables.size >= 8) spectrumTables.clear();
  spectrumTables.set(size, table);
  return table;
}

function emitLevel(samples) {
  const now = Date.now();
  if (now - levelAt < LEVEL_REFRESH_MS) return;
  levelAt = now;
  let sum = 0;
  let peak = 0;
  let dc = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const value = samples[i];
    sum += value * value;
    const absolute = Math.abs(value);
    if (absolute > peak) peak = absolute;
    dc += value;
  }
  const count = Math.max(1, samples.length);
  send({ type: 'level', rms: Math.sqrt(sum / count), peak, dc: dc / count });
}

function emitSpectrum(samples) {
  const now = Date.now();
  if (now - spectrumAt < SPECTRUM_REFRESH_MS) return;
  spectrumAt = now;
  const size = Math.min(512, samples.length);
  if (size < 64) return;
  const frame = samples.subarray(samples.length - size);
  const table = spectrumTable(size);
  const bins = new Array(SPECTRUM_BINS);
  for (let k = 0; k < SPECTRUM_BINS; k += 1) {
    let re = 0;
    let im = 0;
    const cos = table.cos[k];
    const sin = table.sin[k];
    for (let n = 0; n < size; n += 1) {
      const value = frame[n] * table.window[n];
      re += value * cos[n];
      im -= value * sin[n];
    }
    const magnitude = Math.sqrt(re * re + im * im) / (size / 2);
    const db = 20 * Math.log10(Math.max(1e-6, magnitude));
    bins[k] = Math.max(0, Math.min(1, (db + 60) / 60));
  }
  send({ type: 'spectrum', bins });
}

function cleanText(text) {
  return String(text || '')
    .replace(/<\|[^|]*\|>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeOffline(samples) {
  const session = offlineRecognizer.createStream();
  session.acceptWaveform({ samples, sampleRate });
  offlineRecognizer.decode(session);
  return cleanText(offlineRecognizer.getResult(session).text);
}

function extractSpeakerEmbedding(samples) {
  if (!speakerExtractor || !samples || samples.length < sampleRate * 0.35) return null;
  try {
    const stream = speakerExtractor.createStream();
    stream.acceptWaveform({ samples, sampleRate });
    stream.inputFinished();
    if (!speakerExtractor.isReady(stream)) return null;
    const emb = speakerExtractor.compute(stream);
    return emb && emb.length ? emb : null;
  } catch {
    return null;
  }
}

function speakerCosine(a, b) {
  if (!a || !b || a.length !== b.length) return 1;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 1e-8 ? dot / denom : 0;
}

function lockWakeSpeaker() {
  if (!speakerExtractor || totalSamples < sampleRate * 0.4) return;
  const span = Math.round(1.1 * sampleRate);
  const clip = extractRange(Math.max(0, totalSamples - span), totalSamples);
  const emb = extractSpeakerEmbedding(clip);
  if (emb) {
    wakeSpeakerEmbedding = emb;
    wakeSpeakerAt = Date.now();
  }
}

function pushHistory(samples) {
  historyChunks.push({ start: totalSamples, samples });
  totalSamples += samples.length;
  const cutoff = totalSamples - HISTORY_SECONDS * sampleRate;
  while (historyChunks.length && historyChunks[0].start + historyChunks[0].samples.length < cutoff) {
    historyChunks.shift();
  }
}

function extractRange(start, end) {
  const from = Math.max(0, start);
  const to = Math.max(from, end);
  const parts = [];
  for (const chunk of historyChunks) {
    const chunkEnd = chunk.start + chunk.samples.length;
    if (chunkEnd <= from) continue;
    if (chunk.start >= to) break;
    const a = Math.max(from, chunk.start) - chunk.start;
    const b = Math.min(to, chunkEnd) - chunk.start;
    parts.push(chunk.samples.subarray(a, b));
  }
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Float32Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function concatFloat(a, b) {
  const out = new Float32Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

function drainVad() {
  while (vad && !vad.isEmpty() && !closing) {
    // Electron/utilityProcess 下默认的 external buffer 会报错，必须显式复制一份。
    const segment = vad.front(false);
    vad.pop();
    if (!segment?.samples?.length) continue;
    const segmentStart = Number(segment.start) || 0;
    const preroll = Math.round(0.45 * sampleRate);
    const pre = extractRange(Math.max(0, segmentStart - preroll), segmentStart);
    const audio = pre.length ? concatFloat(pre, segment.samples) : segment.samples;
    // 排查“到底听成了什么”时，把每个 VAD 片段落盘；默认关闭。
    if (debugDir) {
      try {
        mkdirSync(debugDir, { recursive: true });
        sherpaModule?.writeWave?.(join(debugDir, `seg-${Date.now()}.wav`), {
          samples: audio,
          sampleRate,
        });
      } catch {
        /* 调试落盘失败不影响识别 */
      }
    }
    let text = '';
    try {
      text = decodeOffline(audio);
    } catch (err) {
      send({ type: 'warning', component: 'asr', message: `离线识别失败：${err?.message || err}` });
      continue;
    }
    if (!text) continue;
    let speakerScore;
    let speakerMatch;
    if (
      mode !== 'ptt'
      && speakerExtractor
      && wakeSpeakerEmbedding
      && Date.now() - wakeSpeakerAt < SPEAKER_LOCK_MS
      && audio.length >= sampleRate * 0.45
    ) {
      const segEmb = extractSpeakerEmbedding(audio);
      if (segEmb) {
        const sim = speakerCosine(wakeSpeakerEmbedding, segEmb);
        speakerScore = Number(sim.toFixed(3));
        speakerMatch = sim >= speakerThreshold;
      }
    }
    send({
      type: 'text',
      grammar: mode === 'ptt' ? 'ptt' : 'dictation',
      text,
      confidence: 1,
      ...(speakerScore !== undefined ? { speakerScore, speakerMatch } : {}),
    });
    if (mode === 'ptt') {
      closing = true;
      send({ type: 'ptt-complete' });
      return;
    }
  }
}

function feedVad(samples) {
  if (!vad) return;
  pushHistory(samples);
  const merged = new Float32Array(vadBuffer.length + samples.length);
  merged.set(vadBuffer);
  merged.set(samples, vadBuffer.length);
  vadBuffer = merged;

  const window = 512;
  let offset = 0;
  while (vadBuffer.length - offset >= window) {
    vad.acceptWaveform(vadBuffer.subarray(offset, offset + window));
    offset += window;
    drainVad();
    if (closing) return;
  }
  vadBuffer = vadBuffer.slice(offset);
}

function feed(samples) {
  if (closing || !ready) return;
  emitLevel(samples);
  emitSpectrum(samples);

  // 流式模型用于实时预览、唤醒词兜底，并给整句识别一个“已经结束”的参考。
  if (streamRecognizer && streamSession) {
    try {
      streamSession.acceptWaveform({ samples, sampleRate });
      while (streamRecognizer.isReady(streamSession)) streamRecognizer.decode(streamSession);
      const partial = String(streamRecognizer.getResult(streamSession).text || '').trim();
      // 预览按“音频时间”而不是墙钟节流：后台线程刚加载完、补喂开头几秒缓冲时，
      // 仍会按 120ms 音频粒度吐出预览，流式兜底不会因为处理速度快而漏掉唤醒词。
      const audioPos = totalSamples + samples.length;
      if (partial && partial !== lastPartial && audioPos - lastPartialSample >= sampleRate * 0.12) {
        lastPartial = partial;
        lastPartialSample = audioPos;
        send({ type: 'partial', text: partial, audioMs: Math.round((audioPos / sampleRate) * 1000) });
      }
      if (streamRecognizer.isEndpoint(streamSession)) {
        streamRecognizer.reset(streamSession);
        lastPartial = '';
        lastPartialSample = -Infinity;
        // 主线程看到 endpoint 后会确认已稳定的流式唤醒候选，并开启下一句。
        send({ type: 'asr-endpoint' });
      }
    } catch {
      /* 流式只影响显示和兜底，失败不能拖垮离线整句识别。 */
    }
  }

  feedVad(samples);
}

function createStreamRecognizer(sherpa) {
  return new sherpa.OnlineRecognizer({
    featConfig: { sampleRate, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: join(streamDir, 'encoder-epoch-99-avg-1.int8.onnx'),
        decoder: join(streamDir, 'decoder-epoch-99-avg-1.int8.onnx'),
        joiner: join(streamDir, 'joiner-epoch-99-avg-1.int8.onnx'),
      },
      tokens: join(streamDir, 'tokens.txt'),
      numThreads: 1,
      provider: 'cpu',
      debug: 0,
    },
    decodingMethod: 'greedy_search',
    enableEndpoint: 1,
    rule1MinTrailingSilence: 0.6,
    rule2MinTrailingSilence: 0.9,
    rule3MinUtteranceLength: 20,
  });
}

function createOfflineRecognizer(sherpa) {
  return new sherpa.OfflineRecognizer({
    featConfig: { sampleRate, featureDim: 80 },
    modelConfig: {
      paraformer: { model: join(offlineDir, 'model.int8.onnx') },
      tokens: join(offlineDir, 'tokens.txt'),
      numThreads: 2,
      provider: 'cpu',
      debug: 0,
    },
  });
}

function createVad(sherpa) {
  return new sherpa.Vad({
    sileroVad: {
      model: vadModel,
      threshold: 0.6,
      // 语音是一段一段送进对话的：唤醒模式等 0.70s 连续静音才认为这一段说完，
      // 让自然短停顿/呼吸不把一句命令切碎；1–2s 的明显停顿则作为两个回合。
      // PTT 有明确松键收尾，保持 0.55s 的更低延迟。
      minSilenceDuration: mode === 'ptt' ? 0.55 : 0.7,
      minSpeechDuration: 0.3,
      windowSize: 512,
      maxSpeechDuration: 30,
    },
    sampleRate,
    numThreads: 1,
    provider: 'cpu',
    debug: 0,
  }, 60);
}

parentPort?.on('message', (message) => {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'stop') {
    closing = true;
    // 不在原生解码中途强杀线程；处理完当前事件后关闭端口，让 worker 自然退出。
    try { parentPort.close(); } catch { /* ignore */ }
    return;
  }
  if (message.type === 'finish' && !closing && !finishing) {
    // 回放场景：finish 排在所有 audio 消息之后，到这里说明 PCM 已全部喂完并同步解码过。
    finishing = true;
    // PTT 松手/回放结束都可能停在半句话上：补一段静音让 VAD 收出正在说的片段并做最终解码。
    if (vad && offlineRecognizer) {
      try {
        feedVad(new Float32Array(Math.round(sampleRate * 0.8)));
        if (!closing) {
          try { vad.flush(); } catch { /* 某些版本无需额外 flush */ }
          drainVad();
        }
      } catch (err) {
        send({ type: 'warning', component: 'asr', message: `收尾识别失败：${err?.message || err}` });
      }
    }
    // PTT 若在收尾时已产出最终文本，drainVad 会发 ptt-complete 并关闭；否则这里正常排空退出。
    if (closing) return;
    send({ type: 'drained' });
    closing = true;
    try { parentPort.close(); } catch { /* ignore */ }
    return;
  }
  if (message.type === 'lock-wake-speaker') {
    lockWakeSpeaker();
    return;
  }
  if (closing || finishing) return;
  if (message.type !== 'audio' || !message.samples) return;
  if (!ready) {
    pendingAudio.push(message.samples);
    return;
  }
  feed(message.samples);
});

try {
  sherpaModule = require('sherpa-onnx-node');
  // 先建 KWS 用不到的预览模型，再建最重的 Paraformer；whole init 在后台线程里完成。
  streamRecognizer = createStreamRecognizer(sherpaModule);
  streamSession = streamRecognizer.createStream();
  offlineRecognizer = createOfflineRecognizer(sherpaModule);
  vad = createVad(sherpaModule);
  if (speakerModel && sherpaModule.SpeakerEmbeddingExtractor) {
    try {
      const { existsSync } = require('node:fs');
      if (existsSync(speakerModel)) {
        speakerExtractor = new sherpaModule.SpeakerEmbeddingExtractor({
          model: speakerModel,
          numThreads: 1,
          debug: 0,
          provider: 'cpu',
        });
      }
    } catch (err) {
      send({ type: 'warning', component: 'speaker', message: `声纹模型未启用：${err?.message || err}` });
    }
  }
} catch (err) {
  send({ type: 'asr-error', message: `加载整句识别模型失败：${err?.message || err}` });
  closing = true;
  // 初始化失败必须收口退出，不能继续让主线程投递 PCM/堆积 pendingAudio。
  try { parentPort?.close(); } catch { /* ignore */ }
}

if (!closing) {
  ready = true;
  send({ type: 'asr-ready' });
  // 后台线程初始化的几秒里主线程仍在跑 KWS；缓冲的音频到达后按原顺序补喂，不丢开头。
  while (pendingAudio.length) feed(pendingAudio.shift());
}
