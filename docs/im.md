# 接 IM：微信 / QQ / 飞书

> 目标：在微信、QQ、飞书里给「同一个助手」发消息，它照样记得你、照样能操作你的电脑。
> 原则：**大脑只有一个**（本 Harness），IM 只是通道；不把对话搬进第三方框架的运行时。

## 0. 两种接法

| 方式 | 适合 | 需要什么 | 状态 |
|---|---|---|---|
| 通用 webhook | LangBot、自建网关、Zapier/n8n | 一个能发 HTTPS 的网关 | ✅ 已实现 |
| Koishi 适配器 | 想直连 QQ / OneBot / 飞书 / 企业微信 / Telegram | `npm i koishi <适配器>` + 平台凭据 | ✅ 宿主已实现，按需装包 |

### 0.1 本地就能用，不需要公网

渠道分两种方向，**只有「平台回调你」才需要公网地址**：

| 平台 | 方向 | 需要公网 IP / HTTPS？ |
|---|---|---|
| QQ 官方机器人 | 出站 WebSocket（连 QQ 网关） | **不需要**，本机直连 |
| Telegram | 出站长轮询 | **不需要** |
| OneBot（NapCat/Lagrange） | 出站 WebSocket（连本机 NapCat） | **不需要** |
| 飞书 | 出站长连接（配置 `protocol: "ws"`） | **不需要** |
| 飞书 / 企业微信（回调模式） | 平台 POST 到你的地址 | 需要（公网 HTTPS 或内网穿透） |
| 通用 webhook | 网关 POST 到你的地址 | 需要（同上） |

所以「绑在我这台电脑上」完全成立：QQ/Telegram/OneBot/飞书的出站长连接，
消息直接进这台电脑的助手，回复也走同一条连接回来，**不暴露任何端口**。
只有企业微信（只能回调）和通用 webhook 才需要把地址暴露出去。

> 单机模式不对外提供网页入口，但这不影响 IM：渠道是在本机进程里出站连接的。
> 手机网页访问才需要部署服务器（见 README「两种用法」）。

### 0.2 渠道绑定哪台设备

渠道配置会随 Harness 同步到所有设备，但 **IM 账号只能有一台机器连**（否则同一个 QQ 会被两台电脑同时回复）。

- `deviceId` 为空：归**大脑设备**（单机就是本机；服务器模式就是服务器）；
- 填了 `deviceId`：只有那台设备连 IM。绑在客户端设备上时，它把回合**转发给服务器大脑**，
  回复靠 `/link` 推回来的事件——对话仍然是同一个 Agent，也仍然能操作其它电脑；
- 其它设备看到的是 `local: false`，不会重复登录。

```bash
# 绑定到某台设备（用 /api/devices 里的 id）
curl -X PUT http://127.0.0.1:17890/api/channels \
  -H "authorization: Bearer <UI_TOKEN>" -H "content-type: application/json" \
  -d '{"name":"qq","transport":"koishi","platform":"qq","deviceId":"dev_xxx","options":{...}}'
```



## 1. 通用 webhook（推荐先接 LangBot）

### 1.1 建渠道

```bash
curl -X PUT http://127.0.0.1:17890/api/channels \
  -H "authorization: Bearer <UI_TOKEN>" \
  -H "content-type: application/json" \
  -d '{
    "name": "langbot",
    "transport": "webhook",
    "secret": "换成一个长随机串",
    "allow": ["你的IM用户ID"],
    "open": false
  }'
```

- `allow`：允许说话的 IM 用户 id（推荐；空且 `open=false` 时谁都不能用）。
- `open: true`：不做白名单（只建议在私聊/自建环境用）。
- `secret`：入站与出站回调都用它做 HMAC-SHA256。

### 1.2 请求格式

```
POST /api/channels/langbot/inbound
X-N0ts-Timestamp: <unix 秒>
X-N0ts-Signature: sha256=<hex(HMAC_SHA256(secret, "{ts}.{body}"))>
X-N0ts-Idempotency-Key: <可选，重复键返回 duplicate>
Content-Type: application/json

{
  "session_id": "im-chat-1",
  "sender": { "id": "u-123", "name": "我" },
  "message": [{ "type": "Plain", "text": "帮我看下电脑温度" }]
}
```

