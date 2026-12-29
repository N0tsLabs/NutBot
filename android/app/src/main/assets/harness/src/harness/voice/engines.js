/**
 * 语音引擎适配层。
 *
 * 目标：把「唤醒 / 听写 / 朗读 / 打断」从具体平台里抽出来，同时不假装每个平台都能干所有事。
 *
 * 能力矩阵（`capabilities`）：
 *   windows        wake ✅  ptt ✅  speak ✅        自带 System.Speech（离线、中文）
 *   macOS          wake ❌  ptt ❌  speak ✅        自带 say；识别需要 sttCommand
 *   Linux          wake ❌  ptt ❌  speak ⚠️        spd-say / espeak；识别需要 sttCommand
 *   配置了命令     wake ✅  ptt ✅  speak ✅        任何平台都能接 sherpa-onnx / whisper.cpp
 *
 * sttCommand 约定：常驻进程，从麦克风识别，按行输出 JSON：
 *   {"type":"ready"}
 *   {"type":"wake","text":"坚果"}        可选：只报唤醒
 *   {"type":"text","text":"现在几点","grammar":"dictation"}
 * 环境变量 N0TS_VOICE_MODE=wake|ptt 告诉它这次是常驻监听还是一次按键说话。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { killTree } from '../executors/process.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const VOICE_DIR = join(__dirname, '..', '..', 'voice');
const LISTEN_SCRIPT = join(VOICE_DIR, 'listen.ps1');
const SPEAK_SCRIPT = join(VOICE_DIR, 'speak.ps1');
const APP_ROOT = join(__dirname, '..', '..', '..');
const SHERPA_LISTENER = join(VOICE_DIR, 'sherpa-listen.mjs');
const SHERPA_MODELS_DIR = join(APP_ROOT, 'assets', 'voice', 'models');
const SHERPA_STREAM_FILES = [
  join('streaming-zipformer-zh-14M', 'encoder-epoch-99-avg-1.int8.onnx'),
  join('streaming-zipformer-zh-14M', 'decoder-epoch-99-avg-1.int8.onnx'),
  join('streaming-zipformer-zh-14M', 'joiner-epoch-99-avg-1.int8.onnx'),
  join('streaming-zipformer-zh-14M', 'tokens.txt'),
];
const SHERPA_OFFLINE_FILES = [
  join('paraformer-zh-small', 'model.int8.onnx'),
  join('paraformer-zh-small', 'tokens.txt'),
  join('silero-vad', 'silero_vad.onnx'),
];
const SHERPA_KWS_FILES = [
  join('kws-zipformer-wenetspeech-3.3M', 'encoder-epoch-99-avg-1-chunk-16-left-64.int8.onnx'),
  join('kws-zipformer-wenetspeech-3.3M', 'decoder-epoch-99-avg-1-chunk-16-left-64.int8.onnx'),
  join('kws-zipformer-wenetspeech-3.3M', 'joiner-epoch-99-avg-1-chunk-16-left-64.int8.onnx'),
  join('kws-zipformer-wenetspeech-3.3M', 'tokens.txt'),
];

/** 本机是否具备 sherpa-onnx 离线识别所需的全部文件（模型 + 原生模块 + ffmpeg）。 */
function sherpaReady(platform, probe) {
  if (platform !== 'win32') return false;
  if (!existsSync(SHERPA_LISTENER)) return false;
  if (!SHERPA_STREAM_FILES.every((file) => existsSync(join(SHERPA_MODELS_DIR, file)))) return false;
  if (!SHERPA_OFFLINE_FILES.every((file) => existsSync(join(SHERPA_MODELS_DIR, file)))) return false;
  try {
    require.resolve('sherpa-onnx-node');
  } catch {
    return false;
  }
  return probe('ffmpeg', platform);
}

/** 某个可执行文件是否存在（Windows 用 where，其它用 which）。 */
export function hasCommand(name, platform = process.platform) {
  if (!name) return false;
  const probe = platform === 'win32' ? 'where' : 'which';
  try {
    const result = spawnSync(probe, [name], { stdio: 'ignore', timeout: 2000, windowsHide: true });
    return result.status === 0;
  } catch {
    return false;
  }
}

