/**
 * 模型 fallback：429/5xx 自动切备用，401 不重试。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ChatService } from '../src/harness/chat.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const events = new EventEmitter();
  const audit = [];
  return {
    core: {
      events,
      audit: { append: (entry) => audit.push(entry) },
      deviceId: 'dev_fallback',
      harnessId: 'hs_fallback',
      settings: { device: { name: '测试机', platform: 'win32' } },
      state: { get: () => null },
      mcp: { asTools: () => ({}) },
      async remoteMcpTools() { return {}; },
      sessions: { get: () => null },
    },
    events,
    audit,
  };
}

function candidates() {
  return [
    { providerId: 'a', provider: { id: 'a', kind: 'openai' }, conf: { apiKey: 'ka', kind: 'openai' }, model: 'ma' },
    { providerId: 'b', provider: { id: 'b', kind: 'openai' }, conf: { apiKey: 'kb', kind: 'openai' }, model: 'mb' },
  ];
}

test('模型 fallback：429 切到备用并记录事件', async () => {
  const { core, events, audit } = stubCore();
  const seen = [];
  events.on('chat.event', (event) => seen.push(event));
  let calls = 0;
  const chat = new ChatService({
    core,
    sessionId: 'main',
    logger: silent,
    chatFn: async ({ provider }) => {
      calls += 1;
      if (provider.id === 'a') throw Object.assign(new Error('rate limited'), { status: 429 });
      return { text: '备用回答', toolCalls: [], raw: null, model: 'mb' };
    },
  });
  const reply = await chat.callModel(candidates(), { messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(reply.text, '备用回答');
  assert.equal(calls, 2);
  assert.equal(audit[0].action, 'model.fallback');
  assert.equal(audit[0].detail.to, 'b');
  assert.ok(seen.some((event) => event.type === 'model.fallback'));
});

test('模型 fallback：唯一候选 429 会自动重试，不把任务直接判失败', async () => {
  const { core } = stubCore();
  let calls = 0;
  const chat = new ChatService({
    core,
    sessionId: 'main',
    logger: silent,
    chatFn: async () => {
      calls += 1;
      if (calls === 1) throw Object.assign(new Error('rate limited'), { status: 429 });
      return { text: '重试成功', toolCalls: [], raw: null, model: 'ma' };
    },
  });
  const reply = await chat.callModel([candidates()[0]], { messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(reply.text, '重试成功');
  assert.equal(calls, 2);
});

test('模型 fallback：401 不重试，直接抛错', async () => {
  const { core } = stubCore();
  let calls = 0;
  const chat = new ChatService({
    core,
    sessionId: 'main',
    logger: silent,
    chatFn: async () => {
      calls += 1;
      throw Object.assign(new Error('unauthorized'), { status: 401 });
    },
  });
  await assert.rejects(() => chat.callModel(candidates(), { messages: [] }), /unauthorized/);
  assert.equal(calls, 1);
});

test('模型 fallback：带工具时跳过非 OpenAI 供应商', async () => {
  const { core } = stubCore();
  const tried = [];
  const chat = new ChatService({
    core,
    sessionId: 'main',
    logger: silent,
    chatFn: async ({ provider }) => {
      tried.push(provider.id);
      return { text: `来自 ${provider.id}`, toolCalls: [], raw: null };
    },
  });
  const list = [
    { providerId: 'claude', provider: { id: 'claude', kind: 'anthropic' }, conf: { apiKey: 'k', kind: 'anthropic' }, model: 'c' },
    { providerId: 'open', provider: { id: 'open', kind: 'openai' }, conf: { apiKey: 'k', kind: 'openai' }, model: 'o' },
  ];
  const reply = await chat.callModel(list, { tools: [{ type: 'function' }], messages: [] });
  assert.equal(reply.text, '来自 open');
  assert.deepEqual(tried, ['open']);
});
