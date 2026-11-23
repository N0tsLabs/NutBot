import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { ChatOutbox, isOfflineError } from '../src/harness/outbox.js';

const silent = createLogger('test', { level: 'silent' });
const base = (port) => `http://127.0.0.1:${port}`;

async function waitFor(fn, timeout = 20_000, label = '条件') {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error(`等待超时：${label}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

test('outbox：写入、落盘、删除与失败计数', () => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-outbox-'));
  try {
    const file = join(dir, 'outbox.json');
    const box = new ChatOutbox({ file });
    const item = box.add({ text: '你好', sid: 'main' });
    assert.equal(box.count(), 1);
    const reopened = new ChatOutbox({ file });
    assert.equal(reopened.count(), 1);
    assert.equal(reopened.list()[0].text, '你好');
    reopened.markAttempt(item.id, 'offline');
    assert.equal(reopened.list()[0].attempts, 1);
    assert.equal(reopened.remove(item.id), true);
    assert.equal(reopened.count(), 0);
    assert.equal(new ChatOutbox({ file }).count(), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('离线错误分类：只把网络/大脑不可达当成可排队', () => {
  assert.equal(isOfflineError({ code: 'brain_offline', status: 503 }), true);
  assert.equal(isOfflineError({ status: 502, message: 'bad gateway' }), true);
  assert.equal(isOfflineError({ code: 'model_error', status: 400, message: 'model not found' }), false);
  assert.equal(isOfflineError({ message: 'fetch failed' }), true);
});

test('客户端大脑离线：消息进 outbox，服务器恢复后自动补发', async (t) => {
  const homes = {
    server: mkdtempSync(join(tmpdir(), 'n0ts-outbox-s-')),
    client: mkdtempSync(join(tmpdir(), 'n0ts-outbox-c-')),
  };
  const instances = [];
  let server = null;
  let client = null;
  let serverPort = 0;
  t.after(async () => {
    for (const instance of instances) await instance?.close().catch(() => {});
    for (const home of Object.values(homes)) rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({
    home: homes.server,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', mode: 'server', password: 'test-password-1234' },
  });
  serverPort = server.port;
  instances.push(server);

  client = await startHarness({ home: homes.client, port: 0, host: '127.0.0.1', logger: silent });
  instances.push(client);
  const joined = await fetch(`${base(client.port)}/api/server/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: base(serverPort), password: 'test-password-1234', deviceName: '客户端' }),
  }).then((response) => response.json());
  assert.equal(joined.ok, true, JSON.stringify(joined));
  await waitFor(() => client.core.serverLink.connected, 15_000, '客户端连上服务器');

  // 停掉服务器：客户端应进入离线状态。
  await server.close();
  instances.splice(instances.indexOf(server), 1);
  server = null;
  client.core.serverLink.stop();
  client.core.serverLink.setConnected(false, 'stopped');

  const headers = {
    authorization: `Bearer ${client.core.settings.uiToken}`,
    'content-type': 'application/json',
  };
  const sent = await fetch(`${base(client.port)}/api/chat/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ text: '离线时发的消息' }),
  }).then((response) => response.json());
  assert.equal(sent.queued, true, JSON.stringify(sent));
  assert.equal(sent.count, 1);

  const listed = await fetch(`${base(client.port)}/api/chat/outbox`, { headers }).then((response) => response.json());
  assert.equal(listed.count, 1);
  assert.equal(listed.items[0].text, '离线时发的消息');

  // 同一端口重启服务器，客户端重连后补发。
  server = await startHarness({ home: homes.server, port: serverPort, host: '127.0.0.1', logger: silent });
  instances.push(server);
  client.core.serverLink.start();
  await waitFor(() => client.core.serverLink.connected, 20_000, '客户端重新连上服务器');
  await client.core.flushOutbox();
  const left = await fetch(`${base(client.port)}/api/chat/outbox`, { headers }).then((response) => response.json());
  assert.equal(left.count, 0);

  const messages = server.core.chat.messages(50).messages;
  assert.ok(messages.some((message) => message.role === 'user' && message.text === '离线时发的消息'));
});
