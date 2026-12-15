/**
 * 中继端到端加密：
 *   1. 两台设备的 ECDH 派生一致、AES-GCM 能检出篡改；
 *   2. 服务器作为中继时只收到密文，目标设备照常执行，响应也加密回来。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { clearKeyCache, generateDeviceKeys, isEnvelope, keyFingerprint, open, seal, sharedKey } from '../src/core/e2e.js';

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

test('E2E 原语：密钥对称、密封可解、篡改可检出', () => {
  clearKeyCache();
  const alice = generateDeviceKeys();
  const bob = generateDeviceKeys();

  const aToB = sharedKey(alice.privateKey, bob.publicKey, 'hs_test');
  const bToA = sharedKey(bob.privateKey, alice.publicKey, 'hs_test');
  assert.deepEqual(aToB, bToA, 'ECDH 双方应派生出同一把密钥');
  assert.notDeepEqual(aToB, sharedKey(alice.privateKey, bob.publicKey, 'hs_other'), '不同 Harness 的密钥应不同');
  assert.equal(keyFingerprint(alice.publicKey).length, 12);
  assert.notEqual(keyFingerprint(alice.publicKey), keyFingerprint(bob.publicKey));

  const envelope = seal(aToB, { method: 'POST', path: '/api/memory', body: { text: 'TOP-SECRET-123' } });
  assert.equal(isEnvelope(envelope), true);
  assert.equal(JSON.stringify(envelope).includes('TOP-SECRET-123'), false, '密文里不能出现明文');
  assert.deepEqual(open(bToA, envelope), { method: 'POST', path: '/api/memory', body: { text: 'TOP-SECRET-123' } });

  // 篡改
  const tampered = { ...envelope, data: Buffer.from('tampered').toString('base64') };
  assert.throws(() => open(bToA, tampered), /解密失败/);

  const mallory = generateDeviceKeys();
  const wrongKey = sharedKey(mallory.privateKey, bob.publicKey, 'hs_test');
  assert.throws(() => open(wrongKey, envelope), /解密失败/);

  assert.throws(() => open(bToA, { v: 2 }), /密文格式不支持/);
});

test('服务器中继只看到密文，目标设备照常执行并加密回传', { timeout: 120_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';

  const homes = {
    server: mkdtempSync(join(tmpdir(), 'n0ts-e2e-server-')),
    alice: mkdtempSync(join(tmpdir(), 'n0ts-e2e-alice-')),
    bob: mkdtempSync(join(tmpdir(), 'n0ts-e2e-bob-')),
  };
  let server = null;
  let alice = null;
  let bob = null;

  t.after(async () => {
    await bob?.close();
    await alice?.close();
    await server?.close();
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
    if (previousAdvertise === undefined) delete process.env.N0TS_ADVERTISE_HOST;
    else process.env.N0TS_ADVERTISE_HOST = previousAdvertise;
  });

  server = await startHarness({
    home: homes.server,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '坚果', deviceName: '服务器' },
  });
  const serverBase = `http://127.0.0.1:${server.port}`;

  const joinServer = async (home, deviceName) => {
    const instance = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
    const response = await fetch(`http://127.0.0.1:${instance.port}/api/server/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serverUrl: serverBase, password: PASSWORD, deviceName }),
    }).then((res) => res.json());
    assert.equal(response.ok, true, JSON.stringify(response));
    return instance;
  };

  alice = await joinServer(homes.alice, '笔记本 A');
  bob = await joinServer(homes.bob, '台式机 B');
  await waitFor(() => server.core.linkServer.channels.size === 2);
  await waitFor(() => alice.core.serverLink.connected && bob.core.serverLink.connected);

  const bobId = bob.core.deviceId;
  // B 的公钥（随名册同步）要对 A 可见，否则会退回明文。
  const bobKey = await waitFor(() => alice.core.state.device(bobId)?.publicKey);
  assert.ok(bobKey, 'A 应该拿到 B 的设备公钥');
  assert.equal(alice.core.e2eKeyFor(bobId) !== null, true);

  // 记录服务器中转时真正拿到的东西
  const relayed = [];
  const originalRpc = server.core.linkServer.rpc.bind(server.core.linkServer);
  server.core.linkServer.rpc = async (target, method, path, body, options) => {
    relayed.push({ target, method, path, body, options });
    return originalRpc(target, method, path, body, options);
  };

  // 跨设备只放行白名单接口：用 device.exec 让 B 真正写一个文件。
  const secretFile = join(homes.bob, 'secret.txt');
  const result = await alice.core.rpc(bobId, 'POST', '/api/device/exec', {
    tool: 'write_file',
    args: { path: secretFile, content: 'TOP-SECRET-123' },
    approved: true,
  });
  assert.equal(result.ok, true);

  // B 真的执行了（明文只在两端出现）
  assert.equal(readFileSync(secretFile, 'utf8'), 'TOP-SECRET-123');

  // 服务器这一层只看到密文
  assert.equal(relayed.length, 1);
  const hit = relayed[0];
  assert.equal(hit.target, bobId);
  assert.equal(hit.body, undefined, '中继不应拿到明文体');
  assert.equal(hit.path, '/peer/rpc', '加密时中继只能看到一个固定占位路径');
  assert.equal(isEnvelope(hit.options?.enc), true);
  assert.equal(JSON.stringify(hit.options.enc).includes('TOP-SECRET-123'), false);
  assert.equal(JSON.stringify(hit.options.enc).includes('/api/device/exec'), false);

  // 失败也走密文：目标返回 404，发起方拿到解密后的错误
  await assert.rejects(
    () => alice.core.rpc(bobId, 'GET', '/api/does-not-exist'),
    (err) => {
      assert.match(String(err.message), /不|not|404/i);
      return true;
    },
  );
});