/** 列出 Windows 上可用的录音设备（ffmpeg dshow 名字 + 友好名）。 */
export function listAudioInputDevices(command = 'ffmpeg') {
  if (process.platform !== 'win32') return [];
  try {
    const result = spawnSync(
      command,
      ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'],
      { encoding: 'utf8', timeout: 8000, windowsHide: true },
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

/**
 * 把子进程输出切成行。
 * format=json 只认 JSON（我们自己的协议）；format=lines 把每一行都当成一句识别结果，
 * 这样 whisper.cpp 这类「打印纯文本」的识别器不用写适配脚本就能接。
 */
function makeLineHandler(format = 'json') {
  return (line, onEvent) => {
    const text = String(line || '').trim();
    if (!text) return;
    if (text.startsWith('{')) {
      try {
        onEvent(JSON.parse(text));
        return;
      } catch {
        /* 不是 JSON 就按纯文本处理 */
      }
    }
    if (format === 'lines') onEvent({ type: 'text', text });
  };
}

function parseLines(bufferRef, chunk, onEvent, format = 'json') {
  bufferRef.text += chunk;
  const lines = bufferRef.text.split(/\r?\n/);
  bufferRef.text = lines.pop() || '';
  const handle = makeLineHandler(format);
  for (const line of lines) handle(line, onEvent);
}

function attach(child, handlers = {}) {
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  const buffer = { text: '' };
  child.stdout?.on('data', (chunk) => parseLines(buffer, chunk, handlers.onEvent || (() => {}), handlers.format));
  child.stderr?.on('data', (chunk) => handlers.onStderr?.(String(chunk)));
  child.on('error', (err) => handlers.onError?.(err));
  child.on('close', (code) => handlers.onClose?.(code));
  return child;
}

/* ------------------------------ Windows ------------------------------ */

class WindowsEngine {
  constructor(options = {}) {
    this.name = 'windows-system-speech';
    this.platform = 'win32';
    this.config = options.config || {};
    this.paths = options.paths || {};
    this.capabilities = { wake: true, ptt: true, speak: true, interrupt: true, offline: true, fastWake: false };
    this.reason = '';
    this.wakeChild = null;
    this.pttChild = null;
    this.speakerChild = null;
  }

  startWake(onEvent) {
    if (this.wakeChild) return;
    this.wakeChild = attach(
      spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LISTEN_SCRIPT, this.config.culture || 'zh-CN', this.config.wakeWord || '小坚果'],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      ),
      {
        onEvent,
        onError: (err) => onEvent({ type: 'error', message: err.message }),
        onClose: () => {
          this.wakeChild = null;
        },
      },
    );
  }

  stopWake() {
    if (!this.wakeChild) return;
    try {
      killTree(this.wakeChild);
    } catch {
      /* ignore */
    }
    this.wakeChild = null;
  }

  startPtt(onEvent) {
    if (this.pttChild) return;
    this.pttChild = attach(
      spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LISTEN_SCRIPT, this.config.culture || 'zh-CN', this.config.wakeWord || '小坚果', 'ptt'],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      ),
      {
        onEvent,
        onError: (err) => onEvent({ type: 'error', message: err.message }),
        onClose: () => {
          this.pttChild = null;
        },
      },
    );
  }

  stopPtt() {
    if (!this.pttChild) return;
    try {
      killTree(this.pttChild);
    } catch {
      /* ignore */
    }
    this.pttChild = null;
  }

  /**
   * @param {string} text
   * @param {{ onDone?: () => void }} [options]
   */
  speak(text, options = {}) {
    const { onDone } = options;
    const dataDir = this.paths.dataDir || __dirname;
    mkdirSync(dirname(join(dataDir, 'voice-speak.txt')), { recursive: true });
    const file = join(dataDir, 'voice-speak.txt');
    writeFileSync(file, text, 'utf8');
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SPEAK_SCRIPT, '-TextFile', file],
      { windowsHide: true, stdio: 'ignore' },
    );
    this.speakerChild = child;
    child.on('error', () => {
      if (this.speakerChild === child) this.speakerChild = null;
      onDone?.();
    });
    child.on('close', () => {
      if (this.speakerChild === child) this.speakerChild = null;
      onDone?.();
    });
    return child;
  }

  stopSpeak() {
    if (!this.speakerChild) return;
    try {
      killTree(this.speakerChild);
    } catch {
      /* ignore */
    }
    this.speakerChild = null;
  }
}

/* --------------------- Windows + sherpa-onnx 离线识别 --------------------- */

