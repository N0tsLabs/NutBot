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
 * 声纹：真声学声纹需要额外模型；这里提供「文字声纹（最小版本）」——对识别文本做字符
 * trigram 相似度，作为减少误唤醒的辅助信号（不是安全边界，见 voice/voiceprint.js）。
 */
import { N0tsError } from '../core/errors.js';
import { createEngine } from './voice/engines.js';
import { voiceprintCheck } from './voice/voiceprint.js';

/**
 * 语音模型在真人/噪声下常见的近音误识别。
 * 只用于“唤醒匹配”，不改变界面上显示的真实识别结果；
 * 这样用户仍能看到模型到底听成了什么，同时不容易因为一个字而唤不醒。
 */
const WAKE_VARIANTS = {
  小坚果: ['小结果', '小金果', '小仙果', '小结', '小见果'],
  小豆: ['小洞', '小斗', '小逗', '晓豆'],
  坚果: ['小坚果'],
  贾维斯: ['加维斯', '杰维斯'],
};

/** 显示时把已知的唤醒词近音写法还原成正式名字；只纠正名字，不改后面的句子。 */
function normalizeWakeText(text, wakeWord) {
  let value = String(text || '').trim();
  if (!value) return value;
  const words = String(wakeWord || '坚果')
    .split(/[,;，；]/)
    .map((word) => word.trim())
    .filter(Boolean);
  for (const word of words) {
    for (const variant of WAKE_VARIANTS[word] || []) {
      if (value.includes(variant)) value = value.replace(variant, word);
    }
  }
  return value;
}

