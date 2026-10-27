import test from 'node:test';
import assert from 'node:assert/strict';
import { describeCron, nextRun, parseCron } from '../src/core/cron.js';

const pad = (n) => String(n).padStart(2, '0');
const local = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;

test('解析通配与步长', () => {
  const cron = parseCron('*/15 * * * *');
  assert.deepEqual(cron.minutes, [0, 15, 30, 45]);
  assert.equal(cron.hours.length, 24);
});

test('解析列表与范围', () => {
  const cron = parseCron('0 9-11,18 * * 1-5');
  assert.deepEqual(cron.hours, [9, 10, 11, 18]);
  assert.deepEqual(cron.daysOfWeek, [1, 2, 3, 4, 5]);
});

test('周日 7 归一化为 0', () => {
  assert.deepEqual(parseCron('0 0 * * 7').daysOfWeek, [0]);
});

test('计算下一次触发（每天 9 点）', () => {
  const from = new Date('2026-03-01T10:30:00');
  assert.equal(local(nextRun('0 9 * * *', from)), '2026-03-02 09:00');
});

test('同一天内取下一个整点', () => {
  const from = new Date('2026-03-01T08:30:00');
  assert.equal(local(nextRun('0 9 * * *', from)), '2026-03-01 09:00');
});

test('日与周同时受限时取并集（Vixie 语义）', () => {
  const from = new Date('2026-03-03T00:00:00'); // 周二
  const next = nextRun('0 0 1 * 1', from);
  assert.equal(local(next).slice(0, 10), '2026-03-09'); // 下一个周一
});

test('@every 支持秒级间隔', () => {
  const from = new Date('2026-03-01T00:00:00Z');
  const next = nextRun('@every 30s', from);
  assert.equal(next.getTime() - from.getTime(), 30_000);
});

test('宏展开', () => {
  const daily = parseCron('@daily');
  assert.deepEqual(daily.minutes, [0]);
  assert.deepEqual(daily.hours, [0]);
  assert.equal(describeCron('0 9 * * *'), '每天 09:00');
});

test('非法表达式抛错', () => {
  assert.throws(() => parseCron('* * *'));
  assert.throws(() => parseCron('99 * * * *'));
  assert.throws(() => parseCron('*/0 * * * *'));
});
