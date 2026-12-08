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
  const events = new EventEmitter();
  const messages = [];
  const core = {
    mode: options.mode || 'server',
    deviceId: options.deviceId || 'dev_1',
    events,
    kick() {},
    paths: { catalog: join(tmpdir(), `n0ts-brief-catalog-${Date.now()}.json`) },
    logger: silent,
    chat: {
      active: options.active || null,
      messages: () => messages,
      append(message) {
        store[`thread/msg/${message.id}`] = message;
        return message;
      },
    },
    memory: {
      prompt: () => '- fact/1: 用户喜欢简洁的回答',
      list: () => options.facts || [],
    },
    sessions: {
      list: () => ({ tasks: options.sessions || [] }),
      listApprovals: () => options.approvals || [],
    },
    scheduler: { list: () => options.schedules || [] },
    peers: { peers: () => options.peers || [] },
    tasks: { stats: () => ({ total: 0, running: 0, queued: 0 }) },
    channels: { notifyPrimary: () => {} },
    state: {
      briefs: () => ({
        enabled: options.enabled !== false,
        morning: { enabled: true, time: '08:30' },
        daily: { enabled: true, time: '21:00' },
        weekly: { enabled: true, weekday: 0, time: '18:00' },
        maxItems: 12,
      }),
      identity: () => ({ userName: '测试用户', timezone: 'Asia/Shanghai' }),
      displayName: () => '坚果',
      personaPrompt: () => '你是测试助手。',
      models: () => options.models || ({
        default: { provider: 'fake', model: 'fake-model' },
        providers: { fake: { apiKey: 'sk-fake', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
      }),
      get: (key, fallback) => (key in store ? store[key] : fallback),
      set: (key, value) => {
        store[key] = value;
      },
    },
    async cluster() {
      return { ok: true, devices: options.devices || [{ id: 'dev_1', name: '本机', online: true }] };
    },
  };
  return { core, store, events, messages };
}

const atNoon = () => new Date(2026, 9, 29, 12, 0);

test('简报：每日复盘没有模型时也能生成确定性摘要', async () => {
  const { core, store } = stubCore({
    models: { default: null, providers: {} },
    sessions: [
      { id: 'task_1', title: '整理文件', status: 'done', updatedAt: atNoon().toISOString(), workdir: '/tmp/project-a' },
      { id: 'task_2', title: '写报告', status: 'blocked', updatedAt: atNoon().toISOString() },
    ],
    facts: [{ key: 'fact/city', value: { text: '住在杭州' }, updatedAt: atNoon().toISOString() }],
  });
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: '' }) });
  const message = await service.runBrief('daily', { force: true });
  assert.ok(message);
  assert.equal(message.briefKind, 'daily');
  assert.match(message.text, /完成了 1 个任务/);
  assert.match(message.text, /住在杭州/);
  assert.equal(store[`thread/msg/${message.id}`].kind, 'brief');
});

test('简报：没有活动时只输出一句，不列默认简报任务', async () => {
  const { core } = stubCore({
    models: { default: null, providers: {} },
    schedules: [
      { id: 'brief-daily', name: '每日复盘', executor: 'proactive', enabled: true, nextRunAt: atNoon().toISOString() },
    ],
  });
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: '' }) });
  const message = await service.runBrief('daily', { force: true });
  assert.equal(message.text, '今天没有需要复盘的事。');
  assert.doesNotMatch(message.text, /每日复盘|早晨简报/);
});

test('简报：关闭后不生成', async () => {
  const { core } = stubCore({ enabled: false });
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: 'hi' }) });
  assert.equal(await service.runBrief('daily'), null);
  assert.equal(await service.tick({ force: true }), null);
});

test('简报：早晨模型返回 SILENCE 时保持安静', async () => {
  const { core, store } = stubCore({
    sessions: [{ id: 'task_1', title: '等待处理', status: 'review', updatedAt: atNoon().toISOString() }],
  });
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: 'SILENCE' }) });
  assert.equal(await service.runBrief('morning', { force: true }), null);
  assert.equal(Object.keys(store).filter((key) => key.startsWith('thread/msg/')).length, 0);
  assert.equal(store['brief/state/morning'].silent, true);
});

test('简报：早晨 JSON speak=true 生成一条消息', async () => {
  const { core } = stubCore({
    sessions: [{ id: 'task_1', title: '今天要交报告', status: 'review', updatedAt: atNoon().toISOString() }],
  });
  const service = new ProactiveService({
    core,
    now: atNoon,
    chatFn: async () => ({ text: '{"speak":true,"text":"今天要交报告，记得留出时间。"}' }),
  });
  const message = await service.runBrief('morning', { force: true });
  assert.ok(message);
  assert.equal(message.text, '今天要交报告，记得留出时间。');
  assert.equal(message.briefKind, 'morning');
});

test('简报：集群里只让 id 最小的设备生成', async () => {
  const devices = [
    { id: 'dev_2', name: '电脑B', online: true },
    { id: 'dev_1', name: '电脑A', online: true },
  ];
  const { core } = stubCore({ devices, deviceId: 'dev_2' });
  let called = 0;
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => { called += 1; return { text: '{"speak":true,"text":"hi"}' }; } });
  assert.equal(await service.runBrief('daily', { force: true }), null);
  assert.equal(called, 0);
});

test('简报：同一天不重复生成（非 force）', async () => {
  const { core, store } = stubCore();
  store['brief/state/daily'] = { day: '2026-10-29', at: atNoon().toISOString() };
  const service = new ProactiveService({ core, now: atNoon, chatFn: async () => ({ text: '' }) });
  assert.equal(await service.runBrief('daily'), null);
});
