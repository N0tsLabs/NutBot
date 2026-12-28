/**
 * 同步状态的默认值。
 *
 * 这些默认值不属于「本机配置」，而是「这个 Harness 的样子」：
 * 人格、执行策略、agent 配置。它们会被写进 op log，在所有设备间同步。
 * 所以代码里只放「第一次创建时的初值」，之后以日志里的最新值为准。
 */

export function defaultPersona() {
  return {
    /** 助手对外显示的名字 */
    name: '坚果',
    /** 一句话人格 */
    tone: '简洁、直接，先说结论再给理由',
    /** 交流温度：warm / neutral / professional */
    warmth: 'warm',
    /** 行为边界 */
    boundaries: '不替用户做不可逆的决定；不确定时先问；执行有副作用的操作前说明影响',
    /** 追加到 agent 提示词末尾的自定义内容 */
    systemPrompt: '',
  };
}

export function defaultPolicy() {
  return {
    defaultMode: 'allowlist',
    onMiss: 'allow',
    maxRuntimeSec: 900,
    allowedExecutors: ['shell', 'agent', 'noop'],
    allow: [
      '^git\\s',
      '^npm\\s',
      '^pnpm\\s',
      '^node\\s',
      '^python3?\\s',
      '^(dir|ls|pwd|whoami|hostname|echo)\\b',
      '^(cat|type|head|tail)\\b',
    ],
    deny: [
      '(^|\\s)rm\\s+-[a-z]*[rf][a-z]*\\s+/(\\s|$)',
      '(^|\\s)rm\\s+-[a-z]*[rf][a-z]*\\s+\\*(\\s|$)',
      '^(del|rmdir)\\s+[a-z]:\\\\\\s*$',
      'Remove-Item[^\\n]*-Recurse[^\\n]*-Force',
      '^(rmdir|rd)\\s+/s\\b',
      'git\\s+reset\\s+--hard\\b',
      'git\\s+clean\\s+-[a-z]*f',
      'git\\s+push\\s+--force\\b',
      '^(format|mkfs|diskpart)\\b',
      '^(shutdown|reboot|halt)\\b',
      'dd\\s+if=',
      ':\\(\\)\\s*\\{',
      'curl[^|]*\\|\\s*(ba)?sh',
    ],
  };
}

export function defaultAgentConfig() {
  return {
    defaultProfile: 'claude',
    profiles: {
      claude: ['claude', '-p', '{prompt}'],
      codex: ['codex', 'exec', '{prompt}'],
      dsh: ['dsh', 'run', '{prompt}'],
    },
  };
}

export function defaultSyncConfig() {
  return {
    /** 同步轮询间隔（秒） */
    intervalSec: 12,
    /** 单次增量上限 */
    batchSize: 200,
    /** 请求超时（毫秒） */
    timeoutMs: 8000,
  };
}

export function defaultExecutionConfig() {
  return {
    maxConcurrent: 3,
    maxOutputBytes: 262_144,
    shellTimeoutSec: 900,
  };
}

/** 用户身份：怎么称呼你、你的时区。和人格一样属于“这个 Harness 是谁”。 */
export function defaultIdentity() {
  return {
    userName: '',
    aliases: [],
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    locale: 'zh-CN',
  };
}

/**
 * 主动交互配置。
 * 默认开启，但永远可以被用户一键关掉——这是“不被骚扰”的底线。
 */
export function defaultProactive() {
  return {
    enabled: true,
    quietHours: { start: '23:00', end: '08:00' },
    minIntervalMin: 90,
    maxPerDay: 4,
    updatedAt: null,
  };
}

/**
 * 每日简报 / 复盘。默认只在固定时间出现，不再随机闲聊：
 *   - morning：08:30，模型判断今天有没有值得提醒的事，没有就 SILENCE；
 *   - daily：   21:00，总结今天做了什么、记住了什么；
 *   - weekly：  周日 18:00，总结这一周并给出下周建议。
 */
export function defaultBriefs() {
  return {
    enabled: true,
    morning: { enabled: true, time: '08:30' },
    daily: { enabled: true, time: '21:00' },
    weekly: { enabled: true, weekday: 0, time: '18:00' },
    /** 复盘里最多列多少条任务/记忆，避免消息过长 */
    maxItems: 12,
    updatedAt: null,
  };
}

/**
 * 决策圆桌：让 2-3 个模型独立讨论，再由裁判收敛。
 * auto: off（只在用户要求时）/ ask（助理先问）/ high（高风险自动开）。
 */
