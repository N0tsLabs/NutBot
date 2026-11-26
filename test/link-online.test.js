/**
 * 设备在线状态：断开即离线，心跳超时离线，重启后不继承上次在线。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LinkServer } from '../src/harness/link-server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function makeServer(linksFile) {
  return new LinkServer({
    settings: { device: { id: 'srv' } },
    state: { device: () => null, devices: () => [], upsertDevice: () => {} },
    linksFile,
    logger: silent,
    localFetch: async () => null,
  });
}

test('设备在线：连接后在线，断开立刻离线', () => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-link-'));
  const server = makeServer(join(dir, 'links.json'));
  server.issueToken('dev_a', '笔记本', 'token-a');
  server.touch('dev_a');
  assert.equal(server.isOnline('dev_a'), true);
  server.markOffline('dev_a');
  assert.equal(server.isOnline('dev_a'), false);
});

test('设备在线：SSE 断开后下一次查询立刻离线', () => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-link-'));
  const server = makeServer(join(dir, 'links.json'));
  server.issueToken('dev_a', '笔记本', 'token-a');

  const req = new EventEmitter();
  const res = new EventEmitter();
  res.writeHead = () => {};
  res.write = () => true;
  res.flushHeaders = () => {};
  res.end = () => { res.writableEnded = true; res.emit('close'); };
  res.writableEnded = false;

  server.stream(req, res, 'token-a');
  assert.equal(server.isOnline('dev_a'), true);
  req.emit('close');
  assert.equal(server.isOnline('dev_a'), false);
});

test('设备在线：心跳超时后离线', () => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-link-'));
  const server = makeServer(join(dir, 'links.json'));
  server.issueToken('dev_a', '笔记本', 'token-a');
  server.touch('dev_a');
  server.links.get('dev_a').lastSeen = Date.now() - 31_000;
  assert.equal(server.isOnline('dev_a'), false);
  server.touch('dev_a');
  assert.equal(server.isOnline('dev_a'), true);
});

test('设备在线：服务重启后不继承上次的在线状态', () => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-link-'));
  const file = join(dir, 'links.json');
  const first = makeServer(file);
  first.issueToken('dev_a', '笔记本', 'token-a');
  first.touch('dev_a');
  assert.equal(first.isOnline('dev_a'), true);

  const second = makeServer(file);
  assert.equal(second.isOnline('dev_a'), false);
  assert.equal(second.isOnline('srv'), true);
});
