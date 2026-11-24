import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const base = (port) => `http://127.0.0.1:${port}`;

async function waitFor(fn, timeout = 15_000, label = '条件') {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error(`等待超时：${label}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

test('附近加入：对方允许后拿到同一份 Harness 密钥并同步名册', async (t) => {
  const homes = {
    a: mkdtempSync(join(tmpdir(), 'n0ts-jr-a-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-jr-b-')),
  };
  const instances = [];
  t.after(async () => {
    for (const instance of instances) await instance.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });

  const a = await startHarness({ home: homes.a, port: 0, host: '0.0.0.0', logger: silent, init: { name: '坚果', deviceName: '电脑A' } });
  const b = await startHarness({ home: homes.b, port: 0, host: '0.0.0.0', logger: silent });
  instances.push(a, b);

  const joining = b.core.requestNearbyJoin({ endpoint: base(a.port), deviceName: '电脑B' });
  const request = await waitFor(() => a.core.listJoinRequests().find((item) => item.device?.name === '电脑B'), 15_000, 'A 收到请求');
  assert.equal(request.status, 'pending');
  assert.ok(request.device.publicKey);

  // 未允许之前不能拿到密钥。
  const pendingPoll = await fetch(
    `${base(a.port)}/peer/join-request/${encodeURIComponent(request.id)}?deviceId=${encodeURIComponent(request.device.id)}`,
  ).then((response) => response.json());
  assert.equal(pendingPoll.status, 'pending');
  assert.equal(pendingPoll.payload, undefined);

  a.core.approveJoinRequest(request.id);
  const snapshot = await joining;
  assert.equal(snapshot.initialized, true);
  assert.equal(b.core.settings.harnessId, a.core.settings.harnessId);
  assert.equal(b.core.settings.key, a.core.settings.key);
  assert.equal(b.core.settings.keyEpoch, 1);

  await waitFor(() => a.core.state.device(b.core.deviceId), 15_000, 'A 名册里有 B');
  const bDevice = a.core.state.device(b.core.deviceId);
  assert.equal(bDevice.publicKey, b.core.settings.deviceKey.publicKey);
});

test('服务器模式不接受请求加入，提示改用地址+密码', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-jr-server-'));
  let server = null;
  t.after(async () => {
    await server?.close().catch(() => {});
    rmSync(home, { recursive: true, force: true });
  });
  server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', mode: 'server', password: 'test-password-1234' },
  });
  const response = await fetch(`${base(server.port)}/peer/join-request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ device: { id: 'dev_test', name: '测试', platform: 'win32', endpoint: 'http://127.0.0.1:1' } }),
  });
  const data = await response.json();
  assert.equal(response.status, 400);
  assert.equal(data.error.code, 'server_join_requires_password');
});

test('附近加入：拒绝后不落盘，设备仍保持未初始化', async (t) => {
  const homes = {
    a: mkdtempSync(join(tmpdir(), 'n0ts-jr-r-a-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-jr-r-b-')),
  };
  const instances = [];
  t.after(async () => {
    for (const instance of instances) await instance.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });

  const a = await startHarness({ home: homes.a, port: 0, host: '0.0.0.0', logger: silent, init: { name: '坚果', deviceName: '电脑A' } });
  const b = await startHarness({ home: homes.b, port: 0, host: '0.0.0.0', logger: silent });
  instances.push(a, b);

  const joining = b.core.requestNearbyJoin({ endpoint: base(a.port), deviceName: '电脑B' });
  const request = await waitFor(() => a.core.listJoinRequests()[0], 15_000, 'A 收到请求');
  a.core.rejectJoinRequest(request.id);
  await assert.rejects(joining, (err) => err.code === 'join_request_rejected');
  assert.equal(b.core.initialized, false);
});
