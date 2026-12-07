/**
 * 模型请求的实时观测。
 *
 * 这里只记录「进程内正在发生的模型调用」，用于模型页展示当前请求；
 * 不预设并发上限，也不在这里主动拒绝请求。供应商返回 429/并发错误时，
 * 记录最近一次限流，交给调用方退避/排队。
 *
 * 多设备模式下，每台设备各自记录本机请求；后续可在服务器做租约聚合。
 */
import { randomId } from '../core/ids.js';

export class ModelRequestTracker {
  /** @param {{ logger?: any }} [options] */
  constructor(options = {}) {
    this.logger = options.logger;
    this.active = new Map();
    this.limits = new Map();
  }

  start(key, meta = {}) {
    if (!key) return '';
    const id = randomId('req', 8);
    const startedAt = Date.now();
    this.active.set(id, {
      id,
      key,
      startedAt,
      employee: String(meta.employee || '').slice(0, 40),
      task: String(meta.task || '').slice(0, 60),
      title: String(meta.title || '').slice(0, 80),
    });
    return id;
  }

  end(id) {
    if (id) this.active.delete(id);
  }

  markLimit(key, error = '') {
    if (!key) return;
    const previous = this.limits.get(key);
    const count = Math.min(6, (previous?.count || 0) + 1);
    const cooldownMs = Math.min(30_000, 1500 * (2 ** count));
    this.limits.set(key, {
      at: Date.now(),
      count,
      cooldownUntil: Date.now() + cooldownMs,
      error: String(error || '').slice(0, 240),
    });
  }

  /** 同一个模型触发限流后，后续调用先等退避窗口；取消时立刻结束等待。 */
  async wait(key, signal) {
    const limit = this.limits.get(key);
    const until = Number(limit?.cooldownUntil) || 0;
    const delay = Math.max(0, until - Date.now());
    if (!delay) return;
    await new Promise((resolve, reject) => {
      let done = false;
      const cleanup = () => signal?.removeEventListener('abort', onAbort);
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        resolve();
      };
      const onAbort = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        reject(Object.assign(new Error('模型等待已取消'), { code: 'chat_aborted', status: 499 }));
      };
      const timer = setTimeout(finish, Math.min(delay, 30_000));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  snapshot() {
    const now = Date.now();
    const byModel = {};
    for (const model of this.limits.keys()) {
      byModel[model] = { active: [], lastLimitAt: null, lastLimitError: '', cooldownMs: 0 };
    }
    for (const request of this.active.values()) {
      const item = byModel[request.key] || { active: [], lastLimitAt: null, lastLimitError: '', cooldownMs: 0 };
      item.active.push({
        id: request.id,
        employee: request.employee,
        task: request.task,
        title: request.title,
        startedAt: request.startedAt,
        elapsedMs: Math.max(0, now - request.startedAt),
      });
      byModel[request.key] = item;
    }
    for (const [key, limit] of this.limits.entries()) {
      const item = byModel[key] || { active: [], lastLimitAt: null, lastLimitError: '' };
      item.lastLimitAt = new Date(limit.at).toISOString();
      item.lastLimitError = limit.error;
      item.cooldownMs = Math.max(0, (Number(limit.cooldownUntil) || 0) - now);
      byModel[key] = item;
    }
    return {
      scope: 'local',
      updatedAt: new Date().toISOString(),
      models: byModel,
      active: [...this.active.values()].map((request) => ({
        ...request,
        elapsedMs: Math.max(0, now - request.startedAt),
      })),
    };
  }
}
