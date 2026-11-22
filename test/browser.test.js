import test from 'node:test';
import assert from 'node:assert/strict';
import { KimiBrowser } from '../src/harness/browser.js';
import { createDeviceTools } from '../src/harness/device-tools.js';
import { defaultPolicy } from '../src/harness/defaults.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

test('KimiBrowser.status 解析扩展连接状态', async () => {
  const bridge = new KimiBrowser({
    fetchImpl: async () => json({
      running: true,
      extension_connected: true,
      extension_version: '2.0.24',
      version: 'v2.0.27',
      port: 10086,
    }),
    binaryPath: process.execPath,
  });
  const status = await bridge.status();
  assert.equal(status.installed, true);
  assert.equal(status.running, true);
  assert.equal(status.connected, true);
  assert.equal(status.extensionVersion, '2.0.24');
  assert.equal(status.port, 10086);
});

test('KimiBrowser.status 在 daemon 不在线时返回未连接', async () => {
  const bridge = new KimiBrowser({
    fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
    binaryPath: 'Z:\\missing\\kimi-webbridge.exe',
  });
  const status = await bridge.status();
  assert.equal(status.installed, false);
  assert.equal(status.connected, false);
  assert.match(status.error, /ECONNREFUSED/);
  assert.match(status.installCommand, /kimi\.com/);
});

test('KimiBrowser.start 调用官方 start 并返回新状态', async () => {
  const spawned = [];
  let online = false;
  const bridge = new KimiBrowser({
    binaryPath: process.execPath,
    spawnImpl: (command, args, options) => {
      spawned.push({ command, args, options });
      online = true;
      return { unref() {} };
    },
    fetchImpl: async () => (online
      ? json({ running: true, extension_connected: true, extension_version: '2.0.37', version: 'v2.0.28', port: 10086 })
      : json({ running: false, extension_connected: false })),
  });
  const status = await bridge.start();
  assert.equal(spawned.length, 1);
  assert.deepEqual(spawned[0].args, ['start']);
  assert.equal(spawned[0].options.detached, true);
  assert.equal(status.running, true);
  assert.equal(status.connected, true);
});

test('KimiBrowser.start 在没安装时明确报错', async () => {
  const bridge = new KimiBrowser({ binaryPath: 'Z:\\missing\\kimi-webbridge.exe', spawnImpl: () => ({ unref() {} }) });
  await assert.rejects(() => bridge.start(), /还没有安装/);
});

test('KimiBrowser.command 发送 action/args/session', async () => {
  const calls = [];
  const bridge = new KimiBrowser({
    fetchImpl: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      return json({ ok: true, data: { success: true, url: 'https://example.com', tabId: 7 } });
    },
    binaryPath: process.execPath,
  });
  const result = await bridge.command('navigate', { url: 'https://example.com' }, 'test-session');
  assert.equal(result.tabId, 7);
  assert.equal(calls[0].url, 'http://127.0.0.1:10086/command');
  assert.deepEqual(calls[0].body, {
    action: 'navigate',
    args: { url: 'https://example.com' },
    session: 'test-session',
  });
});

test('KimiBrowser.command 把 daemon 错误转成 N0tsError', async () => {
  const bridge = new KimiBrowser({
    fetchImpl: async () => json({ ok: false, error: { message: '扩展未连接' } }),
    binaryPath: process.execPath,
  });
  await assert.rejects(() => bridge.command('snapshot', {}), /扩展未连接/);
});

test('device browser 工具：读操作直接执行，导航需要批准', async () => {
  const executed = [];
  const core = {
    logger: silent,
    state: { policy: () => defaultPolicy() },
    audit: { append() {} },
    browser: {
      async command(action, args) {
        executed.push({ action, args });
        return { success: true, action };
      },
    },
  };
  const tools = createDeviceTools({ core });
  const snapshot = await tools.browser.run({ action: 'snapshot' }, {});
  assert.equal(snapshot.action, 'snapshot');
  const blocked = await tools.browser.run({ action: 'navigate', args: { url: 'https://example.com' } }, {});
  assert.equal(blocked.needsApproval, true);
  const allowed = await tools.browser.run({ action: 'navigate', args: { url: 'https://example.com' } }, { approved: true });
  assert.equal(allowed.success, true);
  assert.deepEqual(executed.map((item) => item.action), ['snapshot', 'navigate']);
});
