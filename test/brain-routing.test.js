/**
 * 大脑路由：配置了服务器之后，对话回合只在服务器上跑。
 * 客户端把 /api/chat/* 转发给服务器，本机不再自己跑一轮。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { isLoopback, shouldBlockRemoteUi } from '../src/harness/server.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'correct-horse-battery-staple';

async function waitFor(fn, { timeout = 20_000, interval = 100 } = {}) {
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
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: response.status, data };
}

test('远程界面策略：服务器/单机对外，已连主机只走手机接口', () => {
  assert.equal(isLoopback('127.0.0.1'), true);
  assert.equal(isLoopback('::ffff:127.0.0.1'), true);
  assert.equal(isLoopback('::1'), true);
  assert.equal(isLoopback('192.168.1.20'), false);
  assert.equal(isLoopback(''), false);

  // 服务器模式和单机模式都允许局域网打开网页；登录仍然需要 uiToken。
  assert.equal(shouldBlockRemoteUi({ mode: 'server', address: '192.168.1.20' }), false);
  assert.equal(shouldBlockRemoteUi({ mode: 'peer', address: '192.168.1.20' }), false);
  assert.equal(shouldBlockRemoteUi({ mode: 'local', address: '192.168.1.20' }), false);
  assert.equal(shouldBlockRemoteUi({ mode: 'peer', address: '127.0.0.1' }), false);
  // 已连主机的设备不再单独对外，避免两个大脑；远程请用主机地址。
  assert.equal(shouldBlockRemoteUi({ mode: 'client', address: '10.0.0.5' }), true);
  assert.equal(shouldBlockRemoteUi({ mode: 'client', address: '10.0.0.5', env: { N0TS_ALLOW_REMOTE_UI: '1' } }), false);

  // 手机端接口要能从局域网访问（各自带令牌），否则已连主机的手机也连不上。
  for (const pathname of ['/api/phone/pair', '/api/phone/poll', '/api/phone/result', '/api/phone/inbound', '/api/phone/panel']) {
    assert.equal(shouldBlockRemoteUi({ mode: 'client', address: '192.168.1.20', pathname }), false, pathname);
  }
  // 已连主机时，管理类接口仍然只允许本机。
  for (const pathname of ['/api/phone/status', '/api/phone/exec', '/api/chat/messages', '/api/models', '/']) {
    assert.equal(shouldBlockRemoteUi({ mode: 'client', address: '192.168.1.20', pathname }), true, pathname);
  }
});

test('大脑路由：客户端把对话转发给服务器，本机不跑回合', { timeout: 90_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';
  const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-brain-server-'));
  const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-brain-client-'));
  let server = null;
  let client = null;

  t.after(async () => {
    await client?.close();
    await server?.close();
    for (const home of [serverHome, clientHome]) rmSync(home, { recursive: true, force: true });
    if (previousAdvertise === undefined) delete process.env.N0TS_ADVERTISE_HOST;
    else process.env.N0TS_ADVERTISE_HOST = previousAdvertise;
  });

  server = await startHarness({
    home: serverHome,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '坚果', deviceName: '服务器' },
  });
  const serverBase = `http://127.0.0.1:${server.port}`;
  const serverToken = server.core.settings.uiToken;

  client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent });
  const clientBase = `http://127.0.0.1:${client.port}`;
  const joined = await call(clientBase, '/api/server/join', {
    method: 'POST',
    body: { serverUrl: serverBase, password: PASSWORD, deviceName: '笔记本' },
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  const clientToken = joined.data.uiToken;
  await waitFor(() => client.core.serverLink.connected);

  // 大脑位置
  const clientBrain = await call(clientBase, '/api/brain', { token: clientToken });
  assert.equal(clientBrain.data.brain, 'server');
  assert.equal(clientBrain.data.reachable, true);
  const serverBrain = await call(serverBase, '/api/brain', { token: serverToken });
  assert.equal(serverBrain.data.brain, 'local');

  // 让服务器的大脑用假模型回复；客户端本机的 chat 一旦被调用就失败
  server.core.state.models = () => ({
    default: { provider: 'fake', model: 'fake-model' },
    providers: { fake: { kind: 'openai', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'sk-fake', models: [] } },
  });
  let step = 0;
  server.core.chat.chatFn = async () => {
    step += 1;
    // 第一轮先调一个只读工具，验证工具调用也会同步到其它设备。
    if (step === 1) {
      return {
        text: '',
        toolCalls: [{ id: 'call_1', name: 'list_devices', arguments: '{}' }],
      };
    }
    return { text: '来自服务器的大脑' };
  };
  client.core.chat.send = () => {
    throw new Error('客户端不应该自己跑对话回合');
  };

  // 收集服务器推过来的对话事件
  const events = [];
  client.core.events.on('chat.event', (event) => events.push(event));

  const sent = await call(clientBase, '/api/chat/messages', { method: 'POST', token: clientToken, body: { text: '你好' } });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));

  await waitFor(() => server.core.chat.messages(20).messages.some((message) => message.text === '来自服务器的大脑'));
  const serverThread = server.core.chat.messages(20).messages;
  assert.ok(serverThread.some((message) => message.role === 'user' && message.text === '你好'));

  // 客户端读到的就是服务器线程
  const read = await call(clientBase, '/api/chat/messages?limit=20', { token: clientToken });
  assert.equal(read.status, 200);
  assert.ok(read.data.messages.some((message) => message.text === '来自服务器的大脑'));

  // 事件也推过来了（界面才不用轮询）：开始、工具调用、消息、结束都要有。
  await waitFor(() => events.some((event) => event.type === 'run.end'));
  assert.ok(events.some((event) => event.type === 'run.start'), '其它设备要收到 run.start 才能显示回复动画');
  assert.ok(events.some((event) => event.type === 'tool.start' && event.name === 'list_devices'), '工具调用要同步');
  assert.ok(events.some((event) => event.type === 'message' && event.message?.kind === 'tool'), '工具结果气泡要同步');

  // 审批走同一个大脑：未知 id 由服务器返回 approval_expired
  const approved = await call(clientBase, '/api/chat/approve', { method: 'POST', token: clientToken, body: { id: 'not-exist' } });
  assert.equal(approved.status, 404);
  assert.equal(approved.data?.error?.code, 'approval_expired');
});
