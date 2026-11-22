/**
 * 目标：创建后要立刻开跑；暂停后不再续行；恢复后接着跑。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { createGoal, readGoal, setGoalStatus } from '../src/harness/goal.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  return {
    paths: { catalog: join(tmpdir(), `n0ts-goalkick-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-goalkick') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_kick',
    harnessId: 'hs_kick',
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

test('新建目标后 startGoalRound 立刻发一轮', async () => {
  const core = stubCore();
  const seen = [];
  const chat = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async (options) => {
      seen.push(options.messages.map((message) => String(message.content)).join('\n'));
      return { text: '第一轮做完了', toolCalls: [], raw: null };
    },
  });
  core.chat = chat;
  createGoal(core, { objective: '写三个单元测试', maxRounds: 1 });
  assert.equal(chat.startGoalRound(), true);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.ok(seen.some((text) => text.includes('[目标续行]')));
});

test('暂停的目标不会被 startGoalRound 启动', async () => {
  const core = stubCore();
  const chat = new ChatService({ core, replyDelayMs: 0, chatFn: async () => ({ text: 'x', toolCalls: [], raw: null }) });
  core.chat = chat;
  createGoal(core, { objective: '目标A' });
  setGoalStatus(core, 'paused', '用户暂停');
  assert.equal(chat.startGoalRound(), false);
  assert.equal(readGoal(core).status, 'paused');
});

test('目标已经在跑时不重复启动', async () => {
  const core = stubCore();
  let calls = 0;
  const chat = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async () => { calls += 1; return { text: 'ok', toolCalls: [], raw: null }; },
  });
  core.chat = chat;
  createGoal(core, { objective: '目标B', maxRounds: 1 });
  chat.active = { runId: 'running', abort: new AbortController() };
  assert.equal(chat.startGoalRound(), false);
  chat.active = null;
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(calls, 0);
});
