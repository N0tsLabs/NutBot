# 参考 DSH 的实现笔记

来源：本机安装的 DeepSeek Harness（`app.asar` 里的 `@deepseek-ai/dsh-*` 包）。
只提取了设计思路，没有复制代码。

## 1. agent loop（dsh-agent-loop/src/agent.ts）

- 主循环 `while (await this.turn()) {}`，**没有最大步数**。
- 一个 step 结束条件是「模型没有再调用工具」：`if (toolCalls.length === 0) return { kind: 'completed' }`。
- 工具调用并行上限 `maxParallelToolCalls`（默认 10）。
- 取消靠 AbortSignal；token 上限导致 `max-tokens` 粘性结束。

我们的做法：`for (;;)` 到模型不再调工具；安全阀是 300 次工具调用 / 1 小时。

## 2. 重复工具提醒（dsh-repeat-tool-reminder）

- 同一工具 + 同一参数（与属性顺序无关）连续重复时，在第 3、5、8 次各提醒一次。
- 提醒只是**加一条消息**给模型，不阻断、不延迟。
- 新用户消息会重置计数。

我们的做法：同样按签名计数，注入 `[系统提醒] 你已连续 N 次…`，用 user 角色发送（Anthropic/Google 会丢中途的 system 消息）。

## 3. 工具调用超时（dsh-tool-call-timeout-policy）

- 每个工具自己有超时配置，没有配置的工具不受影响。
- 到点后中止派生的 signal，模型收到 `tool call timed out after <ms>ms` 的错误结果，自己决定重试/换路。
- 明确说明：**不硬杀**，忽略取消的工具还会继续跑。

我们的做法：按工具名配 `TOOL_TIMEOUTS`，`Promise.race` 超时后标记失败并返回错误给模型。

## 4. 会话压缩（dsh-compaction / dsh-compaction-basic）

- 触发：`floor(min(W × 0.8, W − O − 65536))`，W 是上下文窗口，O 是输出上限。
- 保留：最近约 16% 的 `W − O` 逐字保留。
- 做法：把较早历史换成一条摘要消息（user 角色承载），压缩事件只进日志不进表层。
- 压缩边界要和工具调用配对对齐（不能把一次工具调用和它的结果切开）。
- 溢出错误后可以「压缩再重试」。

TODO（我们还没做）：现在只是把历史截到最近 12 条，长会话会丢上下文。

## 5. 计划模式（dsh-plan-mode）

- `/plan` 进入，agent 先探索、再把计划交上来，用 `exit_plan_mode` 触发评审。
- 批准后继续执行，反馈则继续规划。
- 不限制工具权限，限制靠沙箱/审批。

TODO：可以作为「先给我看步骤，再执行」的开关。

## 6. 目标（dsh-goal）

- 每个会话最多一个进行中的 goal；跨多轮、跨重启存活。
- create/edit/pause/resume/complete/block/clear，比较并设置（CAS）避免陈旧视图。
- 默认 Round 上限 256。

TODO：适合「帮我把这件事做完」的长任务。

## 7. 检查点（dsh-session-checkpoint-policy）

- 三个屏障：模型请求前、工具可能产生副作用前、下一个 step 前，都先落盘。
- 崩溃后能恢复到「已记录请求/调用/结果」，中断的工具以「未知结果」恢复，不自动重试。

TODO：我们的 op log 已经是 append-only，可以加同样的三个 flush 点。

## 8. 权限预设（dsh-permission-presets）

- 把「沙箱模式 + 审批策略」捆成一个具名预设给用户选。
- 不匹配任何预设的组合显示为 `custom`，可以离开但不能选它。

TODO：我们的「需要批准 / 自动执行」可以升级成 3 个预设。

## 9. 工具呈现（dsh-agent-tool-presentation）

- 两种模式：`native`（每个工具一个 schema）和 `ptc`（只给一个 `run_code` + 生成 SDK）。
- 工具多的时候 ptc 能显著省 token。

TODO：MCP 工具多了以后值得做。
