# NutBot 完整功能路线图（持续更新）

> 仓库：https://github.com/n0tssss/N0tsBot （private）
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

- [ ] `spawn_task` 支持 `device`（单机）/`devices`（多机）/`parallel`；
- [ ] 任务会话记录目标设备，系统提示与工具默认 `device` 注入；
- [ ] `spawn_tasks`（批量开任务）或主助理连续 spawn + `wait_tasks`；
- [ ] `wait_tasks(ids, timeout)` 等全部结束并返回摘要，避免模型轮询；
- [ ] 活跃任务上限从 3 提升到按设备/配置（默认 8）；
- [ ] 任务汇总：主助理把 A/B/C 的结果合并后验收；
- [ ] 测试：两个假设备并发任务 + 汇总；真机：电脑 + 手机各跑一个任务。

**验收**：一句话让主助理在 A 取数据、B 处理、C 输出；主助理等全部完成后汇总并汇报。

## 阶段 3：主要沟通渠道与主动推送

- [ ] `config/channels` 增加 `primary`（渠道名 + 目标会话）；
- [ ] `ChannelService.outbound(text, meta)`，支持 webhook / Koishi；
- [ ] 任务事件（done/blocked/needs_decision）按策略推到主要渠道；
- [ ] 主动提醒/定时任务结果推到主要渠道；
- [ ] 失败重试、去重、渠道不可用回退到软件内；
- [ ] 设置页/桌面 UI 选择主要渠道；
- [ ] 测试：本地 webhook 接收器验证推送内容与重试。

**验收**：设置飞书/QQ 为主要渠道后，任务完成消息真实到达该渠道。

## 阶段 4：手机同步与语音

- [ ] 手机本地已有数据时加入服务器：本地 session/memory/profile 合并/迁移，不静默覆盖；
- [ ] 手机作为 peer 的局域网绑定（可配置 `0.0.0.0`），支持家庭网络直连；
- [ ] 手机 UI 显示同步进度/冲突处理；
- [ ] 手机语音：先做 PTT 流式对话，再做离线唤醒词；
- [ ] 桌面语音：保留 Windows 唤醒，补 macOS/Linux 命令引擎说明；
- [ ] 手机专属工具：相册读取/发送图片。

**验收**：手机先本地用，再填服务器地址，历史与记忆同步；手机唤醒后能语音下达任务。

## 阶段 5：交付硬化

- [ ] Android release 签名（keystore 不进仓库）、mipmap 图标、versionCode/versionName 策略；
- [ ] `scripts/sync-android-assets.mjs` + Gradle preBuild 校验，消除手工复制；
- [ ] CI 增加 Android `assembleDebug` + 至少 1 条仪器测试；release 构建上传 APK；
- [ ] 审批后台通知：前台服务高优先级通知上直接允许/拒绝；
- [ ] `poll` 指数退避、`latch.await` 超时、前台服务升级后自启（MY_PACKAGE_REPLACED）；
- [ ] 服务端单实例锁、端口冲突直接失败、反代 TLS/限流文档与示例；
- [ ] 隐私说明、明文 HTTP 风险提示、token 存储加固。

**验收**：release APK 可直接安装给他人；CI 绿；断网/升级/端口冲突不失效。

## 阶段 6：助理可靠性

- [ ] 任务重启恢复/检查点：进程重启后 running/waiting 任务可恢复；
- [ ] 记忆工具：`memory_search` / `memory_write`，模型能主动查与纠正；
- [ ] prompt injection 边界：网页/IM/手机界面内容标记为不可信，记忆写入需确认；
- [ ] 模型 fallback：429/5xx 自动切备用供应商；非 OpenAI 兼容工具适配；
- [ ] 会话级 `chat/summary`、`chat/goal` 隔离；工具结果进入下一轮历史；
- [ ] 目标“连续无进展”检测，避免空转轮次；
- [ ] 任务验收标准可执行化（acceptance checklist）。

**验收**：长任务中断可恢复；网页注入不能改人格；429 自动降级；空转目标自动暂停并说明。

## 每阶段完成条件

1. 代码 + 测试（Node 单测/集成，Android 有仪器测试后补）；
2. 类型检查 0 错误；
3. 真机/真实进程验证，记录到 `docs/`；
4. `git add -A && git commit && git push`，commit message 写清阶段与验证；
5. 更新本文件勾选状态。
