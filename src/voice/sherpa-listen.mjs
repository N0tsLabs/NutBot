/**
 * 中控台本地语音监听（Windows）。
 *
 * 热路径和重活分成两个执行线程：
 *   本线程          ffmpeg 采集 → sherpa KWS（3.3M int8，仅唤醒词）→ 立刻输出 wake。
 *   asr worker     流式 zipformer 预览 → Silero VAD → Paraformer 整句识别。
 *
 * 这样 KWS 初始化不再等 80MB 的离线模型，整句解码也不会卡住下一次唤醒。
 * PCM 只采集一次；轻量频谱在 ASR worker 里用预计算表计算，不占用关键词线程。
 *
 * 协议（按行 JSON）：
 *   {"type":"ready"}                               KWS 已就绪、开始采集
 *   {"type":"asr-ready"}                           流式/VAD/离线识别后台就绪
 *   {"type":"wake","source":"kws|stream","text":…}
 *   {"type":"partial","text":"打开浏"}
 *   {"type":"text","grammar":"dictation|ptt","text":"打开浏览器","confidence":1}
 *   {"type":"warning","component":"kws|asr","message":"…"}
 *   {"type":"error","message":"…"}
 *
 * 参数：<culture> <wakeWord> <wake|ptt>
 * 环境变量：
 *   N0TS_SHERPA_STREAM_MODEL / N0TS_SHERPA_OFFLINE_MODEL / N0TS_SHERPA_VAD_MODEL / N0TS_SHERPA_KWS_MODEL
 *   N0TS_FFMPEG / N0TS_INPUT_DEVICE
 *   N0TS_STT_WAV + N0TS_STT_REALTIME=1          合成音频按真实时间回放，用于延迟回归
 *   N0TS_WAKE_STREAM_DELAY_MS / N0TS_KWS_*      唤醒确认与 KWS 参数
 */
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { buildKwsKeywordLines, fastWakeWordList } from './kws-keywords.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const culture = process.argv[2] || 'zh-CN';
const wakeWord = process.argv[3] || '小坚果';
const mode = process.argv[4] === 'ptt' ? 'ptt' : 'wake';
const sampleRate = 16000;
const modelsRoot = join(__dirname, '..', '..', 'assets', 'voice', 'models');
const streamDir = process.env.N0TS_SHERPA_STREAM_MODEL || join(modelsRoot, 'streaming-zipformer-zh-14M');
const offlineDir = process.env.N0TS_SHERPA_OFFLINE_MODEL || join(modelsRoot, 'paraformer-zh-small');
const vadModel = process.env.N0TS_SHERPA_VAD_MODEL || join(modelsRoot, 'silero-vad', 'silero_vad.onnx');
const speakerModel = process.env.N0TS_SHERPA_SPEAKER_MODEL
  || join(modelsRoot, 'speaker', '3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx');
const ffmpeg = process.env.N0TS_FFMPEG || 'ffmpeg';
let externalPcmUntil = 0;
let consumeExternalPcm = null;

const STREAM_FILES = [
  'encoder-epoch-99-avg-1.int8.onnx',
  'decoder-epoch-99-avg-1.int8.onnx',
  'joiner-epoch-99-avg-1.int8.onnx',
  'tokens.txt',
];
const OFFLINE_FILES = ['model.int8.onnx', 'tokens.txt'];
const KWS_DIR = process.env.N0TS_SHERPA_KWS_MODEL || join(modelsRoot, 'kws-zipformer-wenetspeech-3.3M');
const KWS_FILES = [
  'encoder-epoch-99-avg-1-chunk-16-left-64.int8.onnx',
  'decoder-epoch-99-avg-1-chunk-16-left-64.int8.onnx',
  'joiner-epoch-99-avg-1-chunk-16-left-64.int8.onnx',
  'tokens.txt',
];

