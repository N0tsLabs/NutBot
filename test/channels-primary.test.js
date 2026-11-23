/**
 * 主要渠道：唯一性、webhook 主动推送、签名、无主渠道/停用回退。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { verifyWebhook } from '../src/harness/channels.js';
import { KoishiHost } from '../src/harness/channels-koishi.js';

const silent = createLogger('test', { level: 'silent' });
const SECRET = 'primary-channel-secret';

async function receiver({ failFirst = 0 } = {}) {
  const messages = [];
  let count = 0;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      count += 1;
      messages.push({ headers: req.headers, raw, status: count <= failFirst ? 500 : 200 });
      res.writeHead(count <= failFirst ? 500 : 200, { 'content-type': 'text/plain' });
      res.end('ok');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    url: `http://127.0.0.1:${port}/push`,
    messages,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('渠道测试：定向发送 + /api/channels/:name/test', { timeout: 30_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-channel-test-'));
  const sink = await receiver();
  const server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  t.after(async () => {
    await server.close();
    await sink.close();
    rmSync(home, { recursive: true, force: true });
  });
  server.core.state.upsertChannel({ name: 'hook', transport: 'webhook', secret: SECRET, primary: false, target: sink.url });

  const response = await fetch(`http://127.0.0.1:${server.port}/api/channels/hook/test`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${server.core.settings.uiToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ text: '测试消息' }),
  });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.channel, 'hook');
  assert.equal(sink.messages.length, 1);
  assert.match(sink.messages[0].raw, /测试消息/);
});

test('主要渠道：主渠道失败回退到备用渠道', { timeout: 30_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-channel-fallback-'));
  const sink = await receiver();
  const server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  t.after(async () => {
    await server.close();
    await sink.close();
    rmSync(home, { recursive: true, force: true });
  });
  server.core.state.upsertChannel({
    name: 'dead',
    transport: 'webhook',
    secret: SECRET,
    primary: true,
    target: 'http://127.0.0.1:1/dead',
  });
  server.core.state.upsertChannel({
    name: 'backup',
    transport: 'webhook',
    secret: SECRET,
    primary: false,
    target: sink.url,
  });

  const result = await server.core.channels.outbound('回退测试');
  assert.equal(result.ok, true);
  assert.equal(result.fallback, true);
  assert.equal(result.channel, 'backup');
  assert.equal(sink.messages.length, 1);
  assert.match(sink.messages[0].raw, /回退测试/);
});

test('主要渠道：唯一、webhook 主动推送带签名', { timeout: 30_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-primary-'));
  const sink = await receiver();
  const server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  t.after(async () => {
    await server.close();
    await sink.close();
    rmSync(home, { recursive: true, force: true });
  });
  const core = server.core;

  core.state.upsertChannel({ name: 'hook', transport: 'webhook', secret: SECRET, primary: true, target: sink.url });
  assert.equal(core.state.primaryChannel().name, 'hook');

  const pushed = await core.channels.outbound('任务完成：A/B/C 都已跑完', { taskId: 't1' });
  assert.equal(pushed.ok, true);
  assert.equal(sink.messages.length, 1);
  const duplicate = await core.channels.outbound('任务完成：A/B/C 都已跑完', { taskId: 't1' });
  assert.equal(duplicate.deduped, true);
  assert.equal(sink.messages.length, 1);
  const message = sink.messages[0];
  assert.match(message.raw, /任务完成/);
  const checked = verifyWebhook(SECRET, {
    'x-n0ts-timestamp': message.headers['x-n0ts-timestamp'],
    'x-n0ts-signature': message.headers['x-n0ts-signature'],
  }, Buffer.from(message.raw));
  assert.equal(checked.ok, true);

  core.tasks.events.emit('task.updated', {
    id: 'task-schedule-1',
    scheduleId: 'sch-1',
    title: '每日日报',
    status: 'succeeded',
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(sink.messages.length, 2);
  assert.match(sink.messages[1].raw, /定时任务《每日日报》已完成/);

  core.state.upsertChannel({ name: 'hook2', transport: 'webhook', secret: SECRET, primary: true, target: sink.url });
  assert.equal(core.state.channel('hook').primary, false);
  assert.equal(core.state.primaryChannel().name, 'hook2');

  core.state.upsertChannel({ name: 'hook2', transport: 'webhook', secret: SECRET, primary: true, enabled: false, target: sink.url });
  const skipped = await core.channels.outbound('不应发出');
  assert.equal(skipped.ok, false);
  assert.equal(skipped.reason, 'no_primary');
});

test('主要渠道：没有配置时 outbound 安全返回', async () => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-primary-empty-'));
  const server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  try {
    const result = await server.core.channels.outbound('hello');
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'no_primary');
  } finally {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('主要渠道：5xx 自动重试后成功', { timeout: 30_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-primary-retry-'));
  const sink = await receiver({ failFirst: 1 });
  const server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  t.after(async () => {
    await server.close();
    await sink.close();
    rmSync(home, { recursive: true, force: true });
  });
  const core = server.core;
  core.state.upsertChannel({ name: 'hook', transport: 'webhook', secret: SECRET, primary: true, target: sink.url });
  const pushed = await core.channels.outbound('重试一次');
  assert.equal(pushed.ok, true);
  assert.equal(pushed.attempts, 2);
  assert.equal(sink.messages.length, 2);
  assert.equal(sink.messages[0].status, 500);
  assert.equal(sink.messages[1].status, 200);
});

test('主要渠道：Koishi bot 出站走 sendMessage(target)', async () => {
  const sent = [];
  const host = new KoishiHost({ core: {}, channels: { localChannels: () => [] } });
  host.ctx = {
    bots: [{
      platform: 'qq',
      status: 1,
      async sendMessage(target, text) { sent.push({ target, text }); },
    }],
  };
  const result = await host.send({ name: 'qq', platform: 'qq', target: 'group-42' }, '任务完成了');
  assert.equal(result.ok, true);
  assert.deepEqual(sent, [{ target: 'group-42', text: '任务完成了' }]);
  await assert.rejects(() => host.send({ name: 'qq', platform: 'qq', target: '' }, 'x'), /target/);
});
