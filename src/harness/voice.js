/**
 * 语音：唤醒词 / 按键说话 / 朗读 / 打断。
 *
 * 这个文件只做「状态机与规则」，具体怎么听、怎么说交给引擎（见 voice/engines.js）：
 *   - Windows：System.Speech（离线、中文），能力最全；
 *   - macOS/Linux：系统朗读开箱可用，识别需要配置 `voice.sttCommand`；
 *   - 任何平台都可以配置命令引擎，接 sherpa-onnx / whisper.cpp / piper。
 *
 * 不会假装能干做不到的事：能力矩阵在 `status().capabilities` 里如实返回，
 * 缺什么就把原因放在 `status().reason`。
 *
 * 声纹没有做：System.Speech 不提供说话人验证，需要额外的声纹模型。
 */
import { N0tsError } from '../core/errors.js';
import { createEngine } from './voice/engines.js';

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

/** 简单判断识别文本是不是刚才朗读内容的回声。 */
function looksLikeEcho(text, spoken) {
  const clean = (value) => String(value || '').replace(/[\s，。！？、,.!?]/g, '');
  const left = clean(text);
  const right = clean(spoken);
  if (left.length < 3 || right.length < 3) return false;
  if (left === right || right.includes(left) || left.includes(right)) return true;
  const set = new Set([...right]);
  let overlap = 0;
  for (const char of left) if (set.has(char)) overlap += 1;
  return overlap / Math.max(left.length, right.length) > 0.72;
}

const WAKE_WINDOW_MS = 8000;

export class VoiceService {
  /**
   * @param {{ core?: any, engine?: any, platform?: string }} [options]
   */
  constructor({ core, engine, platform } = {}) {
    this.core = core;
    this.platform = platform || process.platform;
    this.engine = engine || this.createEngine();
    this.listening = false;
    this.pttActive = false;
    this.pttTimer = null;
    this.awaitingUntil = 0;
    this.lastError = '';
    this.speaking = false;
    this.speakGeneration = 0;
    this.speechQueue = [];
    this.listener = null;
    this.bound = false;
    this.phase = 'idle';
    this.conversationUntil = 0;
    this.lastSpoken = '';
    this.spokenAt = 0;
    this.speakTimer = null;
    this.conversationTimer = null;
  }

  config() {
    return this.core?.state?.voice?.() || { enabled: false };
  }

  createEngine() {
    return createEngine({
      platform: this.platform,
      config: this.config(),
      paths: this.core?.paths,
      logger: this.core?.logger,
    });
  }

  get capabilities() {
    return this.engine?.capabilities || { wake: false, ptt: false, speak: false, interrupt: false };
  }

  get supported() {
    const capabilities = this.capabilities;
    return Boolean(capabilities.wake || capabilities.ptt || capabilities.speak);
  }

  status() {
    const config = this.config();
    return {
      supported: this.supported,
      running: this.listening,
      enabled: Boolean(config.enabled),
      wakeWord: config.wakeWord || '坚果',
      culture: config.culture || 'zh-CN',
      autoSpeak: config.autoSpeak !== false,
      ttsProvider: config.ttsProvider === 'system' ? 'system' : 'edge',
      edgeVoice: config.edgeVoice || 'zh-CN-XiaoxiaoNeural',
      edgeRate: Number(config.edgeRate) || 0,
      continuous: config.continuous !== false,
      bargeIn: config.bargeIn !== false,
      echoGuard: config.echoGuard !== false,
      phase: this.phase || 'idle',
      conversation: Boolean(this.conversationUntil && Date.now() < this.conversationUntil),
      hotkey: config.hotkey || 'Ctrl+Shift+Space',
      sttCommand: config.sttCommand || '',
      sttFormat: config.sttFormat === 'lines' ? 'lines' : 'json',
      ttsCommand: config.ttsCommand || '',
      ptt: this.pttActive,
      speaking: this.speaking,
      platform: this.platform,
      engine: this.engine?.name || 'none',
      capabilities: { ...this.capabilities },
      reason: this.engine?.reason || '',
      lastError: this.lastError,
    };
  }

  emitState() {
    try {
      this.core?.events?.emit?.('chat.event', { type: 'voice.state', voice: this.status() });
    } catch {
      /* 事件总线不可用不影响语音 */
    }
  }

  start() {
    const config = this.config();
    if (!config.enabled) return this.status();
    if (!this.capabilities.wake) {
      this.lastError = this.engine?.reason || '当前平台不支持唤醒词，可用按键说话';
      return this.status();
    }
    if (this.listening) return this.status();

    this.lastError = '';
    this.engine.startWake((event) => this.onEngineEvent(event));
    this.listening = true;
    this.phase = 'listening';
    this.bindEvents();
    this.emitState();
    return this.status();
  }

