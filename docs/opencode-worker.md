# OpenCode Worker 接入

> 2026-11-27。主助理保持不变；OpenCode 作为可选的任务执行引擎。

## 目标

- 助理不亲自写代码/跑长任务，只负责分派、追问、验收和汇报。
- OpenCode 在自己的 session 里执行，NutBot 保存完整过程。
- 任务记录、验收、待决策、授权仍由 NutBot 管理。
- 以后可以替换成 Claude Code / Codex / 其它 Worker，不改变主助理。

## 两种执行模式

### 优先：HTTP API + 轮询

OpenCode 桌面版的 CLI 背后有一个常驻后台服务。NutBot 从
`~/.local/state/opencode/service.json` 读取它的地址和密码，直接调用：

```text
POST /api/session                     建会话（带工作目录、模型）
POST /api/session/:id/prompt          发一轮消息
GET  /api/session/:id/message         轮询消息和工具调用
GET  /api/permission/request          轮询待授权请求
POST /api/session/:id/permission/:rid/reply   允许 / 拒绝
POST /api/session/:id/interrupt       中断
```

轮询间隔默认 1.2 秒。这样做的好处：

- OpenCode 的授权请求不会被非交互模式立刻拒绝；
- 可以把 `action + resources` 交给 NutBot，变成真正的授权卡；
- 用户点「仅这次 / 本对话都允许 / 拒绝」后才回给 OpenCode。

### 回退：`opencode run --format json`

后台服务不可用时自动回退：

```bash
opencode run --format json [--session <id>] [--model <provider/model>] [--file <path>] --auto "<prompt>"
```

- 逐行 JSON 翻译成任务消息：`text`、`tool_use`、`step_finish`、`error`。
- 首次运行从事件里拿 `sessionID`，存到任务的 `workerSessionId`。
- 这种模式无法逐次授权：完全权限 → `--auto`；非完全权限 → 自动拒绝。
- 拒绝原因从 stderr 的 `permission requested: ...; auto-rejecting` 解析后写进任务。

## 两种沟通方式

1. **通过主助理**：用户和助理说，助理 `spawn_task({ worker: "opencode" })`。
2. **直接打开任务**：用户点任务会话，消息会走 `core.sessions.message` → OpenCode 的同一个 session。

两种方式共用同一个任务档案，不会出现两套记录。

## 已支持

- 任务结束后自动提交 NutBot 验收（不直接算完成）
- 用户在任务里继续发文字：排队或直接续跑
- 中断：`/api/chat/stop` → 中断 OpenCode 当前轮，任务标记取消
- 附件：图片/文件先落到任务工作区 `.n0ts-attachments/`；文本内联，图片/PDF 转 data URL 传给 OpenCode
- 任务详情显示执行引擎、OpenCode session ID、实际模型、当前权限模式、可展开的工具流水
- **双向同步**：打开任务时用 `opencode session export` 补齐在 OpenCode 那边直接产生的消息；重复同步不会重复导入
- **模型跟随**：任务使用 NutBot 默认模型（若 OpenCode 支持），并在任务头显示实际使用的模型
- **权限跟随 + 授权卡**：
  - 完全权限：OpenCode 的授权请求自动允许。
  - 需要批准：请求变成 NutBot 授权卡，显示动作和资源（例如 `shell` / `echo hi`）。
  - 「仅这次」→ 回复 `once`；「本对话都允许」→ 回复 `always`；「拒绝」→ 回复 `reject`。
  - 刷新页面、切到任务、手机端都能看到待授权项（`GET /api/approvals`）。

## 同步机制

- 实时：API 模式每 1.2 秒轮询一次消息；CLI 模式读取 JSON 事件流。
- 消息只导入一次：按 OpenCode message ID 去重；用户自己发的 prompt 不会重复回写。
- 补齐：任务保存 `workerSessionId` 和 `workerLastMessageId`；打开任务或主助理 `read_task` 时导出 OpenCode 会话，只导入游标之后的消息。
- 不导入隐藏推理；只保存可见文本、工具调用、工具结果、token 和错误。

## OpenCode 侧能看到吗

能。两种模式都使用 OpenCode 默认数据目录：

- 在对应项目目录运行 `opencode session list` 可以看到同一个 session。
- API 模式创建的会话同样出现在 OpenCode 桌面版里。

## 局限

- 消息是轮询导入，不是 token 级流式；一轮里每完成一条 assistant 消息就出现一条。
- 单轮最多 60 分钟；连接连续失败 5 次会中断并报错。
- 一次轮询取最近 100 条消息，极端长回合可能漏掉更早的消息。
- OpenCode 的 `form`（提问表单）还没有映射成 NutBot 待决策卡；目前只处理 permission。
- 任务工作区限制由 OpenCode 执行，不是 OS 级沙盒。
- 需要安装可用的 OpenCode CLI；Windows 桌面版自带 CLI 会被优先使用。

## 调试

强制让新建的 OpenCode 会话对每个动作都询问，用于自测授权卡：

```powershell
$env:N0TS_OPENCODE_PERMISSIONS='[{"action":"*","resource":"*","effect":"ask"}]'
```

只对之后新建的会话生效；正常使用不要设置。
