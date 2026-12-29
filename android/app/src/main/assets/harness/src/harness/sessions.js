/**
 * 会话：主会话只有一个，任务会话由助理自己开。
 *
 * 存储：
 *   session/<sid>        { id, title, kind, status, owner, objective, acceptance, workdir, budget, rounds, ... }
 *   消息仍然是 thread/msg/<id>，但每条带 sessionId（老的没有就当 main）
 *
 * 这样老数据不用迁移，新会话只是多一个维度过滤。
 */
import { randomId } from '../core/ids.js';
import { N0tsError } from '../core/errors.js';

export const SESSION_PREFIX = 'session/';
export const SESSION_EVENT_PREFIX = 'session-event/';
export const MAIN_SESSION = 'main';
export const MAX_ACTIVE_TASKS = 8;

export const SESSION_STATES = ['idle', 'running', 'waiting', 'review', 'done', 'blocked', 'cancelled'];
export const SESSION_EVENT_TYPES = ['progress', 'needs_decision', 'blocked', 'done', 'failed'];
/** 顶层会话最多 8 个；子 Agent 另算，但总并发有上限。 */
export const MAX_ACTIVE_SUBAGENTS = 100;
/** 单个会话最多直接开 100 个子 Agent，够做大规模并行 fan-out。 */
export const MAX_CHILDREN_PER_AGENT = 100;
/** 根任务 depth=0，子 Agent depth=1，最多再往下两层。 */
export const MAX_SUBAGENT_DEPTH = 2;

