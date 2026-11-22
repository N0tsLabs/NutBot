/**
 * 端到端：任务上报进展 → 自动续轮 → 提交验收 → 主助理验收通过。
 * 用假模型驱动真实 ChatService / SessionService / 工具，不访问网络。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionService } from '../src/harness/session-service.js';
import { ChatService } from '../src/harness/chat.js';
import { MAIN_SESSION, ensureMainSession, pendingSessionEvents, readSession } from '../src/harness/sessions.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore(chatFn) {
  const entries = new Map();
  const core = {
    paths: { catalog: join(tmpdir(), `n0ts-loop-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-loop') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_loop',
    harnessId: 'hs_loop',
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
        list: ({ prefix = '', limit = 2000 } = {}) => [...entries.entries()]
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
  let taskCalls = 0;
  let mainCalls = 0;
  let taskId = '';
  core.sessions = new SessionService({
    core,
    logger: silent,
    autoContinue: true,
    continueDelayMs: 30,
    createChat: (sid) => new ChatService({
      core,
      sessionId: sid,
      replyDelayMs: 0,
      logger: silent,
      chatFn: async ({ system }) => {
        const prompt = String(system || '');
        if (prompt.includes('你正在任务会话') || prompt.includes('独立的任务会话')) {
          taskCalls += 1;
          if (taskCalls === 1) {
            return {
              text: '',
              toolCalls: [{ id: 'p1', name: 'report_progress', arguments: JSON.stringify({ type: 'progress', summary: '完成第一步' }) }],
              raw: null,
            };
          }
          if (taskCalls === 2) return { text: '第一步完成。', toolCalls: [], raw: null };
          if (taskCalls === 3) {
            return {
              text: '',
              toolCalls: [{
                id: 'f1',
                name: 'finish_task',
                arguments: JSON.stringify({
                  status: 'done',
                  note: '全部完成',
                  checks: [{ item: '两步都完成', ok: true, evidence: '两轮都执行了' }],
                }),
              }],
              raw: null,
            };
          }
          if (taskCalls === 4) return { text: '已提交验收。', toolCalls: [], raw: null };
          return { text: '等待验收。', toolCalls: [], raw: null };
        }
        if (prompt.includes('所有任务会话的管理者') || prompt.includes('任务管理者')) {
          mainCalls += 1;
          if (mainCalls === 1) {
            return {
              text: '',
              toolCalls: [{
                id: 'r1',
                name: 'review_task',
                arguments: JSON.stringify({ id: taskId, decision: 'accept', note: '符合验收标准' }),
              }],
              raw: null,
            };
          }
          if (mainCalls === 2) return { text: '任务已验收通过。', toolCalls: [], raw: null };
          return { text: '好。', toolCalls: [], raw: null };
        }
        return { text: '', toolCalls: [], raw: null };
      },
    }),
  });
  ensureMainSession(core);
  core.chat = core.sessions.main;
  core.events.on('chat.event', (payload) => {
    if (payload?.type === 'run.end' && payload.sessionId && payload.sessionId !== MAIN_SESSION) {
      core.sessions.handleRunEnd(payload.sessionId, payload);
    }
    if (payload?.type === 'approval' && payload.sessionId && payload.sessionId !== MAIN_SESSION) {
      core.sessions.handleWaiting(payload.sessionId, `要权限：${payload.tool}`);
    }
  });
  core.setTaskId = (id) => { taskId = id; };
  return core;
}

function waitFor(predicate, timeoutMs = 5000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (predicate()) return resolve();
      if (Date.now() - started > timeoutMs) return reject(new Error('等待超时'));
      setTimeout(tick, 30);
    };
    tick();
  });
}

test('双层闭环：任务上报进展 → 自动续轮 → 提交验收 → 主助理验收', async () => {
  const core = stubCore();
  const task = core.sessions.createTask({
    title: '端到端任务',
    objective: '分两步完成',
    acceptance: '两步都完成',
    maxRounds: 5,
  });
  core.setTaskId(task.id);

  await waitFor(() => readSession(core, task.id).status === 'done');

  const session = readSession(core, task.id);
  assert.equal(session.status, 'done');
  assert.equal(session.rounds, 2);
  assert.equal(session.lastLine, '符合验收标准');
  assert.equal(pendingSessionEvents(core).length, 0);

  const events = core.sessions.events(task.id);
  assert.ok(events.some((event) => event.type === 'progress' && event.summary === '完成第一步'));
  assert.ok(events.some((event) => event.type === 'done' && event.summary.includes('全部完成')));

  const mainTexts = core.sessions.main.messages(30).messages.map((message) => message.text || '');
  assert.ok(mainTexts.some((text) => text.includes('任务已验收通过')));
});
