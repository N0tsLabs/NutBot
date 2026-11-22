/**
 * 会话归档 / 还原 / 彻底删除；点标签不改变顺序。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { SessionService } from '../src/harness/session-service.js';
import {
  MAIN_SESSION, archiveSession, deleteSession, ensureMainSession, listSessions, readSession, unarchiveSession,
} from '../src/harness/sessions.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  const core = {
    paths: { catalog: join(tmpdir(), `n0ts-arch-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-arch') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_arch',
    harnessId: 'hs_arch',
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
    memory: {
      extract: async () => {},
      remove: (key) => entries.delete(key),
    },
    mcp: { asTools: () => ({}) },
    async remoteMcpTools() { return {}; },
    entries,
  };
  core.sessions = new SessionService({
    core,
    logger: silent,
    createChat: (sid) => new ChatService({ core, sessionId: sid, replyDelayMs: 0, logger: silent, chatFn: async () => ({ text: 'ok', toolCalls: [], raw: null }) }),
  });
  ensureMainSession(core);
  core.chat = core.sessions.main;
  return core;
}

test('归档：从默认列表收起，但内容还在，可以还原', () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '待归档', objective: 'x' });
  archiveSession(core, task.id);
  assert.equal(readSession(core, task.id).archived, true);
  assert.equal(listSessions(core).tasks.filter((item) => !item.archived).length, 0);
  unarchiveSession(core, task.id);
  assert.equal(readSession(core, task.id).archived, false);
  assert.equal(listSessions(core).tasks.filter((item) => !item.archived).length, 1);
});

test('删除：会话和它的消息一起消失，主会话不能删', () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '待删除', objective: 'x' });
  core.sessions.chat(task.id).append({ id: 'm1', role: 'user', kind: 'text', text: '删除前的话', at: new Date().toISOString() });
  assert.ok(core.sessions.chat(task.id).messages(10).messages.length >= 1);

  const result = deleteSession(core, task.id);
  assert.ok(result.removed >= 2);
  assert.equal(readSession(core, task.id), null);
  assert.deepEqual(core.sessions.chat(task.id).messages(10).messages, []);
  assert.throws(() => deleteSession(core, MAIN_SESSION), /主会话/);
});

test('排序：按创建时间稳定，点会话不会把它顶到最前', async () => {
  const core = stubCore();
  const first = core.sessions.createTask({ title: '第一个', objective: 'x' });
  await new Promise((resolve) => setTimeout(resolve, 15));
  const second = core.sessions.createTask({ title: '第二个', objective: 'y' });
  const before = listSessions(core).tasks.map((task) => task.id);
  assert.deepEqual(before, [second.id, first.id]);

  // 模拟「点开第一个」——只标已读，不改变顺序
  core.sessions.markRead(first.id);
  const after = listSessions(core).tasks.map((task) => task.id);
  assert.deepEqual(after, before);
});
