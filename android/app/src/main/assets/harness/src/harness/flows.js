/**
 * 可复用的流程：定义 + 运行实例（run）。
 *
 * 定位（v1）：流程是「可命名、可复用、可见进度」的步骤模板，不是 DAG / 工作流引擎。
 *
 * 存储分成两类：
 *  - 定义 flow/<id> {@link normalizeFlow} —— 共享状态（随 op log 同步，所有设备同一份）；
 *  - 实例 flow-run/<runId> —— 本机状态（ADR-3 的延伸）：运行进度只属于执行它的设备，
 *    与任务一样按设备聚合展示，不跨设备复制。跑过的每一步都留痕，可以重跑单步。
 *
 * 每一步有三种执行方式：
 *  - agent  ：在本会话里开一轮模型（带上该步的 instructions 和流程上下文）；
 *  - task   ：新建一个任务会话去做；
 *  - manual ：只等用户按「完成这一步」。
 *
 * 进度百分比 = 已完成步骤 / 总步骤数（取消、失败不算完成）；当前步骤另标「进行中」。
 */
import { EventEmitter } from 'node:events';
import { randomId } from '../core/ids.js';
import { N0tsError, badRequest, conflict, notFound } from '../core/errors.js';

const FLOW_PREFIX = 'flow/';
const RUN_PREFIX = 'flow-run/';
const NAME_PATTERN = /^[A-Za-z0-9._-]{1,48}$/;
const STEP_KINDS = ['agent', 'task', 'manual'];
const ACTIVE_RUN_STATES = ['running', 'awaiting_task'];
const TERMINAL_RUN_STATES = ['done', 'failed', 'cancelled'];
const MAX_STEPS = 20;
const MAX_RUNS = 100;
const MAX_HISTORY = 50;

/** 单步状态机：pending → in_progress → done | failed；cancel 可随时置 cancelled。 */
export const STEP_STATUSES = ['pending', 'in_progress', 'done', 'failed', 'skipped', 'cancelled'];
export const RUN_STATUSES = ['running', 'awaiting_task', 'done', 'failed', 'cancelled'];

function cleanId(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9._-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}

export function normalizeFlowStep(step = {}, index = 0) {
  const id = cleanId(step.id) || `step-${index + 1}`;
  const kind = STEP_KINDS.includes(step.kind) ? step.kind : 'agent';
  return {
    id,
    title: String(step.title || '').trim().slice(0, 60) || `步骤 ${index + 1}`,
    kind,
    instructions: String(step.instructions || step.description || '').slice(0, 2000),
    // 只在 task 步骤使用；员工和引擎不传就用默认。
    employee: String(step.employee || '').slice(0, 60),
    device: String(step.device || '').slice(0, 120),
    worker: String(step.worker || step.engine || '').slice(0, 40),
    timeoutSec: Number(step.timeoutSec) > 0 ? Math.min(3600, Number(step.timeoutSec)) : 0,
  };
}

export function normalizeFlowSteps(steps = []) {
  const raw = Array.isArray(steps) ? steps.slice(0, MAX_STEPS) : [];
  const out = [];
  const seen = new Set();
  for (let index = 0; index < raw.length; index += 1) {
    const step = normalizeFlowStep(raw[index] && typeof raw[index] === 'object' ? raw[index] : { title: String(raw[index] || '') }, index);
    let id = step.id;
    while (seen.has(id)) id = `${step.id}-${index + 1}`;
    seen.add(id);
    out.push({ ...step, id });
  }
  return out;
}

export function normalizeFlow(value, id = '') {
  const raw = value && typeof value === 'object' ? value : {};
  const steps = normalizeFlowSteps(raw.steps);
  const params = Array.isArray(raw.params)
    ? raw.params
      .map((item) => {
        if (typeof item === 'string') return { name: item.trim().slice(0, 40), description: '', required: false };
        if (!item || typeof item !== 'object') return null;
        const name = String(item.name || '').trim().slice(0, 40);
        if (!name) return null;
        return {
          name,
          description: String(item.description || '').slice(0, 200),
          required: item.required === true,
        };
      })
      .filter(Boolean)
      .slice(0, 10)
    : [];
  return {
    id: String(raw.id || id || '').slice(0, 48),
    name: String(raw.name || '').trim().slice(0, 60) || '未命名流程',
    description: String(raw.description || '').slice(0, 400),
    steps,
    params,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
    createdBy: String(raw.createdBy || '').slice(0, 60),
  };
}

