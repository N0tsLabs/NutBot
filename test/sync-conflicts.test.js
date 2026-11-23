/**
 * 同步冲突：两台设备在 60 秒内并发覆盖同一个 key 时记录 winner/loser。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/memory/store.js';
import { encodeHlc } from '../src/core/hlc.js';

test('MemoryStore：并发覆盖记录 winner/loser', () => {
  const conflicts = [];
  const store = new MemoryStore({ onConflict: (item) => conflicts.push(item) });
  store.apply({
    key: 'fact/coffee',
    value: '美式',
    hlc: encodeHlc({ t: 1000, c: 0, d: 'devA' }),
    deviceId: 'devA',
    ts: 1000,
    kind: 'mem.set',
  });
  store.apply({
    key: 'fact/coffee',
    value: '拿铁',
    hlc: encodeHlc({ t: 1000, c: 1, d: 'devB' }),
    deviceId: 'devB',
    ts: 2000,
    kind: 'mem.set',
  });
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].key, 'fact/coffee');
  assert.equal(conflicts[0].winner.value, '拿铁');
  assert.equal(conflicts[0].loser.value, '美式');
  assert.equal(conflicts[0].winner.deviceId, 'devB');
  assert.equal(conflicts[0].loser.deviceId, 'devA');
});

test('MemoryStore：同设备更新不记冲突', () => {
  const conflicts = [];
  const store = new MemoryStore({ onConflict: (item) => conflicts.push(item) });
  store.apply({
    key: 'fact/tea',
    value: '红茶',
    hlc: encodeHlc({ t: 1000, c: 0, d: 'devA' }),
    deviceId: 'devA',
    ts: 1000,
    kind: 'mem.set',
  });
  store.apply({
    key: 'fact/tea',
    value: '绿茶',
    hlc: encodeHlc({ t: 1000, c: 1, d: 'devA' }),
    deviceId: 'devA',
    ts: 1500,
    kind: 'mem.set',
  });
  assert.equal(conflicts.length, 0);
});
