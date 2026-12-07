import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('默认简报：早晨 08:30、每天 21:00、周日 18:00 各一条', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-brief-sch-'));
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
  const schedules = server.core.state.schedules().filter((schedule) => schedule.executor === 'proactive');
  const byKind = Object.fromEntries(schedules.map((schedule) => [schedule.briefKind, schedule]));
  assert.equal(byKind.morning.cron, '30 8 * * *');
  assert.equal(byKind.daily.cron, '0 21 * * *');
  assert.equal(byKind.weekly.cron, '0 18 * * 0');
  assert.equal(byKind.daily.enabled, true);
});

test('默认简报：旧版每 2 小时主动聊天会被停用，并创建新简报', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-brief-mig-'));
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
  const core = server.core;
  for (const schedule of core.state.schedules()) core.state.removeSchedule(schedule.id);
  core.state.upsertSchedule({
    id: 'sch_proactive',
    name: '主动聊天',
    executor: 'proactive',
    cron: '0 */2 * * *',
    enabled: true,
    deviceId: core.deviceId,
  });
  core.state.set('config/briefSchedulesInitialized', 1);
  core.ensureBriefSchedules();
  const legacy = core.state.schedule('sch_proactive');
  assert.equal(legacy.enabled, false);
  const briefs = core.state.schedules().filter((schedule) => schedule.executor === 'proactive' && schedule.briefKind);
  assert.equal(briefs.length, 3);
});
