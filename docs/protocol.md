# 协议

所有接口在同一个端口（默认 17890）。`/api/*` 给本机界面，`/peer/*` 给其它设备。

## 1. 鉴权

| 范围 | 方式 |
|---|---|
| `/api/*` | `Authorization: Bearer <uiToken>`，token 在软件目录（服务端为服务端目录）的 `harness.json` |
| `/peer/hello`、`/peer/pair`、`/peer/join-request` | 公开（pair 需一次性配对码；join-request 需本机用户允许） |
| `/peer/*` 其它 | HMAC-SHA256 签名 |

SSE 可以用 `?token=`（浏览器 EventSource 不能设 Header）。

## 2. 签名

请求头：

```
x-n0ts-device: <deviceId>
x-n0ts-ts:     <毫秒时间戳>
x-n0ts-nonce:  <随机串>
x-n0ts-epoch:  <共享密钥 epoch，默认 1>
x-n0ts-sig:    base64url(HMAC-SHA256(key, canonical))
```

canonical：

```
n0ts-peer-v1
<deviceId>
<ts>
<nonce>
<METHOD>
<path?query>
<sha256 hex of raw body>
```

校验：时间戳 ±120 秒；nonce 在 TTL 内不能重复；设备必须在名册里。

## 3. 配对

### `POST /peer/pair`（公开）

请求：

```json
{
  "code": "K7M2-9QXA",
  "device": { "id": "dev_x", "name": "笔记本", "platform": "win32", "endpoint": "http://192.168.1.20:17890" },
  "publicKey": "<X25519 SPKI DER, base64>"
}
```

响应：

```json
{
  "ok": true,
  "harnessId": "hs_x",
  "publicKey": "<A 的临时公钥>",
  "iv": "<base64>",
  "tag": "<base64>",
  "payload": "<AES-256-GCM 密文，内含 harnessId/key/keyEpoch/name/createdAt>"
}
```

密钥派生：`HKDF-SHA256(ECDH(shared), salt=SHA256(code), info="n0ts-pair-v1", 32)`。

### `GET /peer/hello`

```json
{ "ok": true, "harnessId": "hs_x", "deviceId": "dev_x", "name": "工作站", "version": "0.0.1", "time": "..." }
```

### `POST /peer/join-request`（公开，需用户允许）

```json
{
  "device": {
    "id": "dev_b", "name": "笔记本", "platform": "win32",
    "endpoint": "http://192.168.1.20:17890", "publicKey": "<X25519 SPKI DER, base64>"
  }
}
```

响应返回 `requestId` 和服务器公钥。B 轮询：

```
GET /peer/join-request/<requestId>?deviceId=dev_b
```

`status` 为 `pending | approved | rejected`；`approved` 时带 `payload`，用
`HKDF-SHA256(ECDH(B_priv, A_pub), salt="n0ts-join-request-v1")` 解出 Harness 凭据。
请求 5 分钟过期，只有创建它的 `deviceId` 能取到密文。

服务器模式**不开放**这个端点（返回 `server_join_requires_password`），因为没有交互式确认界面；
连接服务器请走 `/join/*` 地址 + 密码流程。

### `POST /peer/rekey`（签名，可用旧 epoch）

正常请求用当前 epoch；如果对端已经轮换，会返回：

```json
{ "error": { "code": "peer_rekey_required", "message": "本机已轮换共享密钥，请先更新密钥" } }
```

此时用**旧 epoch 的密钥**调用 `POST /peer/rekey`，响应：

```json
{ "ok": true, "epoch": 2, "by": "dev_a", "package": { "v": 1, "iv": "...", "tag": "...", "data": "..." } }
```

`package` 用 `ECDH(发起方私钥, 本机公钥)` 密封，解出 `{type:"n0ts-rekey", harnessId, epoch, by, key}` 后替换本机密钥。
在线 peer 也会收到主动推送的同一个包；服务器模式经 `/link` 的 `rekey` 事件下发。

## 4. 同步

### `POST /peer/sync`（签名）

```json
{ "since": 12, "ops": [ { "id": "op_x", "hlc": "...", "deviceId": "dev_a", "kind": "mem.set", "key": "harness/persona", "value": {} } ] }
```

响应：

```json
{ "ok": true, "version": "0.0.1", "ops": [...], "lastSeq": 18, "latestSeq": 20, "hasMore": false, "accepted": 3 }
```

- `since` 是「请求方已从本机日志拿到的 seq」；
- `ops` 先 ingest（按 id 幂等），再返回 `since` 之后的增量；
- 单次最多 300 条；`hasMore` 时继续。

## 5. 远程任务

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/peer/tasks?limit=30` | 本机任务列表（含 deviceId/deviceName） |
| POST | `/peer/tasks` | 创建任务，body 同 `/api/tasks` |
| GET | `/peer/tasks/:id` | 任务详情（含输出、事件） |
| POST | `/peer/tasks/:id/cancel` | 取消 |
| POST | `/peer/tasks/:id/approve` | 批准 |

`/peer/tasks` 返回的任务带 `remote` 语义由调用方标记；服务方只返回本机任务。

## 6. 附件

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/peer/blob` | 裸 body，返回 `{sha,size}` |
| GET | `/peer/blob/:sha` | 下载 |

sha256 内容寻址，天然去重与校验。