/** 从一句话里找唤醒词（支持逗号分隔的多个别名），返回是否唤醒与剩余命令。 */
export function parseWake(text, wakeWord = '坚果') {
  const value = String(text || '').trim();
  const words = String(wakeWord || '坚果')
    .split(/[,;，；]/)
    .map((word) => word.trim())
    .filter(Boolean);
  const expanded = [];
  for (const word of words) {
    if (!expanded.includes(word)) expanded.push(word);
    for (const variant of WAKE_VARIANTS[word] || []) {
      if (!expanded.includes(variant)) expanded.push(variant);
    }
  }
  for (const word of expanded) {
    // 只认句首唤醒词，避免背景声里随机出现「小豆」就误触发。
    if (!value.startsWith(word)) continue;
    const rest = value.slice(word.length)
      .replace(/^[，。！？、,.!?\s]+/, '')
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

/** 过滤 VAD 切出来的短噪音、纯标点和常见 ASR 幻听。 */
function isUsableSpeech(text, allowShort = false) {
  const value = String(text || '').trim();
  if (!value) return false;
  if (!/[\u4e00-\u9fa5a-zA-Z0-9]/.test(value)) return false;
  const compact = value.replace(/[\s，。！？、,.!?~～…：:；;“”"'（）()【】\[\]-]/g, '');
  if (!compact) return false;
  if (!allowShort && compact.length < 2) return false;
  if (/^(谢谢|感谢|字幕|点赞|订阅|转发|关注|啊啊|嗯嗯|哦哦|喂喂|好的|ok|okay)$/i.test(compact)) return false;
  if (compact.length > 120) return false;
  return true;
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
    this.lastHeard = '';
    this.lastHeardAt = 0;
    this.heardHistory = [];
    this.partial = '';
    this.partialAt = 0;
    this.inputDevice = '';
    this.level = null;
    this.spectrum = [];
    this.consoleOpen = false;
    this.consoleActive = false;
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
      chatEnabled: config.chatEnabled === true,
      directChat: config.directChat === true,
      consoleOnly: config.consoleOnly === true,
      consoleOpen: this.consoleOpen,
      consoleActive: this.consoleActive,
      inputDevice: this.inputDevice,
      inputDeviceSetting: config.inputDevice || '',
      voiceprintEnabled: config.voiceprintEnabled === true,
      voiceprintEnrolled: Boolean(config.voiceprintPrint),
      voiceprintSamples: Number(config.voiceprintSamples) || 0,
      voiceprintThreshold: Number(config.voiceprintThreshold) || 0.6,
      voiceprintNote: '文字声纹（非声学），只用于减少误唤醒，不是安全边界',
      level: this.level,
      spectrum: this.spectrum,
      partial: this.partial,
      lastHeard: this.lastHeard,
      lastHeardAt: this.lastHeardAt ? new Date(this.lastHeardAt).toISOString() : null,
      heardHistory: this.heardHistory.slice(-8),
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
    if (config.consoleOnly === true && !this.consoleOpen) return this.status();
    if (!this.capabilities.wake) {
      this.lastError = this.engine?.reason || '当前平台不支持唤醒词，可用按键说话';
      return this.status();
    }
    if (this.listening) return this.status();

    this.lastError = '';
    this.engine.startWake((event) => this.onEngineEvent(event));
    this.listening = true;
    this.phase = 'loading';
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
    this.partial = '';
    this.partialAt = 0;
    this.lastSentText = '';
    this.lastSentAt = 0;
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

  /**
   * 中控台窗口的开/关与聚焦状态。
   * - 打开：启动常驻监听（如果语音已启用）；
   * - 关闭：停止监听，麦克风完全释放；
   * - 失焦：继续预热监听，但不接收/发送语音，避免主对话页误收背景声。
   * @param {{ open?: boolean, focused?: boolean }} [presence]
   */
  setConsolePresence({ open, focused } = {}) {
    const config = this.config();
    const wasOpen = this.consoleOpen;
    this.consoleOpen = Boolean(open);
    this.consoleActive = Boolean(open && focused);
    if (config.consoleOnly === true) {
      if (this.consoleOpen) {
        if (config.enabled && !this.listening) this.start();
      } else if (wasOpen || this.listening) {
        this.stop();
      }
    }
    this.emitState();
    return this.status();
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
      if (event.device) this.inputDevice = String(event.device).slice(0, 200);
      if (this.listening) this.phase = 'listening';
      this.emitState();
      return;
    }
    if (event.type === 'partial') {
      // AI 正在朗读时，麦克风收到的 partial 很可能是扬声器回声，不往“你”里显示。
      if (this.speaking) return;
      this.partial = String(event.text || '').trim();
      this.partialAt = Date.now();
      try {
        this.core?.events?.emit?.('chat.event', {
          type: 'voice.partial',
          text: this.partial,
          at: new Date(this.partialAt).toISOString(),
        });
      } catch {
        /* 事件总线不可用不影响识别 */
      }
      return;
    }
    if (event.type === 'level') {
      this.level = {
        rms: Number(event.rms) || 0,
        peak: Number(event.peak) || 0,
        dc: Number(event.dc) || 0,
        at: Date.now(),
      };
      try {
        this.core?.events?.emit?.('chat.event', { type: 'voice.level', ...this.level });
      } catch {
        /* ignore */
      }
      return;
    }
    if (event.type === 'spectrum') {
      this.spectrum = Array.isArray(event.bins) ? event.bins.map((value) => Number(value) || 0) : [];
      try {
        this.core?.events?.emit?.('chat.event', { type: 'voice.spectrum', bins: this.spectrum });
      } catch {
        /* ignore */
      }
      return;
    }
    if (event.type === 'exit') {
      this.onEngineExit(event);
      return;
    }
    if (event.type === 'wake') {
      if (this.isEcho(event.text)) return;
      this.rememberHeard(event.text);
      this.handleEvent({ grammar: 'wake', text: event.text });
      return;
    }
    if (event.type === 'text' && event.text) {
      if (this.isEcho(event.text)) return;
      this.rememberHeard(event.text);
      this.handleEvent({ grammar: event.grammar || 'dictation', text: event.text });
    }
  }

  /** 当前识别结果是不是扬声器里刚播出的 AI 回复（防止自问自答）。 */
  isEcho(text) {
    const config = this.config();
    if (config.echoGuard === false) return false;
    if (!this.lastSpoken) return false;
    if (Date.now() - this.spokenAt > 45_000) return false;
    return looksLikeEcho(text, this.lastSpoken);
  }

  /** 记录识别到的原文，方便设置页和排查「它到底听到了什么」。 */
  rememberHeard(text) {
    const value = normalizeWakeText(text, this.config().wakeWord);
    if (!value) return;
    this.lastHeard = value;
    this.lastHeardAt = Date.now();
    this.partial = '';
    this.partialAt = 0;
    const entry = { text: value, at: new Date(this.lastHeardAt).toISOString() };
    this.heardHistory.push(entry);
    if (this.heardHistory.length > 20) this.heardHistory.shift();
    try {
      this.core?.events?.emit?.('chat.event', { type: 'voice.heard', ...entry });
    } catch {
      /* 事件总线不可用不影响识别 */
    }
  }

  /** 识别进程退出：让状态如实反映「监听已经不在」，而不是一直显示 listening。 */
  onEngineExit(event) {
    this.partial = '';
    this.partialAt = 0;
    if (event?.mode === 'ptt') {
      this.pttActive = false;
      this.awaitingUntil = 0;
      if (this.phase === 'listening') this.phase = 'idle';
      this.emitState();
      return;
    }
    this.listening = false;
    if (this.phase === 'listening') this.phase = 'idle';
    if (!this.lastError) {
      const code = event?.code ? `（code ${event.code}）` : '';
      const detail = event?.stderr ? `：${String(event.stderr).slice(0, 240)}` : '';
      this.lastError = `语音监听已退出${code}${detail}`;
    }
    this.emitState();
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
    // 中控台限定模式：窗口失焦时忽略背景声，但用户按键说话是明确意图，必须放行。
    if (config.consoleOnly === true && !this.consoleActive && !this.pttActive) return;
    // 语音先只做识别展示，不自动送进对话；独立语音页里可以安全地看识别率。
    // 即使不送对话，听到唤醒词时也让状态变成「正在听」，方便确认唤醒是否命中。
    if (config.chatEnabled !== true) {
      const woke = event.grammar === 'wake' || parseWake(event.text, config.wakeWord).woke;
      if (woke) {
        this.phase = 'listening';
        this.emitState();
      }
      return;
    }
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
    if (config.consoleOnly === true && !this.consoleActive && !this.pttActive) return;
    if (config.chatEnabled !== true) return;
    // 回声保护要在 directChat 之前：否则 AI 会把扬声器里自己的回复再发一遍。
    if (this.isEcho(spoken)) return;
    if (!isUsableSpeech(spoken, this.pttActive)) return;
    // 文字声纹：开启且已录入时，相似度太低就当作「不是本人 / 误触发」忽略。
    if (config.voiceprintEnabled === true && config.voiceprintPrint) {
      const check = voiceprintCheck(spoken, config);
      if (check.checked && !check.passed) {
        try {
          this.core?.events?.emit?.('chat.event', { type: 'voice.voiceprint', similarity: check.similarity, threshold: check.threshold, text: spoken });
        } catch { /* ignore */ }
        this.lastError = '';
        return;
      }
    }
    const now = Date.now();
    if (config.directChat === true) {
      // 中控台是主动对话界面：听到什么就发什么，不再要求唤醒词。
      const wake = parseWake(spoken, config.wakeWord);
      const command = wake.woke ? wake.command : spoken;
      if (!command || !isUsableSpeech(command, true)) {
        this.phase = 'listening';
        this.emitState();
        return;
      }
      this.pttActive = false;
      this.awaitingUntil = 0;
      this.armConversation(120_000);
      this.send(command, { allowShort: true });
      return;
    }
    if (this.pttActive) {
      this.pttActive = false;
      this.awaitingUntil = 0;
      this.armConversation(120_000);
      this.send(spoken, { allowShort: true });
      return;
    }
    if (!config.enabled) return;
    const wake = parseWake(spoken, config.wakeWord);
    if (wake.woke) {
      this.armConversation(120_000);
      this.awaitingUntil = now + WAKE_WINDOW_MS;
      if (wake.command && isUsableSpeech(wake.command)) this.send(wake.command);
      else {
        this.phase = 'listening';
        this.emitState();
      }
      return;
    }
    if (now < this.awaitingUntil || now < this.conversationUntil) {
      this.awaitingUntil = 0;
      if (isUsableSpeech(spoken)) this.send(spoken);
    }
  }

  send(text, options = {}) {
    const value = String(text || '').trim();
    if (!value) return;
    if (!isUsableSpeech(value, Boolean(options.allowShort))) return;
    const now = Date.now();
    // 同一句噪音/幻听在短时间内重复出现时只处理一次。
    if (value === this.lastSentText && now - this.lastSentAt < 15_000) return;
    this.lastSentText = value;
    this.lastSentAt = now;
    // 用户插话：先停朗读和当前模型回合，再开新的一轮。
    this.interrupt();
    const chat = this.core?.chat;
    if (chat?.active) {
      try { chat.stop(); } catch { /* ignore */ }
    }
    this.phase = 'thinking';
    this.armConversation(120_000);
    this.emitState();

    // 本地优先：语音和网页输入走同一条本地链路。
    // 服务器只负责后台同步，不能当成交互入口——否则离线时说「你好」只会卡在重连上。
    const payload = { text: value, interrupt: true };
    const request = this.startLocalChat(chat, payload, 6);

    return Promise.resolve(request).then(() => {
      // 本地回合结束后 chat.event 会推 run.start / delta / message，朗读由 onChatEvent 接。
    }).catch((err) => {
      this.lastError = `发送失败：${err?.message || err}`.slice(0, 300);
      this.phase = this.listening ? 'listening' : 'idle';
      this.emitState();
      try {
        this.core?.logger?.error?.('语音发送失败', { error: this.lastError, text: value.slice(0, 120) });
      } catch {
        /* ignore */
      }
    });
  }

  /**
   * 本地发送：上一轮还在收尾（abort 是异步的）时，chat.send 会报「执行中」。
   * 这里短暂等待并重试，避免语音每次都撞在这个竞态上变成「不回复」。
   */
  startLocalChat(chat, payload, retries = 12) {
    if (typeof chat?.send !== 'function') return Promise.reject(new Error('本地对话不可用'));
    const attempt = (left) => {
      let request;
      try {
        // 同步调用：和打字发送一样立刻进入 chat.send（用户消息马上落库）。
        request = chat.send(payload);
      } catch (err) {
        request = Promise.reject(err);
      }
      return Promise.resolve(request).catch((err) => {
        if (left <= 0) throw err;
        const busy = /执行中|停止|conflict|busy/i.test(String(err?.message || err));
        if (!busy) throw err;
        try { chat.stop(); } catch { /* ignore */ }
        return new Promise((resolve) => setTimeout(resolve, 250)).then(() => attempt(left - 1));
      });
    };
    return attempt(retries);
  }

  onChatEvent(event) {
    const config = this.config();
    // 朗读只要求中控台窗口打开；失焦时也应该继续把回复读完。
    if (config.consoleOnly === true && !this.consoleOpen) return;
    // 语音与对话解耦：只有显式打开「送入对话」时才自动朗读回复。
    if (config.chatEnabled !== true) return;
    if (!config.enabled) return;
    if (event.type !== 'message' || event.message?.role !== 'assistant' || event.message.kind !== 'text') return;
    const text = String(event.message.text || '').trim();
    if (text === '已停止。') return;
    if (config.autoSpeak === false) {
      // 关闭自动朗读时也要把「思考中」收回来，否则界面会一直停在 thinking。
      if (this.phase === 'thinking') {
        this.phase = this.listening ? 'listening' : 'idle';
        this.emitState();
      }
      return;
    }
    if (!text) return;
    if (config.ttsProvider === 'edge') this.speakClient(text);
    else this.speak(text);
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
    // 朗读结束后仍保留一段回声窗口，扬声器的尾音常常在播放结束后才被识别到。
    this.spokenAt = Date.now();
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