/**
 * 用 sherpa-onnx 替代系统自带的 System.Speech。
 *
 * 系统 zh-CN SAPI 对真人麦克风经常一条都不出；sherpa 的流式 zipformer
 * 在同一个麦克风上能正常识别。朗读仍复用 WindowsEngine 的 speak.ps1。
 */
class SherpaWindowsEngine extends WindowsEngine {
  constructor(options = {}) {
    super(options);
    this.name = 'windows-sherpa';
    this.logger = options.logger || null;
    this.capabilities = {
      ...this.capabilities,
      // 独立的小模型关键词检测；缺模型时仍可走整句识别兜底，不算彻底不可用。
      fastWake: SHERPA_KWS_FILES.every((file) => existsSync(join(SHERPA_MODELS_DIR, file))),
    };
  }

  spawnListener(mode, onEvent) {
    const child = spawn(
      process.execPath,
      [SHERPA_LISTENER, this.config.culture || 'zh-CN', this.config.wakeWord || '小坚果', mode],
      {
        windowsHide: true,
        // stdin 用于 PTT 松手时请求优雅收尾（finish），不能直接用 taskkill 丢掉最后半句。
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          ...(this.config.inputDevice ? { N0TS_INPUT_DEVICE: this.config.inputDevice } : {}),
        },
      },
    );
    let stderrTail = '';
    const tracked = attach(child, {
      onEvent,
      onError: (err) => onEvent({ type: 'error', message: err.message }),
      onStderr: (chunk) => {
        const text = String(chunk || '');
        stderrTail = `${stderrTail}${text}`.slice(-1200);
        try {
          this.logger?.warn?.('语音监听 stderr', { text: text.slice(-600) });
        } catch {
          /* ignore */
        }
      },
      onClose: (code) => {
        if (mode === 'wake') {
          if (this.wakeChild !== tracked) return;
          this.wakeChild = null;
        } else {
          if (this.pttChild !== tracked) return;
          this.pttChild = null;
        }
        const detail = stderrTail.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
        onEvent({ type: 'exit', code, mode, stderr: detail.slice(-300) });
      },
    });
    return tracked;
  }

  startWake(onEvent) {
    if (this.wakeChild) return;
    this.wakeChild = this.spawnListener('wake', onEvent);
  }

  stopWake() {
    const child = this.wakeChild;
    if (!child) return;
    this.wakeChild = null;
    try {
      killTree(child);
    } catch {
      /* ignore */
    }
  }

  startPtt(onEvent) {
    if (this.pttChild) return;
    this.pttChild = this.spawnListener('ptt', onEvent);
  }

  /** 请求监听器把未完成的语音片段冲刷并做最终识别；成功送达返回 true。 */
  writePcm(buffer) {
    const child = this.pttChild || this.wakeChild;
    if (!child?.stdin || child.stdin.destroyed || !child.stdin.writable || !buffer?.length) return false;
    try {
      child.stdin.write(`pcm:${Buffer.from(buffer).toString('base64')}\n`);
      return true;
    } catch {
      return false;
    }
  }

  drainPtt() {
    const child = this.pttChild;
    if (!child?.stdin || child.stdin.destroyed || !child.stdin.writable) return false;
    try {
      child.stdin.write('finish\n');
      return true;
    } catch {
      return false;
    }
  }

  stopPtt() {
    const child = this.pttChild;
    if (!child) return;
    this.pttChild = null;
    try {
      killTree(child);
    } catch {
      /* ignore */
    }
  }
}

/* --------------------------- 命令引擎（跨平台） --------------------------- */

export class CommandEngine {
  /**
   * sttCommand / ttsCommand 由用户配置，例如：
   *   stt: sherpa-onnx-offline ... 或 whisper-stream ...（JSON 行，或纯文本行）
   *   tts: piper --output-raw | aplay
   * sttFormat=lines 时把识别器打印的每一行都当成一句话（whisper.cpp 这类）。
   */
  constructor(options = {}) {
    this.name = 'command';
    this.platform = options.platform || process.platform;
    this.sttCommand = String(options.sttCommand || '').trim();
    this.ttsCommand = String(options.ttsCommand || '').trim();
    this.sttFormat = options.sttFormat === 'lines' ? 'lines' : 'json';
    this.capabilities = {
      wake: Boolean(this.sttCommand),
      ptt: Boolean(this.sttCommand),
      speak: Boolean(this.ttsCommand),
      interrupt: Boolean(this.ttsCommand),
      offline: true,
    };
    this.reason = this.sttCommand || this.ttsCommand ? '' : '没有配置语音命令';
    this.wakeChild = null;
    this.pttChild = null;
    this.speakerChild = null;
  }

