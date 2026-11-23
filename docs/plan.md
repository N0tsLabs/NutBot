# 可日常使用：进行中的计划

> 这个文件是跨轮次的检查点。目标见会话 goal；本文件只记录「做到哪、下一步做什么、怎么算完成」。
> 版本号保持 0.0.1，等维护者指令再升。

## 验收总则

一个条目只有同时满足以下四条才算完成：

1. `npm run typecheck` 0 错误；
2. `npm test` 全绿，且新功能有对应测试（不接受只靠手测）；
3. `npx electron-builder --win nsis portable --config.electronDist=node_modules/electron/dist` 能出包，
   打包后启动冒烟通过（窗口起、`/api/health` 正常）；
4. 文档同步（README / docs 对应章节）。

## 主线 AT：安全与可靠性补全（2026-11-24）

- [x] **共享密钥轮换**：`n0ts rotate` + 设置页「轮换密钥」；`keyEpoch`/`retiredKeys`、`/peer/rekey`、
      在线 peer 主动推包、服务器经 `/link` 下发、离线设备凭旧钥恢复；测试 `test/rekey.test.js`
- [x] **附近设备请求加入**：`POST /peer/join-request` + 设备页允许/拒绝，密钥用 ECDH 密封下发；测试 `test/join-request.test.js`
- [x] **客户端 outbox**：服务器大脑不可达时消息排队，`/link` 恢复后自动补发（含附件推送）；测试 `test/outbox.test.js`
- [x] **Android 自定义 CA**：去掉「信任所有证书」开关，改为导入 PEM 根证书；未编译验证（本机无 Android SDK）
- [x] **任务产物预览**：任务详情展示图片缩略图与其它产物下载
- [x] **模型兼容**：供应商忽略 `stream:true` 时回退解析整段 JSON；`test/chat-stream.test.js`
- [x] **Windows 中文语音**：`listen.ps1` 强制 UTF-8 输出，修复中文唤醒词乱码
- [x] **覆盖率门槛**：`npm run test:coverage`（行 80% / 分支 65% / 函数 70%），CI 使用同一命令
- [x] **回归脚本补齐**：297 → 304 个用例全部纳入分组；`npm run live:local` / `live:lan` 进 CI

## 主线 A：中继端到端加密（E2E）

问题：现在 A → 服务器 → B 的中继内容是明文，服务器（或托管中继方）能看到全部内容。
这会让「数据在自己手里」这句话不成立。

做法：每台设备一对 X25519 设备密钥；公钥进设备名册（op log），私钥只留在本机 `harness.json`。
A 给 B 的内容用 `ECDH(A_priv, B_pub) + HKDF(salt=harnessId)` 派生会话密钥后 AES-256-GCM 密封，
服务器只转发 `{v, iv, tag, data}`。服务器同时也是「一台设备」，它和谁通信就用它自己的密钥对，
所以它读不到 A↔B 的流量。

- [x] `src/core/e2e.js`：生成密钥对、派生共享密钥、seal/open、格式校验（放在 core 层，config 要用）
- [x] `harness.json` 增加 `deviceKey`（旧数据在 activate 时自动补齐并落盘）
- [x] 设备名册同步 `publicKey`（不放私钥）
- [x] `core.rpc` 优先走密文；目标没有公钥时退回明文（兼容旧设备）
- [x] `/link` 通道：`rpc` 事件与 `rpc-result` 支持密文
- [x] `/peer/rpc`：服务器原样转发密文，不解密
- [x] 测试：密钥对称性、篡改检测、**中继抓到的报文不含明文标记**（`test/e2e.test.js`）
- [x] 文档：docs/security.md §9 + docs/protocol.md §10.4

遗留（记在安全文档的缺口表里，不在本轮做）：设备密钥轮换；服务器发起的广播仍是明文。

## 主线 B：语音跨平台

现状：只有 Windows `System.Speech`（PowerShell 脚本），macOS/Linux 完全没有。

- [x] 抽出语音接口（唤醒/听写/朗读/打断）：`src/harness/voice/engines.js` + 状态机 `voice.js`
- [x] macOS/Linux：系统朗读（say / spd-say / espeak）+ 可配置 `sttCommand` 识别；没有就明确降级提示
- [x] 打断：朗读中按说话或识别到新指令即停止（generation 计数防止旧回调接回队列）
- [x] 测试：假引擎覆盖状态机 + 引擎选择矩阵 + 命令引擎实机（`test/voice.test.js`，23 个用例）
- [x] 文档：README 语音章节改成平台能力矩阵，写明 sttCommand 协议
- [x] 设置页：显示引擎/能力矩阵/原因，新增「外部识别命令」「外部朗读命令」两个输入

说明：macOS/Linux 的「唤醒词」依赖外部识别引擎，本项目不内置模型（避免 100MB+ 二进制与新依赖）；
这是能力边界，不是 bug，状态接口会如实返回 `capabilities` 与 `reason`。

## 主线 C：收尾与回归

- [x] E2E 后重跑多设备测试（人格/历史/任务/附件/离线队列）：157/157 全绿
- [x] 打包 + 冒烟：`0.0.1` 出包，启动、初始化、`/api/voice/status` 与设置页语音卡片正常
- [x] 更新 README 的「安全」与「语音」章节

## 下一步（第 3 轮候选）

- [x] **语音预设**：`GET /api/voice/engines` 探测本机识别器（whisper-stream / whisper-cli / sherpa-onnx / vosk / whisper），
      设置页列出「检测到」的引擎并一键填入命令模板
- [x] **纯文本行模式**：`voice.sttFormat = lines`，whisper.cpp 这类「每行一句」的引擎不需要适配脚本
- [x] **一键试跑**：`POST /api/voice/test` 跑 5 秒，告诉用户有没有真的识别出句子（超时/报错如实返回）
- macOS 原生唤醒/识别：需要 Swift + Speech 框架，且打包后依赖 Info.plist 的
  `NSSpeechRecognitionUsageDescription`；当前无法在本机验证，先不做「声称支持但没验证」的事。
- 语音真机联调：麦克风、打断、外接识别命令的端到端手测（需要在有麦克风的机器上跑）。

## 主线 D：Harness 自我管理（第 21 轮）

背景：之前 MCP 只有「存配置 + 导给外部 CLI」，模型根本调不到；技能/定时也没有对话工具。
一个 harness 的基础能力必须能被它自己使用。

