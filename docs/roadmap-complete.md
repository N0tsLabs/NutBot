# NutBot 完整功能路线图（持续更新）

> 仓库：https://github.com/N0tsLabs/NutBot （private）
> 备份策略：每个阶段/里程碑完成即 commit + push；大文件（Android native libs）走 Git LFS。
> 阶段 1 已完成，见 [phase1-two-layer-loop.md](phase1-two-layer-loop.md)。

## 总目标

一个真正的个人助理：

- 用户 ↔ 主助理随时对话；主助理管理所有任务会话；
- 任务会话主动上报、自动续轮、验收/打回；
- 多设备并行分工（A 写项目、B 取数据、C 跑任务）；
- 主要沟通渠道（QQ/微信/飞书）推送完成与主动消息；
- 手机独立运行，接入服务器后全量同步，成为核心入口；
- 语音实时交互与唤醒；
- 可交付：签名 APK、CI、可复现构建、后台审批与可靠保活。

## 阶段 2：多设备并行任务

- [x] `spawn_task` 支持 `device`（单机）/`devices`（多机，按设备拆成并行任务）；
- [x] 任务会话记录目标设备，系统提示与工具默认 `device` 注入；
- [x] `spawn_task` 批量开任务 + `wait_tasks(ids, timeout)`；
- [x] `wait_tasks` 等任务到待验收/待决策/终态并返回摘要；
- [x] 活跃任务上限从 3 提升到 8；
- [x] 任务汇总：A/B 双 Harness 真实进程演示（`npm run demo:multi`），各自执行 `echo` 后 `wait_tasks` 汇总并逐条 `review_task accept`；
- [x] 串行模式：`spawn_task({devices, parallel:false})` 只启动第一个，前一个提交验收/卡住后自动启动下一个；重启后按 `serialGroup/serialIndex` 重建队列；
- [x] 测试：多设备 spawn / 设备注入 / wait_tasks；真机多机待补。

**验收**：一句话让主助理在 A 取数据、B 处理、C 输出；主助理等全部完成后汇总并汇报。

## 阶段 3：主要沟通渠道与主动推送

- [x] `config/channels` 增加 `primary`（渠道名 + 目标会话）；
- [x] `ChannelService.outbound(text, meta)`，支持 webhook / Koishi；
- [x] 任务事件（done/blocked/needs_decision）按策略推到主要渠道；
- [x] 主动提醒推到主要渠道（proactive）；
- [x] 定时任务结果推到主要渠道（`task.updated` + `scheduleId`）；
- [x] 失败重试（5xx/网络 3 次退避；4xx 不重试）；
- [x] 推送去重（同一文本 15 秒内只发一次）+ 主渠道失败自动回退到其它本机渠道；
- [x] 渠道测试：设置页「发测试」+ `POST /api/channels/:name/test`，直接返回 HTTP 结果，便于用真实凭据验收；
- [x] 设置页/桌面 UI 选择主要渠道；
- [x] 测试：本地 webhook 接收器验证推送内容与签名、5xx 重试、定时结果；Koishi `sendMessage` 单测。

**验收**：设置飞书/QQ 为主要渠道后，任务完成消息真实到达该渠道。

## 阶段 4：手机同步与语音

- [x] 手机本地已有数据时加入服务器：本地 session/memory/profile 合并/迁移，不静默覆盖（`mergeIntoServer` + 测试）；
- [x] 手机作为 peer 的局域网绑定（可配置 `0.0.0.0`），设置页可开/关并重启内核；
- [x] 手机生成配对码，电脑可加入同一 Harness（peer 同步入口）；
- [x] 真实电脑加入手机 Harness，双向同步验证（临时设备推 11 条 op，手机可查）；
- [x] 手机 UI 显示同步状态（模式/Harness/数据目录/端点）与最近冲突记录；冲突仍按 HLC 自动合并；
- [x] 手机语音：按住说话流式识别 + 自动发送 + 回复朗读（TTS 依赖系统引擎；本机无引擎时提示安装）；
- [x] 手机离线唤醒词：前台循环匹配「坚果/小豆/贾维斯」，唤醒后自动一次按住说话（依赖系统识别包；真人语音未自动化验证）；
- [~] 手机相册读取/发送：按用户要求暂缓（Android 媒体权限问题，不做）；
- [x] 桌面语音：Windows 系统唤醒/按住说话/朗读已可用；macOS/Linux 命令引擎说明已补；

