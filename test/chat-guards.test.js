/**
 * 循环卫生：重复调用提醒 + 工具超时（参考 DSH 的 repeat-tool-reminder / tool-call-timeout-policy）。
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
  const core = {
    paths: {
      catalog: join(tmpdir(), `n0ts-guard-${Date.now()}.json`),
      uploadsDir: join(tmpdir(), 'n0ts-guard-uploads'),
    },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_guard',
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
      personaPrompt: () => '你是测试助手。',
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
  return { core, entries };
}

function makeChat(core, chatFn, extra = {}) {
  const chat = new ChatService({ core, chatFn, replyDelayMs: 0, ...extra });
  chat.tools = {
    ping: {
      description: 'ping',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async run() { return { text: 'pong' }; },
    },
  };
  return chat;
}

async function waitForAssistant(chat, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const messages = chat.messages(30).messages;
    if (messages.some((message) => message.role === 'assistant' && message.kind === 'text')) return messages;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return chat.messages(30).messages;
}

test('循环提醒：连续相同调用会注入提醒，但不阻断', async () => {
  const { core } = stubCore();
  const seen = [];
  let round = 0;
  const chatFn = async (options) => {
    seen.push(options.messages.map((message) => String(message.content)).join('\n'));
    round += 1;
    if (round <= 3) {
      const args = JSON.stringify({ q: 'same' });
      return {
        text: '',
        toolCalls: [{ id: `c${round}`, name: 'ping', arguments: args }],
        raw: { tool_calls: [{ id: `c${round}`, type: 'function', function: { name: 'ping', arguments: args } }] },
      };
    }
    return { text: '完成了', toolCalls: [], raw: null };
  };
  const chat = makeChat(core, chatFn);
  await chat.send({ text: '连续调三次' });
  const messages = await waitForAssistant(chat);
  assert.ok(messages.length > 1);
  const joined = seen.join('\n');
  assert.match(joined, /系统提醒/);
  assert.match(joined, /连续 3 次/);
});

test('工具超时：慢工具被标记失败，回合继续', async () => {
  const { core } = stubCore();
  let round = 0;
  const chatFn = async () => {
    round += 1;
    if (round === 1) {
      const args = JSON.stringify({});
      return {
        text: '',
        toolCalls: [{ id: 'slow', name: 'slowpoke', arguments: args }],
        raw: { tool_calls: [{ id: 'slow', type: 'function', function: { name: 'slowpoke', arguments: args } }] },
      };
    }
    return { text: '工具太慢了，我换个方法。', toolCalls: [], raw: null };
  };
  const chat = makeChat(core, chatFn, { toolTimeouts: { slowpoke: 300 } });
  chat.tools.slowpoke = {
    description: 'slow',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    run: () => new Promise(() => {}),
  };
  await chat.send({ text: '调用慢工具' });
  const messages = await waitForAssistant(chat, 8000);
  const toolMessage = messages.find((message) => message.role === 'tool');
  assert.ok(toolMessage, '应该有工具结果');
  assert.equal(toolMessage.ok, false);
  assert.match(String(toolMessage.result.error), /没有返回/);
});