let closing = false;
let exitCodeWanted = 0;
let exitTimer = null;
let audio = null;
let asrWorker = null;
let asrReady = false;
let keywordSpotter = null;
let keywordStream = null;
let keywordFile = '';
let keywordCooldownUntil = 0;
let keywordWarning = '';
let replayTimer = null;
let finishRequested = false;
let fedSamples = 0;
// 热词模型偶尔漏掉很短的连读；流式预览如果已稳定从句首写出完整唤醒词，也作为低延迟兜底。
let streamWakeWords = [];
let streamWakeTimer = null;
let streamWakePending = '';
let streamWakeHandled = false;
let lastStreamWakeAt = 0;
let lastPartialAudioMs = 0;
const STREAM_WAKE_DELAY_MS = clampNumber(process.env.N0TS_WAKE_STREAM_DELAY_MS, 40, 500, 160);

function write(payload) {
  if (closing && payload?.type !== 'error') return;
  try {
    process.stdout.write(`${JSON.stringify(payload)}\n`);
  } catch {
    /* 父进程可能已经退出 */
  }
}

function fail(message, code = 1) {
  // 退出时的 error 也要尽量写出去，让上层知道监听器为什么停了。
  try {
    process.stdout.write(`${JSON.stringify({ type: 'error', message: String(message || '语音识别器不可用').slice(0, 500) })}\n`);
  } catch {
    /* ignore */
  }
  shutdown(code);
}

function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  exitCodeWanted = code;
  if (replayTimer) clearInterval(replayTimer);
  replayTimer = null;
  if (streamWakeTimer) clearTimeout(streamWakeTimer);
  streamWakeTimer = null;
  try {
    audio?.kill();
  } catch {
    /* ignore */
  }
  const worker = asrWorker;
  asrWorker = null;
  try {
    worker?.postMessage({ type: 'stop' });
  } catch {
    /* worker 可能已退出 */
  }
  if (keywordFile) {
    try { unlinkSync(keywordFile); } catch { /* ignore */ }
    keywordFile = '';
  }
  if (!worker) {
    const timer = setTimeout(() => process.exit(exitCodeWanted), 80);
    timer.unref?.();
    return;
  }
  // 原生 sherpa 解码正在进行时不能硬 terminate（会触发原生线程崩溃）；等它自然退出。
  // 3 秒仍未退出才兜底强停，正常收尾通常在几十到几百毫秒内完成。
  worker.once('exit', () => {
    if (exitTimer) clearTimeout(exitTimer);
    exitTimer = setTimeout(() => process.exit(exitCodeWanted), 20);
  });
  exitTimer = setTimeout(() => {
    try { worker.terminate(); } catch { /* ignore */ }
    process.exit(exitCodeWanted);
  }, 3000);
  exitTimer.ref?.();
}

function clampNumber(raw, min, max, fallback) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function hasModel() {
  if (!existsSync(vadModel)) return false;
  if (!OFFLINE_FILES.every((file) => existsSync(join(offlineDir, file)))) return false;
  return STREAM_FILES.every((file) => existsSync(join(streamDir, file)));
}

const VIRTUAL_DEVICE_RE = /(todesk|gameviewer|virtual|vb-audio|voicemeeter|stereo mix|loopback|虚拟|远程)/i;
const REAL_DEVICE_RE = /(realtek|microphone|麦克风|mic)/i;
let activeDeviceLabel = '';

/** 枚举 ffmpeg dshow 的音频设备，配对显示名和 alternative name。 */
function listAudioDevices() {
  try {
    const result = spawnSync(
      ffmpeg,
      ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'],
      { encoding: 'utf8', timeout: 10_000, windowsHide: true },
    );
    const text = `${result.stderr || ''}${result.stdout || ''}`;
    const devices = [];
    let pendingName = '';
    for (const line of text.split(/\r?\n/)) {
      const nameMatch = line.match(/"([^"]+)"\s*\(audio\)/);
      if (nameMatch) {
        pendingName = nameMatch[1];
        continue;
      }
      const altMatch = line.match(/Alternative name\s+"([^"]+)"/);
      if (altMatch && pendingName) {
        devices.push({ name: pendingName, alt: altMatch[1] });
        pendingName = '';
      }
    }
    return devices;
  } catch {
    return [];
  }
}