function normalizeStepState(value = {}) {
  return {
    id: String(value.id || ''),
    title: String(value.title || '').slice(0, 60),
    kind: STEP_KINDS.includes(value.kind) ? value.kind : 'agent',
    instructions: String(value.instructions || '').slice(0, 2000),
    status: STEP_STATUSES.includes(value.status) ? value.status : 'pending',
    startedAt: value.startedAt || null,
    endedAt: value.endedAt || null,
    taskId: String(value.taskId || ''),
    taskTitle: String(value.taskTitle || '').slice(0, 60),
    taskStatus: String(value.taskStatus || ''),
    error: String(value.error || '').slice(0, 500),
    result: String(value.result || '').slice(0, 1000),
    attempts: Number(value.attempts) || 0,
  };
}

function normalizeRun(value = {}) {
  const steps = (Array.isArray(value.steps) ? value.steps : []).map(normalizeStepState);
  const total = steps.length;
  const counts = { pending: 0, in_progress: 0, done: 0, failed: 0, skipped: 0, cancelled: 0 };
  for (const step of steps) counts[step.status] = (counts[step.status] || 0) + 1;
  const finished = counts.done + counts.skipped;
  const percent = total ? Math.round((finished / total) * 100) : 0;
  return {
    id: String(value.id || ''),
    flowId: String(value.flowId || ''),
    flowName: String(value.flowName || '').slice(0, 60),
    params: value.params && typeof value.params === 'object' ? value.params : {},
    status: RUN_STATUSES.includes(value.status) ? value.status : 'running',
    steps,
    total,
    completed: finished,
    percent,
    counts,
    currentStepId: String(value.currentStepId || ''),
    currentStepIndex: Number.isFinite(value.currentStepIndex) ? value.currentStepIndex : -1,
    sessionId: String(value.sessionId || 'main'),
    deviceId: String(value.deviceId || ''),
    deviceName: String(value.deviceName || '').slice(0, 60),
    error: String(value.error || '').slice(0, 500),
    createdAt: value.createdAt || new Date().toISOString(),
    updatedAt: value.updatedAt || new Date().toISOString(),
    finishedAt: value.finishedAt || null,
    history: (Array.isArray(value.history) ? value.history : []).slice(-MAX_HISTORY).map((item) => ({
      at: item.at || '',
      type: String(item.type || ''),
      stepId: String(item.stepId || ''),
      text: String(item.text || '').slice(0, 300),
    })),
  };
}

export class FlowService {
  constructor(options = {}) {
    this.core = options.core;
    this.logger = options.logger || null;
    this.events = new EventEmitter();
    /** 本机正在推进的 run：runId -> 运行上下文（abort、timer）。 */
    this.active = new Map();
    /** 进程退出时把进行中的 run 标成中断（只做一次）。 */
    this.booted = false;
  }

  /* ------------------------------ 定义 ------------------------------ */

  listFlows() {
    return this.core.state.memory
      .list({ prefix: FLOW_PREFIX, limit: 500 })
      .map((entry) => normalizeFlow(entry.value, entry.key.slice(FLOW_PREFIX.length)))
      .filter((flow) => flow.id)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN'));
  }

  getFlow(id) {
    const flowId = cleanId(id);
    if (!flowId) return null;
    const value = this.core.state.get(`${FLOW_PREFIX}${flowId}`, null);
    if (!value || typeof value !== 'object') return null;
    return normalizeFlow({ ...value, id: flowId }, flowId);
  }

  resolveFlow(ref) {
    const query = String(ref || '').trim();
    if (!query) return null;
    const byId = this.getFlow(query);
    if (byId) return byId;
    const lower = query.toLowerCase();
    return this.listFlows().find((flow) => flow.name.toLowerCase() === lower)
      || this.listFlows().find((flow) => flow.name.toLowerCase().includes(lower))
      || null;
  }

