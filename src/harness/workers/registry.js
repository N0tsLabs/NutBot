/**
 * 外部 Agent 执行引擎注册表。
 *
 * 这里说的「引擎」是 Claude Code / Codex / OpenCode / Gemini CLI 这类
 * 自带 Agent 循环的 CLI，不是 NutBot 自己的 Harness 内核。
 *
 * 每个引擎只描述「怎么启动、怎么恢复、事件长什么样」，真正的进程管理、
 * 事件归一化和任务会话写入在 service.js / adapters 里。
 *
 * 新增一个引擎通常只需要：
 *   1. 在 WORKER_DEFINITIONS 里加一条 profile；
 *   2. 在 adapters/jsonl.js 里补一个 parser（如果它的 JSONL 格式不同）；
 *   3. 在 src/web/brand-icons.js 里加一个图标。
 */
import { homedir } from 'node:os';
import { join } from 'node:path';

const isWindows = process.platform === 'win32';

/** 引擎能力：给 UI 和调度用，不参与安全判断。 */
function caps(value = {}) {
  return {
    stream: false,
    resume: false,
    model: false,
    approvals: false,
    attachments: false,
    systemPrompt: false,
    cost: false,
    ...value,
  };
}

/**
 * permission 是「任务权限」到「引擎参数」的映射：
 *   ask  = 需要逐次批准（没有原生审批时尽量只读/自动拒绝危险动作）
 *   edit = 工作区内可写，危险命令仍由引擎自己把关
 *   auto = 完全放行（只应在用户明确开启完全权限时用）
 */
function permission(ask = [], edit = [], auto = []) {
  return { ask, edit, auto };
}