function defaultCaptureAlt() {
  try {
    const result = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(__dirname, 'default-input.ps1')],
      { encoding: 'utf8', timeout: 15_000, windowsHide: true },
    );
    const id = String(result.stdout || '').trim();
    const match = id.match(/\{([0-9a-fA-F-]{36})\}\s*$/);
    if (match) {
      // DirectShow 的设备 moniker 与 MMDevice endpoint GUID 是同一个。
      // ffmpeg 的 dshow 名字匹配区分大小写，GUID 必须大写。
      return `@device_cm_{33D9A762-90C8-11D0-BD43-00A0C911CE86}\\wave_{${match[1].toUpperCase()}}`;
    }
  } catch {
    /* ignore */
  }
  return '';
}

/**
 * 选择录音设备。
 * 默认跟随 Windows 当前默认录音设备；N0TS_AVOID_VIRTUAL_MIC=1 时才自动避开虚拟声卡。
 */
function resolveWindowsDevice() {
  const override = String(process.env.N0TS_INPUT_DEVICE || '').trim();
  if (override) {
    activeDeviceLabel = override;
    return override;
  }

  const devices = listAudioDevices();
  const defaultAlt = defaultCaptureAlt();
  const defaultDevice = defaultAlt
    ? devices.find((device) => device.alt.toLowerCase() === defaultAlt.toLowerCase())
    : null;

  const isVirtual = (device) => Boolean(device) && VIRTUAL_DEVICE_RE.test(device.name);
  const avoidVirtual = process.env.N0TS_AVOID_VIRTUAL_MIC === '1';
  if (defaultDevice && (!avoidVirtual || !isVirtual(defaultDevice))) {
    activeDeviceLabel = defaultDevice.name;
    return defaultDevice.alt || defaultDevice.name;
  }

  if (avoidVirtual) {
    const real = devices.find((device) => !VIRTUAL_DEVICE_RE.test(device.name) && REAL_DEVICE_RE.test(device.name))
      || devices.find((device) => !VIRTUAL_DEVICE_RE.test(device.name));
    if (real) {
      activeDeviceLabel = `${real.name}（已避开虚拟声卡）`;
      return real.alt || real.name;
    }
  }

  if (defaultDevice) {
    activeDeviceLabel = defaultDevice.name;
    return defaultDevice.alt || defaultDevice.name;
  }
  if (devices.length) {
    activeDeviceLabel = devices[0].name;
    return devices[0].alt || devices[0].name;
  }
  return '';
}

/**
 * KWS 热词模型常驻主线程。只用轻量 3.3M 模型；模型缺失、词无法编码或运行时失败
 * 都退回流式 + 整句识别，不影响监听器继续工作。
 */
