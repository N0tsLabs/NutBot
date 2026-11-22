/**
 * 线程顺序必须由 HLC 决定，而不是各设备的本地时钟。
 * 否则两台电脑时钟偏差几分钟，历史记录的顺序就会不一样。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('线程顺序按 HLC，不按本机时钟', { timeout: 30_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-order-'));
  const server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '测试机' },
  });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });

  const core = server.core;
  // 故意让「先写的」时间戳更晚（模拟时钟超前的设备）：
  const first = core.chat.append({
    id: 'msg_order_a',
    role: 'user',
    kind: 'text',
    text: '先说的',
    at: new Date(Date.now() + 600_000).toISOString(),
    deviceId: core.deviceId,
  });
  const second = core.chat.append({
    id: 'msg_order_b',
    role: 'assistant',
    kind: 'text',
    text: '后说的',
    at: new Date(Date.now() - 600_000).toISOString(),
    deviceId: core.deviceId,
  });

  assert.ok(first.hlc && second.hlc, '每条消息都要带 HLC');
  assert.ok(first.hlc < second.hlc, 'HLC 应随写入单调递增');

  const ids = core.chat.messages().messages.map((message) => message.id).filter((id) => id.startsWith('msg_order_'));
  assert.deepEqual(ids, ['msg_order_a', 'msg_order_b']);
});