- [x] `src/harness/mcp.js`：零依赖 MCP 客户端（stdio + http，initialize → tools/list → tools/call，超时/结果截断）
- [x] 对话工具表合并 MCP 工具：`mcp_<server>_<tool>`；`readOnlyHint` 的免批，其它需批准
- [x] `manage_skills`：list / save / remove（「把这个做成技能」）
- [x] `manage_schedule`：list / create / update / remove / run（需要批准，默认落在当前设备）
- [x] `manage_mcp`：list / add / remove / reload（需要批准；改完立即重连）
- [x] 系统提示加入「你能管理自己」和「能力要与工具一致」
- [x] 测试：`test/mcp.test.js`（stdio/http/失败降级）+ `test/self-manage.test.js`（真实内核里建技能/排任务/接 MCP）
- [x] 文档：README「MCP、技能与自动化」

## 待办（按你确认的架构）

- [x] **脑在哪儿跑**：「有服务器 = 服务器当 brain；没服务器 = 本机 brain」；
      客户端把 `/api/chat/*` 转发给服务器，服务器经 `/link` 推 `chat` 事件；审批由服务器持有，任一设备可批。
      代码：`core.brain` / `core.brainReachable`、`api.js` 的 `proxyChat`、`GET /api/brain`、
      `linkServer.broadcastEvent`、`ServerLink.onChatEvent`；测试 `test/brain-routing.test.js`。
- [x] **远程网页入口收紧**：单机/客户端只允许 loopback 访问 UI 与 `/api/*`（`N0TS_ALLOW_REMOTE_UI=1` 可放开）；
      服务器模式不限制。`isLoopback` / `shouldBlockRemoteUi` + 单元测试。
- [x] **MCP 按设备路由**：`mcp/<name>` 增加 `deviceId`；服务器 brain 通过 `rpc` 调用目标设备上的 MCP 工具
      （`GET /api/mcp/tools` + `POST /api/mcp/call`），工具名 `mcp_<设备>_<服务>_<工具>`；
      `manage_mcp` 增加 `device` 参数（远端增删直接代理到目标设备）。
      代码：`mcp.js`、`core.remoteMcpTools()`、`api.js`、`assistant-tools.js`；测试 `test/mcp-remote.test.js`。
- [x] 客户端断线时的对话降级策略：消息进本机 outbox，`/link` 恢复后自动补发（`src/harness/outbox.js`）
- [x] 手机端只做网页（PWA）；远程访问必须先部署服务器（单机不提供网页入口）— 已由上面的策略保证
- [ ] IM 渠道：先飞书，再 QQ 官方机器人，最后企业微信（需要开放平台凭据，暂不开始）
- [ ] 拆壳 + 补测试：`api.js` 13 个路由文件、`core.activate` 5 个 setup、`chat.run` 3 段、`app.js` 4 个模块；
      UI 冒烟进 `test/`（覆盖率阈值已进 CI，拆壳仍待做）

## 主线 E：服务器当大脑（目标 911ca458）

- [x] ① 服务器模式大脑：客户端转发 `/api/chat/*`，事件经 `/link` 推送，审批任一设备可批（`test/brain-routing.test.js`）
- [x] ② 无服务器时本机 brain，且只有 loopback 能访问 UI/API；服务器模式对外开放
      （实测：局域网 IP 访问 `/api/health` 返回 403 `remote_ui_disabled`，loopback 正常）
- [x] ③ MCP 按设备安装与调用（`test/mcp-remote.test.js`：服务器 brain 调用笔记本上的 MCP，端到端通过）
- [x] ④ `npx tsc` 0 错误、`npm test` 165/165、`0.0.1` 重新打包并冒烟启动
- [x] ⑤ 全功能回归矩阵：15 组功能、165 个用例、0 失败，明细见 [regression.md](regression.md)

回归结果（2026-11-13）：

| 功能 | 用例 | 通过 | 失败 |
|---|---|---|---|
| 初始化 / 配置 | 2 文件 | 15 | 0 |
| 配对（局域网） | 2 文件 | 11 | 0 |
| 服务器加入 / 中继 | 2 文件 | 5 | 0 |
| 状态同步 / HLC | 2 文件 | 6 | 0 |
| 多设备 / 设备执行 | 3 文件 | 3 | 0 |
| 任务 / 离线队列 / 附件 / 策略 | 3 文件 | 13 | 0 |
| 端到端加密 | 1 文件 | 2 | 0 |
| 记忆 / 召回 / 抽取 | 4 文件 | 24 | 0 |
| 对话 / 工具 / 线程 | 3 文件 | 12 | 0 |
| MCP（本机 + 按设备） | 2 文件 | 4 | 0 |
| 自我管理（技能/定时/MCP） | 1 文件 | 1 | 0 |
| 语音状态机 | 1 文件 | 23 | 0 |
| 定时 / 主动 / 时区 | 3 文件 | 19 | 0 |
| 备份 / 日志 / 镜像 | 3 文件 | 6 | 0 |
| 模型 / 浏览器 / 更新 / 其它 | 4 文件 | 21 | 0 |
| **合计** | 15 组 | **165** | **0** |

## 主线 I：参考 DSH 的循环卫生（第 41 轮）

- [x] **去掉 8 步上限**：`for (;;)` 一直跑到模型不再调用工具；安全阀改成 300 次工具调用 / 1 小时
- [x] **重复调用提醒**：同一工具 + 同一参数连续第 3/5/8 次时，注入一条 `[系统提醒]`，不阻断
- [x] **单工具超时**：`TOOL_TIMEOUTS` 按工具名设上限，超时标记失败并让模型换方法
- [x] 新增 `test/chat-guards.test.js`（2 个用例）、`test/chat-stream.test.js`（2 个用例）
- [x] `docs/dsh-reference.md` 记录 9 条可借鉴设计

- [x] 缩略图保持原始比例：之前 flex 列默认 `align-items: stretch` 把图拉成满宽 + 高度截断，导致变形；改成 `align-items: flex-start` + `max-height: 320px; width: auto`
- [x] 实测 720×1440 截图渲染为 161×320，比例 0.502（原图 0.5）
- [x] 249 / 249 测试通过

## 主线 AR：手机内嵌 Node 运行时（第 76 轮起，持续）

### 已完成（真机验证）
- [x] Node 26.13.1 以 jniLibs/libnode.so 方式在 App 内执行（DT_NEEDED 等长替换、extractNativeLibs、useLegacyPackaging）
- [x] harness 打进 assets，首启释放到 files/runtime/app，boot.mjs 监听 127.0.0.1:17890
- [x] App 内初始化（POST /api/harness/init）生成手机独立身份 + uiToken 回填
- [x] 模型配置（PUT /api/models + POST /api/models/default）
- [x] 聊天改走本地内核（usingLocal + /api/chat/messages）
- [x] 自配对：/api/phone/status online:true；/api/phone/exec tree 返回真实控件树
- [x] **根因定位**：内嵌 Node 出站 HTTPS 报 fetch failed，cause = UNABLE_TO_GET_ISSUER_CERT_LOCALLY / SELF_SIGNED_CERT_IN_CHAIN
      —— 网络存在 TLS 拦截，Node 自带根证书不认；curl 走系统 CA 所以能通
