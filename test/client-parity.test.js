/**
 * 本地优先契约：
 * 服务器只负责同步。服务器离线时，客户端仍然可以独立读写本地数据；
 * 服务器恢复后，本地增量必须自动同步回服务器。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'local-first-password';

async function waitFor(fn, { timeout = 60_000, interval = 150 } = {}) {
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

test('client 本地优先：服务器离线可读写，恢复后自动补齐同步', { timeout: 180_000 }, async (t) => {
  const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-local-first-server-'));
  const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-local-first-client-'));
  let server = null;
  let client = null;
  t.after(async () => {
    await client?.close();
    await server?.close();
    rmSync(serverHome, { recursive: true, force: true });
    rmSync(clientHome, { recursive: true, force: true });
  });

  server = await startHarness({
    home: serverHome,
    port: 0,
    host: '0.0.0.0',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '坚果', deviceName: '服务器' },
    lock: false,
  });
  const serverPort = server.port;
  client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent, lock: false });
  const serverBase = `http://127.0.0.1:${serverPort}`;
  const clientBase = `http://127.0.0.1:${client.port}`;

  const joined = await call(clientBase, '/api/server/join', {
    method: 'POST',
    body: { serverUrl: serverBase, password: PASSWORD, deviceName: '笔记本' },
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  const clientToken = joined.data.uiToken;
  await waitFor(() => client.core.serverLink.connected);

  // 服务器下线：客户端仍应能正常读写本地数据。
  await server.close();
  server = null;
  await waitFor(() => !client.core.serverLink.connected, { timeout: 20_000 });

  const configWrite = await call(clientBase, '/api/config', {
    method: 'PUT',
    token: clientToken,
    body: { workspace: '/tmp/local-first', autoApprove: true },
  });
  assert.equal(configWrite.status, 200, JSON.stringify(configWrite.data));
  assert.equal(client.core.state.get('config/workspace'), '/tmp/local-first');

  const goal = await call(clientBase, '/api/goal', {
    method: 'POST',
    token: clientToken,
    body: { action: 'create', objective: '离线也能用的目标', maxRounds: 1 },
  });
  assert.equal(goal.status, 200, JSON.stringify(goal.data));
  assert.equal(client.core.state.get('chat/goal')?.objective, '离线也能用的目标');

  const memory = await call(clientBase, '/api/memory', {
    method: 'POST',
    token: clientToken,
    body: { key: 'profile/local-first', value: '离线写入的记忆', tags: ['local-first'] },
  });
  assert.equal(memory.status, 200, JSON.stringify(memory.data));
  assert.equal(client.core.memory.get('profile/local-first')?.value, '离线写入的记忆');

  const provider = await call(clientBase, '/api/models', {
    method: 'PUT',
    token: clientToken,
    body: {
      provider: {
        id: 'local_first_provider',
        name: 'Local First',
        kind: 'openai',
        baseURL: 'http://127.0.0.1:9/v1',
        apiKey: 'sk-local-first',
        models: [{ id: 'local-first-model', name: 'Local First Model' }],
      },
      makeDefault: { model: 'local-first-model' },
    },
  });
  assert.equal(provider.status, 200, JSON.stringify(provider.data));
  assert.ok(client.core.state.models().providers.local_first_provider);

  const created = await call(clientBase, '/api/sessions', {
    method: 'POST',
    token: clientToken,
    body: { title: '离线会话', objective: '服务器恢复后应该同步' },
  });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const sid = created.data.session.id;
  assert.ok(client.core.sessions.get(sid));

  const audit = client.core.audit.tail(200);
  assert.ok(audit.some((entry) => entry.action === 'api.put' && entry.target === '/api/config'), '配置写入应留审计日志');
  assert.ok(audit.some((entry) => entry.action === 'api.post' && entry.target === '/api/memory'), '记忆写入应留审计日志');
  assert.ok(audit.some((entry) => entry.action === 'api.put' && entry.target === '/api/models'), '模型配置应留审计日志');
  assert.ok(audit.some((entry) => entry.action === 'api.post' && entry.target === '/api/sessions'), '会话创建应留审计日志');

  client.core.chat.append({
    id: 'local-first-message',
    role: 'user',
    kind: 'text',
    text: '离线期间写的对话',
    at: new Date().toISOString(),
  });

  // 服务器恢复：不需要用户重开软件，后台自动重连并补齐本地增量。
  server = await startHarness({
    home: serverHome,
    port: serverPort,
    host: '0.0.0.0',
    logger: silent,
    lock: false,
  });
  await waitFor(() => client.core.serverLink.connected, { timeout: 90_000 });
  await waitFor(() => server.core.state.get('config/workspace') === '/tmp/local-first', { timeout: 90_000 });
  await waitFor(() => server.core.state.get('chat/goal')?.objective === '离线也能用的目标', { timeout: 90_000 });
  await waitFor(() => server.core.memory.get('profile/local-first')?.value === '离线写入的记忆', { timeout: 90_000 });
  await waitFor(() => server.core.state.models().providers.local_first_provider, { timeout: 90_000 });
  await waitFor(() => server.core.sessions.get(sid), { timeout: 90_000 });
  await waitFor(
    () => server.core.chat.messages(200).messages.some((message) => message.id === 'local-first-message'),
    { timeout: 90_000 },
  );
});
