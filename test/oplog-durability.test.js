/**
 * 记忆日志的断电回归：半行、截断、压缩。
 *
 * 这三种情况以前都会静默丢数据：
 *   - 断电留下半行时只 break，半行留着不删，下一次追加粘在它后面 → 重启后读不到；
 *   - 压缩把日志直接写成空文件 → 断电时快照已前进、日志已空 → 永久丢失。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OpLog } from '../src/memory/oplog.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'n0ts-oplog-'));
}

function put(log, key, index) {
  return log.append({
    id: `op-${index}`,
    hlc: `2026-01-01T00:00:0${index}.000Z-000000-dev-a`,
    deviceId: 'dev-a',
    kind: 'mem.set',
    key,
    value: { text: `值-${key}` },
  });
}

test('断电留下半行：启动时真正截断、备份损坏内容，之后的新写入重启后可见', () => {
  const home = tempDir();
  try {
    const file = join(home, 'memory.ops.jsonl');
    const first = new OpLog({ file, logger: silent }).open();
    put(first, 'fact/a', 1);
    put(first, 'fact/b', 2);

    // 模拟断电：最后一次写入只落了一半，而且是合法的 UTF-8 前缀。
    appendFileSync(file, '{"seq":3,"id":"op-3","hlc":"2026-01-01T00:00:03."');

    const second = new OpLog({ file, logger: silent }).open();
    assert.equal(second.latestSeq, 2, '完整记录必须都还在');
    assert.deepEqual(second.ops.map((op) => op.key), ['fact/a', 'fact/b']);

    // 损坏内容另存备份，不是直接丢。
    const backups = readdirSync(home).filter((name) => name.includes('.corrupt-'));
    assert.equal(backups.length, 1, '损坏尾部应该有备份文件');
    assert.match(readFileSync(join(home, backups[0]), 'utf8'), /"op-3"/);

    // 关键回归：截断后继续写入，重启必须看得到（以前半行会和下一条粘起来）。
    put(second, 'fact/c', 3);
    const third = new OpLog({ file, logger: silent }).open();
    assert.equal(third.latestSeq, 3);
    assert.deepEqual(third.ops.map((op) => op.key), ['fact/a', 'fact/b', 'fact/c']);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('压缩：快照 + 原子替换日志，数据不丢且能继续写', () => {
  const home = tempDir();
  try {
    const file = join(home, 'memory.ops.jsonl');
    const log = new OpLog({ file, logger: silent }).open();
    put(log, 'fact/1', 1);
    put(log, 'fact/2', 2);
    put(log, 'fact/3', 3);

    const entries = [{ key: 'fact/1', value: { text: '值-fact/1' } }];
    assert.equal(log.compactIfNeeded(() => entries, 1), true);
    assert.equal(log.latestSeq, 3);
    // 日志仍然存在（空文件），而不是被删掉或写成半截。
    assert.equal(existsSync(file), true);
    assert.equal(statSync(file).size, 0);
    assert.equal(existsSync(log.snapshotFile), true);

    const reopened = new OpLog({ file, logger: silent }).open();
    assert.equal(reopened.baseSeq, 3, '压缩后的 seq 必须从快照接上');
    assert.deepEqual(reopened.snapshotEntries, entries);
    assert.equal(reopened.since(0).needSnapshot, true);

    // 压缩后继续写：seq 接着 4，重启仍能看到。
    put(reopened, 'fact/4', 4);
    const again = new OpLog({ file, logger: silent }).open();
    assert.equal(again.latestSeq, 4);
    assert.deepEqual(again.since(3).ops.map((op) => op.key), ['fact/4']);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