- [x] 对策：设置页「信任所有证书」开关（默认关闭，NODE_TLS_REJECT_UNAUTHORIZED=0）
- [x] **真根因（第 77 轮）**：不是设备网络问题。内嵌 Node 来自 Termux，用的是共享 OpenSSL，默认 CA 路径指向 Termux 前缀（手机上不存在）→ 完全没有信任库。
      对照实验：同一台机器上的桌面 Node 访问同一接口 200，只有手机内嵌 Node 失败
- [x] 正确修复：启动前把 `/system/etc/security/cacerts` + conscrypt 的证书拼成 `files/runtime/home/ca-bundle.pem`（1.5MB），
      通过 `SSL_CERT_FILE` / `NODE_EXTRA_CA_CERTS` 指给 Node；关闭「信任所有证书」后 `/api/models/test` 仍 200（1380ms）
- [x] 真机对话：「我在 Android 真机（Android）上运行。」——手机内核 + 真实模型 + 无降级证书
- [x] 真机工具链：模型自主调用 phone_status → phone_tree → phone_screenshot，读出自己界面并作答
- [x] **真实模型回复**：打开开关后 /api/models/test 200（1496ms），App 内发消息收到模型回复
- [x] 顶栏副标题按模式显示「本机运行 / 执行在电脑上」
- [x] 前台服务保活：PhoneConnectionService 启动时拉起内核，30 秒看门狗；实测退后台 45 秒内核仍 healthy（uptime 114s）

### 待办
- [x] 桌面专属工具降级（screenshot_computer / shell / MCP 子进程）在手机上给出明确“不支持”
      （`filterAndroidTools` 只把手机能执行的工具交给模型；浏览器另有 `tool_bad_env` 提示）
- [x] 与电脑/服务器的 op log 同步入口（`mergeIntoServer` + 手机局域网 peer + 同步状态/冲突查看）
- [x] 正式版把「信任所有证书」换成导入 CA 证书（2026-11-24 已完成：设置页「自定义 CA 证书」）

## 主线 AQ：看图器重做（桌面 + 手机）（第 75 轮）

- [x] 桌面：去掉 `transition: transform`（卡顿根源），改 `translate3d` + rAF 合并渲染，滚轮按光标位置缩放
- [x] 桌面：点遮罩 / 黑色空白关闭；点图片不关闭；拖动后不误判成点击
- [x] 桌面：双击只在动画时加过渡，平时零过渡
- [x] 手机：重写 `ZoomImageView`，单击退出、双击 1×/2.5× 动画、双指缩放、放大后拖动带边界、未放大时左右滑切图
- [x] 手机：全屏看图隐藏状态栏，单图不显示计数器，多图显示「1 / 3」，右下角保存到相册
- [x] 真机验证：双击放大（截图对比）、单击返回聊天页、保存到 `Pictures/NutBot`
- [x] 桌面验证：滚轮 112%、`transition: 0s`、点遮罩关闭、点图片不关闭
- [x] 255 / 255 测试通过

## 主线 AP：手机端策略编辑 + 全量验收（第 74 轮）

- [x] 手机可直接改 App 白/黑名单（设置 → App 白名单/黑名单，逗号分隔）；保存只提交名单，不再覆盖「允许助理直接操作手机」开关（之前会被冲成 false）
- [x] `set-policy` 支持 allow/deny，`autoApprove` 未传时保留原值
- [x] 真机验收：新建任务 → 顶栏切到任务会话；切回主会话历史恢复；策略保存后 `autoApprove:true` 与 deny 同时保留
- [x] 真机截图复核：聊天、设置两页样式一致，状态胶囊绿/红/灰正确
- [x] 255 / 255 测试通过，回归 16 组 255 用例 0 失败 —— 手机端目标功能全部完成

## 主线 AO：拍照发图 + 看图器沉浸 + 模型标记（第 73 轮）

- [x] 发图入口改成「从相册选择 / 拍一张」；相机走 `FileProvider` + `TakePicture`（真机确认打开 `org.lineageos.aperture`）
- [x] 全屏看图页改成沉浸式（隐藏状态栏/导航栏，滑动可临时唤出），不再被状态栏压住
- [x] 模型选择器标出「（当前）」，并显示 `providerName · name`
- [x] 255 / 255 测试通过，回归 0 失败
- [ ] 手机端编辑 App 白/黑名单（目前只能在电脑上改）

## 主线 AN：离线重试 + 记忆编辑 + 电脑截图（第 72 轮）

- [x] 离线队列：发送失败时把消息存进 `outbox`，回到前台/重新打开 App 自动补发（真机验证：断掉电脑端发 `offline_hello` → 提示「先存着」→ 电脑恢复后出现在对话里并得到回复）
- [x] 历史缓存：服务端历史写入 `chatCache`，断网时也能看到上次的对话，不再只剩一句欢迎语
- [x] 记忆编辑：设置 → 记忆 → 点条目可改/删，「＋ 新增」可直接记一条（`memory-save` / `memory-delete`）
- [x] `screenshot_computer` 工具：PowerShell 截整屏并发到聊天（真机收到 1646×1029 的电脑桌面）
- [x] 255 / 255 测试通过，回归 16 组 255 用例 0 失败
- [ ] 模型配置查看（目前只能切默认模型）、样式收尾

## 主线 AM：手机发图 + 后台通知（第 71 轮）

- [x] 输入框新增「图片」按钮：系统相册选择 → 压缩到 1600px / JPEG 80 → `send-image` 上传并发给同一个会话
- [x] 手机能收到助理对新图片的回复（复用 `pollUntilReply`）
- [x] 后台通知：前台服务每 8 秒看一次主会话，出现新助手消息且 App 不在前台就发系统通知（点开回到 App）
- [x] 真机验证：图片按钮打开系统相册（`com.android.providers.media.module`）；后台收到回复时通知栏出现「小豆」通知（channel `nutbot-messages`）
- [x] 255 / 255 测试通过，回归 16 组 255 用例 0 失败
- [ ] 离线队列重试、记忆编辑 UI、模型配置、电脑截图

## 主线 AL：手机端会话切换 + 执行记录（第 70 轮）

- [x] 面板新增：`create-session` / `stop-session` / `tasks` / `memory-save` / `memory-delete` / `send-image`
- [x] 聊天页顶栏第二行变成「主会话 · 点这里切换」，点开列出主会话 + 所有任务（带状态）+ 「＋ 新建任务」
- [x] 切换后 `messages`/`send` 都带 `sid`，历史立刻换成该会话的记录
- [x] 抽屉新增「执行记录」页；任务表为空时用会话列表兜底（修了在 UI 线程发网络请求导致空列表的 bug）
- [x] 真机验证：会话弹窗、切换、执行记录页均正常
- [x] 255 / 255 测试通过，回归 16 组 255 用例 0 失败
- [ ] 手机发图（相册/相机，接口已就绪）
- [ ] 助理消息通知、离线重试、记忆编辑 UI

