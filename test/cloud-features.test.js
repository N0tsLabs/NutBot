/**
 * 云端三件事（服务器 + 客户端真实集群）：
 *   1. 目标设备离线时，任务排进服务器队列；设备上线后自动下发；
 *   2. 一台设备上传的附件，另一台按需取回（跨设备图片）；
 *   3. 一键导出备份。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { OfflineQueue } from '../src/harness/queue.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'correct-horse-battery-staple';

async function waitFor(fn, { timeout = 30_000, interval = 120 } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

async function call(base, path, options = {}) {
  const response = await fetch(`${base}${path}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: response.status, data };
}

test('离线队列：持久化与出队', () => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-queue-'));
  try {
    const file = join(dir, 'queue.json');
    const first = new OfflineQueue({ file });
    const item = first.add({ target: 'dev_b', targetName: '笔记本', body: { command: 'echo hi' }, title: '离线任务' });
    assert.ok(item.id);
    assert.equal(first.size(), 1);

    const reloaded = new OfflineQueue({ file });
    assert.equal(reloaded.size(), 1);
    assert.equal(reloaded.take(item.id).body.command, 'echo hi');

    reloaded.markAttempt(item.id, '设备不在线');
    assert.equal(new OfflineQueue({ file }).take(item.id).attempts, 1);

    assert.equal(reloaded.remove(item.id), true);
    assert.equal(new OfflineQueue({ file }).size(), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('服务器模式：离线任务排队、上线自动下发、附件跨设备取回、备份', { timeout: 120_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';

  const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-cloud-server-'));
  const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-cloud-client-'));
  const backupDir = mkdtempSync(join(tmpdir(), 'n0ts-cloud-backup-'));
  let server = null;
  let client = null;

  t.after(async () => {
    await client?.close();
    await server?.close();
    for (const dir of [serverHome, clientHome, backupDir]) rmSync(dir, { recursive: true, force: true });
    if (previousAdvertise === undefined) delete process.env.N0TS_ADVERTISE_HOST;
    else process.env.N0TS_ADVERTISE_HOST = previousAdvertise;
  });

  server = await startHarness({
    home: serverHome,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '坚果', deviceName: '服务器' },
  });
  const serverBase = `http://127.0.0.1:${server.port}`;
  const serverToken = server.core.settings.uiToken;

  client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent });
  const clientBase = `http://127.0.0.1:${client.port}`;
  const joined = await call(clientBase, '/api/server/join', {
    method: 'POST',
    body: { serverUrl: serverBase, password: PASSWORD, deviceName: '笔记本' },
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  const clientToken = joined.data.uiToken;
  const clientDeviceId = client.core.deviceId;

  await waitFor(() => server.core.linkServer.channels.size === 1);
  await waitFor(() => client.core.serverLink.connected);

  /* ---------------- 1. 设备离线：任务进队列，不报错 ---------------- */
  client.core.serverLink.stop();
  await waitFor(() => server.core.linkServer.channels.size === 0);

  const queued = await call(serverBase, '/api/tasks', {
    method: 'POST',
    token: serverToken,
    body: { deviceId: clientDeviceId, executor: 'shell', command: 'echo queued-on-client' },
  });
  assert.equal(queued.status, 200, JSON.stringify(queued.data));
  assert.equal(queued.data.queued, true);
  assert.equal(queued.data.task.status, 'queued');

  const queue = await call(serverBase, '/api/queue', { token: serverToken });
  assert.equal(queue.data.items.length, 1);
  assert.equal(queue.data.items[0].target, clientDeviceId);

  /* ---------------- 2. 上线后自动下发并执行 ---------------- */
  client.core.serverLink.start();
  await waitFor(() => server.core.linkServer.channels.size === 1);

  const task = await waitFor(() => client.core.tasks.list({ limit: 10 }).find((item) => item.title?.includes('queued-on-client')));
  const finished = await waitFor(() => {
    const current = client.core.tasks.get(task.id);
    return ['succeeded', 'failed', 'timeout'].includes(current?.status) ? current : null;
  });
  assert.equal(finished.status, 'succeeded', JSON.stringify(finished));
  assert.match(finished.output, /queued-on-client/);

  const drained = await waitFor(async () => {
    const data = await call(serverBase, '/api/queue', { token: serverToken });
    return data.data.items.length === 0 ? data.data : null;
  });
  assert.equal(drained.items.length, 0);

  /* ---------------- 3. 附件：客户端上传，服务器按需取回 ---------------- */
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7, 6]);
  const upload = await fetch(`${clientBase}/api/blobs`, {
    method: 'POST',
    headers: { authorization: `Bearer ${clientToken}`, 'content-type': 'image/png' },
    body: png,
  });
  const uploaded = await upload.json();
  assert.equal(uploaded.ok, true);
  assert.equal(client.core.blobs.has(uploaded.sha), true);

  // 服务器本地没有这个 blob，但能从客户端取回并缓存。
  assert.equal(server.core.blobs.has(uploaded.sha), false);
  const downloaded = await fetch(`${serverBase}/api/blobs/${uploaded.sha}?token=${serverToken}`);
  assert.equal(downloaded.status, 200);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), png);
  assert.equal(server.core.blobs.has(uploaded.sha), true, '取回后应缓存到本地');

  /* ---------------- 4. 会话批量操作：本地先改，再同步到服务器 ---------------- */
  const created = await call(clientBase, '/api/sessions', {
    method: 'POST',
    token: clientToken,
    body: { title: '批量删除代理测试', objective: '验证客户端的会话变更会同步到服务器' },
  });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const bulkSid = created.data.session.id;
  // 本地优先：会话先建在客户端，随后通过 op log 同步到服务器。
  await waitFor(() => server.core.sessions.get(bulkSid));

  const archived = await call(clientBase, '/api/sessions/bulk', {
    method: 'POST',
    token: clientToken,
    body: { action: 'archive', ids: [bulkSid] },
  });
  assert.equal(archived.status, 200, JSON.stringify(archived.data));
  assert.equal(archived.data.changed, 1);
  await waitFor(() => server.core.sessions.get(bulkSid)?.archived === true);

  const removed = await call(clientBase, '/api/sessions/bulk', {
    method: 'POST',
    token: clientToken,
    body: { action: 'delete', ids: [bulkSid] },
  });
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  assert.equal(removed.data.changed, 1);
  await waitFor(() => !server.core.sessions.get(bulkSid));

  /* ---------------- 5. 一键备份 ---------------- */
  const backup = await call(serverBase, '/api/backup', { method: 'POST', token: serverToken, body: { out: join(backupDir, 'snapshot') } });
  assert.equal(backup.status, 200, JSON.stringify(backup.data));
  assert.equal(existsSync(join(backupDir, 'snapshot', 'manifest.json')), true);
  const manifest = JSON.parse(readFileSync(join(backupDir, 'snapshot', 'manifest.json'), 'utf8'));
  assert.equal(manifest.app, '坚果助手');
  assert.ok(manifest.files > 0);
});
