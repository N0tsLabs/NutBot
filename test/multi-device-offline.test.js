/**
 * 多设备本地优先：
 * 服务器离线期间，A/B 两台客户端各自写入不同数据；
 * 服务器恢复后，两端数据都要经服务器收敛到所有设备。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'multi-device-offline-password';

async function waitFor(fn, { timeout = 120_000, interval = 200 } = {}) {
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
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { status: response.status, data };
}

async function joinDevice(base, serverBase, name) {
  const result = await call(base, '/api/server/join', {
    method: 'POST',
    body: { serverUrl: serverBase, password: PASSWORD, deviceName: name },
  });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  return result.data.uiToken;
}

test('多设备离线写入：重启服务器后 A/B 双向收敛', { timeout: 300_000 }, async (t) => {
  const homes = {
    server: mkdtempSync(join(tmpdir(), 'n0ts-offline-server-')),
    a: mkdtempSync(join(tmpdir(), 'n0ts-offline-a-')),
    b: mkdtempSync(join(tmpdir(), 'n0ts-offline-b-')),
  };
  let server = null;
  let clientA = null;
  let clientB = null;
  t.after(async () => {
    await clientA?.close();
    await clientB?.close();
    await server?.close();
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({
    home: homes.server,
    port: 0,
    host: '0.0.0.0',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '坚果', deviceName: '服务器' },
    lock: false,
  });
  const serverPort = server.port;
  const serverBase = `http://127.0.0.1:${serverPort}`;

  clientA = await startHarness({ home: homes.a, port: 0, host: '127.0.0.1', logger: silent, lock: false });
  clientB = await startHarness({ home: homes.b, port: 0, host: '127.0.0.1', logger: silent, lock: false });
  const baseA = `http://127.0.0.1:${clientA.port}`;
  const baseB = `http://127.0.0.1:${clientB.port}`;

  const tokenA = await joinDevice(baseA, serverBase, '设备 A');
  const tokenB = await joinDevice(baseB, serverBase, '设备 B');
  await waitFor(() => clientA.core.serverLink.connected && clientB.core.serverLink.connected);

  // 服务器下线，两端分别写本地数据。
  await server.close();
  server = null;
  await waitFor(() => !clientA.core.serverLink.connected && !clientB.core.serverLink.connected, { timeout: 20_000 });

  for (const [base, token, key, value, provider] of [
    [baseA, tokenA, 'offline/a', 'A 离线写入', 'offline_provider_a'],
    [baseB, tokenB, 'offline/b', 'B 离线写入', 'offline_provider_b'],
  ]) {
    const memory = await call(base, '/api/memory', {
      method: 'POST',
      token,
      body: { key, value, tags: ['offline'] },
    });
    assert.equal(memory.status, 200, JSON.stringify(memory.data));

    const model = await call(base, '/api/models', {
      method: 'PUT',
      token,
      body: {
        provider: {
          id: provider,
          name: provider,
          kind: 'openai',
          baseURL: 'http://127.0.0.1:9/v1',
          apiKey: `sk-${provider}`,
          models: [{ id: `${provider}-model`, name: `${provider}-model` }],
        },
        makeDefault: { model: `${provider}-model` },
      },
    });
    assert.equal(model.status, 200, JSON.stringify(model.data));

    const session = await call(base, '/api/sessions', {
      method: 'POST',
      token,
      body: { title: `${provider}-session`, objective: value },
    });
    assert.equal(session.status, 200, JSON.stringify(session.data));
  }

  clientA.core.chat.append({
    id: 'offline-msg-a',
    role: 'user',
    kind: 'text',
    text: 'A 离线消息',
    at: new Date().toISOString(),
  });
  clientB.core.chat.append({
    id: 'offline-msg-b',
    role: 'user',
    kind: 'text',
    text: 'B 离线消息',
    at: new Date().toISOString(),
  });

  // 服务器恢复：两端同时重连，服务器收齐后下发。
  server = await startHarness({
    home: homes.server,
    port: serverPort,
    host: '0.0.0.0',
    logger: silent,
    lock: false,
  });
  await waitFor(() => clientA.core.serverLink.connected && clientB.core.serverLink.connected, { timeout: 120_000 });

  await waitFor(() => server.core.memory.get('offline/a')?.value === 'A 离线写入', { timeout: 120_000 });
  await waitFor(() => server.core.memory.get('offline/b')?.value === 'B 离线写入', { timeout: 120_000 });
  await waitFor(() => server.core.state.models().providers.offline_provider_a, { timeout: 120_000 });
  await waitFor(() => server.core.state.models().providers.offline_provider_b, { timeout: 120_000 });
  await waitFor(() => server.core.sessions.list().tasks.some((item) => item.title === 'offline_provider_a-session'), { timeout: 120_000 });
  await waitFor(() => server.core.sessions.list().tasks.some((item) => item.title === 'offline_provider_b-session'), { timeout: 120_000 });
  await waitFor(
    () => server.core.chat.messages(200).messages.some((message) => message.id === 'offline-msg-a'),
    { timeout: 120_000 },
  );
  await waitFor(
    () => server.core.chat.messages(200).messages.some((message) => message.id === 'offline-msg-b'),
    { timeout: 120_000 },
  );

  // 服务器再下发：A 看到 B 的数据，B 看到 A 的数据。
  await waitFor(() => clientA.core.memory.get('offline/b')?.value === 'B 离线写入', { timeout: 120_000 });
  await waitFor(() => clientB.core.memory.get('offline/a')?.value === 'A 离线写入', { timeout: 120_000 });
  await waitFor(() => clientA.core.chat.messages(200).messages.some((message) => message.id === 'offline-msg-b'), { timeout: 120_000 });
  await waitFor(() => clientB.core.chat.messages(200).messages.some((message) => message.id === 'offline-msg-a'), { timeout: 120_000 });
});