## 主线 AK：手机与电脑同一段对话 + 图片 + 自愈 + 安全（第 69 轮）

- [x] 手机拉电脑上的真实历史：面板 `messages` / `send`，App 打开聊天页先显本地缓存再替换为服务端记录
- [x] 手机显示图片消息：`/api/phone/blob`（手机令牌鉴权）取图，列表用 `ImageLoader` 异步加载，点开进 `ImageViewerActivity`（双指缩放 / 拖动 / 双击放大）
- [x] 无障碍自愈：声明 `WRITE_SECURE_SETTINGS`，前台服务看门狗检测到服务丢失就写回设置；设置页显示「已授权/未授权」，未授权时可一键复制 `adb shell pm grant …` 命令
- [x] 真机验证：清空无障碍设置后 8 秒内被 App 自动恢复；手机聊天页出现电脑端的历史与截图
- [x] 安全边界：`detectObstacle` 新增支付/下单识别（优先于登录判断）；`isAppAllowed` 支持黑白名单，写操作前检查当前 App，黑名单优先、白名单非空时仅允许名单内
- [x] 设置页「手机」卡片可编辑白名单/黑名单，支付界面无论如何都拦
- [x] `test/phone-safety.test.js` 4 个用例；255 / 255 通过，回归 16 组 255 用例 0 失败

## 主线 AJ：箭头居中 / 工具汉化 / 看图器缩放（第 68 轮）

- [x] 折叠箭头：文字 `⌄` 换成 SVG chevron（12×12，flex 居中），展开旋转 180°；`menu-select` 的下拉箭头也重新对了几何中心
- [x] 工具名全部汉化：补上 `phone_*`、`send_photo`、`spawn_task` 等 18 个映射，并加了对应图标
- [x] 工具参数摘要也用中文：`点击 (598, 856)`、`输入「…」`、`打开 酷安`、`最多 30 个节点`
- [x] 图片查看器支持 **滚轮/按钮缩放（20%–800%）、拖动平移、双击放大、1:1 复位、Esc 关闭**，底部显示当前百分比和操作提示
- [x] 关闭按钮加 `z-index`，避免被 stage 遮住点不到
- [x] 验证：箭头中心偏差 < 1.5px；工具列表显示「手机截图 / 读取手机界面 / 点击手机」；缩放 100% → 125% → 195% 正常
- [x] 249 / 249 测试通过

## 主线 AI：图片消息样式 + 图片查看器（第 67 轮）

- [x] 图片消息不再套气泡：`kind: 'image'` 直接渲染缩略图（最大 320px），说明文字和时间放在图下面
- [x] 点缩略图打开全屏查看器：暗色遮罩 + 居中大图 + 右上角关闭，点背景或 Esc 也能关
- [x] 缩略图 hover 有轻微上浮和阴影，`cursor: zoom-in`
- [x] 过滤没有 sha 的坏图片记录（早期 bug 留下的 `{name}` 空数据不再显示成裂图）
- [x] 真机 + 桌面验证：点开 720×1440 的手机截图能全屏查看并正常关闭
- [x] 249 / 249 测试通过

## 主线 AH：聊天体验（闪屏 / 气泡 / 历史 / 发图）（第 66 轮）

- [x] 闪屏：流式输出只更新那一个气泡（`updateStreamingBubble`），新消息只 append 到列表尾部，不再 `replaceChildren` 整屏重建
- [x] 气泡：`max-width: 72%` + `width: fit-content`，短消息贴合文字，长消息到上限换行
- [x] 历史：滚到顶部自动加载（`onscroll` + `loadingOlder` 去重），加载完显示「没有更早的消息了」而不是留一个按钮
- [x] **助理能发图片**：`phone_screenshot` 截完自动把图发进聊天（存 blob + 追加 assistant 消息）；新增 `send_photo` 可发电脑上的任意图片
- [x] 修两个真 bug：截图消息的 `images` 是对象导致 `[object Object]`；`blobs.put` 返回 Promise 没 await 导致 sha 丢失
- [x] 截图前自动亮屏（`adb keyevent 224` + 解除锁定），解决「截出来全黑」；`phone_key` 增加 `wakeup` / `power`
- [x] 验证：滚到顶 49 → 332 条并出现「没有更早的消息了」；关屏后让助理截图，自动亮屏并发出真实桌面截图
- [x] 249 / 249 测试通过

## 主线 AG：修掉「明明开了权限却说没开」（第 65 轮）

- [x] 你截图里那条是 16:47 的旧消息，当时 App 因截图崩溃被系统回收了无障碍，所以确实是真话；但助手后面又误报「有权限弹窗」，是误判
- [x] `detectObstacle` 之前只要出现「权限」两个字就当成系统弹窗 → 改成必须同时有「允许」和「拒绝/不允许」，或明确的定位/通知文案
- [x] `phone_tree` 对自家 App（`bot.n0ts.phone`）跳过障碍识别，避免把自己设置页的「权限」当成弹窗
- [x] App 侧错误文案区分两种情况：「没开启」vs「已开启但还没连上，把 App 切到前台」
- [x] 真机验证：`phone_tree` 读出当前界面，助手自我更正「这里显示无障碍已开启，我上一条说得不对」
- [x] 249 / 249 测试通过（新增 3 条误判回归断言）

## 主线 AF：修键盘弹出时布局塌掉（第 64 轮）

- [x] 原因：`WindowInsets` 里把 `ime()` 一起加到了内容容器底部，同时 manifest 还是 `adjustResize`，等于把内容挤了两遍
- [x] 内容容器只吃 `systemBars()`；聊天页单独吃 `ime()` 底部留白；manifest 改成 `adjustNothing`
- [x] 输入框获得焦点时自动滚到最新一条
- [x] 真机验证：点输入框弹出键盘后，顶部标题、消息、输入框位置都正常（输入框正好贴在键盘上方）
- [x] 249 / 249 测试通过

## 主线 AE：去掉 TabBar，改成侧边栏（第 63 轮）

