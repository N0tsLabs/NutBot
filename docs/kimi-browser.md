# Kimi 浏览器扩展：安装、实测与接入评估

## 已完成的安装

执行的官方命令：

```powershell
irm https://cdn.kimi.com/webbridge/install.ps1 | iex
```

结果：

- 守护进程：`%USERPROFILE%\.kimi-webbridge\bin\kimi-webbridge.exe`，版本 v2.0.27；
- 监听：`127.0.0.1:10086`；
- 浏览器扩展已连接：`extension_id=bnlffdbcfnanfbknnlaflhlhkocccckg`，版本 2.0.24；
- 安装脚本检测到 Claude Code / OpenClaw，并尝试安装 skill；OpenClaw 的 skill 版本落后（1.11.6），与 N0tsBot 接入无关。

官方文档：[Kimi 浏览器扩展产品介绍](https://www.kimi.com/help/kimi-webbridge/kimi-webbridge-introduction)、[Chrome Web Store](https://chromewebstore.google.com/detail/kimi/fldmhceldgbpfpkbgopacenieobmligc)。

## 实测

守护进程的 HTTP 接口是 `POST http://127.0.0.1:10086/command`：

```json
{ "action": "navigate", "args": { "url": "https://example.com", "newTab": true }, "session": "n0ts-eval" }
```

实测结果：

- `navigate`：成功打开新标签页，返回 `tabId`；
- `snapshot`（`format:"aria"`）：返回页面标题与中文 ARIA 文本树；
- `screenshot`：返回 JPEG 路径，约 111KB；
- `close_session`：关闭本会话打开的标签页。

这说明它确实能控制**用户已登录的真实浏览器**，不是无头浏览器。

## 已内置到 N0tsBot

2026-10-30 已接入：

- 对话工具：`browser_navigate`、`browser_snapshot`、`browser_click`、`browser_fill`、`browser_screenshot`、`browser_close`；
- 状态接口：`GET /api/browser/status`；
- 设置页「浏览器」卡片：只显示是否连接成功；未连接时给 Kimi 官方安装页和安装命令；
- 导航/点击/填表逐次审批，快照/截图只读；
- 实测：对话里让 Agent 打开 `example.com`，它依次调用 `browser_navigate` → `browser_snapshot` → `browser_close`，返回标题 `Example Domain`。

## 能不能内置

**已经内置，而且不需要把扩展打进安装包。**

架构：

```
N0tsBot 对话
  → browser.* 工具（每台设备本地）
  → POST http://127.0.0.1:10086/command
  → 本机 Kimi 扩展守护进程
  → 用户的 Chrome/Edge 标签页
```

已实现的工具映射：

| N0tsBot 工具 | Kimi action | 审批 |
|---|---|---|
| `browser_navigate` | `navigate` | 是（会打开页面） |
| `browser_snapshot` | `snapshot` | 否（只读） |
| `browser_click` | `click` | 是 |
| `browser_fill` | `fill` | 是 |
| `browser_screenshot` | `screenshot` | 否 |
| `browser_close` | `close_session` | 否 |

多设备时，每台电脑各自安装守护进程和扩展，`device` 参数决定在哪台机器上开浏览器；服务器只转发工具调用，不代理浏览器流量。

## 如何引导客户安装

浏览器扩展无法静默安装（Chrome/Edge 的安全限制），所以只能“检测 + 引导”：

1. 应用设置页增加「浏览器」卡片，检测：
   - `~/.kimi-webbridge/bin/kimi-webbridge.exe` 是否存在；
   - `GET http://127.0.0.1:10086/status` 或 `kimi-webbridge status` 是否 `running`；
   - `extension_connected` 是否为 true。
2. 未安装：显示官方安装命令，提供「复制命令」按钮，不自动执行远程脚本。
3. 已安装但扩展未连接：打开对应商店链接，提示安装后固定到工具栏。
4. 扩展已连接：显示版本、端口和「测试连接」按钮（打开 `example.com` 并 snapshot）。
5. 可选的“一键安装守护进程”：由用户点击确认后执行官方安装脚本；默认不静默跑 `iex`。

## 安全边界

- 守护进程能操作**已登录**的浏览器，风险高于普通 HTTP 工具；
- `click` / `fill` / `evaluate` / `navigate` 必须逐次审批；
- 建议加站点白名单（例如只允许 `*.company.com`）和“只读模式”；
- 不要把 10086 暴露到局域网或公网，只监听 `127.0.0.1`；
- 扩展与守护进程版本不匹配时，按官方提示升级，不要自动重启/升级。

## 结论

- **内置可行**：接入成本主要是 6 个 HTTP 工具 + 设置页状态检测，不需要改扩展；
- **安装只能引导**：扩展必须用户手动从商店安装；
- **优先级**：比自研 Playwright 更快拿到“真实登录态浏览器”的能力，建议作为浏览器工具的首选实现。
