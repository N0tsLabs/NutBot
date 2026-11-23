/**
 * 流式回复：模型边吐字，边按句结算成独立气泡。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { chatCompletion } from '../src/harness/models.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function makeCore() {
  const entries = new Map();
  return {
    entries,
    paths: { catalog: join(tmpdir(), 'n0ts-chat-stream-catalog.json'), uploadsDir: join(tmpdir(), 'n0ts-chat-stream-uploads') },
    events: new EventEmitter(),
    deviceId: 'dev_stream',
    mode: 'peer',
    logger: silent,
    settings: { device: { name: '测试机', platform: 'win32' }, key: 'k' },
    blobs: { has: () => true, read: () => Buffer.from('') },
    audit: { append() {} },
    kick() {},
    memory: {},
    mcp: { asTools: () => ({}) },
    async remoteMcpTools() { return {}; },
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
      models: () => ({
        default: { provider: 'fake', model: 'fake-model' },
        providers: { fake: { apiKey: 'sk-fake', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
      }),
      personaPrompt: () => '你是测试助手。',
      identity: () => ({ userName: '测试用户' }),
      policy: () => ({}),
      memory: {
        list: ({ prefix = '', limit = 1000 } = {}) => [...entries.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, value]) => ({ key, value }))
          .slice(0, limit),
      },
    },
  };
}

test('流式：按句落成多条 assistant 消息', async () => {
  const core = makeCore();
  const chat = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async ({ onDelta }) => {
      onDelta?.('第一句。第二');
      onDelta?.('句。第三句');
      return { text: '第一句。第二句。第三句', usage: { prompt_tokens: 3, completion_tokens: 4 }, model: 'fake-model' };
    },
  });
  core.chat = chat;
  // 记忆抽取会复用 chatFn，这里直接禁用抽取
  chat.memory = { extract: async () => {} };

  await chat.send({ text: '你好' });
  const started = Date.now();
  while (chat.active && Date.now() - started < 5000) {
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  const messages = chat.messages(20).messages.filter((message) => message.role === 'assistant');
  assert.deepEqual(messages.map((message) => message.text), ['第一句。', '第二句。', '第三句']);
  assert.equal(messages[0].compact, true);
  assert.equal(messages[1].compact, true);
  assert.equal(messages[2].model, 'fake-model');
  assert.deepEqual(messages[2].usage, { prompt_tokens: 3, completion_tokens: 4 });
});

test('SSE：供应商忽略 stream 时回退解析整段 JSON', async () => {
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      model: 'm',
      choices: [{ message: { role: 'assistant', content: '整段回复。' } }],
      usage: { prompt_tokens: 2, completion_tokens: 3 },
    }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const deltas = [];
    const result = await chatCompletion({
      provider: { id: 'fake', name: 'Fake', env: [], models: [] },
      apiKey: 'sk-fake',
      baseURL: `http://127.0.0.1:${port}/v1`,
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      onDelta: (chunk) => deltas.push(chunk),
    });
    assert.deepEqual(deltas, ['整段回复。']);
    assert.equal(result.text, '整段回复。');
    assert.equal(result.usage.completion_tokens, 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('SSE：chatCompletion 流式解析 delta', async () => {
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const piece of ['你好。', '世界。']) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const deltas = [];
    const result = await chatCompletion({
      provider: { id: 'fake', name: 'Fake', env: [], models: [] },
      apiKey: 'sk-fake',
      baseURL: `http://127.0.0.1:${port}/v1`,
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      onDelta: (chunk) => deltas.push(chunk),
    });
    assert.deepEqual(deltas, ['你好。', '世界。']);
    assert.equal(result.text, '你好。世界。');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});