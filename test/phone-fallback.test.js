import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PhoneBridge } from '../src/harness/phone.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  return {
    logger: silent,
    events: new EventEmitter(),
    kick() {},
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
      memory: {
        list: ({ prefix = '', limit = 1000 } = {}) => [...entries.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, value]) => ({ key, value }))
          .slice(0, limit),
      },
    },
    entries,
  };
}

test('App 截图超时 → 自动退回 adb，两条通道互补', async () => {
  const core = stubCore();
  const adbCalls = [];
  const adb = {
    async detect() { return { connected: true, state: 'device', serial: 'x' }; },
    async call(action, args) { adbCalls.push({ action, args }); return { path: '/tmp/shot.png', bytes: 10, dataUrl: 'data:image/png;base64,AAA' }; },
  };
  const bridge = new PhoneBridge({ core, logger: silent, adb });
  const { code } = bridge.startPairing();
  bridge.pair({ code, name: '手机' });

  const result = await bridge.call('screenshot', {}, { timeoutMs: 120 });
  assert.equal(result.via, 'adb-fallback');
  assert.equal(result.result.path, '/tmp/shot.png');
  assert.deepEqual(adbCalls.map((item) => item.action), ['screenshot']);
});

test('没有 USB 时不会退回，超时照常报错', async () => {
  const core = stubCore();
  const adb = { async detect() { return { connected: false, state: 'none' }; }, async call() { throw new Error('不该调用'); } };
  const bridge = new PhoneBridge({ core, logger: silent, adb });
  const { code } = bridge.startPairing();
  bridge.pair({ code, name: '手机' });
  await assert.rejects(() => bridge.call('screenshot', {}, { timeoutMs: 100 }), /没有回结果/);
});
