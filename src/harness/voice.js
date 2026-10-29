/**
 * 语音：Windows 离线唤醒 + 识别 + 朗读（System.Speech）。
 *
 * - listen.ps1 常驻监听，把识别结果按 JSON 行输出；
 * - 文本里出现唤醒词就开始接收命令（唤醒词+命令在同一句也可以）；
 * - 助手最终回复通过 speak.ps1 朗读。
 *
 * 声纹没有做：System.Speech 不提供说话人验证，需要额外的声纹模型。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { N0tsError } from '../core/errors.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LISTEN_SCRIPT = join(__dirname, '..', 'voice', 'listen.ps1');
const SPEAK_SCRIPT = join(__dirname, '..', 'voice', 'speak.ps1');

/** 从一句话里找唤醒词（支持逗号分隔的多个别名），返回是否唤醒与剩余命令。 */
export function parseWake(text, wakeWord = '坚果') {
  const value = String(text || '').trim();
  const words = String(wakeWord || '坚果')
    .split(/[,;，；]/)
    .map((word) => word.trim())
    .filter(Boolean);
  for (const word of words) {
    const index = value.indexOf(word);
    if (index < 0) continue;
    const rest = `${value.slice(0, index)} ${value.slice(index + word.length)}`
      .replace(/[，。！？、,.!?]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { woke: true, command: rest };
  }
  return { woke: false, command: '' };
}

export class VoiceService {
  constructor({ core }) {
    this.core = core;
    this.supported = process.platform === 'win32' && existsSync(LISTEN_SCRIPT) && existsSync(SPEAK_SCRIPT);
    this.child = null;
    this.listener = null;
    this.speaker = null;
    this.buffer = '';
    this.awaitingUntil = 0;
    this.lastError = '';
    this.speechQueue = [];
    this.bound = false;
  }

  status() {
    const config = this.core.state?.voice?.() || { enabled: false };
    return {
      supported: this.supported,
      running: Boolean(this.child),
      enabled: Boolean(config.enabled),
      wakeWord: config.wakeWord || '坚果',
      culture: config.culture || 'zh-CN',
      autoSpeak: config.autoSpeak !== false,
      lastError: this.lastError,
    };
  }

  start() {
    if (!this.supported || this.child) return this.status();
    const config = this.core.state.voice();
    if (!config.enabled) return this.status();

    this.lastError = '';
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LISTEN_SCRIPT, config.culture || 'zh-CN', config.wakeWord || '坚果'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => this.onData(chunk));
    child.stderr.on('data', (chunk) => {
      this.lastError = String(chunk).trim().slice(0, 300);
    });
    child.on('error', (err) => {
      this.lastError = err.message;
      if (this.child === child) this.child = null;
    });
    child.on('close', () => {
      if (this.child === child) this.child = null;
    });
    if (!this.bound) {
      this.bound = true;
      this.listener = (event) => this.onChatEvent(event);
      this.core.events.on('chat.event', this.listener);
    }
    return this.status();
  }

  stop() {
    if (this.child) {
      try {
        this.child.kill();
      } catch {
        /* ignore */
      }
      this.child = null;
    }
    if (this.speaker) {
      try {
        this.speaker.kill();
      } catch {
        /* ignore */
      }
      this.speaker = null;
    }
    if (this.listener) {
      this.core.events.off?.('chat.event', this.listener);
      this.listener = null;
      this.bound = false;
    }
    this.speechQueue = [];
    return this.status();
  }

  restart() {
    this.stop();
    return this.start();
  }

  /** 按键说话：不喊唤醒词，直接进入 8 秒指令窗口。 */
  arm(seconds = 8) {
    if (!this.supported) {
      throw new N0tsError('当前系统不支持语音（仅 Windows）', { code: 'voice_unsupported', status: 400 });
    }
    const config = this.core.state.voice();
    if (!config.enabled) {
      throw new N0tsError('先在设置里开启语音，再使用按键说话', { code: 'voice_disabled', status: 400 });
    }
    if (!this.child) this.start();
    if (!this.child) {
      throw new N0tsError(this.lastError || '麦克风启动失败', { code: 'voice_no_mic', status: 500 });
    }
    this.awaitingUntil = Date.now() + Math.max(3, Math.min(30, Number(seconds) || 8)) * 1000;
    return { ...this.status(), awaiting: true, until: new Date(this.awaitingUntil).toISOString() };
  }

  onData(chunk) {
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() || '';
    for (const line of lines) {
      const text = line.trim();
      if (!text) continue;
      try {
        const event = JSON.parse(text);
        if (event.type === 'text') this.handleEvent(event);
        if (event.type === 'error') this.lastError = String(event.message || '语音识别器不可用');
        if (event.type === 'ready') this.lastError = '';
      } catch {
        /* 非 JSON 输出忽略 */
      }
    }
  }

  handleEvent(event) {
    const config = this.core.state.voice();
    if (!config.enabled) return;
    if (event.grammar === 'wake') {
      this.awaitingUntil = Date.now() + 8000;
      return;
    }
    this.handleText(event.text);
  }

  handleText(text) {
    const config = this.core.state.voice();
    if (!config.enabled) return;
    const now = Date.now();
    const wake = parseWake(text, config.wakeWord);
    if (wake.woke) {
      if (wake.command) {
        this.awaitingUntil = 0;
        this.send(wake.command);
      } else {
        this.awaitingUntil = now + 8000;
      }
      return;
    }
    if (now < this.awaitingUntil) {
      this.awaitingUntil = 0;
      this.send(String(text || '').trim());
    }
  }

  send(text) {
    if (!text || this.core.chat?.active) return;
    this.core.chat.send({ text }).catch(() => {});
  }

  onChatEvent(event) {
    const config = this.core.state.voice();
    if (!config.enabled || config.autoSpeak === false) return;
    if (event.type === 'message' && event.message?.role === 'assistant' && event.message.kind === 'text') {
      this.speak(event.message.text);
    }
  }

  speak(text) {
    const value = String(text || '').trim();
    if (!value || !this.supported) return;
    if (this.speaking) {
      this.speechQueue.push(value);
      return;
    }
    const file = join(this.core.paths.dataDir, 'voice-speak.txt');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value, 'utf8');
    this.speaking = true;
    this.speaker = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SPEAK_SCRIPT, '-TextFile', file],
      { windowsHide: true, stdio: 'ignore' },
    );
    this.speaker.on('close', () => {
      this.speaker = null;
      this.speaking = false;
      const next = this.speechQueue.shift();
      if (next) this.speak(next);
    });
  }
}
