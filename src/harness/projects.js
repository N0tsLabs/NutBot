/**
 * 项目管理服务（ProjectService）。
 *
 * 一个「项目」代表一件长期或复杂的事：
 *  - 存储于 core.state（key: project/<id>），随 op log 跨设备同步；
 *  - 支持手动置顶（pinned / pinnedAt），置顶项目排在最前；
 *  - 支持在单个项目内分配多个 Agent（worker + role + instructions + sessionId）；
 *  - 支持关联流程（flowIds）与后台任务会话（sessionIds），供前端看板与主助理统一调度。
 */
import { randomId } from '../core/ids.js';
import { N0tsError, badRequest, notFound } from '../core/errors.js';

const PROJECT_PREFIX = 'project/';
const VALID_STATUSES = ['active', 'paused', 'done', 'archived'];
const MAX_AGENTS = 24;
const MAX_LINKS = 100;

function cleanText(value, maxLen = 200) {
  return String(value || '').trim().slice(0, maxLen);
}

function uniqueStrings(list = [], limit = MAX_LINKS) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    const val = String(item || '').trim();
    if (!val || seen.has(val)) continue;
    seen.add(val);
    out.push(val);
    if (out.length >= limit) break;
  }
  return out;
}

export function normalizeProjectAgent(entry = {}, index = 0) {
  const worker = cleanText(entry.worker || entry.engine || 'builtin', 48) || 'builtin';
  const id = cleanText(entry.id, 64) || `${worker}-${index + 1}-${randomId('ag', 4)}`;
  return {
    id,
    worker,
    role: cleanText(entry.role || entry.title || '执行', 60) || '执行',
    employeeId: cleanText(entry.employeeId || entry.employee, 64),
    sessionId: cleanText(entry.sessionId, 80),
    instructions: cleanText(entry.instructions || entry.description, 1000),
    addedAt: entry.addedAt || new Date().toISOString(),
  };
}