- [x] 删掉底部导航（上一版的图标/文字挤在一起，确实难看）
- [x] 主页就是聊天；左上角汉堡按钮打开侧边栏（DrawerLayout + NavigationView）
- [x] 侧边栏头部：助理名（小豆）+ 电脑地址 + 绿色「已连接」chip，下面是 聊天 / 设备 / 设置
- [x] 设备、设置作为整页打开（带返回箭头），系统返回键回到聊天主页
- [x] 首次打开没配对 → 直接是连接页（扫码 / 粘贴链接 / 手填地址+码），校验过
- [x] 修 content 顶到状态栏下面的问题（insets 加到内容容器而不是 DrawerLayout）
- [x] 真机验证：抽屉、设置页、返回、连接页四步都跑通；249 / 249 测试通过

## 主线 AD：手机端视觉收紧（第 62 轮）

- [x] 底部导航从默认高度收到 54dp，图标 20dp、文字 10sp，换成自绘「聊天 / 设备 / 设置」矢量图标，顶部加 1dp 分隔线
- [x] 状态用颜色区分：绿色 chip = 已具备，红色 chip = 缺失，灰色 = 普通信息（不再一律灰字）
- [x] 设置/设备页改成圆角卡片（16dp 圆角 + 1dp 描边），分区标题、间距、行高统一
- [x] `onResume` 重画当前页：从系统设置回来，权限状态立刻刷新（之前会显示旧值）
- [x] 修设备页卡片被 `fillViewport` 拉满整屏的问题
- [x] 真机验证：无障碍开/关分别显示绿色「已开启」/ 红色「未开启」；249 / 249 测试通过

## 主线 AC：修复「无障碍总是掉」的真凶（第 61 轮）

- [x] 真凶：`phone_screenshot` 在 Android 14+ 没声明 `canTakeScreenshot` → `takeScreenshot` 抛 `SecurityException` → App 崩溃 → 系统回收无障碍服务 → 后续所有手机操作都报「无障碍没开」
- [x] `accessibility_service_config.xml` 增加 `android:canTakeScreenshot="true"`
- [x] 截图失败不再崩：service 层 try/catch + 回调异常兜底 + 8 秒超时
- [x] 聊天页顶部加权限横幅：无障碍没开时显示「去开启 ›」，点击直达系统设置
- [x] 真机全流程（adb 开权限 → 助理自己操作）：打开酷安 → 读到「酷周报·2647 星芒OSTA 01 Pro 发布；小米18标准版现身；《GTA6》正式发售」→ 点进文章 → 描述正文
- [x] 截图接口直接验证：`/api/phone/exec screenshot` 返回 base64，App 不再崩

## 主线 AB：手机端做成完整 App（第 60 轮，进行中）

- [x] 底部导航：聊天 / 设备 / 设置（Material BottomNavigationView）
- [x] 手机面板接口 `POST /api/phone/panel`（令牌鉴权，单机模式放行）：overview / models / set-model / set-policy
- [x] 设置页：无障碍、通知、电池优化、相机、前台服务的**真实状态**，点一下跳系统设置
- [x] 设置页连接区：电脑地址（点击复制）、连接状态（重新检测）、允许助理直接操作手机（可切）
- [x] 设置页助理区：当前模型（点开切换）、助手名字、版本
- [x] 设备页：电脑（本机/在线状态）+ 已绑定手机，数据来自面板接口
- [x] 聊天页斜杠命令：`/clear`、`/new`、`/model`、`/device`、`/help`
- [x] 真机验证：三页签可切换、模型列表能弹出并显示两家供应商的模型
- [x] 授权确认：`ChatService.pendingMeta` + 面板 `approvals`/`approve`；手机聊天页常驻轮询，弹卡片（允许 / 本轮都允许 / 拒绝）
- [x] 真机验证：电脑上触发 `phone_open_app` → 手机弹「需要你确认」→ 点允许后继续执行
- [x] 会话与记忆：面板 `sessions` / `memory`，设置页「会话（N）」「记忆（N）」弹窗查看（主会话 + 任务状态、记忆条目）
- [x] 语音输入：输入框左侧麦克风，走系统 `RecognizerIntent`（zh-CN），识别结果填进输入框不自动发送
- [x] 真机验证：模型切换（切到 deepseek-flash 再切回）、会话/记忆弹窗均通过；语音受限于该 ROM 无识别服务，按钮与降级提示已就绪
- [ ] 会话切换（目前手机只连主会话）
- [ ] 记忆的增删改（目前只读）

## 主线 AA：回复中的等待提示（第 59 轮）

- [x] 桌面：静态「...」换成三点跳动（`typing-bounce` 关键帧，逐点延迟），标题「正在回复」
- [x] 手机：新增「正在回复…」横条（ProgressBar + 文案），发送即显示、回复到达即收起，带 140ms 淡入
- [x] 真机验证：发送「open the app and tell me」后 900ms 截图，确认转圈与文案在屏上；桌面 1.2s 截图确认三点动画
- [x] 249 / 249 测试通过

## 主线 Z：手机端换成 Material 组件（第 58 轮）

- [x] 色板直接对齐桌面：`#000` 背景、`#161617/#1d1d1f` 面、`#2997ff` 强调、`#f5f5f7/#a1a1a6/#6e6e73` 文字
- [x] 布局从代码堆 View 改成 XML：`activity_main` / `activity_connect` / `item_message`
- [x] 消息列表换 RecyclerView + DiffUtil + 默认 ItemAnimator，插入/更新有动画；发送后平滑滚到底
- [x] 输入区改成圆角输入框 + 圆形发送键；连接页用 MaterialButton（实心 / 文字 / 描边三档）
- [x] 边到边布局 + `WindowInsets` 处理状态栏/导航栏/输入法
- [x] 连接页 ↔ 聊天页 220ms 淡入；齿轮图标换成矢量设置图标
- [x] 真机验证：连接页、聊天页、发消息与回复均正常；249 / 249 测试通过

## 主线 Y：单机模式说清楚 + 手机 API 放行（第 57 轮）

- [x] 设备页「浏览器访问」按模式显示：单机/客户端模式直接说明"其他设备打不开网页版"，不再给一个点开就 403 的链接
- [x] 服务器模式才显示可复制的登录链接
- [x] 单机模式下放行手机端四个接口（`pair / poll / result / inbound`，各自带令牌），
      管理类接口（`status / exec / chat` 等）和网页入口仍只允许本机
- [x] 真机验证：去掉 `adb reverse` 后，手机用局域网地址配对成功并保持在线
- [x] `test/brain-routing.test.js` 补断言；249 / 249 通过

## 主线 X：手机端重做 + 信息架构收拢（第 56 轮）