export const WORKER_DEFINITIONS = [
  {
    id: 'builtin',
    name: '内置执行器',
    vendor: 'NutBot',
    region: 'builtin',
    icon: 'builtin',
    color: '#949494',
    adapter: 'builtin',
    builtin: true,
    command: '',
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
      approvals: true,
      attachments: true,
      systemPrompt: true,
      cost: true,
    }),
    description: 'NutBot 自己的模型循环，记忆、工具、审批和验收完全一体。',
    install: null,
    auth: null,
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    vendor: 'OpenCode',
    region: 'international',
    icon: 'opencode',
    color: '#898989',
    adapter: 'opencode',
    command: 'opencode',
    detectArgs: ['--version'],
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
      approvals: true,
      attachments: true,
      cost: true,
    }),
    description: '原生 HTTP 服务 + CLI 事件流；支持逐次授权、会话导出和模型列表。',
    install: { npm: 'opencode-ai', url: 'https://opencode.ai/docs/cli/' },
    auth: {
      env: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY'],
      files: ['.local/share/opencode/auth.json', '.local/state/opencode/service.json'],
      loginArgs: ['auth', 'login'],
      gatewaySupported: true,
    },
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    vendor: 'Anthropic',
    region: 'international',
    icon: 'claude',
    color: '#8a8a8a',
    adapter: 'jsonl',
    parser: 'claude',
    command: 'claude',
    detectArgs: ['--version'],
    runArgs: ['-p', '--output-format', 'stream-json', '--verbose'],
    promptMode: 'stdin',
    sessionFlag: ['--session-id', '{sessionId}'],
    supportsNewSessionId: true,
    resumeFlag: ['--resume', '{sessionId}'],
    modelFlag: ['--model', '{model}'],
    permission: permission(
      ['--permission-mode', 'acceptEdits', '--permission-prompts', 'none'],
      ['--permission-mode', 'acceptEdits', '--permission-prompts', 'none'],
      ['--dangerously-skip-permissions'],
    ),
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
      attachments: false,
      cost: true,
    }),
    description: 'Anthropic 官方 Agent CLI；用你自己的 Claude 订阅，支持会话恢复和 stream-json。',
    install: { npm: '@anthropic-ai/claude-code', url: 'https://docs.anthropic.com/en/docs/claude-code' },
    auth: {
      env: ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'],
      files: ['.claude/.credentials.json', '.claude.json'],
      loginArgs: ['login'],
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    vendor: 'OpenAI',
    region: 'international',
    icon: 'codex',
    color: '#818181',
    adapter: 'jsonl',
    parser: 'codex',
    command: 'codex',
    detectArgs: ['--version'],
    runArgs: ['exec', '--json', '--skip-git-repo-check', '-c', 'approval_policy="never"'],
    resumeArgs: ['exec', 'resume', '--json', '--skip-git-repo-check', '-c', 'approval_policy="never"', '{sessionId}'],
    promptMode: 'stdin',
    stdinMarker: '-',
    modelFlag: ['-m', '{model}'],
    permission: permission(
      ['--sandbox', 'workspace-write'],
      ['--sandbox', 'workspace-write'],
      ['--dangerously-bypass-approvals-and-sandbox'],
    ),
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
      attachments: true,
      cost: true,
    }),
    description: 'OpenAI Codex CLI；JSONL 事件、exec resume 和沙箱模式都比较完整。',
    install: { npm: '@openai/codex', url: 'https://developers.openai.com/codex/cli' },
    auth: {
      env: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
      files: ['.codex/auth.json', '.codex/config.toml'],
      authCheckArgs: ['login', 'status'],
      loginArgs: ['login'],
    },
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    vendor: 'Google',
    region: 'international',
    icon: 'gemini',
    color: '#7f7f7f',
    adapter: 'jsonl',
    parser: 'gemini',
    command: 'gemini',
    detectArgs: ['--version'],
    runArgs: ['--prompt', '{prompt}', '--output-format', 'stream-json', '--skip-trust'],
    promptMode: 'template',
    sessionFlag: ['--session-id', '{sessionId}'],
    supportsNewSessionId: true,
    resumeFlag: ['--resume', '{sessionId}'],
    modelFlag: ['-m', '{model}'],
    permission: permission(
      ['--approval-mode', 'auto_edit'],
      ['--approval-mode', 'auto_edit'],
      ['--approval-mode', 'yolo'],
    ),
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
      cost: true,
    }),
    description: 'Google Gemini CLI；原生 ACP，也支持 stream-json 和会话恢复。',
    install: { npm: '@google/gemini-cli', url: 'https://geminicli.com/docs/' },
    auth: {
      env: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
      files: ['.gemini/oauth_creds.json', '.gemini/settings.json'],
      loginArgs: [],
      gatewaySupported: true,
    },
  },
  {
    id: 'qwen',
    name: 'Qwen Code',
    vendor: 'Alibaba',
    region: 'domestic',
    icon: 'qwen',
    color: '#686868',
    adapter: 'jsonl',
    parser: 'qwen',
    command: 'qwen',
    detectArgs: ['--version'],
    runArgs: ['--output-format', 'stream-json'],
    gatewayArgs: ['--auth-type', 'openai', '--openai-base-url', '{gatewayUrl}/v1', '--openai-api-key', '{gatewayKey}'],
    promptMode: 'positional',
    sessionFlag: ['--session-id', '{sessionId}'],
    supportsNewSessionId: true,
    resumeFlag: ['--resume', '{sessionId}'],
    modelFlag: ['-m', '{model}'],
    permission: permission(
      ['--approval-mode', 'auto-edit'],
      ['--approval-mode', 'auto-edit'],
      ['--approval-mode', 'yolo'],
    ),
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
      systemPrompt: true,
      cost: true,
    }),
    description: 'Qwen Code，Gemini CLI 同源但工具和模型更偏通义；支持 session-id 与 ACP。',
    install: { npm: '@qwen-code/qwen-code', url: 'https://github.com/QwenLM/qwen-code' },
    auth: {
      env: ['DASHSCOPE_API_KEY', 'OPENAI_API_KEY'],
      files: ['.qwen/oauth_creds.json', '.qwen/settings.json'],
      loginArgs: [],
      gatewaySupported: true,
    },
  },
  {
    id: 'kimi',
    name: 'Kimi Code',
    vendor: 'Moonshot',
    region: 'domestic',
    icon: 'kimi',
    color: '#717171',
    adapter: 'jsonl',
    parser: 'kimi',
    command: 'kimi',
    binCandidates: [join(homedir(), '.kimi-code', 'bin', isWindows ? 'kimi.exe' : 'kimi')],
    detectArgs: ['--version'],
    runArgs: ['-p', '{prompt}', '--output-format', 'stream-json'],
    promptMode: 'template',
    resumeFlag: ['--session', '{sessionId}'],
    continueFlag: ['--continue'],
    modelFlag: ['-m', '{model}'],
    // Kimi 在 --prompt 模式下不允许再传 --plan/--yolo/--auto；权限交给它自己的配置。
    permission: permission([], [], []),
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
    }),
    description: '月之暗面 Kimi Code CLI；支持 stream-json、会话恢复和 ACP。',
    install: { script: 'irm https://code.kimi.com/kimi-code/install.ps1 | iex', url: 'https://kimi.com/code/docs/' },
    auth: {
      env: ['MOONSHOT_API_KEY', 'KIMI_API_KEY'],
      files: ['.kimi-code/config.toml', '.kimi/credentials.json'],
      loginArgs: ['login'],
      gatewaySupported: true,
    },
  },
  {
    id: 'minimax',
    name: 'MiniMax Code',
    vendor: 'MiniMax',
    region: 'domestic',
    icon: 'minimax',
    color: '#6d6d6d',
    adapter: 'jsonl',
    parser: 'minimax',
    command: 'mcode',
    detectArgs: ['--version'],
    runArgs: ['exec', '--input', '-', '--output-format', 'stream-json'],
    promptMode: 'stdin',
    cwdFlag: ['--cwd', '{cwd}'],
    resumeFlag: ['--session', '{sessionId}'],
    modelFlag: ['--model', '{model}'],
    systemPromptFlag: ['--append-system-prompt', '{systemPrompt}'],
    permission: permission(
      ['--permission', 'smart'],
      ['--permission', 'smart'],
      ['--permission', 'full'],
    ),
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
      attachments: true,
      systemPrompt: true,
    }),
    description: 'MiniMax Code（mcode）；支持 stream-json、会话恢复和 ACP。',
    install: { npm: '@minimax-ai/code', url: 'https://agent.minimax.io/docs/cli/quick-start' },
    auth: {
      env: ['MINIMAX_API_KEY'],
      files: ['.minimax/config.json', '.mcode/auth.json'],
      loginArgs: ['login'],
    },
  },
  {
    id: 'deepseek',
    name: 'DeepSeek Harness',
    vendor: 'DeepSeek',
    region: 'domestic',
    icon: 'deepseek',
    color: '#6f6f6f',
    adapter: 'plain',
    parser: 'text',
    command: 'dsh',
    detectArgs: ['--version'],
    runArgs: ['--profile', 'headless', '{prompt}'],
    promptMode: 'template',
    permission: permission(
      [],
      [],
      [],
    ),
    envPermission: { ask: 'workspace-write', edit: 'workspace-write', auto: 'danger-full-access' },
    capabilities: caps({
      stream: false,
      resume: false,
      model: false,
    }),
    description: 'DeepSeek Harness 的 headless 一次性任务；只返回最终文本，没有会话恢复。支持 ACP 入口，后续可升级。',
    install: { npm: '@deepseek-ai/dsh', url: 'https://deepseekdocs.com/en/docs/user-guide/cli' },
    auth: {
      env: ['DEEPSEEK_API_KEY'],
      files: ['.dsh/profiles/headless/cordis.patch.yml'],
      loginArgs: [],
      gatewaySupported: true,
    },
  },
  {
    id: 'codebuddy',
    name: 'CodeBuddy Code',
    vendor: 'Tencent',
    region: 'domestic',
    icon: 'custom',
    color: '#5b8def',
    adapter: 'plain',
    parser: 'text',
    command: 'codebuddy',
    detectArgs: ['--version'],
    runArgs: ['-p', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: '腾讯 CodeBuddy Code CLI；支持国产混元与主流大模型编程。',
    install: { npm: '@tencent-ai/codebuddy-code', url: 'https://www.codebuddy.ai/' },
    auth: {
      env: ['CODEBUDDY_API_KEY'],
      files: ['.codebuddy/auth.json', '.codebuddy/config.json'],
      loginArgs: ['login'],
    },
  },
  {
    id: 'glm',
    name: 'GLM Code CLI',
    vendor: 'Zhipu AI',
    region: 'domestic',
    icon: 'custom',
    color: '#4e79a7',
    adapter: 'plain',
    parser: 'text',
    command: 'glm',
    detectArgs: ['--version'],
    runArgs: ['-p', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: '智谱清言 GLM Coding CLI；适合国内 GLM-4/CodeGeeX 系列模型开发。',
    install: { npm: '@zhipu-ai/glm-cli', url: 'https://docs.bigmodel.cn/' },
    auth: {
      env: ['ZHIPU_API_KEY', 'GLM_API_KEY'],
      files: ['.glm/config.json', '.zhipu/auth.json'],
      loginArgs: ['login'],
    },
    experimental: true,
  },
  {
    id: 'trae',
    name: 'Trae CLI',
    vendor: 'ByteDance',
    region: 'domestic',
    icon: 'custom',
    color: '#59a14f',
    adapter: 'plain',
    parser: 'text',
    command: 'trae',
    detectArgs: ['--version'],
    runArgs: ['-p', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: '字节跳动 Trae CLI；结合豆包/国产模型的本地代码 Agent 工具。',
    install: { npm: '@trae/cli', url: 'https://www.trae.ai/' },
    auth: {
      env: ['TRAE_API_KEY', 'ARK_API_KEY'],
      files: ['.trae/auth.json', '.trae/config.json'],
      loginArgs: ['login'],
    },
    experimental: true,
  },
  {
    id: 'cursor',
    name: 'Cursor CLI',
    vendor: 'Cursor',
    region: 'international',
    icon: 'cursor',
    color: '#9f9f9f',
    adapter: 'jsonl',
    parser: 'cursor',
    command: 'cursor-agent',
    binCandidates: [join(homedir(), '.local', 'bin', isWindows ? 'cursor-agent.exe' : 'cursor-agent')],
    detectArgs: ['--version'],
    runArgs: ['-p', '{prompt}', '--output-format', 'stream-json', '--force'],
    promptMode: 'template',
    resumeFlag: ['--resume', '{sessionId}'],
    modelFlag: ['--model', '{model}'],
    permission: permission(
      [],
      ['--force'],
      ['--force'],
    ),
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
      systemPrompt: true,
    }),
    description: 'Cursor CLI（cursor-agent）；支持 stream-json、resume 和 ACP。',
    install: { script: 'curl https://cursor.com/install -fsS | bash', url: 'https://cursor.com/docs/cli/headless' },
    auth: {
      env: ['CURSOR_API_KEY'],
      files: ['.cursor/cli-config.json', '.config/cursor/auth.json'],
      loginArgs: ['login'],
    },
  },
  {
    id: 'grok',
    name: 'Grok CLI',
    vendor: 'xAI',
    region: 'international',
    icon: 'grok',
    color: '#b8b8b8',
    adapter: 'plain',
    parser: 'text',
    command: 'grok',
    detectArgs: ['--version'],
    runArgs: ['-p', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: 'Grok CLI 以 ACP/文本为主，先作为通用引擎接入；不同版本参数可能不同。',
    install: { npm: '@vibe-kit/grok-cli', url: 'https://x.ai/cli' },
    auth: {
      env: ['XAI_API_KEY', 'GROK_API_KEY'],
      files: ['.grok/user-settings.json'],
      loginArgs: [],
    },
    experimental: true,
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot CLI',
    vendor: 'GitHub',
    region: 'international',
    icon: 'copilot',
    color: '#545454',
    adapter: 'jsonl',
    parser: 'copilot',
    command: 'copilot',
    detectArgs: ['--version'],
    runArgs: ['-p', '{prompt}', '--output-format', 'json'],
    promptMode: 'template',
    sessionFlag: ['--session-id', '{sessionId}'],
    supportsNewSessionId: true,
    resumeFlag: ['--resume', '{sessionId}'],
    modelFlag: ['--model', '{model}'],
    permission: permission(
      ['--allow-all-tools'],
      ['--allow-all-tools'],
      ['--allow-all'],
    ),
    capabilities: caps({
      stream: true,
      resume: true,
      model: true,
    }),
    description: 'GitHub Copilot CLI；支持 -p、JSONL、resume 和 ACP。',
    install: { npm: '@github/copilot', url: 'https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli' },
    auth: {
      env: ['GITHUB_TOKEN', 'GH_TOKEN', 'COPILOT_GITHUB_TOKEN'],
      files: ['.copilot/config.json', '.config/gh/hosts.yml'],
      loginArgs: ['auth', 'login'],
    },
  },
  {
    id: 'goose',
    name: 'Goose',
    vendor: 'Block',
    region: 'international',
    icon: 'goose',
    color: '#adadad',
    adapter: 'plain',
    parser: 'text',
    command: 'goose',
    detectArgs: ['--version'],
    runArgs: ['run', '-t', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: 'Goose 支持 ACP 和 run；先走一次性文本，后续可切 ACP。',
    install: { url: 'https://goose-docs.ai/docs/quickstart/' },
    auth: {
      env: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY'],
      files: ['.config/goose/config.yaml'],
      loginArgs: ['configure'],
    },
    experimental: true,
  },
  {
    id: 'amp',
    name: 'Amp',
    vendor: 'Sourcegraph',
    region: 'international',
    icon: 'amp',
    color: '#adadad',
    adapter: 'jsonl',
    parser: 'claude',
    command: 'amp',
    detectArgs: ['--version'],
    runArgs: ['-x', '{prompt}', '--stream-json'],
    promptMode: 'template',
    modelFlag: ['--model', '{model}'],
    capabilities: caps({
      stream: true,
      model: true,
    }),
    description: 'Amp CLI 的 execute 模式；支持 Claude Code 兼容的 stream-json。',
    install: { npm: '@sourcegraph/amp', url: 'https://ampcode.com/manual#install' },
    auth: {
      env: ['AMP_API_KEY', 'SRC_ACCESS_TOKEN'],
      files: ['.local/share/amp/secrets.json'],
      loginArgs: ['login'],
    },
  },
  {
    id: 'cline',
    name: 'Cline CLI',
    vendor: 'Cline',
    region: 'international',
    icon: 'custom',
    color: '#6366f1',
    adapter: 'plain',
    parser: 'text',
    command: 'cline',
    detectArgs: ['--version'],
    runArgs: ['--oneshot', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: 'Cline 官方 CLI；支持多模型配置与自主文件/终端执行。',
    install: { npm: 'cline', url: 'https://docs.cline.bot/' },
    auth: {
      env: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY'],
      files: ['.cline/config.json', '.cline/secrets.json'],
      loginArgs: ['auth'],
    },
    experimental: true,
  },
  {
    id: 'kilocode',
    name: 'Kilo Code CLI',
    vendor: 'Kilo Code',
    region: 'international',
    icon: 'custom',
    color: '#ec4899',
    adapter: 'plain',
    parser: 'text',
    command: 'kilocode',
    detectArgs: ['--version'],
    runArgs: ['--auto', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: 'Kilo Code CLI；支持多模型与自动化编码模式。',
    install: { npm: '@kilocode/cli', url: 'https://kilocode.ai/' },
    auth: {
      env: ['KILOCODE_API_KEY', 'OPENROUTER_API_KEY'],
      files: ['.kilocode/config.json'],
      loginArgs: ['auth'],
    },
    experimental: true,
  },
  {
    id: 'aider',
    name: 'Aider',
    vendor: 'Aider',
    region: 'international',
    icon: 'custom',
    color: '#14b8a6',
    adapter: 'plain',
    parser: 'text',
    command: 'aider',
    detectArgs: ['--version'],
    runArgs: ['--yes-always', '--message', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: '经典开源 Git-aware CLI 编程助手，支持几乎所有国内外模型。',
    install: { pip: 'aider-chat', url: 'https://aider.chat/docs/install.html' },
    auth: {
      env: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'DEEPSEEK_API_KEY'],
      files: ['.aider.conf.yml'],
      loginArgs: [],
    },
  },
  {
    id: 'auggie',
    name: 'Auggie CLI',
    vendor: 'Augment',
    region: 'international',
    icon: 'custom',
    color: '#8b5cf6',
    adapter: 'plain',
    parser: 'text',
    command: 'auggie',
    detectArgs: ['--version'],
    runArgs: ['--print', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: 'Augment Code 官方 CLI（Auggie），擅长大型代码库语义理解。',
    install: { npm: '@augmentcode/auggie', url: 'https://docs.augmentcode.com/cli/overview' },
    auth: {
      env: ['AUGMENT_API_TOKEN'],
      files: ['.augment/session.json'],
      loginArgs: ['login'],
    },
  },
  {
    id: 'crush',
    name: 'Crush',
    vendor: 'Charm',
    region: 'international',
    icon: 'custom',
    color: '#f43f5e',
    adapter: 'plain',
    parser: 'text',
    command: 'crush',
    detectArgs: ['--version'],
    runArgs: ['run', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: 'Charm 出品的终端 AI Agent，支持多模型与 LSP 集成。',
    install: { npm: '@charmland/crush', url: 'https://github.com/charmbracelet/crush' },
    auth: {
      env: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'],
      files: ['.config/crush/crush.json'],
      loginArgs: [],
    },
    experimental: true,
  },
  {
    id: 'droid',
    name: 'Factory Droid',
    vendor: 'Factory',
    region: 'international',
    icon: 'custom',
    color: '#f59e0b',
    adapter: 'plain',
    parser: 'text',
    command: 'droid',
    detectArgs: ['--version'],
    runArgs: ['exec', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: 'Factory Droid CLI；支持自主工程任务与 exec 非交互模式。',
    install: { url: 'https://docs.factory.ai/cli/getting-started/overview' },
    auth: {
      env: ['FACTORY_API_KEY'],
      files: ['.factory/auth.json'],
      loginArgs: ['login'],
    },
    experimental: true,
  },
  {
    id: 'openhands',
    name: 'OpenHands CLI',
    vendor: 'OpenHands',
    region: 'international',
    icon: 'custom',
    color: '#06b6d4',
    adapter: 'plain',
    parser: 'text',
    command: 'openhands',
    detectArgs: ['--version'],
    runArgs: ['--headless', '-t', '{prompt}'],
    promptMode: 'template',
    capabilities: caps({}),
    description: '开源自主软件工程 Agent（原 OpenDevin）CLI 模式。',
    install: { pip: 'openhands-ai', url: 'https://docs.all-hands.dev/' },
    auth: {
      env: ['LLM_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY'],
      files: ['.openhands/settings.json'],
      loginArgs: [],
    },
    experimental: true,
  },
];

const BY_ID = new Map(WORKER_DEFINITIONS.map((item) => [item.id, item]));

/** 允许用户/模型写 short id（claude / gpt / dsh…）时的别名。 */
const ALIASES = new Map([
  ['claude', 'claude-code'],
  ['claudecode', 'claude-code'],
  ['claude-code', 'claude-code'],
  ['gpt', 'codex'],
  ['openai', 'codex'],
  ['codex-cli', 'codex'],
  ['google', 'gemini'],
  ['gemini-cli', 'gemini'],
  ['qwen-code', 'qwen'],
  ['qwen3', 'qwen'],
  ['moonshot', 'kimi'],
  ['kimi-code', 'kimi'],
  ['mcode', 'minimax'],
  ['minimax-code', 'minimax'],
  ['dsh', 'deepseek'],
  ['deepseek-harness', 'deepseek'],
  ['cursor-agent', 'cursor'],
  ['gh-copilot', 'copilot'],
  ['tencent', 'codebuddy'],
  ['codebuddy-code', 'codebuddy'],
  ['zhipu', 'glm'],
  ['chatglm', 'glm'],
  ['zai', 'glm'],
  ['bytedance', 'trae'],
  ['doubao', 'trae'],
  ['kilo', 'kilocode'],
  ['augment', 'auggie'],
  ['factory', 'droid'],
  ['builtin', 'builtin'],
  ['internal', 'builtin'],
]);

export function workerDefinition(id) {
  const key = String(id || '').trim().toLowerCase();
  return BY_ID.get(key) || BY_ID.get(ALIASES.get(key)) || null;
}

export function workerDefinitions() {
  return WORKER_DEFINITIONS.slice();
}

export function workerLabel(id) {
  if (!id) return '内置';
  return workerDefinition(id)?.name || String(id);
}

export function workerIcon(id) {
  if (!id) return 'builtin';
  return workerDefinition(id)?.icon || 'custom';
}

export function workerColor(id) {
  return workerDefinition(id)?.color || '#959595';
}

export function workerInstallHint(id) {
  const def = workerDefinition(id);
  if (!def?.install) return '';
  if (def.install.npm) return `npm install -g ${def.install.npm}`;
  if (def.install.pip) return `pip install -U ${def.install.pip}`;
  if (def.install.script) return def.install.script;
  return def.install.url || '';
}

/** 共享配置里的 worker 开关；默认全部启用，实际可用性由本机检测决定。 */
export function defaultWorkerConfig() {
  return {
    enabled: {},
    default: '',
    updatedAt: null,
  };
}

export function normalizeWorkerConfig(value = {}) {
  const enabled = {};
  for (const [id, flag] of Object.entries(value.enabled || {})) {
    const def = workerDefinition(id);
    if (!def) continue;
    enabled[def.id] = flag !== false;
  }
  const preferred = workerDefinition(value.default);
  return {
    enabled,
    default: preferred?.id || '',
    updatedAt: value.updatedAt || null,
  };
}
