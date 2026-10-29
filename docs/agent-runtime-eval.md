# Agent 能力实测与运行时选型（Pi / OpenCode / 本机 computer use）

## 1. 实测：当前 Agent 能做什么

测试条件：DeepSeek V4 Flash，真实 Harness 进程，`N0TS_CHAT_AUTO_APPROVE=1`，临时目录。

| 任务 | 结果 | 说明 |
|---|---|---|
| 列目录 | ✅ | `list_dir` |
| 整理文件（按扩展名建子目录并移动） | ✅ | `list_dir` → 两次 `run`，第一次命令失败后自己修正重试，最终 4 个文件归位 |
| 创建并读回文件 | ✅ | `write_file` + `read_file`，内容一致 |
| 执行命令 | ✅ | `run`，stdout 正确 |
| 跨设备复制/执行（服务器、局域网） | ✅ | 已有自动化测试，真实三实例 |
| 打开浏览器 | ⚠️ 部分 | 可以用 `run` 启动 URL，但看不到页面、不能点击 |
| 浏览器操作/读取结果 | ❌ | 没有 Playwright/CDP 工具 |
| 桌面 computer use | ❌ | 没有屏幕/鼠标/键盘工具 |

### 测试暴露并修复的两个问题

1. **模型倾向“先给方案、等你确认”**：系统提示已改为「直接调用工具，审批由客户端处理，不要只给方案」。
2. **Windows 上 `run` 原来走 cmd.exe**：模型写 `Move-Item` 会直接报错。现在 Windows 默认走 PowerShell，并提示失败后重读错误重试。

修复后同样的“整理文件”任务一次通过（含失败重试）。

## 2. Pi 是什么，和 OpenCode 什么关系

**Pi 不是 OpenCode 的底座。** 两者是并列的 Agent Harness：

- **Pi**：Earendil 的极简 terminal coding harness，默认只给 `read/write/edit/bash` 四个工具；靠 TypeScript extensions、Skills、Packages、MCP 扩展；支持交互、Print/JSON、RPC、SDK 四种入口；官方明确不内置权限系统。
- **OpenCode**：独立的开源编码 Agent（TUI/桌面/IDE），自带 Plan/Build、子 Agent、权限、Provider、MCP、LSP 等成品能力。

npm 上存在 `pi-opencode-bridge` 这类桥接包，但那是集成，不是“OpenCode 基于 Pi”。

参考：[pi.dev](https://pi.dev/)、[Pi 与 OpenCode、DeepSeek Harness 对比](https://news.qiniu.com/archives/1789607863507)。

## 3. Pi 的 computer use 能力

Pi 生态有现成扩展 [`@injaneity/pi-computer-use`](https://pi.dev/packages/@injaneity/pi-computer-use)（v0.5.1，约 16MB）：

- 支持 macOS / Windows / Linux；
- 通过**平台无障碍 API**观察窗口、按钮、文本，返回结构化 UI 树，而不是只给截图；
- 工具：`find_roots`、`observe_ui`、`search_ui`、`expand_ui`、`inspect_ui`、`act_ui`、`read_text`、`wait_for`；
- 文档提到桌面和 CDP 页面组成同一棵多根树，意味着浏览器页面也能走 CDP；
- Windows 需要交互式桌面会话，使用无障碍 API，不需要 macOS 的辅助功能授权流程；
- Pi 本身无权限系统，需要外层审批或沙箱。

Pi 主包 `@earendil-works/pi-coding-agent` 当前 1.4.0，约 23MB，依赖较少；支持 SDK/RPC，适合嵌进现有应用。

## 4. 三条 computer use 路线

| 路线 | 能力 | 成本 | 适合 |
|---|---|---|---|
| **Pi + pi-computer-use** | 无障碍树观察 + 点击/输入/滚动，文本模型可用 | 装 Pi（23MB）+ 扩展（16MB）；需交互桌面；无内置权限 | 最快拿到“操作桌面应用” |
| **usecomputer CLI**（本机已装 0.1.11） | 截图 2880×1800、点击、输入、按键、滚动、窗口列表 | 已是现成 CLI；像素级，需要视觉模型 | 已有视觉模型、想轻量接 |
| **Playwright / Chrome CDP** | 浏览器导航、点击、填表、抓 DOM | 需 Chromium 或接管 Chrome；站点登录态 | 浏览器任务 |
| 自研无障碍工具 | 完全可控 | 工作量大 | 长期 |

`usecomputer` 实测：`usecomputer screenshot ... --json` 返回 2880×1800 PNG（20MB），说明本机桌面自动化后端可用；但当前聊天只支持文本，要让它“看见”屏幕，需要给模型发图片（DeepSeek V4 Flash 支持图片输入，但我们的 `chatCompletion` 还没有 image content 支持）。

## 5. 建议

**不要用 Pi/OpenCode 替换 N0tsBot 内核。** 它们解决的是“编码 Agent”，而 N0tsBot 已经有身份、记忆、多设备、审批、语音；替换会丢掉这些。

推荐分三层：

1. **短期（本仓库）**：补文件工具 `mkdir/move/delete/search_files`，让“整理文件”不依赖模型拼 shell；再加浏览器 CDP 工具（Playwright 或接管 Chrome）。
2. **中期（computer use）**：先用 Pi + `pi-computer-use` 做单机试点，把 Pi 以 `agent` 工具/子进程方式接入（RPC/JSON），由 N0tsBot 负责审批、身份、多设备路由。
3. **长期**：如果试点稳定，再考虑把 Pi 的 computer-use 扩展能力抽象成 N0tsBot 的原生工具；否则维持“编码交给 Pi/OpenCode，生活操作交给 N0tsBot 工具”的分工。

## 6. 后续进展（2026-10-29）

- **图片支持已落地**：聊天可粘贴/拖拽/选择图片，压缩为 JPEG 后上传 blob；模型以 OpenAI `image_url` content 接收。实测 DeepSeek V4 Flash Vision 能读出红底白字 `IMG-42`。
- **Kimi 浏览器扩展已安装并实测**：daemon v2.0.27、扩展已连接；`navigate` / `snapshot` / `screenshot` / `close_session` 均通过。接入方案见 [kimi-browser.md](kimi-browser.md)。
- **Kimi 浏览器工具已内置**：`browser_*` 六个工具 + `GET /api/browser/status` + 设置页连接状态；对话实测可打开页面、读标题、关闭标签页。
- 这意味着浏览器操作不必等 Pi：Kimi 扩展已经能提供真实登录态浏览器的导航、点击、填表和 ARIA 快照；computer use 的截图也能通过新图片通道喂给视觉模型。

## 7. 需要决策

- 是否允许我在这台机器上安装 Pi + `pi-computer-use` 做试点（会改全局 npm/scoop 环境，约 40MB，需要交互桌面）？
- 还是先做低风险的 **文件工具 + Chrome CDP**，把“整理文件/浏览器搜索”跑稳，再评估 Pi？