## 7. 本机 API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查（公开） |
| GET | `/api/bootstrap` | 是否已初始化、Harness/设备/统计（公开） |
| POST | `/api/login` | 校验 uiToken |
| POST | `/api/harness/init` | 创建 Harness（未初始化时） |
| POST | `/api/pair/join` | 加入 Harness（未初始化时） |
| GET/PUT | `/api/harness` | 名字、人格 |
| GET/PUT | `/api/config` | 策略、agent 模板 |
| GET | `/api/devices` | 名册 + 在线状态 |
| PATCH/DELETE | `/api/devices/:id` | 改地址/名字、移除 |
| POST | `/api/pair/start` | 生成配对码/链接/payload |
| GET/POST | `/api/tasks` | 聚合列表（本地+远端）、创建 |
| GET | `/api/tasks/:id?deviceId=` | 详情（远端代理） |
| POST | `/api/tasks/:id/{cancel,approve,reject}` | 操作（远端代理） |
| GET/POST/DELETE | `/api/memory` | 记忆读写（`?key=` 精确、`?q=` 检索） |
| GET/PUT/DELETE | `/api/skills` | 技能 |
| GET/POST/PATCH/DELETE | `/api/schedules` | 定时任务 |
| GET/PUT/DELETE | `/api/mcp` | MCP 配置 |
| GET | `/api/mcp/export` | 导出 `mcpServers` |
| GET | `/api/audit` | 审计 |
| GET/POST | `/api/blobs` | 附件 |
| GET | `/api/events` | UI SSE |

SSE 事件：`hello`、`task.updated`、`task.output`、`device.updated`、`state.updated`、`schedule.updated`；每 20 秒 `: ping`。

## 8. 错误码

| code | HTTP | 含义 |
|---|---|---|
| `not_initialized` | 409 | 还没加入 Harness |
| `already_initialized` | 400 | 已经加入，不能再 init/join |
| `unauthorized` | 401 | UI 令牌错误 |
| `pair_code_invalid` | 401 | 配对码错误/过期/已用 |
| `peer_unsigned` / `peer_bad_signature` | 401 | 签名缺失或不匹配 |
| `peer_replay` | 401 | nonce 重放 |
| `peer_clock_skew` | 401 | 时间戳超窗 |
| `peer_unknown_device` | 401 | 设备不在名册 |
| `conflict` | 409 | 状态冲突（如批准已完成任务） |
| `not_found` | 404 | 资源不存在 |
| `rate_limited` | 429 | 配对请求过频 |

## 9. 版本

`0.0.1` 为当前协议（尚未正式发版，版本号由维护者统一调整）。op 结构只增不改；新增 kind 需要双方都能忽略未知值。

## 10. 服务器模式

服务器监听 `/join/*`（密码加入）与 `/link/*`（设备通道），并额外提供 `/peer/rpc`、`/peer/cluster`。

### 10.1 密码加入

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/join/info` | `{serverId, name, salt, version}` |
| POST | `/join/challenge` | `{deviceId}` → `{challengeId, nonce, expiresAt}` |
| POST | `/join/complete` | `{challengeId, device, proof, publicKey}` → 加密凭据 + 设备令牌 |

证明：

```
joinKey = scrypt(password, salt, 32)
proof   = HMAC-SHA256(joinKey, "n0ts-join-v1\n<serverId>\n<nonce>\n<deviceId>")
```

返回的 `payload` 用 `HKDF-SHA256(ECDH(shared), salt=joinKey, info="n0ts-join-enc")` 派生的
AES-256-GCM 密钥加密，内含 `harnessId` / `harnessKey` / `name`。密码本身不传输、不落盘。

### 10.2 设备通道

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/link/stream` | SSE 长连接，`Authorization: Bearer <设备令牌>` |
| POST | `/link/heartbeat` | 心跳 |
| POST | `/link/rpc-result` | 回传中继调用结果 |

服务器事件：`hello`、`rpc {id, method, path, body}`。
设备收到 `rpc` 后调用自己的 `/api/*`，把结果 POST 回 `/link/rpc-result`。

### 10.3 中继

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/peer/cluster` | 名册 + 在线状态（签名） |
| POST | `/peer/rpc` | `{target, method, path, body}` 或 `{target, enc, from}`，`target` 为设备 ID 或 `*`（签名） |

- `target` = 服务器自己 → 直接调用本机 API；
- `target` = 某台在线设备 → 经通道转发，15 秒超时；
- `target` = `*` 且 path 是 `/api/tasks...` → 并行问每台设备（自动附加 `local=1`，避免递归），合并任务列表。

客户端的所有跨设备操作（建任务、查详情、取消、批准、设备列表）都走这两个接口。

### 10.4 端到端加密（有公钥时自动启用）

当发起方名册里有目标设备的 `publicKey` 时，跨设备调用改走密文：

```
A → 服务器：POST /peer/rpc { target: "dev_b", enc: {v,iv,tag,data}, from: "dev_a" }
服务器 → B（SSE）：rpc { id, enc, from }          // 服务器不解析 enc
B → 服务器：POST /link/rpc-result { id, enc }     // 响应同样密封
服务器 → A：{ enc }
A 解密 → { ok, status, body | error }
```

- 会话密钥：`HKDF-SHA256(ECDH(A_priv, B_pub), salt=harnessId, info="n0ts-e2e-v1")`，AES-256-GCM 随机 IV；
- 密文里包含 `method` / `path` / `body`，中继只知道「谁转给谁」，连路径都看不到；
- 目标设备没有 `publicKey`（旧版本）时自动退回明文请求，保证滚动升级可用；
- 信封结构：`{ "v": 1, "iv": "<base64>", "tag": "<base64>", "data": "<base64>" }`；
- 设备公钥在 `device/<id>.publicKey`（随 op log 同步），私钥只在各设备 `harness.json` 的 `deviceKey`。


