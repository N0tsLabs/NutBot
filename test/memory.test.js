import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryStore } from '../src/memory/store.js';
import { MemoryService } from '../src/memory/service.js';
import { encodeHlc } from '../src/core/hlc.js';

const hlc = (t, c, d = 'dev-a') => encodeHlc({ t, c, d });

function op(kind, key, h, value, extra = {}) {
  return { id: extra.id || `op-${h}`, hlc: h, deviceId: extra.deviceId || h.split(':')[2], kind, key, value, ts: 1000, tags: extra.tags };
}

test('LWW：后写入的 set 覆盖先写入的，与到达顺序无关', () => {
  const store = new MemoryStore();
  store.apply(op('mem.set', 'profile/tone', hlc(2000, 0), '简洁'));
  store.apply(op('mem.set', 'profile/tone', hlc(1000, 0), '啰嗦'));
  assert.equal(store.get('profile/tone').value, '简洁');

  const reversed = new MemoryStore();
  reversed.apply(op('mem.set', 'profile/tone', hlc(1000, 0), '啰嗦'));
  reversed.apply(op('mem.set', 'profile/tone', hlc(2000, 0), '简洁'));
  assert.equal(reversed.get('profile/tone').value, '简洁');
});

test('删除是墓碑，且更早的写入不会复活', () => {
  const store = new MemoryStore();
  store.apply(op('mem.set', 'fact/x', hlc(1000, 0), 'a'));
  store.apply(op('mem.del', 'fact/x', hlc(2000, 0)));
  store.apply(op('mem.set', 'fact/x', hlc(1500, 0), 'b'));
  const entry = store.get('fact/x');
  assert.equal(entry.deleted, true);
  assert.equal(store.list().length, 0);
});

test('append 按 HLC 排序并去重，跨设备不互相覆盖', () => {
  const store = new MemoryStore();
  store.apply(op('mem.append', 'journal/2026-10-27', hlc(1000, 0, 'laptop'), '早上先看邮件', { id: 'a1' }));
  store.apply(op('mem.append', 'journal/2026-10-27', hlc(3000, 0, 'desktop'), '下午改方案', { id: 'a2' }));
  store.apply(op('mem.append', 'journal/2026-10-27', hlc(2000, 0, 'laptop'), '中午开会', { id: 'a3' }));
  store.apply(op('mem.append', 'journal/2026-10-27', hlc(1500, 0, 'laptop'), '重复条目', { id: 'a3' }));

  const entry = store.get('journal/2026-10-27');
  assert.equal(entry.type, 'list');
  assert.deepEqual(entry.items.map((item) => item.text), ['早上先看邮件', '中午开会', '下午改方案']);
});

test('更晚的 set 会覆盖整个 list', () => {
  const store = new MemoryStore();
  store.apply(op('mem.append', 'journal/x', hlc(1000, 0), 'a'));
  store.apply(op('mem.set', 'journal/x', hlc(2000, 0), '整段替换'));
  assert.equal(store.get('journal/x').type, 'value');
  assert.equal(store.get('journal/x').value, '整段替换');
});

test('检索命中 key 与内容', () => {
  const store = new MemoryStore();
  store.apply(op('mem.set', 'fact/office', hlc(1000, 0), '公司在望京 SOHO'));
  store.apply(op('mem.set', 'profile/tone', hlc(2000, 0), '回答尽量短'));
  assert.equal(store.search('望京')[0].key, 'fact/office');
  assert.equal(store.search('tone')[0].key, 'profile/tone');
  assert.equal(store.search('不存在的词').length, 0);
});

test('OpLog 持久化与增量读取', () => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-mem-'));
  try {
    const paths = { oplog: join(dir, 'ops.jsonl'), snapshot: join(dir, 'snap.json') };
    const first = new MemoryService({ paths, maxValueBytes: 1024 }).open();
    first.write({ key: 'profile/name', value: '坚果' });
    const op1 = first.write({ key: 'fact/a', value: 1 });
    assert.equal(op1.seq, 2);
    assert.equal(first.since(0).ops.length, 2);
    assert.equal(first.since(1).ops.length, 1);

    // 重新打开：状态与游标都还在，哈希链校验通过
    const second = new MemoryService({ paths, maxValueBytes: 1024 }).open();
    assert.equal(second.get('profile/name').value, '坚果');
    assert.equal(second.oplog.latestSeq, 2);
    assert.equal(second.oplog.chainOk, true);

    // 远端 op：幂等 + LWW
    const remote = {
      id: 'remote-1',
      hlc: encodeHlc({ t: Date.now() + 10_000, c: 0, d: 'other' }),
      deviceId: 'other',
      kind: 'mem.set',
      key: 'profile/name',
      value: '跨设备更新',
    };
    const ingest = second.ingest([remote, remote]);
    assert.equal(ingest.accepted, 1);
    assert.equal(second.get('profile/name').value, '跨设备更新');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('记忆值超限被拒绝', () => {
  const service = new MemoryService({
    paths: { oplog: join(mkdtempSync(join(tmpdir(), 'n0ts-big-')), 'o.jsonl'), snapshot: join(tmpdir(), 'x.json') },
    maxValueBytes: 32,
  }).open();
  assert.throws(() => service.write({ key: 'fact/big', value: 'x'.repeat(100) }), /过大/);
  assert.throws(() => service.write({ key: 'bad key!', value: 1 }), /只允许/);
});