export function normalizeProject(raw = {}, id = '') {
  /** @type {any} */
  const data = raw && typeof raw === 'object' ? raw : {};
  const pid = cleanText(data.id || id, 64);
  const status = VALID_STATUSES.includes(data.status) ? data.status : 'active';
  const pinned = data.pinned === true;
  const agentsRaw = Array.isArray(data.agents) ? data.agents.slice(0, MAX_AGENTS) : [];
  const seenAgents = new Set();
  const agents = [];
  for (let i = 0; i < agentsRaw.length; i += 1) {
    const norm = normalizeProjectAgent(agentsRaw[i], i);
    if (seenAgents.has(norm.id)) continue;
    seenAgents.add(norm.id);
    agents.push(norm);
  }
  return {
    id: pid,
    name: cleanText(data.name || data.title || '未命名项目', 80) || '未命名项目',
    description: cleanText(data.description || data.objective, 2000),
    workdir: cleanText(data.workdir, 400),
    status,
    pinned,
    pinnedAt: pinned ? (data.pinnedAt || data.updatedAt || new Date().toISOString()) : null,
    agents,
    flowIds: uniqueStrings(data.flowIds),
    sessionIds: uniqueStrings(data.sessionIds),
    tags: uniqueStrings(data.tags, 16).map((t) => t.slice(0, 32)),
    createdBy: data.createdBy === 'assistant' ? 'assistant' : 'user',
    createdAt: data.createdAt || new Date().toISOString(),
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
}

export class ProjectService {
  constructor({ core, logger }) {
    this.core = core;
    this.logger = logger;
  }

  #entries() {
    const list = [];
    for (const key of this.core.state.keys(PROJECT_PREFIX)) {
      const value = this.core.state.get(key);
      if (!value || typeof value !== 'object') continue;
      const id = key.slice(PROJECT_PREFIX.length);
      if (!id) continue;
      list.push(normalizeProject(value, id));
    }
    return list;
  }

  list({ includeArchived = false, status = '', query = '' } = {}) {
    const q = cleanText(query, 80).toLowerCase();
    const filterStatus = cleanText(status, 24);
    return this.#entries()
      .filter((item) => {
        if (!includeArchived && item.status === 'archived' && filterStatus !== 'archived') return false;
        if (filterStatus && item.status !== filterStatus) return false;
        if (q) {
          const hay = `${item.name} ${item.description} ${item.tags.join(' ')} ${item.agents.map((a) => `${a.worker} ${a.role}`).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((left, right) => {
        if (left.pinned !== right.pinned) return Number(right.pinned) - Number(left.pinned);
        if (left.pinned && right.pinned) {
          const cmp = String(right.pinnedAt || '').localeCompare(String(left.pinnedAt || ''));
          if (cmp !== 0) return cmp;
        }
        return String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''));
      });
  }

  get(id) {
    const pid = cleanText(id, 64);
    if (!pid) return null;
    const raw = this.core.state?.get?.(`${PROJECT_PREFIX}${pid}`, null);
    if (!raw || typeof raw !== 'object') return null;
    return normalizeProject(raw, pid);
  }

  findByNameOrId(nameOrId) {
    const q = cleanText(nameOrId, 80);
    if (!q) return null;
    const exact = this.get(q);
    if (exact) return exact;
    const lower = q.toLowerCase();
    const all = this.#entries();
    return all.find((p) => p.name.toLowerCase() === lower)
      || all.find((p) => p.name.toLowerCase().includes(lower))
      || null;
  }

  create(input = {}) {
    const name = cleanText(input.name || input.title, 80);
    if (!name) throw badRequest('项目名称不能为空');
    const id = cleanText(input.id, 64) || randomId('proj', 8);
    if (this.get(id)) throw badRequest(`项目 ID 已存在：${id}`);
    const now = new Date().toISOString();
    const project = normalizeProject({
      ...input,
      id,
      name,
      createdAt: now,
      updatedAt: now,
    }, id);
    this.core.state.set(`${PROJECT_PREFIX}${project.id}`, project);
    this.core.kick?.();
    this.#emit('project.created', project);
    return project;
  }

  update(id, patch = {}) {
    const current = this.get(id);
    if (!current) throw notFound(`没有找到项目：${id}`);
    const nextPinned = patch.pinned !== undefined ? Boolean(patch.pinned) : current.pinned;
    const now = new Date().toISOString();
    const merged = normalizeProject({
      ...current,
      ...patch,
      id: current.id,
      pinned: nextPinned,
      pinnedAt: nextPinned ? (current.pinned && current.pinnedAt ? current.pinnedAt : now) : null,
      createdAt: current.createdAt,
      createdBy: current.createdBy,
      updatedAt: now,
    }, current.id);
    this.core.state.set(`${PROJECT_PREFIX}${merged.id}`, merged);
    this.core.kick?.();
    this.#emit('project.updated', merged);
    return merged;
  }

  setPinned(id, pinned = true) {
    return this.update(id, { pinned: Boolean(pinned) });
  }

  assignAgent(id, agentInput = {}) {
    const current = this.get(id);
    if (!current) throw notFound(`没有找到项目：${id}`);
    const worker = cleanText(agentInput.worker || agentInput.engine, 48);
    if (!worker) throw badRequest('请指定要分配的 Agent（worker）');
    const entry = normalizeProjectAgent({ ...agentInput, worker }, current.agents.length);
    const existingIndex = current.agents.findIndex((item) => item.id === entry.id);
    const agents = current.agents.slice();
    if (existingIndex >= 0) {
      agents[existingIndex] = { ...agents[existingIndex], ...entry, id: agents[existingIndex].id };
    } else {
      if (agents.length >= MAX_AGENTS) {
        throw new N0tsError(`单个项目最多分配 ${MAX_AGENTS} 个 Agent`, { code: 'project_agent_limit', status: 400 });
      }
      agents.push(entry);
    }
    return this.update(id, { agents });
  }

  removeAgent(id, agentIdOrWorker) {
    const current = this.get(id);
    if (!current) throw notFound(`没有找到项目：${id}`);
    const target = cleanText(agentIdOrWorker, 64);
    if (!target) throw badRequest('请指定要移除的 Agent ID 或引擎名');
    const agents = current.agents.filter((item) => item.id !== target && item.worker !== target);
    return this.update(id, { agents });
  }

  linkSession(id, sessionId, { worker = '', role = '' } = {}) {
    const current = this.get(id);
    if (!current) return null;
    const sid = cleanText(sessionId, 80);
    if (!sid) return current;
    const sessionIds = uniqueStrings([...current.sessionIds, sid]);
    let agents = current.agents;
    if (worker) {
      const idx = agents.findIndex((a) => a.worker === worker && (!a.sessionId || a.sessionId === sid));
      if (idx >= 0) {
        agents = agents.slice();
        agents[idx] = { ...agents[idx], sessionId: sid };
      } else if (!agents.some((a) => a.sessionId === sid)) {
        agents = [...agents, normalizeProjectAgent({ worker, role: role || '执行', sessionId: sid }, agents.length)];
      }
    }
    return this.update(id, { sessionIds, agents });
  }

  linkFlow(id, flowId) {
    const current = this.get(id);
    if (!current) return null;
    const fid = cleanText(flowId, 64);
    if (!fid) return current;
    return this.update(id, { flowIds: uniqueStrings([...current.flowIds, fid]) });
  }

  delete(id) {
    const current = this.get(id);
    if (!current) throw notFound(`没有找到项目：${id}`);
    this.core.state.remove(`${PROJECT_PREFIX}${current.id}`);
    this.core.kick?.();
    this.#emit('project.deleted', { id: current.id });
    return { ok: true, id: current.id };
  }

  enrich(project) {
    if (!project) return null;
    const tasks = this.core.sessions?.list?.()?.allTasks || [];
    const taskMap = new Map(tasks.map((t) => [t.id, t]));
    const sessions = project.sessionIds.map((sid) => taskMap.get(sid)).filter(Boolean);
    const agents = project.agents.map((a) => {
      const status = this.core.workers?.status?.(a.worker);
      const session = a.sessionId ? taskMap.get(a.sessionId) : null;
      return {
        ...a,
        workerName: status?.name || this.core.workers?.label?.(a.worker) || a.worker,
        workerAvailable: status ? Boolean(status.available) : true,
        sessionStatus: session?.status || '',
        sessionTitle: session?.title || '',
      };
    });
    const activeCount = sessions.filter((s) => ['running', 'waiting', 'idle'].includes(s.status)).length;
    return {
      ...project,
      agents,
      sessions: sessions.map((s) => ({
        id: s.id,
        title: s.title,
        status: s.status,
        worker: s.worker || 'builtin',
        workerLabel: s.workerLabel || s.worker || '内置',
        updatedAt: s.updatedAt || s.createdAt,
      })),
      activeSessionCount: activeCount,
    };
  }

  #emit(type, payload) {
    try {
      this.core.events?.emit?.('chat.event', { type, project: payload });
    } catch {
      /* ignore */
    }
  }
}
