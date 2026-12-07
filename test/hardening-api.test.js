import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

async function boot(t) {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });
  server = await startHarness({
    home,
    appDir: home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '测试机' },
  });
  const headers = {
    authorization: `Bearer ${server.core.settings.uiToken}`,
    'content-type': 'application/json',
  };
  return { server, headers, base: `http://127.0.0.1:${server.port}` };
}

test('简报 API：读取/修改时间会同步到定时任务', async (t) => {
  const { server, headers, base } = await boot(t);
  const before = await fetch(`${base}/api/briefs`, { headers }).then((res) => res.json());
  assert.equal(before.briefs.daily.time, '21:00');
  assert.equal(before.schedules.length, 3);
  const updated = await fetch(`${base}/api/briefs`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ daily: { time: '22:15', enabled: true } }),
  }).then((res) => res.json());
  assert.equal(updated.briefs.daily.time, '22:15');
  const daily = server.core.state.schedules().find((schedule) => schedule.briefKind === 'daily');
  assert.equal(daily.cron, '15 22 * * *');
});

test('权限中心 API：返回策略、设备和审批摘要', async (t) => {
  const { headers, base } = await boot(t);
  const data = await fetch(`${base}/api/permissions`, { headers }).then((res) => res.json());
  assert.equal(data.ok, true);
  assert.equal(data.mode, 'peer');
  assert.ok(data.policy);
  assert.ok(Array.isArray(data.devices));
  assert.ok(data.devices.some((device) => device.self));
  assert.equal(data.approvals.count, 0);
  assert.equal(data.summary.workspaceWrites, '自动执行');
});

test('事件规则：保存后可读回，并支持删除', async (t) => {
  const { headers, base } = await fetchBoot(t);
  const saved = await fetch(`${base}/api/config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      eventRules: [{ name: '失败提醒', event: 'task.failed', action: 'notify', cooldownMin: 5 }],
    }),
  }).then((res) => res.json());
  assert.equal(saved.ok, true);
  const config = await fetch(`${base}/api/config`, { headers }).then((res) => res.json());
  assert.equal(config.eventRules.length, 1);
  assert.equal(config.eventRules[0].event, 'task.failed');
  assert.ok(config.eventRules[0].id);
  await fetch(`${base}/api/config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ eventRules: [] }),
  });
  const cleared = await fetch(`${base}/api/config`, { headers }).then((res) => res.json());
  assert.equal(cleared.eventRules.length, 0);
});

async function fetchBoot(t) {
  return boot(t);
}
