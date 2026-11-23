# 阶段 3：主要沟通渠道与主动推送（进行中）

> 2026-11-23。目标 `goal-4f58c250`。
> 当前完成：主要渠道唯一配置、webhook/Koishi 出站、任务事件路由、proactive 推送、UI 选择。

## 设计

### 主要渠道

- `channel.primary` 标记，最多一个；设置新的会自动清掉旧的；
- `channel.target` 保存出站目标：
  - Koishi：群号/频道 ID；
  - webhook：主动推送 URL（也可放 `options.outboundUrl`）；
- `state.primaryChannel()` + `ChannelService.primaryChannel()`（只在本机负责该渠道时推送）。

### 出站

`ChannelService.outbound(text, meta)`：

- webhook：POST 到 `target` / `options.outboundUrl`，body `{ text, source, ...meta, at }`；
  带 `x-n0ts-timestamp` + `x-n0ts-signature`（和入站同一套 HMAC），接收方可验签；
- Koishi：在 `ctx.bots` 里找同平台在线 bot，`bot.sendMessage(target, text)`；
- 没有主要渠道 / 渠道停用 / 绑在别的设备：安全返回 `{ ok:false, reason }`，不抛错。

### 路由

- 任务进入 `review / blocked / needs_decision / cancelled`：`notifyMain` 同时推主要渠道；
- 验收通过：推“《任务》已完成”；
- proactive 主动消息：推主要渠道；
- 软件内记录不受影响。

### 设置

桌面「渠道」页每个渠道增加：

- 「设为主要渠道」复选框；
- 「推送目标」输入框。

## 验证

- `test/channels-primary.test.js`
  - 主要渠道唯一性（设置第二个会自动取消第一个）
  - webhook 主动推送内容 + HMAC 验签
  - 停用/无主渠道返回 `no_primary`
  - 5xx 自动重试后成功
  - 定时任务结果通过 `task.updated` + `scheduleId` 推送
  - Koishi `sendMessage(target)` 单测
- `test/sessions.test.js`：任务提交验收/验收通过推送到主要渠道
- 手写 `state.upsertChannel` 保留旧 secret（编辑渠道不丢密钥）

## 渠道测试

- 桌面「渠道」页每个渠道新增「发测试」按钮；
- 调用 `POST /api/channels/:name/test`，走真实的 `sendTo`（webhook 签名 / Koishi sendMessage）；
- 返回 `{ok, attempts, status/result, reason}`，成功/失败直接 toast；
- 测试：`渠道测试：定向发送 + /api/channels/:name/test` 用本地 webhook 接收器验证。

## 去重与回退

- `outbound` 默认按文本 SHA-1 去重，15 秒内重复推送返回 `{deduped:true}`，不重复发；
  - 可用 `meta.dedupeKey` 自定义键，`meta.dedupe:false` 关闭；
- 主渠道发送失败时，按名册顺序尝试其它本机渠道（最多 3 个）：
  - 成功返回 `{fallback:true, channel:<备用>, primary:<主>}`，并写 `channel.fallback` 事件；
  - 全失败返回 `tried` 列表和最后错误；
- 测试：同文本第二次 `deduped`；主渠道指向死端口时备用 webhook 收到消息。

## 待补

- 真实飞书/QQ 凭据联调（代码已支持，需用户自己的开放平台凭据）。



- 去重、渠道不可用时的显式软件内回退提示；
- 真实飞书/QQ 渠道联调（需要用户提供已接入的机器人）。
