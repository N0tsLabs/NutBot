# 浏览器接入：OpenCode Browse

> 2026-11-26。目标：让 Agent 操作我们日常使用的浏览器，复用已有登录态，不内置第二个 AI。

## 结论

用 [OpenCode Browse](https://opencode.ai/zh/product/browse)。

- 开源：<https://github.com/anomalyco/browse>（MIT）
- 结构：一个本机 MCP server + 一个 Chromium 扩展
- 支持 Chrome、Edge、Brave、Arc、Helium、Vivaldi、Opera
- 任何 MCP 客户端都能接：OpenCode、Claude Code、Cursor、Codex、NutBot 等
- 扩展只负责浏览器操作，不内置 AI；登录、2FA、支付会 handoff 给用户
- Agent 标签页在后台打开，并归到单独的标签组

## 为什么不用 Kimi 桥接

- Kimi 扩展内部带自己的 AI，和 NutBot 的助理职责重复
- 依赖 Kimi daemon / 账号体系，控制面和数据面不透明
- 我们的浏览器工具被绑在 Kimi 的 `/command` 协议上

Browse 更干净：只暴露浏览器操作，不参与决策。

## 对比

| 方案 | 真实登录态 | 是否内置 AI | 开源 | 适合 |
|---|---|---|---|---|
| OpenCode Browse | ✅ | ❌ | MIT | 首选 |
| Playwright MCP + extension | ✅ | ❌ | Apache-2.0 | 备选，Playwright 生态更重 |
| BrowserMCP | ✅ | ❌ | Apache-2.0 | 备选 |
| mcp-chrome | ✅ | ❌ | MIT | 偏 Chrome 功能/语义搜索 |
| Kimi WebBridge | ✅ | ✅ | ❌ | 不采用 |
| OpenCode 内置浏览器 | ❌（独立 profile） | ❌ | MIT | 需要隔离浏览器时可用 |

## NutBot 里的接法

1. 本机已安装 `browse` CLI，扩展已在 Edge 中配对。
2. 设置 → 浏览器卡片显示：
   - 已安装 / 尚未接入
   - 一键「接入 Browse」
   - 已连接时显示浏览器名和标签页数
   - 重新检测
3. 接入时写入 MCP server：

```json
{
  "name": "browse",
  "transport": "stdio",
  "command": "browse",
  "args": ["mcp"],
  "enabled": true,
  "autoApprove": true
}
```

4. MCP 暴露的工具：
   - `mcp_browse_status`
   - `mcp_browse_tabs`
   - `mcp_browse_execute`（Playwright JS：goto / snapshot / ref 点击 / 填写 / handoff）
5. 检测到 `mcp_browse_execute` 后：
   - 不再把旧的 Kimi `browser_*` 工具交给模型
   - 系统提示改为使用 Browse
6. `autoApprove` 让浏览器的普通操作不逐次弹批准；登录/2FA/支付由 Browse 的 `handoff()` 交还用户。

## 已验证

- `browse status`：Edge 已连接，1 个标签页
- 通过 NutBot MCP 调用 `browse/execute` 打开 `https://example.com`，读回标题
- 真实任务执行记录只出现：
  - `mcp_browse_status`
  - `mcp_browse_execute`
  - `finish_task`
- 未调用 Kimi `browser_*`，未调用 shell/curl

## 后续

- 如需截图回传，需要把 Browse 的图片 content 转成 NutBot 的图片消息；当前先保证导航/读取/点击/填写。
- 支付/下单仍由系统提示和 Browse handoff 双重约束。
- 如果用户机器没装 Browse，设置卡片会给出安装命令和官方链接。
