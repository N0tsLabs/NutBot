/**
 * 限流：登录失败锁定、加入 challenge 防刷、手机配对防刷。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RateLimiter } from '../src/core/rate-limit.js';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('RateLimiter：窗口内超限锁定，结束后恢复', () => {
  let now = 1_000;
  const limiter = new RateLimiter({ max: 2, windowMs: 1000, lockMs: 5000, now: () => now });
  assert.equal(limiter.hit('ip').ok, true);
  assert.equal(limiter.hit('ip').ok, true);
  assert.equal(limiter.hit('ip').ok, false);
  assert.equal(limiter.blocked('ip').blocked, true);
  now += 5000;
  assert.equal(limiter.blocked('ip').blocked, false);
  assert.equal(limiter.hit('ip').ok, true);
});

test('RateLimiter：失败计数达到阈值才锁', () => {
  let now = 1_000;
  const limiter = new RateLimiter({ max: 3, windowMs: 10_000, lockMs: 5000, now: () => now });
  assert.equal(limiter.fail('ip').ok, true);
  assert.equal(limiter.fail('ip').ok, true);
  assert.equal(limiter.fail('ip').ok, false);
  assert.equal(limiter.blocked('ip').blocked, true);
  limiter.clear('ip');
  assert.equal(limiter.blocked('ip').blocked, false);
});

test('登录：连续错误 token 触发 429', { timeout: 30_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-login-limit-'));
  const server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.port}/api/login`;
  let last = null;
  for (let index = 0; index < 12; index += 1) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'wrong-token' }),
    });
    last = { status: response.status, body: await response.json() };
  }
  assert.equal(last.status, 429);
  assert.equal(last.body.error.code, 'rate_limited');
});

test('手机配对：连续尝试触发 429', { timeout: 30_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-pair-limit-'));
  const server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.port}/api/phone/pair`;
  let last = null;
  for (let index = 0; index < 12; index += 1) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: '000000', name: 'test' }),
    });
    last = { status: response.status, body: await response.json() };
  }
  assert.equal(last.status, 429);
  assert.equal(last.body.error.code, 'rate_limited');
});