function workerId(value) {
  const id = String(value || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
  return id === 'builtin' ? '' : id;
}

/** 读一个会话。 */
export function readSession(core, sid) {
  const value = core.state.get(`${SESSION_PREFIX}${sid}`, null);
  if (!value || typeof value !== 'object') return null;
  return normalizeSession(value, sid);
}

function normalizeSession(value, sid) {
  return {
    id: String(value.id || sid),
    title: String(value.title || '未命名任务'),
    kind: value.kind === 'main' ? 'main' : 'task',
    status: SESSION_STATES.includes(value.status) ? value.status : 'idle',
    owner: value.owner === 'user' ? 'user' : 'assistant',
    objective: String(value.objective || ''),
    acceptance: String(value.acceptance || ''),
    acceptanceChecks: Array.isArray(value.acceptanceChecks)
      ? value.acceptanceChecks.slice(0, 20).map((item) => ({
        ...item,
        skipped: item?.skipped === true,
      }))
      : [],
    serialGroup: String(value.serialGroup || ''),
    serialIndex: Number.isFinite(value.serialIndex) ? Number(value.serialIndex) : 0,
    worker: workerId(value.worker),
    workerRequested: workerId(value.workerRequested),
    workerLabel: String(value.workerLabel || '').slice(0, 60),
    workerVersion: String(value.workerVersion || '').slice(0, 60),
    workerState: ['idle', 'starting', 'running', 'waiting', 'fallback', 'done', 'error'].includes(value.workerState)
      ? value.workerState
      : 'idle',
    workerNote: String(value.workerNote || '').slice(0, 300),
    workerSessionId: String(value.workerSessionId || ''),
    workerModel: String(value.workerModel || '').slice(0, 120),
    workerLastMessageId: String(value.workerLastMessageId || ''),
    employeeId: String(value.employeeId || '').slice(0, 60),
    employeeName: String(value.employeeName || '').slice(0, 40),
    roleName: String(value.roleName || value.role || '').slice(0, 40),
    model: String(value.model || '').slice(0, 160),
    modelLabel: String(value.modelLabel || '').slice(0, 160),
    autoApprove: value.autoApprove === true,
    workdir: String(value.workdir || ''),
    device: String(value.device || ''),
    notify: value.notify !== false,
    archived: Boolean(value.archived),
    unread: Number(value.unread) || 0,
    lastLine: String(value.lastLine || ''),
    rounds: Number(value.rounds) || 0,
    maxRounds: Number(value.maxRounds) || 20,
    parentId: value.parentId || MAIN_SESSION,
    rootId: value.rootId || (value.parentId && value.parentId !== MAIN_SESSION ? String(value.parentId) : ''),
    depth: Math.max(0, Number(value.depth) || (value.parentId && value.parentId !== MAIN_SESSION ? 1 : 0)),
    role: String(value.role || '').slice(0, 40),
    isSubagent: Boolean(value.parentId && value.parentId !== MAIN_SESSION),
    createdAt: value.createdAt || new Date().toISOString(),
    updatedAt: value.updatedAt || new Date().toISOString(),
    ...(value.decision && typeof value.decision === 'object'
      ? {
        decision: {
          question: String(value.decision.question || '').slice(0, 300),
          detail: String(value.decision.detail || '').slice(0, 1000),
          options: Array.isArray(value.decision.options)
            ? value.decision.options.slice(0, 6).map((option) => ({
              label: String(option?.label || '').slice(0, 120),
              detail: String(option?.detail || '').slice(0, 300),
            })).filter((option) => option.label)
            : [],
          at: value.decision.at || value.updatedAt || new Date().toISOString(),
        },
      }
      : {}),
  };
}

export function saveSession(core, session, options = {}) {
  const next = options.touch === false
    ? { ...session }
    : { ...session, updatedAt: new Date().toISOString() };
  core.state.set(`${SESSION_PREFIX}${next.id}`, next);
  core.kick?.();
  return next;
}

/** 主会话不存在时补一个（老数据升级）。 */
export function ensureMainSession(core) {
  const existing = readSession(core, MAIN_SESSION);
  if (existing) return existing;
  return saveSession(core, {
    id: MAIN_SESSION,
    title: '主会话',
    kind: 'main',
    status: 'idle',
    owner: 'user',
    objective: '',
    acceptance: '',
    workdir: '',
    notify: false,
    unread: 0,
    lastLine: '',
    rounds: 0,
    maxRounds: 0,
    parentId: '',
    createdAt: new Date().toISOString(),
  });
}

/** 所有会话，主会话永远排第一；任务按创建时间稳定排序（点谁都不会跳到前面）。 */
export function listSessions(core) {
  const items = core.state
    .memory
    .list({ prefix: SESSION_PREFIX, limit: 500 })
    .filter((entry) => {
      const id = entry.key.slice(SESSION_PREFIX.length);
      // session/ 下还有 session/todo/... 这类附属 key，不能当成会话。
      return id === MAIN_SESSION || id.startsWith('task_');
    })
    .map((entry) => normalizeSession(entry.value, entry.key.slice(SESSION_PREFIX.length)));
  const main = items.find((item) => item.id === MAIN_SESSION) || null;
  const allTasks = items
    .filter((item) => item.id !== MAIN_SESSION)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  // 顶层任务是会话列表看到的；子 Agent 只属于父会话。
  const tasks = allTasks.filter((item) => item.parentId === MAIN_SESSION);
  const subagents = allTasks.filter((item) => item.parentId !== MAIN_SESSION);
  return { main, tasks, subagents, allTasks, archived: tasks.filter((item) => item.archived) };
}

export function activeTaskCount(core) {
  return listSessions(core).tasks
    .filter((item) => !item.archived && ['running', 'waiting', 'idle'].includes(item.status)).length;
}

export function activeSubagentCount(core) {
  return listSessions(core).subagents
    .filter((item) => !item.archived && ['running', 'waiting', 'idle'].includes(item.status)).length;
}

export function listSubagents(core, parentId) {
  const parent = String(parentId || '');
  return listSessions(core).subagents.filter((item) => item.parentId === parent);
}

/** 会话目录：给模型看的一小段，控制 token。 */
export function sessionDirectory(core, { limit = 10, currentId = MAIN_SESSION } = {}) {
  const { tasks } = listSessions(core);
  const visible = tasks.filter((task) => !task.archived);
  if (!visible.length) return '';
  const lines = visible.slice(0, limit).map((task) => {
    const mark = task.id === currentId ? '（当前）' : '';
    const status = {
      idle: '排队', running: '进行中', waiting: '等你决定', done: '已完成', blocked: '卡住', cancelled: '已取消',
    }[task.status] || task.status;
    const tail = task.lastLine ? ` · 最近：${task.lastLine.slice(0, 40)}` : '';
    return `- ${task.title}${mark} · ${status} ${task.rounds}/${task.maxRounds}${tail}`;
  });
  const more = visible.length > limit ? `\n- 还有 ${visible.length - limit} 个更早的任务（可用 list_tasks 查看）` : '';
  return lines.join('\n') + more;
}

/** 把验收标准文本拆成可勾选条目：换行/分号分隔，去掉序号和列表符号。 */
/** 验收项归一化：忽略编号、空白和末尾标点，避免“少一个句号就判不过”。 */
export function normalizeAcceptanceItem(value = '') {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/^\s*(?:[-*•]|\d+[.)、])\s*/, '')
    .replace(/[。.!！?？;；]+$/, '')
    .trim();
}

