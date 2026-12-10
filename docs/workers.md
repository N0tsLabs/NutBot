# 执行引擎（外部 Agent CLI）

> 2026-12-09。NutBot 的「Harness」仍然指内核；这里说的是 Claude Code、Codex、OpenCode 这类外部 Agent CLI。

## 目标

- 主助理、任务会话、验收、记忆、多设备同步不变。
- 用户可以用自己已经付费的 Agent CLI / 订阅来执行任务。
- 任务头、侧边栏和办公室能看到「谁在干活、用的是哪个引擎和模型」。
- 没装引擎时自动回退内置执行器，不阻塞日常使用。

## 四个概念

| 概念 | 例子 | 负责什么 |
|---|---|---|
| 员工 | 小码、老张、小研 | 岗位、提示词、默认引擎/模型 |
| 引擎 | 内置、OpenCode、Claude Code、Codex | Agent 循环、工具、权限 |
| 模型 | Opus、GPT、DeepSeek、Kimi | 引擎实际调用的模型 |
| 任务 | 「修复登录 bug」 | 一个目标，可带子 Agent |

员工可以默认绑定某个引擎；任务也可以显式指定。没指定时按「员工 → 全局默认 → 内置」选择。

## 支持的引擎

| 引擎 | 适配器 | 会话恢复 | 事件 | 权限 |
|---|---|---|---|---|
| 内置执行器 | builtin | ✅ | 内部事件 | ✅ 审批卡 |
| OpenCode | opencode | ✅ `--session` | HTTP + JSONL | ✅ 授权卡 |
| Claude Code | jsonl | ✅ `--resume` / `--session-id` | stream-json | 引擎模式映射 |
| Codex | jsonl | ✅ `exec resume` | `--json` | 沙箱映射 |
| Gemini CLI | jsonl | ✅ `--session-id` / `--resume` | stream-json | `--approval-mode` |
| Qwen Code | jsonl | ✅ `--session-id` / `--resume` | stream-json | `--approval-mode` |
| Kimi Code | jsonl | ✅ `--session` / `--continue` | stream-json | 由 Kimi 配置 |
| MiniMax Code | jsonl | ✅ `--session` | stream-json | `--permission` |
| DeepSeek Harness | plain | ❌ | 最终文本 | `DSH_PERMISSION_MODE` |
| Cursor CLI | jsonl | ✅ `--resume` | stream-json | 引擎模式 |
| GitHub Copilot CLI | jsonl | ✅ `--resume` / `--session-id` | JSONL | `--allow-all-tools` |
| Amp | jsonl | ❌ | Claude 兼容 stream-json | 引擎配置 |
| 其它 CLI | 自定义 profile | 视情况 | text / JSONL | 视情况 |

> CLI 版本迭代很快，参数以本机 `--help` 为准。注册表允许覆盖命令、参数和最低版本。

## 本地模型网关

有些 CLI 只能接自己的协议，或者需要供应商的特殊请求头。为了避免给每个
引擎重复配 Key，NutBot 内核自带一个本地网关（类似 CC Switch 的本地 proxy）：

- 默认地址：`http://127.0.0.1:15722`
- OpenAI 兼容：`/v1/chat/completions`、`/v1/models`
- Gemini 兼容：`/v1beta/models/:model:generateContent`、`:streamGenerateContent`
- 上游：复用「模型」页里已经配置的供应商和默认模型；OpenCode Go 的
  `x-opencode-session` 等头由 NutBot 统一补。
- 只监听回环地址；默认不要求鉴权，也可以设置 `config/gateway/token`。

使用方式：

| 引擎 | 配置 |
|---|---|
| Gemini CLI | 自动注入 `GOOGLE_GEMINI_BASE_URL`、`GEMINI_API_KEY` 和独立的 Gemini 设置目录 |
| Qwen Code | 自动追加 `--auth-type openai --openai-base-url <网关>/v1` |
| Kimi Code | `base_url = "http://127.0.0.1:15722/v1"` |
| DeepSeek Harness | headless profile 的 `baseURL` 指向网关，默认模型用 gateway 的默认模型 |

