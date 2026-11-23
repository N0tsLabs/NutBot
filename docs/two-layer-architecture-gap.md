# 双层助理架构：现状检查与差距清单

> 2026-11-23。检查对象：桌面端 `src/`、Android `android/`、当前真机状态。
> 结论先行：**“一个助理 + 多个任务会话”的骨架已经有了，但“助理统一管理会话、会话主动上报、打回重做”还没有形成闭环；手机作为独立核心入口并接入服务器全量同步，目前走不通。**

## 0. 目标架构（按你的描述）

```
用户
  ↕（随时对话 / 语音唤醒）
主助理（唯一人格、记忆、渠道、设备调度）
  ├─ 任务会话 A（Agent）→ 进度/事件主动上报 → 助理验收/打回/重派
  ├─ 任务会话 B（Agent）
  └─ 任务会话 C（Agent）
        ↓
  多设备执行：A 电脑写项目、B 电脑取数据、C 电脑跑任务
        ↓
  主要沟通渠道（QQ / 微信 / 飞书）推送结果与主动消息
```

手机端不是“遥控器”，而是**同一套逻辑的独立节点**：

- 只用手机：身份、记忆、习惯、对话都在手机本地；
- 填入后端地址后：身份与全部数据同步，手机成为核心入口；
- 人在外面时，用手机和助理对话，让助理操控其它设备或继续任务；
- 手机更偏向手机侧的事：相册、外卖、微信/QQ 回复。

## 1. 现状映射

| 目标能力 | 现状 | 判断 |
|---|---|---|
| 主会话随时对话 | 主会话常驻，聊天/工具循环完整 | ✅ |
| 助理开任务会话 | `spawn_task` 调 `SessionService.createTask` 并立即 `start`；最多 3 个活跃任务 | ✅ 基本可用 |
| 任务进度主动上报 | 只在**一轮结束**时 `notifyMain`；中途工具调用、阶段进展不上报；审批等待不通知主会话 | ⚠️ 半成品 |
| 助理统一管理/验收/打回 | 主助理能 `list_tasks` / `read_task` / `message_task` / `cancel_task`，但没有“验收 → 打回 → 重派”的流程；`acceptance` 只是提示词，没人校验 | ❌ 缺核心闭环 |
| 任务自动续轮 | 任务跑完一轮一律 `waiting`；`maxRounds` 只在提示词里，不校验；进程重启不恢复 | ❌ |
| 会话事件模型 | 只有 UI 用的 `chat.event`（session.created/updated）；没有事件日志、没有事件类型（进展/阻塞/待决策/完成）、没有主助理消费队列 | ❌ |
| 多设备分工 | 工具支持 `device` 参数，可串行在 A/B/C 执行；但任务本身不绑定设备，没有并行派发、没有“等全部完成再汇总” | ⚠️ 只能靠模型手动串 |
| 主要沟通渠道 | 渠道只有入站 + 同步回复；没有 `primaryChannel` 配置，没有主动出站推送 | ❌ |
| 语音实时交互/唤醒 | Windows 有 System.Speech 唤醒 + PTT；macOS/Linux 需外部命令；手机只有按键调系统识别，没有唤醒词、没有常驻语音 | ⚠️ 桌面勉强，手机缺 |
| 手机独立身份 | 手机内嵌 Node + 本地 harness，能自配对、自己聊天、自己操作手机 | ✅ |
| 手机连服务器全量同步 | `joinServer` 要求 `!initialized`；手机本地已初始化后再填地址会直接冲突。手机现在“连电脑”是配对成执行端，不是数据同步 | ❌ |
| 手机作为核心入口控制其它设备 | 本地 harness 只绑 `127.0.0.1`（`boot.mjs:9`），不是 peer；当执行端时大脑在电脑上 | ❌ |
| 手机专属任务 | 打开 App、读屏、点击、输入、滑动、截图、系统键都有；相册读取/发送、通讯录等没有专门工具 | ⚠️ 靠 UI 自动化 |

## 2. 关键问题（按优先级）