export function acceptanceItems(acceptance = '') {
  return String(acceptance || '')
    .split(/[\n;；]+/)
    .map((item) => normalizeAcceptanceItem(item))
    .filter(Boolean)
    .slice(0, 12);
}

export function createTask(core, input = {}) {
  const objective = String(input.objective || '').trim();
  if (!objective) throw badInput('任务要有目标');
  const title = String(input.title || objective).trim().slice(0, 40) || '未命名任务';
  const parentId = String(input.parentId || MAIN_SESSION);
  const parent = parentId === MAIN_SESSION ? null : readSession(core, parentId);
  if (parentId !== MAIN_SESSION && !parent) throw badInput('父会话不存在，不能创建子 Agent');
  if (parent) {
    if (parent.depth + 1 > MAX_SUBAGENT_DEPTH) {
      throw new N0tsError(`子 Agent 最多 ${MAX_SUBAGENT_DEPTH} 层，已经到底了`, {
        code: 'subagent_depth_limit',
        status: 429,
      });
    }
    if (listSubagents(core, parentId).filter((item) => !item.archived && !['done', 'cancelled'].includes(item.status)).length >= MAX_CHILDREN_PER_AGENT) {
      throw new N0tsError(`这个会话最多同时带 ${MAX_CHILDREN_PER_AGENT} 个子 Agent`, {
        code: 'subagent_limit',
        status: 429,
      });
    }
    if (activeSubagentCount(core) >= MAX_ACTIVE_SUBAGENTS) {
      throw new N0tsError(`同时最多 ${MAX_ACTIVE_SUBAGENTS} 个子 Agent 在跑，先等一批结束`, {
        code: 'subagent_limit',
        status: 429,
      });
    }
  } else if (activeTaskCount(core) >= MAX_ACTIVE_TASKS) {
    throw new N0tsError(`同时最多 ${MAX_ACTIVE_TASKS} 个任务在跑，先等一个结束`, { code: 'task_limit', status: 429 });
  }
  const id = randomId('task', 8);
  const depth = parent ? parent.depth + 1 : 0;
  const rootId = parent ? (parent.rootId || parent.id) : id;
  const session = saveSession(core, {
    id,
    title,
    kind: 'task',
    status: 'idle',
    owner: input.owner === 'user' ? 'user' : 'assistant',
    objective: objective.slice(0, 600),
    acceptance: String(input.acceptance || '').slice(0, 400),
    serialGroup: String(input.serialGroup || ''),
    serialIndex: Number(input.serialIndex) || 0,
    workdir: String(input.workdir || '').slice(0, 400),
    worker: workerId(input.worker),
    workerRequested: workerId(input.workerRequested),
    workerLabel: String(input.workerLabel || '').slice(0, 60),
    workerVersion: String(input.workerVersion || '').slice(0, 60),
    workerState: ['idle', 'starting', 'running', 'waiting', 'fallback', 'done', 'error'].includes(input.workerState)
      ? input.workerState
      : 'idle',
    workerNote: String(input.workerNote || '').slice(0, 300),
    workerSessionId: '',
    workerModel: '',
    workerLastMessageId: '',
    employeeId: String(input.employeeId || '').slice(0, 60),
    employeeName: String(input.employeeName || '').slice(0, 40),
    roleName: String(input.roleName || input.role || '').slice(0, 40),
    model: String(input.model || '').slice(0, 160),
    modelLabel: String(input.modelLabel || '').slice(0, 160),
    autoApprove: input.autoApprove === true,
    device: String(input.device || '').slice(0, 120),
    notify: input.notify !== false,
    unread: 0,
    lastLine: '',
    rounds: 0,
    maxRounds: Math.min(60, Math.max(1, Number(input.maxRounds) || 20)),
    parentId,
    rootId,
    depth,
    role: String(input.role || '').slice(0, 40),
    originMessageId: String(input.originMessageId || '').slice(0, 80),
    originQuote: String(input.originQuote || '').slice(0, 240),
    createdAt: new Date().toISOString(),
  });
  return session;
}

