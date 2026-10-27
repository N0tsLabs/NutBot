# 安全

> 这个软件能在一台电脑上执行任意命令。它的安全模型不是「有没有密码」，而是
> **谁能加入这个 Harness，以及加入之后能做什么**。

## 1. 威胁模型

| # | 威胁 | 影响 | 现状 |
|---|---|---|---|
| T1 | 配对码被猜到/被偷看 | 攻击者加入 Harness，获得全部能力 | 8 位、一次性、10 分钟、按 IP 限流；配对走 ECDH 加密 |
| T2 | 局域网抓包 | 拿到共享密钥 | 密钥经 AES-256-GCM 加密传输；ECDH 保证前向性（每次配对临时密钥） |
| T3 | 请求被重放/篡改 | 伪造任务或状态 | 每个 peer 请求 HMAC 签名 + 时间戳 + nonce |
| T4 | 共享密钥泄漏（备份、截图） | 等同于设备被加入 | 密钥只在 `harness.json`；文档明确禁止提交；v0.3 做轮换 |
| T5 | Prompt 注入（网页/邮件诱导 agent） | 执行攻击者指令 | 策略 + 人工批准；**没有银弹**，高价值操作应保持 `ask` |
| T6 | 本机 UI 令牌被局域网拿到 | 通过 `/api/*` 操作 | 令牌在 `harness.json`，UI 走本机回环；浏览器访问需手动输入 |
| T7 | 恶意设备在名册里 | 可读全部同步状态、投递任务 | 名册是信任边界；移除设备立即停止其同步 |
| T8 | 供应链 | 依赖被投毒 | 运行时零依赖；只依赖 Electron |

## 2. 配对密码学

```
B: eph_B = X25519 临时密钥对
B → A: code, device, eph_B.pub
A: 校验 code（一次性）
A: eph_A = X25519 临时密钥对
shared = ECDH(eph_A.priv, eph_B.pub)
key    = HKDF-SHA256(shared, salt=SHA256(code), info="n0ts-pair-v1", 32)
AES-256-GCM(key).encrypt({harnessId, harnessKey, name})
A → B: eph_A.pub, iv, tag, ciphertext
B: 同样派生 key → 解密
```

- 配对码只用于**授权一次握手**和派生 salt；共享密钥从不以明文出现。
- 中间人无法在不知道配对码的情况下解出密钥；拿到配对码的人本身就有权加入。
- 每次配对使用临时密钥，历史抓包无法解出后续会话（但共享密钥本身是长期的）。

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

`full` 模式会跳过审批，只建议在隔离虚拟机里用。

## 5. 局域网发现

设备每 5 秒向局域网组播/广播一条很小的元信息：设备名、平台、Harness ID、地址、端口、版本。
**不包含任何密钥**，只用于「加入时选择附近设备」。

它意味着同一局域网的人能看到你的设备名和地址。介意的话设置环境变量 `N0TS_DISCOVERY=0` 关闭，
改为手动填写地址。

## 6. 部署建议

**推荐：Tailscale / WireGuard 组网。** 设备之间只在加密隧道内通信，不暴露任何端口到公网。

如果必须公网可达：

- Hub 不要直接监听公网，用反向代理 + mTLS/Basic Auth，转发时关闭 `proxy_buffering`（SSE）；
- 关闭配对接口或严格限流；
- 策略改成 `ask`；
- 设备用独立低权限账号运行；
- 定期 `n0ts devices` 检查陌生设备、`n0ts doctor` 检查记忆链。

## 7. 数据存放

```
~/.n0ts/harness.json     共享密钥、设备 ID、uiToken   ← 最敏感
~/.n0ts/data/memory.ops.jsonl   全部共享状态（人格/记忆/名册/模型 Key）
~/.n0ts/data/tasks.jsonl        本机任务历史
~/.n0ts/data/audit.jsonl        本机审计
~/.n0ts/data/blobs/             附件
```

这些文件是明文。需要更强保护时：把 `~/.n0ts` 放进加密卷（BitLocker/FileVault/LUKS），或用系统账号权限隔离。

> **模型 API Key 也在共享状态里**（`config/models`），这样多设备只需配置一次。
> 代价是：任何能拿到 `harness.json` 或同步数据的人都能看到 Key。
> 如果介意，把 Key 限制额度、按设备分别配置，或不要在多设备间共享这个 Harness。

## 8. 已知缺口（不要假装有）

| 缺口 | 影响 | 计划 |
|---|---|---|
| 密钥轮换 | 移除设备后旧密钥仍可能被持有 | v0.3：轮换 + 重新配对 |
| 静态加密 | 本地文件明文 | 依赖磁盘加密；v0.3 可选 vault |
| Toast 通知（Windows 未安装） | 开发版跳过通知 | 安装后由系统注册 |
| 审计防篡改 | 仅追加 + 轮转 | 可复用记忆哈希链 |
| 设备认证的细粒度 | 所有设备权限相同 | v0.4 角色 |
| 提示注入 | 无法识别「被诱导的合法命令」 | 高风险操作永远人工批准 |

## 9. 红线

- 只在**你拥有或明确授权**的设备上安装；
- 不要把 `harness.json` 提交到 Git、发到群里、贴进 Issue；
- 不要默认 `full` 模式；
- 不要让 agent 直接操作生产数据库/生产服务器；
- 发现陌生设备立刻移除并轮换密钥（重新配对）。