  stop() {
    this.stopPtt();
    this.interrupt();
    this.engine?.stopWake?.();
    this.engine?.stopSpeak?.();
    this.listening = false;
    if (this.listener) {
      this.core?.events?.off?.('chat.event', this.listener);
      this.listener = null;
      this.bound = false;
    }
    if (this.speakTimer) clearTimeout(this.speakTimer);
    this.speakTimer = null;
    this.speechQueue = [];
    this.phase = 'idle';
    this.conversationUntil = 0;
    if (this.conversationTimer) clearTimeout(this.conversationTimer);
    this.conversationTimer = null;
    this.emitState();
    return this.status();
  }

  restart() {
    this.stop();
    // 配置可能变了（唤醒词、识别语言、命令），重建引擎再启动。
    this.engine = this.createEngine();
    return this.start();
  }

  bindEvents() {
    if (this.bound || !this.core?.events?.on) return;
    this.bound = true;
    this.listener = (event) => this.onChatEvent(event);
    this.core.events.on('chat.event', this.listener);
  }

  /** 按键说话：不喊唤醒词，直接进入指令窗口。 */
  arm(seconds = 8) {
    return this.startPtt(seconds);
  }

  /** 按住说话：不要求开启常驻语音，单独启动一次识别。 */
  startPtt(seconds = 25) {
    if (!this.capabilities.ptt) {
      throw new N0tsError(this.engine?.reason || '当前平台没有可用的语音识别', { code: 'voice_unsupported', status: 400 });
    }
    // 按下说话先打断正在朗读的回复——这是「能插话」的关键。
    this.interrupt();

    const timeout = Math.max(5, Math.min(30, Number(seconds) || 25));
    this.lastError = '';
    this.pttActive = true;
    this.awaitingUntil = Date.now() + timeout * 1000;

    if (!this.listening) {
      // 没开常驻监听时，单独为这次按键说话起一个识别进程。
      this.engine.startPtt((event) => this.onEngineEvent(event));
    }
    if (this.pttTimer) clearTimeout(this.pttTimer);
    this.pttTimer = setTimeout(() => this.stopPtt(), timeout * 1000);
    this.pttTimer.unref?.();
    this.phase = 'listening';
    this.emitState();
    return { ...this.status(), awaiting: true, until: new Date(this.awaitingUntil).toISOString() };
  }

  stopPtt() {
    if (this.pttTimer) clearTimeout(this.pttTimer);
    this.pttTimer = null;
    if (this.pttActive && !this.listening) this.engine?.stopPtt?.();
    this.pttActive = false;
    this.awaitingUntil = 0;
    if (!this.listening && this.phase !== 'speaking') this.phase = 'idle';
    this.emitState();
    return this.status();
  }

  /** 引擎事件：统一成 {type: text|wake|error|ready}。 */
  onEngineEvent(event) {
    if (!event || typeof event !== 'object') return;
    if (event.type === 'error') {
      this.lastError = String(event.message || '语音识别器不可用').slice(0, 300);
      this.phase = 'error';
      if (this.pttActive) this.stopPtt();
      this.emitState();
      return;
    }
    if (event.type === 'ready') {
      this.lastError = '';
      return;
    }
    if (event.type === 'wake') {
      this.handleEvent({ grammar: 'wake', text: event.text });
      return;
    }
    if (event.type === 'text' && event.text) {
      this.handleEvent({ grammar: event.grammar || 'dictation', text: event.text });
    }
  }

  armConversation(ms = 120_000) {
    const config = this.config();
    if (config.continuous === false) return;
    this.conversationUntil = Date.now() + ms;
    if (this.conversationTimer) clearTimeout(this.conversationTimer);
    this.conversationTimer = setTimeout(() => this.endConversation(), ms);
    this.conversationTimer.unref?.();
  }

  endConversation() {
    if (this.conversationTimer) clearTimeout(this.conversationTimer);
    this.conversationTimer = null;
    this.conversationUntil = 0;
    this.awaitingUntil = 0;
    if (!this.speaking) {
      this.phase = 'idle';
      this.emitState();
    }
  }