  saveFlow(input = {}, actor = 'local') {
    if (!input || typeof input !== 'object') throw badRequest('流程定义无效');
    const body = /** @type {any} */ (input || {});
    let id = cleanId(body.id);
    if (!id) id = cleanId(body.name) || randomId('flow', 6);
    if (!NAME_PATTERN.test(id)) throw badRequest('流程 id 只允许字母、数字、. _ -，最长 48 位');
    const existing = this.getFlow(id);
    const steps = normalizeFlowSteps(body.steps);
    if (!steps.length) throw badRequest('流程至少要有 1 个步骤');
    const flow = normalizeFlow({
      ...(existing || {}),
      ...body,
      id,
      name: String(body.name ?? existing?.name ?? '').trim() || id,
      steps,
      params: body.params !== undefined ? body.params : (existing?.params || []),
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: existing?.createdBy || actor,
    }, id);
    this.core.state.set(`${FLOW_PREFIX}${flow.id}`, flow);
    this.core.kick?.();
    this.core.audit?.append({ actor, action: 'flow.save', target: flow.id, detail: { steps: flow.steps.length } });
    this.emit({ type: 'flow.updated', flowId: flow.id });
    return flow;
  }

  removeFlow(id, actor = 'local') {
    const flow = this.getFlow(id);
    if (!flow) throw notFound(`流程不存在：${id}`);
    this.core.state.remove(`${FLOW_PREFIX}${flow.id}`);
    this.core.kick?.();
    this.core.audit?.append({ actor, action: 'flow.delete', target: flow.id });
    this.emit({ type: 'flow.updated', flowId: flow.id, deleted: true });
    return true;
  }

  /* ------------------------------ 运行实例 ------------------------------ */

  listRuns(query = {}) {
    const limit = Math.min(Math.max(Number(query.limit) || 30, 1), MAX_RUNS);
    let runs = this.core.state.memory
      .list({ prefix: RUN_PREFIX, limit: MAX_RUNS })
      .map((entry) => normalizeRun(entry.value))
      .filter((run) => run.id);
    const deviceId = String(query.deviceId || '');
    if (deviceId && deviceId !== this.core.deviceId) runs = [];
    if (query.active === true || query.active === 'true') runs = runs.filter((run) => !TERMINAL_RUN_STATES.includes(run.status));
    if (query.flowId) runs = runs.filter((run) => run.flowId === String(query.flowId));
    runs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return runs.slice(0, limit);
  }

  activeRuns() {
    return this.listRuns({ limit: MAX_RUNS }).filter((run) => !TERMINAL_RUN_STATES.includes(run.status));
  }

  getRun(id) {
    const value = this.core.state.get(`${RUN_PREFIX}${id}`, null);
    if (!value || typeof value !== 'object') throw notFound(`流程实例不存在：${id}`);
    return normalizeRun(value);
  }

  saveRun(run) {
    const next = normalizeRun({ ...run, updatedAt: new Date().toISOString() });
    this.core.state.set(`${RUN_PREFIX}${next.id}`, next);
    this.pruneRuns();
    this.emit({ type: 'run.updated', runId: next.id, run: next });
    return next;
  }

  /** 历史实例保留最近 MAX_RUNS 个（已结束的最先淘汰）。 */
  pruneRuns() {
    const all = this.core.state.memory
      .list({ prefix: RUN_PREFIX, limit: MAX_RUNS + 20 })
      .map((entry) => normalizeRun(entry.value))
      .filter((run) => run.id);
    if (all.length <= MAX_RUNS) return;
    const removable = all
      .filter((run) => TERMINAL_RUN_STATES.includes(run.status))
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    let remove = all.length - MAX_RUNS;
    for (const run of removable) {
      if (remove <= 0) break;
      this.core.state.remove(`${RUN_PREFIX}${run.id}`);
      remove -= 1;
    }
  }

  pushHistory(run, type, text = '', stepId = '') {
    run.history = [...(run.history || []), { at: new Date().toISOString(), type, stepId, text: String(text).slice(0, 300) }].slice(-MAX_HISTORY);
  }

