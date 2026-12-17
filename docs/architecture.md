# 架构

## 1. 目标与约束

1. **一个助手，多台设备。** 人格、配置、记忆、技能、定时任务只有一份逻辑状态，在所有设备上收敛。
2. **无中心服务器。** 用户装完软件、配一次对就能用；不要求公网 IP、不要求常开主机。
3. **离线可用。** 任何设备断网后仍能读写记忆、执行本机任务，恢复后自动合并。
4. **可审计。** 每一次执行、每一次配置变更都能回答「谁、在哪台设备、做了什么」。

## 2. 进程模型

```
Electron 主进程 ── 窗口 / 托盘 / 通知 / 自动启动 / 深链
      │ utilityProcess.fork
      ▼
Harness 内核（纯 Node）
  HTTP server :17890
    /api/*   本地 UI（令牌）
    /peer/*  设备之间（HMAC 签名）
    /join/*  密码加入（服务器模式）
    /link/*  设备通道（令牌 + SSE，服务器模式）
  memory(op log) · state · tasks · scheduler · peers · link · flows
```

三种形态共用同一套状态模型：

| 模式 | 谁跑内核 | 加入方式 | 同步 | 任务 |
|---|---|---|---|---|
| `peer` | 每台设备 | 地址 + 加入密码 | 设备之间直连 | 直连目标设备 |
| `server` | 一台常开服务器 | 客户端填地址+密码 | 客户端推/拉，服务器响应 | 服务器中继 |
| `client` | 每台设备 | 已加入服务器 | 只与服务器同步 | 本机执行 |

**客户端是本地优先的：** UI 的读和写都直接落到本机 op log / state，服务器只承担后台同步；服务器离线时本地对话、模型配置、记忆、任务、审批全部可用，恢复后由 PeerManager 自动把离线增量推回服务器，再下发给其他设备。客户端会一直重试连接（指数退避，最长 30 秒），并在界面上显示「本地可用 · 服务器离线」。

客户端只做出站连接：`/link/stream` 保持长连接接收转发请求，`/peer/sync` 主动推拉状态。
服务器因此不需要能反向访问设备，NAT 后的电脑也能工作。

内核独立于窗口：关窗只隐藏，同步与定时任务继续；内核崩溃主进程可重启它，不影响托盘。

## 3. 状态模型

所有共享状态是一条 **append-only op log**：

```json
{ "seq": 42, "id": "op_x", "hlc": "000001793092191286:000000:dev_a",
  "deviceId": "dev_a", "kind": "mem.set", "key": "harness/persona",
  "value": {...}, "prev": "<hash>", "hash": "<hash>" }
```

`seq`/`prev`/`hash` 由本机日志维护；`id`/`hlc`/`kind`/`key`/`value` 是跨设备内容。

物化视图 `MemoryStore` 按 HLC 折叠：

| 操作 | 规则 |
|---|---|
| `mem.set` | 比当前条目 hlc 新则整体替换 |
| `mem.del` | 同上，墓碑 |
| `mem.append` | 只有更晚的 set/del 能让它失效；append 之间按 hlc 排序、按 id 去重 |

命名空间见 README。任务、审计、附件是**本机状态**，不进入同步日志。

## 4. 同步

每台设备对每个 peer 维护两个游标：

- `cursor[peer]`：已经从对方拉到第几条（对方日志的 seq）；
- `pushed[peer]`：已经把本机第几条推给对方。

每 12 秒（或本地写入后 700ms）执行：

```
POST /peer/sync  { since: cursor[peer], ops: 本机 pushed[peer] 之后的增量 }
→ 对方 ingest（按 op id 幂等、按 HLC 合并）
→ 返回 { ops: 对方 since 之后的增量, lastSeq, hasMore }
→ 本机 ingest，推进两个游标；hasMore 时继续
```

**至少一次 + 幂等**：重复推送只会被 op id 去重。**没有主节点**：任何两台之间的同步都是对等的。

