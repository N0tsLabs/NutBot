# 安全

> 这个软件能在一台电脑上执行任意命令。它的安全模型不是「有没有密码」，而是
> **谁能加入这个 Harness，以及加入之后能做什么**。

## 1. 威胁模型

| # | 威胁 | 影响 | 现状 |
|---|---|---|---|
| T1 | 加入密码被猜到/暴力尝试 | 攻击者加入 Harness，获得全部能力 | scrypt 派生、挑战/应答、按 IP 限流；密码从不明文传输，但弱密码仍可被离线猜解 |
| T2 | 局域网抓包 | 拿到共享密钥 | 凭据经 ECDH + AES-256-GCM 加密传输，抓包看不到明文 |
| T3 | 请求被重放/篡改 | 伪造任务或状态 | 每个 peer 请求 HMAC 签名 + 时间戳 + nonce |
| T4 | 共享密钥泄漏（备份、截图） | 等同于设备被加入 | 密钥只在 `harness.json`；支持 `n0ts rotate` / 设置页轮换；旧密钥只用于一次性换钥 |
| T5 | Prompt 注入（网页/邮件诱导 agent） | 执行攻击者指令 | 策略 + 人工批准；**没有银弹**，高价值操作应保持 `ask` |
| T6 | 本机 UI 令牌被局域网拿到 | 通过 `/api/*` 操作 | 令牌在 `harness.json`，UI 走本机回环；浏览器访问需手动输入 |
| T7 | 恶意设备在名册里 | 可读全部同步状态、投递任务 | 名册是信任边界；移除设备立即停止其同步 |
| T8 | 供应链 | 依赖被投毒 | 内核（HTTP/SSE/crypto/cron/MCP）零框架依赖，只依赖 Node 内置模块；应用层依赖 Electron、`electron-updater`，语音用 `msedge-tts` / `sherpa-onnx-node`，IM 渠道懒加载 Koishi 适配器；核心安装包小、供应链面小 |

## 2. 加入密码与密钥交换

> 2026 加固：加入密码至少 12 位（`assertJoinPasswordStrength`），scrypt 参数改为 `N=32768, r=8, p=1, maxmem=128MB`；
> 旧密码仍可用旧参数派生的 `joinKey` 校验，改密码 / 设置新密码后自动升级。界面提供「生成」随机长密码。

## 2.1 可信代理

默认只用 socket 地址做限流。部署在 Caddy/Nginx 后面时，通过 `N0TS_TRUSTED_PROXIES`（逗号分隔 IP 或 CIDR）
或 `harness.json` 的 `network.trustedProxies` 声明受信代理；只有来自这些地址的请求才会读
`X-Forwarded-For`，取最右侧的非代理地址。**不要填 `0.0.0.0/0`**，否则任何人都能伪造 IP 绕过限流。

```
A: 保存 salt + scrypt(password, salt)（不保存明文密码）
B: GET /join/info → salt、mode
B: POST /join/challenge → challengeId + nonce
B: joinKey = scrypt(password, salt)
B → A: proof = HMAC(joinKey, serverId + nonce + deviceId)
A: 校验 proof → ECDH(临时密钥) → 加密下发 harnessId / key / keyEpoch
B: 同样派生 → 解密 → 拉取全量状态
```

- 加入密码只用于**授权一次握手**和派生加密密钥；共享密钥从不以明文出现。
- 密码不落明文，只保存 scrypt 派生值；改密后可通过共享状态同步到局域网 peer。
- 服务器模式用启动参数设置密码；局域网 peer 在创建 Harness 或「设备」页设置。

### 防爆破边界

- 在线尝试有 IP 限流：`/join/challenge` 30 次/分钟/IP；`/join/complete` 连续 8 次失败锁 10 分钟；登录连续 10 次错误锁 5 分钟。
- 但 `/join/info` 会公开 salt，`/join/challenge` 会公开 nonce。攻击者可以在本地用 scrypt 猜密码，算出正确 proof 后再提交一次。**限流只限制在线提交，不限制离线计算。**
- 当前 scrypt 参数是 `N=16384, r=8, p=1`（约 16MB），属于中等强度；OWASP 目前建议更高的 scrypt 成本。
- 因此加入密码至少 16 位并使用随机值，不要用域名、生日或复用密码。当前版本只校验非空，不强制最小长度，部署时需要自己保证。
- 改密码不会踢掉已经加入的设备；要收回权限，先移除设备，再轮换共享密钥。

