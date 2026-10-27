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
    /** 行为边界 */
    boundaries: '不替用户做不可逆的决定；不确定时先问；执行有副作用的操作前说明影响',
    /** 追加到 agent 提示词末尾的自定义内容 */
    systemPrompt: '',
  };
}

export function defaultPolicy() {
  return {
    defaultMode: 'allowlist',
    onMiss: 'ask',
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
      '^(del|rmdir)\\s+[a-z]:\\\\\\s*$',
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
