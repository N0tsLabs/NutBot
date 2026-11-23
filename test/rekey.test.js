import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { peerRequest } from '../src/harness/pairing.js';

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

test('局域网轮换：在线设备主动收包，旧密钥被拒，离线设备可凭旧钥恢复', async (t) => {
  const homes = {
    a: mkdtempSync(join(tmpdir(), 'n0ts-rekey-a-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-rekey-b-')),
  };
  const instances = [];
  t.after(async () => {
    for (const instance of instances) await instance.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });

  const a = await startHarness({ home: homes.a, port: 0, host: '0.0.0.0', logger: silent, init: { name: '坚果', deviceName: '电脑A' } });
  const b = await startHarness({ home: homes.b, port: 0, host: '0.0.0.0', logger: silent });
  instances.push(a, b);

  const pair = await fetch(`${base(a.port)}/api/pair/start`, {
    method: 'POST',
    headers: { authorization: `Bearer ${a.core.settings.uiToken}`, 'content-type': 'application/json' },
    body: '{}',
  }).then((response) => response.json());
  const joined = await fetch(`${base(b.port)}/api/pair/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: pair.endpoint, code: pair.code, deviceName: '电脑B' }),
  }).then((response) => response.json());
  assert.equal(joined.ok, true, JSON.stringify(joined));

  await waitFor(() => (a.core.state.devices() || []).find((device) => device.name === '电脑B' && device.publicKey), 15_000, 'B 的公钥同步到 A');
  const oldKey = a.core.settings.key;
  assert.equal(a.core.settings.keyEpoch, 1);

  const rotated = await a.core.rotateKey();
  assert.equal(rotated.ok, true);
  assert.equal(rotated.epoch, 2);
  assert.ok(a.core.settings.key !== oldKey);

  await waitFor(() => b.core.settings.keyEpoch === 2, 15_000, 'B 收到新密钥');
  assert.equal(b.core.settings.key, a.core.settings.key);
  assert.equal(b.core.settings.retiredKeys.at(-1).key, oldKey);

  // 旧密钥不能再同步，但会明确要求换钥（而不是含糊的 401）。
  await assert.rejects(
    peerRequest({
      endpoint: base(a.port),
      key: oldKey,
      epoch: 1,
      deviceId: b.core.deviceId,
      path: '/peer/sync',
      body: { since: 0, ops: [] },
    }),
    (err) => err.code === 'peer_rekey_required',
  );

  // 模拟「B 当时离线、没收到推送」：退回旧钥后应能自己恢复。
  b.core.settings.key = oldKey;
  b.core.settings.keyEpoch = 1;
  const recovered = await b.core.recoverKey({ id: a.core.deviceId, endpoint: base(a.port), name: '电脑A' });
  assert.equal(recovered.epoch, 2);
  assert.equal(b.core.settings.key, a.core.settings.key);

  // 恢复后能正常双向同步。
  await a.core.peers.syncAll();
  await b.core.peers.syncAll();
  assert.equal(b.core.settings.keyEpoch, 2);
});

test('服务器轮换：客户端经 /link 立即换钥，新加入的设备拿到正确 epoch', async (t) => {
  const homes = {
    server: mkdtempSync(join(tmpdir(), 'n0ts-rekey-s-')),
    a: mkdtempSync(join(tmpdir(), 'n0ts-rekey-ca-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-rekey-cb-')),
  };
  const instances = [];
  t.after(async () => {
    for (const instance of instances) await instance.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });

  const server = await startHarness({
    home: homes.server,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', mode: 'server', password: 'test-password-1234' },
  });
  instances.push(server);

  const a = await startHarness({ home: homes.a, port: 0, host: '127.0.0.1', logger: silent });
  instances.push(a);
  const joinServer = async (instance, deviceName) => {
    const data = await fetch(`${base(instance.port)}/api/server/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serverUrl: base(server.port), password: 'test-password-1234', deviceName }),
    }).then((response) => response.json());
    assert.equal(data.ok, true, JSON.stringify(data));
  };
  await joinServer(a, '电脑A');
  await waitFor(() => server.core.linkServer.channels.has(a.core.deviceId), 15_000, 'A 的 /link 通道就绪');
  const oldKey = server.core.settings.key;

  const rotated = await server.core.rotateKey();
  assert.equal(rotated.epoch, 2);
  await waitFor(() => a.core.settings.keyEpoch === 2, 15_000, 'A 应用服务器下发的新密钥');
  assert.equal(a.core.settings.key, server.core.settings.key);
  assert.ok(a.core.settings.rekey?.packages?.[a.core.deviceId], '客户端也保存了整个 epoch 的密封包，便于给更旧的设备转发');

  // 旧密钥仍可换钥，但不能做正常请求。
  await assert.rejects(
    peerRequest({
      endpoint: base(server.port),
      key: oldKey,
      epoch: 1,
      deviceId: a.core.deviceId,
      path: '/peer/sync',
      body: { since: 0, ops: [] },
    }),
    (err) => err.code === 'peer_rekey_required',
  );

  // 新设备加入时直接拿到 epoch 2。
  const b = await startHarness({ home: homes.b, port: 0, host: '127.0.0.1', logger: silent });
  instances.push(b);
  await joinServer(b, '电脑B');
  assert.equal(b.core.settings.keyEpoch, 2);
  assert.equal(b.core.settings.key, server.core.settings.key);

  // 模拟客户端错过 /link 推送：下一次 RPC 应自动换钥并重试。
  a.core.settings.key = oldKey;
  a.core.settings.keyEpoch = 1;
  const health = await a.core.rpc(server.core.deviceId, 'GET', '/api/health');
  assert.equal(health.ok, true);
  assert.equal(a.core.settings.keyEpoch, 2);
  assert.equal(a.core.settings.key, server.core.settings.key);
});