- [x] 手机 App 改成「聊天优先」：没连上先给连接页（扫码 / 粘贴链接 / 地址+码），连上就是深色聊天页，和桌面同一套配色
- [x] 连接页支持三入口：扫码、粘贴电脑上的链接（`nutbot://` 或 `http://…/#pair=`）、手填地址+6 位码
- [x] 聊天页：气泡、输入框、发送、本地历史（200 条）、右上角齿轮（重新扫码 / 无障碍 / 电池 / 清空记录）
- [x] 同一台手机重复配对复用记录（`deviceKey` = ANDROID_ID），不再堆出多台
- [x] 桌面：手机从「渠道」移到「设备」，渠道列表不再有手机；设置里的「IM 渠道」提示块删除
- [x] 桌面：`/api/phone/connect` 按模式给地址（本机/局域网 → 局域网地址；客户端/服务器 → 服务器地址），设备页可一键复制
- [x] 左下角改成「在线设备」：本机 + 已配对电脑 + 已绑定手机，20 秒刷新一次
- [x] 249 / 249 测试通过（新增重复配对复用用例）；真机验证连接页 → 扫码深链 → 聊天收发

## 主线 W：助理自主操作手机（第 55 轮）

- [x] 手机操作策略：默认每次确认；设置页可开「允许助理直接操作手机」（`config/phone.autoApprove`）
- [x] `approval` 支持函数形式，运行时读取策略，不用重建工具表
- [x] `/api/phone/policy` 读写策略，`/api/phone/status` 一并返回
- [x] 真机（助理自己跑，不是脚本）：`phone_open_app` 打开酷安 → `phone_swipe` 滑动 → `phone_screenshot` 看画面
      → 读出「酷周报•2646：英伟达 CEO 黄仁勋辞职…」→ `phone_current` 确认前台是酷安
- [x] 外卖平台（美团 / 肯德基）确认全链路都要登录：助理识别后停下并请你登录，不代登录
- [x] `test/phone-adb.test.js` 扩到 8 个；248 / 248 通过

## 主线 V：截图兜底 + adb 互补（第 54 轮）

- [x] 图片进入模型上下文：工具返回 `dataUrl` 时，下一轮请求把它作为图片消息；**图片不写进 op log**
- [x] `phone_screenshot` 同时返回 `path` 和 `dataUrl`（>1.5MB 只给路径，避免上下文爆炸）
- [x] `phone_tree` 可读文字 < 5 时提示「改用 phone_screenshot 看画面」
- [x] App 截图加 8 秒超时（安全窗口/硬件合成时回调不来，别把电脑端吊死）
- [x] **adb 互补**：App 执行失败/超时且 USB 连着，自动退回 adb（`via: 'adb-fallback'`）
- [x] 把 `AdbPhone` 真正挂进 core（之前只在测试里用，线上没接）
- [x] 真机验证：截图兜底成功 → 模型描述「美团外卖网页登录页，手机号栏填着 13800000000」，并拒绝代登录
- [x] `test/phone-vision.test.js`、`test/phone-fallback.test.js`；247 / 247 通过

## 主线 U：界面稳定检测 + 障碍识别（第 53 轮）

- [x] `waitStable()`：连续 quietMs 指纹不变才返回；点击/滑动/按键/启动 App 之后自动等稳定
- [x] `detectObstacle()`：登录墙 / 人机验证 / 权限弹窗，`phone_tree` 结果里带 `obstacle` 和"先告诉用户"的提示
- [x] 真机：美团外卖 H5 打开 → 定位授权弹窗（点允许）→ 搜索跳登录墙；助理明确拒绝代登录并请用户自己完成
- [x] 真机：APK 中文输入「你好，测试中文输入」「13800000000」均成功
- [x] `test/phone-adb.test.js` 扩到 7 个；244 / 244 通过
- [ ] 点外卖全流程（需要用户先在手机上登录美团）
- [ ] 截图兜底：WebView 读不到文字时交给视觉模型判断坐标

## 主线 T：手机端扫码绑定 + 真实 App 操作（第 52 轮）

- [x] 二维码改成深链 `nutbot://pair?code=…&server=…`；App 加 intent-filter + `onNewIntent`，扫码直接打开并自动配对
- [x] App 配对失败时自动回退 `127.0.0.1:17890`（USB + `adb reverse` 场景）
- [x] `POST /api/phone/exec`：调试/自动化用，直接让手机执行一次动作
- [x] 真机验证：酷安 → 识别弹窗 → 点「不再提醒」→ 读信息流 → 上滑读文章摘要
- [x] 真机验证：APK 无障碍输入中文「你好，测试中文输入」（adb 的 `input text` 做不到）
- [x] `test/phone-adb.test.js`（4 个：解析、maxNodes、按文字点击命中按钮、退回坐标）；241 / 241 通过
- [ ] 点外卖真实流程（缺美团 App / 应用商店账号）
- [ ] 界面稳定检测（点完等界面不再变化再读）

## 主线 S：安卓真机打通（第 51 轮）

- [x] 装好 Android SDK（platform 34 / build-tools 34）与 Gradle 8.7，编译出 debug APK 并装到真机
- [x] 修复构建问题：`android.useAndroidX`、`ACTION_IME_ENTER` 隐藏常量、明文 HTTP（`usesCleartextTraffic`）
- [x] adb 驱动 `src/harness/phone-adb.js`：元素树 / 截图 / 点击（精确>前缀>包含，优先可点）/ 输入 / 滑动 / 系统键 / 启动 App
- [x] 真机验证：设置 → 网络和互联网 → 读到 Wi-Fi 页 → 返回 → 桌面；截图落盘
- [x] App 内聊天：`/api/phone/inbound` 走同一条 `ChannelService.dispatch`，回复由电脑上的助理生成
- [x] 渠道页新增「手机（NutBot 安卓版）」：配对二维码 + 已绑定手机 + 解除
- [x] `test/phone-channel.test.js`（2 个）；237 / 237 通过
- [ ] APK 扫码绑定（目前手填配对码）；发布签名版

## 主线 R：品牌收口 + 安卓手机控制（第 50 轮）

- [x] 左上角副标题只留设备名；窗口标题 `小豆 · NutBot`；`app.setName('NutBot')`、托盘 `NutBot · 坚果助手`
- [x] 「关于」去掉版权行，只留 GitHub 与版本；健康接口英文名改 NutBot
- [x] 手机桥 `src/harness/phone.js`：6 位配对码（10 分钟）、令牌、命令队列、HTTP 长轮询、超时
- [x] 接口：`/api/phone/pair`、`/api/phone/poll`、`/api/phone/result`、`/api/phone/status`、解除配对
- [x] 工具：`phone_status/tree/screenshot/tap/type/swipe/key/open_app/current`，写操作走审批
- [x] 设置页「手机控制」：生成配对码、在线状态、解除配对
- [x] 安卓端代码（`android/`）：无障碍读屏/手势/截图、前台服务长轮询、开机自启、WebView 复用界面
- [x] `test/phone.test.js` 7 个用例；235 / 235 通过；回归 16 组 235 用例 0 失败
- [ ] 安卓端编译（当前机器无 Android SDK，需在装 SDK 的机器上 `./gradlew assembleDebug`）

