/**
 * 项目管理路由（列表、新建/更新、置顶、多 Agent 分配、删除）。
 */
import { notFound } from '../../core/errors.js';
import { assertInitialized } from '../core.js';

export function listProjectsApi({ core, url }) {
  assertInitialized(core);
  if (!core.projects) return { ok: true, projects: [] };
  const includeArchived = url.searchParams.get('archived') === '1';
  const status = url.searchParams.get('status') || '';
  const query = url.searchParams.get('q') || '';
  const projects = core.projects.list({ includeArchived, status, query }).map((p) => core.projects.enrich(p));
  return { ok: true, projects };
}

export function getProjectApi({ core, params }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const project = core.projects.get(params.id);
  if (!project) throw notFound(`没有找到项目：${params.id}`);
  return { ok: true, project: core.projects.enrich(project) };
}

export function saveProjectApi({ core, body }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const id = String(body?.id || '').trim();
  const project = id && core.projects.get(id)
    ? core.projects.update(id, body)
    : core.projects.create(body || {});
  return { ok: true, project: core.projects.enrich(project) };
}

export function updateProjectApi({ core, params, body }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const project = core.projects.update(params.id, body || {});
  return { ok: true, project: core.projects.enrich(project) };
}

export function pinProjectApi({ core, params, body }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const current = core.projects.get(params.id);
  if (!current) throw notFound(`没有找到项目：${params.id}`);
  const pinned = body?.pinned !== undefined ? Boolean(body.pinned) : !current.pinned;
  const project = core.projects.setPinned(params.id, pinned);
  return { ok: true, project: core.projects.enrich(project) };
}

export function projectAgentsApi({ core, params, body }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const action = String(body?.action || 'assign').trim().toLowerCase();
  let project;
  if (action === 'remove') {
    project = core.projects.removeAgent(params.id, body?.agentId || body?.worker || '');
  } else {
    project = core.projects.assignAgent(params.id, body || {});
  }
  return { ok: true, project: core.projects.enrich(project) };
}

export function deleteProjectApi({ core, params }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  return core.projects.delete(params.id);
}
