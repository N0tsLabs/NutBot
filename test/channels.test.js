/**
 * IM 渠道（webhook 传输）：签名、时间窗、白名单、幂等、端到端回复、IM 里的审批降级。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { signWebhook, verifyWebhook, extractText } from '../src/harness/channels.js';

const silent = createLogger('test', { level: 'silent' });
const SECRET = 'channel-test-secret';
const PASSWORD = 'channel-test-password-123';

async function waitFor(fn, timeout = 20_000) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

test('webhook 签名：有效、篡改、过期', () => {
  const raw = Buffer.from(JSON.stringify({ hello: '世界' }));
  const now = 1_700_000_000_000;
  const timestamp = Math.floor(now / 1000);
  const signature = signWebhook(SECRET, timestamp, raw);

  assert.deepEqual(verifyWebhook(SECRET, { 'x-n0ts-timestamp': String(timestamp), 'x-n0ts-signature': signature }, raw, now), { ok: true });
  assert.equal(verifyWebhook(SECRET, { 'x-n0ts-timestamp': String(timestamp), 'x-n0ts-signature': signature }, Buffer.from('{}'), now).reason, 'signature');
  assert.equal(verifyWebhook(SECRET, { 'x-n0ts-timestamp': String(timestamp - 400), 'x-n0ts-signature': signature }, raw, now).reason, 'timestamp');
  assert.equal(verifyWebhook(SECRET, {}, raw, now).reason, 'missing_timestamp');
});

test('消息链：只取文本，忽略图片', () => {
  assert.equal(extractText({ message: [{ type: 'Plain', text: '你好' }, { type: 'Image', url: 'x' }, { type: 'Plain', text: '在吗' }] }), '你好\n在吗');
  assert.equal(extractText({ text: '  单条  ' }), '单条');
  assert.equal(extractText('直接字符串'), '直接字符串');
});

test('渠道：webhook 端到端（签名 → 大脑 → 回复）', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-channel-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  const core = server.core;
  core.state.models = () => ({
    default: { provider: 'fake', model: 'fake' },
    providers: { fake: { kind: 'openai', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'sk-fake', models: [] } },
  });
  core.chat.chatFn = async ({ messages }) => {
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    return { text: `收到：${lastUser?.content || ''}` };
  };

  const base = `http://127.0.0.1:${server.port}`;
  const token = core.settings.uiToken;
  const created = await fetch(`${base}/api/channels`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'hook', transport: 'webhook', secret: SECRET, allow: ['u1'] }),
  }).then((res) => res.json());
  assert.equal(created.ok, true, JSON.stringify(created));
  assert.equal(created.channel.hasSecret, true);
  assert.equal('secret' in created.channel, false, '接口不能回传 secret');

  const post = async (payload, { secret = SECRET, tsOffset = 0, idempotency = '' } = {}) => {
    const raw = Buffer.from(JSON.stringify(payload));
    const timestamp = Math.floor(Date.now() / 1000) + tsOffset;
    const headers = {
      'content-type': 'application/json',
      'x-n0ts-timestamp': String(timestamp),
      'x-n0ts-signature': signWebhook(secret, timestamp, raw),
      ...(idempotency ? { 'x-n0ts-idempotency-key': idempotency } : {}),
    };
    const response = await fetch(`${base}/api/channels/hook/inbound`, { method: 'POST', headers, body: raw });
    return { status: response.status, data: await response.json() };
  };

  const ok = await post({ session_id: 's1', sender: { id: 'u1', name: '我' }, message: [{ type: 'Plain', text: '现在几点' }] });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.text, '收到：现在几点');
  assert.ok(core.chat.messages(10).messages.some((message) => message.role === 'user' && message.text === '现在几点'));

  const badSig = await post({ session_id: 's2', sender: { id: 'u1' }, text: 'x' }, { secret: 'wrong' });
  assert.equal(badSig.status, 401);
  assert.equal(badSig.data.error.code, 'channel_signature');

  const stale = await post({ session_id: 's3', sender: { id: 'u1' }, text: 'x' }, { tsOffset: -400 });
  assert.equal(stale.status, 401);

  const denied = await post({ session_id: 's4', sender: { id: 'stranger' }, text: 'x' });
  assert.equal(denied.status, 403);
  assert.equal(denied.data.error.code, 'channel_denied');

  const first = await post({ session_id: 's5', sender: { id: 'u1' }, text: '幂等' }, { idempotency: 'idem-1' });
  assert.equal(first.status, 200);
  const second = await post({ session_id: 's5', sender: { id: 'u1' }, text: '幂等' }, { idempotency: 'idem-1' });
  assert.equal(second.data.duplicate, true);

  const status = await fetch(`${base}/api/channels`, { headers: { authorization: `Bearer ${token}` } }).then((res) => res.json());
  assert.equal(status.channels.length, 1);
  assert.equal(status.channels[0].name, 'hook');
  assert.equal('secret' in status.channels[0], false);
});

test('渠道：绑定在客户端设备时，回合转发给服务器大脑', { timeout: 60_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';
  const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-channel-server-'));
  const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-channel-client-'));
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
  client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent });
  const joined = await fetch(`http://127.0.0.1:${client.port}/api/server/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: `http://127.0.0.1:${server.port}`, password: PASSWORD, deviceName: '笔记本' }),
  }).then((res) => res.json());
  assert.ok(joined.ok, JSON.stringify(joined));
  await waitFor(() => client.core.serverLink.connected);

  // 服务器大脑用假模型；客户端不自带模型
  server.core.state.models = () => ({
    default: { provider: 'fake', model: 'fake' },
    providers: { fake: { kind: 'openai', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'sk-fake', models: [] } },
  });
  server.core.chat.chatFn = async ({ messages }) => {
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    return { text: `服务器收到：${lastUser?.content || ''}` };
  };

  // 渠道绑定到笔记本：只有笔记本“拥有”它
  const channel = client.core.state.upsertChannel({
    name: 'qq',
    transport: 'webhook',
    secret: SECRET,
    allow: ['u1'],
    deviceId: client.core.deviceId,
  });
  assert.equal(server.core.channels.owns(channel), false, '服务器不该抢绑在笔记本上的渠道');
  assert.equal(client.core.channels.owns(channel), true);

  const raw = Buffer.from(JSON.stringify({ session_id: 's1', sender: { id: 'u1' }, text: '你好' }));
  const timestamp = Math.floor(Date.now() / 1000);
  const reply = await client.core.channels.inbound('qq', {
    headers: { 'x-n0ts-timestamp': String(timestamp), 'x-n0ts-signature': signWebhook(SECRET, timestamp, raw) },
    raw,
  });
  assert.equal(reply.text, '服务器收到：你好');
  await waitFor(() => server.core.chat.messages(10).messages.some((message) => message.text === '你好'));
});

test('渠道：IM 里遇到需要批准的工具，自动拒绝并说明', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-channel-approval-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  const core = server.core;
  core.state.channels ? null : null;
  core.state.upsertChannel({ name: 'hook', transport: 'webhook', secret: SECRET, allow: ['u1'] });
  core.channels.start();
  core.state.models = () => ({
    default: { provider: 'fake', model: 'fake' },
    providers: { fake: { kind: 'openai', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'sk-fake', models: [] } },
  });

  let step = 0;
  core.chat.chatFn = async () => {
    step += 1;
    if (step === 1) {
      return {
        text: '',
        toolCalls: [{ id: 'call_run', name: 'run', arguments: JSON.stringify({ command: 'echo hi' }) }],
        raw: { tool_calls: [{ id: 'call_run', type: 'function', function: { name: 'run', arguments: '{}' } }] },
      };
    }
    return { text: '那需要在电脑上确认一下' };
  };

  const raw = Buffer.from(JSON.stringify({ session_id: 's1', sender: { id: 'u1' }, text: '帮我跑个命令' }));
  const timestamp = Math.floor(Date.now() / 1000);
  const response = await fetch(`http://127.0.0.1:${server.port}/api/channels/hook/inbound`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-n0ts-timestamp': String(timestamp),
      'x-n0ts-signature': signWebhook(SECRET, timestamp, raw),
    },
    body: raw,
  });
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  assert.match(data.text, /需要你批准/);
  assert.match(data.text, /电脑上确认/);
});