export function updateSession(core, sid, patch = {}, options = {}) {
  const session = readSession(core, sid);
  if (!session) throw badInput('会话不存在');
  const next = /** @type {any} */ ({ ...session });
  if (patch.status !== undefined) {
    if (!SESSION_STATES.includes(patch.status)) throw badInput(`不支持的状态：${patch.status}`);
    next.status = patch.status;
  }
  if (patch.title !== undefined) next.title = String(patch.title).slice(0, 40) || next.title;
  if (patch.lastLine !== undefined) next.lastLine = String(patch.lastLine).slice(0, 120);
  if (patch.unread !== undefined) next.unread = Math.max(0, Number(patch.unread) || 0);
  if (patch.rounds !== undefined) next.rounds = Math.max(0, Number(patch.rounds) || 0);
  if (patch.maxRounds !== undefined) next.maxRounds = Math.min(120, Math.max(1, Number(patch.maxRounds) || next.maxRounds));
  if (patch.notify !== undefined) next.notify = Boolean(patch.notify);
  if (patch.device !== undefined) next.device = String(patch.device).slice(0, 120);
  if (patch.worker !== undefined) next.worker = workerId(patch.worker);
  if (patch.workerRequested !== undefined) next.workerRequested = workerId(patch.workerRequested);
  if (patch.workerLabel !== undefined) next.workerLabel = String(patch.workerLabel || '').slice(0, 60);
  if (patch.workerVersion !== undefined) next.workerVersion = String(patch.workerVersion || '').slice(0, 60);
  if (patch.workerState !== undefined) {
    next.workerState = ['idle', 'starting', 'running', 'waiting', 'fallback', 'done', 'error'].includes(patch.workerState)
      ? patch.workerState
      : next.workerState || 'idle';
  }
  if (patch.workerNote !== undefined) next.workerNote = String(patch.workerNote || '').slice(0, 300);
  if (patch.workerSessionId !== undefined) next.workerSessionId = String(patch.workerSessionId || '').slice(0, 120);
  if (patch.workerModel !== undefined) next.workerModel = String(patch.workerModel || '').slice(0, 120);
  if (patch.workerLastMessageId !== undefined) next.workerLastMessageId = String(patch.workerLastMessageId || '').slice(0, 120);
  if (patch.employeeId !== undefined) next.employeeId = String(patch.employeeId || '').slice(0, 60);
  if (patch.employeeName !== undefined) next.employeeName = String(patch.employeeName || '').slice(0, 40);
  if (patch.roleName !== undefined) next.roleName = String(patch.roleName || '').slice(0, 40);
  if (patch.model !== undefined) next.model = String(patch.model || '').slice(0, 160);
  if (patch.modelLabel !== undefined) next.modelLabel = String(patch.modelLabel || '').slice(0, 160);
  if (patch.autoApprove !== undefined) next.autoApprove = patch.autoApprove === true;
  if (patch.acceptanceChecks !== undefined) {
    next.acceptanceChecks = Array.isArray(patch.acceptanceChecks)
      ? patch.acceptanceChecks.slice(0, 20).map((item) => ({
        item: String(item?.item || '').slice(0, 200),
        // 保留三态：true / false / 'na'。只写 Boolean 会把“不适用”吞成失败。
        ok: item?.ok === true ? true : item?.ok === 'na' ? 'na' : false,
        skipped: item?.skipped === true,
        evidence: String(item?.evidence || '').slice(0, 500),
        at: item?.at || new Date().toISOString(),
      })).filter((item) => item.item)
      : [];
  }
  if (patch.decision !== undefined) {
    if (patch.decision === null) {
      delete next.decision;
    } else {
      const raw = patch.decision || {};
      const options = Array.isArray(raw.options)
        ? raw.options.slice(0, 6).map((option) => {
          if (typeof option === 'string') return { label: option.slice(0, 120), detail: '' };
          return {
            label: String(option?.label || option?.title || '').slice(0, 120),
            detail: String(option?.detail || option?.desc || '').slice(0, 300),
          };
        }).filter((option) => option.label)
        : [];
      next.decision = {
        question: String(raw.question || '').slice(0, 300),
        detail: String(raw.detail || '').slice(0, 1000),
        options,
        at: raw.at || new Date().toISOString(),
      };
    }
  }
  if (patch.archived !== undefined) next.archived = Boolean(patch.archived);
  return saveSession(core, next, options);
}

