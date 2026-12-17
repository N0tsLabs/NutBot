import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const base = (port) => `http://127.0.0.1:${port}`;

test('局域网密码加入：peer 设备用地址 + 密码加入同一个 Harness', async (t) => {
  const homes = {
    a: mkdtempSync(join(tmpdir(), 'n0ts-pwjoin-a-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-pwjoin-b-')),
  };
  const instances = [];
  t.after(async () => {
    for (const instance of instances) await instance.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });

  const a = await startHarness({
    home: homes.a,
    port: 0,
    host: '0.0.0.0',
    logger: silent,
    init: { name: '坚果', deviceName: '电脑A', joinPassword: 'lan-password-123' },
  });
  const b = await startHarness({ home: homes.b, port: 0, host: '0.0.0.0', logger: silent });
  instances.push(a, b);

  const wrong = await fetch(`${base(b.port)}/api/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: base(a.port), password: 'wrong-password', deviceName: '电脑B' }),
  }).then((response) => response.json());
  assert.equal(wrong.ok, false);
  assert.equal(b.core.initialized, false);

  // 引导页点“下一步”只验证密码：错了给明确错误，对了返回目标名，但不登记设备。
  const wrongCheck = await fetch(`${base(b.port)}/api/join/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: base(a.port), password: 'wrong-password' }),
  }).then((response) => response.json());
  assert.equal(wrongCheck.ok, false);
  assert.equal(wrongCheck.error?.code, 'join_bad_password');
  assert.equal(b.core.initialized, false);

  const check = await fetch(`${base(b.port)}/api/join/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: base(a.port), password: 'lan-password-123' }),
  }).then((response) => response.json());
  assert.equal(check.ok, true, JSON.stringify(check));
  assert.equal(check.verified, true);
  assert.equal(check.name, '坚果');
  assert.equal(b.core.initialized, false);
  assert.equal(a.core.state.device(b.core.deviceId), null, '只验证密码不应该登记设备');

  const joined = await fetch(`${base(b.port)}/api/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: base(a.port), password: 'lan-password-123', deviceName: '电脑B' }),
  }).then((response) => response.json());
  assert.equal(joined.ok, true, JSON.stringify(joined));
  assert.equal(joined.initialized, true);
  assert.equal(b.core.mode, 'peer');
  assert.equal(b.core.settings.harnessId, a.core.settings.harnessId);
  assert.equal(b.core.settings.key, a.core.settings.key);
  assert.equal(b.core.settings.keyEpoch, 1);
  assert.equal(b.core.snapshot().harness.joinEnabled, true);

  const device = a.core.state.device(b.core.deviceId);
  assert.ok(device, 'A 的名册里应该有 B');
  assert.equal(device.publicKey, b.core.settings.deviceKey.publicKey);
});

test('局域网 peer 没设密码时可以直接匹配，服务器仍然必须填密码', async (t) => {
  const homes = {
    peer: mkdtempSync(join(tmpdir(), 'n0ts-lanopen-a-')),
    client: mkdtempSync(join(tmpdir(), 'n0ts-lanopen-b-')),
    server: mkdtempSync(join(tmpdir(), 'n0ts-lanopen-s-')),
    serverClient: mkdtempSync(join(tmpdir(), 'n0ts-lanopen-sc-')),
  };
  const instances = [];
  t.after(async () => {
    for (const instance of instances) await instance.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });
  const peer = await startHarness({
    home: homes.peer,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '局域网主机', deviceName: '电脑A', allowOpenJoin: true },
  });
  const client = await startHarness({ home: homes.client, port: 0, host: '127.0.0.1', logger: silent });
  instances.push(peer, client);
  assert.equal((await fetch(`${base(peer.port)}/join/info`).then((r) => r.json())).lanOpen, true);

  const joined = await client.core.joinServer({ serverUrl: base(peer.port), password: '', deviceName: '电脑B' });
  assert.equal(joined.mode, 'peer');
  assert.equal(client.core.settings.harnessId, peer.core.settings.harnessId);
  assert.ok(peer.core.state.device(client.core.deviceId));

  const server = await startHarness({
    home: homes.server,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '服务器', mode: 'server', password: 'server-pass-1234' },
  });
  const serverClient = await startHarness({ home: homes.serverClient, port: 0, host: '127.0.0.1', logger: silent });
  instances.push(server, serverClient);
  await assert.rejects(
    () => serverClient.core.joinServer({ serverUrl: base(server.port), password: '', deviceName: '电脑C' }),
    /加入密码/,
  );
});

test('局域网 peer 默认不允许免密码加入；只有显式打开 allowOpenJoin 才行', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-lan-closed-'));
  const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-lan-closed-client-'));
  const peer = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '单机', deviceName: '本机' } });
  const client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent });
  t.after(async () => {
    await peer.close();
    await client.close();
    rmSync(home, { recursive: true, force: true });
    rmSync(clientHome, { recursive: true, force: true });
  });

  const info = await fetch(`${base(peer.port)}/join/info`).then((res) => res.json());
  assert.equal(info.lanOpen, false);
  await assert.rejects(
    () => client.core.joinServer({ serverUrl: base(peer.port), password: '', deviceName: '另一台' }),
    /加入密码/,
  );
});

test('客户端可以脱离服务器，改为局域网主机', async (t) => {
  const homes = {
    server: mkdtempSync(join(tmpdir(), 'n0ts-detach-s-')),
    client: mkdtempSync(join(tmpdir(), 'n0ts-detach-c-')),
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
    init: { name: '坚果', mode: 'server', password: 'server-pass-123' },
  });
  const client = await startHarness({ home: homes.client, port: 0, host: '127.0.0.1', logger: silent });
  instances.push(server, client);
  const joined = await fetch(`${base(client.port)}/api/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: base(server.port), password: 'server-pass-123', deviceName: '电脑B' }),
  }).then((response) => response.json());
  assert.equal(joined.ok, true, JSON.stringify(joined));
  assert.equal(client.core.mode, 'client');

  const result = await client.core.detachToPeer({ password: 'lan-password-456' });
  assert.equal(result.mode, 'peer');
  assert.equal(result.restartRequired, true);
  assert.equal(client.core.settings.serverUrl, '');
  assert.equal(client.core.mode, 'peer');
  assert.ok(client.core.settings.joinSalt);
  assert.ok(client.core.settings.joinKey);
});

test('未设置加入密码时，局域网密码加入给出明确提示', async (t) => {
  const homes = {
    a: mkdtempSync(join(tmpdir(), 'n0ts-pwjoin-none-a-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-pwjoin-none-b-')),
  };
  const instances = [];
  t.after(async () => {
    for (const instance of instances) await instance.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });
  const a = await startHarness({ home: homes.a, port: 0, host: '0.0.0.0', logger: silent, init: { name: '坚果', deviceName: '电脑A' } });
  const b = await startHarness({ home: homes.b, port: 0, host: '0.0.0.0', logger: silent });
  instances.push(a, b);
  await assert.rejects(
    b.core.joinServer({ serverUrl: base(a.port), password: 'anything', deviceName: '电脑B' }),
    (err) => err.code === 'server_join_disabled',
  );
  assert.equal(b.core.initialized, false);
});