## 3. 请求签名

```
canonical = "n0ts-peer-v1\n<deviceId>\n<ts>\n<nonce>\n<METHOD>\n<path?query>\n<sha256(body)>"
sig = base64url(HMAC-SHA256(harnessKey, canonical))
```

服务端检查：设备在名册、时间戳 ±120 秒、nonce 未用过、签名恒定时间比较。

这意味着：**拿到 `harness.json` 的人可以完全控制这个 Harness**。它的权限等同于 SSH 私钥，请按同等敏感度保管。

## 4. 执行策略

三层，顺序固定：

1. 执行器白名单（`shell` / `agent` / `noop`）；
2. 危险命令黑名单（`rm -rf /`、`format`、`shutdown`、`curl | sh`…）→ 直接拒绝；
3. 默认动作：`allowlist` 命中即执行，未命中按 `onMiss`（默认 `ask`）转人工批准。

当前实现：任务在自身工作区内写文件/跑命令自动执行；跨工作区写文件、跨设备操作、手机操作和配置变更由对话层审批。`run` 的黑名单始终在设备端生效。

浏览器分两种后端：`builtin` 使用独立的 `persist:n0ts-builtin-browser` profile，默认没有用户 Cookie；`real` 使用 OpenCode Browse 操作真实浏览器，动作类工具审批，登录/2FA/支付交还用户。

`full` 模式会跳过审批，只建议在隔离虚拟机里用。

## 5. 局域网发现

设备每 5 秒向局域网组播/广播一条很小的元信息：设备名、平台、Harness ID、地址、端口、版本。
**不包含任何密钥**，只用于「加入时选择附近设备」。

它意味着同一局域网的人能看到你的设备名和地址。介意的话设置环境变量 `N0TS_DISCOVERY=0` 关闭，
改为手动填写地址。

「加入密码」不需要配对码：设备在局域网发现后，输入地址 + 密码即可加入；
服务器模式用启动参数设置同一个密码。密码只保存 scrypt 派生值，通过挑战/应答校验，
共享密钥用 ECDH 密封后下发，局域网抓包看不到明文。

## 6. 语音与麦克风

语音默认关闭，入口统一在中控台。开启后默认 `consoleOnly=true`：中控台打开期间保持麦克风预热监听，隐藏或关闭会停止并释放；中控台有焦点时才接收并记录识别内容，失焦期间不广播或保存语音诊断，也不会触发唤醒应答、送入对话、自动朗读或执行命令。开启后：

- **唤醒与识别在本机完成。** Windows 优先使用随安装包提供的 sherpa-onnx KWS 3.3M 与离线/流式模型，不把原始音频上传。缺模型时才回退系统识别器或用户自行配置的外部命令。模型缓存与关键词临时文件在退出时清理，强制结束进程可能遗留关键词临时文件。
- **唤醒应答默认不联网。** 中控台只用本机 Windows SAPI 生成并缓存 WAV；未就绪时退回浏览器所在系统的本机 `speechSynthesis`。自定义 `wakeReply` 只用于本机合成，不经过大模型，也不送到在线 Edge。
- **普通回复的在线 TTS 需要明确知情。** 默认 `ttsProvider=edge`，助手回复的**文本**会发给微软 Edge 语音合成服务并需要联网；也可切 `system` 用本机语音。若 Edge 失败，Windows 服务端可能回退 SAPI WAV，客户端再回退本机语音。
- **识别文本进入正常对话链路。** 语音只负责输入，不绕过对话的审批策略；语音消息没有额外的高权限，敏感工具操作仍应按审批规则确认。真正执行效果取决于模型/工具权限，当前没有声学说话人验证。
- **唤醒词不是身份认证。** 电视、录音或旁人说出完整唤醒词及命令也可能触发；近音别名会增加召回也会增加误唤醒。文字相似度功能不能识别说话人，不参与过滤/授权。
- **回声保护是文本级近似。** 正在播放时可能误伤高度相似的真实插话，也未提供硬件 AEC；外放建议耳机/较低音量，必要时用 PTT。
- 外部浏览器会话的窗口失焦/关闭上报不如桌面主进程可靠；不要在不受信任的页面持有 UI token。需要严格隐私时关闭语音，或在用完后关闭常驻监听。