function createKeywordSpotter(sherpa) {
  if (process.env.N0TS_KWS_ENABLED === '0') return null;
  if (!KWS_FILES.every((file) => existsSync(join(KWS_DIR, file)))) {
    keywordWarning = '缺少本地唤醒词模型，使用流式/整句兜底';
    return null;
  }
  try {
    const tokensPath = join(KWS_DIR, 'tokens.txt');
    const built = buildKwsKeywordLines(fastWakeWordList(wakeWord), readFileSync(tokensPath, 'utf8'));
    if (!built.words.length) {
      keywordWarning = '当前唤醒词无法用拼音热词编码，使用流式/整句兜底';
      return null;
    }
    keywordFile = join(tmpdir(), `n0ts-kws-${process.pid}-${Date.now()}.txt`);
    writeFileSync(keywordFile, built.content, 'utf8');
    const config = {
      featConfig: { sampleRate, featureDim: 80 },
      modelConfig: {
        transducer: {
          encoder: join(KWS_DIR, KWS_FILES[0]),
          decoder: join(KWS_DIR, KWS_FILES[1]),
          joiner: join(KWS_DIR, KWS_FILES[2]),
        },
        tokens: tokensPath,
        numThreads: clampNumber(process.env.N0TS_KWS_THREADS, 1, 4, 1),
        provider: 'cpu',
        debug: 0,
      },
      keywordsFile: keywordFile,
      maxActivePaths: clampNumber(process.env.N0TS_KWS_MAX_PATHS, 1, 16, 4),
      numTrailingBlanks: clampNumber(process.env.N0TS_KWS_TRAILING_BLANKS, 0, 8, 2),
      keywordsScore: clampNumber(process.env.N0TS_KWS_SCORE, 0.1, 10, 3.0),
      keywordsThreshold: clampNumber(process.env.N0TS_KWS_THRESHOLD, 0.01, 1, 0.1),
    };
    return new sherpa.KeywordSpotter(config);
  } catch (err) {
    keywordWarning = `本地唤醒词模型不可用：${err?.message || err}`;
    return null;
  }
}

function startAsrWorker() {
  const debugEnabled = process.env.N0TS_VOICE_DEBUG === '1';
  const debugDir = debugEnabled
    ? (process.env.N0TS_VOICE_DEBUG_DIR || join(process.env.N0TS_HOME || __dirname, 'voice-debug'))
    : '';
  const worker = new Worker(new URL('./sherpa-asr-worker.mjs', import.meta.url), {
    workerData: { mode, streamDir, offlineDir, vadModel, speakerModel, voiceDebugDir: debugDir },
    stdout: true,
    stderr: true,
  });
  asrWorker = worker;
  // 子线程的 stdout/stderr 被单独接管，不能漏进主线程的 JSON 协议输出。
  worker.stdout?.on('data', (chunk) => { try { process.stderr.write(String(chunk)); } catch { /* ignore */ } });
  worker.stderr?.on('data', (chunk) => { try { process.stderr.write(String(chunk)); } catch { /* ignore */ } });
  worker.on('message', (message) => onWorkerMessage(worker, message));
  worker.on('error', (err) => {
    if (closing || asrWorker !== worker) return;
    write({ type: 'warning', component: 'asr', message: `整句识别后台线程失败：${err?.message || err}` });
  });
  worker.on('exit', (code) => {
    if (closing || asrWorker !== worker) return;
    asrWorker = null;
    if (!asrReady) write({ type: 'warning', component: 'asr', message: `整句识别后台线程提前退出（code ${code}）` });
  });
}

function onWorkerMessage(worker, message) {
  if (closing || !message || typeof message !== 'object' || worker !== asrWorker) return;
  if (message.type === 'asr-ready') {
    asrReady = true;
    write({ type: 'asr-ready', at: new Date().toISOString() });
    return;
  }
  if (message.type === 'asr-error') {
    // 后台线程已决定关闭端口退出；主线程不再向它 transfer 音频，避免 pendingAudio 无界增长。
    if (asrWorker === worker) asrWorker = null;
    asrReady = false;
    write({ type: 'warning', component: 'asr', message: message.message });
    return;
  }
  if (message.type === 'warning') {
    write(message);
    return;
  }
  if (message.type === 'partial') {
    lastPartialAudioMs = Number(message.audioMs) || lastPartialAudioMs;
    write(message);
    if (mode === 'wake') considerStreamWake(message.text);
    return;
  }
  if (message.type === 'asr-endpoint') {
    if (mode !== 'wake') return;
    // 预览已经确认这句结束：待确认的唤醒词直接确认，不再空等计时器。
    if (streamWakeTimer && streamWakePending) {
      clearTimeout(streamWakeTimer);
      streamWakeTimer = null;
      const confirmed = streamWakePending;
      streamWakePending = '';
      announceStreamWake(confirmed);
    }
    cancelStreamWakeCandidate();
    streamWakeHandled = false;
    return;
  }
  if (message.type === 'text') {
    // 最终整句是同一句预览的确认：如果兜底候选还在防抖，必须先发 wake 再发最终文本。
    if (mode === 'wake' && streamWakePending) {
      if (streamWakeTimer) clearTimeout(streamWakeTimer);
      streamWakeTimer = null;
      const confirmed = streamWakePending;
      streamWakePending = '';
      announceStreamWake(confirmed);
    }
    write(message);
    return;
  }
  if (message.type === 'ptt-complete') {
    shutdown(0);
    return;
  }
  if (message.type === 'drained') {
    // 短促的「小坚果」在回放末尾可能还没等到防抖计时器；音频已经完整结束，直接确认候选。
    if (mode === 'wake' && streamWakePending) {
      if (streamWakeTimer) clearTimeout(streamWakeTimer);
      streamWakeTimer = null;
      const confirmed = streamWakePending;
      streamWakePending = '';
      announceStreamWake(confirmed);
    }
    shutdown(0);
    return;
  }
  if (message.type === 'level' || message.type === 'spectrum') write(message);
}

