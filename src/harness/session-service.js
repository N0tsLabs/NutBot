/**
 * 会话管理：主会话一个，任务会话若干。
 *
 * 每个会话一个 ChatService 实例（历史、审批、压缩、终止互相独立），
 * 共享同一份 core（模型、记忆、工具、op log）。
 *
 * 双层结构：主助理管理任务会话；任务通过 session-event 上报进展/待决策/完成，
 * 主助理读事件后验收、打回或继续。任务不再「跑完一轮就停」。
 */
import { ChatService } from './chat.js';
import { randomId } from '../core/ids.js';
import { N0tsError } from '../core/errors.js';
import { mkdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import {
  MAIN_SESSION,
  acceptanceItems,
  normalizeAcceptanceItem,
  appendSessionEvent,
  bumpRound,
  consumeSessionEvents,
  createTask,
  listSessionEvents,
  listSessions,
  listSubagents,
  MAX_SUBAGENT_DEPTH,
  markRead,
  pendingSessionEvents,
  readSession,
  updateSession,
} from './sessions.js';

export class SessionService {
  constructor(options) {
    this.core = options.core;
    this.logger = options.logger || null;
    this.chats = new Map();
    /** 任务默认自动续轮；测试可关掉。 */
    this.autoContinue = options.autoContinue !== false;
    this.continueDelayMs = Number.isFinite(options.continueDelayMs) ? Number(options.continueDelayMs) : 350;
    this.continueTimers = new Map();
    /** 串行任务组：group -> 按顺序排队的任务 id。 */
    this.serialQueues = new Map();
    /** 测试可以注入一个假的 ChatService 工厂。 */
    this.createChat = options.createChat || ((sid) => new ChatService({
      core: this.core,
      sessionId: sid,
      logger: this.logger,
    }));
    /** OpenCode worker 的运行中任务与排队消息。 */
    this.opencodeRuns = new Map();
    this.opencodeQueue = new Map();
    /** 其它外部引擎（Claude Code / Codex / Gemini…）的运行中任务与排队消息。 */
    this.workerRuns = new Map();
    this.workerQueue = new Map();
    /** API 模式轮询间隔；测试可以调小，生产默认 1.2 秒。 */
    this.opencodePollMs = Math.max(20, Number(options.opencodePollMs) || 1200);
  }

  chat(sid = MAIN_SESSION) {
    if (!this.chats.has(sid)) this.chats.set(sid, this.createChat(sid));
    return this.chats.get(sid);
  }

  get main() {
    return this.chat(MAIN_SESSION);
  }

  list() {
    return listSessions(this.core);
  }

  get(sid) {
    return readSession(this.core, sid);
  }

  touch(sid, patch) {
    try {
      return updateSession(this.core, sid, patch);
    } catch {
      return null;
    }
  }

  markRead(sid) {
    try {
      return markRead(this.core, sid);
    } catch {
      return null;
    }
  }

  /* ------------------------------ 事件 ------------------------------ */

  appendEvent(sid, event) {
    const saved = appendSessionEvent(this.core, sid, event);
    this.core.events.emit('chat.event', { type: 'session.event', sessionId: sid, event: saved });
    return saved;
  }

  events(sid, options = {}) {
    return listSessionEvents(this.core, { sid, ...options });
  }

  pendingEvents(limit = 50) {
    return pendingSessionEvents(this.core, limit);
  }

  /** 超过 maxAgeMs 的待决策自动转成「已过期」，避免旧任务永远挂在待处理区。 */
  expireDecisions(maxAgeMs = 24 * 60 * 60 * 1000) {
    const now = Date.now();
    let expired = 0;
    for (const task of this.list().tasks) {
      if (task.archived || !task.decision?.at) continue;
      if (now - Date.parse(task.decision.at) < maxAgeMs) continue;
      updateSession(this.core, task.id, {
        status: 'blocked',
        decision: null,
        lastLine: '待决策已过期，可继续或取消',
      });
      this.appendEvent(task.id, { type: 'failed', summary: '待决策已过期' });
      this.emitUpdated(task.id);
      expired += 1;
    }
    return expired;
  }

  /** 列表接口会频繁调用，10 分钟内只扫一次。 */
  maybeExpireDecisions() {
    if (Date.now() - (this.lastExpireAt || 0) < 10 * 60 * 1000) return 0;
    this.lastExpireAt = Date.now();
    return this.expireDecisions();
  }

  consumeEvents(sid) {
    const events = listSessionEvents(this.core, { sid, unconsumedOnly: true, limit: 200 });
    return consumeSessionEvents(this.core, events);
  }

  /** 所有会话里等待批准的调用（手机后台通知/审批卡用）。 */
  listApprovals() {
    const items = [];
    for (const [sid, chat] of this.chats.entries()) {
      for (const item of chat.listApprovals?.() || []) {
        items.push({ ...item, sessionId: sid, title: readSession(this.core, sid)?.title || sid });
      }
    }
    return items;
  }

  /** 按 approval id 找到对应会话并批准；返回 sessionId，找不到返回空串。 */
  approve(id, approved, scope = 'once') {
    for (const [sid, chat] of this.chats.entries()) {
      if ((chat.listApprovals?.() || []).some((item) => item.id === id)) {
        chat.approve(id, approved, scope);
        return sid;
      }
    }
    return '';
  }

  /**
   * 等一组任务跑到「需要主助理决策」（review/waiting）或终态。
   * 不等待 review→done，否则主助理自己会被 wait_tasks 占住、无法验收。
   */
  async waitTasks(ids = [], timeoutMs = 120000) {
    const wanted = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean);
    const targetIds = wanted.length
      ? wanted
      : this.list().tasks.filter((task) => !task.archived && !['done', 'cancelled'].includes(task.status)).map((task) => task.id);
    const deadline = Date.now() + Math.min(600_000, Math.max(1_000, Number(timeoutMs) || 120_000));
    for (;;) {
      const tasks = targetIds.map((id) => readSession(this.core, id)).filter(Boolean);
      const missing = targetIds.filter((id) => !tasks.some((task) => task.id === id));
      const running = tasks.filter((task) => ['idle', 'running'].includes(task.status));
      const view = tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        device: task.device,
        rounds: task.rounds,
        maxRounds: task.maxRounds,
        lastLine: task.lastLine,
        pendingEvents: this.pendingEvents(200).filter((event) => event.sessionId === task.id).length,
      }));
      if (!running.length) return { ok: true, timedOut: false, tasks: view, missing };
      if (Date.now() >= deadline) return { ok: true, timedOut: true, tasks: view, missing };
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  /** 父 Agent 等自己的子 Agent 到「待验收/需要决定/结束」。 */
  async waitSubagents(parentId, ids = [], timeoutMs = 120000) {
    const parent = String(parentId || '');
    const wanted = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean);
    const children = listSubagents(this.core, parent);
    const targetIds = wanted.length
      ? wanted
      : children.filter((task) => !task.archived && !['done', 'cancelled'].includes(task.status)).map((task) => task.id);
    const deadline = Date.now() + Math.min(600_000, Math.max(1_000, Number(timeoutMs) || 120_000));
    for (;;) {
      const tasks = targetIds.map((id) => readSession(this.core, id)).filter((task) => task && task.parentId === parent);
      const missing = targetIds.filter((id) => !tasks.some((task) => task.id === id));
      const running = tasks.filter((task) => ['idle', 'running'].includes(task.status));
      const view = tasks.map((task) => ({
        id: task.id,
        title: task.title,
        role: task.role,
        status: task.status,
        depth: task.depth,
        rounds: task.rounds,
        maxRounds: task.maxRounds,
        lastLine: task.lastLine,
        pendingEvents: listSessionEvents(this.core, { sid: task.id, unconsumedOnly: true, limit: 50 }).length,
      }));
      if (!running.length) return { ok: true, timedOut: false, tasks: view, missing };
      if (Date.now() >= deadline) return { ok: true, timedOut: true, tasks: view, missing };
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  /* ------------------------------ 任务 ------------------------------ */

  /** 建一个任务；默认立刻开跑，start:false 时先排队。 */
  createTask(input = {}) {
    // 一个顶层任务 = 一个工作文件夹；子 Agent 默认继承父会话的目录，不另起项目目录。
    const parent = input.parentId && input.parentId !== MAIN_SESSION ? this.get(input.parentId) : null;
    const workspaceRoot = String(this.core.state?.get?.('config/workspace', '') || '').trim()
      || join(this.core.appDir || process.cwd(), 'work');
    if (input.workdir && !input.allowOutsideWorkspace && !insidePath(workspaceRoot, input.workdir)) {
      throw new N0tsError(
        `任务工作目录必须位于 ${workspaceRoot} 内；跨目录执行需要先获得批准`,
        { code: 'workdir_outside_workspace', status: 403 },
      );
    }
    const base = String(input.workdir || '').trim()
      || String(parent?.workdir || '').trim()
      || this.core.state?.get?.('config/workspace', '')
      || join(this.core.appDir || process.cwd(), 'work');
    const label = String(input.title || input.objective || '任务').slice(0, 40);
    const workdir = String(input.workdir || '').trim()
      || String(parent?.workdir || '').trim()
      || join(base, safeFolderName(label));
    try {
      mkdirSync(workdir, { recursive: true });
    } catch {
      /* 目录创建失败时让任务自己报错，不在这里吞掉 */
    }

    // 固定员工：显式指定 employee/employeeId 时必须存在；只是 role 提示时找不到就兜底。
    const requested = String(input.employeeId || input.employee || '').trim();
    const roleHint = String(input.role || '').trim();
    const general = this.core.team?.general?.() || null;
    const employee = this.core.team
      ? (requested
        ? this.core.team.resolve(requested, { strict: true })
        : (roleHint ? this.core.team.resolve(roleHint, { fallback: general }) : general))
      : null;
    const chosen = employee || general;
    const model = chosen && this.core.team ? this.core.team.modelFor(chosen) : null;
    const requestedWorker = String(input.worker || input.engine || '').trim().toLowerCase();
    const explicitBuiltin = requestedWorker === 'builtin' || chosen?.engine === 'builtin';
    const employeeEngine = chosen?.engine && !['auto', 'builtin'].includes(chosen.engine) ? chosen.engine : '';
    const defaultWorker = this.core.workers?.config?.().default || '';
    const preferredWorker = explicitBuiltin
      ? ''
      : (requestedWorker || employeeEngine || defaultWorker);
    let worker = '';
    let workerNote = '';
    if (preferredWorker) {
      const status = this.core.workers?.status?.(preferredWorker)
        || (preferredWorker === 'opencode' && this.core.opencode?.available?.()
          ? { id: 'opencode', name: 'OpenCode', available: true, version: '' }
          : null);
      if (status?.available) {
        worker = status.id;
      } else if (this.core.workers) {
        workerNote = `${status?.name || preferredWorker} 不可用${status?.error ? `：${status.error}` : ''}，已回退内置执行器`;
      } else if (preferredWorker !== 'opencode' || this.core.opencode?.available?.() !== false) {
        // 兼容旧测试/嵌入式用法：没有 WorkerService 时保留显式 worker。
        worker = preferredWorker;
      }
    }
    const workerStatus = worker ? this.core.workers?.status?.(worker) : null;
    const originMsg = !parent ? this.main?.lastUserMessage : null;
    const session = createTask(this.core, {
      ...input,
      originMessageId: input.originMessageId || originMsg?.id || '',
      originQuote: input.originQuote || (originMsg?.text ? String(originMsg.text).slice(0, 200) : ''),
      maxRounds: input.maxRounds || chosen?.maxRounds,
      employeeId: chosen?.id || input.employeeId || '',
      employeeName: chosen?.name || input.employeeName || '',
      roleName: chosen?.role || input.roleName || roleHint,
      role: input.role || chosen?.role || '',
      model: worker ? '' : (model ? `${model.provider}/${model.model}` : String(input.model || '')),
      modelLabel: worker
        ? String(chosen?.engineModel || '')
        : (this.core.team?.modelLabelFor?.(model) || model?.label || input.modelLabel || ''),
      workdir,
      worker,
      workerRequested: preferredWorker,
      workerLabel: workerStatus?.name || (worker ? worker : '内置'),
      workerVersion: workerStatus?.version || '',
      workerNote,
      workerState: workerNote ? 'fallback' : 'idle',
      ...(parent && !input.device ? { device: parent.device } : {}),
    });
    if (session.serialGroup) {
      const queue = this.serialQueues.get(session.serialGroup) || [];
      queue.push(session.id);
      this.serialQueues.set(session.serialGroup, queue);
    }
    this.chat(session.id);
    if (input.start !== false) this.start(session.id);
    this.core.events.emit('chat.event', { type: 'session.created', sessionId: session.id, session });
    return session;
  }

  /** 一次建一组串行任务：只启动第一个，前一个提交验收/卡住/结束后再启动下一个。 */
  createSerialTasks(inputs = []) {
    const group = randomId('ser', 8);
    const tasks = inputs.map((input, index) => this.createTask({
      ...input,
      start: false,
      serialGroup: group,
      serialIndex: index,
    }));
    this.startSerial(group);
    return tasks;
  }

  /** 启动串行组里第一个还没结束的任务。 */
  startSerial(group) {
    const ids = this.serialQueues.get(group) || [];
    for (const id of ids) {
      const session = readSession(this.core, id);
      if (!session) continue;
      if (['done', 'cancelled', 'blocked', 'review'].includes(session.status)) continue;
      if (session.status === 'idle' && !session.rounds) {
        this.start(id);
        return true;
      }
    }
    return false;
  }

  /** 当前任务进入 review/blocked/done 后，放行同组的下一棒。 */
  advanceSerial(sid) {
    const session = readSession(this.core, sid);
    if (!session?.serialGroup) return;
    this.startSerial(session.serialGroup);
  }

  /** 把任务改派给另一位员工；运行中的任务先停止，避免两套提示词/工具混在一轮里。 */
  reassign(sid, ref) {
    const session = readSession(this.core, sid);
    if (!session) throw new N0tsError('会话不存在', { code: 'session_missing', status: 404 });
    if (session.status === 'running') {
      throw new N0tsError('任务正在运行，先停止再改派', { code: 'session_running', status: 409 });
    }
    const employee = this.core.team?.resolve(ref, { strict: true });
    if (!employee || !this.core.team) throw new N0tsError('员工不存在', { code: 'employee_not_found', status: 404 });
    const model = this.core.team.modelFor(employee);
    const wantedEngine = this.core.team.engineFor(employee);
    const nextWorker = wantedEngine === 'builtin'
      ? ''
      : (wantedEngine && wantedEngine !== 'auto' && this.core.workers?.available(wantedEngine)
        ? wantedEngine
        : session.worker);
    const workerStatus = nextWorker ? this.core.workers?.status?.(nextWorker) : null;
    const next = updateSession(this.core, sid, {
      employeeId: employee.id,
      employeeName: employee.name,
      roleName: employee.role,
      model: nextWorker ? '' : (model ? `${model.provider}/${model.model}` : ''),
      modelLabel: nextWorker
        ? String(employee.engineModel || '')
        : (this.core.team.modelLabelFor(model) || model?.label || ''),
      worker: nextWorker,
      workerRequested: wantedEngine === 'auto' ? (session.workerRequested || '') : wantedEngine,
      workerLabel: nextWorker ? (workerStatus?.name || nextWorker) : '内置',
      workerVersion: workerStatus?.version || '',
      workerSessionId: '',
      workerModel: '',
      workerState: 'idle',
      workerNote: '',
      status: ['review', 'waiting', 'blocked'].includes(session.status) ? 'idle' : session.status,
      decision: null,
      lastLine: `已改派给 ${employee.name}，等待继续`,
    });
    // 旧的 ChatService 里缓存了原员工，下一次继续必须按新员工重建。
    this.chats.delete(sid);
    this.emitUpdated(sid);
    return next;
  }

  /** 开始 / 继续一个任务会话。 */
  start(sid, options = {}) {
    const session = readSession(this.core, sid);
    if (!session) return false;
    // 老任务没有员工归属：第一次继续时补上「通用执行」，让任务卡能显示。
    if (!session.employeeId && this.core.team) {
      const employee = this.core.team.general();
      if (employee) {
        const model = this.core.team.modelFor(employee);
        updateSession(this.core, sid, {
          employeeId: employee.id,
          employeeName: employee.name,
          roleName: employee.role,
          model: model ? `${model.provider}/${model.model}` : '',
          modelLabel: this.core.team?.modelLabelFor?.(model) || model?.label || '',
        });
      }
    }
    if (['done', 'review'].includes(session.status)) return false;
    if (session.rounds >= session.maxRounds) {
      this.failTask(sid, `已跑满 ${session.maxRounds} 轮，等你决定`);
      return false;
    }
    const chat = this.chat(sid);
    if (chat.active) return false;
    const autoApprove = options.autoApprove !== undefined
      ? options.autoApprove === true
      : session.autoApprove === true;
    if (options.autoApprove !== undefined && session.autoApprove !== autoApprove) {
      updateSession(this.core, sid, { autoApprove });
    }
    if (session.worker === 'opencode' && this.core.opencode?.available()) {
      return this.startOpenCode(sid, session, autoApprove);
    }
    if (session.worker && !['opencode', 'builtin'].includes(session.worker)) {
      const worker = this.core.workers?.status?.(session.worker);
      if (worker?.available) {
        return this.startWorker(sid, session, autoApprove);
      }
      const note = `${worker?.name || session.worker} 不可用${worker?.error ? `：${worker.error}` : ''}，已回退内置执行器`;
      updateSession(this.core, sid, {
        worker: '',
        workerState: 'fallback',
        workerNote: note,
        workerLabel: '内置',
        workerSessionId: '',
        workerModel: '',
      });
      this.emitUpdated(sid);
    }
    updateSession(this.core, sid, { status: 'running', decision: null, workerState: 'running' });
    this.emitUpdated(sid);
    const prompt = buildTaskPrompt(session);
    void chat.send({ text: prompt, internal: true, autoApprove }).catch((err) => {
      this.logger?.warn?.('任务启动失败', { session: sid, error: err.message });
      this.failTask(sid, `启动失败：${err.message}`);
    });
    return true;
  }

  /**
   * 外部引擎（Claude Code / Codex / Gemini / Kimi / MiniMax…）。
   * 和 OpenCode 一样：任务会话、消息、验收仍由 NutBot 管理，外部 CLI 只负责执行。
   */
  startWorker(sid, session, autoApprove = false) {
    const prompt = this.core.workers?.buildPromptContext?.(session) || buildWorkerPrompt(session);
    return this.sendWorkerTurn(sid, prompt, {}, { autoApprove, internal: true });
  }

  sendWorkerTurn(sid, text, attachments = {}, options = {}) {
    const session = readSession(this.core, sid);
    if (!session || !session.worker || !this.core.workers) return false;
    if (!this.core.workers.available(session.worker)) return false;
    const autoApprove = options.autoApprove !== undefined
      ? options.autoApprove === true
      : session.autoApprove === true;
    const content = String(text || '').trim();
    const files = Array.isArray(attachments.files) ? attachments.files.filter(Boolean) : [];
    if (!content && !files.length) return false;

    if (this.workerRuns.has(sid)) {
      this.appendWorkerUser(sid, content, attachments, files, options.internal === true);
      const queue = this.workerQueue.get(sid) || [];
      queue.push({ text: content, attachments, files, autoApprove, internal: options.internal === true });
      this.workerQueue.set(sid, queue);
      return true;
    }

    updateSession(this.core, sid, {
      status: 'running',
      decision: null,
      autoApprove,
      workerState: 'starting',
      workerNote: '',
    });
    this.emitUpdated(sid);
    const prompt = files.length
      ? `${content}\n\n附件：\n${files.map((file) => `- ${file}`).join('\n')}`
      : content;
    this.appendWorkerUser(sid, content, attachments, files, options.internal === true);
    void this.runWorkerTurn(sid, prompt, autoApprove);
    return true;
  }

  appendWorkerUser(sid, text, attachments = {}, files = [], internal = false) {
    const session = readSession(this.core, sid);
    const chat = this.chat(sid);
    const message = chat.append({
      id: randomId('msg', 12),
      role: 'user',
      kind: 'text',
      text,
      images: Array.isArray(attachments.images) ? attachments.images : undefined,
      files: files.length
        ? files.map((file) => ({ name: String(file).split(/[\\/]/).pop() || 'file', path: file }))
        : undefined,
      at: new Date().toISOString(),
      worker: session?.worker || '',
      internal,
      deviceId: this.core.deviceId,
    });
    if (!internal) chat.emit({ type: 'message', message });
    return message;
  }

  appendWorkerMessage(sid, message, runId) {
    const session = readSession(this.core, sid);
    const chat = this.chat(sid);
    const saved = chat.append({
      id: randomId('msg', 12),
      at: new Date().toISOString(),
      worker: session?.worker || 'builtin',
      runId,
      deviceId: this.core.deviceId,
      ...message,
    });
    chat.emit({ type: 'message', message: saved });
    return saved;
  }

  async runWorkerTurn(sid, prompt, autoApprove = false) {
    const session = readSession(this.core, sid);
    if (!session?.worker) return;
    const chat = this.chat(sid);
    const runId = randomId('run', 10);
    const controller = new AbortController();
    const startedAt = Date.now();
    let steps = 0;
    let toolCount = 0;
    let usage = { input: 0, output: 0, cost: 0 };
    let lastAssistant = null;
    let lastText = '';
    let lastError = '';
    let workerSessionId = session.workerSessionId || '';
    const employee = this.core.team?.get?.(session.employeeId);
    const engineStatus = this.core.workers?.status?.(session.worker) || null;
    const engineCaps = engineStatus?.capabilities || {};
    const configuredModel = employee?.engineModel || engineStatus?.defaultModel || '';
    let workerModel = session.workerModel || configuredModel;
    const gatewayModel = ['gemini', 'qwen'].includes(session.worker)
      ? String(engineStatus?.defaultModel || '').split('/').pop()
      : '';
    const requestedModel = engineCaps.model ? String(employee?.engineModel || gatewayModel || '') : '';
    if (configuredModel && session.workerModel !== configuredModel) {
      updateSession(this.core, sid, { workerModel: configuredModel });
    }

    this.workerRuns.set(sid, { controller, runId, engine: session.worker });
    updateSession(this.core, sid, {
      workerState: 'running',
      workerNote: '',
      workerLabel: engineStatus?.name || session.workerLabel || session.worker,
      workerVersion: engineStatus?.version || session.workerVersion || '',
    });
    this.emitUpdated(sid);

    const finishMessage = () => {
      if (!lastAssistant) return;
      const updated = {
        ...lastAssistant,
        runMs: Date.now() - startedAt,
        steps: Math.max(steps, 1),
        toolCount,
        usage,
      };
      this.core.state.set(`thread/msg/${updated.id}`, updated);
      chat.emit({ type: 'message.updated', message: updated });
    };

    const handleEvent = (event) => {
      if (!event || typeof event !== 'object') return;
      if (event.type === 'session' && event.sessionId) {
        workerSessionId = String(event.sessionId);
        updateSession(this.core, sid, { workerSessionId });
        this.emitUpdated(sid);
        return;
      }
      if (event.type === 'model' && event.model) {
        workerModel = String(event.model);
        updateSession(this.core, sid, { workerModel });
        this.emitUpdated(sid);
        return;
      }
      if (event.type === 'text' && String(event.text || '').trim()) {
        lastText = String(event.text);
        steps += 1;
        lastAssistant = this.appendWorkerMessage(sid, {
          role: 'assistant',
          kind: 'text',
          text: lastText,
        }, runId);
        return;
      }
      if (event.type === 'tool') {
        toolCount += 1;
        this.appendWorkerMessage(sid, {
          role: 'tool',
          kind: 'tool',
          tool: event.tool || 'tool',
          args: event.args || {},
          ok: event.ok !== false,
          ms: event.ms ?? null,
          result: { output: String(event.result || '').slice(0, 6000) },
          text: String(event.text || event.result || event.tool || '工具完成').slice(0, 240),
        }, runId);
        return;
      }
      if (event.type === 'usage') {
        usage.input = Math.max(usage.input, Number(event.input) || 0);
        usage.output = Math.max(usage.output, Number(event.output) || 0);
        usage.cost = Math.max(usage.cost || 0, Number(event.cost) || 0);
        return;
      }
      if (event.type === 'error') {
        lastError = String(event.message || '执行失败');
        this.appendWorkerMessage(sid, {
          role: 'assistant',
          kind: 'error',
          text: lastError,
        }, runId);
        return;
      }
      if (event.type === 'done') {
        if (event.text) lastText = String(event.text);
      }
    };

    try {
      const result = await this.core.workers.run(session.worker, {
        taskId: sid,
        workdir: session.workdir,
        sessionId: workerSessionId,
        continueSession: session.rounds > 0,
        title: session.title,
        prompt,
        model: workerModel || requestedModel,
        autoApprove,
        signal: controller.signal,
        onEvent: handleEvent,
      });

      if (result.sessionId && result.sessionId !== workerSessionId) {
        workerSessionId = String(result.sessionId);
        updateSession(this.core, sid, { workerSessionId });
      }
      if (result.model && result.model !== workerModel) {
        workerModel = String(result.model);
        updateSession(this.core, sid, { workerModel });
      }
      if (result.usage) {
        usage.input = Math.max(usage.input, Number(result.usage.input) || 0);
        usage.output = Math.max(usage.output, Number(result.usage.output) || 0);
        usage.cost = Math.max(usage.cost || 0, Number(result.usage.cost) || 0);
      }
      if (result.lastText) lastText = String(result.lastText);
      if (result.error) lastError = String(result.error);

      if (result.stopped || controller.signal.aborted) {
        finishMessage();
        updateSession(this.core, sid, { status: 'cancelled', workerState: 'idle', lastLine: '已停止' });
        this.emitUpdated(sid);
        return;
      }

      const queue = this.workerQueue.get(sid) || [];
      if (result.ok && queue.length) {
        const next = queue.shift();
        if (queue.length) this.workerQueue.set(sid, queue);
        else this.workerQueue.delete(sid);
        finishMessage();
        await this.runWorkerTurn(sid, next.text, next.autoApprove === true);
        return;
      }

      finishMessage();
      bumpRound(this.core, sid);
      if (result.ok) {
        updateSession(this.core, sid, { workerState: 'done' });
        this.submitForReview(sid, lastText || `${this.core.workers.label(session.worker)} 已完成`, []);
      } else {
        updateSession(this.core, sid, { workerState: 'error', workerNote: lastError || '执行失败' });
        this.failTask(sid, lastError || lastText || `${this.core.workers.label(session.worker)} 执行失败`);
      }
    } catch (err) {
      finishMessage();
      updateSession(this.core, sid, { workerState: 'error', workerNote: err.message });
      this.failTask(sid, `${this.core.workers.label(session.worker)} 执行失败：${err.message}`);
    } finally {
      this.workerRuns.delete(sid);
    }
  }

  /**
   * OpenCode worker：任务本身交给 opencode run，但消息、工具调用、状态仍写回我们的任务会话。
   * 这样即使 OpenCode 的 session 被删/换机器，我们这边仍有完整档案。
   */
  startOpenCode(sid, session, autoApprove = false) {
    return this.sendOpenCodeTurn(sid, buildOpenCodePrompt(session), {}, { autoApprove });
  }

  sendOpenCodeTurn(sid, text, attachments = {}, options = {}) {
    const session = readSession(this.core, sid);
    if (!session || !this.core.opencode?.available()) return false;
    const autoApprove = options.autoApprove !== undefined
      ? options.autoApprove === true
      : session.autoApprove === true;
    const content = String(text || '').trim();
    const files = Array.isArray(attachments.files) ? attachments.files.filter(Boolean) : [];
    if (!content && !files.length) return false;
    const chat = this.chat(sid);
    // 同一任务已经在跑：先排队，等这一轮 OpenCode 结束后再继续。
    if (this.opencodeRuns.has(sid)) {
      this.appendOpenCodeUser(sid, content, attachments);
      const queue = this.opencodeQueue.get(sid) || [];
      queue.push({ text: content, attachments, autoApprove });
      this.opencodeQueue.set(sid, queue);
      return true;
    }
    updateSession(this.core, sid, { status: 'running', decision: null, autoApprove });
    this.emitUpdated(sid);
    this.appendOpenCodeUser(sid, content, attachments);
    void this.runOpenCode(sid, content, files, autoApprove);
    return true;
  }

  appendOpenCodeUser(sid, text, attachments = {}) {
    const chat = this.chat(sid);
    const message = chat.append({
      id: randomId('msg', 12),
      role: 'user',
      kind: 'text',
      text,
      images: Array.isArray(attachments.images) ? attachments.images : undefined,
      files: Array.isArray(attachments.files)
        ? attachments.files.map((file) => ({ name: String(file).split(/[\\/]/).pop() || 'file', path: file }))
        : undefined,
      at: new Date().toISOString(),
      worker: 'opencode',
      deviceId: this.core.deviceId,
    });
    chat.emit({ type: 'message', message });
    return message;
  }

  appendOpenCodeMessage(sid, message, runId) {
    const chat = this.chat(sid);
    const saved = chat.append({
      id: randomId('msg', 12),
      at: new Date().toISOString(),
      worker: 'opencode',
      runId,
      deviceId: this.core.deviceId,
      ...message,
    });
    chat.emit({ type: 'message', message: saved });
    return saved;
  }

  async runOpenCode(sid, prompt, files = [], autoApprove = false) {
    if (await this.core.opencode?.apiAvailable?.()) {
      return this.runOpenCodeApi(sid, prompt, files, autoApprove);
    }
    return this.runOpenCodeCli(sid, prompt, files, autoApprove);
  }

  async runOpenCodeCli(sid, prompt, files = [], autoApprove = false) {
    const session = readSession(this.core, sid);
    if (!session) return;
    if (session.autoApprove !== (autoApprove === true)) {
      updateSession(this.core, sid, { autoApprove: autoApprove === true });
      this.emitUpdated(sid);
    }
    const chat = this.chat(sid);
    const runId = randomId('run', 10);
    const controller = new AbortController();
    const startedAt = Date.now();
    let steps = 0;
    let toolCount = 0;
    let usage = { input: 0, output: 0 };
    let lastAssistant = null;
    const permissionNotes = new Set();
    const modelConfig = this.core.state?.models?.() || {};
    const configuredModel = modelConfig.default
      ? `${modelConfig.default.provider}/${modelConfig.default.model}`
      : '';
    const model = configuredModel && this.core.opencode.supportsModel?.(configuredModel) ? configuredModel : '';
    if (model && session.workerModel !== model) {
      updateSession(this.core, sid, { workerModel: model });
    }
    this.opencodeRuns.set(sid, { controller, runId });

    const finishMessage = () => {
      if (!lastAssistant) return;
      const updated = {
        ...lastAssistant,
        runMs: Date.now() - startedAt,
        steps,
        toolCount,
        usage,
      };
      this.core.state.set(`thread/msg/${updated.id}`, updated);
      chat.emit({ type: 'message.updated', message: updated });
    };

    try {
      const result = await this.core.opencode.run({
        taskId: sid,
        workdir: session.workdir,
        sessionId: session.workerSessionId || '',
        title: session.title,
        prompt,
        files,
        model,
        auto: autoApprove === true,
        signal: controller.signal,
        onEvent: (event) => {
          const part = event?.part || {};
          if (event?.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
            lastAssistant = this.appendOpenCodeMessage(sid, {
              role: 'assistant',
              kind: 'text',
              text: part.text,
            }, runId);
          } else if (event?.type === 'tool_use') {
            toolCount += 1;
            const state = part.state || {};
            const tool = String(part.tool || 'tool');
            const time = state.time || {};
            this.appendOpenCodeMessage(sid, {
              role: 'tool',
              kind: 'tool',
              tool,
              args: state.input || {},
              ok: state.status === 'completed',
              ms: time.end && time.start ? Number(time.end) - Number(time.start) : null,
              result: {
                output: String(state.output || '').slice(0, 6000),
                title: String(state.title || '').slice(0, 200),
              },
              text: state.status === 'completed'
                ? String(state.title || state.output || `${tool} 完成`).slice(0, 240)
                : String(state.error || state.output || `${tool} 失败`).slice(0, 240),
            }, runId);
          } else if (event?.type === 'step_finish') {
            steps += 1;
            if (part.tokens) {
              usage.input += Number(part.tokens.input) || 0;
              usage.output += Number(part.tokens.output) || 0;
            }
          } else if (event?.type === 'permission_rejected') {
            const action = String(event.action || '工具');
            const resources = String(event.resources || '').slice(0, 240);
            const key = `${action}:${resources}`;
            if (permissionNotes.size < 3 && !permissionNotes.has(key)) {
              permissionNotes.add(key);
              this.appendOpenCodeMessage(sid, {
                role: 'assistant',
                kind: 'error',
                text: `OpenCode 需要权限：${action}${resources ? `（${resources}）` : ''}。`
                  + '当前对话没有开「完全权限」，这一项已被自动拒绝；如果这步必须做，请切到完全权限后再发一次。',
              }, runId);
            }
          } else if (event?.type === 'error') {
            const text = String(
              part.error?.message || event.error?.message || part.message || event.message || 'OpenCode 出错',
            );
            this.appendOpenCodeMessage(sid, { role: 'assistant', kind: 'error', text }, runId);
          }
        },
      });

      if (result.sessionId) {
        updateSession(this.core, sid, { workerSessionId: result.sessionId });
        await this.syncOpenCodeSession(sid, { merge: false }).catch((err) => {
          this.logger?.warn?.('OpenCode 会话归档失败', { session: sid, error: err.message });
        });
      }
      if (result.stopped || controller.signal.aborted) {
        updateSession(this.core, sid, { status: 'cancelled', lastLine: '已停止' });
        this.emitUpdated(sid);
        return;
      }
      // 有排队消息：同一 OpenCode session 继续，不提前提交验收。
      const queue = this.opencodeQueue.get(sid) || [];
      if (result.ok && queue.length) {
        const next = queue.shift();
        if (queue.length) this.opencodeQueue.set(sid, queue);
        else this.opencodeQueue.delete(sid);
        finishMessage();
        await this.runOpenCode(sid, next.text, next.attachments?.files || [], next.autoApprove === true);
        return;
      }
      finishMessage();
      bumpRound(this.core, sid);
      if (result.ok) {
        this.submitForReview(sid, result.lastText || 'OpenCode 已完成', []);
      } else {
        this.failTask(sid, result.error || result.lastText || 'OpenCode 执行失败');
      }
    } catch (err) {
      finishMessage();
      this.failTask(sid, `OpenCode 启动失败：${err.message}`);
    } finally {
      this.opencodeRuns.delete(sid);
    }
  }


  /**
   * HTTP API 模式：轮询 OpenCode 的会话与权限请求。
   * 好处是权限请求不会被非交互模式立刻拒绝，而是变成 NutBot 的授权卡。
   */
  async runOpenCodeApi(sid, prompt, files = [], autoApprove = false) {
    const session = readSession(this.core, sid);
    if (!session) return;
    if (session.autoApprove !== (autoApprove === true)) {
      updateSession(this.core, sid, { autoApprove: autoApprove === true });
      this.emitUpdated(sid);
    }
    const chat = this.chat(sid);
    const runId = randomId('run', 10);
    const controller = new AbortController();
    const startedAt = Date.now();
    const modelConfig = this.core.state?.models?.() || {};
    const configuredModel = modelConfig.default
      ? `${modelConfig.default.provider}/${modelConfig.default.model}`
      : '';
    const model = configuredModel && this.core.opencode.supportsModel?.(configuredModel) ? configuredModel : '';
    this.opencodeRuns.set(sid, { controller, runId, api: true, sessionId: session.workerSessionId || '' });

    let steps = 0;
    let toolCount = 0;
    const usage = { input: 0, output: 0 };
    let lastAssistant = null;
    let lastText = '';
    let lastMessageId = '';
    let openSessionId = session.workerSessionId || '';
    const handledPermissions = new Set();
    const imported = new Set();
    const promptIds = new Set();
    let turnStartedAt = 0;

    const finishMessage = () => {
      if (!lastAssistant) return;
      const updated = {
        ...lastAssistant,
        runMs: Date.now() - startedAt,
        steps,
        toolCount,
        usage,
      };
      this.core.state.set(`thread/msg/${updated.id}`, updated);
      chat.emit({ type: 'message.updated', message: updated });
    };

    const importAssistant = (message) => {
      (message.content || []).forEach((part, index) => {
        if (part?.type === 'text' && String(part.text || '').trim()) {
          lastText = String(part.text);
          lastAssistant = this.appendOpenCodeMessage(sid, {
            role: 'assistant',
            kind: 'text',
            text: lastText,
            externalId: `${message.id}:text:${index}`,
          }, runId);
        } else if (part?.type === 'tool') {
          toolCount += 1;
          const state = part.state || {};
          const content = Array.isArray(state.content)
            ? state.content.filter((item) => item?.type === 'text').map((item) => item.text).join('\n')
            : '';
          const ok = state.status === 'completed';
          const start = part.time?.ran || part.time?.created;
          const end = part.time?.completed;
          this.appendOpenCodeMessage(sid, {
            role: 'tool',
            kind: 'tool',
            tool: String(part.name || 'tool'),
            args: state.input || {},
            ok,
            ms: start && end ? Number(end) - Number(start) : null,
            result: { output: String(content || state.output || '').slice(0, 6000) },
            text: ok
              ? String(content || state.output || `${part.name || 'tool'} 完成`).slice(0, 240)
              : String(state.error?.message || content || `${part.name || 'tool'} 失败`).slice(0, 240),
            externalId: `${message.id}:tool:${index}`,
          }, runId);
        }
      });
      usage.input += Number(message.tokens?.input) || 0;
      usage.output += Number(message.tokens?.output) || 0;
      steps += 1;
    };

    const sleep = (ms) => new Promise((resolve) => {
      let timer = null;
      const onAbort = () => {
        if (timer) clearTimeout(timer);
        resolve();
      };
      timer = setTimeout(() => {
        controller.signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });

    try {
      // 1. 优先复用已有 session；被删掉就重建。
      if (openSessionId) {
        const existing = await this.core.opencode.apiSession(openSessionId).catch(() => null);
        if (!existing) openSessionId = '';
      }
      if (!openSessionId) {
        const [providerID, ...rest] = model.split('/');
        const modelRef = model ? { providerID, id: rest.join('/') } : null;
        const created = await this.core.opencode.apiCreateSession({
          workdir: session.workdir,
          title: session.title,
          model: modelRef,
        });
        openSessionId = created?.id || '';
        if (!openSessionId) throw new Error('OpenCode 没返回 session ID');
        updateSession(this.core, sid, { workerSessionId: openSessionId });
        this.opencodeRuns.set(sid, { controller, runId, api: true, sessionId: openSessionId });
        this.emitUpdated(sid);
      }
      if (model && session.workerModel !== model) {
        updateSession(this.core, sid, { workerModel: model });
        this.emitUpdated(sid);
      }

      // 2. 发 prompt，之后靠轮询拿消息和权限请求。
      const sent = await this.core.opencode.apiPrompt(openSessionId, { text: prompt, files });
      if (sent?.id) promptIds.add(sent.id);
      turnStartedAt = Number(sent?.time?.created) || Date.now();

      let idle = null;
      let failures = 0;
      const deadline = startedAt + 60 * 60 * 1000;
      for (;;) {
        if (controller.signal.aborted) break;
        if (Date.now() > deadline) {
          await this.core.opencode.apiInterrupt(openSessionId);
          throw new Error('OpenCode 运行超过 60 分钟，已中断');
        }

        // 先处理权限，避免会话一直卡着。
        const permissions = await this.core.opencode.apiPermissions(session.workdir).catch(() => []);
        for (const item of permissions) {
          if (item?.sessionID !== openSessionId || handledPermissions.has(item.id)) continue;
          handledPermissions.add(item.id);
          let decision = { approved: autoApprove === true, scope: 'once' };
          if (!autoApprove) {
            decision = await chat.requestApproval({
              tool: 'opencode',
              args: {
                action: item.action,
                resources: item.resources || [],
                ...(item.action === 'shell' ? { command: (item.resources || []).join(' ') } : {}),
              },
            });
          }
          const reply = !decision.approved ? 'reject' : decision.scope === 'session' ? 'always' : 'once';
          await this.core.opencode.apiReplyPermission(
            openSessionId,
            item.id,
            reply,
            decision.approved ? '' : '用户拒绝了这次操作',
          ).catch((err) => {
            this.logger?.warn?.('OpenCode 权限回复失败', { session: sid, error: err.message });
          });
          this.appendOpenCodeMessage(sid, {
            role: 'tool',
            kind: 'tool',
            tool: 'permission',
            args: {
              action: item.action,
              resources: item.resources || [],
              ...(item.action === 'shell' ? { command: (item.resources || []).join(' ') } : {}),
            },
            ok: decision.approved === true,
            text: decision.approved
              ? `已允许 ${item.action}${decision.scope === 'session' ? '（本对话都允许）' : ''}`
              : `已拒绝 ${item.action}`,
            result: { output: (item.resources || []).join('\n').slice(0, 2000) },
          }, runId);
        }

        const messages = await this.core.opencode.apiMessages(openSessionId, 100).catch(() => null);
        if (!messages) {
          failures += 1;
          if (failures >= 5 && !controller.signal.aborted) throw new Error('OpenCode 服务连接中断');
        } else {
          failures = 0;
          const fresh = messages
            .filter((message) => Number(message?.time?.created || 0) >= turnStartedAt)
            .sort((left, right) => Number(left.time?.created || 0) - Number(right.time?.created || 0));
          for (const message of fresh) {
            if (!message?.id || imported.has(message.id)) continue;
            if (message.type === 'idle') {
              imported.add(message.id);
              idle = message;
              continue;
            }
            if (message.type === 'user') {
              imported.add(message.id);
              if (!promptIds.has(message.id) && String(message.text || '').trim()) {
                this.appendOpenCodeMessage(sid, {
                  role: 'user',
                  kind: 'text',
                  text: String(message.text),
                  externalId: message.id,
                }, runId);
              }
              lastMessageId = message.id;
              continue;
            }
            if (message.type !== 'assistant') continue;
            const completed = Boolean(message.time?.completed || message.finish);
            if (!completed) continue;
            imported.add(message.id);
            importAssistant(message);
            lastMessageId = message.id;
          }
        }
        if (idle) break;
        await sleep(this.opencodePollMs);
      }

      if (controller.signal.aborted) {
        await this.core.opencode.apiInterrupt(openSessionId);
        finishMessage();
        updateSession(this.core, sid, { status: 'cancelled', lastLine: '已停止' });
        if (lastMessageId) updateSession(this.core, sid, { workerLastMessageId: lastMessageId });
        this.emitUpdated(sid);
        return;
      }

      // 收尾再补一轮，避免 idle 和最后一条 assistant 消息分两次返回。
      const tail = await this.core.opencode.apiMessages(openSessionId, 100).catch(() => []);
      for (const message of (tail || []).slice().sort((a, b) => Number(a.time?.created || 0) - Number(b.time?.created || 0))) {
        if (message.type !== 'assistant' || imported.has(message.id)) continue;
        if (!message.time?.completed && !message.finish) continue;
        imported.add(message.id);
        importAssistant(message);
        lastMessageId = message.id;
      }
      finishMessage();
      if (lastMessageId) updateSession(this.core, sid, { workerLastMessageId: lastMessageId });

      const outcome = String(idle?.outcome || 'succeeded');
      const ok = !idle || outcome === 'succeeded';
      if (ok) {
        bumpRound(this.core, sid);
        const queue = this.opencodeQueue.get(sid) || [];
        if (queue.length) {
          const next = queue.shift();
          if (queue.length) this.opencodeQueue.set(sid, queue);
          else this.opencodeQueue.delete(sid);
          await this.runOpenCode(sid, next.text, next.attachments?.files || [], next.autoApprove === true);
          return;
        }
        this.submitForReview(sid, lastText || 'OpenCode 已完成', []);
      } else {
        bumpRound(this.core, sid);
        this.failTask(sid, idle?.error?.message || lastText || `OpenCode 执行失败（${outcome}）`);
      }
    } catch (err) {
      finishMessage();
      this.failTask(sid, `OpenCode 执行失败：${err.message}`);
    } finally {
      this.opencodeRuns.delete(sid);
    }
  }


  /** 一轮结束后继续下一轮；由 scheduleContinue 调用。 */
  continueTask(sid, note = '') {
    const session = readSession(this.core, sid);
    if (!session) return false;
    if (['done', 'cancelled', 'blocked', 'review', 'waiting'].includes(session.status)) return false;
    if (session.rounds >= session.maxRounds) {
      this.failTask(sid, `已跑满 ${session.maxRounds} 轮，等你决定`);
      return false;
    }
    if (session.worker === 'opencode' && this.core.opencode?.available()) {
      return this.sendOpenCodeTurn(sid, buildOpenCodeContinuePrompt(session, note), {}, {
        autoApprove: session.autoApprove === true,
      });
    }
    if (session.worker && !['opencode', 'builtin'].includes(session.worker) && this.core.workers?.available(session.worker)) {
      const prompt = this.core.workers.buildPromptContext(session, { note, continuation: true });
      return this.sendWorkerTurn(sid, prompt, {}, { autoApprove: session.autoApprove === true, internal: true });
    }
    const chat = this.chat(sid);
    if (chat.active) return false;
    updateSession(this.core, sid, { status: 'running', decision: null });
    this.emitUpdated(sid);
    const text = buildContinuePrompt(session, note);
    void chat.send({ text, internal: true, autoApprove: session.autoApprove === true }).catch((err) => {
      this.logger?.warn?.('任务续行失败', { session: sid, error: err.message });
      this.failTask(sid, `续行失败：${err.message}`);
    });
    return true;
  }

  /**
   * 从 OpenCode 官方导出补齐外部直接操作产生的消息。
   * 第一次只记录游标（当前 run 已实时写入），之后只导入游标之后的消息。
   */
  async syncOpenCodeSession(sid, options = {}) {
    const session = readSession(this.core, sid);
    if (!session?.workerSessionId || !this.core.opencode?.available()) return { imported: 0, total: 0 };
    const exported = await this.core.opencode.exportSession(session.workerSessionId, session.workdir);
    const messages = Array.isArray(exported?.messages) ? exported.messages : [];
    const lastId = String(session.workerLastMessageId || '');
    const index = lastId ? messages.findIndex((message) => message.id === lastId) : -1;
    const merge = options.merge !== false && Boolean(lastId) && index >= 0;
    const slice = merge ? messages.slice(index + 1) : [];
    let imported = 0;
    for (const message of slice) {
      imported += this.importOpenCodeExport(sid, message);
    }
    const newest = messages.at(-1)?.id || lastId;
    if (newest) updateSession(this.core, sid, { workerLastMessageId: newest });
    this.emitUpdated(sid);
    return { imported, total: messages.length };
  }

  importOpenCodeExport(sid, message) {
    if (!message || typeof message !== 'object') return 0;
    let count = 0;
    if (message.type === 'user' && String(message.text || '').trim()) {
      this.appendOpenCodeMessage(sid, {
        role: 'user',
        kind: 'text',
        text: String(message.text),
        externalId: message.id,
      }, `oc-${message.id}`);
      count += 1;
    }
    if (message.type === 'assistant' && Array.isArray(message.content)) {
      message.content.forEach((part, index) => {
        if (part?.type === 'text' && String(part.text || '').trim()) {
          this.appendOpenCodeMessage(sid, {
            role: 'assistant',
            kind: 'text',
            text: String(part.text),
            externalId: `${message.id}:text:${index}`,
          }, `oc-${message.id}`);
          count += 1;
        } else if (part?.type === 'tool') {
          const state = part.state || {};
          const content = Array.isArray(state.content)
            ? state.content.filter((item) => item?.type === 'text').map((item) => item.text).join('\n')
            : '';
          this.appendOpenCodeMessage(sid, {
            role: 'tool',
            kind: 'tool',
            tool: part.name || 'tool',
            args: state.input || {},
            ok: state.status === 'completed',
            ms: part.time?.end && part.time?.start ? Number(part.time.end) - Number(part.time.start) : null,
            result: { output: String(content || state.output || '').slice(0, 6000) },
            text: String(part.name || 'tool'),
            externalId: `${message.id}:tool:${index}`,
          }, `oc-${message.id}`);
          count += 1;
        }
      });
    }
    return count;
  }

  scheduleContinue(sid) {
    if (!this.autoContinue) return;
    const old = this.continueTimers.get(sid);
    if (old) clearTimeout(old);
    const timer = setTimeout(() => {
      this.continueTimers.delete(sid);
      const latest = readSession(this.core, sid);
      if (!latest || latest.status !== 'running') return;
      if (latest.rounds >= latest.maxRounds) {
        this.failTask(sid, `已跑满 ${latest.maxRounds} 轮，等你决定`);
        return;
      }
      this.continueTask(sid);
    }, Math.max(0, this.continueDelayMs));
    timer.unref?.();
    this.continueTimers.set(sid, timer);
  }

  /** 往会话里塞一句话（不打断当前步）。 */
  message(sid, text, attachments = {}, options = {}) {
    const session = readSession(this.core, sid);
    if (!session) return false;
    if (session.worker === 'opencode' && this.core.opencode?.available()) {
      return this.sendOpenCodeTurn(sid, String(text).slice(0, 4000), attachments, options);
    }
    if (session.worker && !['opencode', 'builtin'].includes(session.worker) && this.core.workers?.available(session.worker)) {
      return this.sendWorkerTurn(sid, String(text).slice(0, 4000), attachments, options);
    }
    const chat = this.chat(sid);
    if (chat.active) {
      // 正在跑：只写历史，下一步会读到。
      chat.append({
        id: randomId('msg', 12),
        role: 'user',
        kind: 'text',
        text: String(text).slice(0, 4000),
        ...(options.replyTo ? { replyTo: options.replyTo } : {}),
        at: new Date().toISOString(),
        deviceId: this.core.deviceId,
        internal: true,
      });
      return true;
    }
    void chat.send({
      text: String(text).slice(0, 4000),
      autoApprove: options.autoApprove === true,
      ...(options.replyTo ? { replyTo: options.replyTo } : {}),
    }).catch(() => {});
    return true;
  }

  /** 主助理发给任务的内部指示（不进用户可见聊天流）。 */
  deliver(sid, text) {
    const session = readSession(this.core, sid);
    if (!session) return false;
    if (session.worker === 'opencode' && this.core.opencode?.available()) {
      return this.sendOpenCodeTurn(sid, String(text).slice(0, 4000), {}, {
        autoApprove: session.autoApprove === true,
      });
    }
    if (session.worker && !['opencode', 'builtin'].includes(session.worker) && this.core.workers?.available(session.worker)) {
      return this.sendWorkerTurn(sid, String(text).slice(0, 4000), {}, {
        autoApprove: session.autoApprove === true,
      });
    }
    const chat = this.chat(sid);
    if (chat.active) {
      chat.append({
        id: randomId('msg', 12),
        role: 'user',
        kind: 'text',
        text: String(text).slice(0, 4000),
        at: new Date().toISOString(),
        deviceId: this.core.deviceId,
        internal: true,
      });
      return true;
    }
    void chat.send({ text: String(text).slice(0, 4000), internal: true }).catch(() => {});
    return true;
  }

  stop(sid) {
    const timer = this.continueTimers.get(sid);
    if (timer) clearTimeout(timer);
    this.continueTimers.delete(sid);
    this.opencodeQueue.delete(sid);
    const run = this.opencodeRuns.get(sid);
    if (run) {
      run.controller.abort();
      const chat = this.chats.get(sid);
      if (chat) {
        for (const item of chat.listApprovals?.() || []) chat.approve(item.id, false, 'once');
      }
      if (run.api && run.sessionId) this.core.opencode?.apiInterrupt?.(run.sessionId);
      return true;
    }
    this.workerQueue.delete(sid);
    const workerRun = this.workerRuns.get(sid);
    if (workerRun) {
      workerRun.controller.abort();
      return true;
    }
    const chat = this.chats.get(sid);
    if (!chat) return false;
    return chat.stop();
  }

  /* ------------------------------ 生命周期 ------------------------------ */

  /** run.end 之后由事件回调。 */
  handleRunEnd(sid, payload) {
    if (sid === MAIN_SESSION) return;
    const session = readSession(this.core, sid);
    if (!session) return;
    const before = session.status;
    let status = before;
    let lastLine = session.lastLine;
    let event = null;

    if (payload?.stopped) {
      status = 'cancelled';
      lastLine = '已停止';
    } else if (!payload?.ok) {
      status = 'blocked';
      lastLine = payload?.error || '出错了';
      event = { type: 'failed', summary: lastLine };
    } else if (['review', 'done', 'blocked', 'cancelled', 'waiting'].includes(before)) {
      // finish_task / report_progress(needs_decision) 已经定好状态，不覆盖。
    } else {
      const nextRounds = session.rounds + 1;
      if (this.autoContinue && nextRounds < session.maxRounds) {
        status = 'running';
        lastLine = `第 ${nextRounds} 轮完成，继续`;
      } else if (nextRounds >= session.maxRounds) {
        status = 'blocked';
        lastLine = `已跑满 ${session.maxRounds} 轮，等你决定`;
        event = { type: 'failed', summary: lastLine };
      } else {
        status = 'waiting';
        lastLine = '这一轮说完了，等下一步';
        event = { type: 'needs_decision', summary: lastLine };
      }
    }

    const terminal = ['waiting', 'review', 'done', 'blocked', 'cancelled'].includes(status);
    const updated = updateSession(this.core, sid, {
      status,
      unread: (session.unread || 0) + (terminal ? 1 : 0),
      lastLine,
    });
    bumpRound(this.core, sid);
    if (event) this.appendEvent(sid, event);
    this.emitUpdated(sid);

    if ((event || status === 'cancelled') && session.notify !== false) this.notifyMain(updated, payload);
    if (status === 'running') this.scheduleContinue(sid);
  }

  /**
   * 进程重启后把「上次还在跑」的任务标成中断，交给主助理/用户决定继续。
   * 不自动跑模型，避免启动时无谓消耗；事件会进入主会话收件箱。
   */
  resumeOnBoot() {
    const interrupted = [];
    const all = this.list().allTasks || this.list().tasks;
    for (const task of all) {
      if (task.status !== 'running' || task.archived) continue;
      const updated = updateSession(this.core, task.id, {
        status: 'waiting',
        workerState: 'idle',
        unread: (task.unread || 0) + 1,
        lastLine: '进程重启，任务中断；回复「继续」恢复',
      });
      this.appendEvent(task.id, { type: 'failed', summary: '进程重启，任务中断' });
      this.emitUpdated(task.id);
      interrupted.push(updated);
    }
    this.rebuildSerialQueues();
    return interrupted;
  }

  /** 重启后按 serialGroup/serialIndex 重建串行队列；没有在跑/待审的任务就接上第一棒。 */
  rebuildSerialQueues() {
    this.serialQueues.clear();
    const groups = new Map();
    for (const task of this.list().tasks) {
      if (!task.serialGroup) continue;
      const queue = groups.get(task.serialGroup) || [];
      queue.push(task);
      groups.set(task.serialGroup, queue);
    }
    for (const [group, tasks] of groups) {
      tasks.sort((a, b) => (a.serialIndex || 0) - (b.serialIndex || 0));
      this.serialQueues.set(group, tasks.map((task) => task.id));
      const blocked = tasks.some((task) => ['running', 'waiting', 'review'].includes(task.status));
      if (blocked) continue;
      const next = tasks.find((task) => task.status === 'idle');
      if (next) this.start(next.id);
    }
  }

  /** 任务要权限 / 要决策时，上报事件并点亮主会话。 */
  handleWaiting(sid, reason) {
    if (sid === MAIN_SESSION) return;
    const session = readSession(this.core, sid);
    if (!session) return;
    const summary = String(reason || '需要你决定').slice(0, 200);
    const updated = updateSession(this.core, sid, {
      status: 'waiting',
      unread: (session.unread || 0) + 1,
      lastLine: summary,
      decision: { question: summary, detail: '', options: [], at: new Date().toISOString() },
    });
    this.appendEvent(sid, { type: 'needs_decision', summary });
    this.emitUpdated(sid);
    this.notifyMain(updated, { error: summary });
  }

  /** 审批结束（允许/拒绝/超时）后回到 running，避免整轮结束被当成「等你决定」。 */
  handleApprovalResolved(sid) {
    if (sid === MAIN_SESSION) return;
    const session = readSession(this.core, sid);
    if (!session || session.status !== 'waiting') return;
    if (!String(session.lastLine || '').startsWith('要权限')) return;
    updateSession(this.core, sid, { status: 'running', lastLine: '审批已处理，继续', decision: null });
    this.emitUpdated(sid);
  }

  /**
   * 任务主动上报阶段进展或待决策。
   * @param {string} sid
   * @param {{ type?: string, summary?: string, data?: any, options?: any[] }} [progress]
   */
  reportProgress(sid, progress = {}) {
    const { type = 'progress', summary = '', data, options } = progress;
    const session = readSession(this.core, sid);
    if (!session) throw new Error('会话不存在');
    const eventType = ['progress', 'needs_decision', 'blocked'].includes(type) ? type : 'progress';
    const text = String(summary || '').slice(0, 300);
    const payload = {
      ...(data && typeof data === 'object' ? data : {}),
      ...(Array.isArray(options) && options.length ? { options } : {}),
    };
    const event = this.appendEvent(sid, {
      type: eventType,
      summary: text,
      ...(Object.keys(payload).length ? { data: payload } : {}),
    });
    if (eventType === 'progress') {
      updateSession(this.core, sid, { lastLine: text || session.lastLine });
      this.emitUpdated(sid);
      return event;
    }
    const updated = updateSession(this.core, sid, {
      status: eventType === 'blocked' ? 'blocked' : 'waiting',
      unread: (session.unread || 0) + 1,
      lastLine: text || (eventType === 'blocked' ? '任务卡住了' : '需要你决定'),
      decision: {
        question: text || (eventType === 'blocked' ? '任务卡住了，怎么处理？' : '需要你决定'),
        detail: String(data?.detail || '').slice(0, 1000),
        options: Array.isArray(options) ? options : [],
        at: event.at,
      },
    });
    this.emitUpdated(sid);
    this.notifyMain(updated, { error: text });
    return event;
  }

  /** 用户对「待决策/错误」会话的直接回复：消费事件、恢复 running，并把选择交给任务。 */
  reply(sid, text = '', options = {}) {
    const session = readSession(this.core, sid);
    if (!session) throw new Error('会话不存在');
    const content = String(text || '').trim();
    if (!content) throw new Error('要回复什么');
    this.consumeEvents(sid);
    const updated = updateSession(this.core, sid, {
      status: 'running',
      unread: 0,
      lastLine: content.slice(0, 120),
      decision: null,
      ...(options.autoApprove !== undefined ? { autoApprove: options.autoApprove === true } : {}),
    });
    this.emitUpdated(sid);
    this.message(sid, `[用户决定] ${content}`, {}, options);
    return updated;
  }

  /** 任务做完，提交主助理验收（不是直接 done）。 */
  submitForReview(sid, note = '', checks = []) {
    const session = readSession(this.core, sid);
    if (!session) throw new Error('会话不存在');
    const activeChildren = listSubagents(this.core, sid)
      .filter((child) => !child.archived && ['idle', 'running'].includes(child.status));
    if (activeChildren.length) {
      throw new N0tsError(`还有 ${activeChildren.length} 个子 Agent 在跑，先 wait_subagents 收结果`, {
        code: 'subagent_busy',
        status: 409,
      });
    }
    const summary = String(note || '任务提交验收').slice(0, 200);
    const updated = updateSession(this.core, sid, {
      status: 'review',
      unread: (session.unread || 0) + 1,
      lastLine: summary,
      acceptanceChecks: checks,
      decision: null,
    });
    this.appendEvent(sid, {
      type: 'done',
      summary: checks.length ? `${summary}（自检 ${checks.filter((item) => item?.ok).length}/${checks.length} 项）` : summary,
    });
    this.emitUpdated(sid);
    this.notifyMain(updated, {});
    this.advanceSerial(sid);
    return updated;
  }

  failTask(sid, note = '') {
    const session = readSession(this.core, sid);
    if (!session) return null;
    const summary = String(note || '任务失败').slice(0, 200);
    const updated = updateSession(this.core, sid, {
      status: 'blocked',
      unread: (session.unread || 0) + 1,
      lastLine: summary,
      decision: null,
    });
    this.appendEvent(sid, { type: 'blocked', summary });
    this.emitUpdated(sid);
    this.notifyMain(updated, { error: summary });
    this.advanceSerial(sid);
    return updated;
  }

  /**
   * 主助理验收：accept 通过、rework 打回重做、continue 让它继续。
   * 打回时如果预算已用完，额外给 5 轮，避免“刚打回就超预算”。
   */
  review(sid, decision = 'accept', note = '', checks = []) {
    const task = readSession(this.core, sid);
    if (!task) throw new Error('任务不存在');
    const action = String(decision || '').toLowerCase();
    const incoming = Array.isArray(checks) ? checks : [];
    const effectiveChecks = incoming.length ? incoming : (task.acceptanceChecks || []);
    if (['accept', 'approve', 'done', 'pass'].includes(action)) {
      const items = acceptanceItems(task.acceptance);
      const isExternalWorker = Boolean(task.worker && task.worker !== 'builtin');
      let finalChecks = effectiveChecks;
      if (items.length) {
        const byItem = new Map(effectiveChecks.map((check) => [normalizeAcceptanceItem(check?.item), check]));
        const missing = items.filter((item, index) => {
          const hit = byItem.get(normalizeAcceptanceItem(item))
            || (effectiveChecks.length === items.length ? effectiveChecks[index] : null);
          // 条件型/无法验证的条目允许显式标记 skipped，而不是逼模型伪造 ok。
          return !(hit && (hit.ok === true || hit.skipped === true || hit.ok === 'na'));
        });
        // 外部 CLI（Codex / Claude Code / Gemini 等）不会主动回传内部 acceptanceChecks 数组，
        // 只要它已完成并由主助理/用户显式 accept，自动补齐确认项，避免永远卡在「待验收」。
        if (missing.length && !isExternalWorker) {
          throw new N0tsError(`还有 ${missing.length} 条验收项没有通过：${missing.slice(0, 4).join('；')}`, {
            code: 'acceptance_incomplete',
            status: 400,
          });
        }
        if (missing.length && isExternalWorker) {
          finalChecks = items.map((item) => ({
            item,
            ok: true,
            evidence: String(note || task.lastLine || '外部执行器已完成').slice(0, 160),
          }));
        }
      }
      this.consumeEvents(sid);
      const passed = items.length ? `${items.length}/${items.length} 项通过` : '验收通过';
      const updated = updateSession(this.core, sid, {
        status: 'done',
        unread: 0,
        lastLine: String(note || passed).slice(0, 200),
        acceptanceChecks: finalChecks,
        decision: null,
      });
      this.appendEvent(sid, { type: 'progress', summary: `验收通过：${note || passed}`, consumed: true });
      this.emitUpdated(sid);
      if (task.parentId === MAIN_SESSION) this.notifyPrimary(`《${task.title}》已完成：${note || passed}`);
      this.advanceSerial(sid);
      return updated;
    }
    if (['rework', 'reject', 'redo'].includes(action)) {
      this.consumeEvents(sid);
      const reason = String(note || '请按验收标准修改后重新提交').slice(0, 300);
      const maxRounds = task.rounds >= task.maxRounds
        ? Math.min(120, task.maxRounds + 5)
        : task.maxRounds;
      const updated = updateSession(this.core, sid, {
        status: 'running',
        unread: 0,
        lastLine: `打回：${reason}`,
        maxRounds,
        acceptanceChecks: effectiveChecks,
        decision: null,
      });
      this.appendEvent(sid, { type: 'progress', summary: `主助理打回：${reason}`, consumed: true });
      this.emitUpdated(sid);
      this.deliver(sid, `[主助理打回] ${reason}。请按意见修改，完成后再次调用 finish_task 提交验收。`);
      return updated;
    }
    if (action === 'continue') {
      this.consumeEvents(sid);
      const reason = String(note || '').slice(0, 300);
      const maxRounds = task.rounds >= task.maxRounds
        ? Math.min(120, task.maxRounds + 5)
        : task.maxRounds;
      updateSession(this.core, sid, { status: 'running', unread: 0, maxRounds, lastLine: reason || task.lastLine, decision: null });
      this.emitUpdated(sid);
      this.deliver(sid, reason
        ? `[主助理指示] ${reason}。继续推进，完成后调用 finish_task 提交验收。`
        : '[主助理] 继续推进，完成后调用 finish_task 提交验收。');
      return readSession(this.core, sid);
    }
    throw new Error(`不支持的验收动作：${decision}`);
  }

  emitUpdated(sid) {
    const session = readSession(this.core, sid);
    if (!session) return;
    this.core.events.emit('chat.event', { type: 'session.updated', sessionId: sid, session });
  }

  /** 主要渠道推送：没有主要渠道或绑定在别的设备时静默跳过。 */
  notifyPrimary(text) {
    const channels = this.core.channels;
    if (!channels?.outbound) return;
    void channels.outbound(String(text || '').slice(0, 2000), { source: 'task' });
  }

  /** 往主会话插一张卡片；主会话空闲就让助理读事件并做管理决策。 */
  notifyMain(task, payload) {
    // 子 Agent 的结果只回到父会话；主助理和用户不该被每个子 Agent 刷屏。
    if (task?.parentId && task.parentId !== MAIN_SESSION) {
      if (['review', 'blocked', 'waiting'].includes(task.status)) {
        const parent = readSession(this.core, task.parentId);
        if (parent) {
          const reason = task.status === 'review'
            ? '提交了验收'
            : task.status === 'blocked'
              ? '卡住了'
              : '需要你决定';
          this.deliver(task.parentId, `[子 Agent] 《${task.title}》${reason}：${task.lastLine || payload?.error || ''}。用 read_subagent 看结果，用 review_subagent 验收。`);
        }
      }
      return;
    }
    const main = this.main;
    const status = task.status;
    const title = task.title || task.id;
    const headline = status === 'review'
      ? `《${title}》提交验收：${task.lastLine || '请检查是否符合验收标准'}`
      : status === 'blocked'
        ? `《${title}》卡住了：${task.lastLine || payload?.error || '没有完成'}`
        : status === 'done'
          ? `《${title}》完成了。`
          : status === 'cancelled'
            ? `《${title}》已停止。`
            : `《${title}》需要你决定：${task.lastLine || '停下来了'}`;

    // 外部渠道通知（QQ/飞书等）照常推送
    this.notifyPrimary(headline);

    // 1. waiting 且是“要权限”（如要权限：run）：审批卡片已直接弹在界面上，不再往主对话插冗余横幅，也不唤醒大模型废话。
    const isPermissionWait = status === 'waiting' && /^要权限[：:]/.test(String(task.lastLine || payload?.error || ''));
    if (isPermissionWait) return;

    // 2. review（子任务提交验收）：属于助理内部交接，不往主对话插生硬的机器横幅，直接静默唤醒主助理验收后用一句人话汇报。
    if (status !== 'review') {
      const message = {
        id: randomId('msg', 12),
        role: 'assistant',
        kind: 'text',
        text: headline,
        ...(task.originMessageId
          ? {
              replyTo: {
                messageId: task.originMessageId,
                targetSessionId: task.id,
                title: task.title,
                quote: task.originQuote || task.objective || task.title,
              },
            }
          : {}),
        taskCard: {
          id: task.id,
          title: task.title,
          status: task.status,
          summary: task.lastLine,
          worker: task.worker,
          workerLabel: task.workerLabel,
        },
        at: new Date().toISOString(),
        deviceId: this.core.deviceId,
        internal: false,
      };
      main.append(message);
      main.emit({ type: 'message', message });
    }
    if (main.active) return;

    const events = this.pendingEvents(8).map((event) => {
      const owner = readSession(this.core, event.sessionId);
      return `- [${event.type}] ${owner?.title || event.sessionId}：${event.summary}`;
    });
    const instruction = status === 'review'
      ? '这是验收请求：按任务验收标准检查；通过调用 review_task（decision=accept），不通过调用 reject_task 并写清原因。'
      : status === 'blocked'
        ? '任务卡住了，用一句话简洁告知用户卡在哪里及需要什么协助。'
        : '先看事件，决定继续、打回或用一句话向用户汇报。';
    const text = [
      `[会话事件] ${headline}`,
      events.length ? `待处理事件：\n${events.join('\n')}` : '',
      instruction,
      '处理完用一句话向用户汇报；不要把所有细节倒出来。',
    ].filter(Boolean).join('\n');
    void main.send({ text, internal: true }).catch(() => {});
  }
}

function safeFolderName(value) {
  const name = String(value || '任务')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .replace(/[. ]+$/g, '');
  return name || '任务';
}

function buildWorkerPrompt(session) {
  return [
    `你是 NutBot 派出的执行 Agent，在真实项目目录里完成任务。`,
    `任务：${session.title}`,
    `目标：${session.objective}`,
    session.acceptance ? `验收标准：${session.acceptance}` : '',
    session.workdir ? `工作目录：${session.workdir}` : '',
    session.device ? `目标设备：${session.device}` : '',
    '直接动手，不要只给方案。先读项目，再改，改完运行测试/构建/类型检查；失败就修到通过。',
    '只改和任务相关的文件，不要修改工作目录外的文件。',
    '完成后用一段话总结：改了哪些文件、运行了什么命令、结果是什么、还有什么风险。',
  ].filter(Boolean).join('\n');
}

function buildOpenCodePrompt(session) {
  return [
    '你是 NutBot 派出的执行 Agent，在真实项目目录里完成任务。',
    `任务：${session.title}`,
    `目标：${session.objective}`,
    session.acceptance ? `验收标准：${session.acceptance}` : '',
    session.workdir ? `工作目录：${session.workdir}` : '',
    session.device ? `目标设备：${session.device}` : '',
    '直接动手，不要只给方案。先读项目，再改，改完运行测试/构建/类型检查；失败就修到通过。',
    '只改和任务相关的文件，不要修改工作目录外的文件。',
    '完成后用一段话总结：改了哪些文件、运行了什么命令、结果是什么、还有什么风险。',
  ].filter(Boolean).join('\n');
}

function buildOpenCodeContinuePrompt(session, note = '') {
  return [
    `继续任务《${session.title}》。`,
    `目标：${session.objective}`,
    session.acceptance ? `验收标准：${session.acceptance}` : '',
    session.lastLine ? `最近进展：${session.lastLine}` : '',
    note ? `主助理指示：${note}` : '继续推进，完成后总结改动和验证结果。',
    '不要重复已经完成的工作；如果缺少证据，补跑测试/构建并给出结果。',
  ].filter(Boolean).join('\n');
}

function buildTaskPrompt(session) {
  const checklist = acceptanceItems(session.acceptance);
  return [
    `你现在在一个独立的任务会话里，任务是《${session.title}》。`,
    session.employeeName ? `执行员工：${session.employeeName}（${session.roleName || '通用'}）${session.modelLabel ? `，模型 ${session.modelLabel}` : ''}。` : '',
    `目标：${session.objective}`,
    session.acceptance ? `验收标准：${session.acceptance}` : '',
    checklist.length ? `验收清单：\n${checklist.map((item, index) => `${index + 1}. ${item}`).join('\n')}` : '',
    session.workdir ? `工作目录：${session.workdir}` : '',
    session.device ? `目标设备：${session.device}。带 device 参数的工具默认落到这台设备，除非任务明确要求另一台。` : '',
    `预算：最多 ${session.maxRounds} 轮。`,
    '工作方法：',
    '- 先看现状：list_dir / glob / grep 找文件，read_file 读相关代码，再动手；不要凭记忆猜。',
    '- 3 步以上先 todo_write 列计划，完成一步更新一步。',
    '- 改已有文件优先 edit_file 精确替换；新建或整体重写才用 write_file。',
    '- 每次改完跑测试/构建/类型检查；失败读错误、修、再跑，直到通过。',
    '- 只改和任务相关的代码，保持项目风格；不要顺手重构或删无关文件。',
    '- 不要跑一两步就停；持续做到目标完成，或确实需要用户决定。',
    session.depth < MAX_SUBAGENT_DEPTH
      ? '- 如果任务里有互相独立、可并行的子问题，用 spawn_subagent 一次开多个子 Agent；它们只回摘要。开完用 wait_subagents 收结果，用 review_subagent 验收，再汇总。不要为简单的一步操作开子 Agent。'
      : '',
    '需要用户拍板时调用 report_progress(type=needs_decision)：summary 写问题，detail 写背景，options 给 2-4 个具体选项（label + detail），然后停下。',
    '完成后调用 finish_task（status=done）提交验收；checks 必须逐条覆盖验收清单，ok 表示是否通过，evidence 写具体命令/输出/文件路径；条件型/确实不适用的条目写 skipped=true，不要伪造。',
    '做不下去调用 finish_task（status=blocked）说明卡在哪。',
  ]
    .filter(Boolean)
    .join('\n');
}

function insidePath(root, target) {
  const rel = relative(resolve(root), resolve(String(target)));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function buildContinuePrompt(session, note = '') {
  return [
    `[任务续行] 继续推进《${session.title}》，当前第 ${session.rounds + 1}/${session.maxRounds} 轮。`,
    session.employeeName ? `执行员工：${session.employeeName}（${session.roleName || '通用'}）。` : '',
    `目标：${session.objective}`,
    session.acceptance ? `验收标准：${session.acceptance}` : '',
    session.device ? `目标设备：${session.device}。工具默认落到这台设备。` : '',
    session.lastLine ? `最近进展：${session.lastLine}` : '',
    note ? `主助理指示：${note}` : '',
    '先看当前计划和最近结果，做下一步；改完要验证，不要只写代码。',
    session.depth < MAX_SUBAGENT_DEPTH
      ? '有互相独立的子问题可 spawn_subagent 并行，完成后 wait_subagents 收结果并 review_subagent 验收。'
      : '',
    '有阶段成果调用 report_progress；需要用户决定调用 report_progress(needs_decision)，带上 2-4 个 options 后停下；做完调用 finish_task 提交验收。',
  ]
    .filter(Boolean)
    .join('\n');
}
