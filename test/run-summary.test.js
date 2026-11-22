/**
 * 每轮结束摘要：用时 / 步数 / 工具耗时都写在最后一条消息上。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  return {
    paths: { catalog: join(tmpdir(), `n0ts-sum-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-sum') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_sum',
    harnessId: 'hs_sum',
    mode: 'peer',
    settings: { device: { name: '测试机', platform: 'win32' }, key: 'k' },
    audit: { append() {} },
    kick() {},
    blobs: { has: () => true, read: () => Buffer.from('') },
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
      models: () => ({
        default: { provider: 'fake', model: 'fake' },
        providers: { fake: { apiKey: 'k', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
      }),
      personaPrompt: () => '助手',
      identity: () => ({ userName: '' }),
      policy: () => ({ allow: [], ask: [], deny: [] }),
      memory: {
        list: ({ prefix = '', limit = 1000 } = {}) => [...entries.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, value]) => ({ key, value }))
          .slice(0, limit),
      },
    },
    memory: { extract: async () => {} },
    mcp: { asTools: () => ({}) },
    async remoteMcpTools() { return {}; },
  };
}

test('回合摘要：最后一条消息带用时、步数、工具次数；工具消息带单次耗时', async () => {
  const core = stubCore();
  let round = 0;
  const chat = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async () => {
      round += 1;
      if (round === 1) {
        const args = JSON.stringify({ command: 'echo hi' });
        return {
          text: '',
          toolCalls: [{ id: 'c1', name: 'ping', arguments: args }],
          raw: { tool_calls: [{ id: 'c1', type: 'function', function: { name: 'ping', arguments: args } }] },
        };
      }
      return { text: '做完了', toolCalls: [], raw: null, usage: { input: 10, output: 5 } };
    },
  });
  core.chat = chat;
  chat.tools = {
    ping: {
      description: 'ping',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async run() {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return { text: 'pong' };
      },
    },
  };
  await chat.send({ text: '跑一下' });
  await new Promise((resolve) => setTimeout(resolve, 300));

  const messages = chat.messages(20).messages;
  const tools = messages.filter((message) => message.role === 'tool');
  assert.equal(tools.length, 1);
  assert.ok(tools[0].ms >= 25, `工具耗时应 >= 25ms，实际 ${tools[0].ms}`);
  assert.equal(tools[0].step, 0);

  const last = messages.filter((message) => message.role === 'assistant').at(-1);
  assert.ok(last.runMs >= 20, `回合耗时应 >= 20ms，实际 ${last.runMs}`);
  assert.equal(last.steps, 2);
  assert.equal(last.toolCount, 1);
  assert.deepEqual(last.usage, { input: 10, output: 5 });
});

test('回合摘要：流式正好停在句末时，也要把用时补到最后一条', async () => {
  const core = stubCore();
  const chat = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async ({ onDelta }) => {
      // 每段都以句号结尾，结束时 buffer 正好为空
      onDelta?.('第一句。');
      onDelta?.('第二句。');
      return { text: '第一句。第二句。', toolCalls: [], raw: null, usage: { input: 3, output: 2 } };
    },
  });
  core.chat = chat;
  await chat.send({ text: '说两句' });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const assistant = chat.messages(10).messages.filter((message) => message.role === 'assistant');
  const last = assistant.at(-1);
  assert.equal(assistant.length, 2);
  assert.ok(typeof last.runMs === 'number', '最后一条应该有 runMs');
  assert.deepEqual(last.usage, { input: 3, output: 2 });
});

test('回合摘要：出错时也带用时', async () => {
  const core = stubCore();
  const chat = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async () => { throw new Error('模型挂了'); },
  });
  core.chat = chat;
  await chat.send({ text: '会失败' });
  await new Promise((resolve) => setTimeout(resolve, 250));
  const error = chat.messages(10).messages.filter((message) => message.kind === 'error').at(-1);
  assert.ok(error, '应该有错误消息');
  assert.ok(typeof error.runMs === 'number' && error.runMs >= 0);
});