网关没有可用上游模型时返回 503，并提示先到「模型」页配置默认模型。

## 架构

```
SessionService
  └─ WorkerService
       ├─ registry.js       引擎 profile / 能力 / 安装提示
       ├─ process.js        where / npm 入口 / 进程树 / 超时
       ├─ adapters/jsonl.js 各引擎事件 → 统一事件
       └─ adapters/...      plain / opencode（保留原链路）

HarnessCore
  └─ GatewayService        本地 OpenAI / Gemini 兼容网关
       └─ models.chatCompletion() → 已配置的供应商
```

统一事件：

```js
{ type: 'session', sessionId }
{ type: 'model', model }
{ type: 'text', text }
{ type: 'tool', tool, args, ok, ms, result }
{ type: 'usage', input, output, cost }
{ type: 'error', message }
{ type: 'done', ok, text }
```

任务会话只认这套事件，不关心底层是 Claude 还是 Codex。

## 选择与降级

```
任务显式 engine
  → 员工默认 engine
  → 设置里的全局默认 engine
  → 内置执行器
```

- 引擎不可用时，任务记录 `workerRequested` 和 `workerNote`，实际执行改为内置，UI 用琥珀色提示。
- 任务结束后 `workerState` 变为 `done` / `error`；等待验收时状态是 `review`。
- 进程重启后，运行中的任务转为等待，`workerState` 回到 idle。

## 权限

| 层级 | 引擎 | 行为 |
|---|---|---|
| A | OpenCode、ACP 引擎（后续） | 原生权限请求 → NutBot 授权卡 |
| B | Claude Code、Codex、Gemini、Qwen、MiniMax、Copilot | 映射到引擎自己的权限/沙箱模式；任务头显示「引擎默认/工作区可写」 |
| C | Plain 自定义 CLI | 没有逐次审批；只在用户明确开启完全权限时运行 |

外部引擎的登录和订阅由它自己管理，NutBot 不保存它们的凭据。任务头会显示实际报告的模型；引擎没报告时显示「模型由引擎决定」。

## UI

- 设置 → 连接与引擎：引擎网格、版本、开关、设为默认、测试、安装提示。
- 任务头：引擎图标 + 模型 + 参与者堆叠；「现场」打开任务现场抽屉。
- 左侧「正在干活」：只显示运行中的任务，点任务进入，点头像堆叠看成员。
- 输入框上方「后台运行」：只显示运行中的任务。
- 办公室：工位和员工卡显示引擎小图标。
- 任务卡、会话选择器、员工表都带引擎图标，模型用供应商色点区分。

## 新增一个引擎

1. 在 `src/harness/workers/registry.js` 加 profile。优先用 `runArgs` / `promptMode` / `permission` / `resumeFlag` 描述，不要在 `session-service.js` 里加 `if`。
2. 如果它的 JSONL 格式和现有 parser 不同，在 `src/harness/workers/adapters/jsonl.js` 加一个 `handleXxx`，并在 `dispatch` 里注册。
3. 在 `src/web/brand-icons.js` 加一个简化图标。
4. 在 `test/worker-jsonl.test.js` 加一条 fixture；在 `test/workers.test.js` 加参数拼装测试。
5. 没有 JSONL 的 CLI 先用 `adapter: 'plain'`，只拿最终文本。

## 局限

- JSONL 引擎没有统一的逐次授权；权限由引擎自己管。
- 部分 CLI 的登录态依赖桌面会话；Windows 服务账号可能拿不到 OAuth。
- 外部引擎默认在「拥有内核的那台设备」上跑；把任务固定到另一台设备执行是后续能力。
- 目前没有 PTY 终端模式；纯 TUI CLI 只能通过 plain 或自定义 profile 接入。
- 任务工作区不等同于 OS 沙箱；不要用外部引擎执行不受信任的高风险操作。