  spawnCommand(command, mode, onEvent) {
    const shell = process.platform === 'win32' ? 'powershell.exe' : '/bin/sh';
    const args = process.platform === 'win32'
      ? ['-NoProfile', '-Command', command]
      : ['-c', command];
    return attach(spawn(shell, args, { windowsHide: true, env: { ...process.env, N0TS_VOICE_MODE: mode }, stdio: ['ignore', 'pipe', 'pipe'] }), {
      onEvent,
      format: this.sttFormat,
      onError: (err) => onEvent({ type: 'error', message: err.message }),
    });
  }

  startWake(onEvent) {
    if (!this.capabilities.wake || this.wakeChild) return;
    this.wakeChild = this.spawnCommand(this.sttCommand, 'wake', onEvent);
    this.wakeChild.on('close', () => {
      this.wakeChild = null;
    });
  }

  stopWake() {
    if (!this.wakeChild) return;
    try {
      killTree(this.wakeChild);
    } catch {
      /* ignore */
    }
    this.wakeChild = null;
  }

  startPtt(onEvent) {
    if (!this.capabilities.ptt || this.pttChild) return;
    this.pttChild = this.spawnCommand(this.sttCommand, 'ptt', onEvent);
    this.pttChild.on('close', () => {
      this.pttChild = null;
    });
  }

  stopPtt() {
    if (!this.pttChild) return;
    try {
      killTree(this.pttChild);
    } catch {
      /* ignore */
    }
    this.pttChild = null;
  }

  /**
   * @param {string} text
   * @param {{ onDone?: () => void }} [options]
   */
  speak(text, options = {}) {
    const { onDone } = options;
    if (!this.capabilities.speak) {
      onDone?.();
      return null;
    }
    const shell = process.platform === 'win32' ? 'powershell.exe' : '/bin/sh';
    const args = process.platform === 'win32'
      ? ['-NoProfile', '-Command', this.ttsCommand]
      : ['-c', this.ttsCommand];
    const child = spawn(shell, args, {
      windowsHide: true,
      env: { ...process.env, N0TS_TEXT: text },
      stdio: ['pipe', 'ignore', 'ignore'],
    });
    this.speakerChild = child;
    try {
      child.stdin?.end(text);
    } catch {
      /* ignore */
    }
    child.on('error', () => {
      if (this.speakerChild === child) this.speakerChild = null;
      onDone?.();
    });
    child.on('close', () => {
      if (this.speakerChild === child) this.speakerChild = null;
      onDone?.();
    });
    return child;
  }

  stopSpeak() {
    if (!this.speakerChild) return;
    try {
      killTree(this.speakerChild);
    } catch {
      /* ignore */
    }
    this.speakerChild = null;
  }
}

/* ------------------------ 只有朗读的系统引擎 ------------------------ */

class SystemSpeakEngine {
  constructor(options = {}) {
    this.name = options.name || 'system-speak';
    this.platform = options.platform || process.platform;
    this.command = options.command || '';
    this.args = options.args || (() => []);
    this.capabilities = { wake: false, ptt: false, speak: Boolean(this.command), interrupt: Boolean(this.command), offline: true };
    this.reason = this.command
      ? '已支持语音朗读；唤醒与识别需要配置 sttCommand（例如 sherpa-onnx 或 whisper.cpp）'
      : '当前系统没有可用的语音朗读命令';
    this.speakerChild = null;
  }

  startWake() {}
  stopWake() {}
  startPtt() {}
  stopPtt() {}

  /**
   * @param {string} text
   * @param {{ onDone?: () => void }} [options]
   */
  speak(text, options = {}) {
    const { onDone } = options;
    if (!this.command) {
      onDone?.();
      return null;
    }
    const child = spawn(this.command, [...this.args(), text], { stdio: 'ignore', windowsHide: true });
    this.speakerChild = child;
    child.on('error', () => {
      if (this.speakerChild === child) this.speakerChild = null;
      onDone?.();
    });
    child.on('close', () => {
      if (this.speakerChild === child) this.speakerChild = null;
      onDone?.();
    });
    return child;
  }

