/**
 * 服务端硬化：同一数据目录单实例锁、严格端口不漂移、关闭后可重启。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('单实例锁：同一 home 第二个实例被拒绝，关闭后可重新启动', async () => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-lock-'));
  const first = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  try {
    await assert.rejects(
      () => startHarness({ home, port: 0, host: '127.0.0.1', logger: silent }),
      (err) => err.code === 'already_running',
    );
  } finally {
    await first.close();
  }
  const second = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
  await second.close();
  rmSync(home, { recursive: true, force: true });
});

test('单实例锁：重启后 PID 被别的进程复用时，旧锁不会阻止启动', async () => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-lock-stale-'));
  // 当前 boot 的 PID 一定存在；随便写一个旧 boot_id，模拟 Android 重启后 PID 复用。
  writeFileSync(join(home, 'n0ts.lock'), `${process.pid} old-boot-id 0`, 'utf8');
  const server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  const lock = readFileSync(join(home, 'n0ts.lock'), 'utf8');
  assert.match(lock, new RegExp(`^${process.pid}\\b`));
  await server.close();
  rmSync(home, { recursive: true, force: true });
});

test('严格端口：被占用时报 port_in_use，不静默漂移', async () => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-port-'));
  const blocker = createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const port = blocker.address().port;
  try {
    await assert.rejects(
      () => startHarness({ home, port, host: '127.0.0.1', strictPort: true, logger: silent, init: { name: '坚果', deviceName: '本机' } }),
      (err) => err.code === 'port_in_use',
    );
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
    rmSync(home, { recursive: true, force: true });
  }
});