## 7. 部署建议

**推荐：Tailscale / WireGuard 组网。** 设备之间只在加密隧道内通信，不暴露任何端口到公网。

如果必须公网可达：

- **必须套 TLS**（Caddy / Nginx），不要直接暴露 `17890`；UI 令牌和聊天内容在 HTTP 下是明文；
- 加入密码用 20 位以上随机值；弱密码可能被离线猜解，IP 限流帮不上；
- 先在本机完成初始化，再开放端口；
- 反向代理层再做 `limit_req` 和来源 IP 白名单；
- 关闭配对接口或严格限流；
- 策略改成 `ask`；
- 设备用独立低权限账号运行；
- 定期 `n0ts devices` 检查陌生设备、`n0ts doctor` 检查记忆链。

## 8. 数据存放

```
<软件目录>/harness.json     共享密钥、设备 ID、uiToken   ← 最敏感
<软件目录>/data/memory.ops.jsonl   全部共享状态（加密；密钥派生自 harness.json）
<软件目录>/data/memory.snapshot.json 物化快照（加密）
<软件目录>/data/tasks.jsonl        本机任务历史（加密）
<软件目录>/data/audit.jsonl        本机审计（加密，敏感字段仍会脱敏）
<软件目录>/data/phone-secrets.json 手机长期令牌（加密，只在本机，不进共享 op log）
<软件目录>/data/blobs/             附件（加密）
<软件目录>/data/uploads/           聊天附件副本（加密；read_file/grep 会透明解密）
```

服务端版本把 `<软件目录>` 换成服务端部署目录；本地版就是软件所在目录。
`memory.ops.jsonl`、`memory.snapshot.json`、`tasks.jsonl`、`audit.jsonl`、`phone-secrets.json`、
`blobs/` 和 `uploads/` 都使用共享密钥派生出的 AES-256-GCM 密钥加密。`harness.json` 和
`logs/` 仍是明文，需要更强保护时把整个软件目录放进加密卷（BitLocker/FileVault/LUKS），
或用系统账号权限隔离。

> **模型 API Key 也在共享状态里**（`config/models`），这样多设备只需配置一次；
> 它在 op log/快照里是密文，但持有 `harness.json` 的设备仍能解开。
> 如果介意，把 Key 限制额度、按设备分别配置，或不要在多设备间共享这个 Harness。

## 9. 中继端到端加密

服务器模式（以及将来的托管中继）里，A 让 B 干活的内容会经过第三方进程。
为了让「转发方看不懂」成立，中继内容单独做了一层端到端加密：

```
每台设备：X25519 设备密钥对
  公钥 → 写进设备名册（device/<id>.publicKey，随 op log 同步）
  私钥 → 只在本机 harness.json（deviceKey），永不出本机

A → B：
  key = HKDF(ECDH(A_priv, B_pub), salt = harnessId, info = "n0ts-e2e-v1")
  payload = AES-256-GCM(key, { method, path, body, from })
  中继只转发 { v, iv, tag, data }，连路径都看不到（占位成 /peer/rpc）
  B 解密 → 执行 → 用同一把 key 密封响应 → 中继回传密文 → A 解密
```

要点与边界：

- **中继拿不到什么**：请求体、路径、响应体、错误细节；它只看到「谁发给谁」和密文长度。
  `test/e2e.test.js` 里有一条断言：中继捕获的报文里不能出现明文标记。
- **服务器作为参与方时当然可见**：服务器自己发起或接收的调用用的是它自己的设备密钥；
  由服务器聚合的任务列表也还是它的视角——这是它承担职责所必需的。
