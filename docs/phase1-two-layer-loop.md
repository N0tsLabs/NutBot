# 阶段 1：双层助理闭环（完成记录）

> 2026-11-23。目标 `goal-94f564ed`。
> 结论：任务会话现在会主动上报、自动续轮、提交验收；主助理会读事件、验收或打回。真机跑通。

## 做了什么

### 1. 会话事件总线

- `session-event/<sid>/<id>` 独立存储，类型：`progress / needs_decision / blocked / done / failed`；
- `pendingSessionEvents(core)` 给主助理的未处理收件箱；
- `consumeSessionEvents` 处理完置为已读，保留审计历史；
- UI 事件 `session.event` 同步给手机/桌面。

### 2. 任务状态机

`idle → running → waiting → review → done / blocked / rework → running`

- `finish_task(done)` 不再直接完成，而是进入 `review` 待主助理验收；
- `review_task` 支持 `accept / rework / continue`；
- `reject_task` 打回并写清原因，任务继续做；预算用完时额外给 5 轮；
- `report_progress` 支持任务中途上报进展/待决策/卡住。

### 3. 主助理变成“任务管理者”

- 主会话系统提示每轮带「待处理会话事件」；
- 收到 `progress`：通常让任务继续；
- 收到 `needs_decision / blocked`：决定继续、打回或告诉用户；
- 收到 `done`：按 `acceptance` 检查，达标 `review_task(accept)`，不达标 `reject_task`；
- 处理完用一句话向用户汇报。

### 4. 自动续轮与预算

- 任务一轮结束且没有提交验收时，自动拉起下一轮（默认 350ms 后）；
- `maxRounds` 真正生效，跑满自动 `blocked` 并上报；
- 任务会话不再推进/覆盖主目标轮次；
- 审批结束（允许/拒绝/超时）后回到 `running`，不会被误判成“等你决定”。

### 5. 手机端工具白名单

主会话新增任务管理工具：`spawn_task / list_tasks / read_task / message_task / cancel_task / review_task / reject_task`；
任务会话保留 `finish_task / report_progress`。手机内核现在也能完整跑双层闭环。

## 验证

### 自动化

- `npm test`：**261 passed / 0 failed**（原 255 + 新增 6）
- `tsc -p jsconfig.json --noEmit`：0 错误
- 新增 `test/session-loop.test.js`：假模型驱动真实 ChatService / SessionService / 工具，覆盖
  「任务上报进展 → 自动续轮 → 提交验收 → 主助理 review_task accept」。
- `test/sessions.test.js` 新增：事件收件箱、打回后继续、maxRounds 用尽 blocked、任务不推进主目标、审批结束回到 running。

### 真机（Android 真机，手机本地内核）

任务 `task_mws9nol2pksgxec4`（《阶段1验收2》）：

```text
round 1: report_progress → 第一轮完成
[任务续行] 当前第 2/5 轮
round 2: finish_task(done) → 两轮完成
主会话收到事件：
  [progress] 第一轮完成
  [done] 两轮完成
主助理 review_task(accept) → 我已验收通过
状态：done，rounds 2/5，lastLine：两轮顺序正确，最终为 done，符合验收标准
```

日志确认手机主会话工具 24 个、任务会话工具 19 个（含 `finish_task`/`report_progress`）。

## 阶段 1 之后仍缺（阶段 2-4）

- 多设备并行派发（A/B/C 同时开工 + 汇总）；
- 主要沟通渠道与主动出站推送；
- 手机本地数据加入服务器并全量同步、手机作为 peer；
- 手机语音唤醒/流式语音。
