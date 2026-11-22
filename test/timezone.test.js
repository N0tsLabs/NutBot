/**
 * 时区：定时任务与静默时段必须按用户时区算，而不是服务器所在时区。
 * 服务器常年在 UTC 的 VPS 上，直接用本机时间会让「每天 09:00」变成北京时间 17:00。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextRun } from '../src/core/cron.js';
import { isValidTimeZone, zoneParts, zoneDayKey, zoneMinutesOfDay, zonedTimeToUtc } from '../src/core/timezone.js';
import { inQuietHours } from '../src/harness/proactive.js';

test('时区换算：墙钟与会话互转', () => {
  assert.equal(isValidTimeZone('Asia/Shanghai'), true);
  assert.equal(isValidTimeZone('Not/AZone'), false);

  // 2026-11-11T00:00:00Z = 北京时间 08:00
  const instant = new Date('2026-11-11T00:00:00Z');
  const parts = zoneParts(instant, 'Asia/Shanghai');
  assert.equal(parts.hour, 8);
  assert.equal(parts.day, 11);
  assert.equal(zoneDayKey(instant, 'Asia/Shanghai'), '2026-11-11');
  assert.equal(zoneMinutesOfDay(instant, 'Asia/Shanghai'), 8 * 60);

  // 反向：北京时间 09:00 = 01:00Z
  const back = zonedTimeToUtc({ year: 2026, month: 11, day: 11, hour: 9, minute: 0 }, 'Asia/Shanghai');
  assert.equal(back.toISOString(), '2026-11-11T01:00:00.000Z');
});

test('时区换算：夏令时地区也能收敛（纽约 3 月）', () => {
  const summer = zonedTimeToUtc({ year: 2026, month: 7, day: 1, hour: 9, minute: 0 }, 'America/New_York');
  assert.equal(summer.toISOString(), '2026-07-01T13:00:00.000Z');
  const winter = zonedTimeToUtc({ year: 2026, month: 1, day: 15, hour: 9, minute: 0 }, 'America/New_York');
  assert.equal(winter.toISOString(), '2026-01-15T14:00:00.000Z');
});

test('cron 按用户时区触发：UTC 服务器上的「每天 9 点」= 北京时间 9 点', () => {
  const from = new Date('2026-11-10T20:00:00Z'); // 北京时间 11-11 04:00
  const next = nextRun('0 9 * * *', from, 'Asia/Shanghai');
  assert.equal(next.toISOString(), '2026-11-11T01:00:00.000Z');
  assert.equal(zoneParts(next, 'Asia/Shanghai').hour, 9);
});

test('cron 不带时区时保持原行为', () => {
  const from = new Date('2026-11-10T20:00:00Z');
  const next = nextRun('0 9 * * *', from);
  assert.ok(next instanceof Date);
  assert.ok(next.getTime() > from.getTime());
});

test('静默时段按用户时区判断', () => {
  const quiet = { start: '23:00', end: '08:00' };
  // 北京时间 23:30（= 15:30Z）在静默时段内
  assert.equal(inQuietHours(new Date('2026-11-11T15:30:00Z'), quiet, 'Asia/Shanghai'), true);
  // 北京时间 12:00（= 04:00Z）不在静默时段
  assert.equal(inQuietHours(new Date('2026-11-11T04:00:00Z'), quiet, 'Asia/Shanghai'), false);
  // 同样的时刻，若按 UTC 判断则是 15:30 —— 不在静默时段，说明时区真的生效
  assert.equal(inQuietHours(new Date('2026-11-11T15:30:00Z'), quiet, 'UTC'), false);
});
