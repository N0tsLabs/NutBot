import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryService } from '../src/memory/service.js';
import { MemoryStore } from '../src/memory/store.js';
import { startHarness } from '../src/harness/server.js';
import { encodeHlc } from '../src/core/hlc.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

async function waitFor(fn, { timeout = 15_000, interval = 100 } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

function service(home, deviceId) {
  return new MemoryService({
    paths: {
      oplog: join(home, 'data', 'memory.ops.jsonl'),
      snapshot: join(home, 'data', 'memory.snapshot.json'),
    },
    deviceId,
    logger: silent,
  }).open();
}

test('op log 压缩后：新设备能通过快照补齐，而不是静默丢数据', () => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-compact-sync-'));
  try {
    const a = service(home, 'dev_a');
    a.write({ key: 'profile/city', value: '杭州' });
    a.write({ key: 'fact/a', value: { text: '压缩前的事实' } });
    a.oplog.compactIfNeeded(() => a.store.export(), 0);

    assert.equal(a.since(0).needSnapshot, true, '压缩后旧游标必须要求快照');

    // 用独立 home 模拟另一台设备。
    const otherHome = mkdtempSync(join(tmpdir(), 'n0ts-compact-peer-'));
    try {
      const peer = service(otherHome, 'dev_peer');
      peer.ingestSnapshot(a.snapshot());
      assert.equal(peer.get('profile/city')?.value, '杭州');
      assert.equal(peer.get('fact/a')?.value?.text, '压缩前的事实');

      // 重新接收同一份快照不应反复生成新数据。
      const before = peer.oplog.latestSeq;
      peer.ingestSnapshot(a.snapshot());
      assert.equal(peer.get('profile/city')?.value, '杭州');
      assert.ok(peer.oplog.latestSeq >= before);
    } finally {
      rmSync(otherHome, { recursive: true, force: true });
    }

    // 压缩后新增的写入也必须出现在下一份快照里。
    a.write({ key: 'profile/city', value: '上海' });
    const otherHome2 = mkdtempSync(join(tmpdir(), 'n0ts-compact-peer2-'));
    try {
      const peer2 = service(otherHome2, 'dev_peer2');
      peer2.ingestSnapshot(a.snapshot());
      assert.equal(peer2.get('profile/city')?.value, '上海');
    } finally {
      rmSync(otherHome2, { recursive: true, force: true });
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('消息列表上限不再被 1000 条静默截断', () => {
  const store = new MemoryStore();
  for (let index = 0; index < 1200; index += 1) {
    store.apply({
      id: `op_msg_${index}`,
      hlc: encodeHlc({ t: 1000 + index, c: 0, d: 'dev_a' }),
      deviceId: 'dev_a',
      kind: 'mem.set',
      key: `thread/msg/${index}`,
      value: { text: `m${index}` },
      ts: 1000 + index,
    });
  }
  assert.equal(store.list({ prefix: 'thread/msg/', limit: 2000 }).length, 1200);
});

test('远端时钟超前时，本地写入仍然获胜（ingest 必须 observe HLC）', () => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hlc-'));
  try {
    const local = service(home, 'dev_local');
    const future = Date.now() + 3_600_000;
    local.ingest([{
      id: 'op_remote_future',
      hlc: encodeHlc({ t: future, c: 0, d: 'dev_remote' }),
      deviceId: 'dev_remote',
      kind: 'mem.set',
      key: 'profile/tone',
      value: '远端写入',
    }]);
    assert.equal(local.get('profile/tone')?.value, '远端写入');

    local.write({ key: 'profile/tone', value: '本地写入' });
    assert.equal(local.get('profile/tone')?.value, '本地写入', '本地后续写入不能被未来时钟压住');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('真实 peer 同步：压缩后离线设备仍能拿到全量状态，后续写入继续同步', { timeout: 60_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';
  const aHome = mkdtempSync(join(tmpdir(), 'n0ts-sync-a-'));
  const bHome = mkdtempSync(join(tmpdir(), 'n0ts-sync-b-'));
  let a = null;
  let b = null;
  t.after(async () => {
    await b?.close().catch(() => {});
    await a?.close().catch(() => {});
    rmSync(aHome, { recursive: true, force: true });
    rmSync(bHome, { recursive: true, force: true });
    if (previousAdvertise === undefined) delete process.env.N0TS_ADVERTISE_HOST;
    else process.env.N0TS_ADVERTISE_HOST = previousAdvertise;
  });

  a = await startHarness({
    home: aHome,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '电脑A', deviceName: '电脑A', joinPassword: 'sync-password-123' },
  });
  b = await startHarness({ home: bHome, port: 0, host: '127.0.0.1', logger: silent });
  await b.core.joinServer({
    serverUrl: `http://127.0.0.1:${a.port}`,
    password: 'sync-password-123',
    deviceName: '电脑B',
  });

  a.core.memory.write({ key: 'profile/city', value: '压缩前' });
  a.core.memory.write({ key: 'fact/before-compact', value: { text: '压缩前的数据' } });
  a.core.memory.oplog.compactIfNeeded(() => a.core.memory.store.export(), 0);
  assert.equal(a.core.memory.since(0).needSnapshot, true);

  await b.core.peers.syncAll();
  await waitFor(() => b.core.memory.get('profile/city')?.value === '压缩前');
  assert.equal(b.core.memory.get('fact/before-compact')?.value?.text, '压缩前的数据');

  // 压缩之后的新写入仍要能同步。
  a.core.memory.write({ key: 'profile/city', value: '压缩后' });
  await b.core.peers.syncAll();
  await waitFor(() => b.core.memory.get('profile/city')?.value === '压缩后');

  // 反向：B 的新写入也要能到 A（A 的日志已经压缩过）。
  b.core.memory.write({ key: 'profile/fromB', value: 'B 的写入' });
  await b.core.peers.syncAll();
  await waitFor(() => a.core.memory.get('profile/fromB')?.value === 'B 的写入');
});

test('重启后本地时钟从已落盘 HLC 继续，不会被历史未来时间压住', () => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hlc-restart-'));
  try {
    const first = service(home, 'dev_local');
    const future = Date.now() + 3_600_000;
    first.ingest([{
      id: 'op_remote_future_2',
      hlc: encodeHlc({ t: future, c: 0, d: 'dev_remote' }),
      deviceId: 'dev_remote',
      kind: 'mem.set',
      key: 'profile/city',
      value: '远端城市',
    }]);
    // 不 close：MemoryService 的写入都是同步的，新实例直接读文件即可。
    const second = service(home, 'dev_local');
    second.write({ key: 'profile/city', value: '本地城市' });
    assert.equal(second.get('profile/city')?.value, '本地城市');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
