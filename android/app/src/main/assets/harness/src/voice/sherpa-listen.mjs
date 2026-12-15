/**
 * 本地语音识别（sherpa-onnx + ffmpeg）。
 *
 * 结构：
 *   流式 zipformer      -> 边说边出字（partial），只用于显示；
 *   Silero VAD          -> 自动切出一句完整的话；
 *   Paraformer（离线）  -> 对切出来的整句做高精度识别，作为最终结果。
 *
 * 为什么这样做：
 *   之前只用 14M 流式 zipformer，中文真人语音经常把“小坚果”识别成别的；
 *   VAD + Paraformer 的离线整句识别在中文 CPU 场景下准确率高很多，
 *   而且完全本地、免费，不需要显卡。
 *
 * 协议与 listen.ps1 一致，按行输出 JSON：
 *   {"type":"ready"}
 *   {"type":"partial","text":"打开浏"}
 *   {"type":"text","grammar":"dictation","text":"打开浏览器","confidence":1}
 *   {"type":"error","message":"..."}
 *
 * 参数：<culture> <wakeWord> <wake|ptt>
 * 环境变量：
 *   N0TS_SHERPA_STREAM_MODEL   流式模型目录
 *   N0TS_SHERPA_OFFLINE_MODEL  离线 Paraformer 模型目录
 *   N0TS_SHERPA_VAD_MODEL      Silero VAD 模型路径
 *   N0TS_FFMPEG                ffmpeg 路径
 *   N0TS_INPUT_DEVICE          dshow 设备名
 */
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const culture = process.argv[2] || 'zh-CN';
const wakeWord = process.argv[3] || '坚果';
const mode = process.argv[4] === 'ptt' ? 'ptt' : 'wake';
const sampleRate = 16000;
const modelsRoot = join(__dirname, '..', '..', 'assets', 'voice', 'models');
const streamDir = process.env.N0TS_SHERPA_STREAM_MODEL || join(modelsRoot, 'streaming-zipformer-zh-14M');
const offlineDir = process.env.N0TS_SHERPA_OFFLINE_MODEL || join(modelsRoot, 'paraformer-zh-small');
const vadModel = process.env.N0TS_SHERPA_VAD_MODEL || join(modelsRoot, 'silero-vad', 'silero_vad.onnx');
const ffmpeg = process.env.N0TS_FFMPEG || 'ffmpeg';

const STREAM_FILES = [
  'encoder-epoch-99-avg-1.int8.onnx',
  'decoder-epoch-99-avg-1.int8.onnx',
  'joiner-epoch-99-avg-1.int8.onnx',
  'tokens.txt',
];
const OFFLINE_FILES = ['model.int8.onnx', 'tokens.txt'];

let closing = false;
let audio = null;
let sherpaModule = null;
let streamRecognizer = null;
let streamSession = null;
let offlineRecognizer = null;
let vad = null;
let vadBuffer = new Float32Array(0);
let lastPartial = '';
let lastPartialAt = 0;
let levelAt = 0;
let spectrumAt = 0;
const SPECTRUM_BINS = 32;

// VAD 的起点经常落在第一个字之后（“小坚果”只从“坚果”开始）。
// 保留最近 35 秒音频，给每个 VAD 片段往前补 0.45 秒前摇。
const HISTORY_SECONDS = 35;
const historyChunks = [];
let totalSamples = 0;

function write(payload) {
  try {
    process.stdout.write(`${JSON.stringify(payload)}\n`);
  } catch {
    /* 父进程可能已经退出 */
  }
}

function fail(message, code = 1) {
  write({ type: 'error', message: String(message || '语音识别器不可用').slice(0, 500) });
  shutdown(code);
}