  refreshProgress(run) {
    const total = run.steps.length;
    const counts = { pending: 0, in_progress: 0, done: 0, failed: 0, skipped: 0, cancelled: 0 };
    for (const step of run.steps) counts[step.status] = (counts[step.status] || 0) + 1;
    const completed = counts.done + counts.skipped;
    run.total = total;
    run.completed = completed;
    run.counts = counts;
    run.percent = total ? Math.round((completed / total) * 100) : 0;
    const index = run.steps.findIndex((step) => step.id === run.currentStepId);
    run.currentStepIndex = index;
    if (index < 0 && !TERMINAL_RUN_STATES.includes(run.status)) {
      const next = run.steps.findIndex((step) => ['pending', 'in_progress'].includes(step.status));
      run.currentStepId = next >= 0 ? run.steps[next].id : '';
      run.currentStepIndex = next;
    }
    return run;
  }

  validateParams(flow, params = {}) {
    const input = params && typeof params === 'object' ? params : {};
    for (const param of flow.params || []) {
      if (param.required && !String(input[param.name] ?? '').trim()) {
        throw badRequest(`流程参数「${param.name}」必填`);
      }
    }
    const out = {};
    for (const [key, value] of Object.entries(input)) {
      if (!/^[A-Za-z0-9_.-]{1,40}$/.test(key)) continue;
      out[key] = String(value ?? '').trim().slice(0, 500);
    }
    return out;
  }

  /**
   * 启动一次流程。
   * @param {{ flowId?: string, name?: string, params?: Record<string,string>, sessionId?: string, actor?: string, source?: string }} input
   */
  async start(input = {}) {
    const flow = input.flowId ? this.resolveFlow(input.flowId) : null;
    if (!flow) throw notFound(`流程不存在：${input.flowId || ''}`);
    if (!flow.steps.length) throw badRequest('流程没有步骤');
    const params = this.validateParams(flow, input.params);
    const now = new Date().toISOString();
    const run = normalizeRun({
      id: randomId('run', 8),
      flowId: flow.id,
      flowName: flow.name,
      params,
      status: 'running',
      steps: flow.steps.map((step) => ({
        ...step,
        status: 'pending',
        startedAt: null,
        endedAt: null,
        taskId: '',
        taskTitle: '',
        taskStatus: '',
        error: '',
        result: '',
        attempts: 0,
      })),
      currentStepId: flow.steps[0].id,
      sessionId: String(input.sessionId || 'main'),
      deviceId: this.core.deviceId,
      deviceName: this.core.settings?.device?.name || '本机',
      createdAt: now,
      updatedAt: now,
      history: [],
    });
    this.pushHistory(run, 'started', `开始流程「${flow.name}」${Object.keys(params).length ? `（${Object.entries(params).map(([k, v]) => `${k}=${v}`).join('，')}）` : ''}`);
    this.refreshProgress(run);
    this.saveRun(run);
    this.core.audit?.append({
      actor: input.actor || 'local',
      action: 'flow.run.start',
      target: run.id,
      detail: { flowId: flow.id, source: input.source || 'manual' },
    });
    this.events.emit('flow.started', run);
    await this.advance(run.id);
    return this.getRun(run.id);
  }

  /** 推进流程：依次执行 pending 步骤，直到全部结束、失败、手动步骤停下，或生成任务后等待。 */
  async advance(runId) {
    let run = this.getRun(runId);
    if (TERMINAL_RUN_STATES.includes(run.status)) return run;
    // 进入推进时重新挂一个干净的 abort 上下文（上次推进/取消的 abort 是终态）。
    this.active.set(runId, { abort: new AbortController(), advancing: false });

    for (;;) {
      const ctx = this.active.get(runId);
      if (ctx?.advancing) return this.getRun(runId);
      run = this.getRun(runId);
      if (TERMINAL_RUN_STATES.includes(run.status)) return run;
      // 运行中的步骤（异步在跑）：不重复推进。
      const running = run.steps.find((step) => step.status === 'in_progress');
      if (running) {
        run.status = 'running';
        run.currentStepId = running.id;
        this.refreshProgress(run);
        return this.saveRun(run);
      }
      const next = run.steps.find((step) => step.status === 'pending');
      if (!next) {
        const failed = run.steps.some((step) => step.status === 'failed');
        run.status = failed ? 'failed' : 'done';
        run.currentStepId = '';
        run.finishedAt = new Date().toISOString();
        run.error = failed ? (run.error || run.steps.find((step) => step.status === 'failed')?.error || '有步骤失败') : '';
        this.refreshProgress(run);
        this.pushHistory(run, run.status, run.status === 'done' ? '流程完成' : '流程结束（有步骤失败）');
        run = this.saveRun(run);
        this.finishRun(run);
        return run;
      }
      run.currentStepId = next.id;
      this.refreshProgress(run);
      run = this.saveRun(run);
      const outcome = await this.runStep(runId, next.id);
      run = this.getRun(runId);
      if (TERMINAL_RUN_STATES.includes(run.status)) return run;
      if (run.status === 'awaiting_task') return run;
      if (outcome === 'pause') return run;
      if (outcome === 'failed' || outcome === 'stop') {
        // 步骤失败后流程停在失败终态，等用户重跑这一步（不自动跳过失败步骤）。
        if (outcome === 'failed' && run.status !== 'failed') {
          run.status = 'failed';
          run.finishedAt = new Date().toISOString();
          run.error = run.error || run.steps.find((step) => step.status === 'failed')?.error || '有步骤失败';
          this.refreshProgress(run);
          this.pushHistory(run, 'failed', '流程停在失败的步骤，等待重跑或取消');
          run = this.saveRun(run);
          this.finishRun(run);
        }
        return run;
      }
      if (this.active.get(runId)?.advancing) return run;
    }
  }