  stopSpeak() {
    if (!this.speakerChild) return;
    try {
      killTree(this.speakerChild);
    } catch {
      /* ignore */
    }
    this.speakerChild = null;
  }
}

/* ------------------------------ 选择引擎 ------------------------------ */

/**
 * 试运行一段识别命令，最多 5 秒，返回它是否真的吐出了句子。
 * 设置页的「测试命令」用它，免得用户配错了还以为是自己说话太小声。
 * @param {{ command?: string, format?: 'json'|'lines', seconds?: number }} [options]
 */
export function testRecognitionCommand(options = {}) {
  const command = String(options.command || '').trim();
  const format = options.format === 'lines' ? 'lines' : 'json';
  const seconds = Math.min(15, Math.max(1, Number(options.seconds) || 5));
  if (!command) return Promise.resolve({ ok: false, reason: 'empty', error: '命令为空', events: [], stderr: '' });

  return new Promise((resolve) => {
    const shell = process.platform === 'win32' ? 'powershell.exe' : '/bin/sh';
    const args = process.platform === 'win32' ? ['-NoProfile', '-Command', command] : ['-c', command];
    const events = [];
    let stderr = '';
    let settled = false;
    let child = null;

    const finish = (reason, error = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (child) killTree(child);
      } catch {
        /* ignore */
      }
      resolve({
        ok: events.some((event) => event.type === 'text' && event.text),
        // 已经识别到句子时，超时只是「我们主动停了」；不要报成失败原因
        reason: events.some((event) => event.type === 'text' && event.text) && (reason === 'timeout' || reason === 'closed')
          ? 'captured'
          : reason,
        error,
        events: events.slice(0, 20),
        stderr: stderr.slice(-1000),
      });
    };

    const timer = setTimeout(() => finish('timeout'), seconds * 1000);

    try {
      child = spawn(shell, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      finish('error', err.message);
      return;
    }

    attach(child, {
      format,
      onEvent: (event) => {
        events.push(event);
        if (events.filter((item) => item.type === 'text' && item.text).length >= 3) finish('ok');
      },
      onStderr: (chunk) => {
        stderr = `${stderr}${chunk}`.slice(-2000);
      },
      onError: (err) => finish('error', err.message),
      onClose: () => finish('closed'),
    });
  });
}

/**
 * @param {{ platform?: string, config?: any, paths?: any, logger?: any, probe?: (name: string, platform?: string) => boolean }} [options]
 */
export function createEngine(options = {}) {
  const platform = options.platform || process.platform;
  const config = options.config || {};
  const probe = options.probe || hasCommand;
  const sttCommand = String(config.sttCommand || '').trim();
  const ttsCommand = String(config.ttsCommand || '').trim();

  // 1) 显式命令优先：用户装了 sherpa-onnx / whisper.cpp 就用它
  if (sttCommand || ttsCommand) {
    return new CommandEngine({ platform, sttCommand, ttsCommand, sttFormat: config.sttFormat });
  }

  // 2) Windows：优先 sherpa-onnx（模型 + ffmpeg 都在），否则退回 System.Speech
  if (platform === 'win32' && existsSync(LISTEN_SCRIPT) && existsSync(SPEAK_SCRIPT)) {
    if (sherpaReady(platform, probe)) {
      return new SherpaWindowsEngine({ config, paths: options.paths, logger: options.logger });
    }
    return new WindowsEngine({ config, paths: options.paths });
  }

  // 3) macOS / Linux：系统 TTS，识别留给 sttCommand
  if (platform === 'darwin' && probe('say', platform)) {
    return new SystemSpeakEngine({ name: 'macos-say', platform, command: 'say', args: () => config.voiceName ? ['-v', String(config.voiceName)] : [] });
  }
  /** @type {Array<[string, () => string[]]>} */
  const linuxTts = [
    ['spd-say', () => ['-w']],
    ['espeak-ng', () => ['-v', String(config.culture || 'zh')]],
    ['espeak', () => ['-v', String(config.culture || 'zh')]],
  ];
  for (const [command, args] of linuxTts) {
    if (probe(command, platform)) return new SystemSpeakEngine({ name: `linux-${command}`, platform, command, args });
  }

  return new SystemSpeakEngine({ name: 'none', platform, command: '' });
}
