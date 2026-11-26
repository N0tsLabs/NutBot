# OpenCode Worker 接入

> 2026-11-26。主助理保持不变；OpenCode 作为可选的任务执行引擎。

## 目标

- 助理不亲自写代码/跑长任务，只负责分派、追问、验收和汇报。
- OpenCode 在自己的 session 里执行，NutBot 保存完整过程。
- 任务记录、验收、待决策仍由 NutBot 管理。
- 以后可以替换成 Claude Code / Codex / 其它 Worker，不改变主助理。

## 接法

`src/harness/opencode.js` 负责启动本机 OpenCode CLI：

```bash
opencode run --format json [--session <id>] [--model <provider/model>] [--file <path>] --auto "<prompt>"
```

- cwd 使用任务工作区。
- 输出逐行 JSON，再翻译成 NutBot 任务消息：
  - `text` → assistant 消息
  - `tool_use` → tool 消息（保留 name/input/output）
  - `step_finish` → 步数 / token
  - `error` → 错误原文（不再只写“OpenCode 出错”）
- 首次运行从事件里拿 `sessionID`，存到任务的 `workerSessionId`。
- 后续追问用同一个 `--session`，所以 OpenCode 侧上下文连续。
- 模型：只有 `opencode models` 里明确列出的 `provider/model` 才会通过 `--model` 传入（记为 `workerModel`）；否则用 OpenCode 自己的默认模型，避免把 NutBot 的自定义模型强塞进去导致整轮失败。

## 两种沟通方式

1. **通过主助理**：用户和助理说，助理 `spawn_task({ worker: "opencode" })`。
2. **直接打开任务**：用户点任务会话，消息会走 `core.sessions.message` → OpenCode 的同一个 session。

两种方式共用同一个任务档案，不会出现两套记录。

## 已支持

- 任务结束后自动提交 NutBot 验收（不直接算完成）
- 用户在任务里继续发文字：排队或直接续跑
- 中断：`/api/chat/stop` → 杀掉当前 OpenCode 进程，任务标记取消
- 附件：图片/文件先落到任务工作区 `.n0ts-attachments/`，再用 `--file` 传给 OpenCode
- 任务详情显示执行引擎、OpenCode session ID、实际模型、当前权限模式、可展开的工具流水
- **双向同步**：打开任务时用 `opencode session export` 补齐在 OpenCode 那边直接产生的消息；重复同步不会重复导入
- **模型跟随**：任务使用 NutBot 默认模型（若 OpenCode 支持），并在任务头显示实际使用的模型
- **权限跟随**：
  - 主对话这一轮切到「完全权限」时，派生的任务自动带 `--auto`，OpenCode 会自动批准需要确认的动作。
  - 没开「完全权限」时不传 `--auto`；OpenCode 遇到需要批准的动作会拒绝并把原因回给模型，NutBot 任务里会写一条说明，提示你切到完全权限后再发。
  - 直接打开任务发消息、继续、恢复也按当前「完全权限」开关执行，任务头会显示当前模式。

## 同步机制

- 实时：`opencode run --format json` 的 text/tool 事件直接写任务消息。
- 补齐：任务保存 `workerSessionId` 和 `workerLastMessageId`；打开任务或主助理 `read_task` 时导出 OpenCode 会话，只导入游标之后的消息。
- 所以「助理派任务」和「直接点开任务」以及「在 OpenCode 里继续」最终都会进入同一份 NutBot 任务档案。
- 图片/文件会先保存到任务工作区，再作为 `--file` 传给 OpenCode。当前 OpenCode 默认模型如果不支持视觉，会回复“无法查看图片”，但附件传递本身是成功的。

## OpenCode 侧能看到吗

能，但取决于用的是哪份数据目录：

- 当前实现优先用桌面版自带 CLI，使用 OpenCode 默认数据目录；在对应项目目录运行 `opencode session list` 可以看到同一个 session。
- 如果换成独立 `XDG_DATA_HOME` 的 sidecar，OpenCode 默认 UI 不会自动列出它；需要用 `opencode attach <url>` 或通过导出文件查看。

## 局限

- 权限事件本身不会实时推送到界面：`opencode run --format json` 不输出 `permission.asked` / `form.created`。
  - 现在的处理：完全权限 → `--auto`；非完全权限 → 不传 `--auto`，OpenCode 自动拒绝并把原因回给模型。
  - 拒绝原因从 CLI 的 stderr 里解析（`permission requested: ...; auto-rejecting`），写成任务里的一条提示。
  - 要真正做成 NutBot 的待决策卡（每次点允许/拒绝），需要改用 `opencode serve` + 事件订阅，属于下一阶段。
- OpenCode 的隐藏推理不会同步，只能保存可见消息、工具调用、结果和文件变化。
- 任务工作区限制由 OpenCode 执行，不是 OS 级沙盒。
- 需要安装可用的 OpenCode CLI；Windows 桌面版自带 CLI 会被优先使用。
