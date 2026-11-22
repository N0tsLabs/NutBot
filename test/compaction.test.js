/**
 * 会话压缩：长对话把较早历史换成摘要，最近的原文继续保留。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { SUMMARY_KEY, estimateTokens, estimateMessages, maybeCompact, summaryKeyFor } from '../src/harness/compaction.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  const core = {
    paths: { catalog: join(tmpdir(), `n0ts-compact-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-compact-uploads') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_compact',
    harnessId: 'hs_compact',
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

/** 造一段很长的历史：每条都是大段中文。 */
function longMessages(count = 14) {
  return Array.from({ length: count }, (_, index) => ({
    id: `msg_${index}`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    kind: 'text',
    content: `第 ${index} 条：${'这是一段用于测试压缩的长文本。'.repeat(20)}`,
    text: `第 ${index} 条`,
  }));
}

test('压缩：不同会话写不同摘要 key，互不覆盖', async () => {
  const { core } = stubCore();
  const messages = Array.from({ length: 8 }, (_, index) => ({
    id: `m${index}`,
    role: index % 2 ? 'assistant' : 'user',
    content: `第 ${index} 条很长的历史消息 ${'内容'.repeat(120)}`,
  }));
  const chatFn = async () => ({ text: '这一段是摘要' });
  await maybeCompact({
    core, chatFn, provider: 'fake', apiKey: 'k', baseURL: 'http://x', model: 'fake',
    messages, threshold: 100, keepRecent: 2, force: true,
    summaryKey: 'chat/summary/task_a',
  });
  await maybeCompact({
    core, chatFn, provider: 'fake', apiKey: 'k', baseURL: 'http://x', model: 'fake',
    messages: messages.map((message) => ({ ...message, id: `b${message.id}` })),
    threshold: 100, keepRecent: 2, force: true,
    summaryKey: 'chat/summary/task_b',
  });
  assert.equal(core.state.get('chat/summary/task_a').text, '这一段是摘要');
  assert.equal(core.state.get('chat/summary/task_b').text, '这一段是摘要');
  assert.equal(core.state.get(SUMMARY_KEY), null);
  assert.equal(summaryKeyFor('main'), SUMMARY_KEY);
  assert.equal(summaryKeyFor('task_a'), 'chat/summary/task_a');
});

test('token 估算：中文按字，英文按四字符', () => {
  assert.equal(estimateTokens('你好世界'), 4);
  assert.equal(estimateTokens('abcdefgh'), 2);
  assert.ok(estimateMessages([{ content: '你好' }, { content: 'abcdefgh' }]) > 0);
});

test('压缩：超预算时生成摘要，覆盖较早消息、保留最近几条', async () => {
  const { core } = stubCore();
  const messages = longMessages(14);
  let called = 0;
  const result = await maybeCompact({
    core,
    chatFn: async () => { called += 1; return { text: '用户在做压缩测试，已经聊到第 13 条。' }; },
    provider: { id: 'fake' },
    apiKey: 'k',
    model: 'fake',
    messages,
    threshold: 100,
    keepRecent: 4,
  });
  assert.equal(called, 1);
  assert.ok(result.summary, '应该生成摘要');
  assert.match(result.summary.text, /压缩测试/);
  assert.ok(result.summary.covered > 0 && result.summary.covered < messages.length);
  // 压缩点必须在被压缩的最后一条上，后面的原文才不会丢
  assert.equal(result.summary.upToId, messages[result.summary.covered - 1].id);
  assert.equal(core.state.get(SUMMARY_KEY).upToId, result.summary.upToId);
});

test('压缩：没到阈值不调用模型', async () => {
  const { core } = stubCore();
  let called = 0;
  const result = await maybeCompact({
    core,
    chatFn: async () => { called += 1; return { text: 'x' }; },
    provider: { id: 'fake' },
    apiKey: 'k',
    model: 'fake',
    messages: longMessages(3),
    threshold: 100_000,
  });
  assert.equal(called, 0);
  assert.equal(result.summary, null);
  assert.equal(result.reason, 'fits');
});

test('对话：超阈值后压缩，并把摘要带进下一轮请求', async () => {
  const { core } = stubCore();
  const seen = [];
  let round = 0;
  const chatFn = async (options) => {
    if (String(options.system || '').includes('压缩一段对话历史')) {
      return { text: '摘要：用户在反复聊天，已确认压缩生效。' };
    }
    seen.push(options.messages.map((message) => String(message.content)).join('\n'));
    round += 1;
    return { text: `第 ${round} 次回答。`, toolCalls: [], raw: null };
  };
  const chat = new ChatService({ core, chatFn, replyDelayMs: 0, compactThreshold: 200 });
  chat.logger = silent;
  for (let index = 0; index < 6; index += 1) {
    await chat.send({ text: `第 ${index} 句话，${'这里写点长内容让历史变长。'.repeat(12)}` });
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  const summary = core.state.get(SUMMARY_KEY);
  assert.ok(summary?.text, '应该有摘要');
  const lastRequest = seen.at(-1) || '';
  assert.match(lastRequest, /之前对话的摘要/);
});