## 主线 Q：自定义助理名 + 关于 + 规矩 + 应用内确认框（第 49 轮）

- [x] 左上角品牌改成**助理自己的名字**（可自定义），产品名退到副标题 `N0tsBot · 设备名`；
      `document.title` 也跟着变
- [x] 设置页分区改名「你的助理」：助手名字 / 你对它的称呼 / 性格 / 边界 / 额外要求，
      「Harness 名称」和「主动交互」收进「高级」
- [x] 新增「关于」：产品、版本、你的助理、版权 `© 2026 N0tsLabs`、GitHub 仓库、复制版本信息
- [x] 记忆页新增「它要记住的规矩」（`profile/rules`，每轮注入），和「关于你」分开
- [x] 原生 `confirm()` 全部替换成应用内确认框（9 处）：窄卡片、危险操作实心红、支持详情文案
- [x] 会话管理：操作按钮常驻（去掉 hover 淡入延迟），行高与右侧留白收紧
- [x] 228 / 228 测试通过，回归 16 组 228 用例 0 失败

## 主线 P：会话标签固定 + 会话管理（归档 / 删除）（第 48 轮）

- [x] 修：点会话标签会把它顶到最前（排序按 `updatedAt`，而「标已读」也刷新了它）→ 改成按 `createdAt` 稳定排序，点谁只高亮
- [x] 标签栏：主会话固定在最左；任务放可横向滚动的独立条（`#session-strip`，`overflow-x:auto`）
- [x] 最右加「👁 查看全部」：打开会话管理弹窗
- [x] 会话管理：搜索、任务/已归档切换、单条打开/归档/删除、全选、批量归档、批量删除
- [x] 归档 = 收进「已归档」分区，内容和记录都在，可还原；只有「删除」才连同消息一起移除
- [x] `test/session-archive.test.js`（3 个用例：归档/还原、删除级联、排序稳定）；228 / 228 通过

## 主线 O：排版收紧 + 每轮完成摘要（第 47 轮）

- [x] 气泡尺寸对齐 DSH：助手 72% 宽 / 13.5px / 行高 1.62 / 内边距 9·13，用户 68%；
      消息间距 26→14px，连续助手气泡重叠 -10px
- [x] 每轮结束在**底部**加折叠摘要：`已完成 · 用时 9 秒 · 2 步 · 1 次工具 · 12.4k tokens`
- [x] 展开看工具流水：步骤号、工具中文名、关键参数、单次耗时、成功/失败
- [x] 后端记录真实墙钟：`runMs` / `steps` / `toolCount`（最后一条消息）、`ms` + `step`（每条工具消息）
- [x] 修：流式正好停在句末时最后一条没有元信息（`finalizeLast` 补写并广播 `message.updated`）
- [x] `test/run-summary.test.js`（3 个用例）；225 / 225 通过

## 主线 N：会话 UI 改成顶部标签（第 46 轮）

- [x] 去掉常驻会话列（占位大、切回主会话要手动），改成顶部标签栏
- [x] 主会话永远第一个；正在跑的任务排后面；超过 4 个收进「还有 N 个 ▾」（点击展开菜单）
- [x] 主会话不重复显示标题；任务视图保留目标/验收/预算/目录 + 暂停/继续/取消
- [x] `＋` 手动开任务；状态点复用（蓝=跑、黄=等、绿=完成、红=卡住）
- [x] 设计稿归档在 `docs/design/`（4 个候选方案 + 选中的标签栏）
- [x] 助手页去掉页面顶栏（「助手 / 和它说一句话…」），左上角品牌已足够；
      聊天区直接从会话标签开始，主会话不再重复标题
- [x] 222 / 222 测试通过，回归 16 组 222 用例 0 失败

## 主线 M：多会话（主会话 + 任务会话）（第 45 轮）

- [x] 数据模型 `src/harness/sessions.js`：`session/<sid>`，消息用 `sessionId` 过滤（老数据自动算 main）
- [x] `SessionService`：每个会话一个 ChatService（历史/审批/压缩/终止独立），最多 3 个活跃任务
- [x] 工具：`spawn_task` / `list_tasks` / `read_task` / `message_task` / `cancel_task` / `finish_task`
- [x] 完成回报：任务终态 → 主会话卡片 + 自动跑一轮汇报；`finish_task` 才算完成，否则记为「等你」
- [x] 主会话提示词：会话目录 + 何时该开任务（多步/写文件/耗时/有产物），灰色地带先问一句
- [x] 界面：左侧会话列（主会话置顶 + 任务状态点/未读）、任务头部（目标/验收/预算/目录）、
      插话、暂停/继续/取消、主会话里的任务卡片
- [x] `test/sessions.test.js`（7 个用例）；222 / 222 通过
- [x] 真实模型端到端验证：主会话说「这个单独开个任务去做」→ 助理调 spawn_task →
      任务读 README → finish_task → 主会话卡片 + 「README.md 第一行是「# 坚果助手 · N0tsBot」」

## 主线 L：上下文上限保证（第 44 轮）

- [x] 窗口化：`selectWindow()` 从后往前累加 token，装不下就停；预算 = 阈值 − 摘要占用
- [x] 只要窗口装不下，就先压缩（不再按固定条数截断后才丢消息）
- [x] 原来的 `HISTORY_LIMIT=12` 只作为窗口条数上限，不再是「悄悄丢掉」的边界
- [x] `test/context-budget.test.js`：小窗口不压、长对话每轮都压、单次请求 token 不超预算
- [x] 215 / 215 测试通过

## 主线 K：输入框瘦身与命令（第 43 轮）

- [x] 输入框只留：`＋` / 权限 / 空格 / 状态 / 停止 / 模型 / 发送
- [x] `＋` 菜单：文件、设置目标、计划模式、语音输入、清空对话
- [x] 斜杠命令面板（输入 `/` 弹出，↑↓ 选择、回车执行）：
      `/goal` `/plan` `/compact` `/permission` `/model` `/export` `/clear` `/stop`
- [x] 后端 `POST /api/chat/compact`：手动压缩一次；`test/chat-commands.test.js`
- [x] 修：目标续行的内部消息不再显示成用户气泡
- [x] 修：主动交互输出半截 JSON（`{"spe`）不再被当成人话
- [x] 输入框再收一层：`+` 改成无边框图标（28px），小字（设备·模型·步数）搬到窗口底部状态栏，
      斜杠面板浮在输入框上方不再挡住输入
- [x] 213 / 213 测试通过，回归 16 组 213 用例 0 失败

## 主线 J：完整 Harness（第 42 轮）

