/**
 * agent 执行器：把任务交给这台机器上已有的 agent CLI（Claude Code / Codex / DSH …）。
 *
 * 核心取舍：**不重写 agent loop**。推理、工具调用、上下文压缩交给成熟 CLI；
 * Harness 负责「在哪台机器跑、用什么人格、记忆是什么、结果怎么留痕」。
 *
 * 接新 agent 不需要改代码，只在 Harness 设置里加一条命令模板（会自动同步到所有设备）：
 *   "my-cli": ["/usr/local/bin/my-agent", "--task", "{prompt}", "--cwd", "{cwd}"]
 */
import { spawnCommand } from './process.js';
import { resolveWorkdir } from './shell.js';

const FALLBACK_PROFILES = {
  claude: ['claude', '-p', '{prompt}'],
  codex: ['codex', 'exec', '{prompt}'],
  dsh: ['dsh', 'run', '{prompt}'],
};

export const agentExecutor = {
  name: 'agent',

  async execute(task, ctx) {
    const agentConfig = ctx.agentConfig || {};
    const profiles = { ...FALLBACK_PROFILES, ...(agentConfig.profiles || {}) };
    const profileName = task.profile || agentConfig.defaultProfile || 'claude';
    const template = profiles[profileName];
    if (!template || !template.length) {
      return {
        ok: false,
        exitCode: null,
        error: `未配置 agent profile「${profileName}」，请在 Harness 设置里添加命令模板`,
      };
    }

    const cwd = resolveWorkdir(task.cwd, ctx.workdir, ctx.logger);
    const prompt = composePrompt(task, ctx);
    const [file, ...rest] = template;
    const args = rest.map((arg) =>
      arg.replaceAll('{prompt}', prompt).replaceAll('{cwd}', cwd).replaceAll('{skill}', ctx.skillPrompt || ''),
    );

    ctx.logger?.info?.('启动 agent', { profile: profileName, cwd, promptChars: prompt.length });
    ctx.emit('stdout', `[n0ts] 使用 profile「${profileName}」在 ${cwd} 执行\n`);

    const outcome = await spawnCommand({
      command: file,
      args,
      shell: false,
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
      error: outcome.exitCode === 0 ? undefined : `agent 退出码 ${outcome.exitCode}`,
    };
  },
};

function composePrompt(task, ctx) {
  const parts = [];
  if (ctx.persona) parts.push(ctx.persona);
  if (ctx.memoryContext) parts.push(`# 长期记忆（随 Harness 同步）\n${ctx.memoryContext}`);
  if (ctx.skillPrompt) parts.push(ctx.skillPrompt);
  parts.push(task.prompt || task.command || '');
  return parts.join('\n\n---\n\n').slice(0, 40_000);
}