/* ------------------------- 流式预览兜底与 KWS 热词 ------------------------- */

/** 流式预览是否已经从第一个字起完整地写出了唤醒词。 */
function streamWakeMatch(partial) {
  const compact = String(partial || '').replace(/<\|[^|]*\|>/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^[\s，。！？、,.!?~～…：:；;]+/, '');
  if (!compact) return '';
  return streamWakeWords.find((word) => compact.startsWith(word)) || '';
}

function cancelStreamWakeCandidate() {
  if (streamWakeTimer) clearTimeout(streamWakeTimer);
  streamWakeTimer = null;
  streamWakePending = '';
}

function announceStreamWake(word) {
  if (closing || !word || streamWakeHandled) return;
  const now = Date.now();
  streamWakeHandled = true;
  lastStreamWakeAt = now;
  keywordCooldownUntil = now + 500;
  asrWorker?.postMessage({ type: 'lock-wake-speaker' });
  write({
    type: 'wake',
    text: word,
    source: 'stream',
    at: new Date(now).toISOString(),
    audioMs: lastPartialAudioMs || Math.round((fedSamples / sampleRate) * 1000),
  });
}

/** 预览一旦从句首完整写出唤醒词，等一小段防抖窗口不改口就发 source=stream。 */
function considerStreamWake(partial) {
  if (mode !== 'wake' || streamWakeHandled) return;
  const word = streamWakeMatch(partial);
  if (!word) {
    cancelStreamWakeCandidate();
    return;
  }
  if (streamWakePending) return;
  streamWakePending = word;
  streamWakeTimer = setTimeout(() => {
    streamWakeTimer = null;
    const confirmed = streamWakePending;
    streamWakePending = '';
    announceStreamWake(confirmed);
  }, STREAM_WAKE_DELAY_MS);
  streamWakeTimer.unref?.();
}

function feedKeywords(samples) {
  if (!keywordSpotter || !keywordStream) return;
  if (Date.now() < keywordCooldownUntil) return;
  try {
    keywordStream.acceptWaveform({ samples, sampleRate });
    while (keywordSpotter.isReady(keywordStream)) {
      keywordSpotter.decode(keywordStream);
      const result = keywordSpotter.getResult(keywordStream);
      const keyword = String(result?.keyword || '').trim();
      if (!keyword) continue;
      const now = Date.now();
      const announcedByStream = streamWakeHandled;
      keywordSpotter.reset(keywordStream);
      // 流式兜底已经先应答、或本句应答已经发出：不再重复广播第二次唤醒。
      cancelStreamWakeCandidate();
      streamWakeHandled = true;
      keywordCooldownUntil = now + 500;
      if (!announcedByStream && now - lastStreamWakeAt >= 1200) {
        asrWorker?.postMessage({ type: 'lock-wake-speaker' });
        write({
          type: 'wake',
          text: keyword,
          source: 'kws',
          at: new Date(now).toISOString(),
          audioMs: Math.round(((fedSamples + samples.length) / sampleRate) * 1000),
        });
      }
      break;
    }
  } catch (err) {
    // 关键词模型失败不能拖垮整句识别；退回流式/整句唤醒兜底。
    keywordWarning = `唤醒词检测已停用：${err?.message || err}`;
    keywordSpotter = null;
    keywordStream = null;
    try { write({ type: 'warning', component: 'kws', message: keywordWarning }); } catch { /* ignore */ }
  }
}

