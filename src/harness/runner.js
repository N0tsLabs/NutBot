/**
 * 任务运行器：超时控制、输出批量上报、附件入库。
 *
 * 输出按 150ms / 32KB 聚合：既接近实时，又不会把 SSE 和磁盘打满。
 * 超时由这里统一处理（杀进程树 + timedOut），任务服务只负责状态流转。
 */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { getExecutor } from './executors/index.js';

const FLUSH_INTERVAL_MS = 150;
const FLUSH_BYTES = 32 * 1024;

/**
 * @param {any} task
 * @param {{ settings: any, state: any, blobs?: any, logger?: any, deviceId: string, signal?: AbortSignal, emit: (stream: string, text: string) => void }} options
 */
export async function runTask(task, options) {
  const { settings, state, blobs, logger, deviceId, emit, signal } = options;
  const executor = getExecutor(task.executor);
  const startedAt = Date.now();

  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });

  let timedOut = false;
  const timeoutMs = Math.max(1, Number(task.timeoutSec) || 900) * 1000;
  const timer = setTimeout(() => {
    timedOut = true;
    logger?.warn?.('任务超时，正在终止进程树', { task: task.id, timeoutMs });
    controller.abort();
  }, timeoutMs);
  timer.unref?.();

  const buffers = new Map();
  let flushTimer = null;

  function flush() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    for (const [stream, text] of buffers) {
      if (!text) continue;
      try {
        emit(stream, text);
      } catch (err) {
        logger?.warn?.('输出上报失败', { error: err.message });
      }
    }
    buffers.clear();
  }

  function push(stream, text) {
    buffers.set(stream, (buffers.get(stream) || '') + text);
    let total = 0;
    for (const value of buffers.values()) total += value.length;
    if (total >= FLUSH_BYTES) flush();
    else if (!flushTimer) {
      flushTimer = setTimeout(flush, FLUSH_INTERVAL_MS);
      flushTimer.unref?.();
    }
  }

  // 技能、人格、记忆都来自同步状态：换一台设备执行，提示词是一致的。
  const skill = task.skill ? state.skill(task.skill) : null;
  const ctx = {
    settings,
    state,
    logger,
    deviceId,
    workdir: settings.workdir || process.cwd(),
    persona: state.personaPrompt(),
    memoryContext: state.memory.prompt(1500),
    skillPrompt: skill
      ? `# 技能：${skill.name}\n${skill.description ? `${skill.description}\n` : ''}\n${skill.body}`
      : '',
    agentConfig: state.agentConfig(),
    signal: controller.signal,
    emit: push,
  };

  let outcome;
  try {
    outcome = await executor.execute(task, ctx);
  } catch (err) {
    outcome = { ok: false, exitCode: null, error: `执行器异常：${err.message}` };
    logger?.error?.('执行器抛出异常', { task: task.id, error: err.message });
  } finally {
    flush();
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onOuterAbort);
  }

  // 执行器声明的产物（例如构建好的包）直接进内容寻址仓，其它设备可按 sha 拉取。
  const artifacts = [];
  const declared = Array.isArray(outcome.blobs) ? outcome.blobs.slice(0, 16) : [];
  for (const item of declared) {
    if (!item?.path || !blobs) continue;
    try {
      const buffer = await readFile(item.path);
      const uploaded = await blobs.put(buffer);
      artifacts.push({ name: item.name || basename(item.path), sha: uploaded.sha, size: uploaded.size });
    } catch (err) {
      logger?.warn?.('附件入库失败', { path: item.path, error: err.message });
    }
  }

  return {
    ok: Boolean(outcome.ok) && !timedOut,
    timedOut,
    exitCode: Number.isInteger(outcome.exitCode) ? outcome.exitCode : null,
    error: timedOut ? `执行超过 ${Math.round(timeoutMs / 1000)} 秒，已被终止` : outcome.error,
    output: typeof outcome.output === 'string' ? outcome.output : undefined,
    blobs: artifacts,
    stats: { durationMs: Date.now() - startedAt, executor: task.executor },
  };
}
