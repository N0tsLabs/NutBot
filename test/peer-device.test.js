import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { checkPeerRpc } from '../src/harness/peer-rpc-policy.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const base = (port) => `http://127.0.0.1:${port}`;

test('跨设备白名单：只放行明确需要的接口，管理接口一律拒绝', () => {
  // 真正常用的跨设备能力
  assert.equal(checkPeerRpc('POST', '/api/device/exec').ok, true);
  assert.equal(checkPeerRpc('GET', '/api/tasks?limit=20').ok, true);
  assert.equal(checkPeerRpc('POST', '/api/tasks/abc%2F1/approve').ok, true);
  assert.equal(checkPeerRpc('GET', `/api/blob/${'a'.repeat(64)}`).ok, true);
  assert.equal(checkPeerRpc('POST', '/api/chat/approve').ok, true);
  assert.equal(checkPeerRpc('PUT', '/api/mcp').ok, true);

  // 配对设备不是本机用户：管理接口不能借中继执行
  for (const [method, path] of [
    ['PUT', '/api/harness'],
    ['PUT', '/api/config'],
    ['DELETE', '/api/memory'],
    ['POST', '/api/security/rotate'],
    ['POST', '/api/harness/init'],
    ['DELETE', '/api/skills?id=x'],
    ['GET', '/api/audit'],
    ['GET', '/peer/hello'],
  ]) {
    const denied = checkPeerRpc(method, path);
    assert.equal(denied.ok, false, `${method} ${path} 应该被拒绝`);
    assert.match(denied.message, /白名单|非法/);
  }

  // 方法和路径都要匹配，不能靠 GET 混过 POST 规则
  assert.equal(checkPeerRpc('GET', '/api/device/exec').ok, false);
  assert.equal(checkPeerRpc('POST', '/api/tasks/../harness').ok, false);
});

test('局域网直连：密码加入后 device.* 工具经 /peer/rpc 在另一台设备执行', async (t) => {
  const homes = {
    a: mkdtempSync(join(tmpdir(), 'n0ts-peer-a-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-peer-b-')),
  };
  writeFileSync(join(homes.b, 'hello.txt'), 'from peer B');
  const instances = [];
  t.after(async () => {
    for (const instance of instances) await instance.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });

  const a = await startHarness({ home: homes.a, port: 0, host: '0.0.0.0', logger: silent, init: { name: '坚果', deviceName: '电脑A', joinPassword: 'test-password-123' } });
  const b = await startHarness({ home: homes.b, port: 0, host: '0.0.0.0', logger: silent });
  instances.push(a, b);

  const joined = await fetch(`${base(b.port)}/api/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: base(a.port), password: 'test-password-123', deviceName: '电脑B' }),
  }).then((response) => response.json());
  assert.equal(joined.ok, true, JSON.stringify(joined));

  let online = false;
  for (let i = 0; i < 50; i += 1) {
    const cluster = await a.core.cluster();
    online = (cluster.devices || []).some((device) => device.name === '电脑B' && device.online);
    if (online) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(online, true, '电脑B 应该出现在集群里');

  const tools = createAssistantTools({ core: a.core });
  const listing = await tools.list_dir.run({ device: '电脑B', path: homes.b });
  assert.ok(listing.entries.some((entry) => entry.name === 'hello.txt'));

  const read = await tools.read_file.run({ device: '电脑B', path: join(homes.b, 'hello.txt') });
  assert.equal(read.text, 'from peer B');
});

test('客户端同步服务器时用加入地址，而不是名册里可能不可达的地址', async () => {
  const { PeerManager } = await import('../src/harness/peers.js');
  const makeManager = (mode, devices) => {
    const manager = new PeerManager({
      settings: {
        mode,
        serverUrl: 'http://127.0.0.1:17890',
        key: 'test-key',
        keyEpoch: 1,
        device: { id: 'dev_self' },
      },
      state: { devices: () => devices },
      memory: {
        since: () => ({ ops: [], needSnapshot: false }),
        ingest() {},
        snapshot: () => null,
        oplog: { latestSeq: 0 },
      },
      syncFilter: mode === 'client' ? (device) => device.role === 'server' : () => true,
    });
    manager.stopped = false;
    return manager;
  };
  const serverPeer = { id: 'dev_srv', name: '服务器', role: 'server', endpoint: 'http://192.0.2.10:17890' };
  const peer = { id: 'dev_peer', name: '另一台电脑', role: 'device', endpoint: 'http://192.0.2.11:17890' };
  const call = async () => ({ ops: [], lastSeq: 0, hasMore: false, version: 'test' });

  // client 模式：通道和同步都走加入时能访问的地址
  const client = makeManager('client', [serverPeer]);
  const clientCalls = [];
  client.call = async (target, path, options) => {
    clientCalls.push({ endpoint: target.endpoint, path, body: options?.body });
    return call();
  };
  await client.syncPeer(serverPeer);
  assert.equal(clientCalls.length, 1);
  assert.equal(clientCalls[0].endpoint, 'http://127.0.0.1:17890');
  assert.equal(clientCalls[0].path, '/peer/sync');

  // peer 模式：仍按名册里的设备地址直连
  const lan = makeManager('peer', [peer]);
  const lanCalls = [];
  lan.call = async (target, _path, _options) => {
    lanCalls.push(target.endpoint);
    return call();
  };
  await lan.syncPeer(peer);
  assert.deepEqual(lanCalls, ['http://192.0.2.11:17890']);
});
