# 阶段 2：多设备并行任务（进行中）

> 2026-11-23。目标 `goal-4f58c250`。
> 当前完成：设备绑定、按设备并行拆任务、`wait_tasks`、默认 device 注入、活跃上限 8。

## 设计

### 任务绑定设备

- `session.device` 保存目标设备（名称或 ID）；
- `spawn_task`：
  - `device: "电脑A"` → 一个任务，绑定 A；
  - `devices: ["电脑A","电脑B"]` → 每台设备一个任务，并行跑；
- 任务系统提示里明确目标设备；
- `createAssistantTools` 对任务会话里所有带 `device` 参数的工具注入默认值，
  模型不填 `device` 也会落到目标设备；显式传别的设备仍可覆盖。

### wait_tasks

主助理开完多设备任务后调用 `wait_tasks(ids, timeoutMs)`：

- 等任务进入 `review`（待验收）、`waiting`（待决策）或 `done/blocked/cancelled`；
- 不会等 `review → done`，否则主助理自己会被工具占住、无法 `review_task`；
- 返回每个任务的 status、rounds、lastLine、device、pendingEvents；
- 超时返回 `timedOut: true`，不抛错。

### 并发上限

`MAX_ACTIVE_TASKS` 从 3 提升到 8；`spawn_task` 会先检查避免部分创建。

## 验证

- `test/sessions.test.js`
  - `多设备：spawn_task 传 devices 一次开多个并绑定设备`
  - `任务绑定设备后，带 device 参数的工具默认落到该设备`
  - `wait_tasks 等任务到待决策状态并返回摘要`
- `npm test`：**264 passed / 0 failed**（阶段 1 的 261 + 新增 3）
- `tsc`：0 错误
- 手机真机工具列表：主会话 25 个（含 `spawn_task`/`wait_tasks`/`review_task`/`reject_task`），任务会话 19 个。

## 待补

- 真实多机演示（电脑 A + 手机 B）：各跑一个任务，主助理 `wait_tasks` 后汇总；
- 任务汇总后的 `review_task` 验收链；
- `parallel: false` 串行模式（当前 devices 默认并行）。
