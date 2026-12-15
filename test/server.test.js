import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'correct-horse-battery-staple';

async function waitFor(fn, { timeout = 20_000, interval = 120 } = {}) {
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

test('服务器重启不需要再次提供密码', { timeout: 60_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';
  const home = mkdtempSync(join(tmpdir(), 'n0ts-restart-'));
  let first = null;
  let second = null;

  t.after(async () => {
    await second?.close();
    await first?.close();
    rmSync(home, { recursive: true, force: true });
    if (previousAdvertise === undefined) delete process.env.N0TS_ADVERTISE_HOST;
    else process.env.N0TS_ADVERTISE_HOST = previousAdvertise;
  });

  first = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '坚果', deviceName: '服务器' },
  });
  assert.equal(first.core.mode, 'server');
  await first.close();
  first = null;

  // 不带密码重启：应该沿用已保存的 joinKey
  second = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
  assert.equal(second.core.mode, 'server');
  assert.ok(second.core.settings.joinSalt);

  const info = await call(`http://127.0.0.1:${second.port}`, '/join/info');
  assert.equal(info.data.joinEnabled, true);
});

test('服务器模式：密码加入、在线状态、双向同步、跨设备任务', { timeout: 90_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';

  const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-server-'));
  const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-client-'));
  const badHome = mkdtempSync(join(tmpdir(), 'n0ts-bad-'));
  let server = null;
  let client = null;
  let bad = null;

  t.after(async () => {
    await bad?.close();
    await client?.close();
    await server?.close();
    for (const home of [serverHome, clientHome, badHome]) rmSync(home, { recursive: true, force: true });
    if (previousAdvertise === undefined) delete process.env.N0TS_ADVERTISE_HOST;
    else process.env.N0TS_ADVERTISE_HOST = previousAdvertise;
  });

  // 1. 服务器：监听 + 初始化 + 设置密码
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
  assert.equal(server.core.mode, 'server');

  const info = await call(serverBase, '/join/info');
  assert.equal(info.data.ok, true);
  assert.equal(info.data.name, '坚果');
  assert.ok(info.data.salt);

  // 2. 错误密码：拒绝，且客户端不落盘
  bad = await startHarness({ home: badHome, port: 0, host: '127.0.0.1', logger: silent });
  const badBase = `http://127.0.0.1:${bad.port}`;
  const badJoin = await call(badBase, '/api/server/join', {
    method: 'POST',
    body: { serverUrl: serverBase, password: 'wrong-password', deviceName: '坏人' },
  });
  assert.equal(badJoin.status, 401);
  assert.equal(existsSync(join(badHome, 'harness.json')), false);

  // 3. 正确密码：加入并拉取 Harness
  client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent });
  const clientBase = `http://127.0.0.1:${client.port}`;
  const joined = await call(clientBase, '/api/server/join', {
    method: 'POST',
    body: { serverUrl: serverBase, password: PASSWORD, deviceName: '笔记本' },
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  const clientToken = joined.data.uiToken;
  assert.equal(joined.data.mode, 'client');
  assert.equal(joined.data.harness.name, '坚果');
  assert.equal(joined.data.harness.id, server.core.settings.harnessId);
  assert.ok(joined.data.server.url.includes(String(server.port)));

  // 4. 通道建立 + 集群视图
  await waitFor(() => server.core.linkServer.channels.size === 1);
  await waitFor(() => client.core.serverLink.connected);

  const cluster = await call(serverBase, '/api/devices', { token: serverToken });
  assert.equal(cluster.data.devices.length, 2);
  assert.equal(cluster.data.devices.filter((device) => device.online).length, 2);
  const serverDevice = cluster.data.devices.find((device) => device.role === 'server');
  const clientDevice = cluster.data.devices.find((device) => device.role === 'device');
  assert.equal(serverDevice.name, '服务器');
  assert.equal(clientDevice.name, '笔记本');

  const clientCluster = await call(clientBase, '/api/devices', { token: clientToken });
  assert.equal(clientCluster.data.devices.filter((device) => device.self).length, 1);
  assert.equal(clientCluster.data.devices.find((device) => device.self).name, '笔记本');

  // 5. 客户端 → 服务器：记忆同步
  await call(clientBase, '/api/memory', { method: 'POST', token: clientToken, body: { key: 'profile/from-client', value: '客户端写的' } });
  const onServer = await waitFor(async () => {
    const data = await call(serverBase, '/api/memory?key=profile%2Ffrom-client', { token: serverToken });
    return data.data.entry?.value === '客户端写的' ? data.data : null;
  });
  assert.equal(onServer.entry.value, '客户端写的');

  // 6. 服务器 → 客户端：人格同步（客户端每 12 秒拉一次，这里等它）
  await call(serverBase, '/api/harness', { method: 'PUT', token: serverToken, body: { persona: { tone: '服务器统一的人格' } } });
  const onClient = await waitFor(
    async () => {
      const data = await call(clientBase, '/api/harness', { token: clientToken });
      return data.data.harness.persona.tone === '服务器统一的人格' ? data.data : null;
    },
    { timeout: 25_000 },
  );
  assert.equal(onClient.harness.profile.name, '坚果');

  // 7. 客户端让服务器执行
  const toServer = await call(clientBase, '/api/tasks', {
    method: 'POST',
    token: clientToken,
    body: { deviceId: serverDevice.id, executor: 'shell', command: 'echo run-on-server' },
  });
  assert.equal(toServer.status, 200, JSON.stringify(toServer.data));
  const serverTask = await waitFor(async () => {
    const data = await call(clientBase, `/api/tasks/${toServer.data.task.id}?deviceId=${serverDevice.id}`, { token: clientToken });
    return ['succeeded', 'failed'].includes(data.data.task?.status) ? data.data.task : null;
  });
  assert.equal(serverTask.status, 'succeeded');
  assert.match(serverTask.output, /run-on-server/);

  // 8. 服务器让客户端执行（通过通道中继）
  const toClient = await call(serverBase, '/api/tasks', {
    method: 'POST',
    token: serverToken,
    body: { deviceId: clientDevice.id, executor: 'shell', command: 'echo run-on-client' },
  });
  assert.equal(toClient.status, 200, JSON.stringify(toClient.data));
  const clientTask = await waitFor(async () => {
    const data = await call(serverBase, `/api/tasks/${toClient.data.task.id}?deviceId=${clientDevice.id}`, { token: serverToken });
    return ['succeeded', 'failed'].includes(data.data.task?.status) ? data.data.task : null;
  });
  assert.equal(clientTask.status, 'succeeded');
  assert.match(clientTask.output, /run-on-client/);

  // 9. 本地优先：任务列表只列本机任务；跨设备任务按 deviceId 查询（上面两步已验证）
  const clientList = await call(clientBase, '/api/tasks?limit=20', { token: clientToken });
  assert.ok(clientList.data.tasks.length > 0);
  assert.ok(clientList.data.tasks.every((task) => task.deviceName === '笔记本'), '客户端任务列表只列本机任务');
  assert.ok(clientList.data.tasks.some((task) => task.id === toClient.data.task.id));
  assert.ok(!clientList.data.tasks.some((task) => task.id === toServer.data.task.id), '服务器上执行的任务不在客户端本地列表里');
  const serverList = await call(serverBase, '/api/tasks?limit=20', { token: serverToken });
  assert.ok(serverList.data.tasks.length > 0);
  assert.ok(serverList.data.tasks.every((task) => task.deviceName === '服务器'), '服务器任务列表只列本机任务');
  assert.ok(serverList.data.tasks.some((task) => task.id === toServer.data.task.id));
});

