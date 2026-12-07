import test from 'node:test';
import assert from 'node:assert/strict';
import { ModelRequestTracker } from '../src/harness/model-requests.js';

test('实时请求：记录正在请求、结束释放、按模型聚合', () => {
  const tracker = new ModelRequestTracker();
  const first = tracker.start('p/m', { employee: '小美', task: 't1', title: '首页改版' });
  const second = tracker.start('p/m', { employee: '小王', task: 't2', title: '登录页' });
  let snapshot = tracker.snapshot();
  assert.equal(snapshot.active.length, 2);
  assert.equal(snapshot.models['p/m'].active.length, 2);
  assert.equal(snapshot.models['p/m'].active[0].employee, '小美');
  tracker.end(first);
  snapshot = tracker.snapshot();
  assert.equal(snapshot.active.length, 1);
  assert.equal(snapshot.models['p/m'].active.length, 1);
  tracker.end(second);
  assert.equal(tracker.snapshot().active.length, 0);
});

test('实时请求：触发限流后记录时间、错误和退避窗口', () => {
  const tracker = new ModelRequestTracker();
  tracker.markLimit('p/m', '429 too many requests');
  const snapshot = tracker.snapshot();
  const item = snapshot.models['p/m'];
  assert.ok(item.lastLimitAt);
  assert.match(item.lastLimitError, /429/);
  assert.ok(item.cooldownMs > 0);
});

test('实时请求：取消等待时立即结束', async () => {
  const tracker = new ModelRequestTracker();
  tracker.markLimit('p/m', '429');
  const controller = new AbortController();
  const waiting = tracker.wait('p/m', controller.signal);
  controller.abort();
  await assert.rejects(() => waiting, /取消/);
});
