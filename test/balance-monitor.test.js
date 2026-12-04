import test from 'node:test';
import assert from 'node:assert/strict';
import { BalanceMonitor, lowBalanceAlert } from '../src/harness/balance-monitor.js';

function fakeCore(overrides = {}) {
  const values = new Map(Object.entries(overrides.values || {}));
  const events = [];
  const core = {
    mode: overrides.mode || 'server',
    deviceId: 'dev_test',
    state: {
      get: (key, fallback = null) => (values.has(key) ? values.get(key) : fallback),
      set: (key, value) => values.set(key, value),
      models: () => overrides.models || {
        default: { provider: 'deepseek', model: 'deepseek-chat' },
        providers: { deepseek: { apiKey: 'sk-test', baseURL: 'https://api.deepseek.com' } },
      },
      proactive: () => ({ quietHours: { start: '00:00', end: '00:00' } }),
      identity: () => ({ timezone: '' }),
    },
    chat: {
      active: false,
      append: (message) => events.push({ type: 'append', message }),
    },
    events: { emit: (name, payload) => events.push({ type: 'event', name, event: payload }) },
  };
  return { core, events, values };
}

const deepseekLow = {
  id: 'deepseek',
  name: 'DeepSeek',
  kind: 'balance',
  status: 'warning',
  available: false,
  currency: 'CNY',
  balance: -0.03,
};

const goLow = {
  id: 'opencode-go',
  name: 'OpenCode Go',
  kind: 'quota',
  status: 'ok',
  windows: [
    { id: 'rolling', label: '5 小时', remainingPercent: 42, status: 'ok' },
    { id: 'weekly', label: '本周', remainingPercent: 8, status: 'ok' },
    { id: 'monthly', label: '本月', remainingPercent: 60, status: 'ok' },
  ],
};

test('额度判断：负数余额是严重，接近阈值是提醒，套餐低于 10% 是提醒', () => {
  assert.equal(lowBalanceAlert(deepseekLow).level, 'critical');
  assert.equal(lowBalanceAlert({ ...deepseekLow, available: true, balance: 3 }).level, 'warning');
  assert.equal(lowBalanceAlert({ ...deepseekLow, available: true, balance: 100 }), null);
  assert.equal(lowBalanceAlert(goLow).level, 'warning');
  assert.match(lowBalanceAlert(goLow).text, /本周.*8%/);
  assert.equal(lowBalanceAlert({
    ...goLow,
    windows: [{ id: 'rolling', label: '5 小时', remainingPercent: 100, status: 'rate-limited' }],
  }).level, 'critical');
  assert.equal(lowBalanceAlert({ id: 'x', kind: 'usage', status: 'unsupported' }), null);
});

test('余额监控：低余额写入主会话并发提醒事件，不重复刷屏', async () => {
  const { core, events, values } = fakeCore();
  const monitor = new BalanceMonitor({ core });
  const first = await monitor.inspect([deepseekLow]);
  assert.equal(first.length, 1);
  const appended = events.find((item) => item.type === 'append');
  assert.ok(appended);
  assert.match(appended.message.text, /^额度提醒：DeepSeek 余额/);
  assert.equal(appended.message.balanceAlert, true);
  const alertEvent = events.find((item) => item.type === 'event' && item.event.type === 'balance.alert');
  assert.ok(alertEvent);
  assert.equal(alertEvent.event.provider.id, 'deepseek');
  assert.ok(values.get('balance/alertState')['deepseek:balance']);

  const second = await monitor.inspect([deepseekLow]);
  assert.equal(second.length, 0);
  assert.equal(events.filter((item) => item.type === 'append').length, 1);
});

test('余额监控：余额恢复后清掉告警状态，下次再低会重新提醒', async () => {
  const { core, events } = fakeCore();
  const monitor = new BalanceMonitor({ core });
  await monitor.inspect([deepseekLow]);
  await monitor.inspect([{ ...deepseekLow, available: true, balance: 100 }]);
  const before = events.filter((item) => item.type === 'append').length;
  await monitor.inspect([deepseekLow]);
  assert.equal(events.filter((item) => item.type === 'append').length, before + 1);
});

test('余额监控：开关关闭或客户端模式不提醒', async () => {
  const { core, events } = fakeCore({ values: { 'config/balanceNotify': false } });
  const monitor = new BalanceMonitor({ core });
  assert.deepEqual(await monitor.inspect([deepseekLow]), []);
  assert.equal(events.length, 0);

  const client = fakeCore({ mode: 'client' });
  const clientMonitor = new BalanceMonitor({ core: client.core });
  assert.deepEqual(await clientMonitor.inspect([deepseekLow]), []);
  assert.equal(client.events.length, 0);
});
