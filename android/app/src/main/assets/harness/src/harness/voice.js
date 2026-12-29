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
import { WAKE_VARIANTS } from '../voice/wake-variants.mjs';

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

/**
 * 只用于已经由声学 KWS 确认唤醒的同一句识别：ASR 可能把“小坚果”写成近音/近形词
 * （例如“小苹果”）。首段与唤醒词等长、位置字符只差至多一个字且至少两字相同，
 * 才作为唤醒词的误写剥掉；后续正文原样保留。绝不用它单独唤醒。
 */
export function parseWakeSpoken(text, wakeWord = '小坚果') {
  const value = String(text || '').trim();
  const exact = parseWake(value, wakeWord);
  if (exact.woke) return exact;
  const leading = value.replace(/^[\s，。！？、,.!?~～…：:；;“”"'（）()【】\[\]-]+/, '');
  const chars = Array.from(leading);
  const words = String(wakeWord || '').split(/[,;，；]/).map((word) => word.trim()).filter(Boolean);
  for (const word of words) {
    const target = Array.from(word);
    if (target.length < 3 || chars.length < target.length) continue;
    const head = chars.slice(0, target.length);
    let same = 0;
    for (let index = 0; index < target.length; index += 1) {
      if (head[index] === target[index]) same += 1;
    }
    if (same < target.length - 1 || same < 2) continue;
    const command = chars.slice(target.length).join('').replace(/^[\s，。！？、,.!?~～…：:；;“”"'（）()【】\[\]-]+/, '').trim();
    return { woke: true, command, approximate: true };
  }
  return { woke: false, command: '' };
}

function compactSpeech(text) {
  return String(text || '').replace(/[\s，。！？、,.!?~～…：:；;“”"'（）()【】\[\]-]/g, '');
}

const DISMISS_CORE_PATTERNS = [
  /^(?:退下|退一下|下去|滚|滚蛋|滚开|闭嘴|别说了|别说话|静音|安静|安静点|没事|没啥事|不用|不需要|算了|先这样|就这样|待命|去待命|休息|去休息|睡|睡觉|再见|拜拜|晚安|退出监听|停止监听|结束监听|结束对话|取消监听)$/,
  /^(?:stop listening|go to sleep|never mind|nevermind|dismiss|standby|be quiet|shut up|bye|goodbye)$/i,
];

/**
 * 判断用户是否发出了“退出监听/退下待命”的语音指令（类似小爱同学的“退下吧 / 滚 / 没事了”）。
 * 允许带自然口语前缀（“我说你… / 行了… / 好了… / 你可以… / 先…”）与语气尾词（“吧 / 啊 / 呀 / 哈 / 咯 / 了”），
 * 但严格限制长度，避免把“帮我退一下机票”之类的真实指令误判成退出监听。
 */
export function isDismissCommand(text) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  const compact = compactSpeech(raw);
  if (!compact || compact.length > 14) return false;
  // 英文口令直接按去标点小写匹配
  const englishNorm = raw.replace(/[.,!?~'"-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (DISMISS_CORE_PATTERNS[1].test(englishNorm)) return true;

  const stripTail = (str) => str.replace(/(?:吧|啊|呀|哈|咯|啦|呗|哦|嘛|了)+$/, '');
  let body = compact;
  // 先直接测去尾词版本（避免把“先这样吧”里的“先”当成前缀误剥掉），再逐层剥离口语前缀
  for (let i = 0; i < 3; i += 1) {
    const candidate = stripTail(body);
    if (candidate && DISMISS_CORE_PATTERNS[0].test(candidate)) return true;
    const stripped = body.replace(
      /^(?:我说你|我说|行了|好了|好啦|可以了|你可以|请你|麻烦你|那你|你就|你先|你|先|快点|赶紧|快|赶紧给我|给我)/,
      '',
    );
    if (stripped === body || !stripped) break;
    body = stripped;
  }
  return false;
}

/** KWS 唤醒的那一小段如果只被 ASR 写成“小苹果”之类，视为唤醒词误写，绝不能当正文送进对话。 */
export function looksLikeWakeOnlyMishear(text, wakeWord = '小坚果') {
  const parsed = parseWakeSpoken(text, wakeWord);
  return parsed.woke && !isUsableSpeech(parsed.command, true);
}

/** 唤醒后的下一句正文：至少两个有效字符，或明确的一字答复；过滤问号幻听和唤醒词误写。 */
export function isFollowUpUsable(text, wakeWord = '小坚果') {
  if (!isUsableSpeech(text, true)) return false;
  if (looksLikeWakeOnlyMishear(text, wakeWord)) return false;
  const compact = compactSpeech(text);
  if (compact.length >= 2) return true;
  return /^[好是对行不要停开关]$/.test(compact);
}

function previewLooksLikeWake(text, wakeWord) {
  const compact = compactSpeech(String(text || '').replace(/^[\s，。！？、,.!?~～…：:；;]+/, ''));
  if (!compact) return true;
  if (parseWakeSpoken(compact, wakeWord).woke) return true;
  const candidates = [];
  for (const word of String(wakeWord || '').split(/[,;，；]/).map((item) => item.trim()).filter(Boolean)) {
    candidates.push(word, ...(WAKE_VARIANTS[word] || []));
  }
  return candidates.some((word) => word.startsWith(compact) || compact.startsWith(word));
}

/** 简单判断识别文本是不是刚才朗读内容的回声。 */
function looksLikeEcho(text, spoken) {
  const clean = (value) => String(value || '').replace(/[\s，。！？、,.!?]/g, '');
  const left = clean(text);
  const right = clean(spoken);
  if (left.length < 2 || right.length < 2) return false;
  // 完整相同才算确定回声；短句不再用“包含关系”互相误伤。
  if (left === right) return true;
  if (left.length < 4 || right.length < 4) return false;
  if (right.includes(left) || left.includes(right)) return true;
  const set = new Set([...right]);
  let overlap = 0;
  for (const char of left) if (set.has(char)) overlap += 1;
  return overlap / Math.max(left.length, right.length) > 0.72;
}

/** 设置里的唤醒短应答；缺省「在的」，显式留空表示关闭。 */
export function configuredWakeReply(config = {}) {
  const raw = config?.wakeReply;
  if (raw === undefined || raw === null) return '在的';
  return String(raw).replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** 声学热词 / 流式预览都属于低延迟快通道；整句 ASR 是兜底。 */
function isFastWakeSource(source) {
  return source === 'kws' || source === 'stream';
}

/** 过滤 VAD 切出来的短噪音、纯标点和常见 ASR 幻听。 */
function isUsableSpeech(text, allowShort = false) {
  const value = String(text || '').trim();
  if (!value) return false;
  if (!/[\u4e00-\u9fa5a-zA-Z0-9]/.test(value)) return false;
  const compact = value.replace(/[\s，。！？、,.!?~～…：:；;“”"'（）()【】\[\]-]/g, '');
  if (!compact) return false;
  if (!allowShort && compact.length < 2) return false;
  // 这些短词只在“背景声猜是否误识别”时过滤；明确唤醒或按住说话后，它们可能是真实回答。
  if (!allowShort && /^(谢谢|感谢|字幕|点赞|订阅|转发|关注|啊啊|嗯嗯|哦哦|喂喂|好的|ok|okay)$/i.test(compact)) return false;
  if (compact.length > 120) return false;
  return true;
}

const WAKE_WINDOW_MS = 8000;
/** 唤醒词后等待一个短停顿：用户继续说命令就不插话；真的停下来了才用本地语音应答。 */
const WAKE_PAUSE_MS = 120;
/** 浏览器回执确认播完之后，只保留很短的尾音回声窗口，不能拿几十秒前的回复拦截新命令。 */
const ECHO_TAIL_MS = 600;
const MAX_ACK_DELAY_MS = 2000;
const PTT_DRAIN_MS = 3000;
/**
 * 中控台在场租约：中控台每 CONSOLE_SWEEP_MS 报一次心跳，超过 CONSOLE_LEASE_MS
 * 没有任何心跳就判定「中控台已经不在」（窗口被关掉、崩溃、进程被杀），
 * 立刻释放麦克风并取消按键说话——绝不让麦克风在用户不知道的情况下一直热着。
 */
// 中控台每 3 秒续租；45 秒宽限可吸收语音冷启动/模型加载时的短时卡顿，
// 不会把「只是切屏或最小化」误判成离场重启，同时崩溃后仍能自动释放麦克风。
const CONSOLE_LEASE_MS = 45000;
const CONSOLE_SWEEP_MS = 3000;
/** 没有 clientId 的在场登记：嵌入式/旧调用方，不做租约回收。 */
const ANONYMOUS_CONSOLE = '__anonymous__';

export class VoiceService {
  /**
   * @param {{ core?: any, engine?: any, platform?: string, wakeAckDelayMs?: number, consoleLeaseMs?: number }} [options]
   */
  constructor({ core, engine, platform, wakeAckDelayMs, consoleLeaseMs } = {}) {
    this.core = core;
    this.platform = platform || process.platform;
    this.engine = engine || this.createEngine();
    this.listening = false;
    this.asrReady = false;
    this.lastWarning = '';
    this.pttActive = false;
    this.pttDraining = false;
    this.pttTimer = null;
    this.awaitingUntil = 0;
    this.lastError = '';
    this.speaking = false;
    this.speakGeneration = 0;
    this.speechSeq = 0;
    this.activeSpeechId = '';
    this.speakingKind = '';
    this.recentSpoken = [];
    this.echoTailUntil = 0;
    this.speechQueue = [];
    this.listener = null;
    this.bound = false;
    /** 中控台当前选择的「完全权限」；只影响语音发起的回合，默认关闭。 */
    this.autoApprove = false;
    this.phase = 'idle';
    this.conversationUntil = 0;
    this.lastSpoken = '';
    this.spokenAt = 0;
    /** 流式唤醒的即时反馈统计：用于设置页诊断与真机回归。 */
    this.wakeCount = 0;
    this.wakeReplyCount = 0;
    this.lastWakeAt = 0;
    this.lastWakeWord = '';
    this.lastWakeSource = '';
    this.lastReplyAt = 0;
    this.lastAckLatencyMs = null;
    /** 未出声的唤醒应答先等一个短停顿；期间若继续说话就自动让路。 */
    const ackDelay = Number(wakeAckDelayMs ?? process.env.N0TS_WAKE_ACK_DELAY_MS);
    this.wakeAckDelayMs = Number.isFinite(ackDelay)
      ? Math.max(0, Math.min(MAX_ACK_DELAY_MS, ackDelay))
      : WAKE_PAUSE_MS;
    this.pendingAck = null;
    /** 只朗读语音自己发起的主会话回合，不碰其它任务/设备会话。 */
    this.voiceRunId = '';
    this.voiceSessionId = 'main';
    this.runEpoch = 0;
    /** 最近一次语音发起指令的时间：后台任务异步回传结果到 main 时，若中控台仍活跃则自动语音播报。 */
    this.lastVoiceCommandAt = 0;
    /** KWS 命中后，同一句话的整句 ASR 结果只负责取命令，不再重复应答。 */
    this.pendingKwsFinal = false;
    this.pendingKwsFinalAt = 0;
    /** 本轮 KWS/流式唤醒后的预览是否已经出现唤醒词+正文；用于区分连续命令与背景误触发。 */
    this.pendingWakeContinuation = false;
    this.pendingWakeAmbient = false;
    /** 最近一次唤醒分段被丢弃的原因（只做诊断，不作为对话内容）。 */
    this.lastIgnoredWakeText = '';
    this.ignoredSpeakers = 0;
    this.aecActiveUntil = 0;
    /** 已经收下命令、但应答音频可能还没播完；播完后应回到思考态而不是监听。 */
    this.pendingCommand = false;
    this.lastHeard = '';
    this.lastHeardAt = 0;
    this.heardHistory = [];
    this.partial = '';
    this._rawPartial = '';
    this.partialAt = 0;
    this.streamSpeechBuffer = '';
    this.streamedForRunId = '';
    this.inputDevice = '';
    this.level = null;
    this.spectrum = [];
    /** 中控台在场登记：clientId -> { open, focused, at }。 */
    this.consoles = new Map();
    this.consoleTimer = null;
    /** 在场租约时长：超过这么久没收到心跳就判定中控台已经不在。 */
    const lease = Number(consoleLeaseMs);
    this.consoleLeaseMs = Number.isFinite(lease) ? Math.max(200, lease) : CONSOLE_LEASE_MS;
    this.consoleSweepMs = Math.max(50, Math.min(CONSOLE_SWEEP_MS, Math.floor(this.consoleLeaseMs / 3)));
    this.speakTimer = null;
    this.conversationTimer = null;
  }

  config() {
    return this.core?.state?.voice?.() || { enabled: false };
  }

  /** 还有中控台在场（哪怕已经失焦，只是预热）。 */
  get consoleOpen() {
    for (const item of this.consoles.values()) {
      if (item.open) return true;
    }
    return false;
  }

  /** 有中控台在场并且有焦点：只有这时才真正接收、记录、发送语音。 */
  get consoleActive() {
    for (const item of this.consoles.values()) {
      if (item.open && item.focused) return true;
    }
    return false;
  }

  /**
   * 中控台限定模式下，这条语音现在能不能被接收。
   * - 中控台不在场 → 一律不收（麦克风本来就不该在听，按键说话也不例外）；
   * - 在场但失焦 → 只预热不收；按键说话是明确手势，放行。
   */
  consoleBlocks(config = this.config()) {
    if (config.consoleOnly !== true) return false;
    if (!this.consoleOpen) return true;
    return !this.consoleActive && !this.pttActive;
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
    const now = Date.now();
    // 「正在监听唤醒词」是后台事实，「正在与用户交互」才是前端动效状态。
    // 只有唤醒命中后的应答/接话/思考/朗读/PTT 才算 engaged；待机常驻 KWS 不算。
    const engaged = Boolean(
      this.pttActive
      || this.pendingAck
      || this.speaking
      || this.phase === 'loading'
      || this.phase === 'thinking'
      || this.phase === 'speaking'
      || now < this.awaitingUntil
      || now < this.conversationUntil,
    );
    const timedWindow = engaged && !this.pttActive && !this.pendingAck && !this.speaking
      && this.phase !== 'loading' && this.phase !== 'thinking' && this.phase !== 'speaking';
    const engagedUntil = timedWindow
      ? Math.max(now < this.awaitingUntil ? this.awaitingUntil : 0, now < this.conversationUntil ? this.conversationUntil : 0)
      : 0;
    return {
      supported: this.supported,
      running: this.listening,
      enabled: Boolean(config.enabled),
      wakeWord: config.wakeWord || '小坚果',
      wakeReply: configuredWakeReply(config),
      wakeReplyEnabled: Boolean(configuredWakeReply(config)),
      fastWake: Boolean(this.capabilities.fastWake),
      wakeAckDelayMs: this.wakeAckDelayMs,
      wakeAckLocal: true,
      asrReady: this.asrReady,
      culture: config.culture || 'zh-CN',
      autoSpeak: config.autoSpeak !== false,
      ttsProvider: config.ttsProvider === 'system' ? 'system' : 'edge',
      edgeVoice: config.edgeVoice || 'zh-CN-XiaoxiaoNeural',
      edgeRate: Number(config.edgeRate) || 0,
      continuous: config.continuous !== false,
      bargeIn: config.bargeIn !== false,
      echoGuard: config.echoGuard !== false,
      noiseSuppression: ['off', 'standard', 'high'].includes(config.noiseSuppression) ? config.noiseSuppression : 'standard',
      phase: this.phase || 'idle',
      conversation: Boolean(this.conversationUntil && now < this.conversationUntil),
      engaged,
      engagedUntil: engagedUntil ? new Date(engagedUntil).toISOString() : null,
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
      lastWarning: this.lastWarning,
      lastIgnoredWakeText: this.lastIgnoredWakeText,
      chatEnabled: config.chatEnabled === true,
      directChat: config.directChat === true,
      autoApprove: this.autoApprove,
      consoleOnly: config.consoleOnly === true,
      consoleOpen: this.consoleOpen,
      consoleActive: this.consoleActive,
      inputDevice: this.inputDevice,
      inputDeviceSetting: config.inputDevice || '',
      voiceprintEnabled: config.voiceprintEnabled === true,
      voiceprintEnrolled: Boolean(config.voiceprintPrint),
      voiceprintSamples: Number(config.voiceprintSamples) || 0,
      voiceprintThreshold: Number(config.voiceprintThreshold) || 0.6,
      voiceprintNote: '文字相似度（实验，非声学声纹），仅手动校验，不参与唤醒/命令过滤，也不是安全边界',
      level: this.level,
      spectrum: this.spectrum,
      partial: this.partial,
      aecActive: Date.now() < this.aecActiveUntil,
      ignoredSpeakers: this.ignoredSpeakers,
      lastHeard: this.lastHeard,
      lastHeardAt: this.lastHeardAt ? new Date(this.lastHeardAt).toISOString() : null,
      heardHistory: this.heardHistory.slice(-8),
      lastWake: this.lastWakeAt ? {
        at: new Date(this.lastWakeAt).toISOString(),
        word: this.lastWakeWord,
        source: this.lastWakeSource,
        repliedAt: this.lastReplyAt ? new Date(this.lastReplyAt).toISOString() : null,
        replyMs: this.lastAckLatencyMs,
      } : null,
      wakeStats: {
        detected: this.wakeCount,
        replied: this.wakeReplyCount,
        lastReplyMs: this.lastAckLatencyMs,
      },
    };
  }

  setAutoApprove(enabled) {
    this.autoApprove = enabled === true;
    return this.status();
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
    this.lastWarning = '';
    this.asrReady = false;
    this.engine.startWake((event) => this.onEngineEvent(event));
    this.listening = true;
    this.phase = 'loading';
    this.bindEvents();
    this.emitState();
    return this.status();
  }

  stop() {
    this.stopPtt({ drain: false });
    this.interrupt();
    this.engine?.stopWake?.();
    this.engine?.stopSpeak?.();
    this.listening = false;
    this.asrReady = false;
    this.lastWarning = '';
    if (this.listener) {
      this.core?.events?.off?.('chat.event', this.listener);
      this.listener = null;
      this.bound = false;
    }
    if (this.speakTimer) clearTimeout(this.speakTimer);
    this.speakTimer = null;
    if (this.pendingAck?.timer) clearTimeout(this.pendingAck.timer);
    this.speechQueue = [];
    this.activeSpeechId = '';
    this.speakingKind = '';
    this.recentSpoken = [];
    this.echoTailUntil = 0;
    this.pendingAck = null;
    this.voiceRunId = '';
    this.pendingKwsFinal = false;
    this.pendingKwsFinalAt = 0;
    this.pendingWakeContinuation = false;
    this.pendingWakeAmbient = false;
    this.lastIgnoredWakeText = '';
    this.ignoredSpeakers = 0;
    this.aecActiveUntil = 0;
    this.pendingCommand = false;
    this.partial = '';
    this._rawPartial = '';
    this.partialAt = 0;
    this.streamSpeechBuffer = '';
    this.streamedForRunId = '';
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
   *
   * 在场状态按 clientId 登记，并带心跳租约：中控台窗口被关掉、崩溃或进程被杀时，
   * 不会有人再来报「我关了」，所以心跳一断就必须自己判定离场、释放麦克风。
   * @param {{ open?: boolean, focused?: boolean, clientId?: string }} [presence]
   */
  setConsolePresence({ open, focused, clientId } = {}) {
    const config = this.config();
    // 带上 clientId 的才算「会发心跳的窗口」，受租约约束；
    // 没带 id 的是嵌入式/旧调用方，当作常驻锚点，不做超时回收。
    const identified = clientId !== undefined && clientId !== null && String(clientId).trim() !== '';
    const id = identified ? String(clientId).slice(0, 64) : ANONYMOUS_CONSOLE;
    const wasOpen = this.consoleOpen;
    const wasFocused = this.consoleActive;
    if (open) {
      this.consoles.set(id, { open: true, focused: Boolean(focused), at: Date.now() });
    } else {
      this.consoles.delete(id);
    }
    this.pruneConsoles();
    if (wasFocused && !this.consoleActive) {
      this._rawPartial = '';
      this.partial = '';
      this.pendingKwsFinal = false;
      this.pendingWakeContinuation = false;
      this.pendingWakeAmbient = false;
      if (this.pendingAck && !this.pendingAck.spoken) this.cancelWakeAck();
    }
    this.scheduleConsoleSweep();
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

  /** 配置变了（开关语音、限定模式）之后重新评估一次在场状态。 */
  refreshConsolePresence() {
    const config = this.config();
    // 仍在场的客户端续期：只是改个设置，不该把人家判定成「心跳断了」。
    const now = Date.now();
    for (const item of this.consoles.values()) item.at = now;
    if (config.consoleOnly === true) {
      if (this.consoleOpen) {
        if (config.enabled && !this.listening) this.start();
      } else if (this.listening) {
        this.stop();
      }
    } else if (config.enabled && !this.listening) {
      this.start();
    }
    this.emitState();
    return this.status();
  }

  /** 丢掉心跳超时的中控台登记。 */
  pruneConsoles(now = Date.now()) {
    let changed = false;
    for (const [id, item] of this.consoles) {
      if (id === ANONYMOUS_CONSOLE) continue;
      if (now - item.at > this.consoleLeaseMs) {
        this.consoles.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  scheduleConsoleSweep() {
    if (this.consoleTimer) return;
    this.consoleTimer = setInterval(() => this.sweepConsoles(), this.consoleSweepMs);
    this.consoleTimer.unref?.();
  }

  /** 在场状态的一个短签名：只用来判断「有没有变」，避免每 3 秒空推一次完整状态。 */
  consoleSignature() {
    let open = false;
    let active = false;
    for (const item of this.consoles.values()) {
      if (!item.open) continue;
      open = true;
      if (item.focused) active = true;
    }
    return `${open ? 1 : 0}${active ? 1 : 0}`;
  }

  /**
   * 心跳巡检：没有心跳的中控台视为已经离场。
   * 这是「用户根本没开中控台却在被监听」的最后一道保险——窗口崩了、被杀了，
   * 麦克风也必须自己停下来。
   */
  sweepConsoles() {
    const before = this.consoleSignature();
    this.pruneConsoles();
    const after = this.consoleSignature();
    if (before === after) return;
    if (!this.consoleOpen) {
      if (this.consoleTimer) {
        clearInterval(this.consoleTimer);
        this.consoleTimer = null;
      }
      if (this.listening || this.pttActive) {
        // 中控台已经不在：彻底释放麦克风，按键说话也一并取消。
        this.stop();
        try {
          this.core?.logger?.warn?.('中控台心跳超时，已释放麦克风');
        } catch {
          /* ignore */
        }
      }
      return;
    }
    this.emitState();
  }

  bindEvents() {
    if (this.bound || !this.core?.events?.on) return;
    this.bound = true;
    this.listener = (event) => this.onChatEvent(event);
    this.core.events.on('chat.event', this.listener);
  }

  /** 接收前端 WebRTC AEC3+NS 处理后的 16kHz PCM 音频帧，直接喂给本地 sherpa-onnx。 */
  feedPcm(buffer) {
    if (!buffer || !buffer.length) return false;
    this.aecActiveUntil = Date.now() + 2500;
    return Boolean(this.engine?.writePcm?.(buffer));
  }

  /** 按键说话：不喊唤醒词，直接进入指令窗口。 */
  arm(seconds = 8) {
    return this.startPtt(seconds);
  }

  /** 按住说话：不要求开启常驻语音，单独启动一次识别。 */
  startPtt(seconds = 25) {
    const config = this.config();
    // 中控台限定模式下，麦克风只属于中控台：中控台不在场就绝不能开麦。
    // 否则一个残留的按键说话窗口会在用户不知情时把背景谈话送进对话。
    if (config.consoleOnly === true && !this.consoleOpen) {
      throw new N0tsError('中控台没有打开，语音没有开启', { code: 'voice_console_closed', status: 400 });
    }
    if (!this.capabilities.ptt) {
      throw new N0tsError(this.engine?.reason || '当前平台没有可用的语音识别', { code: 'voice_unsupported', status: 400 });
    }
    // 上一轮松手还在冲刷尾句时用户又按下：取消旧收尾，避免退出中的旧进程/定时器
    // 把新一轮 PTT 静默清掉。独立监听先强制终止旧进程，随后会启动新进程。
    if (this.pttDraining) {
      if (this.pttTimer) clearTimeout(this.pttTimer);
      this.pttTimer = null;
      this.pttDraining = false;
      this.pttActive = false;
      this.awaitingUntil = 0;
      if (!this.listening) this.engine?.stopPtt?.();
    }
    // 按下说话先打断正在朗读的回复——这是「能插话」的关键。
    this.interrupt();
    // 常驻监听关闭时 start() 从未执行；PTT 自己也要订阅回复事件，否则只发请求不朗读。
    this.bindEvents();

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

  stopPtt({ drain = true } = {}) {
    if (this.pttTimer) clearTimeout(this.pttTimer);
    this.pttTimer = null;
    if (this.pttActive && drain) {
      // 松手不等于把最后半句砍掉：Sherpa 独立 PTT 进程优雅冲刷；共用的唤醒监听则保持
      // pttActive 的收尾窗口，让随后到达的尾句仍按 PTT 处理。最多等 3 秒兜底强停。
      const flushable = this.listening || Boolean(this.engine?.drainPtt?.());
      if (flushable) {
        this.pttDraining = true;
        this.awaitingUntil = Date.now() + PTT_DRAIN_MS;
        this.pttTimer = setTimeout(() => this.stopPtt({ drain: false }), PTT_DRAIN_MS);
        this.pttTimer.unref?.();
        this.phase = this.speaking ? 'speaking' : 'listening';
        this.emitState();
        return { ...this.status(), draining: true };
      }
    }
    if (this.pttActive && !this.listening) this.engine?.stopPtt?.();
    this.pttDraining = false;
    this.pttActive = false;
    this.awaitingUntil = 0;
    if (!this.listening && this.phase !== 'speaking') this.phase = 'idle';
    this.emitState();
    return this.status();
  }

  /** 引擎事件：统一成 {type: text|wake|error|ready}。 */
  /** 只有处于唤醒/按键/连续对话窗口时，才把实时识别字幕广播给中控台；待机常驻 KWS 不算。 */
  isAwakeForSpeech(now = Date.now()) {
    return Boolean(
      this.pttActive
      || this.pendingAck
      || now < this.awaitingUntil
      || now < this.conversationUntil
    );
  }

  onEngineEvent(event) {
    if (!event || typeof event !== 'object') return;
    if (event.type === 'error') {
      this.lastError = String(event.message || '语音识别器不可用').slice(0, 300);
      this.phase = 'error';
      if (this.pttActive) this.stopPtt({ drain: false });
      this.emitState();
      return;
    }
    if (event.type === 'ready') {
      this.lastError = '';
      this.lastWarning = '';
      if (event.device) this.inputDevice = String(event.device).slice(0, 200);
      if (this.listening) this.phase = 'listening';
      this.emitState();
      return;
    }
    if (event.type === 'asr-ready') {
      this.asrReady = true;
      this.emitState();
      return;
    }
    if (event.type === 'warning') {
      // KWS 不可用时只是退回整句唤醒；重模型仍在后台加载，都不是致命错误。
      this.lastWarning = String(event.message || '').slice(0, 300);
      try {
        this.core?.logger?.warn?.('语音组件降级', { message: this.lastWarning });
      } catch { /* ignore */ }
      this.emitState();
      return;
    }
    if (event.type === 'exit') {
      // 引擎退出是生命周期事件；失焦时也必须如实反映监听已停止。
      this.onEngineExit(event);
      return;
    }
    // 电平/频谱里虽然没有讲话内容，但「失焦期间不广播任何语音诊断」是既定行为，
    // 电平表停摆是可以接受的代价——这里不能挪到守卫前面。
    // 中控台是唯一语音入口：失焦/隐藏时只保留预热，不广播也不记录诊断内容；
    // 唤醒应答、发送命令、自动朗读等同理必须等中控台重新获得焦点。
    if (this.consoleBlocks()) return;
    if (event.type === 'partial') {
      let partial = String(event.text || '').trim();
      // 保留原始预览供唤醒词同句续说检测使用，但未唤醒时绝不向中控台广播字幕。
      this._rawPartial = partial;
      // 唤醒词后若预览已稳定出现后续内容，说明用户在同一声里继续下命令：
      // 撤掉还没出声的应答，甚至掐断刚起播的应答，把麦克风让给用户。
      this.noteWakeContinuation(partial);
      // AI 正在朗读时，麦克风收到的 partial 很可能是扬声器回声，不往“你”里显示。
      if (this.speaking) {
        const cfg = this.config();
        // 开启允许说话打断时：朗读回复期间一旦检测到非回声的 2 字以上人声预览，立刻停播并切回聆听！
        if (
          this.speakingKind === 'reply'
          && cfg.bargeIn !== false
          && !this.isEcho(partial)
          && compactSpeech(partial).length >= 2
        ) {
          this.interrupt();
        } else {
          return;
        }
      }
      if (!this.isAwakeForSpeech()) {
        this.partial = '';
        return;
      }
      partial = this.stripAckEcho(partial);
      if (!partial) {
        this.partial = '';
        return;
      }
      this.partial = partial;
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
    if (event.type === 'wake') {
      if (this.isEcho(event.text)) return;
      // 流式预览先兜底应答、热词模型稍后又命中同一个词：只算一次真实唤醒。
      if (isFastWakeSource(event.source) && isFastWakeSource(this.lastWakeSource)
        && Date.now() - this.lastWakeAt < 800) return;
      const previewAtWake = this._rawPartial || this.partial;
      this.rememberHeard(event.text, { wakeOnly: true, wake: true });
      this.lastPartialAtWake = previewAtWake;
      this.handleEvent({ grammar: 'wake', text: event.text, source: event.source || 'engine' });
      return;
    }
    if (event.type === 'text' && event.text) {
      this._rawPartial = '';
      this.partial = '';
      const config = this.config();
      // 一个 VAD 片段只会有一个最终结果：KWS 已经应答过的这一句不再重复应答。
      const kwsAcked = this.pendingKwsFinal && Date.now() - this.pendingKwsFinalAt < 20_000;
      const previewContinuation = this.pendingWakeContinuation;
      const previewAmbient = this.pendingWakeAmbient;
      this.pendingKwsFinal = false;
      this.pendingKwsFinalAt = 0;
      this.pendingWakeContinuation = false;
      this.pendingWakeAmbient = false;
      if (this.isEcho(event.text, { explicit: this.pttActive })) return;
      const cleanedText = this.pttActive ? String(event.text || '').trim() : this.stripAckEcho(event.text);
      if (!cleanedText) return;
      // 声学声纹门禁：唤醒后锁定唤醒者声纹，旁人插话（未喊唤醒词且声纹不匹配）直接过滤。
      if (
        event.speakerMatch === false
        && !this.pttActive
        && this.isAwakeForSpeech()
        && !parseWake(cleanedText, config.wakeWord).woke
      ) {
        this.ignoredSpeakers += 1;
        return;
      }
      event = { ...event, text: cleanedText };
      // 只有声学 KWS 已经确认唤醒的这一句才允许把首段误写（如“小苹果”）当唤醒词剥掉；
      // 普通整句必须精确命中配置的唤醒词/别名，近形纠错不能单独触发唤醒。
      const wake = kwsAcked ? parseWakeSpoken(event.text, config.wakeWord) : parseWake(event.text, config.wakeWord);
      const wakeCommand = wake.woke && isUsableSpeech(wake.command, true) ? wake.command : '';
      const wakeOnly = wake.woke && !wakeCommand;
      if (this.pendingAck && !this.pendingAck.spoken) {
        if (wakeOnly) this.flushWakeAck();
        else if (isUsableSpeech(wake.woke ? wake.command : event.text, true)) this.cancelWakeAck();
      }

      // KWS 命中的那一整句已经结束，但最终 ASR 完全不含唤醒前缀：
      // 只有流式预览确实看到了“唤醒词+正文”时才当作识别把唤醒词漏掉；否则这是
      // 环境里中途提及唤醒词的误触发，整段丢弃，绝不把末尾背景话当命令发进对话。
      if (kwsAcked && !wake.woke) {
        if (isDismissCommand(event.text)) {
          this.dismissConversation(event.text);
          return;
        }
        if (previewContinuation && isFollowUpUsable(event.text, config.wakeWord)) {
          this.rememberHeard(event.text, { wake: true });
          this.handleEvent({ grammar: event.grammar || 'dictation', text: event.text, kwsAcked: true, commandText: event.text });
        } else {
          this.lastIgnoredWakeText = String(event.text || '').slice(0, 120);
          if (previewAmbient) this.lastIgnoredWakeText = `环境提及：${this.lastIgnoredWakeText}`;
          this.discardInvalidWakeSegment();
        }
        return;
      }

      if (wakeOnly) {
        // KWS 已展示过唤醒词，同一句最终结果只确认停顿，不再重复播报/重复展示。
        if (!kwsAcked) this.rememberHeard(event.text, { wakeOnly: true, wake: true });
        this.handleEvent({ grammar: event.grammar || 'dictation', text: event.text, kwsAcked, wakeParsed: wake, wakeCommand: '' });
        return;
      }
      if (wakeCommand) {
        // 同句“唤醒词 + 正文”：UI 只显示正文，送入对话的也只有正文，且只送这一份。
        this.rememberHeard(event.text, { wake: true, wakeOnly: false, displayText: wakeCommand });
        this.handleEvent({ grammar: event.grammar || 'dictation', text: event.text, kwsAcked, wakeParsed: wake, wakeCommand });
        return;
      }

      const ptt = this.pttActive;
      const usable = config.directChat === true || ptt
        ? isUsableSpeech(event.text, ptt || config.directChat === true)
        : isFollowUpUsable(event.text, config.wakeWord);
      const expectingFollowUp = ptt || config.directChat === true
        || Date.now() < this.awaitingUntil
        || Date.now() < this.conversationUntil;
      if (!usable || !expectingFollowUp) {
        // “？”/单字幻听/把唤醒词误写成“小苹果”的短句：只记诊断，不进界面、不进对话。
        this.lastIgnoredWakeText = String(event.text || '').slice(0, 120);
        return;
      }
      this.rememberHeard(event.text);
      this.handleEvent({ grammar: event.grammar || 'dictation', text: event.text, kwsAcked, wakeParsed: wake, wakeCommand: '' });
    }
  }

  /** 当前识别结果是不是正在播放（或刚播完的极短尾音）里的助手回复。 */
  /** 剥离扬声器刚播出的唤醒应答回声（如「在的」「在呢」「我在」），防止被录成用户说的话。 */
  stripAckEcho(text) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    const config = this.config();
    if (config.echoGuard === false) return raw;
    const now = Date.now();
    const nearAck = Boolean(
      (this.speaking && this.speakingKind === 'ack')
      || (this.lastReplyAt && now - this.lastReplyAt < 2600)
    );
    if (!nearAck) return raw;
    const reply = configuredWakeReply(config);
    const ackWords = [...new Set([reply, '在的', '在呢', '我在', '在呀', '我在呢', '我在的'].filter(Boolean))]
      .sort((a, b) => b.length - a.length);
    const leadingPunct = /^[\s，。！？、,.!?~～…：:；;]+/;
    let current = raw.replace(leadingPunct, '');
    for (const word of ackWords) {
      if (current === word || current.replace(/[，。！？、,.!?~～…]+$/, '') === word) return '';
      if (current.startsWith(word)) {
        const rest = current.slice(word.length).replace(leadingPunct, '');
        return rest;
      }
    }
    return raw;
  }

  isEcho(text, { explicit = false } = {}) {
    const config = this.config();
    if (explicit || config.echoGuard === false) return false;
    if (!this.recentSpoken.length) return false;
    const now = Date.now();
    // 不能拿 45 秒前的回复拦截用户现在说的话；播放结束后只留极短尾音窗口。
    if (!this.speaking && (now >= this.echoTailUntil || now - this.spokenAt > ECHO_TAIL_MS + 300)) return false;
    return this.recentSpoken.some((item) => looksLikeEcho(text, item.text));
  }

  /** 记录识别到的原文，方便设置页和排查「它到底听到了什么」。 */
  rememberHeard(text, meta = {}) {
    // 唤醒词+正文同句时，界面只展示实际要送出的正文；唤醒词本身由唤醒事件反馈。
    const value = meta.displayText !== undefined
      ? String(meta.displayText || '').trim()
      : normalizeWakeText(text, this.config().wakeWord);
    if (!value) return;
    this.lastHeard = value;
    this.lastHeardAt = Date.now();
    this.partial = '';
    this.partialAt = 0;
    const entry = {
      text: value,
      at: new Date(this.lastHeardAt).toISOString(),
      ...(meta.wakeOnly ? { wakeOnly: true } : {}),
      ...(meta.wake ? { wake: true } : {}),
    };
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
      if (this.pttTimer) clearTimeout(this.pttTimer);
      this.pttTimer = null;
      this.pttDraining = false;
      this.pttActive = false;
      this.awaitingUntil = 0;
      if (this.phase === 'listening') this.phase = 'idle';
      this.emitState();
      return;
    }
    this.listening = false;
    this.asrReady = false;
    this.pendingKwsFinal = false;
    this.pendingKwsFinalAt = 0;
    this.activeSpeechId = '';
    this.speakingKind = '';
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
    if (config.continuous === false) {
      // 关掉连续对话时，别留着上一次那个 120 秒窗口：否则那段时间里不用唤醒词也能发话。
      if (this.conversationTimer) clearTimeout(this.conversationTimer);
      this.conversationTimer = null;
      this.conversationUntil = 0;
      return;
    }
    this.conversationUntil = Date.now() + ms;
    if (this.conversationTimer) clearTimeout(this.conversationTimer);
    this.conversationTimer = setTimeout(() => this.endConversation(), ms);
    this.conversationTimer.unref?.();
  }

  endConversation() {
    this.partial = '';
    this._rawPartial = '';
    this.pendingKwsFinal = false;
    this.pendingWakeContinuation = false;
    this.pendingWakeAmbient = false;
    if (this.conversationTimer) clearTimeout(this.conversationTimer);
    this.conversationTimer = null;
    this.conversationUntil = 0;
    this.awaitingUntil = 0;
    if (!this.speaking) {
      this.phase = 'idle';
      this.emitState();
    }
  }

  /** 用户说出“退下吧 / 滚 / 没事了”等口令：立刻停止监听并退回待命，不发给大模型。 */
  dismissConversation(spokenText = '') {
    if (this.pttTimer) clearTimeout(this.pttTimer);
    this.pttTimer = null;
    this.pttDraining = false;
    this.pttActive = false;
    this.interrupt();
    try {
      if (this.core?.chat?.active) this.core.chat.stop();
    } catch { /* ignore */ }
    this.partial = '';
    this._rawPartial = '';
    this.pendingKwsFinal = false;
    this.pendingWakeContinuation = false;
    this.pendingWakeAmbient = false;
    if (this.conversationTimer) clearTimeout(this.conversationTimer);
    this.conversationTimer = null;
    this.conversationUntil = 0;
    this.awaitingUntil = 0;
    this.pendingCommand = false;
    this.phase = 'idle';
    try {
      this.core?.events?.emit?.('chat.event', {
        type: 'voice.dismissed',
        text: String(spokenText || '').trim(),
        at: new Date().toISOString(),
      });
    } catch { /* ignore */ }
    this.emitState();
    return true;
  }

  /** 收到后续正文/背景讲话预览时，撤掉尚未出声的应答；刚起播的应答也立即停掉。 */
  holdWakeAckForSpeech() {
    if (!this.pendingAck) return false;
    if (!this.pendingAck.spoken) return this.cancelWakeAck();
    if (this.speaking && this.speakingKind === 'ack' && !this.pendingCommand) {
      this.pendingAck = null;
      this.interrupt();
      this.awaitingUntil = Math.max(this.awaitingUntil, Date.now() + WAKE_WINDOW_MS);
      if (this.phase !== 'listening') {
        this.phase = this.listening ? 'listening' : 'idle';
        this.emitState();
      }
      return true;
    }
    return false;
  }

  /**
   * 预览已经表明用户在继续说话：
   * - 从句首写出唤醒词+正文：同一句连续命令，记 continuation；
   * - 预览根本不是唤醒词或它的前缀（例如“今天小坚果怎么样”）：判为环境提及误触发，
   *   记 ambient，后续最终结果不允许当命令发送。
   */
  noteWakeContinuation(partial) {
    if (!this.pendingAck) return false;
    const config = this.config();
    const wake = parseWakeSpoken(partial, config.wakeWord);
    if (wake.woke && isUsableSpeech(wake.command, true)) {
      this.pendingWakeContinuation = true;
      return this.holdWakeAckForSpeech();
    }
    // 仅当预览已经长于唤醒词本身（>= 4 字）且开头完全不像唤醒词时，才判为环境提及误触发；
    // 避免流式 ASR 把 2~3 字唤醒词临时写成近音字（如“小建国”）时把真实唤醒应答掐掉。
    if (!wake.woke && !previewLooksLikeWake(partial, config.wakeWord) && compactSpeech(partial).length >= 4) {
      this.pendingWakeAmbient = true;
      return this.holdWakeAckForSpeech();
    }
    return false;
  }

  cancelWakeAck() {
    const pending = this.pendingAck;
    if (!pending || pending.spoken) return false;
    if (pending.timer) clearTimeout(pending.timer);
    pending.timer = null;
    pending.canceled = true;
    return true;
  }

  emitWakeAck(pending = this.pendingAck) {
    if (!pending || pending !== this.pendingAck || pending.spoken) return false;
    if (pending.timer) clearTimeout(pending.timer);
    pending.timer = null;
    pending.spoken = true;
    pending.canceled = false;
    const config = this.config();
    const reply = configuredWakeReply(config);
    if (reply && config.autoSpeak !== false) {
      // 应答永远优先走本机音色：中控台缓存的是本地 SAPI WAV，未就绪用浏览器本地语音兜底。
      this.speakClient(reply, { ack: true });
    } else {
      this.phase = this.listening ? 'listening' : 'idle';
      this.emitState();
    }
    return true;
  }

  flushWakeAck() {
    const pending = this.pendingAck;
    if (!pending || pending.spoken) return false;
    return this.emitWakeAck(pending);
  }

  /** 声学唤醒最终被证明是环境提及/未经确认的误触发：撤回应答，不把这一段及其后续当命令。 */
  discardInvalidWakeSegment() {
    if (this.pendingAck && !this.pendingAck.spoken) {
      this.cancelWakeAck();
      this.pendingAck = null;
    } else if (this.speaking && this.speakingKind === 'ack' && !this.pendingCommand) {
      this.pendingAck = null;
      this.interrupt();
    }
    this.awaitingUntil = 0;
    if (this.conversationTimer) clearTimeout(this.conversationTimer);
    this.conversationTimer = null;
    this.conversationUntil = 0;
    this.pendingCommand = false;
    if (!this.speaking) {
      this.phase = 'idle';
      this.emitState();
    }
  }

  /**
   * 唤醒命中后的本地快路径：立即打断旧回合并进入聆听，不调用模型。
   * 热词/流式命中先等一个很短的停顿：继续说命令时不抢着播应答；真的停下才说可配置短句。
   * 整句 ASR 兜底到这一步时停顿已经发生，直接应答。
   */
  acknowledgeWake(text, { source = 'asr', fromKws = false } = {}) {
    const config = this.config();
    if (!config.enabled && !this.pttActive) return false;
    if (this.consoleBlocks(config)) return false;
    const now = Date.now();
    const normalized = normalizeWakeText(text, config.wakeWord);
    this.wakeCount += 1;
    this.lastWakeAt = now;
    this.lastWakeWord = normalized.slice(0, 40);
    this.lastWakeSource = source;
    this.lastAckLatencyMs = null;
    this.lastReplyAt = 0;
    // 新的真实呼唤或已经隔了一轮的再次开口，必须允许重复下同一句命令。
    if (isFastWakeSource(source) || (this.lastSentAt && now - this.lastSentAt > 2_500)) {
      this.lastSentText = '';
      this.lastSentAt = 0;
    }

    // 先开好「接着说」的窗口，再处理旧回合和应答；窗口与 continuous 多轮开关解耦。
    this.awaitingUntil = now + WAKE_WINDOW_MS;
    this.armConversation(120_000);
    this.pendingWakeContinuation = false;
    this.pendingWakeAmbient = false;
    this.lastIgnoredWakeText = '';
    if (fromKws) {
      this.pendingKwsFinal = true;
      this.pendingKwsFinalAt = now;
    }
    // 打断旧朗读/旧回合。interrupt() 即使当前没在朗读也会广播 voice.stop，清理网页端残留音频。
    this.interrupt();
    try {
      if (this.core?.chat?.active) this.core.chat.stop();
    } catch { /* ignore */ }

    this.phase = this.listening ? 'listening' : 'idle';
    const reply = configuredWakeReply(config);
    if (reply && config.autoSpeak !== false) {
      const pending = { at: now, timer: null, spoken: false, canceled: false };
      this.pendingAck = pending;
      if (isFastWakeSource(source)) {
        pending.timer = setTimeout(() => {
          pending.timer = null;
          this.emitWakeAck(pending);
        }, this.wakeAckDelayMs);
        pending.timer.unref?.();
        // 热词命中前预览里可能已经包含命令后半句，直接视为继续说话。
        if (this.lastPartialAtWake) this.noteWakeContinuation(this.lastPartialAtWake);
        this.emitState();
      } else {
        this.emitWakeAck(pending);
      }
    } else {
      this.pendingAck = null;
      this.emitState();
    }
    return true;
  }

  handleEvent(event) {
    const config = this.config();
    if (!config.enabled && !this.pttActive) return;
    // 中控台限定模式：窗口失焦时忽略背景声，但用户按键说话是明确意图，必须放行。
    if (this.consoleBlocks(config)) return;
    if (event.grammar === 'wake') {
      if (this.pttActive) return;
      // 同一口唤醒词在极短时间内重复触发只应答一次；真正的二次呼唤间隔更长，仍会应答。
      if (isFastWakeSource(event.source) && isFastWakeSource(this.lastWakeSource) && Date.now() - this.lastWakeAt < 800) return;
      this.acknowledgeWake(event.text, { source: event.source || 'engine', fromKws: isFastWakeSource(event.source) });
      return;
    }
    // 语音测试模式不把话送进对话；但命中了唤醒词仍给出立刻反馈，方便确认链路。
    if (config.chatEnabled !== true) {
      const wake = parseWake(event.text, config.wakeWord);
      if (wake.woke) {
        if (!event.kwsAcked) this.acknowledgeWake(event.text, { source: 'asr' });
        else if (!this.speaking) {
          this.phase = 'listening';
          this.emitState();
        }
      }
      return;
    }
    this.handleText(event.text, {
      kwsAcked: event.kwsAcked === true,
      wakeParsed: event.wakeParsed,
      wakeCommand: event.wakeCommand,
      commandText: event.commandText,
    });
  }

  handleText(text, meta = {}) {
    const config = this.config();
    const spoken = String(text || '').trim();
    if (!spoken) return;
    if (this.consoleBlocks(config)) return;
    if (config.chatEnabled !== true) return;
    // 回声保护要在 directChat 之前：否则 AI 会把扬声器里自己的回复再发一遍。
    if (this.isEcho(spoken, { explicit: this.pttActive })) return;
    if (!isUsableSpeech(spoken, this.pttActive || meta.kwsAcked === true)) return;
    // 文字指纹相似度只是诊断信息，不能拿“和录入句不像”来拦截真实命令。
    const now = Date.now();
    const kwsAcked = meta.kwsAcked === true;
    if (config.directChat === true) {
      // 中控台是主动对话界面：听到什么就发什么，不再要求唤醒词。
      const wake = meta.wakeParsed || parseWake(spoken, config.wakeWord);
      if (wake.woke) {
        if (!kwsAcked) this.acknowledgeWake(spoken, { source: 'asr' });
        const command = meta.wakeCommand !== undefined ? meta.wakeCommand : wake.command;
        if (!command || !isUsableSpeech(command, true)) {
          if (!this.speaking) {
            this.phase = 'listening';
            this.emitState();
          }
          return;
        }
        this.pttActive = false;
        this.armConversation(120_000);
        this.send(command, { allowShort: true });
        return;
      }
      if (!isUsableSpeech(spoken, true)) return;
      this.pttActive = false;
      this.awaitingUntil = 0;
      this.armConversation(120_000);
      this.send(spoken, { allowShort: true });
      return;
    }
    if (this.pttActive) {
      if (isDismissCommand(spoken)) {
        this.dismissConversation(spoken);
        return;
      }
      if (this.pttTimer) clearTimeout(this.pttTimer);
      this.pttTimer = null;
      this.pttDraining = false;
      this.pttActive = false;
      this.awaitingUntil = 0;
      this.armConversation(120_000);
      this.send(spoken, { allowShort: true });
      return;
    }
    if (!config.enabled) return;
    const wake = meta.wakeParsed || parseWake(spoken, config.wakeWord);
    // bargeIn 关闭时，助手正在朗读普通回复就只用唤醒词或按住说话来插话；
    // 唤醒后的应答期不算内，那时用户本来就可以直接接话。
    if (this.speaking && this.speakingKind === 'reply' && config.bargeIn === false && !wake.woke) return;
    if (wake.woke) {
      const command = meta.wakeCommand !== undefined ? meta.wakeCommand : wake.command;
      if (command && isDismissCommand(command)) {
        this.dismissConversation(command);
        return;
      }
      // KWS 没命中时，整句识别兜底同样播报即时回应；已经应答过的同一句绝不重复播。
      if (!kwsAcked) this.acknowledgeWake(spoken, { source: 'asr' });
      else {
        this.awaitingUntil = Math.max(this.awaitingUntil, now + WAKE_WINDOW_MS);
        if (command && isUsableSpeech(command, true)) this.cancelWakeAck();
      }
      if (command && isUsableSpeech(command, true)) this.send(command, { allowShort: true });
      else if (!this.speaking) {
        this.phase = 'listening';
        this.emitState();
      }
      return;
    }
    // KWS 已确认唤醒、流式预览也看到了后半句，但最终 ASR 把开头整段吞掉：
    // 最终文本整体就是正文，直接发送一次。
    if (meta.commandText && isFollowUpUsable(meta.commandText, config.wakeWord)) {
      if (isDismissCommand(meta.commandText)) {
        this.dismissConversation(meta.commandText);
        return;
      }
      // 只有真的发出去了才消耗接话窗口：被去重/被拒绝时窗口要留着，
      // 否则用户紧接着说的真命令会被白白吞掉。
      if (this.send(meta.commandText, { allowShort: true })) this.awaitingUntil = 0;
      return;
    }
    if (now < this.awaitingUntil || now < this.conversationUntil) {
      if (isDismissCommand(spoken)) {
        this.dismissConversation(spoken);
        return;
      }
      if (isFollowUpUsable(spoken, config.wakeWord) && this.send(spoken, { allowShort: true })) {
        this.awaitingUntil = 0;
      }
    }
  }

  send(text, options = {}) {
    const value = String(text || '').trim();
    if (!value) return false;
    if (!isUsableSpeech(value, Boolean(options.allowShort))) return false;
    const now = Date.now();
    // 明确的后续命令一到，未出声的唤醒应答就自动让路；已经起播的应答按现有顺序保留。
    if (this.pendingAck && !this.pendingAck.spoken) {
      this.cancelWakeAck();
      this.pendingAck = null;
    }
    // 同一句噪音/幻听在短时间内重复出现时只处理一次。
    if (value === this.lastSentText && now - this.lastSentAt < 15_000) return false;
    this.lastSentText = value;
    this.lastSentAt = now;
    // 用户插话：先停旧朗读和旧模型回合，再开新的一轮。
    // 唯一的例外是刚唤醒的短应答：用户在同一句话里接着说命令时，不能把「在的」掐断。
    const keepAck = this.speaking && this.speakingKind === 'ack';
    if (!keepAck) this.interrupt();
    const chat = this.core?.chat;
    if (chat?.active) {
      try { chat.stop(); } catch { /* ignore */ }
    }
    this.pendingCommand = true;
    this.lastVoiceCommandAt = now;
    this.phase = keepAck ? 'speaking' : 'thinking';
    this.armConversation(120_000);
    this.emitState();

    // 本地优先：语音和网页输入走同一条本地链路。
    // 服务器只负责后台同步，不能当成交互入口——否则离线时说「你好」只会卡在重连上。
    const payload = { text: value, interrupt: true, autoApprove: this.autoApprove };
    const epoch = ++this.runEpoch;
    const stillCurrent = () => epoch === this.runEpoch;
    const request = this.startLocalChat(
      chat,
      payload,
      6,
      (accepted) => {
        if (!stillCurrent()) return;
        this.voiceRunId = String(accepted?.runId || '');
      },
      stillCurrent,
    );

    // 返回这次发送的 Promise（调用方可以 await 它）；
    // 被去重/被拒时上面已经提前 return false，调用方据此知道「这次没发出去」。
    return Promise.resolve(request).then(() => {
      // 本地回合结束后 chat.event 会推 run.start / delta / message，朗读由 onChatEvent 接。
    }).catch((err) => {
      if (epoch !== this.runEpoch) return;
      this.lastError = `发送失败：${err?.message || err}`.slice(0, 300);
      // 发送失败就把去重键还回去：否则用户再说同一句话会被当成重复幻听，
      // 15 秒内既不发送也不报错，看起来就是「它没听见我」。
      this.lastSentText = '';
      this.lastSentAt = 0;
      this.pendingCommand = false;
      this.phase = this.listening ? 'listening' : 'idle';
      this.emitState();
      try {
        this.core?.logger?.error?.('语音发送失败', { error: this.lastError, text: value.slice(0, 120) });
      } catch {
        /* ignore */
      }
    });
    // 返回值给调用方判断「这一次到底有没有发出去」：去重/被拒时是 false。
    return true;
  }

  /**
   * 本地发送：上一轮还在收尾（abort 是异步的）时，chat.send 会报「执行中」。
   * 这里短暂等待并重试，避免语音每次都撞在这个竞态上变成「不回复」。
   */
  startLocalChat(chat, payload, retries = 12, onAccepted, stillCurrent = () => true) {
    if (typeof chat?.send !== 'function') return Promise.reject(new Error('本地对话不可用'));
    const attempt = (left) => {
      // 等待冲突回合收尾的 250ms 里可能已经被新语音/PTT/关闭取消；旧命令绝不能偷偷重发。
      if (!stillCurrent()) return Promise.resolve(null);
      let bound = false;
      const accept = (result) => {
        if (!bound && stillCurrent() && result?.runId) {
          bound = true;
          onAccepted?.(result);
        }
        return result;
      };
      let request;
      try {
        // 同步调用：和打字发送一样立刻进入 chat.send（用户消息马上落库）。
        request = chat.send(payload, accept);
      } catch (err) {
        request = Promise.reject(err);
      }
      if (!request?.then) accept(request);
      return Promise.resolve(request).then(accept).catch((err) => {
        if (!stillCurrent()) return null;
        if (left <= 0) throw err;
        const busy = /执行中|停止|conflict|busy/i.test(String(err?.message || err));
        if (!busy) throw err;
        try { chat.stop(); } catch { /* ignore */ }
        return new Promise((resolve) => setTimeout(resolve, 250)).then(() => {
          if (!stillCurrent()) return null;
          return attempt(left - 1);
        });
      });
    };
    return attempt(retries);
  }

  _dispatchSpeech(text, config) {
    const clean = String(text || '')
      .replace(/```[\s\S]*?```/g, ' 代码已展示在屏幕上。 ')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/[*_`#>~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return;
    if (config.ttsProvider === 'edge' || this.consoleOpen) this.speakClient(clean);
    else this.speak(clean);
  }

  onChatEvent(event) {
    const config = this.config();
    // 朗读只要求中控台窗口打开；失焦时也应该继续把回复读完。
    if (config.consoleOnly === true && !this.consoleOpen) return;
    // 只认语音服务所在的主会话，不朗读手机、任务、子 Agent 等其它会话的进度文本。
    const sid = event.sessionId || event.message?.sessionId || 'main';
    if (sid !== this.voiceSessionId) return;

    // 1. 流式 delta 边吐字边合成：首个短句遇到逗号/句号立刻开播，大幅压低首字语音延迟
    if (event.type === 'delta') {
      if (!this.voiceRunId || (event.runId && event.runId !== this.voiceRunId)) return;
      if (config.chatEnabled !== true || config.autoSpeak === false) return;
      const chunk = String(event.text || '');
      if (!chunk) return;
      this.streamSpeechBuffer += chunk;
      // 跳过未闭合的 <think> 或代码块
      if ((this.streamSpeechBuffer.includes('<think>') && !this.streamSpeechBuffer.includes('</think>'))
        || ((this.streamSpeechBuffer.match(/```/g) || []).length % 2 === 1)) {
        return;
      }
      const isFirstClause = this.streamedForRunId !== this.voiceRunId;
      const boundaryRe = isFirstClause ? /[，,：:。！？.!?；;\n]/ : /[。！？.!?；;\n]/;
      const minLen = isFirstClause ? 7 : 12;
      while (true) {
        const match = this.streamSpeechBuffer.match(boundaryRe);
        if (!match || match.index === undefined) break;
        const cut = match.index + 1;
        if (cut < minLen && this.streamSpeechBuffer.length < 48) break;
        const phrase = this.streamSpeechBuffer.slice(0, cut).trim();
        this.streamSpeechBuffer = this.streamSpeechBuffer.slice(cut);
        if (phrase) {
          this.streamedForRunId = this.voiceRunId;
          this.lastSentText = '';
          this.lastSentAt = 0;
          this._dispatchSpeech(phrase, config);
        }
      }
      return;
    }

    if (event.type === 'run.end') {
      if (!event.runId || event.runId !== this.voiceRunId) return;
      // 把流式缓冲区残留的最后半句补播完
      if (this.streamedForRunId === this.voiceRunId && this.streamSpeechBuffer.trim() && config.autoSpeak !== false) {
        this._dispatchSpeech(this.streamSpeechBuffer, config);
      }
      this.streamSpeechBuffer = '';
      this.streamedForRunId = '';
      this.voiceRunId = '';
      this.lastSentText = '';
      this.lastSentAt = 0;
      if (this.pendingCommand) {
        this.pendingCommand = false;
        if (this.phase === 'thinking') {
          this.phase = this.listening ? 'listening' : 'idle';
          this.emitState();
        }
      }
      return;
    }

    if (event.type !== 'message' || event.message?.role !== 'assistant' || event.message.kind !== 'text') return;
    const matchesActiveVoiceRun = Boolean(this.voiceRunId && event.message.runId === this.voiceRunId);
    const isAsyncVoiceFollowUp = Boolean(
      !this.voiceRunId
      && this.lastVoiceCommandAt
      && Date.now() - this.lastVoiceCommandAt < 10 * 60_000
      && this.consoleOpen
      && this.consoleActive
      && event.message.runId
    );
    if (!matchesActiveVoiceRun && !isAsyncVoiceFollowUp) return;
    if (config.chatEnabled !== true) return;
    const text = String(event.message.text || '').trim();
    if (text === '已停止。') return;
    // 跳过系统原始横幅（“《任务》提交验收：…” / “《任务》需要你决定：…”），由助理紧接着的自然语言汇报来播报
    if (isAsyncVoiceFollowUp && /^《.+?》(?:提交验收|需要你决定)[：:]/.test(text)) return;
    if (text) {
      this.lastSentText = '';
      this.lastSentAt = 0;
    }
    if (config.autoSpeak === false) {
      this.pendingCommand = false;
      if (this.phase === 'thinking' && this.speakingKind !== 'ack') {
        this.phase = this.listening ? 'listening' : 'idle';
        this.emitState();
      }
      return;
    }
    // 如果本轮已经通过 delta 流式分段播报过，则不再重复整段朗读
    if (matchesActiveVoiceRun && this.streamedForRunId === this.voiceRunId) return;
    if (!text) return;
    this._dispatchSpeech(text, config);
  }

  /**
   * 把一段话交给网页端播放。ack=true 表示唤醒应答，需要：
   *   - 在 voice.speak 上带 ack / speechId，网页可识别它、并在真正播完后回执；
   *   - 回执只结束当前这一条朗读，旧音频迟到的回调不会把新回复误标成已结束。
   */
  speakClient(text, options = {}) {
    const value = String(text || '').trim();
    if (!value) return;
    const ack = options.ack === true;
    const now = Date.now();
    this.speaking = true;
    this.speakingKind = ack ? 'ack' : 'reply';
    if (!ack) this.pendingCommand = false;
    const speechId = `speech-${++this.speechSeq}`;
    this.activeSpeechId = speechId;
    this.phase = 'speaking';
    this.lastSpoken = value;
    this.spokenAt = now;
    this.recentSpoken.push({ text: value, at: now, ack });
    this.recentSpoken = this.recentSpoken.slice(-8);
    if (ack) {
      this.lastReplyAt = now;
      this.lastAckLatencyMs = this.lastWakeAt ? Math.max(0, now - this.lastWakeAt) : 0;
      this.wakeReplyCount += 1;
    }
    try {
      this.core?.events?.emit?.('chat.event', {
        type: 'voice.speak',
        text: value,
        speechId,
        // 中控台在场时由中控台播；主窗口别再播一遍。
        // 这个字段要跟着事件走：只看上一条 voice.state 的快照会慢半拍，可能两边同时出声。
        consoleOpen: this.consoleOpen,
        // 多个中控台同时打开时，只交给最近聚焦的窗口。
        clientId: [...this.consoles].filter(([id]) => id !== ANONYMOUS_CONSOLE)
          .sort(([, a], [, b]) => Number(b.focused) - Number(a.focused) || b.at - a.at)[0]?.[0],
        ...(ack ? { ack: true, local: true, at: new Date(now).toISOString() } : {}),
      });
    } catch {
      /* ignore */
    }
    if (this.speakTimer) clearTimeout(this.speakTimer);
    this.speakTimer = setTimeout(() => this.doneSpeaking(speechId), Math.max(ack ? 4_000 : 15_000, value.length * 260));
    this.speakTimer.unref?.();
    this.emitState();
  }

  doneSpeaking(speechId) {
    // 带 speechId 时只允许结束当前正在播的这一条；无参调用兼容旧接口/旧客户端。
    if (speechId && this.activeSpeechId && speechId !== this.activeSpeechId) return false;
    if (this.speakTimer) clearTimeout(this.speakTimer);
    this.speakTimer = null;
    if (!this.speaking) return false;
    const wasAck = this.speakingKind === 'ack';
    this.speaking = false;
    this.speakingKind = '';
    this.activeSpeechId = '';
    // 朗读结束后仍保留一段回声窗口，扬声器的尾音常常在播放结束后才被识别到。
    const now = Date.now();
    this.spokenAt = now;
    this.echoTailUntil = now + ECHO_TAIL_MS;
    if (this.pendingAck?.spoken) this.pendingAck = null;
    const config = this.config();
    const waitingForReply = wasAck && this.pendingCommand;
    if (wasAck && this.pendingCommand) {
      // 命令已收下、模型正在想；应答只是先说出口的「在的」，播完不能退回聆听态。
      this.phase = this.listening ? 'thinking' : 'idle';
      this.awaitingUntil = 0;
    } else if (wasAck) {
      // 只说了一声「小坚果」：应答播完后仍给用户一个接话窗口，即使 continuous 关闭。
      this.phase = this.listening ? 'listening' : 'idle';
      this.awaitingUntil = Math.max(this.awaitingUntil || 0, now + WAKE_WINDOW_MS);
      if (config.continuous !== false) this.armConversation(120_000);
    } else if (config.continuous !== false && now < this.conversationUntil) {
      this.phase = 'listening';
      this.awaitingUntil = now + 60_000;
      this.armConversation(120_000);
    } else {
      this.phase = 'idle';
      this.awaitingUntil = 0;
      this.conversationUntil = 0;
    }
    // 播完应答时若命令还在模型里，pendingCommand 必须保留给本轮 run.end / 第一条回复收尾。
    if (!waitingForReply) this.pendingCommand = false;
    this.emitState();
    return true;
  }

  speak(text) {
    const value = String(text || '').trim();
    if (!value || !this.capabilities.speak) return;
    if (this.speaking) {
      // 浏览器端正在播放唤醒应答时，下一条回复仍走同一条网页播放队列，避免等一个永远不会来的引擎回调。
      if (this.speakingKind === 'ack') {
        this.speakClient(value, { ack: false });
        return;
      }
      this.speechQueue.push(value);
      return;
    }
    const speechId = `speech-${++this.speechSeq}`;
    this.speaking = true;
    this.speakingKind = 'reply';
    this.activeSpeechId = speechId;
    this.pendingCommand = false;
    this.phase = 'speaking';
    const now = Date.now();
    this.lastSpoken = value;
    this.spokenAt = now;
    this.recentSpoken.push({ text: value, at: now, ack: false });
    this.recentSpoken = this.recentSpoken.slice(-8);
    this.emitState();
    const generation = (this.speakGeneration || 0) + 1;
    this.speakGeneration = generation;
    this.engine.speak(value, {
      onDone: () => {
        if (generation !== this.speakGeneration) return;
        if (this.activeSpeechId !== speechId) return;
        const next = this.speechQueue.shift();
        if (next) {
          this.speaking = false;
          this.activeSpeechId = '';
          this.speak(next);
          return;
        }
        this.doneSpeaking(speechId);
      },
    });
  }

  /** 立即停止朗读并清空待播队列。 */
  interrupt() {
    this.speakGeneration = (this.speakGeneration || 0) + 1;
    this.runEpoch = (this.runEpoch || 0) + 1;
    this.voiceRunId = '';
    this.streamSpeechBuffer = '';
    this.streamedForRunId = '';
    this.speechQueue = [];
    if (this.pendingAck?.timer) clearTimeout(this.pendingAck.timer);
    this.pendingAck = null;
    this.recentSpoken = [];
    this.echoTailUntil = 0;
    this.activeSpeechId = '';
    this.speakingKind = '';
    this.pendingCommand = false;
    if (this.speakTimer) clearTimeout(this.speakTimer);
    this.speakTimer = null;
    try {
      this.core?.events?.emit?.('chat.event', { type: 'voice.stop' });
    } catch {
      /* ignore */
    }
    if (!this.speaking) {
      if (this.phase !== 'thinking') return false;
      this.phase = this.listening ? 'listening' : 'idle';
      this.emitState();
      return true;
    }
    this.engine?.stopSpeak?.();
    this.speaking = false;
    this.phase = this.listening ? 'listening' : 'idle';
    this.emitState();
    return true;
  }
}