- **兼容旧设备**：目标设备名册里没有 `publicKey` 时退回明文（`e2e_no_key` 会出现在日志），
  所以滚动升级不会互相打不通。
- **不替代 TLS**：它防的是「中继运营方 / 被攻破的服务器」，不防本地网络嗅探。
  公网部署仍然建议 TLS 或 Tailscale。
- **密钥轮换已支持**：`n0ts rotate` 或设置页「轮换密钥」生成新 epoch，并用设备公钥分别密封给名册里的设备；
  旧密钥只保留给 `/peer/rekey`，其它接口立刻只认新密钥。离线设备下次上线会自动换钥；超过 10 个 epoch 未上线则需重新配对。
  设备级 X25519 密钥（中继加密）目前不随共享密钥轮换。

## 10. 已知缺口（不要假装有）

| 缺口 | 影响 | 计划 |
|---|---|---|
| 静态加密 | 记忆、快照、任务、审计、附件、上传副本、手机令牌已用共享密钥加密；`harness.json` 与日志仍是明文 | 依赖磁盘加密；v0.3 可选 vault 覆盖密钥与日志 |
| Toast 通知（Windows 未安装） | 开发版跳过通知 | 安装后由系统注册 |
| 审计防篡改 | ✅ 已实现哈希链：每条审计带 `prev`/`hash`，`AuditLog.verifyChain()` 逐条校验，`/api/diagnose` 显示「审计链完整」并指出第几条被改 | 能发现篡改，但不能阻止整份文件被删除（需要外部见证或远程日志） |
| 设备认证的细粒度 | ✅ 最小版本：设备权限角色 `full / member / read`（`permissions/role/<deviceId>`，随同步生效）；设备页可设置，`/peer/rpc` 按发起设备角色拒绝跨设备遥控和改共享配置 | 更细的「按能力、按路径」角色仍待做 |
| 提示注入 | 无法识别「被诱导的合法命令」 | 高风险操作永远人工批准 |
| 设备密钥轮换 | ✅ 已实现：`POST /api/security/rotate-device-key`（设置页「轮换设备密钥」）；旧私钥进 `retiredDeviceKeys` 只留 3 把；新公钥写进名册并推送给在线设备 | 名册更新依赖同步（离线设备上线后自动追上）；旧私钥只用于解历史密封包，不能冒充新身份 |
| 广播仍为明文 | 服务器聚合任务列表时能看到任务元数据 | 视需要改为逐设备密封 |
| 加入密码离线猜解 | ✅ 已加固：密码至少 12 位（`assertJoinPasswordStrength`），scrypt 成本 N 提升到 32768；仍不是 PAKE，弱密码依然可被离线猜解 | 界面提示并使用随机长密码；PAKE 仍未做 |
| 反代后的真实 IP | ✅ 已实现：`N0TS_TRUSTED_PROXIES` / `network.trustedProxies` 配置可信代理，只有受信来源才读 `X-Forwarded-For`（取最右侧非代理地址） | 不配置时仍是 socket 地址 |
| 无密码局域网加入 | 默认关闭；只有显式 `allowOpenJoin` / `N0TS_ALLOW_OPEN_JOIN=1` 才允许免密码匹配 | 需要多设备时建议直接设置加入密码 |
| 首次初始化 | 未初始化时 `/api/harness/init`、`/api/join`、`/api/setup/*` 只允许本机访问；状态变更接口强制 JSON Content-Type | 公网部署仍建议先在本机完成初始化 |
| 静态文件权限 | `harness.json` 与数据/日志文件按 0600 创建；Windows 依赖目录 ACL | 多用户 Unix 主机仍建议把整个安装目录放到独立账号下 |

## 11. 红线

- 只在**你拥有或明确授权**的设备上安装；
- 不要把 `harness.json` 提交到 Git、发到群里、贴进 Issue；
- 不要默认 `full` 模式；
- 不要让 agent 直接操作生产数据库/生产服务器；
- 发现陌生设备立刻移除并用设置页 / `n0ts rotate` 轮换密钥。
