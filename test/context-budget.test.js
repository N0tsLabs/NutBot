/**
 * 上下文上限保证：窗口装不下就先压缩，绝不悄悄丢消息。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { SUMMARY_KEY, estimateMessages, estimateTokens, selectWindow } from '../src/harness/compaction.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  return {
    paths: { catalog: join(tmpdir(), `n0ts-ctx-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-ctx') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_ctx',
    harnessId: 'hs_ctx',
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
    entries,
  };
}

test('selectWindow：装得下就全带，装不下只带后面能装的部分', () => {
  const small = [
    { id: 'a', role: 'user', content: '你好' },
    { id: 'b', role: 'assistant', content: '在的' },
  ];
  const fit = selectWindow(small, 100);
  assert.equal(fit.dropped.length, 0);
  assert.equal(fit.kept.length, 2);

  const big = Array.from({ length: 10 }, (_, index) => ({ id: `m${index}`, role: 'user', content: '很长的一段话。'.repeat(50) }));
  const tight = selectWindow(big, 100);
  assert.ok(tight.dropped.length > 0);
  assert.ok(tight.kept.length >= 1);
  assert.ok(estimateMessages(tight.kept) <= 100 + estimateTokens(big.at(-1).content));
});

test('上下文不超上限：长对话每一轮都先压缩再发', async () => {
  const core = stubCore();
  const requests = [];
  let round = 0;
  const chat = new ChatService({
    core,
    replyDelayMs: 0,
    compactThreshold: 400,
    chatFn: async (options) => {
      if (String(options.system || '').includes('压缩一段对话历史')) {
        return { text: '摘要：用户一直在测试上下文上限，已经聊了很多轮。' };
      }
      requests.push(options.messages);
      round += 1;
      return { text: `第 ${round} 轮回答。`, toolCalls: [], raw: null };
    },
  });
  core.chat = chat;
  chat.logger = silent;

  for (let index = 0; index < 12; index += 1) {
    await chat.send({ text: `第 ${index} 句：${'这里是很长的内容，用来把上下文顶满。'.repeat(12)}` });
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  assert.ok(core.state.get(SUMMARY_KEY)?.text, '应该产生摘要');
  // 每次请求的原文 token 都在预算附近（摘要 + 窗口 ≤ 阈值 + 最后一条的余量）
  const worst = Math.max(...requests.map((messages) => estimateMessages(messages)));
  assert.ok(worst <= 400 + 200, `单次请求不应超过预算太多，实际 ${worst}`);
  assert.ok(requests.at(-1).some((message) => String(message.content).includes('之前对话的摘要')), '后续请求应带摘要');
});