  async runStep(runId, stepId) {
    const run = this.getRun(runId);
    const step = run.steps.find((item) => item.id === stepId);
    if (!step) throw notFound(`步骤不存在：${stepId}`);
    const ctx = this.active.get(runId) || { abort: new AbortController(), advancing: false };
    this.active.set(runId, ctx);
    step.status = 'in_progress';
    step.startedAt = new Date().toISOString();
    step.endedAt = null;
    step.error = '';
    step.result = '';
    step.attempts = (step.attempts || 0) + 1;
    run.status = 'running';
    run.currentStepId = step.id;
    this.refreshProgress(run);
    this.pushHistory(run, 'step.start', `开始「${step.title}」`, step.id);
    this.saveRun(run);
    this.emit({ type: 'step.updated', runId, stepId, status: 'in_progress' });

    if (step.kind === 'manual') {
      // 等用户按「完成这一步」：停在 in_progress，不阻塞事件循环。
      ctx.advancing = false;
      return 'pause';
    }
    if (step.kind === 'task') {
      // 创建任务后等待任务到达 review/done，由 onTaskSessionState 接续推进。
      ctx.advancing = true;
      try {
        this.startStepTask(runId, stepId);
      } finally {
        ctx.advancing = false;
      }
      return 'pause';
    }
    // agent：在本会话里开一轮模型，结束后再推进。
    ctx.advancing = true;
    try {
      const result = await this.runAgentStep(runId, step, ctx.abort.signal);
      const latest = this.getRun(runId);
      const current = latest.steps.find((item) => item.id === stepId);
      if (!current || current.status === 'cancelled') return 'stop';
      current.status = result.ok ? 'done' : 'failed';
      current.endedAt = new Date().toISOString();
      current.error = result.ok ? '' : String(result.error || '步骤失败').slice(0, 500);
      current.result = String(result.text || '').slice(0, 1000);
      if (!result.ok) latest.error = current.error;
      this.refreshProgress(latest);
      this.pushHistory(latest, 'step.end', `${result.ok ? '完成' : '失败'}「${step.title}」${result.ok ? '' : `：${current.error}`}`, stepId);
      this.saveRun(latest);
      this.emit({ type: 'step.updated', runId, stepId, status: current.status });
      if (!result.ok) latest.status = 'failed';
      return result.ok ? 'done' : 'failed';
    } catch (err) {
      const latest = this.getRun(runId);
      const current = latest.steps.find((item) => item.id === stepId);
      if (current && current.status === 'in_progress') {
        current.status = 'failed';
        current.endedAt = new Date().toISOString();
        current.error = String(err.message || '步骤异常').slice(0, 500);
        latest.error = current.error;
        this.refreshProgress(latest);
        this.pushHistory(latest, 'step.end', `失败「${step.title}」：${current.error}`, stepId);
        this.saveRun(latest);
        this.emit({ type: 'step.updated', runId, stepId, status: 'failed' });
      }
      return 'failed';
    } finally {
      const ctxNow = this.active.get(runId);
      if (ctxNow) ctxNow.advancing = false;
    }
  }

