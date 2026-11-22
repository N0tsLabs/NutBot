import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ProactiveService } from '../src/harness/proactive.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore(options = {}) {
  const store = {};
  const messages = options.messages || [
    { id: 'm1', role: 'user', text: '早上好', at: new Date(2026, 9, 29, 8, 0).toISOString() },
    { id: 'm2', role: 'assistant', text: '早上好，今天有什么安排？', at: new Date(2026, 9, 29, 8, 1).toISOString() },
  ];
  const events = new EventEmitter();
  const core = {
    mode: options.mode || 'server',
    deviceId: options.deviceId || 'dev_1',
    events,
    kick() {},
    paths: { catalog: join(tmpdir(), `n0ts-pro-catalog-${Date.now()}.json`) },
    logger: silent,
    chat: { messages: () => messages, active: options.active || null },
    memory: { prompt: () => '- fact/1: 用户喜欢简洁的回答' },
    state: {
      proactive: () => ({
        enabled: options.enabled !== false,
        quietHours: { start: '23:00', end: '08:00' },
        minIntervalMin: 90,
        maxPerDay: 4,
      }),
      get: (key, fallback) => (key in store ? store[key] : fallback),
      set: (key, value) => {
        store[key] = value;
      },
      models: () => ({
        default: { provider: 'fake', model: 'fake-model' },
        providers: { fake: { apiKey: 'sk-fake', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
      }),
      personaPrompt: () => '你是测试助手。',
    },
    async cluster() {
      return { ok: true, devices: options.devices || [{ id: 'dev_1', name: '本机', online: true }] };
    },
  };
  return { core, store, events, messages };
}

const atNoon = () => new Date(2026, 9, 29, 12, 0);

test('主动交互：空闲时生成一条消息并写入线程', async () => {
  const { core, store, events } = stubCore();
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: '记得下午三点开会。' }) });
  const message = await service.tick({ force: true });
  assert.ok(message);
  assert.equal(message.proactive, true);
  assert.ok(store['proactive/state'].lastAt);
  assert.equal(store[`thread/msg/${message.id}`].text, '记得下午三点开会。');
  let emitted = false;
  events.on('chat.event', (event) => {
    if (event.type === 'message') emitted = true;
  });
  await service.tick({ force: true });
  assert.equal(emitted, true);
});

test('主动交互：关闭后不触发', async () => {
  const { core } = stubCore({ enabled: false });
  let called = 0;
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => { called += 1; return { text: 'hi' }; } });
  assert.equal(await service.tick(), null);
  assert.equal(called, 0);
});

test('主动交互：静默时段不触发', async () => {
  const { core } = stubCore();
  let called = 0;
  const service = new ProactiveService({
    core,
    now: () => new Date(2026, 9, 29, 2, 0),
    chatFn: async () => { called += 1; return { text: 'hi' }; },
  });
  assert.equal(await service.tick(), null);
  assert.equal(called, 0);
});

test('主动交互：模型回复 SILENCE 时不发消息', async () => {
  const { core, store } = stubCore();
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: 'SILENCE' }) });
  assert.equal(await service.tick({ force: true }), null);
  assert.equal(Object.keys(store).filter((key) => key.startsWith('thread/msg/')).length, 0);
});

test('主动交互：模型输出推理过程时不发消息', async () => {
  const { core, store } = stubCore();
  const reasoning = 'Nov 17, 2026. Is there a good reason to speak? Let me compute. Output SILENCE.';
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: reasoning }) });
  assert.equal(await service.tick({ force: true }), null);
  assert.equal(Object.keys(store).filter((key) => key.startsWith('thread/msg/')).length, 0);
});

test('主动交互：JSON 输出正常发消息', async () => {
  const { core } = stubCore();
  const service = new ProactiveService({
    core,
    now: atNoon,
    chatFn: async () => ({ text: '{"speak":true,"text":"下午记得喝水"}' }),
  });
  const message = await service.tick({ force: true });
  assert.equal(message.text, '下午记得喝水');
});

test('主动交互：JSON speak=false 不发消息', async () => {
  const { core, store } = stubCore();
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: '{"speak":false}' }) });
  assert.equal(await service.tick({ force: true }), null);
  assert.equal(Object.keys(store).filter((key) => key.startsWith('thread/msg/')).length, 0);
});

test('主动交互：超长文本不发消息', async () => {
  const { core, store } = stubCore();
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: '很长'.repeat(80) }) });
  assert.equal(await service.tick({ force: true }), null);
  assert.equal(Object.keys(store).filter((key) => key.startsWith('thread/msg/')).length, 0);
});

test('主动交互：半截 JSON 不会被人话发出去', async () => {
  const { core, store } = stubCore();
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: '{"spe' }) });
  assert.equal(await service.tick({ force: true }), null);
  assert.equal(Object.keys(store).filter((key) => key.startsWith('thread/msg/')).length, 0);
});

test('主动交互：集群里只让 id 最小的设备发声', async () => {
  const devices = [
    { id: 'dev_2', name: '电脑B', online: true },
    { id: 'dev_1', name: '电脑A', online: true },
  ];
  const { core } = stubCore({ devices, deviceId: 'dev_2' });
  let called = 0;
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => { called += 1; return { text: 'hi' }; } });
  assert.equal(await service.tick({ force: true }), null);
  assert.equal(called, 0);
});