**验收**：手机先本地用，再填服务器地址，历史与记忆同步；手机唤醒后能语音下达任务。

## 阶段 5：交付硬化

- [x] Android release 签名（keystore 不进仓库）、mipmap 图标、versionCode/versionName 策略（环境变量/keystore.properties）；
- [x] `scripts/sync-android-assets.mjs` + Gradle preBuild 校验，消除手工复制；
- [x] CI 增加 Android `assembleDebug` + assets 同步校验 + `assembleDebugAndroidTest`；仪器冒烟在真机通过；
- [x] 审批后台通知：前台服务高优先级通知上直接允许/拒绝；
- [x] `poll` 指数退避、`latch.await` 超时、前台服务升级后自启（MY_PACKAGE_REPLACED）；
- [x] 服务端单实例锁、端口冲突直接失败；
- [x] 反代 TLS/限流文档与内置登录/加入/配对限流；
- [x] 隐私说明、明文 HTTP 风险提示（设置页「隐私与网络」）；token 用 Android Keystore 加密存储。

**验收**：release APK 可直接安装给他人；CI 绿；断网/升级/端口冲突不失效。

## 阶段 6：助理可靠性

- [x] 任务重启恢复/检查点：进程重启后 running/idle 任务标为中断并写事件，可由主助理 `review_task continue` 恢复；
- [x] 记忆工具：`memory_search` / `memory_write`，模型能主动查与纠正；
- [x] prompt injection 边界：system 明确工具/网页/IM/屏幕内容不可信；memory_write 只接受用户明确事实，写入前审批；
- [x] 模型 fallback：429/5xx/网络错误自动切备用供应商（带工具时只选 OpenAI 兼容）；
- [x] 会话级 `chat/summary` 隔离（任务摘要不再覆盖主会话）；工具结果以“不可信数据”摘要带回下一轮；
- [x] 目标“连续无进展”检测：连续 3 轮无实际推进自动暂停并说明；
- [x] 任务验收标准可执行化（acceptance checklist）：`finish_task` 自检、`review_task` 缺项拒绝。

**验收**：长任务中断可恢复；网页注入不能改人格；429 自动降级；空转目标自动暂停并说明。

## 阶段 7：安全与可靠性补全（2026-11-24）

- [x] 共享密钥轮换（`n0ts rotate`、`/peer/rekey`、`keyEpoch`、离线恢复）；
- [x] 附近设备请求加入（`/peer/join-request`，本机用户允许后 ECDH 下发凭据）；
- [x] 客户端聊天 outbox（大脑离线排队，恢复自动补发）；
- [x] Android 自定义 CA 导入（移除“信任所有证书”）；
- [x] 任务产物预览（图片缩略图 / 文件下载 / 文本预览）；
- [x] 模型忽略 `stream:true` 时回退整段 JSON；
- [x] Windows 中文语音输出 UTF-8 修复；
- [x] 覆盖率门槛与 CI 真实进程冒烟（`test/rekey.test.js`、`join-request.test.js`、`outbox.test.js`）。

**验收**：17 组 / 304 用例全绿；`live:local` 10/10；`live:lan` 9/9；Android assets 同步校验通过。

## 每阶段完成条件

1. 代码 + 测试（Node 单测/集成，Android 有仪器测试后补）；
2. 类型检查 0 错误；
3. 真机/真实进程验证，记录到 `docs/`；
4. `git add -A && git commit && git push`，commit message 写清阶段与验证；
5. 更新本文件勾选状态。