function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  try {
    audio?.kill();
  } catch {
    /* ignore */
  }
  const timer = setTimeout(() => process.exit(code), 120);
  timer.unref?.();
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
 *
 * 关键：ToDesk / GameViewer 这类虚拟声卡经常会抢成 Windows 默认录音设备，
 * 它要么是静音，要么是远程声音，会导致“说话半天没反应”。
 * 所以默认设备是虚拟声卡时，自动挑一个真实麦克风（优先 Realtek / Microphone）。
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
  // 默认跟随 Windows 当前默认录音设备（包括 ToDesk 这类远程麦克风）。
  // 只有显式设置 N0TS_AVOID_VIRTUAL_MIC=1 时才自动避开虚拟声卡。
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
      // 稍微提高起止门槛，过滤空调、键盘、电视等短噪声。
      minSilenceDuration: mode === 'ptt' ? 0.55 : 0.65,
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
  while (vad && !vad.isEmpty()) {
    // Electron/utilityProcess 下默认的 external buffer 会报
    // “External buffers are not allowed”，必须显式复制一份。
    const segment = vad.front(false);
    vad.pop();
    if (!segment?.samples?.length) continue;
    const segmentStart = Number(segment.start) || 0;
    const preroll = Math.round(0.45 * sampleRate);
    const pre = extractRange(Math.max(0, segmentStart - preroll), segmentStart);
    const audio = pre.length ? concatFloat(pre, segment.samples) : segment.samples;
    // 排查“到底听成了什么”时，把每个 VAD 片段落盘；默认关闭。
    if (process.env.N0TS_VOICE_DEBUG === '1') {
      try {
        const dir = process.env.N0TS_VOICE_DEBUG_DIR
          || join(process.env.N0TS_HOME || __dirname, 'voice-debug');
        mkdirSync(dir, { recursive: true });
        sherpaModule?.writeWave?.(join(dir, `seg-${Date.now()}.wav`), {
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
      write({ type: 'error', message: `离线识别失败：${err?.message || err}` });
      continue;
    }
    if (!text) continue;
    write({
      type: 'text',
      grammar: mode === 'ptt' ? 'ptt' : 'dictation',
      text,
      confidence: 1,
    });
    if (mode === 'ptt') {
      shutdown(0);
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

function emitLevel(samples) {
  const now = Date.now();
  if (now - levelAt < 200) return;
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
  write({ type: 'level', rms: Math.sqrt(sum / count), peak, dc: dc / count });
}

function emitSpectrum(samples) {
  const now = Date.now();
  if (now - spectrumAt < 100) return;
  spectrumAt = now;
  const size = Math.min(512, samples.length);
  if (size < 64) return;
  const frame = samples.subarray(samples.length - size);
  const bins = new Array(SPECTRUM_BINS);
  for (let k = 1; k <= SPECTRUM_BINS; k += 1) {
    let re = 0;
    let im = 0;
    for (let n = 0; n < size; n += 1) {
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (size - 1));
      const angle = (2 * Math.PI * k * n) / size;
      const value = frame[n] * window;
      re += value * Math.cos(angle);
      im -= value * Math.sin(angle);
    }
    const magnitude = Math.sqrt(re * re + im * im) / (size / 2);
    const db = 20 * Math.log10(Math.max(1e-6, magnitude));
    bins[k - 1] = Math.max(0, Math.min(1, (db + 60) / 60));
  }
  write({ type: 'spectrum', bins });
}

function feed(samples) {
  if (closing) return;
  emitLevel(samples);
  emitSpectrum(samples);

  // 流式模型只负责“边说边显示”，最终结果交给 VAD + Paraformer。
  if (streamRecognizer && streamSession) {
    try {
      streamSession.acceptWaveform({ samples, sampleRate });
      while (streamRecognizer.isReady(streamSession)) streamRecognizer.decode(streamSession);
      const partial = String(streamRecognizer.getResult(streamSession).text || '').trim();
      if (partial && partial !== lastPartial && Date.now() - lastPartialAt >= 120) {
        lastPartial = partial;
        lastPartialAt = Date.now();
        write({ type: 'partial', text: partial });
      }
      if (streamRecognizer.isEndpoint(streamSession)) {
        streamRecognizer.reset(streamSession);
        lastPartial = '';
      }
    } catch {
      /* 流式只是显示用，失败不影响离线识别 */
    }
  }

  feedVad(samples);
}

function startAudio() {
  // 测试/回归用：N0TS_STT_WAV 指定一个 WAV，就把它当麦克风回放一遍。
  const replayWav = process.env.N0TS_STT_WAV || '';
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
      // 小房间/远场麦克风经常偏小声；高通去掉低频轰隆，动态归一化把语音拉到稳定音量。
      // 只做无延迟的高通 + 固定衰减；不要用 dynaudnorm，它的滑动窗口会有好几秒延迟。
      // 你的麦克风峰值接近 0 dB，留 6 dB 余量避免削波。
      '-af', 'highpass=f=80,volume=-6dB',
      '-ac', '1',
      '-ar', String(sampleRate),
      '-f', 's16le',
      '-',
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let pending = Buffer.alloc(0);
  audio.stdout?.on('data', (chunk) => {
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
    sherpaModule = require('sherpa-onnx-node');
    streamRecognizer = createStreamRecognizer(sherpaModule);
    streamSession = streamRecognizer.createStream();
    offlineRecognizer = createOfflineRecognizer(sherpaModule);
    vad = createVad(sherpaModule);
  } catch (err) {
    fail(`加载语音模型失败：${err?.message || err}`);
    return;
  }

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  startAudio();
}

main();
