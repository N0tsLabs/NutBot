/**
 * 本机任务服务。
 *
 * 任务只在「执行它的设备」上存在，不跨设备复制 —— 这样不会出现两边状态不一致。
 * 别的设备要在这里跑任务，走 `/peer/tasks` 代理；UI 的列表视图再把各设备的结果聚合起来。
 *
 * 状态机：
 *   queued --执行--> running --结果--> succeeded | failed | timeout
 *   awaiting_approval --approve--> queued
 *   queued/running/awaiting --cancel--> canceled
 *   策略拒绝 --> rejected（终态）
 */
import { EventEmitter } from 'node:events';
import { appendFileSync, chmodSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { badRequest, conflict, notFound, N0tsError } from '../core/errors.js';
import { randomId } from '../core/ids.js';
import { clampTimeout, compilePolicy, evaluatePolicy } from '../core/policy.js';
import { deriveSecretKeys, encryptJson, isEncrypted, openWithKeys } from '../core/secrets.js';

const TERMINAL = new Set(['succeeded', 'failed', 'canceled', 'timeout', 'rejected']);
const MAX_OUTPUT = 256 * 1024;
const OUTPUT_HEAD = 128 * 1024;
const PERSIST_DEBOUNCE_MS = 700;
const DEFAULT_CONCURRENCY = 3;

export const EXECUTORS = ['shell', 'agent', 'noop'];

export const TASK_STATUSES = [
  'queued',
  'awaiting_approval',
  'running',
  'succeeded',
  'failed',
  'canceled',
  'timeout',
  'rejected',
];

export class TaskService {
  /**
   * @param {{ file: string, settings: any, state: any, logger?: any, audit?: any, runTask: Function, maxConcurrent?: number }} options
   */
  constructor(options) {
    this.file = options.file;
    this.settings = options.settings;
    this.state = options.state;
    this.logger = options.logger;
    this.audit = options.audit;
    this.runTask = options.runTask;
    this.events = new EventEmitter();
    this.maxConcurrent = Number(options.maxConcurrent) || DEFAULT_CONCURRENCY;
    this.keys = deriveSecretKeys(this.settings || {});
    this.needsEncryption = false;

    /** @type {Map<string, any>} */
    this.tasks = new Map();
    /** @type {string[]} */
    this.queue = [];
    /** @type {Map<string, AbortController>} */
    this.running = new Map();
    /** @type {Map<string, NodeJS.Timeout>} */
    this.dirty = new Map();
    this.persistBytes = 0;
    this.timer = null;
    this.load();
  }

  load() {
    if (!existsSync(this.file)) return this;
    const raw = readFileSync(this.file, 'utf8');
    let corrupt = 0;
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line);
        if (!isEncrypted(parsed) && this.keys.length) this.needsEncryption = true;
        const record = openWithKeys(parsed, this.keys);
        if (record?.type === 'task' && record.task?.id) this.tasks.set(record.task.id, record.task);
      } catch (err) {
        if (err.code === 'vault_key_missing') {
          throw new N0tsError(`任务历史已加密，但本机没有可用的解密密钥：${this.file}`, {
            code: 'vault_key_missing',
            status: 500,
          });
        }
        corrupt += 1;
      }
    }
    if (this.needsEncryption) this.compact();
    // 进程重启后不可能还有任务在跑。
    for (const task of this.tasks.values()) {
      if (task.status === 'running' || task.status === 'queued') {
        task.status = task.status === 'running' ? 'failed' : 'canceled';
        task.error = task.error || '应用退出，任务被中断';
        task.finishedAt = task.finishedAt || new Date().toISOString();
        this.addEvent(task, 'interrupted', { reason: 'app_restart' });
      }
    }
    if (corrupt) this.logger?.warn?.('任务日志存在损坏行', { corrupt });
    return this;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.sweep(), 5000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const controller of this.running.values()) {
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
    }
    for (const timer of this.dirty.values()) clearTimeout(timer);
    this.dirty.clear();
    for (const task of this.tasks.values()) this.flush(task);
  }

  /**
   * @param {{ executor?: string, command?: string, prompt?: string, cwd?: string, timeoutSec?: number, title?: string, skill?: string, env?: Record<string,string>, approval?: boolean, deviceId?: string, scheduleId?: string }} input
   * @param {string} actor
   */
  create(input, actor = 'local') {
    const executor = String(input.executor || 'shell');
    if (!EXECUTORS.includes(executor)) {
      throw badRequest(`未知执行器：${executor}（本机支持 ${EXECUTORS.join(' / ')}）`);
    }
    const command = typeof input.command === 'string' ? input.command.trim() : '';
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
    if (executor === 'shell' && !command) throw badRequest('shell 任务需要 command');
    if (executor === 'agent' && !command && !prompt) throw badRequest('agent 任务需要 prompt');

    const policy = compilePolicy(this.state.policy());
    const decision = evaluatePolicy(policy, { executor, command: command || prompt });
    const now = new Date().toISOString();

    const task = {
      id: randomId('task', 10),
      title: String(input.title || command || prompt || '未命名任务').slice(0, 80),
      executor,
      command,
      prompt,
      cwd: typeof input.cwd === 'string' ? input.cwd : '',
      skill: typeof input.skill === 'string' ? input.skill : '',
      env: input.env && typeof input.env === 'object' ? sanitizeEnv(input.env) : null,
      deviceId: this.settings.device.id,
      deviceName: this.settings.device.name,
      timeoutSec: clampTimeout(policy, input.timeoutSec, 900),
      status: 'queued',
      policy: decision.decision,
      policyReason: decision.reason,
      policyRule: decision.rule || '',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      startedAt: null,
      finishedAt: null,
      exitCode: null,
      output: '',
      outputTruncated: false,
      error: null,
      cancelRequested: false,
      approvalBy: null,
      blobs: [],
      scheduleId: input.scheduleId || '',
      eventSeq: 0,
      events: [],
    };

    this.tasks.set(task.id, task);
    this.addEvent(task, 'created', { executor, policy: decision.decision });

    if (decision.decision === 'deny') {
      task.status = 'rejected';
      task.error = decision.reason;
      task.finishedAt = now;
      this.addEvent(task, 'rejected', { reason: decision.reason });
    } else if (decision.decision === 'ask' || input.approval === true) {
      task.status = 'awaiting_approval';
      this.addEvent(task, 'awaiting_approval', { reason: decision.reason });
    }

    this.audit?.append({
      actor,
      action: 'task.create',
      target: task.id,
      ok: task.status !== 'rejected',
      detail: { executor, policy: decision.decision, reason: decision.reason },
    });

    this.flush(task);
    this.emit(task);
    if (task.status === 'queued') {
      this.queue.push(task.id);
      this.pump();
    }
    return this.publicView(task);
  }

  pump() {
    while (this.running.size < this.maxConcurrent && this.queue.length) {
      const id = this.queue.shift();
      const task = this.tasks.get(id);
      if (!task || task.status !== 'queued') continue;
      void this.execute(task);
    }
  }

  async execute(task) {
    const controller = new AbortController();
    this.running.set(task.id, controller);
    const now = new Date().toISOString();
    task.status = 'running';
    task.startedAt = now;
    task.updatedAt = now;
    this.addEvent(task, 'started', { device: task.deviceId });
    this.emit(task);
    this.touch(task);

    let result;
    try {
      result = await this.runTask(task, {
        settings: this.settings,
        state: this.state,
        logger: this.logger,
        deviceId: task.deviceId,
        signal: controller.signal,
        emit: (stream, text) => this.appendOutput(task, stream, text),
      });
    } catch (err) {
      result = { ok: false, exitCode: null, error: `执行异常：${err.message}` };
    } finally {
      this.running.delete(task.id);
    }

    const finishedAt = new Date().toISOString();
    task.exitCode = Number.isInteger(result.exitCode) ? result.exitCode : null;
    task.updatedAt = finishedAt;
    task.finishedAt = finishedAt;
    if (result.blobs?.length) task.blobs = result.blobs;
    if (result.stats) task.stats = result.stats;

    // 用户手动取消过：保留 canceled，不覆盖。
    if (task.cancelRequested || task.status === 'canceled') {
      this.addEvent(task, 'late_result', { ok: Boolean(result.ok) });
      this.flush(task);
      this.emit(task);
      this.pump();
      return;
    }

    if (result.timedOut) {
      task.status = 'timeout';
      task.error = result.error || `执行超过 ${task.timeoutSec} 秒`;
    } else if (result.ok) {
      task.status = 'succeeded';
      task.error = null;
    } else {
      task.status = 'failed';
      task.error = String(result.error || `退出码 ${task.exitCode}`).slice(0, 2000);
    }

    this.addEvent(task, 'finished', { status: task.status, exitCode: task.exitCode });
    this.audit?.append({
      actor: `device:${task.deviceId}`,
      action: 'task.result',
      target: task.id,
      ok: task.status === 'succeeded',
      detail: { status: task.status, exitCode: task.exitCode },
    });
    this.flush(task);
    this.emit(task);
    this.logger?.info?.('任务结束', { task: task.id, status: task.status, exitCode: task.exitCode });
    this.pump();
  }

  get(id) {
    const task = this.tasks.get(id);
    if (!task) throw notFound(`任务不存在：${id}`);
    return task;
  }

  list(query = {}) {
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 500);
    let items = [...this.tasks.values()];
    if (query.status) items = items.filter((task) => task.status === query.status);
    if (query.executor) items = items.filter((task) => task.executor === query.executor);
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return items.slice(0, limit).map((task) => this.summaryView(task));
  }

  publicView(task, eventLimit = 80) {
    return {
      ...task,
      env: undefined,
      hasEnv: Boolean(task.env),
      events: task.events.slice(-eventLimit),
      eventCount: task.events.length,
    };
  }

  summaryView(task) {
    return {
      id: task.id,
      title: task.title,
      executor: task.executor,
      status: task.status,
      deviceId: task.deviceId,
      deviceName: task.deviceName,
      createdAt: task.createdAt,
      finishedAt: task.finishedAt,
      exitCode: task.exitCode,
      error: task.error,
      policy: task.policy,
      scheduleId: task.scheduleId,
      blobs: task.blobs,
      outputBytes: task.output.length,
    };
  }

  approve(id, actor = 'local') {
    const task = this.get(id);
    if (task.status !== 'awaiting_approval') throw conflict(`任务当前状态是 ${task.status}，不能批准`);
    task.approvalBy = actor;
    task.status = 'queued';
    task.updatedAt = new Date().toISOString();
    this.addEvent(task, 'approved', { by: actor });
    this.audit?.append({ actor, action: 'task.approve', target: task.id });
    this.flush(task);
    this.emit(task);
    this.queue.push(task.id);
    this.pump();
    return this.publicView(task);
  }

  reject(id, actor = 'local', reason = '') {
    const task = this.get(id);
    if (task.status !== 'awaiting_approval') throw conflict(`任务当前状态是 ${task.status}，不能拒绝`);
    task.status = 'rejected';
    task.error = reason || '已被人工拒绝';
    task.finishedAt = new Date().toISOString();
    this.addEvent(task, 'rejected', { by: actor, reason });
    this.audit?.append({ actor, action: 'task.reject', target: task.id, detail: { reason } });
    this.flush(task);
    this.emit(task);
    return this.publicView(task);
  }

  cancel(id, actor = 'local') {
    const task = this.get(id);
    if (TERMINAL.has(task.status)) throw conflict(`任务已结束（${task.status}），无法取消`);
    const now = new Date().toISOString();
    task.cancelRequested = true;
    task.status = 'canceled';
    task.finishedAt = now;
    task.updatedAt = now;
    this.addEvent(task, 'cancel', { by: actor });

    const controller = this.running.get(id);
    if (controller) {
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
    } else {
      this.queue = this.queue.filter((queued) => queued !== id);
    }
    this.audit?.append({ actor, action: 'task.cancel', target: task.id });
    this.flush(task);
    this.emit(task);
    return this.publicView(task);
  }

  appendOutput(task, stream, text) {
    const chunk = String(text || '');
    if (!chunk) return;
    task.output += chunk;
    if (task.output.length > MAX_OUTPUT) {
      task.output = `${task.output.slice(0, OUTPUT_HEAD)}\n…[输出过长，中间部分已截断]…\n${task.output.slice(-OUTPUT_HEAD)}`;
      task.outputTruncated = true;
    }
    task.updatedAt = new Date().toISOString();
    this.events.emit('task.output', { taskId: task.id, stream, text: chunk });
    this.touch(task);
  }

  addEvent(task, type, data = {}) {
    task.eventSeq = (task.eventSeq || 0) + 1;
    task.events.push({ seq: task.eventSeq, at: new Date().toISOString(), type, ...data });
    const limit = 400;
    if (task.events.length > limit) task.events.splice(0, task.events.length - limit);
  }

  emit(task) {
    this.events.emit('task.updated', this.summaryView(task));
  }

  touch(task) {
    if (this.dirty.has(task.id)) return;
    const timer = setTimeout(() => {
      this.dirty.delete(task.id);
      this.flush(task);
    }, PERSIST_DEBOUNCE_MS);
    timer.unref?.();
    this.dirty.set(task.id, timer);
  }

  flush(task) {
    const pending = this.dirty.get(task.id);
    if (pending) {
      clearTimeout(pending);
      this.dirty.delete(task.id);
    }
    const record = { type: 'task', at: new Date().toISOString(), task };
    const encoded = this.keys.length ? encryptJson(record, this.keys[0]) : record;
    const line = `${JSON.stringify(encoded)}\n`;
    try {
      appendFileSync(this.file, line, { encoding: 'utf8', mode: 0o600 });
      try { chmodSync(this.file, 0o600); } catch { /* ignore */ }
      this.persistBytes += Buffer.byteLength(line);
      if (this.persistBytes > 32 * 1024 * 1024) this.compact();
    } catch (err) {
      this.logger?.warn?.('任务持久化失败', { error: err.message });
    }
  }

  compact() {
    const lines = [...this.tasks.values()].map((task) => {
      const record = { type: 'task', at: new Date().toISOString(), task };
      return JSON.stringify(this.keys.length ? encryptJson(record, this.keys[0]) : record);
    });
    writeFileSync(this.file, lines.length ? `${lines.join('\n')}\n` : '', { encoding: 'utf8', mode: 0o600 });
    this.persistBytes = existsSync(this.file) ? statSync(this.file).size : 0;
    this.needsEncryption = false;
  }

  refreshSecretKeys(settings) {
    this.keys = deriveSecretKeys(settings || this.settings || {});
    try { this.compact(); } catch { /* 下次写盘再迁移 */ }
  }

  sweep() {
    const now = Date.now();
    for (const task of this.tasks.values()) {
      if (task.status !== 'running' || !task.startedAt) continue;
      const limit = (task.timeoutSec + 60) * 1000;
      if (now - Date.parse(task.startedAt) <= limit) continue;
      const controller = this.running.get(task.id);
      try {
        controller?.abort();
      } catch {
        /* ignore */
      }
      task.status = 'timeout';
      task.error = `执行超过 ${task.timeoutSec} 秒，被强制终止`;
      task.finishedAt = new Date().toISOString();
      this.addEvent(task, 'timeout', { timeoutSec: task.timeoutSec });
      this.audit?.append({ actor: 'local', action: 'task.timeout', target: task.id, ok: false });
      this.flush(task);
      this.emit(task);
    }
  }

  stats() {
    const counts = Object.fromEntries(TASK_STATUSES.map((status) => [status, 0]));
    for (const task of this.tasks.values()) counts[task.status] = (counts[task.status] || 0) + 1;
    return { total: this.tasks.size, counts, running: this.running.size, queued: this.queue.length };
  }
}

export function isTerminal(status) {
  return TERMINAL.has(status);
}

function sanitizeEnv(env) {
  const out = {};
  for (const [key, value] of Object.entries(env).slice(0, 32)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    out[key] = String(value).slice(0, 4096);
  }
  return out;
}
