/**
 * 客户端模式契约：
 * 凡是“同一个大脑”的数据，客户端读写都必须落到服务器。
 * 这组测试专门防止再出现“界面显示删了/改了，服务器其实没动”的问题。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'client-parity-password';

async function waitFor(fn, { timeout = 30_000, interval = 120 } = {}) {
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

test('client 模式：共享状态必须落到服务器', { timeout: 120_000 }, async (t) => {
  const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-parity-server-'));
  const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-parity-client-'));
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
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '测试', deviceName: '服务器' },
    lock: false,
  });
  client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent, lock: false });
  const serverBase = `http://127.0.0.1:${server.port}`;
  const clientBase = `http://127.0.0.1:${client.port}`;
  const serverToken = server.core.settings.uiToken;

  const joined = await call(clientBase, '/api/server/join', {
    method: 'POST',
    body: { serverUrl: serverBase, password: PASSWORD, deviceName: '笔记本' },
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  const clientToken = joined.data.uiToken;
  await waitFor(() => client.core.serverLink.connected);

  // 没带本机 token 的请求不能借客户端代理绕过鉴权。
  const unauthorized = await call(clientBase, '/api/goal');
  assert.equal(unauthorized.status, 401);

  /* ---------------------------- 目标 / 计划 ---------------------------- */
  const goal = await call(clientBase, '/api/goal', {
    method: 'POST',
    token: clientToken,
    body: { action: 'create', objective: '客户端设置的目标', maxRounds: 1 },
  });
  assert.equal(goal.status, 200, JSON.stringify(goal.data));
  assert.equal(server.core.state.get('chat/goal')?.objective, '客户端设置的目标');
  const goalRead = await call(clientBase, '/api/goal', { token: clientToken });
  assert.equal(goalRead.data.goal.objective, '客户端设置的目标');
  await call(clientBase, '/api/goal', { method: 'POST', token: clientToken, body: { action: 'clear' } });
  assert.equal(server.core.state.get('chat/goal'), null);

  const plan = await call(clientBase, '/api/plan', { method: 'POST', token: clientToken, body: { planMode: true } });
  assert.equal(plan.status, 200);
  assert.equal(server.core.state.get('chat/planMode'), true);
  assert.equal((await call(clientBase, '/api/plan', { token: clientToken })).data.planMode, true);
  await call(clientBase, '/api/plan', { method: 'POST', token: clientToken, body: { planMode: false } });

  /* --------------------------- 共享配置 / 助理 --------------------------- */
  const configRead = await call(clientBase, '/api/config', { token: clientToken });
  assert.equal(configRead.status, 200, JSON.stringify(configRead.data));
  assert.equal(configRead.data.local.mode, 'client');

  const configWrite = await call(clientBase, '/api/config', {
    method: 'PUT',
    token: clientToken,
    body: {
      workspace: '/tmp/parity-work',
      autoApprove: true,
      policy: { defaultMode: 'allowlist' },
    },
  });
  assert.equal(configWrite.status, 200, JSON.stringify(configWrite.data));
  assert.equal(server.core.state.get('config/workspace'), '/tmp/parity-work');
  assert.equal(server.core.state.get('config/autoApprove'), true);
  assert.equal(server.core.state.policy().defaultMode, 'allowlist');
  assert.equal(configWrite.data.local.mode, 'client');
  assert.equal(configWrite.data.workspace, '/tmp/parity-work');

  const harnessWrite = await call(clientBase, '/api/harness', {
    method: 'PUT',
    token: clientToken,
    body: { name: '共享助理名', persona: { tone: '更简短' } },
  });
  assert.equal(harnessWrite.status, 200, JSON.stringify(harnessWrite.data));
  assert.equal(server.core.state.profile().name, '共享助理名');
  const harnessRead = await call(clientBase, '/api/harness', { token: clientToken });
  assert.equal(harnessRead.data.harness.profile.name, '共享助理名');

  /* ------------------------------- 记忆 ------------------------------- */
  const memory = await call(clientBase, '/api/memory', {
    method: 'POST',
    token: clientToken,
    body: { key: 'profile/parity', value: '同一份记忆', tags: ['parity'] },
  });
  assert.equal(memory.status, 200, JSON.stringify(memory.data));
  assert.equal(server.core.memory.get('profile/parity')?.value, '同一份记忆');
  const memoryRead = await call(clientBase, '/api/memory?key=profile%2Fparity', { token: clientToken });
  assert.equal(memoryRead.data.entry.value, '同一份记忆');

  /* --------------------------- 文件历史 / 事件 --------------------------- */
  const beforeSha = (await server.core.blobs.put(Buffer.from('before text'))).sha;
  const afterSha = (await server.core.blobs.put(Buffer.from('after text'))).sha;
  const historyRecord = server.core.fileHistory.record({
    path: join(serverHome, 'parity.txt'),
    before: { sha: beforeSha, size: 11, exists: true },
    after: { sha: afterSha, size: 10, exists: true },
    tool: 'write_file',
    mode: 'write',
  });
  const historyList = await call(clientBase, '/api/history', { token: clientToken });
  assert.equal(historyList.status, 200, JSON.stringify(historyList.data));
  assert.ok(
    historyList.data.items.some((item) => item.id === historyRecord.id),
    '客户端应该看到主机上的文件历史',
  );
  const historyDiff = await call(clientBase, `/api/history/${historyRecord.id}`, { token: clientToken });
  assert.equal(historyDiff.status, 200, JSON.stringify(historyDiff.data));
  assert.equal(historyDiff.data.before, 'before text');
  assert.equal(historyDiff.data.after, 'after text');

  /* ---------------------------- 技能 / 定时 ---------------------------- */
  const skill = await call(clientBase, '/api/skills', {
    method: 'PUT',
    token: clientToken,
    body: { name: 'parity-skill', description: 'x', executor: 'shell', body: 'echo hi' },
  });
  assert.equal(skill.status, 200, JSON.stringify(skill.data));
  assert.ok(server.core.state.skills().some((item) => item.name === 'parity-skill'));

  const schedule = await call(clientBase, '/api/schedules', {
    method: 'POST',
    token: clientToken,
    body: { name: 'parity-schedule', cron: '0 * * * *', executor: 'shell', command: 'echo hi' },
  });
  assert.equal(schedule.status, 200, JSON.stringify(schedule.data));
  const scheduleId = schedule.data.schedule.id;
  assert.ok(server.core.scheduler.list().some((item) => item.id === scheduleId));
  await call(clientBase, `/api/schedules/${scheduleId}`, { method: 'DELETE', token: clientToken });
  assert.ok(!server.core.scheduler.list().some((item) => item.id === scheduleId));

  /* ------------------------------ MCP / 渠道 ------------------------------ */
  const mcp = await call(clientBase, '/api/mcp', {
    method: 'PUT',
    token: clientToken,
    body: { name: 'parity-mcp', transport: 'stdio', command: 'node', args: [], enabled: false },
  });
  assert.equal(mcp.status, 200, JSON.stringify(mcp.data));
  assert.ok(server.core.state.mcpServers().some((item) => item.name === 'parity-mcp'));
  await call(clientBase, '/api/mcp?name=parity-mcp', { method: 'DELETE', token: clientToken });
  assert.ok(!server.core.state.mcpServers().some((item) => item.name === 'parity-mcp'));

  const channel = await call(clientBase, '/api/channels', {
    method: 'PUT',
    token: clientToken,
    body: { name: 'parity-hook', transport: 'webhook', secret: 'x', allow: ['u1'] },
  });
  assert.equal(channel.status, 200, JSON.stringify(channel.data));
  assert.ok(server.core.state.channels().some((item) => item.name === 'parity-hook'));
  await call(clientBase, '/api/channels?name=parity-hook', { method: 'DELETE', token: clientToken });
  assert.ok(!server.core.state.channels().some((item) => item.name === 'parity-hook'));

  /* ------------------------------- 模型 ------------------------------- */
  const provider = await call(clientBase, '/api/models', {
    method: 'PUT',
    token: clientToken,
    body: {
      provider: {
        id: 'parity_provider',
        name: 'Parity',
        kind: 'openai',
        baseURL: 'http://127.0.0.1:9/v1',
        apiKey: 'sk-parity',
        models: [{ id: 'parity-model', name: 'Parity Model' }],
      },
      makeDefault: { model: 'parity-model' },
    },
  });
  assert.equal(provider.status, 200, JSON.stringify(provider.data));
  assert.ok(server.core.state.models().providers.parity_provider);
  const defaultModel = await call(clientBase, '/api/models/default', {
    method: 'POST',
    token: clientToken,
    body: { provider: 'parity_provider', model: 'parity-model' },
  });
  assert.equal(defaultModel.status, 200, JSON.stringify(defaultModel.data));
  assert.deepEqual(server.core.state.models().default, { provider: 'parity_provider', model: 'parity-model' });
  await call(clientBase, '/api/models?provider=parity_provider', { method: 'DELETE', token: clientToken });

  /* ---------------------------- 会话 / 对话 ---------------------------- */
  const created = await call(clientBase, '/api/sessions', {
    method: 'POST',
    token: clientToken,
    body: { title: '客户端会话', objective: '验证同一份会话' },
  });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const sid = created.data.session.id;
  assert.ok(server.core.sessions.get(sid), '会话应创建在服务器上');

  server.core.sessions.chat(sid).append({
    id: 'parity-msg',
    role: 'assistant',
    kind: 'text',
    text: '这条消息在服务器上',
    at: new Date().toISOString(),
  });
  const messages = await call(clientBase, `/api/chat/messages?sid=${sid}`, { token: clientToken });
  assert.ok(messages.data.messages.some((message) => message.text === '这条消息在服务器上'));

  const archived = await call(clientBase, '/api/sessions/bulk', {
    method: 'POST',
    token: clientToken,
    body: { action: 'archive', ids: [sid] },
  });
  assert.equal(archived.data.changed, 1);
  assert.equal(server.core.sessions.get(sid).archived, true);
  const unarchived = await call(clientBase, '/api/sessions/bulk', {
    method: 'POST',
    token: clientToken,
    body: { action: 'unarchive', ids: [sid] },
  });
  assert.equal(unarchived.data.changed, 1);
  assert.equal(server.core.sessions.get(sid).archived, false);
  const removed = await call(clientBase, '/api/sessions/bulk', {
    method: 'POST',
    token: clientToken,
    body: { action: 'delete', ids: [sid] },
  });
  assert.equal(removed.data.changed, 1);
  assert.equal(server.core.sessions.get(sid), null);
});
