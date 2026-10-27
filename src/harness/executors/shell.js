/**
 * shell 执行器：在目标电脑上跑一条命令。
 *
 * 安全上的取舍：这里**不**做命令拼接，command 整串交给系统 shell，
 * 因为用户要的本来就是「像在终端里一样」。真正的边界在策略引擎
 * 和这台机器的账号权限上。
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { spawnCommand } from './process.js';

export const shellExecutor = {
  name: 'shell',

  async execute(task, ctx) {
    const cwd = resolveWorkdir(task.cwd, ctx.workdir, ctx.logger);
    if (task.cwd && !existsSync(cwd)) {
      return { ok: false, exitCode: null, error: `工作目录不存在：${cwd}` };
    }

    // Windows 的 cmd 默认用 GBK 输出，中文会变成乱码；统一切到 UTF-8。
    const command = process.platform === 'win32' ? `chcp 65001 >nul & ${task.command}` : task.command;

    const outcome = await spawnCommand({
      command,
      shell: true,
      cwd,
      env: task.env,
      signal: ctx.signal,
      onData: (stream, text) => ctx.emit(stream, text),
    });

    if (outcome.error) return { ok: false, exitCode: outcome.exitCode, error: outcome.error };
    if (ctx.signal?.aborted) return { ok: false, exitCode: outcome.exitCode, error: '任务已取消' };
    return {
      ok: outcome.exitCode === 0,
      exitCode: outcome.exitCode,
      error: outcome.exitCode === 0 ? undefined : `命令退出码 ${outcome.exitCode}`,
      signal: outcome.signal,
    };
  },
};

export function resolveWorkdir(requested, fallback, logger) {
  const base = expandUser(String(fallback || process.cwd()));
  if (!requested) return base;
  const resolved = resolve(base, expandUser(String(requested)));
  if (!existsSync(resolved)) logger?.warn?.('工作目录不存在，回退到默认目录', { requested, resolved });
  return resolved;
}

/** 展开 `~` 与 `%USERPROFILE%` 风格的路径。 */
export function expandUser(input) {
  if (!input) return input;
  const home = homedir();
  if (input === '~') return home;
  if (input.startsWith('~/') || input.startsWith('~\\')) return resolve(home, input.slice(2));
  return input;
}
