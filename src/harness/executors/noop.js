/**
 * noop 执行器：不产生副作用，用来验证「Hub ↔ 设备 ↔ 流式输出 ↔ 审计」整条链路。
 * 也是新设备配对后第一件该跑的事（`n0ts task "hello" --executor noop`）。
 */
export const noopExecutor = {
  name: 'noop',

  async execute(task, ctx) {
    ctx.emit('stdout', `[noop] device=${ctx.deviceId} task=${task.id}\n`);
    ctx.emit('stdout', `[noop] executor=${task.executor} timeout=${task.timeoutSec}s\n`);
    if (task.prompt) ctx.emit('stdout', `[noop] prompt=${task.prompt.slice(0, 500)}\n`);
    if (task.command) ctx.emit('stdout', `[noop] command=${task.command.slice(0, 500)}\n`);
    return { ok: true, exitCode: 0 };
  },
};
