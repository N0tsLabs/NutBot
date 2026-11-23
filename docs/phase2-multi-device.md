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

## 真实双进程演示

`npm run demo:multi`（`scripts/multi-device-demo.mjs`）：

- A：真实 `startHarness` 服务器（大脑），真实 HTTP、SessionService、工具；
- B：真实 `joinServer` 客户端 + 独立 `startHarness`（设备 B），本机 18091；
- 脚本化模型让两个任务分别在 A/B 上执行 `run`（`echo hello-设备A/B`）；
- `wait_tasks` 等到两个任务进入 `review`，汇总输出：

```text
双设备回声 · 设备A  device=设备A  output=hello-设备A
双设备回声 · 设备B  device=设备B  output=hello-设备B
```

这说明 `devices` 拆分、设备绑定、跨设备 RPC、`wait_tasks` 汇总在真实进程里成立。
脚本随后对两个任务逐条 `review_task(accept)`，两个都变为 `done`，验收链也成立。

注意：这是两个 Harness 进程的演示，不是两台物理机；物理多机仍可用手机 + 电脑 peer 复现。

## 串行模式

`spawn_task` 支持 `parallel:false`：

- 多设备一次建好任务，但只有第一个进入 `running`，其余保持 `idle`；
- 前一个 `finish_task`（进入 `review`）或 `failTask`（blocked）后，自动启动同组下一个；
- 串行组 id 写在任务的 `serialGroup`，顺序写在 `serialIndex`；
- 重启后 `resumeOnBoot` 按 `serialGroup/serialIndex` 重建队列：
  - 有 running/waiting/review 的组不抢跑；
  - 全部空闲的组自动接上第一棒；
  - 当前任务验收后 `advanceSerial` 启动下一棒；
- 测试：`多设备串行：parallel=false...`、`串行队列：重启后不抢跑...`。

## 待补

- 两台物理机演示（当前是双进程）。