共享密钥带 `keyEpoch`。轮换后旧 epoch 只允许调用 `/peer/rekey`，其它请求必须用新密钥；
离线设备上线时收到 `peer_rekey_required`，用旧密钥换取属于自己的新密钥包后自动重试同步。
详见 [protocol.md](protocol.md) 与 [security.md](security.md) §9。

加入新设备时：地址 + 加入密码 → 用共享密钥向对方 `POST /peer/sync {since:0}` 拉到没有更多 → 再写入自己的设备条目。拉取失败则不落盘，避免生成一个空人格覆盖原来的。

## 5. 加入集群

服务器和局域网 peer 共用同一套加入密码：

```
A: 保存 salt + scrypt(password, salt)
B: 局域网发现 A，或手动填地址
B → A  GET /join/info         → salt / mode
B → A  POST /join/challenge   → challenge
B → A  POST /join/complete    → proof + 临时公钥
A: 校验 proof → ECDH 派生密钥
A → B  加密 {harnessId, 共享密钥, keyEpoch} → AES-256-GCM
B: 解密 → 落盘 → 拉取全量状态
```

密码只用于授权一次握手；共享密钥不经过明文。服务器模式用启动参数设置密码，局域网 peer 在创建 Harness 或「设备」页设置。
加入集群统一使用「地址 + 加入密码」；旧版一次性配对码 `/peer/pair` 已从后端和客户端移除。

## 6. 任务模型

```
queued ──► running ──► succeeded | failed | timeout
awaiting_approval ──approve──► queued
queued/running/awaiting ──cancel──► canceled
策略拒绝 ──► rejected
```

- 任务只在执行设备上创建与流转；发起方通过 `POST /peer/tasks` 代理，列表用 `/peer/tasks` 聚合展示。
- 取消会 kill 整个进程树（Windows `taskkill /T /F`，POSIX 进程组）。
- 超时由运行器杀进程并标记 `timedOut`，任务服务兜底。
- 定时任务只由 `schedule.deviceId` 指向的设备触发，避免多设备重复执行。

## 7. 关键决策

**ADR-1 用 op log 而不是同步文件。** 两台离线设备改同一个 key，整库覆盖必然丢；op log 可合并、可回放、可校验。

**ADR-2 用 HLC 而不是墙钟。** NTP 回拨、休眠、跨时区都会让时间戳乱序；HLC 同时保证因果序和可读时间。

**ADR-3 任务不复制。** 复制状态机是分布式系统里最容易出 bug 的地方；任务天然属于「执行它的那台机器」，只读聚合足够满足「看到所有设备在做什么」。

**ADR-4 内核独立进程。** Chromium 主线程不适合跑长任务；拆分后界面崩溃不影响任务，内核崩溃可以重启。

**ADR-5 内核保持零框架依赖。** HTTP、SSE、crypto、cron、MCP 全部手写，不引入 Web 框架或数据库；只有 IM 渠道
懒加载 Koishi 适配器（不配置就不启动），二维码生成依赖 `qrcode`。核心安装包小、供应链面小。
（主进程另有 `electron-updater`，语音有 `msedge-tts` / `sherpa-onnx-node`，这些都不在内核里。）

## 8. 失败模式

| 失败 | 影响 | 恢复 |
|---|---|---|
| 设备离线 | 该设备不参与同步 | 恢复后从游标继续，无重复 |
| 两台同时改同一字段 | 一方覆盖 | HLC 决定胜者；`harness/persona` 建议整段编辑 |
| 加入中断 | 不落盘 | 重新输入地址 + 加入密码 |
| 共享密钥泄漏 | 等同于设备被加入 Harness | 在设备页轮换共享密钥；旧设备需重新加入 |
| 日志损坏 | 启动告警 | 丢弃末行；哈希链可定位 |
| 内核崩溃 | 窗口可重连 | 主进程重启 utilityProcess |
| 端口被占用 | 自动顺延 | 名册里的地址会随同步更新 |