- [x] **会话压缩**（`src/harness/compaction.js`）：历史超过 6000 token 时让模型写摘要，
      存 `chat/summary`，之后每轮带「摘要 + 最近 8 条原文」；`test/compaction.test.js`
- [x] **长期目标**（`src/harness/goal.js`）：create/edit/pause/resume/complete/blocked/clear，
      一轮跑完自动续行（默认 40 轮），模型用 `update_goal` 自己收尾；`test/goal.test.js`
- [x] **计划模式**：输入框「计划模式」开关，提示词要求先探索再出计划，
      `present_plan` 走审批弹窗，批准后自动关闭计划模式继续执行
- [x] **无上限工具循环**：`for (;;)` 直到模型不再调用工具（300 次调用 / 1 小时兜底）
- [x] **OpenCode Go 请求头**：自动加 `x-opencode-session` 和自报 UA，修复 400；
      `test/gateway-headers.test.js`
- [x] **复制乱码**：复制统一走 Clipboard API（`copy` 事件拦截）+ 每条消息「复制」按钮
- [x] 界面：目标条（进度 + 暂停/完成/移除）、目标弹窗、计划模式开关
- [x] 207 / 207 测试通过，回归矩阵 16 组 207 用例 0 失败

未做（按价值排序）：
1. 检查点：模型请求前 / 工具副作用前 / 每个 step 前落盘
2. 权限预设：把沙箱 + 审批捆成一个选项
3. 工具呈现 ptc：工具很多时只给一个 `run_code` 省 token
4. 压缩的边界对齐：目前按条数切，不检查工具调用配对

## 主线 H：IM 扫码创建（第 40 轮）

- [x] 飞书：官方 `registerApp`，二维码 + 链接，扫码确认后自动建应用并写入渠道（长连接）
- [x] QQ：腾讯官方 `@tencent-connect/qqbot-connector` 的 `startQrConnect`，扫码后自动写入
      `id/secret/type=private/protocol=websocket` 并重连；实测返回 `q.qq.com/qqbot/openclaw/connect.html?...`
- [x] 统一「扫码创建」组件：飞书/QQ 共用一个弹窗（二维码 + 链接 + 轮询状态），成功后自动刷新渠道列表
- [x] 依赖评估：保留 Koishi（koishi + 5 个适配器合计约 8MB），只移除已弃用的
      `@koishijs/plugin-adapter-feishu`（飞书改用 `adapter-lark`）
- [x] 测试：`feishu-register.test.js`、`qq-register.test.js`（链接/二维码/凭据/失败/不回传 secret）
- [x] 183 / 183 测试通过、`tsc` 0 错误、打包冒烟（打包版真实返回飞书与 QQ 二维码）

边界：微信个人号没有公开的开放平台扫码接口；Hermes 走的是腾讯 iLink 合作通道。
可落地的官方路径是「微信客服」（需要企业微信 + 公网回调）。

## 主线 G：UI/组件与双机验证（目标 eeb5e43f）

- [x] **组件统一**：聊天输入框、设置页、模型弹窗里的原生 `<select>` 全部换成自绘 `menuSelect`
      （聊天 2 个、设置页 8 个、模型弹窗 0 个原生；模型列表改成自绘 `.model-option` 列表）
- [x] **「重新检测」只刷新卡片**：`browserCardView()` 局部替换，不再 `render()` 整页；
      CDP 实测：在「称呼」输入框填入未保存内容后点重新检测，输入值保留、仍停留在设置页
- [x] **UI 自动检查脚本**：CDP 断言 `nativeSelects=0`、菜单数量、模型弹窗模型数、重新检测不整页刷新
- [x] 单机全功能实测：`npm run live:local`（10 项：初始化、模型、语音、诊断、对话+工具、附件落盘、定时、MCP、IM webhook、备份）
- [x] 双机实测：`npm run live:lan`（9 项：真实后端进程、服务器模式、模型、局域网加入、大脑在服务器、
      配置同步、会话转发、客户端读同一线程、附件跨设备取回）
- [x] 回归矩阵更新：16 组 / 177 用例 / 0 失败（`docs/regression.md`），新增模型目录与输入框用例
- [x] 最终验证：`tsc` 0 错误、177 测试全绿、`0.0.1` 打包、冒烟（数据仍在 `%APPDATA%\N0tsBot`，
      模型 `deepseek/deepseek-v4-flash-vision-exp` 保留）

说明：`npm run live:local` 与 `npm run live:lan` 是可重复执行的实测脚本（临时目录 + 假模型），
不会动你的真实数据；打包前 `npm run dist` 会自动备份到 `release-backups/`。

## 主线 F：IM 渠道（目标 4c99e2ae）

- [x] ① ChannelService：入站归一化、白名单、幂等、回复按 run 收集、IM 里审批自动拒绝并提示
      代码 `src/harness/channels.js`；测试 `test/channels.test.js`（签名/时间窗/白名单/幂等/端到端/审批降级）
- [x] ② Koishi 宿主：按平台懒加载 `@koishijs/plugin-adapter-{qq,onebot,feishu,wecom,telegram,discord,slack}`，
      没装包只报错不拖垮；测试`test/koishi.test.js`（假适配器 + 假 Context）
      注意：`@koishijs/plugin-adapter-onebot` 已被上游标记 deprecated，仍可用，新部署建议 QQ 官方 / Satori
- [x] ③ 通用 webhook：HMAC-SHA256 + ±300s 时间窗 + 幂等键，签名算法与 LangBot HTTP Bot 一致
- [x] ④ API：`GET/PUT/DELETE /api/channels`、`POST /api/channels/:name/inbound`；secret 永不回传
      **设置页卡片已完成**：渠道列表、webhook/Koishi 切换、平台选择、白名单、入站地址复制、删除
- [x] ⑤ 验证：`tsc` 0 错误、173 个测试全绿、0.0.1 打包冒烟（`/api/channels` 正常、secret 不泄漏）
- [x] 回归矩阵：16 组、173 用例、0 失败（新增「IM 渠道（webhook + Koishi）」组）
- [x] 依赖：`koishi` + `@koishijs/plugin-adapter-{qq,onebot,lark,wecom,telegram,feishu}` 已进 dependencies，
      打包后开箱可用；飞书用上游维护的 `lark`（`feishu` 适配器已 deprecated，保留为别名）
- [x] 渠道绑定设备：`channel/<name>.deviceId`；为空归大脑设备，填了只有那台设备连 IM（避免同一账号被多台电脑同时登录）。
      绑在客户端设备时，入站消息经 `rpc` 转发给服务器大脑，回复靠 `/link` 事件推回；测试
      `channels.test.js`「绑定在客户端设备时，回合转发给服务器大脑」。
      设置页增加「绑定设备」下拉与列表标注。