test('blob 接口接受原始二进制并按图片类型返回', { timeout: 30_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-blob-'));
  const server = await startHarness({
    home,
    port: 18790,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '测试机' },
  });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.port}`;
  const token = server.core.settings.uiToken;
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const upload = await fetch(`${base}/api/blobs`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'image/png' },
    body: png,
  });
  assert.equal(upload.status, 200);
  const uploaded = await upload.json();
  assert.equal(uploaded.ok, true);
  assert.match(uploaded.sha, /^[a-f0-9]{64}$/);

  const downloaded = await fetch(`${base}/api/blobs/${uploaded.sha}?token=${token}`);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), png);
});

test('blob 接口会修复被 Windows 文本管道写成 CRLF 的老 PNG', { timeout: 30_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-blob-crlf-'));
  const server = await startHarness({
    home,
    port: 18791,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '测试机' },
  });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.port}`;
  const token = server.core.settings.uiToken;
  const clean = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('IEND\n', 'latin1'),
  ]);
  // 模拟老版本 adb / PowerShell 把每个 \n 都写成 \r\n。
  const corrupted = Buffer.from(clean.toString('latin1').replace(/\n/g, '\r\n'), 'latin1');
  const upload = await fetch(`${base}/api/blobs`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'image/png' },
    body: corrupted,
  });
  assert.equal(upload.status, 200);
  const uploaded = await upload.json();

  const downloaded = await fetch(`${base}/api/blobs/${uploaded.sha}?token=${token}`);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), clean);
});