  stepPrompt(run, step) {
    const done = run.steps.filter((item) => item.status === 'done').map((item) => item.title);
    const params = Object.entries(run.params || {}).map(([key, value]) => `- ${key}: ${value}`);
    return [
      `【流程「${run.flowName}」· 步骤 ${run.steps.indexOf(step) + 1}/${run.steps.length}：${step.title}】`,
      params.length ? `流程参数：\n${params.join('\n')}` : '',
      done.length ? `已完成步骤：${done.join('、')}` : '',
      step.instructions ? `这一步要做：${step.instructions}` : '',
      '做完这一步就简短报告结果，不用继续后续步骤（后面的步骤由流程引擎推进）。',
    ].filter(Boolean).join('\n');
  }

  async runAgentStep(runId, step, signal) {
    const run = this.getRun(runId);
    const sid = run.sessionId || 'main';
    const chat = sid === 'main' ? this.core.chat : this.core.sessions?.chat?.(sid);
    if (!chat || typeof chat.send !== 'function') return { ok: false, error: '当前会话不可用' };
    if (chat.active) return { ok: false, error: '当前会话正在处理另一条消息，流程步骤没有开始' };
    const before = chat.rawMessages(200).length;
    this.pushHistory(run, 'step.prompt', `流程「${run.flowName}」开始步骤：${step.title}`, step.id);
    chat.append({
      id: randomId('msg', 12),
      role: 'assistant',
      kind: 'flow',
      text: `流程「${run.flowName}」开始步骤 ${run.steps.indexOf(step) + 1}/${run.steps.length}：${step.title}`,
      at: new Date().toISOString(),
      deviceId: this.core.deviceId,
      flowRunId: runId,
      flowStepId: step.id,
    });
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        try { chat.stop?.(); } catch { /* ignore */ }
      }, 15 * 60 * 1000);
      timer.unref?.();
      chat._finishSend = (outcome) => {
        clearTimeout(timer);
        if (signal?.aborted) {
          resolve({ ok: false, error: '已取消' });
          return;
        }
        const messages = chat.rawMessages(200).slice(before + 1);
        const text = messages
          .filter((message) => message.role === 'assistant' && message.kind === 'text')
          .map((message) => message.text || '')
          .join('\n')
          .trim();
        resolve({
          ok: outcome?.ok !== false,
          error: outcome?.ok === false ? (outcome.error || outcome.summary || '步骤失败') : '',
          text: text || outcome?.summary || '',
        });
      };
      const onAbort = () => {
        try { chat.stop?.(); } catch { /* ignore */ }
        // stop() 会触发 _finishSend（aborted）或 run.end；两种都按已取消处理。
        const previous = chat._finishSend;
        if (previous) {
          chat._finishSend = null;
          clearTimeout(timer);
          resolve({ ok: false, error: '已取消' });
          void previous;
        }
      };
      if (signal?.aborted) onAbort();
      else signal?.addEventListener?.('abort', onAbort, { once: true });
      try {
        const sent = chat.send({
          text: this.stepPrompt(run, step),
          internal: true,
          autoApprove: chat.runAutoApprove === true || chat.autoApprove === true,
        });
        if (sent?.runId) return;
      } catch (err) {
        clearTimeout(timer);
        chat._finishSend = null;
        resolve({ ok: false, error: err?.message || '会话不可用' });
      }
    });
  }

  startStepTask(runId, stepId) {
    const run = this.getRun(runId);
    const step = run.steps.find((item) => item.id === stepId);
    if (!step) throw notFound(`步骤不存在：${stepId}`);
    try {
      if (!this.core.sessions) throw new N0tsError('会话服务不可用', { code: 'sessions_missing', status: 500 });
      const params = Object.entries(run.params || {}).map(([key, value]) => `${key}=${value}`).join('，');
      const objective = [step.instructions || step.title, params ? `流程参数：${params}` : ''].filter(Boolean).join('\n');
      const task = this.core.sessions.createTask({
        title: `${run.flowName} · ${step.title}`.slice(0, 40),
        objective: objective.slice(0, 600),
        employee: step.employee || '',
        device: step.device || '',
        worker: step.worker || '',
        owner: 'assistant',
        maxRounds: 20,
      });
      step.taskId = task.id;
      step.taskTitle = task.title;
      step.taskStatus = task.status;
      run.status = 'awaiting_task';
      this.refreshProgress(run);
      this.pushHistory(run, 'step.task', `步骤「${step.title}」交给任务「${task.title}」`, stepId);
      this.saveRun(run);
    } catch (err) {
      step.status = 'failed';
      step.endedAt = new Date().toISOString();
      step.error = String(err.message || '创建任务失败').slice(0, 500);
      run.error = step.error;
      this.refreshProgress(run);
      this.saveRun(run);
    }
  }

  /** 任务会话到达 review/done 时，由 core 事件回调到这里完成对应流程步骤。 */
  onTaskSessionState(sid, session) {
    const all = this.core.state.memory.list({ prefix: RUN_PREFIX, limit: MAX_RUNS + 20 });
    for (const entry of all) {
      const run = normalizeRun(entry.value);
      if (!run.id || TERMINAL_RUN_STATES.includes(run.status)) continue;
      if (run.status !== 'awaiting_task') continue;
      const step = run.steps.find((item) => item.taskId === sid);
      if (!step || step.status !== 'in_progress') continue;
      const status = String(session?.status || '');
      if (['review', 'done'].includes(status)) {
        step.status = 'done';
        step.endedAt = new Date().toISOString();
        step.taskStatus = status;
        step.result = String(session?.lastLine || '').slice(0, 1000);
        this.pushHistory(run, 'step.end', `任务「${step.taskTitle || step.title}」已完成`, step.id);
      } else if (['blocked', 'cancelled'].includes(status)) {
        step.status = status === 'cancelled' ? 'cancelled' : 'failed';
        step.endedAt = new Date().toISOString();
        step.taskStatus = status;
        step.error = String(session?.lastLine || (status === 'cancelled' ? '任务已取消' : '任务失败')).slice(0, 500);
        if (status === 'blocked') run.error = step.error;
        this.pushHistory(run, 'step.end', `任务「${step.taskTitle || step.title}」${status === 'cancelled' ? '已取消' : '失败'}：${step.error}`, step.id);
      } else {
        continue;
      }
      run.status = 'running';
      this.refreshProgress(run);
      this.saveRun(run);
      this.emit({ type: 'step.updated', runId: run.id, stepId: step.id, status: step.status });
      void this.advance(run.id).catch((err) => this.logger?.warn?.('流程推进失败', { runId: run.id, error: err.message }));
      return;
    }
  }

  /** 手动完成当前步骤（manual 步骤，或人工检查 agent 步骤）。 */
  async completeStep(runId, stepId = '', actor = 'local') {
    const run = this.getRun(runId);
    if (TERMINAL_RUN_STATES.includes(run.status)) throw conflict('流程已经结束');
    const step = stepId
      ? run.steps.find((item) => item.id === stepId)
      : run.steps.find((item) => item.status === 'in_progress') || run.steps.find((item) => item.status === 'pending');
    if (!step) throw notFound('没有可完成的步骤');
    if (step.status === 'done') throw conflict('这一步已经完成了');
    if (step.status === 'in_progress' && step.kind !== 'manual' && !step.attempts) {
      throw conflict('这一步正在自动执行，等它结束');
    }
    // 失败/取消后直接按完成：允许用户在人工确认后标记这一步已完成。
    step.status = 'done';
    step.endedAt = new Date().toISOString();
    step.startedAt = step.startedAt || step.endedAt;
    if (run.status === 'awaiting_task') run.status = 'running';
    this.refreshProgress(run);
    this.pushHistory(run, 'step.end', `人工完成「${step.title}」`, step.id);
    this.saveRun(run);
    this.emit({ type: 'step.updated', runId, stepId: step.id, status: 'done' });
    await this.advance(runId);
    return this.getRun(runId);
  }

  /** 重跑某一步（默认当前步骤，也或最近一个失败步骤）：把这一步和后续步骤重置为 pending。 */
  async retryStep(runId, stepId = '', actor = 'local') {
    const run = this.getRun(runId);
    // 已完成的流程不能重跑；失败/取消的流程可以重跑某一步或取消的步骤（相当于恢复）。
    if (run.status === 'done') throw conflict('流程已经完成，不能重跑');
    const index = stepId
      ? run.steps.findIndex((item) => item.id === stepId)
      : run.steps.findIndex((item) => item.status === 'failed') >= 0
        ? run.steps.findIndex((item) => item.status === 'failed')
        : run.steps.findIndex((item) => item.id === run.currentStepId);
    if (index < 0) throw notFound(`步骤不存在：${stepId}`);
    // 重跑前，把还在跑的任务停掉。
    const current = run.steps.find((item) => item.status === 'in_progress' && item.taskId);
    if (current) {
      try { this.core.sessions?.stop?.(current.taskId); } catch { /* ignore */ }
    }
    run.steps.forEach((step, i) => {
      if (i < index) return;
      step.status = 'pending';
      step.startedAt = null;
      step.endedAt = null;
      step.error = '';
      step.result = '';
      step.taskId = '';
      step.taskTitle = '';
      step.taskStatus = '';
      step.attempts = 0;
    });
    run.status = 'running';
    run.error = '';
    run.finishedAt = null;
    run.currentStepId = run.steps[index].id;
    this.refreshProgress(run);
    this.pushHistory(run, 'retry', `重跑「${run.steps[index].title}」`, run.steps[index].id);
    this.saveRun(run);
    this.core.audit?.append({ actor, action: 'flow.run.retry', target: run.id, detail: { stepId: run.steps[index].id } });
    const ctx = this.active.get(run.id);
    ctx?.abort?.abort?.();
    await this.advance(runId);
    return this.getRun(runId);
  }

  cancelRun(runId, actor = 'local') {
    const run = this.getRun(runId);
    if (TERMINAL_RUN_STATES.includes(run.status)) throw conflict('流程已经结束');
    const ctx = this.active.get(runId);
    try { ctx?.abort?.abort(); } catch { /* ignore */ }
    this.active.delete(runId);
    for (const step of run.steps) {
      if (step.status === 'in_progress' && step.taskId) {
        try { this.core.sessions?.stop?.(step.taskId); } catch { /* ignore */ }
      }
      if (['pending', 'in_progress'].includes(step.status)) step.status = 'cancelled';
    }
    run.status = 'cancelled';
    run.finishedAt = new Date().toISOString();
    run.currentStepId = '';
    this.refreshProgress(run);
    this.pushHistory(run, 'cancelled', '流程已取消');
    this.saveRun(run);
    this.core.audit?.append({ actor, action: 'flow.run.cancel', target: run.id });
    this.emit({ type: 'run.cancelled', runId: run.id });
    return run;
  }

  finishRun(run) {
    if (this.active.has(run.id)) return;
    const text = `流程「${run.flowName}」${run.status === 'done' ? '已完成' : '结束'}（${run.completed}/${run.total} 步）${run.error ? `：${run.error}` : ''}`;
    this.core.channels?.notifyPrimary?.(text, { source: 'flow', runId: run.id });
  }

  /** 进程重启：上次还在跑/等任务的流程标成中断，等用户「重跑这一步」或继续。 */
  interruptOnBoot() {
    if (this.booted) return [];
    this.booted = true;
    const interrupted = [];
    for (const entry of this.core.state.memory.list({ prefix: RUN_PREFIX, limit: MAX_RUNS + 20 })) {
      const run = normalizeRun(entry.value);
      if (!run.id || TERMINAL_RUN_STATES.includes(run.status)) continue;
      for (const step of run.steps) {
        if (step.status === 'in_progress') {
          step.status = 'failed';
          step.error = '应用退出，步骤被中断；可以重跑这一步';
        }
      }
      run.status = 'failed';
      run.error = run.error || '应用退出，流程被中断；可以重跑这一步';
      run.currentStepId = '';
      this.refreshProgress(run);
      this.pushHistory(run, 'interrupted', '应用退出，流程被中断');
      this.saveRun(run);
      interrupted.push(run.id);
    }
    return interrupted;
  }

  emit(payload) {
    this.events.emit('flow.event', payload);
    this.core.events?.emit('flow.event', payload);
  }

  stop() {
    for (const ctx of this.active.values()) {
      try { ctx.abort?.abort?.(); } catch { /* ignore */ }
    }
    this.active.clear();
  }
}