### P0：双层架构不成立

1. **任务不会自己往下走**
   `handleRunEnd` 把每轮结束都设成 `waiting`（[session-service.js:122](../src/harness/session-service.js#L122)），`start()` 不检查 `maxRounds`，也没有下一轮触发。任务必须用户或主助理再推一次。

2. **没有“会话事件 → 主助理”的通道**
   `notifyMain` 只在 run end 往主会话插一张卡（[session-service.js:160](../src/harness/session-service.js#L160)），而且主会话忙时只追加、不排队管理；`handleWaiting`（审批/要决策）根本不通知（[session-service.js:151](../src/harness/session-service.js#L151)）。任务中途没有 `report_progress` 之类的能力。

3. **没有验收/打回**
   `finish_task` 由任务自己声明 done/blocked（[assistant-tools.js:827](../src/harness/assistant-tools.js#L827)）；`acceptance` 从未被检查；主助理没有 `review_task` / `reject_task`，也没有“打回后重置轮次继续做”的状态机。

4. **手机无法“本地已有数据 → 加入服务器并同步”**
   `joinServer` 第一行就 `if (this.initialized) throw conflict`（[core.js:281](../src/harness/core.js#L281)）。手机本地模式必然已初始化，所以只能二选一：本地大脑，或清空后当客户端。没有“合并/迁移本地数据”的路径。

5. **手机本地内核不是 peer**
   `boot.mjs:9` 固定 `host = '127.0.0.1'`，因此手机本地 harness 不能被其它设备直连，也不能作为多设备集群的核心节点。

### P1：管理闭环与体验

6. **主助理被“通知”而不是“调度”**
   通知文案是“向用户汇报/问一个问题”（[session-service.js:186](../src/harness/session-service.js#L186)），不是“检查任务、决定继续/打回/重派”。也没有任务事件摘要，主助理只能靠 `read_task` 自己翻。

7. **任务会话与主会话共享全局 key**
   `chat/summary` 和 `chat/goal` 都是全局 key（[compaction.js:13](../src/harness/compaction.js#L13)、[goal.js:10](../src/harness/goal.js#L10)），任务摘要会覆盖主会话，任务会话也会推进主目标轮次。

8. **任务轮次预算形同虚设**
   `maxRounds` 只写进提示词；`start` 不看 rounds；`advanceGoalRound` 只增不减、没有“连续无进展”检测。

9. **最多 3 个活跃任务**
   `MAX_ACTIVE_TASKS = 3`（[sessions.js:15](../src/harness/sessions.js#L15)），无法支撑“A/B/C 同时开工”。

10. **任务不绑定设备/工作目录**
    `spawn_task` 没有 `device` 字段，`workdir` 是本机路径；跨设备只能靠模型在每次工具调用里手填 `device`。

11. **没有主要渠道与主动推送**
    渠道服务没有出站方法，也没有 `primaryChannel` 配置；任务完成、主动提醒都只留在软件里，不会推到 QQ/微信/飞书。

12. **语音只有桌面 Windows 的常驻唤醒**
    Android 端只有“按键 → 系统识别”（`speechLauncher`），没有唤醒词、没有流式语音对话、没有打断。

13. **手机相册/联系人等专属能力缺失**
    助理能打开相册 UI 自己点，但没有 `phone_photos` 这类直接读取/发送图片的工具；相册、通讯录、短信都没有原生接口。

## 3. 建议的目标模型（改造方向）

### 3.1 会话事件总线

每个任务会话产生结构化事件：

```json
{ "type": "progress|blocked|needs_decision|done|failed",
  "sessionId": "task_x", "summary": "已完成登录页", "at": "..." }
```

- 写入 `session/<sid>/events`，同时推给主助理的“事件收件箱”；
- 主助理每轮先读未处理事件摘要，再决定：继续、打回、重派、向用户汇报；
- 任务侧新增 `report_progress` 工具，允许中途上报，而不是只能结束时说。

### 3.2 任务状态机

```
idle → running → waiting（要决策）→ running
                → review（待验收）→ done / rework（打回）→ running
                → blocked
```

- 主助理新增 `review_task`（按 acceptance 检查）和 `reject_task`（带修改意见打回，重置本轮预算）；
- 任务自动续轮：`waiting` 且有预算时，由调度器拉起下一轮；无进展连续 N 轮自动 blocked；
- 进程重启后从 session 状态恢复，不丢任务。

### 3.3 多设备任务

- `spawn_task` 增加 `device` / `devices` / `parallel`：
  - 单设备任务在目标设备执行；
  - 多设备任务拆成子任务，主助理等待全部完成再汇总；
- 提供 `wait_tasks(ids)`，避免模型轮询；
- 活跃任务上限按设备/资源提高，而不是固定 3。

### 3.4 主要渠道

- `config/channels` 增加 `primary`（渠道名 + 目标会话）；
- 新增 `ChannelService.outbound(text, meta)`；
- 任务完成/卡住/主动提醒按策略推送到主要渠道；
- 软件内仍保留完整记录，渠道只是出口。

### 3.5 手机同步

两条路选一条（建议第二条）：

1. 手机作为完整 client 加入服务器：允许 `joinServer` 在已初始化时执行“合并/迁移”，把本地 session/memory 推上去再拉全量；
2. 手机本地 harness 绑定局域网（`0.0.0.0` 或可配置），作为 peer 加入集群；服务器模式再叠加中继。

同时手机 UI 增加“本地 / 服务器”切换时的数据说明与迁移进度，不做静默覆盖。

### 3.6 语音

- 桌面：保留现有 Windows 唤醒，补 macOS/Linux 的命令引擎说明；
- 手机：优先接系统离线唤醒（如 sherpa-onnx）或“常驻前台 + 唤醒词”方案，先做 PTT 流式对话；
- 统一 `voice.session` 状态机：唤醒 → 听说 → 打断 → 回复。

## 4. 分阶段计划

### 阶段 1：双层闭环（最优先）

- [ ] 会话事件表 + 未处理事件收件箱
- [ ] `report_progress` 工具
- [ ] 主助理管理提示词：读事件 → 决策 → 汇报
- [ ] `review_task` / `reject_task` + acceptance 检查
- [ ] 任务自动续轮 + `maxRounds` 真正生效
- [ ] 审批等待通知主会话
- [ ] 单测：事件、状态机、打回、预算

**验收**：开一个任务，任务中途上报一次；主助理收到事件后自动决定继续/打回；任务完成后主助理按 acceptance 验收；全程不要求用户点“继续”。

### 阶段 2：多设备并行

- [ ] `spawn_task` 支持 device/devices/parallel
- [ ] `wait_tasks` 与汇总
- [ ] 任务绑定设备与工作目录
- [ ] 活跃任务上限按设备调整
- [ ] 端到端：A 取数据 → B 处理 → C 输出

### 阶段 3：渠道与主动

- [ ] `primaryChannel` 配置
- [ ] 渠道出站发送
- [ ] 任务完成/卡住/主动提醒路由
- [ ] 渠道侧确认与失败重试

### 阶段 4：手机同步与语音

- [ ] 手机本地数据加入服务器（合并/迁移）
- [ ] 手机作为 peer 的局域网绑定
- [ ] 手机唤醒词/流式语音
- [ ] 相册等手机专属工具

## 5. 建议的第一批改动（最小可验证）

1. `sessions.js` 增加 `session/<sid>/events` 与 `appendSessionEvent` / `pendingEvents`；
2. `session-service.js` 的 `handleRunEnd` 写事件，`notifyMain` 改成“事件摘要 + 管理指令”；
3. 新增 `report_progress`、`review_task`、`reject_task` 三个工具；
4. `chat.js` 主会话系统提示增加“你是任务管理者”的规则；
5. 测试覆盖：任务完成不自动 done、打回后继续、事件被消费。

> 这一步做完，才谈得上“助理管理会话”；否则现在只是“助理能开任务、任务结束弹个卡片”。
