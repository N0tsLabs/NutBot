import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const base = (port) => `http://127.0.0.1:${port}`;

test('真实三实例：服务器把 device.exec 路由到另一台设备', async (t) => {
  const homes = {
    server: mkdtempSync(join(tmpdir(), 'n0ts-md-s-')),
    a: mkdtempSync(join(tmpdir(), 'n0ts-md-a-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-md-b-')),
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
  const token = server.core.settings.uiToken;

  const a = await startHarness({ home: homes.a, port: 0, host: '127.0.0.1', logger: silent });
  const b = await startHarness({ home: homes.b, port: 0, host: '127.0.0.1', logger: silent });
  instances.push(a, b);

  const joinDevice = async (instance, deviceName) => {
    const response = await fetch(`${base(instance.port)}/api/server/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serverUrl: base(server.port), password: 'test-password-1234', deviceName }),
    });
    const data = await response.json();
    assert.equal(response.ok, true, JSON.stringify(data));
  };
  await joinDevice(a, '电脑A');
  await joinDevice(b, '电脑B');

  let devices = [];
  for (let i = 0; i < 50; i += 1) {
    const response = await fetch(`${base(server.port)}/api/devices`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const data = await response.json();
    devices = data.devices || [];
    if (devices.filter((device) => device.online).length >= 3) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const target = devices.find((device) => device.name === '电脑B');
  assert.ok(target, '集群里应该有电脑B');
  assert.equal(target.online, true);

  const path = join(homes.b, 'from-server.txt');
  const written = await server.core.rpc(target.id, 'POST', '/api/device/exec', {
    tool: 'write_file',
    args: { path, content: 'written through the server' },
    approved: true,
  });
  assert.equal(written.ok, true);
  assert.equal(existsSync(path), true);
  assert.equal(readFileSync(path, 'utf8'), 'written through the server');

  const read = await server.core.rpc(target.id, 'POST', '/api/device/exec', {
    tool: 'read_file',
    args: { path },
  });
  assert.equal(read.result.text, 'written through the server');

  const run = await server.core.rpc(target.id, 'POST', '/api/device/exec', {
    tool: 'run',
    args: { command: 'echo routed-ok' },
    approved: true,
  });
  assert.equal(run.ok, true);
  assert.equal(run.result.code, 0);
  assert.match(run.result.stdout, /routed-ok/);

  // 远端中继进来的调用，审计要记在发起设备名下，不能冒充目标设备的 local。
  const entries = b.core.audit.tail(200);
  const execEntry = entries.find((item) => item.target === '/api/device/exec' && item.action === 'api.post');
  assert.ok(execEntry, '目标设备应该有 device.exec 的 API 审计');
  assert.equal(execEntry.actor, `peer:${server.core.deviceId}`);
  const toolEntry = entries.find((item) => item.action === 'device.write_file');
  assert.equal(toolEntry?.actor, `peer:${server.core.deviceId}`);
});
