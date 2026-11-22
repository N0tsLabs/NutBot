/**
 * 截图兜底：工具回传的图片要作为图片进入模型上下文，且不落进 op log。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function stubCore() {
  const entries = new Map();
  return {
    paths: { catalog: join(tmpdir(), `n0ts-img-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-img') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_img',
    harnessId: 'hs_img',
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

test('截图兜底：工具返回 dataUrl 时，下一步请求里带图片，且 op log 不存图', async () => {
  const core = stubCore();
  const seen = [];
  let round = 0;
  const chat = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async (options) => {
      seen.push(options.messages);
      round += 1;
      if (round === 1) {
        const args = JSON.stringify({});
        return {
          text: '',
          toolCalls: [{ id: 'c1', name: 'shot', arguments: args }],
          raw: { tool_calls: [{ id: 'c1', type: 'function', function: { name: 'shot', arguments: args } }] },
        };
      }
      return { text: '看到了', toolCalls: [], raw: null };
    },
  });
  core.chat = chat;
  chat.tools = {
    shot: {
      description: 'shot',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async run() {
        return { ok: true, path: '/tmp/x.png', bytes: 100, dataUrl: DATA_URL };
      },
    },
  };

  await chat.send({ text: '看一眼' });
  await new Promise((resolve) => setTimeout(resolve, 300));

  const second = seen.at(-1);
  const imageMessage = second.find((message) => Array.isArray(message.content)
    && message.content.some((part) => part.type === 'image_url'));
  assert.ok(imageMessage, '第二次请求应该带图片');
  assert.equal(imageMessage.content[1].image_url.url, DATA_URL);

  const stored = chat.messages(20).messages.find((message) => message.role === 'tool');
  assert.equal(stored.result.dataUrl, undefined, 'op log 里不能存 base64');
  assert.equal(stored.result.path, '/tmp/x.png');
});