签名与 [LangBot HTTP Bot](https://docs.langbot.app/zh/usage/platforms/http-bot) 一致：
`sha256=HMAC_SHA256(secret, "{timestamp}.{raw_body}")`，时间窗 ±300 秒。

响应：

```json
{ "ok": true, "sessionId": "im-chat-1", "runId": "run_...", "text": "现在 52°C，正常" }
```

- `text` 是助手这一轮的完整回复（多段用空行拼接）。
- 消息会进同一条个人线程，电脑上的界面也能看到这一问一答。
- IM 里点不了「批准」：需要批准的工具会被自动拒绝，并在回复里写明「请到电脑上确认」。

### 1.3 接到 LangBot

LangBot 的 `HTTP 通用接入` 是「后端 → LangBot」方向。要把它当**入站网关**，推荐用它的
`自定义 / Webhook` 或反向代理把消息转成上面的格式；如果只想用一个模型接口，也可以让 LangBot 把
模型指向我们的 OpenAI 兼容端点（规划中）。

## 2. Koishi 适配器（直连平台）

```bash
npm i koishi @koishijs/plugin-adapter-qq @koishijs/plugin-adapter-lark
```

> 飞书适配器已改名：官方维护的包是 `@koishijs/plugin-adapter-lark`（`package.json` 里也是 `@larksuiteoapi/node-sdk`）。
> 渠道里的 `platform: "feishu"` 是 `lark` 的别名，会加载同一个适配器；新装请用 `plugin-adapter-lark`，
> 不要再装已经没有维护的 `plugin-adapter-feishu`。

建渠道（凭据原样放进 `options`，字段名就是各适配器的配置项）：

```bash
curl -X PUT http://127.0.0.1:17890/api/channels \
  -H "authorization: Bearer <UI_TOKEN>" \
  -H "content-type: application/json" \
  -d '{
    "name": "qq",
    "transport": "koishi",
    "platform": "qq",
    "options": { "id": "你的QQ机器人AppID", "secret": "你的Secret", "token": "你的Token" }
  }'
```

| platform | 适配器包 | 常见必填项（以适配器文档为准） |
|---|---|---|
| `qq` | `@koishijs/plugin-adapter-qq` | `id`、`secret`、`token` |
| `onebot` | `@koishijs/plugin-adapter-onebot` | `selfId`、`token`、`endpoint`（连 NapCat/Lagrange） |
| `feishu` / `lark` | `@koishijs/plugin-adapter-lark` | `appId`、`appSecret`（事件订阅地址指向这台机器，或 `protocol: "ws"` 长连接） |
| `wecom` | `@koishijs/plugin-adapter-wecom` | `corpId`、`corpSecret`、`agentId`、`token`、`aesKey` |
| `telegram` | `@koishijs/plugin-adapter-telegram` | `token` |

- 渠道只在**大脑设备**上运行（服务器模式就是服务器）；客户端设备不会重复回消息。
- 平台凭据存在 op log 里（跟 Harness 同步），不写进 `agent/` 镜像。
- 没有安装对应包时，状态里会显示「没有安装 @koishijs/plugin-adapter-xxx」，其它渠道不受影响。

## 3. 各平台申请步骤（以平台最新文档为准）

### QQ 官方机器人（扫码创建，推荐）

1. 设置 → IM 渠道 → 传输方式选 `Koishi 适配器`、平台选「QQ 官方机器人」；
2. 点 **「扫码创建 QQ 机器人」**，会显示腾讯官方二维码；
3. 用手机 QQ 扫码确认，连接器自动返回 AppID / AppSecret 并写入渠道；
4. 在 QQ 开放平台页面点「扫码聊天」即可开始对话；群聊需要在手机 QQ 的机器人资料页
   「添加到群聊」（只能加自己是群主的群）。

> 扫码流程用的是腾讯官方 `@tencent-connect/qqbot-connector`，不是第三方协议。

### QQ 官方机器人（手动填凭据）

1. 打开 [q.qq.com](https://q.qq.com) → 创建机器人 → 拿到 `AppID`、`AppSecret`、`Token`；
2. 在「开发设置」里配置回调/事件订阅（沙箱环境可先用测试频道）；
3. 填写渠道：

```json
{ "name": "qq", "transport": "koishi", "platform": "qq",
  "options": { "id": "AppID", "secret": "AppSecret" } }
```

### OneBot（NapCat / Lagrange）

1. 启动 NapCat 或 Lagrange，开启 OneBot v11 的 WebSocket 服务，记下端口和 access token；
2. 填 `selfId`（机器人 QQ 号）、`token`、`endpoint`（如 `ws://127.0.0.1:3001`）；
3. 注意：`@koishijs/plugin-adapter-onebot` 上游已停止维护，能用但不建议新部署。

### 飞书（扫码创建，推荐）

不用手动去开放平台建应用：

1. 设置 → IM 渠道 → 传输方式选 `Koishi 适配器`、平台选「飞书（可扫码创建）」；
2. 点 **「扫码创建飞书应用」**，会弹出飞书官方的一键创建二维码和链接（官方
   [registerApp](https://open.feishu.cn/document/mcp_open_tools/integrating-agents-with-feishu/scan-to-create-an-app-in-one-click-nodejs)，基于 OAuth Device Authorization）；
3. 用飞书扫码（或打开链接）确认，应用会自动创建，权限/事件订阅已预置；
4. 拿到 App ID / Secret 后自动写入渠道并连接（长连接模式，不需要公网回调地址）。

### 飞书（手动填凭据）

1. [open.feishu.cn](https://open.feishu.cn) → 创建「企业自建应用」→ 开启「机器人」能力；
2. 权限里加 `im:message`（收发消息）、`im:message.group_at_msg`（群里 @ 才回）；
3. 「事件与回调」→ 请求地址填 `https://<你的服务器>/`（Koishi 适配器会接管路由），
   订阅 `im.message.receive_v1`；
4. 填写渠道 `platform: "feishu"`，`options` 里放 `appId` / `appSecret`（以及事件订阅的
   `encryptKey` / `verificationToken`，如果开启了加密）。

### 企业微信

1. 企业微信管理后台 → 应用管理 → 创建「自建应用」→ 拿 `corpId`、`agentId`、`secret`；
2. 「接收消息」里设置 `token` 与 `aesKey`，并把服务器出口 IP 加进可信 IP；
3. 填写渠道 `platform: "wecom"`，`options` 放上述五项。

> 企业微信**自建应用**没有「扫码自动创建」：扫码只用于「服务商推广二维码」
> （需要先注册服务商/ISV 应用），个人自部署拿不到这个入口。飞书的一键创建是官方
> `registerApp` 能力，已在上面支持。

### Telegram

1. 找 [@BotFather](https://t.me/BotFather) → `/newbot` → 拿到 token；
2. 填写渠道 `platform: "telegram"`，`options` 里放 `token`。

## 4. 状态与排障

```bash
curl http://127.0.0.1:17890/api/channels -H "authorization: Bearer <UI_TOKEN>"
```

返回每个渠道的 transport / platform / enabled / 白名单人数 / 是否配了 secret，
以及 `koishi.started`、`koishi.bots`、`koishi.lastError`（适配器加载失败的原因）。

- 401 `channel_signature`：签名或时间戳不对（检查 secret 与服务器时钟）。
- 403 `channel_denied`：发送者不在 `allow`，且 `open` 不是 true。
- 409：上一轮还没结束（助手是单回合的，等它回完再发）。
- 409 `brain_offline` / “渠道请配置在服务器地址上”：客户端模式不跑对话回合，渠道要配置在大脑设备（服务器或单机本机）。

## 5. 安全提醒

- **出站长连接（QQ/Telegram/OneBot/飞书 ws）不暴露端口**，不用配 HTTPS，也不用开防火墙；
- 只有「平台回调你」的接法（企业微信、通用 webhook、飞书回调模式）才需要公网地址：
  这时务必用 HTTPS 反代（Caddy/Nginx），并把 `secret` 设成 32 位以上随机串；
- 不要把 `open` 打开在群聊里：群里任何人都能指挥你的电脑；
- IM 里的操作默认受工具审批约束，但**只读工具**不需要批准；
- 渠道消息会进审计（`channel.<name>`），可在「执行记录」里回看。
