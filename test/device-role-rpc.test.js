/**
 * 端到端：服务器模式 + 跨设备调用。普通成员的客户端不能通过中继远程执行设备工具，
 * 设为完全权限后可以。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { setRole } from '../src/harness/device-roles.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'correct-horse-battery-staple-1';

async function waitFor(fn, { timeout = 30_000, interval = 120 } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

test('设备权限角色：普通成员不能跨设备执行设备工具，设为完全权限后放行', { timeout: 120_000 }, async (t) => {
  const homes = {
    server: mkdtempSync(join(tmpdir(), 'n0ts-role-s-')),
    client: mkdtempSync(join(tmpdir(), 'n0ts-role-c-')),
  };
  let server = null;
  let client = null;
  t.after(async () => {
    await client?.close().catch(() => {});
    await server?.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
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
  client = await startHarness({ home: homes.client, port: 0, host: '127.0.0.1', logger: silent });
  const joined = await fetch(`http://127.0.0.1:${client.port}/api/server/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: serverBase, password: PASSWORD, deviceName: '普通成员' }),
  }).then((res) => res.json());
  assert.equal(joined.ok, true, JSON.stringify(joined));
  await waitFor(() => client.core.serverLink.connected);
  await waitFor(() => server.core.linkServer.channels.size >= 1 && Boolean(client.core.settings.serverId));
  await waitFor(() => server.core.state.device(client.core.deviceId));

  const target = join(homes.server, 'role-test.txt');
  // 默认完全权限：远程执行设备工具允许
  const ok = await client.core.rpc(server.core.deviceId, 'POST', '/api/device/exec', {
    tool: 'write_file',
    args: { path: target, content: 'hello-role' },
    approved: true,
  });
  assert.equal(ok.ok, true);
  assert.equal(readFileSync(target, 'utf8'), 'hello-role');

  // 设为普通成员：远程 device/exec 被拒（角色检查发生在白名单之后）
  setRole(server.core, client.core.deviceId, 'member', 'test');
  await assert.rejects(
    () => client.core.rpc(server.core.deviceId, 'POST', '/api/device/exec', {
      tool: 'write_file',
      args: { path: target, content: 'should-not-write' },
      approved: true,
    }),
    (err) => err.code === 'device_forbidden' || /普通成员/.test(String(err.message)),
  );
  assert.equal(readFileSync(target, 'utf8'), 'hello-role', '被拒后文件不应改变');

  // 只读：代码不同（device_readonly）
  setRole(server.core, client.core.deviceId, 'read', 'test');
  await assert.rejects(
    () => client.core.rpc(server.core.deviceId, 'POST', '/api/device/exec', {
      tool: 'write_file',
      args: { path: target, content: 'should-not-write-2' },
      approved: true,
    }),
    (err) => err.code === 'device_readonly' || /只读/.test(String(err.message)),
  );
  // 只读设备仍然可以只读 RPC（健康检查）
  const health = await client.core.rpc(server.core.deviceId, 'GET', '/api/health');
  assert.equal(health.ok, true);
});
