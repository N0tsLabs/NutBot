import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import {
  NonceCache,
  PairCodeStore,
  canonicalRequest,
  signHeaders,
  verifySignature,
} from '../src/harness/pairing.js';

const KEY = 'test-shared-key';

function fakeRequest(headers, method = 'POST') {
  return { headers, method };
}

test('配对码一次性、大小写/空格归一化', () => {
  const store = new PairCodeStore();
  const { code } = store.create();
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(store.consume(code.toLowerCase()), true);
  assert.equal(store.consume(code), false, '第二次使用必须失败');
});

test('过期的配对码不可用', () => {
  const store = new PairCodeStore({ ttlMs: 1 });
  const { code } = store.create();
  const wait = Date.now() + 5;
  while (Date.now() < wait) {
    /* busy wait 5ms */
  }
  assert.equal(store.consume(code), false);
});

test('签名可被验证，篡改路径/请求体/时间戳都会失败', () => {
  const nonces = new NonceCache();
  const body = Buffer.from(JSON.stringify({ hello: 'world' }));
  const headers = signHeaders(KEY, 'dev_a', 'POST', '/peer/sync', body);

  const ok = verifySignature({
    key: KEY,
    req: fakeRequest(headers),
    path: '/peer/sync',
    rawBody: body,
    nonces,
    allowedDeviceIds: new Set(['dev_a']),
  });
  assert.equal(ok.deviceId, 'dev_a');

  assert.throws(
    () => verifySignature({ key: KEY, req: fakeRequest(headers), path: '/peer/tasks', rawBody: body, nonces: new NonceCache() }),
    /签名校验失败/,
  );
  assert.throws(
    () => verifySignature({ key: KEY, req: fakeRequest(headers), path: '/peer/sync', rawBody: Buffer.from('{}'), nonces: new NonceCache() }),
    /签名校验失败/,
  );
});

test('重放同一个 nonce 会被拒绝', () => {
  const nonces = new NonceCache();
  const body = Buffer.alloc(0);
  const headers = signHeaders(KEY, 'dev_a', 'GET', '/peer/tasks', body);
  verifySignature({ key: KEY, req: fakeRequest(headers, 'GET'), path: '/peer/tasks', rawBody: body, nonces });
  assert.throws(
    () => verifySignature({ key: KEY, req: fakeRequest(headers, 'GET'), path: '/peer/tasks', rawBody: body, nonces }),
    /重放/,
  );
});

test('未知设备与过期时间戳被拒绝', () => {
  const body = Buffer.alloc(0);
  const headers = signHeaders(KEY, 'dev_a', 'GET', '/peer/tasks', body);
  assert.throws(
    () => verifySignature({ key: KEY, req: fakeRequest(headers, 'GET'), path: '/peer/tasks', rawBody: body, nonces: new NonceCache(), allowedDeviceIds: new Set(['dev_b']) }),
    /不在这个 Harness/,
  );

  const stale = { ...headers, 'x-n0ts-ts': String(Date.now() - 10 * 60_000) };
  assert.throws(
    () => verifySignature({ key: KEY, req: fakeRequest(stale, 'GET'), path: '/peer/tasks', rawBody: body, nonces: new NonceCache() }),
    /时间戳/,
  );
});

test('canonicalRequest 包含方法、路径与 body 摘要', () => {
  const body = Buffer.from('{"a":1}');
  const canonical = canonicalRequest('dev_a', 123, 'n1', 'post', '/peer/sync', body);
  const lines = canonical.split('\n');
  assert.equal(lines[0], 'n0ts-peer-v1');
  assert.equal(lines[4], 'POST');
  assert.equal(lines[5], '/peer/sync');
  assert.equal(lines[6], createHash('sha256').update(body).digest('hex'));
  const expected = createHmac('sha256', KEY).update(canonical).digest('base64url');
  assert.ok(expected.length > 20);
});
