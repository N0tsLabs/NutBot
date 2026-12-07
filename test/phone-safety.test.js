/**
 * 手机安全边界：黑名单 App 拒绝操作、支付界面拒绝点击。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore({ pkg = 'com.coolapk.market', nodes = [], config = {} } = {}) {
  const entries = new Map([['config/phone', config]]);
  return {
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_safety',
    paths: { catalog: join(tmpdir(), `n0ts-safety-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-safety') },
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
      memory: { list: () => [] },
    },
    phone: {
      status: () => ({ phones: [{ id: 'p1', online: true }] }),
      listPhones: async () => ({ phones: [{ id: 'p1', online: true }], devices: [] }),
      call: async (action) => {
        if (action === 'current') return { ok: true, result: { package: pkg } };
        if (action === 'tree') return { ok: true, result: { package: pkg, nodes } };
        return { ok: true, result: {} };
      },
    },
  };
}

test('黑名单里的 App：点击被拒绝', async () => {
  const core = stubCore({ config: { autoApprove: true, deny: ['com.coolapk.market'] } });
  const tools = createAssistantTools({ core, sessionId: 'main' });
  await assert.rejects(() => tools.phone_tap.run({ x: 100, y: 200 }), /黑名单/);
});

test('不在白名单里的 App：点击被拒绝', async () => {
  const core = stubCore({ config: { autoApprove: true, allow: ['com.tencent.mm'] } });
  const tools = createAssistantTools({ core, sessionId: 'main' });
  await assert.rejects(() => tools.phone_tap.run({ x: 100, y: 200 }), /不在白名单/);
});

test('支付界面：拒绝点击，哪怕 App 在白名单里', async () => {
  const core = stubCore({
    config: { autoApprove: true, allow: ['com.coolapk.market'] },
    nodes: [{ text: '确认支付', clickable: true, bounds: [0, 0, 10, 10] }],
  });
  const tools = createAssistantTools({ core, sessionId: 'main' });
  await assert.rejects(() => tools.phone_tap.run({ x: 100, y: 200 }), /支付/);
});

test('密码设置/输入界面：拒绝操作', async () => {
  const core = stubCore({
    config: { autoApprove: true },
    nodes: [{ text: '设置密码', clickable: true, bounds: [0, 0, 10, 10] }],
  });
  const tools = createAssistantTools({ core, sessionId: 'main' });
  await assert.rejects(() => tools.phone_tap.run({ x: 100, y: 200 }), /密码/);
});

test('普通界面照常允许', async () => {
  const core = stubCore({ nodes: [{ text: '搜索', clickable: true, bounds: [0, 0, 10, 10] }] });
  const tools = createAssistantTools({ core, sessionId: 'main' });
  const result = await tools.phone_tap.run({ x: 100, y: 200 });
  assert.equal(result.ok, true);
});