export function bumpRound(core, sid) {
  const session = readSession(core, sid);
  if (!session) return null;
  return updateSession(core, sid, { rounds: session.rounds + 1 });
}

export function markRead(core, sid) {
  // 点开会话只清未读，不刷新 updatedAt；时间应跟随最后一条消息/实际状态变化。
  return updateSession(core, sid, { unread: 0 }, { touch: false });
}

/** 归档 = 从标签栏和默认列表里收起来，但内容和记录都还在，可以还原。 */
export function archiveSession(core, sid) {
  if (sid === MAIN_SESSION) throw badInput('主会话不能归档');
  const session = readSession(core, sid);
  if (!session) throw badInput('会话不存在');
  return saveSession(core, { ...session, archived: true });
}

export function unarchiveSession(core, sid) {
  const session = readSession(core, sid);
  if (!session) throw badInput('会话不存在');
  return saveSession(core, { ...session, archived: false });
}

/**
 * 彻底删除：会话条目和它名下的消息一起从状态里移除。
 * op log 是不可变的，所以历史操作仍在（审计/同步用），但界面和后续对话都不再可见。
 */
export function deleteSession(core, sid) {
  if (sid === MAIN_SESSION) throw badInput('主会话不能删除');
  const session = readSession(core, sid);
  if (!session) throw badInput('会话不存在');
  const messages = core.state
    .memory
    .list({ prefix: 'thread/msg/', limit: 5000 })
    .filter((entry) => (entry.value?.sessionId || MAIN_SESSION) === sid);
  for (const entry of messages) core.memory.remove(entry.key);
  core.memory.remove(`${SESSION_PREFIX}${sid}`);
  core.state.set(`thread/${sid}`, null);
  core.kick?.();
  return { ok: true, removed: messages.length + 1 };
}

/**
 * 会话事件：任务把自己的进展/阻塞/待决策/完成上报给主助理。
 * 事件是独立 key，避免每次改整个数组；consumed 只置位不删除，留审计。
 */
export function appendSessionEvent(core, sid, event = {}) {
  const type = SESSION_EVENT_TYPES.includes(event.type) ? event.type : 'progress';
  const value = {
    id: randomId('evt', 10),
    sessionId: sid,
    type,
    summary: String(event.summary || '').slice(0, 300),
    at: new Date().toISOString(),
    consumed: event.consumed === true,
    ...(event.data && typeof event.data === 'object' ? { data: event.data } : {}),
  };
  core.state.set(`${SESSION_EVENT_PREFIX}${sid}/${value.id}`, value);
  core.kick?.();
  return value;
}

/** 按时间列出事件；sid 为空时列全部（主会话收件箱）。 */
export function listSessionEvents(core, { sid = '', unconsumedOnly = false, limit = 100 } = {}) {
  const prefix = sid ? `${SESSION_EVENT_PREFIX}${sid}/` : SESSION_EVENT_PREFIX;
  const items = core.state.memory
    .list({ prefix, limit: 2000 })
    .map((entry) => entry.value)
    .filter((event) => event && typeof event === 'object' && event.id)
    .filter((event) => (unconsumedOnly ? !event.consumed : true))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.id).localeCompare(String(b.id)));
  return items.slice(-limit);
}

export function pendingSessionEvents(core, limit = 50, parentId = MAIN_SESSION) {
  const wanted = String(parentId || MAIN_SESSION);
  return listSessionEvents(core, { unconsumedOnly: true, limit: 500 })
    .filter((event) => {
      const owner = readSession(core, event.sessionId);
      return (owner?.parentId || MAIN_SESSION) === wanted;
    })
    .slice(-limit);
}

/** 父会话收自己的子 Agent 事件；主助理收不到子 Agent 的过程。 */
export function pendingSubagentEvents(core, parentId, limit = 50) {
  return pendingSessionEvents(core, limit, parentId);
}

/** 主助理处理完事件后置为已读。 */
export function consumeSessionEvents(core, events = []) {
  let consumed = 0;
  for (const event of events) {
    if (!event?.sessionId || !event?.id || event.consumed) continue;
    core.state.set(`${SESSION_EVENT_PREFIX}${event.sessionId}/${event.id}`, {
      ...event,
      consumed: true,
      consumedAt: new Date().toISOString(),
    });
    consumed += 1;
  }
  if (consumed) core.kick?.();
  return consumed;
}

function badInput(message) {
  return new N0tsError(message, { code: 'session_bad_state', status: 400 });
}