  handleEvent(event) {
    const config = this.config();
    if (!config.enabled && !this.pttActive) return;
    if (this.pttActive && event.grammar === 'wake') return;
    if (event.grammar === 'wake') {
      const now = Date.now();
      this.awaitingUntil = now + WAKE_WINDOW_MS;
      this.armConversation(120_000);
      this.phase = 'listening';
      this.emitState();
      return;
    }
    this.handleText(event.text);
  }

  handleText(text) {
    const config = this.config();
    const spoken = String(text || '').trim();
    if (!spoken) return;
    if (this.pttActive) {
      this.pttActive = false;
      this.awaitingUntil = 0;
      this.armConversation(120_000);
      this.send(spoken);
      return;
    }
    if (!config.enabled) return;
    const now = Date.now();
    if (config.bargeIn !== false && this.speaking && config.echoGuard !== false
      && now - this.spokenAt < 30_000 && looksLikeEcho(spoken, this.lastSpoken)) {
      return;
    }
    const wake = parseWake(spoken, config.wakeWord);
    if (wake.woke) {
      this.armConversation(120_000);
      this.awaitingUntil = now + WAKE_WINDOW_MS;
      if (wake.command) this.send(wake.command);
      else {
        this.phase = 'listening';
        this.emitState();
      }
      return;
    }
    if (now < this.awaitingUntil || now < this.conversationUntil) {
      this.awaitingUntil = 0;
      this.send(spoken);
    }
  }

  send(text) {
    const value = String(text || '').trim();
    if (!value) return;
    // 用户插话：先停朗读和当前模型回合，再开新的一轮。
    this.interrupt();
    const chat = this.core?.chat;
    if (chat?.active) {
      try { chat.stop(); } catch { /* ignore */ }
    }
    this.phase = 'thinking';
    this.armConversation(120_000);
    this.emitState();
    chat?.send?.({ text: value }).catch(() => {});
  }

  onChatEvent(event) {
    const config = this.config();
    if (!config.enabled || config.autoSpeak === false) return;
    if (event.type === 'message' && event.message?.role === 'assistant' && event.message.kind === 'text') {
      const text = String(event.message.text || '').trim();
      if (!text || text === '已停止。') return;
      if (config.ttsProvider === 'edge') this.speakClient(text);
      else this.speak(text);
    }
  }

  speakClient(text) {
    const value = String(text || '').trim();
    if (!value) return;
    this.speaking = true;
    this.phase = 'speaking';
    this.lastSpoken = value;
    this.spokenAt = Date.now();
    try {
      this.core?.events?.emit?.('chat.event', { type: 'voice.speak', text: value });
    } catch {
      /* ignore */
    }
    if (this.speakTimer) clearTimeout(this.speakTimer);
    this.speakTimer = setTimeout(() => this.doneSpeaking(), Math.max(15_000, value.length * 260));
    this.speakTimer.unref?.();
    this.emitState();
  }

  doneSpeaking() {
    if (this.speakTimer) clearTimeout(this.speakTimer);
    this.speakTimer = null;
    if (!this.speaking) return;
    this.speaking = false;
    const config = this.config();
    if (config.continuous !== false && Date.now() < this.conversationUntil) {
      this.phase = 'listening';
      this.awaitingUntil = Date.now() + 60_000;
      this.armConversation(120_000);
    } else {
      this.phase = 'idle';
      this.awaitingUntil = 0;
      this.conversationUntil = 0;
    }
    this.emitState();
  }

  speak(text) {
    const value = String(text || '').trim();
    if (!value || !this.capabilities.speak) return;
    if (this.speaking) {
      this.speechQueue.push(value);
      return;
    }
    this.speaking = true;
    this.phase = 'speaking';
    this.lastSpoken = value;
    this.spokenAt = Date.now();
    this.emitState();
    const generation = (this.speakGeneration || 0) + 1;
    this.speakGeneration = generation;
    this.engine.speak(value, {
      onDone: () => {
        if (generation !== this.speakGeneration) return;
        const next = this.speechQueue.shift();
        if (next) {
          this.speaking = false;
          this.speak(next);
          return;
        }
        this.doneSpeaking();
      },
    });
  }

  /** 立即停止朗读并清空待播队列。 */
  interrupt() {
    this.speakGeneration = (this.speakGeneration || 0) + 1;
    this.speechQueue = [];
    if (this.speakTimer) clearTimeout(this.speakTimer);
    this.speakTimer = null;
    try {
      this.core?.events?.emit?.('chat.event', { type: 'voice.stop' });
    } catch {
      /* ignore */
    }
    if (!this.speaking) return false;
    this.engine?.stopSpeak?.();
    this.speaking = false;
    this.phase = 'listening';
    this.emitState();
    return true;
  }
}
