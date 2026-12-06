import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { createDeviceTools } from '../src/harness/device-tools.js';

function fakeCore(overrides = {}) {
  const calls = [];
  const core = {
    deviceId: 'dev_local',
    settings: { device: { name: '本机', platform: 'win32' } },
    state: { get: () => null },
    sessions: { get: () => null },
    logger: null,
    async cluster() {
      return { devices: [{ id: 'dev_local', name: '本机', platform: 'win32', online: true }] };
    },
    builtinBrowser: {
      available: true,
      navigate: async (url) => { calls.push(['navigate', url]); return { ok: true, url }; },
      snapshot: async () => { calls.push(['snapshot']); return { ok: true, title: '内置页' }; },
      click: async (ref) => { calls.push(['click', ref]); return { ok: true }; },
      fill: async (ref, value) => { calls.push(['fill', ref, value]); return { ok: true }; },
      screenshot: async () => { calls.push(['screenshot']); return { ok: true, dataUrl: 'data:image/png;base64,AA==' }; },
      status: async () => ({ ok: true, visible: true }),
      close: async () => ({ ok: true }),
      back: async () => ({ ok: true }),
      forward: async () => ({ ok: true }),
      reload: async () => ({ ok: true }),
    },
    ...overrides,
  };
  core.deviceTools = createDeviceTools({ core });
  return { core, calls };
}

test('browser 工具：builtin 走本机设备，real 走 Browse，动作需要审批', async () => {
  const { core, calls } = fakeCore();
  core.deviceTools.browse = {
    run: async (args) => { calls.push(['browse', args.action]); return { ok: true, source: 'browse' }; },
  };
  const tools = createAssistantTools({ core, sessionId: 'main' });
  assert.equal(tools.browser.approval({ action: 'snapshot' }), false);
  assert.equal(tools.browser.approval({ action: 'click' }), true);

  const builtin = await tools.browser.run({ mode: 'builtin', action: 'snapshot' });
  assert.equal(builtin.title, '内置页');
  const real = await tools.browser.run({ mode: 'real', action: 'snapshot' });
  assert.equal(real.source, 'browse');
  assert.deepEqual(calls.map((item) => item[0]), ['snapshot', 'browse']);
});

test('browser 工具：远端设备通过 rpc 路由到目标设备的 builtin_browser', async () => {
  const rpcCalls = [];
  const { core } = fakeCore({
    mode: 'server',
    rpc: async (...args) => {
      rpcCalls.push(args);
      return { ok: true, result: { ok: true, title: '远端页' } };
    },
    cluster: async () => ({
      devices: [{ id: 'dev_local', name: '本机', platform: 'win32', online: true }, { id: 'dev_remote', name: '远端', platform: 'win32', online: true }],
    }),
  });
  const tools = createAssistantTools({ core, sessionId: 'main' });
  const result = await tools.browser.run({ device: '远端', mode: 'builtin', action: 'snapshot' });
  assert.equal(result.title, '远端页');
  assert.equal(rpcCalls[0][0], 'dev_remote');
  assert.equal(rpcCalls[0][1], 'POST');
  assert.equal(rpcCalls[0][2], '/api/device/exec');
  assert.equal(rpcCalls[0][3].tool, 'builtin_browser');
});

test('device-tools：builtin_browser 映射到 core.builtinBrowser；browse 映射到 MCP', async () => {
  const { core, calls } = fakeCore();
  core.mcp = { call: async (server, tool, args) => { calls.push(['mcp', server, tool, args]); return { ok: true }; } };
  const tools = createDeviceTools({ core });
  assert.equal((await tools.builtin_browser.run({ action: 'navigate', url: 'https://example.com' })).ok, true);
  assert.equal((await tools.builtin_browser.run({ action: 'click', ref: 'e1' })).ok, true);
  assert.equal((await tools.builtin_browser.run({ action: 'screenshot' })).dataUrl.startsWith('data:image/png'), true);
  await tools.browse.run({ action: 'snapshot', args: {} });
  assert.deepEqual(calls.map((item) => item[0]), ['navigate', 'click', 'screenshot', 'mcp']);

  const offline = createDeviceTools({ core: { ...core, builtinBrowser: null } });
  await assert.rejects(() => offline.builtin_browser.run({ action: 'status' }), /桌面版/);
});
