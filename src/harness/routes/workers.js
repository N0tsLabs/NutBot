/**
 * 外部执行引擎（Harness）与本地网关状态路由。
 */
import { badRequest, notFound } from '../../core/errors.js';
import { assertInitialized } from '../core.js';
import { workerDefinition } from '../workers/registry.js';

export function listWorkersApi({ core, url }) {
  assertInitialized(core);
  if (!core.workers) return { ok: true, workers: [], options: [], default: '', device: null };
  const force = url.searchParams.get('refresh') === '1';
  const workers = core.workers.list({ force });
  return {
    ok: true,
    workers,
    options: core.workers.options(),
    default: core.workers.config().default || '',
    device: {
      id: core.deviceId,
      name: core.settings?.device?.name || '本机',
      platform: core.settings?.device?.platform || process.platform,
    },
  };
}

export function gatewayStatusApi({ core }) {
  assertInitialized(core);
  const status = core.gateway?.status?.() || { running: false };
  return {
    ok: true,
    ...status,
    models: core.gateway ? core.gateway.modelList().slice(0, 30) : [],
  };
}

export function updateWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  if (body?.refresh === true) core.workers.detect(def.id, true);
  if (body?.enabled !== undefined) core.workers.setEnabled(def.id, body.enabled !== false);
  if (body?.default !== undefined) {
    core.workers.setDefault(body.default === true ? def.id : 'builtin');
  }
  if (body?.test === true) return { ok: true, worker: core.workers.diagnose(def.id) };
  return {
    ok: true,
    worker: core.workers.status(def.id, body?.refresh === true),
    workers: core.workers.list({ force: body?.refresh === true }),
    default: core.workers.config().default || '',
  };
}

export async function installWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  const result = await core.workers.install(def.id);
  return {
    ...result,
    workers: core.workers.list({ force: false }),
    default: core.workers.config().default || '',
  };
}

export function loginWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  return core.workers.launchLogin(def.id);
}

export async function testWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  return core.workers.testWorker(def.id);
}

export async function repairWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  return core.workers.repairWorker(def.id);
}