/** 主线程只做两件轻活：KWS 关键词解码，然后把同一份 PCM 交给 ASR 后台线程。 */
function feed(samples) {
  if (closing) return;
  feedKeywords(samples);
  fedSamples += samples.length;
  if (!asrWorker) return;
  try {
    // Transfer 避免每秒多复制几十 KB；feedKeywords 已同步吃完这份数据。
    asrWorker.postMessage({ type: 'audio', samples }, [samples.buffer]);
  } catch {
    /* worker 退出由 error/exit 事件报告；不影响已经命中的 KWS。 */
  }
}

/* ------------------------------- 音频采集 ------------------------------- */

function startAudio() {
  // 测试/回归用：N0TS_STT_WAV 指定一个 WAV，就把它当麦克风回放一遍。
  const replayWav = process.env.N0TS_STT_WAV || '';
  // 延迟基准必须按真实时间喂给识别器；ffmpeg 的 -re 对短 WAV 会有预读突发，改在 Node 侧定速。
  const replayPaced = Boolean(replayWav && process.env.N0TS_STT_REALTIME === '1');
  const device = replayWav ? 'file' : resolveWindowsDevice();
  if (!device) {
    fail('没有找到可用的麦克风，请在 Windows 声音设置里选择默认输入设备');
    return;
  }

  audio = spawn(
    ffmpeg,
    replayWav
      ? [
        '-hide_banner',
        '-loglevel', 'error',
        '-nostdin',
        '-i', replayWav,
        '-ac', '1',
        '-ar', String(sampleRate),
        '-f', 's16le',
        '-',
      ]
      : [
        '-hide_banner',
        '-loglevel', 'error',
        '-nostdin',
        '-f', 'dshow',
        '-i', `audio=${device}`,
        // 高通去低频轰鸣，固定衰减留余量；不做带多秒窗口的 dynaudnorm。
        '-af', 'highpass=f=80,volume=-6dB',
        '-ac', '1',
        '-ar', String(sampleRate),
        '-f', 's16le',
        '-',
      ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let pending = Buffer.alloc(0);
  function consumePcm(chunk) {
    if (closing) return;
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    const usable = pending.length - (pending.length % 2);
    if (!usable) return;
    const samples = new Float32Array(usable / 2);
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = pending.readInt16LE(i * 2) / 32768;
    }
    pending = pending.subarray(usable);
    feed(samples);
  }

  let replayQueue = Buffer.alloc(0);
  let replayFedBytes = 0;
  let replayStartedAt = 0;
  let replaySourceEnded = false;
  let replayFinished = false;

function finishReplay() {
  if (replayFinished || closing) return;
  replayFinished = true;
  if (replayTimer) clearInterval(replayTimer);
  replayTimer = null;
  requestFinish();
}

/** 回放读完或 PTT 松手：让 worker 补静音收尾最后半句，排空后才能退出。 */
function requestFinish() {
  if (closing || finishRequested) return;
  finishRequested = true;
  // 音频虽然读完了，后台线程可能还在解码最后一段；先让它排空，收到 drained 再正常退出。
  if (asrWorker) asrWorker.postMessage({ type: 'finish' });
  else shutdown(0);
}

  function pumpReplay() {
    if (closing || replayFinished) return;
    const elapsed = Math.max(0, performance.now() - replayStartedAt);
    // 16 kHz / mono / s16le = 32000 字节每秒。
    const allowed = Math.floor((elapsed * 32_000) / 1000);
    const take = Math.min(replayQueue.length, Math.max(0, allowed - replayFedBytes));
    if (take > 0) {
      const chunk = replayQueue.subarray(0, take);
      replayQueue = replayQueue.subarray(take);
      replayFedBytes += take;
      consumePcm(chunk);
    }
    if (replaySourceEnded && replayQueue.length === 0 && pending.length < 2) finishReplay();
  }

  consumeExternalPcm = consumePcm;
  audio.stdout?.on('data', (chunk) => {
    if (closing) return;
    if (!replayWav && Date.now() < externalPcmUntil) return;
    if (!replayPaced) {
      consumePcm(chunk);
      return;
    }
    replayQueue = replayQueue.length ? Buffer.concat([replayQueue, chunk]) : Buffer.from(chunk);
    if (!replayTimer) {
      replayStartedAt = performance.now();
      replayTimer = setInterval(pumpReplay, 10);
      pumpReplay();
    }
  });

  let stderrTail = '';
  audio.stderr?.on('data', (chunk) => {
    stderrTail = `${stderrTail}${String(chunk)}`.slice(-800);
  });

  audio.on('error', (err) => {
    fail(err?.code === 'ENOENT'
      ? '没有找到 ffmpeg，请安装 ffmpeg 或设置 N0TS_FFMPEG'
      : `启动麦克风失败：${err?.message || err}`);
  });

  audio.on('close', (code) => {
    if (closing) return;
    if (replayPaced) {
      replaySourceEnded = true;
      if (!replayTimer) finishReplay();
      return;
    }
    const detail = stderrTail.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
    fail(`麦克风采集已停止${code ? `（code ${code}）` : ''}${detail ? `：${detail}` : ''}`);
  });

  write({ type: 'ready', device: activeDeviceLabel });
}

function main() {
  if (process.platform !== 'win32') {
    fail('sherpa 语音监听目前只支持 Windows');
    return;
  }
  if (!hasModel()) {
    fail(`缺少语音模型：${offlineDir} 或 ${vadModel}`);
    return;
  }
  try {
    // 先让后台线程开始加载重模型，主线程只加载 KWS 并尽快进入监听。
    startAsrWorker();
    const sherpa = require('sherpa-onnx-node');
    if (mode === 'wake') {
      streamWakeWords = fastWakeWordList(wakeWord).sort((left, right) => right.length - left.length);
      keywordSpotter = createKeywordSpotter(sherpa);
      if (keywordSpotter) keywordStream = keywordSpotter.createStream();
    }
  } catch (err) {
    fail(`加载唤醒词模型失败：${err?.message || err}`);
    return;
  }

  if (mode === 'wake' && keywordWarning) {
    write({ type: 'warning', component: 'kws', message: keywordWarning });
    process.stderr.write(`${keywordWarning}\n`);
  }

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  // PTT 松手不再强杀进程：父进程通过 stdin 发 finish，让后台线程把最后半句冲刷出来。
  try {
    process.stdin.setEncoding('utf8');
    let commands = '';
    process.stdin.on('data', (chunk) => {
      commands += chunk;
      let cut;
      while ((cut = commands.indexOf('\n')) >= 0) {
        const command = commands.slice(0, cut).trim();
        commands = commands.slice(cut + 1);
        if (command === 'finish') requestFinish();
        else if (command.startsWith('pcm:') && consumeExternalPcm) {
          externalPcmUntil = Date.now() + 2500;
          try {
            consumeExternalPcm(Buffer.from(command.slice(4), 'base64'));
          } catch { /* ignore */ }
        }
      }
    });
    process.stdin.on('error', () => { /* 父进程退出由 close/exit 处理 */ });
  } catch {
    /* 非管道启动时忽略 */
  }
  startAudio();
}

main();