## 8.1 执行引擎

任务默认由 NutBot 内置模型循环执行，也可以交给本机已有的 Agent CLI
（OpenCode、Claude Code、Codex、Gemini、Qwen、Kimi、MiniMax、Copilot…）。

- 引擎注册表和适配器在 `src/harness/workers/`；任务会话、验收、记忆和审批仍由 NutBot 管理。
- 设置 → 连接与引擎可以检测、启停、测试和设默认；员工也可以绑定默认引擎。
- 引擎安装在哪台设备，任务就在哪台设备的内核里跑；远程执行节点是后续能力。
- 外部引擎的登录/订阅由 CLI 自己管理；不支持原生审批的引擎按它自己的沙箱/权限模式运行。
- 内核自带本地模型网关（`:15722`），把 OpenAI / Gemini 协议翻译到 NutBot 已配置的供应商；
  Kimi、DeepSeek Harness、Gemini、Qwen 可以统一走这里，不必各自重复配 Key。
- 详见 [workers.md](workers.md)。

## 9. 非目标

- 不做多用户 / 团队权限；
- 不做公网中继（用 Tailscale 代替）；
- 不做任务 DAG / 工作流引擎；
- 不做向量检索（记忆规模还不需要）。

## 8.2 流程（flow）

可复用的多步任务模板，不是 DAG/工作流引擎（v1）：

| 概念 | 存储 | 说明 |
|---|---|---|
| 流程定义 `flow/<id>` | 共享状态（随 op log 同步） | `{ id, name, description, steps[], params[] }`，步骤 `kind` 为 `agent`（当前会话开一轮模型）/ `task`（新建任务会话并等待）/ `manual`（等用户点完成） |
| 流程实例 `flow-run/<runId>` | 本机状态（不跨设备复制，同 ADR-3） | 每步 `status / startedAt / endedAt / taskId / taskStatus / result / error`，`completed / total / percent`，`currentStepId`，`history[]` |

- 主助理通过 `manage_flow` 工具（list / get / save / start / status / retry / cancel）建流程、启动流程、查进度；对话里出现流程卡片，侧边栏「正在干的流程」显示当前步骤和百分比；
- 前端有独立「流程」页：模板管理（新建/编辑/删除/启动/参数）、正在运行、运行记录；进度条与百分比按「已完成步骤 / 总步骤」计算；
- 失败或取消后可「重跑这一步」（重置该步及后续步骤），进程重启会把进行中的实例标成中断；
- 定时任务的 `flow` 执行器可以到点启动流程；事件规则的动作 `flow` 也可以触发流程；
- 流程运行写审计（start / retry / cancel），完成时通过主要 IM 渠道通知。

## 10. 全端 UI 统一

产品界面只有一套：src/web。

| 端 | UI 来源 | 原生部分 |
|---|---|---|
| Windows / macOS / Linux | src/web（Electron 窗口） | 窗口、托盘、通知、更新、Bash/文件/设备能力 |
| 浏览器 | src/web | 无 |
| Android | src/web（WebShell WebView） | WebView 壳、Node 内核、权限、无障碍、悬浮窗、语音、文件选择、通知 |
| 办公室模式 | office.html + office.js | 只负责像素场景展示 |

规则：

1. 新功能、设置页、列表、表单都写在 src/web，不要在 Android 原生布局里再实现一份；
2. Android 独有能力通过 window.NutBotNative 暴露给网页，网页只负责按钮和状态展示；
3. Android 只有一个启动页 WebShellActivity；首次创建主机/加入集群也走网页向导，原生聊天/设置/连接页已经移除；
4. 共用 UI 放在 src/web/ui-components.js / ui-components.css，桌面和办公室共用；
5. Android 构建前由 scripts/sync-android-assets.mjs 把 src/ 同步进 APK assets，CI 会执行 --check 防止两端漂移。