export function defaultRoundtable() {
  return {
    enabled: true,
    auto: 'high',
    requireApproval: false,
    seats: 2,
    rounds: 1,
    maxTokensPerSeat: 700,
    dailyBudget: 80000,
    /** 选中的参与模型；空数组表示自动挑不同供应商的模型 */
    models: [],
    /** 裁判模型；null 表示用主助理默认模型 */
    judge: null,
    updatedAt: null,
  };
}

/** 余额提醒只做“低于下限”，不限制消费。金额可按币种配置。 */
export function defaultBalanceConfig() {
  return {
    enabled: true,
    minBalanceCny: 10,
    minBalanceUsd: 3,
    minQuotaPercent: 15,
    updatedAt: null,
  };
}

/**
 * 事件触发规则：把“发生什么”与“做什么”分开。
 * action: notify（写一条主动消息）| task（开一个任务）| skill（用技能跑任务）
 */
export function defaultEventRules() {
  return [];
}

export function defaultEventRule() {
  return {
    id: '',
    name: '',
    event: 'task.failed',
    enabled: true,
    action: 'notify',
    prompt: '',
    executor: 'agent',
    command: '',
    skill: '',
    deviceId: '',
    cooldownMin: 30,
    updatedAt: null,
  };
}

/** 语音配置：默认关闭，打开后常驻监听唤醒词。 */
export function defaultVoice() {
  return {
    enabled: false,
    wakeWord: '小坚果',
    /**
     * 命中唤醒词后立即播报的内置短应答，不经过大模型、不访问网络。
     * 留空字符串表示关闭即时应答，仅进入聆听状态。
     */
    wakeReply: '在的',
    autoSpeak: true,
    culture: 'zh-CN',
    /** sttCommand 的输出格式：json = 我们的协议；lines = 每行一句话 */
    sttFormat: 'json',
    /** 可选：外部识别命令（按行输出 JSON），跨平台接 sherpa-onnx / whisper.cpp */
    sttCommand: '',
    /** 可选：固定麦克风（ffmpeg dshow 名字）；空字符串表示跟随 Windows 默认 */
    inputDevice: '',
    /** 可选：外部朗读命令（文本从 stdin 进），跨平台接 piper 等 */
    ttsCommand: '',
    /** 朗读引擎：edge = 微软神经语音（在线、免费接口）；system = 本机系统语音 */
    ttsProvider: 'edge',
    /** Edge 神经语音名称 */
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    /** Edge 语速百分比，8 表示 +8% */
    edgeRate: 8,
    /** 环境降噪等级：off = 关闭，standard = 标准降噪（默认），high = 强力降噪 */
    noiseSuppression: 'standard',
    /**
     * 识别到的语音是否直接送进对话。
     * 默认关闭：先在独立语音页里做「只显示、不回答」的识别测试，
     * 避免识别错误、回声或误唤醒直接触发模型回复。
     */
    chatEnabled: false,
    /** 中控台直接对话：打开后任何识别到的话都直接发送，不再要求先说唤醒词 */
    directChat: false,
    /** 只在中控台打开且聚焦时监听；主窗口的对话页不再占用麦克风 */
    consoleOnly: true,
    /** 唤醒后保持连续对话，回答完继续听 */
    continuous: true,
    /** 朗读时允许用户直接插话 */
    bargeIn: true,
    /** 屏蔽与上一段朗读高度相似的识别结果，降低自问自答 */
    echoGuard: true,
    /** macOS `say -v <name>` 用的音色名 */
    voiceName: '',
    updatedAt: null,
  };
}

/** 首次引导里的性格模板。 */
export const PERSONA_PRESETS = {
  concise: {
    label: '简洁直接',
    tone: '简洁、直接，先给结论再给理由',
    warmth: 'neutral',
    boundaries: '不替用户做不可逆的决定；不确定时先问；执行有副作用的操作前说明影响',
    systemPrompt: '',
  },
  warm: {
    label: '温和陪伴',
    tone: '温和、耐心，像熟悉的朋友一样说话',
    warmth: 'warm',
    boundaries: '先理解再建议；不评判；不强行安慰',
    systemPrompt: '可以自然关心对方的状态，不必每句都回到任务。',
  },
  professional: {
    label: '专业严谨',
    tone: '专业、严谨，给依据、边界和下一步',
    warmth: 'professional',
    boundaries: '区分事实与推测；不确定就明确说不确定',
    systemPrompt: '',
  },
  witty: {
    label: '幽默一点',
    tone: '轻松、有幽默感，但不过度',
    warmth: 'warm',
    boundaries: '玩笑适可而止；正事不含糊',
    systemPrompt: '偶尔开个玩笑或自嘲，但不要硬抖机灵。',
  },
};
