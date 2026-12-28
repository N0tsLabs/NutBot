import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

async function waitFor(fn, { timeout = 20_000, interval = 150 } = {}) {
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
  if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
  return data;
}

test('两台设备密码加入后共享一个 Harness：人格/配置/记忆同步，可跨设备执行任务', { timeout: 90_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';

  const homeA = mkdtempSync(join(tmpdir(), 'n0ts-a-'));
  const homeB = mkdtempSync(join(tmpdir(), 'n0ts-b-'));
  let A = null;
  let B = null;

  t.after(async () => {
    await B?.close();
    await A?.close();
    rmSync(homeA, { recursive: true, force: true });
    rmSync(homeB, { recursive: true, force: true });
    if (previousAdvertise === undefined) delete process.env.N0TS_ADVERTISE_HOST;
    else process.env.N0TS_ADVERTISE_HOST = previousAdvertise;
  });

  A = await startHarness({ home: homeA, port: 0, host: '127.0.0.1', logger: silent });
  const baseA = `http://127.0.0.1:${A.port}`;

  // 1. 第一台设备创建 Harness（首次引导：名字、昵称、性格、主动交互）
  const created = await call(baseA, '/api/harness/init', {
    method: 'POST',
    body: {
      name: '坚果',
      deviceName: '工作站',
      userName: '测试用户',
      persona: { tone: '简洁直接', boundaries: '不替我做大决定' },
      proactive: { enabled: false },
      joinPassword: 'sync-password-123',
    },
  });
  const tokenA = created.uiToken;
  assert.equal(created.initialized, true);
  assert.equal(created.harness.name, '坚果');
  assert.equal(created.device.name, '工作站');
  assert.equal(created.identity.userName, '测试用户');
  assert.equal(created.proactive.enabled, false);
  assert.equal(created.harness.persona.tone, '简洁直接');

  // 2. 第二台设备用地址 + 密码加入
  B = await startHarness({ home: homeB, port: 0, host: '127.0.0.1', logger: silent });
  const baseB = `http://127.0.0.1:${B.port}`;
  const joined = await call(baseB, '/api/join', {
    method: 'POST',
    body: { serverUrl: baseA, password: 'sync-password-123', deviceName: '笔记本' },
  });
  const tokenB = joined.uiToken;
  assert.equal(joined.initialized, true);
  assert.equal(joined.harness.id, created.harness.id, '两台设备属于同一个 Harness');
  assert.equal(joined.harness.name, '坚果');
  assert.equal(joined.device.name, '笔记本');

  // 4. 改动人格，另一台设备应在几秒内看到
  await call(baseA, '/api/harness', {
    method: 'PUT',
    token: tokenA,
    body: { persona: { tone: '直接、简短、先给结论' } },
  });
  const synced = await waitFor(async () => {
    const data = await call(baseB, '/api/harness', { token: tokenB });
    return data.harness.persona.tone === '直接、简短、先给结论' ? data : null;
  });
  assert.equal(synced.harness.profile.name, '坚果', '名字未被覆盖');

  // 5. 反向同步：B 写记忆，A 能看到
  await call(baseB, '/api/memory', { method: 'POST', token: tokenB, body: { key: 'profile/city', value: '北京' } });
  const memoryOnA = await waitFor(async () => {
    const data = await call(baseA, '/api/memory?key=profile%2Fcity', { token: tokenA });
    return data.entry && data.entry.value === '北京' ? data : null;
  });
  assert.equal(memoryOnA.entry.value, '北京');

  // 6. 设备名册互相可见
  const devicesA = await call(baseA, '/api/devices', { token: tokenA });
  assert.equal(devicesA.devices.length, 2);
  const peerB = devicesA.devices.find((device) => !device.self);
  assert.equal(peerB.name, '笔记本');
  assert.ok(peerB.endpoint.includes('127.0.0.1'));

  // 7. 跨设备执行：A 让 B 跑一条命令
  const remote = await call(baseA, '/api/tasks', {
    method: 'POST',
    token: tokenA,
    body: { deviceId: peerB.id, executor: 'shell', command: 'echo remote-ok' },
  });
  assert.equal(remote.task.deviceId, peerB.id);

  const finished = await waitFor(async () => {
    const data = await call(baseA, `/api/tasks/${remote.task.id}?deviceId=${peerB.id}`, { token: tokenA });
    return ['succeeded', 'failed'].includes(data.task.status) ? data.task : null;
  });
  assert.equal(finished.status, 'succeeded', `error=${finished.error}\noutput=${finished.output}`);
  assert.match(finished.output, /remote-ok/);

  // 模拟两次同步之间首次通过 RPC 联系到一台设备，不能等定时同步才显示任务。
  A.core.peers.status.delete(peerB.id);
  await call(baseA, `/api/tasks/${remote.task.id}?deviceId=${peerB.id}`, { token: tokenA });
  assert.ok(A.core.peers.peers().find(peer => peer.id === peerB.id)?.online);
  // 8. 聚合任务列表：远端任务带设备信息
  const aggregated = await call(baseA, '/api/tasks?limit=20', { token: tokenA });
  const remoteEntry = aggregated.tasks.find((task) => task.id === remote.task.id);
  assert.ok(remoteEntry);
  assert.equal(remoteEntry.remote, true);
  assert.equal(remoteEntry.deviceName, '笔记本');

  // 9. 撤销配对后不再同步
  await call(baseA, `/api/devices/${peerB.id}`, { method: 'DELETE', token: tokenA });
  const afterRemoval = await call(baseB, '/api/devices', { token: tokenB });
  assert.ok(afterRemoval.devices.length >= 2, '对方仍保留自己的名册（等它自行移除）');
});
