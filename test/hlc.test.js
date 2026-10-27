import test from 'node:test';
import assert from 'node:assert/strict';
import { compareHlc, createClock, decodeHlc, encodeHlc } from '../src/core/hlc.js';

test('HLC 编码可按字典序比较', () => {
  const a = encodeHlc({ t: 1000, c: 0, d: 'a' });
  const b = encodeHlc({ t: 1000, c: 1, d: 'a' });
  const c = encodeHlc({ t: 1001, c: 0, d: 'a' });
  assert.ok(a < b);
  assert.ok(b < c);
  assert.equal(compareHlc(a, b), -1);
  assert.equal(compareHlc(b, c), -1);
  assert.equal(compareHlc(a, a), 0);
  assert.deepEqual(decodeHlc(a), { t: 1000, c: 0, d: 'a' });
});

test('同一毫秒内多次 tick 单调递增', () => {
  let now = 1_700_000_000_000;
  const clock = createClock('dev1', () => now);
  const t1 = clock.tick();
  const t2 = clock.tick();
  const t3 = clock.tick();
  assert.ok(compareHlc(t1, t2) < 0);
  assert.ok(compareHlc(t2, t3) < 0);
  assert.equal(decodeHlc(t3).c, 2);
});

test('吸收远端时间后本地一定更大（因果一致）', () => {
  let now = 1_000;
  const clock = createClock('local', () => now);
  const remote = encodeHlc({ t: 5_000, c: 7, d: 'remote' });
  const after = clock.tick(remote);
  assert.ok(compareHlc(after, remote) > 0);
  assert.equal(decodeHlc(after).t, 5_000);
  assert.equal(decodeHlc(after).c, 8);
});

test('物理时钟回拨时仍然单调', () => {
  let now = 10_000;
  const clock = createClock('dev', () => now);
  const first = clock.tick();
  now = 5_000; // 时间被 NTP 回拨
  const second = clock.tick();
  assert.ok(compareHlc(second, first) > 0);
});

test('设备 ID 用于打破平局', () => {
  const a = encodeHlc({ t: 1, c: 1, d: 'aaa' });
  const b = encodeHlc({ t: 1, c: 1, d: 'bbb' });
  assert.equal(compareHlc(a, b), -1);
  assert.equal(compareHlc(b, a), 1);
});
