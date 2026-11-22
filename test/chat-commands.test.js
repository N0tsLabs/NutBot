/**
 * 输入框命令：/compact 压缩、/permission 权限、/export 导出。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { SUMMARY_KEY } from '../src/harness/compaction.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  return {
    paths: { catalog: join(tmpdir(), `n0ts-cmd-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-cmd') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_cmd',
    harnessId: 'hs_cmd',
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

function seed(chat, count = 12) {
  for (let index = 0; index < count; index += 1) {
    chat.append({
      id: `msg_seed${index}`,
      role: index % 2 === 0 ? 'user' : 'assistant',
      kind: 'text',
      text: `第 ${index} 条：${'这里是用来凑长度的内容。'.repeat(12)}`,
      at: new Date().toISOString(),
      deviceId: 'dev_cmd',
    });
  }
}

test('/compact：手动压缩生成摘要', async () => {
  const core = stubCore();
  const chat = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async () => ({ text: '摘要：用户在测试手动压缩。' }),
  });
  core.chat = chat;
  chat.logger = silent;
  seed(chat, 12);
  const result = await chat.compactNow();
  assert.equal(result.compacted, true);
  assert.ok(result.covered > 0);
  assert.match(core.state.get(SUMMARY_KEY).text, /手动压缩/);
});

test('/compact：对话太短时说明原因', async () => {
  const core = stubCore();
  let called = 0;
  const chat = new ChatService({ core, replyDelayMs: 0, chatFn: async () => { called += 1; return { text: 'x' }; } });
  core.chat = chat;
  seed(chat, 2);
  const result = await chat.compactNow();
  assert.equal(result.compacted, false);
  assert.equal(called, 0);
  assert.ok(['too-few', 'below-threshold'].includes(result.reason));
});
