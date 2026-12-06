# 浏览器接入：OpenCode Browse + 双模式（桌面版已实现）

> 2026-11-26 初版；2026-12-04 移除 Kimi WebBridge，补充连接排障与双模式设计。

## 结论

当前使用 [OpenCode Browse](https://opencode.ai/product/browse) 作为“真实浏览器”后端。

- 开源：<https://github.com/anomalyco/browse>（MIT）
- 结构：一个本机 MCP server（`browse mcp`）+ 一个 Chromium 扩展 + 本机 relay（默认 `127.0.0.1:19988`）
- 支持 Chrome、Edge、Brave、Arc、Helium、Vivaldi、Opera；Firefox 走 WebDriver BiDi（beta）
- 扩展只负责浏览器操作，不内置 AI；登录、2FA、支付会 handoff 给用户
- Agent 标签页在后台打开，并归到单独的标签组

**Kimi WebBridge 已于 2026-12-04 从代码中移除。** 原因：Kimi 扩展内置自己的 AI，和 NutBot 的助理职责重复；依赖 Kimi daemon/账号体系；控制面和数据面不透明。

## 对比

| 方案 | 真实登录态 | 是否内置 AI | 开源 | 适合 |
|---|---|---|---|---|
| OpenCode Browse | ✅ | ❌ | MIT | 首选，“用我登录的浏览器” |
| Playwright MCP + extension | ✅ | ❌ | Apache-2.0 | 备选，Playwright 生态更重 |
| BrowserMCP | ✅ | ❌ | Apache-2.0 | 备选 |
| mcp-chrome | ✅ | ❌ | MIT | 偏 Chrome 功能/语义搜索 |
| OpenCode 内置浏览器 | ❌（独立 profile） | ❌ | MIT | 隔离浏览 |
| NutBot 内置浏览器（桌面版已实现） | ❌（独立 profile，可显式导入登录态） | ❌ | — | 实时展示、演示、安全隔离 |

## NutBot 里的接法

1. 安装并配对 `browse`：

```powershell
browse install --agent none
```

如果扩展提示 relay 拒绝 pairing，先重启 relay：

```powershell
browse restart
browse status --json
```

`browse restart` 仍报 401 时，说明有旧的 `browse serve` 进程拿着旧 token；结束该进程后再 `browse install`。

2. 设置 → 连接与引擎 → 浏览器卡片显示：
   - 已安装 / 已配置 / 已连接
   - 浏览器名称、扩展版本、标签页数
   - 「重新检测」和错误原文
3. 接入时写入 MCP server：

```json
{
  "name": "browse",
  "transport": "stdio",
  "command": "browse",
  "args": ["mcp"],
  "enabled": true,
  "autoApprove": false
}
```

4. MCP 暴露的工具：
   - `mcp_browse_status`
   - `mcp_browse_tabs`
   - `mcp_browse_execute`（Playwright JS：goto / snapshot / ref 点击 / 填写 / handoff）
5. 安全策略：
   - 只读工具（status / tabs / snapshot / screenshot / console / network）自动执行；
   - 会改变页面或外部状态的动作（navigate / click / fill / type / press / select / upload / dialog / execute）需要审批；
   - 支付/下单/转账/删除硬拦截，登录/2FA/支付用 `handoff()` 交还用户。

## 已验证

- `browse status --json`：Edge 已连接，relay `19988`，扩展 `0.1.5`，protocol 3
- `browse navigate https://example.com`：打开成功，返回标题 `Example Domain`，tab `270009388`
- `browse snapshot --tab 270009388`：读回页面段落和 `Learn more` 链接
- 通过 NutBot MCP：
  - `mcp_browse_status` 成功
  - `mcp_browse_execute` 首次可能因 30s MCP 超时失败，重试同一 tab 可成功
- 未调用 shell/curl 读取网页

## 连接故障排查

1. `browse status --json` 返回 `401 Missing or invalid browse relay token`：
   - relay 与 `~/.local/share/browse/relay-token` 不匹配；
   - 先 `browse restart`；不行就结束旧的 `browse.exe serve` 进程，再 `browse install --agent none`。
2. `browse status` 显示 `Setup: not installed`：
   - 只是二进制在，扩展/代理还没配对；
   - 运行 `browse install --agent none`，在打开的浏览器里完成配对。
3. NutBot 显示 `connected:false`：
   - 没有添加浏览器插件：打开 <https://opencode.ai/product/browse>，在 Chrome / Edge 里添加 browse 扩展，然后点「重新检测」；
   - 检查扩展是否在目标浏览器里启用；
   - 检查 relay 是否监听 `127.0.0.1:19988`；
   - 查看 `~/.local/state/browse/logs`。

## 双模式（桌面版已实现）

目标：同一个 `browser` 工具支持两种后端，按任务选择。

| 模式 | 后端 | 登录态 | 展示 | 适用 |
|---|---|---|---|---|
| `real` | OpenCode Browse 扩展 | 用户真实登录态 | 用户在真实浏览器里看到后台标签页 | 登录网站、2FA、日常操作 |
| `builtin` | Electron `WebContentsView`（桌面）/ Playwright（服务器） | 独立 profile，默认无登录态 | 应用内实时小窗/面板 | 通用浏览、演示、隔离任务 |

统一工具：

```text
browser(mode: auto|real|builtin, device, action, ...)
```

- 需要登录态/支付/2FA → `real`
- 普通网页、演示、实时看 → `builtin`
- 扩展未连接 → 自动回退 `builtin`，并提示原因

### 内置浏览器小窗

当操作的是内置浏览器时，弹一个小窗/侧边面板，实时显示操作过程：

- 当前 URL、页面标题、正在执行的步骤（navigate / click / fill / submit）
- 实时画面：Electron `WebContentsView` 直接嵌入；Web/手机端用 CDP screencast 或定时截图
- 可折叠、可放大；带「停止 / 接管」按钮
- 只在该 builtin 任务运行时出现，任务结束自动收起
- 小窗只展示，不额外暴露给模型；模型仍只拿到 snapshot/文本/截图

### 多设备

浏览器能力是 per-device 的：

- 每台设备跑自己的 `real` 或 `builtin` 后端；
- 主 Harness 通过 RPC 路由到目标设备；
- server 模式不能默认把“服务器本机浏览器”当成用户浏览器。

## 已实现（桌面版）

- `browser` 工具支持 `mode: auto|real|builtin`，并带 `device` 参数。
- `real` 走目标设备的 OpenCode Browse MCP；`builtin` 走目标设备的 Electron `WebContentsView`。
- 桌面主进程提供内置浏览器、IPC bridge、独立 `persist:n0ts-builtin-browser` profile。
- 内置浏览器小窗：地址栏、后退/前进/刷新、关闭，实时显示页面。
- 内置浏览器动作：navigate / snapshot / click / fill / screenshot / status / close / back / forward / reload。
- 截图优先走 CDP `Page.captureScreenshot`，避免 WebContentsView 被遮挡时 `capturePage` 失败。
- 设备工具新增 `builtin_browser` 和 `browse`，server 模式通过 `/api/device/exec` 路由到客户端。
- 调试/自动化接口：`GET /api/builtin-browser/status`、`POST /api/builtin-browser/action`。
- 测试：`test/builtin-browser.test.js` 覆盖本地 builtin、real、远端 RPC 路由和错误分支。

## 后续

- 把 Browse 的截图 content 转成 NutBot 图片消息。
- 按域名/动作分级的审批与支付硬拦截。
- 内置浏览器的「接管」按钮（用户直接在页面里操作）与窗口拖拽/缩放。
