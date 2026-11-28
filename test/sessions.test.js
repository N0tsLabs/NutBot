/**
 * 多会话：主会话 + 任务会话，消息隔离、状态流转、完成回报。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionService } from '../src/harness/session-service.js';
import { ChatService } from '../src/harness/chat.js';
import {
  MAIN_SESSION,
  MAX_ACTIVE_TASKS,
  appendSessionEvent,
  ensureMainSession,
  listSessionEvents,
  listSessions,
  pendingSessionEvents,
  readSession,
  updateSession,
} from '../src/harness/sessions.js';
import { createGoal, readGoal } from '../src/harness/goal.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore(options = {}) {
  const entries = new Map();
  const replies = [];
  const core = {
    paths: { catalog: join(tmpdir(), `n0ts-sess-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-sess') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_sess',
    harnessId: 'hs_sess',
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
    async cluster() {
      return {
        devices: [{
          id: core.deviceId,
          name: core.settings.device.name,
          platform: 'win32',
          online: true,
          role: 'device',
        }, {
          id: 'dev_b',
          name: '电脑B',
          platform: 'win32',
          online: true,
          role: 'device',
        }],
      };
    },
    deviceTools: {},
    pushed: [],
    channels: {
      async outbound(text) {
        core.pushed.push(text);
        return { ok: true };
      },
    },
    entries,
    replies,
  };
  // 假模型：按会话 id 返回不同的固定回答，永远是纯文本（不调工具）。
  core.sessionReplies = new Map();
  core.sessions = new SessionService({
    core,
    logger: silent,
    autoContinue: options.autoContinue === true,
    continueDelayMs: 0,
    opencodePollMs: 20,
    createChat: (sid) => new ChatService({
      core,
      sessionId: sid,
      replyDelayMs: 0,
      logger: silent,
      chatFn: async () => ({ text: core.sessionReplies.get(sid) || '收到', toolCalls: [], raw: null }),
    }),
  });
  ensureMainSession(core);
  core.chat = core.sessions.main;
  // 任务结束由 core 的事件转发（真实实现里在 core.js）；测试里显式接上。
  core.events.on('chat.event', (payload) => {
    if (payload?.type === 'run.end' && payload.sessionId && payload.sessionId !== MAIN_SESSION) {
      core.sessions.handleRunEnd(payload.sessionId, payload);
    }
  });
  return core;
}

test('会话：主会话自动创建，任务会话独立', () => {
  const core = stubCore();
  const { main, tasks } = listSessions(core);
  assert.equal(main.id, MAIN_SESSION);
  assert.equal(tasks.length, 0);

  const task = core.sessions.createTask({ title: '写测试', objective: '把 sessions 测一遍', owner: 'user' });
  assert.ok(task.id.startsWith('task_'));
  assert.equal(readSession(core, task.id).status, 'running');
  assert.equal(listSessions(core).tasks.length, 1);
});

test('会话：消息互相隔离', () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '隔离测试', objective: 'x' });
  core.sessions.main.append({ id: 'm1', role: 'user', kind: 'text', text: '主会话的话', at: new Date().toISOString() });
  core.sessions.chat(task.id).append({ id: 't1', role: 'user', kind: 'text', text: '任务里的话', at: new Date().toISOString() });

  const mainMessages = core.sessions.main.messages(10).messages.map((m) => m.text);
  const taskMessages = core.sessions.chat(task.id).messages(10).messages.map((m) => m.text);
  assert.ok(mainMessages.includes('主会话的话'));
  assert.ok(!mainMessages.includes('任务里的话'));
  assert.ok(taskMessages.includes('任务里的话'));
  assert.ok(!taskMessages.includes('主会话的话'));
});

test('会话：活跃任务数量有上限', () => {
  const core = stubCore();
  for (let index = 0; index < MAX_ACTIVE_TASKS; index += 1) {
    core.sessions.createTask({ title: `任务${index}`, objective: `做第 ${index} 件` });
  }
  assert.throws(() => core.sessions.createTask({ title: '多余', objective: '不该成功' }), /最多/);
});

test('会话：任务跑完一轮但没 finish_task → 标记为等你，而不是完成', async () => {
  const core = stubCore();
  core.sessionReplies.set(MAIN_SESSION, '它停下来了，要你确认下一步。');
  core.sessionReplies.set('task', '我做完一半，剩下的要你决定。');

  const task = core.sessions.createTask({ title: '半截任务', objective: '做一半' });
  await new Promise((resolve) => setTimeout(resolve, 400));

  assert.equal(readSession(core, task.id).status, 'waiting');
  const mainTexts = core.sessions.main.messages(20).messages.map((m) => m.text || '');
  assert.ok(mainTexts.some((text) => text.includes('半截任务')), '主会话应该收到卡片');
  assert.ok(mainTexts.some((text) => text.includes('要你确认下一步')), '主会话应该自动问一句');
});

test('会话：finish_task 提交验收，主助理 accept 后才 done', async () => {
  const core = stubCore();
  core.sessionReplies.set(MAIN_SESSION, '好，写完了。');

  const task = core.sessions.createTask({ title: '写文档', objective: '写一份说明', acceptance: '文档存在且可读' });
  const taskChat = core.sessions.chat(task.id);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(readSession(core, task.id).status, 'waiting');

  await taskChat.tools.finish_task.run({
    status: 'done',
    note: '文档写好了',
    checks: [{ item: '文档存在且可读', ok: true, evidence: 'doc.md 已写入' }],
  });
  assert.equal(readSession(core, task.id).status, 'review');
  assert.equal(readSession(core, task.id).lastLine, '文档写好了');

  const reviewed = await core.sessions.main.tools.review_task.run({ id: task.id, decision: 'accept', note: '验收通过' });
  assert.equal(reviewed.task.status, 'done');
  assert.equal(readSession(core, task.id).status, 'done');
});

test('验收清单：缺项不能 accept，补齐后才通过', async () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '清单任务', objective: '做两件事', acceptance: '第一件事完成\n第二件事完成' });
  const chat = core.sessions.chat(task.id);
  await new Promise((resolve) => setTimeout(resolve, 250));

  await chat.tools.finish_task.run({
    status: 'done',
    note: '只做了一件',
    checks: [{ item: '第一件事完成', ok: true, evidence: '已做' }],
  });
  await assert.rejects(
    () => core.sessions.main.tools.review_task.run({ id: task.id, decision: 'accept' }),
    /还有 1 条验收项/,
  );
  assert.equal(readSession(core, task.id).status, 'review');

  await chat.tools.finish_task.run({
    status: 'done',
    note: '两件都做了',
    checks: [
      { item: '第一件事完成', ok: true, evidence: '已做' },
      { item: '第二件事完成', ok: true, evidence: '已做' },
    ],
  });
  const accepted = await core.sessions.main.tools.review_task.run({ id: task.id, decision: 'accept', note: '通过' });
  assert.equal(accepted.task.status, 'done');
  assert.equal(accepted.task.acceptanceChecks.length, 2);
});

test('会话列表：忽略 session/todo 这类附属 key', () => {
  const core = stubCore();
  core.state.set('session/todo/task_fake', [{ content: 'x', status: 'pending' }]);
  const { tasks } = listSessions(core);
  assert.equal(tasks.some((task) => task.id.includes('todo/')), false);
});

test('会话：待决策选项落到会话，用户回复后清掉并继续', () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '决策测试', objective: '选一个端口', start: false });
  const event = core.sessions.reportProgress(task.id, {
    type: 'needs_decision',
    summary: '8080 被占用，怎么处理？',
    detail: '换端口不影响现有服务。',
    options: [
      { label: '改用 8081', detail: '最快' },
      { label: '停掉占用进程', detail: '会中断服务' },
    ],
  });
  assert.equal(event.type, 'needs_decision');
  const waiting = readSession(core, task.id);
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.decision.question, '8080 被占用，怎么处理？');
  assert.deepEqual(waiting.decision.options.map((option) => option.label), ['改用 8081', '停掉占用进程']);

  const running = core.sessions.reply(task.id, '选择：改用 8081\n补充：尽快');
  assert.equal(running.status, 'running');
  assert.equal(running.decision, undefined);
});

test('会话：finish_task 只能任务会话用', async () => {
  const core = stubCore();
  const mainTools = core.sessions.main.tools;
  await assert.rejects(() => mainTools.finish_task.run({ status: 'done' }), /任务会话/);
  await assert.rejects(() => core.sessions.main.tools.report_progress.run({ type: 'progress', summary: 'x' }), /任务会话/);

  const task = core.sessions.createTask({ title: '收尾测试', objective: 'x' });
  const tools = core.sessions.chat(task.id).tools;
  const result = await tools.finish_task.run({ status: 'done', note: '做完了' });
  assert.equal(result.ok, true);
  assert.equal(result.status, 'review');
  assert.equal(readSession(core, task.id).status, 'review');
  assert.equal(readSession(core, task.id).lastLine, '做完了');

  await assert.rejects(() => tools.review_task.run({ id: task.id, decision: 'accept' }), /主会话/);
});

test('会话：OpenCode worker 的执行过程写回任务会话并提交验收', async () => {
  const core = stubCore();
  core.state.models = () => ({ default: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' }, providers: {} });
  core.opencode = {
    available: () => true,
    supportsModel: (id) => id === 'opencode-go/deepseek-v4.1-flash',
    run: async (input) => {
      assert.equal(input.model, 'opencode-go/deepseek-v4.1-flash');
      assert.equal(input.auto, false);
      input.onEvent({ type: 'text', sessionID: 'ses_test', part: { text: 'OpenCode 做完了' } });
      input.onEvent({ type: 'tool_use', part: { tool: 'read', state: { status: 'completed', input: { path: 'a.js' }, output: 'ok', title: 'read' } } });
      input.onEvent({ type: 'step_finish', part: { tokens: { input: 10, output: 5 } } });
      return { ok: true, sessionId: 'ses_test', lastText: 'OpenCode 做完了', usage: { input: 10, output: 5 } };
    },
  };
  const task = core.sessions.createTask({ title: 'OC 任务', objective: '改代码', worker: 'opencode' });
  for (let index = 0; index < 30; index += 1) {
    if (readSession(core, task.id)?.status === 'review') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const done = readSession(core, task.id);
  assert.equal(done.status, 'review');
  assert.equal(done.workerSessionId, 'ses_test');
  assert.equal(done.workerModel, 'opencode-go/deepseek-v4.1-flash');
  const messages = core.sessions.chat(task.id).messages(20).messages;
  assert.ok(messages.some((message) => message.role === 'assistant' && message.text.includes('OpenCode 做完了')));
  assert.ok(messages.some((message) => message.role === 'tool' && message.tool === 'read'));
});

test('会话：OpenCode 未列出配置模型时不传 --model，并保留错误原文', async () => {
  const core = stubCore();
  core.state.models = () => ({ default: { provider: 'custom', model: 'local-only' }, providers: {} });
  core.opencode = {
    available: () => true,
    supportsModel: () => false,
    run: async (input) => {
      assert.equal(input.model, '');
      input.onEvent({ type: 'error', error: { type: 'provider.rate-limit', message: 'The inference service is overloaded.' } });
      return { ok: false, sessionId: 'ses_err', lastText: '', error: 'The inference service is overloaded.' };
    },
  };
  const task = core.sessions.createTask({ title: 'OC 报错', objective: 'x', worker: 'opencode' });
  for (let index = 0; index < 30; index += 1) {
    if (['review', 'blocked', 'cancelled'].includes(readSession(core, task.id)?.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const messages = core.sessions.chat(task.id).messages(20).messages;
  assert.ok(messages.some((message) => message.kind === 'error' && message.text.includes('overloaded')));
  assert.equal(readSession(core, task.id).workerModel, '');
});

test('会话：OpenCode 权限跟随主对话的「完全权限」', async () => {
  const core = stubCore();
  const seen = [];
  core.opencode = {
    available: () => true,
    supportsModel: () => false,
    run: async (input) => {
      seen.push({ auto: input.auto, prompt: String(input.prompt || '').slice(0, 40) });
      input.onEvent({ type: 'text', part: { text: 'ok' } });
      return { ok: true, sessionId: 'ses_perm', lastText: 'ok', usage: {} };
    },
  };

  core.chat.runAutoApprove = true;
  const spawned = await core.sessions.main.tools.spawn_task.run({
    title: '权限跟随',
    objective: '创建一个文件',
    worker: 'opencode',
  });
  core.chat.runAutoApprove = false;

  assert.equal(spawned.task.autoApprove, true);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(readSession(core, spawned.task.id).autoApprove, true);
  assert.ok(seen.length >= 1);
  assert.equal(seen[0].auto, true);

  // 直接打开任务发消息：这一轮也按当前权限开。
  core.sessions.message(spawned.task.id, '再来一轮', {}, { autoApprove: false });
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(seen.at(-1).auto, false);
  assert.equal(readSession(core, spawned.task.id).autoApprove, false);
});

test('会话：OpenCode 拒绝权限时写回提示', async () => {
  const core = stubCore();
  core.opencode = {
    available: () => true,
    supportsModel: () => false,
    run: async (input) => {
      input.onEvent({ type: 'permission_rejected', action: 'shell', resources: 'npm install' });
      input.onEvent({ type: 'text', part: { text: '跳过了需要权限的命令' } });
      return { ok: true, sessionId: 'ses_perm2', lastText: '跳过了需要权限的命令', usage: {} };
    },
  };
  const task = core.sessions.createTask({ title: '权限拒绝', objective: 'x', worker: 'opencode' });
  for (let index = 0; index < 20; index += 1) {
    if (readSession(core, task.id)?.status === 'review') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const messages = core.sessions.chat(task.id).messages(20).messages;
  assert.ok(messages.some((message) => message.kind === 'error' && message.text.includes('完全权限')));
});

test('会话：OpenCode API 模式轮询消息并提交验收', async () => {
  const core = stubCore();
  const now = Date.now();
  const created = [];
  let prompted = null;
  core.opencode = {
    available: () => true,
    supportsModel: () => false,
    apiAvailable: async () => true,
    apiSession: async () => null,
    apiCreateSession: async (input) => {
      created.push(input);
      return { id: 'ses_api', model: { providerID: 'opencode-go', id: 'deepseek-v4.1-flash' } };
    },
    apiPrompt: async (sessionId, input) => {
      prompted = { sessionId, input };
      return { id: 'msg_user', time: { created: now } };
    },
    apiPermissions: async () => [],
    apiMessages: async () => ([
      { id: 'msg_idle', type: 'idle', outcome: 'succeeded', time: { created: now + 5 } },
      { id: 'msg_a1', type: 'assistant', time: { created: now + 2, completed: now + 3 }, finish: 'stop', content: [{ type: 'text', text: 'API 完成' }], tokens: { input: 7, output: 3 } },
      { id: 'msg_user', type: 'user', time: { created: now }, text: '原始提示不用重复导入' },
    ]),
    apiReplyPermission: async () => null,
    apiInterrupt: async () => null,
  };
  const task = core.sessions.createTask({ title: 'API 任务', objective: 'x', worker: 'opencode' });
  for (let index = 0; index < 100; index += 1) {
    if (readSession(core, task.id)?.status === 'review') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const done = readSession(core, task.id);
  assert.equal(done.status, 'review');
  assert.equal(done.workerSessionId, 'ses_api');
  assert.equal(created[0].workdir, done.workdir);
  assert.ok(prompted?.input.text.includes('x'));
  const messages = core.sessions.chat(task.id).messages(20).messages;
  assert.ok(messages.some((message) => message.role === 'assistant' && message.text.includes('API 完成')));
  assert.equal(messages.filter((message) => message.role === 'user' && message.text.includes('原始提示')).length, 0);
});

test('会话：OpenCode 权限请求变成授权卡，允许后回给 OpenCode', async () => {
  const core = stubCore();
  const now = Date.now();
  const replies = [];
  let permissionRounds = 0;
  core.opencode = {
    available: () => true,
    supportsModel: () => false,
    apiAvailable: async () => true,
    apiSession: async () => null,
    apiCreateSession: async () => ({ id: 'ses_perm' }),
    apiPrompt: async () => ({ id: 'msg_user', time: { created: now } }),
    apiPermissions: async () => {
      permissionRounds += 1;
      if (permissionRounds === 1) {
        return [{ id: 'per_1', sessionID: 'ses_perm', action: 'shell', resources: ['echo hi'] }];
      }
      if (permissionRounds === 3) {
        return [{ id: 'per_2', sessionID: 'ses_perm', action: 'edit', resources: ['a.js'] }];
      }
      if (permissionRounds === 5) {
        return [{ id: 'per_3', sessionID: 'ses_perm', action: 'write', resources: ['b.js'] }];
      }
      return [];
    },
    apiMessages: async () => (permissionRounds >= 6
      ? [
        { id: 'msg_idle', type: 'idle', outcome: 'succeeded', time: { created: now + 9 } },
        { id: 'msg_a1', type: 'assistant', time: { created: now + 2, completed: now + 3 }, finish: 'stop', content: [{ type: 'text', text: '权限处理完成' }] },
      ]
      : [
        { id: 'msg_a1', type: 'assistant', time: { created: now + 2, completed: now + 3 }, finish: 'tool-calls', content: [{ type: 'text', text: '权限处理中' }] },
      ]),
    apiReplyPermission: async (sessionId, requestId, decision) => {
      replies.push({ sessionId, requestId, decision });
      return null;
    },
    apiInterrupt: async () => null,
  };
  const task = core.sessions.createTask({ title: '授权任务', objective: 'x', worker: 'opencode' });

  const findApproval = async (tool) => {
    for (let index = 0; index < 200; index += 1) {
      const item = core.sessions.listApprovals().find((approval) => approval.tool === 'opencode' && approval.args?.action === tool);
      if (item) return item;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return null;
  };

  const first = await findApproval('shell');
  assert.ok(first, '应该出现 shell 授权卡');
  core.sessions.approve(first.id, true, 'once');
  const second = await findApproval('edit');
  assert.ok(second, '应该出现 edit 授权卡');
  core.sessions.approve(second.id, true, 'session');
  const third = await findApproval('write');
  assert.ok(third, '应该出现 write 授权卡');
  core.sessions.approve(third.id, false, 'once');

  for (let index = 0; index < 100; index += 1) {
    if (readSession(core, task.id)?.status === 'review') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(readSession(core, task.id).status, 'review');
  assert.deepEqual(replies.map((item) => [item.requestId, item.decision]), [['per_1', 'once'], ['per_2', 'always'], ['per_3', 'reject']]);
});

test('会话：OpenCode 不可用时 spawn_task 自动降级到内置执行器', async () => {
  const core = stubCore();
  core.opencode = { available: () => false, run: async () => ({ ok: true }) };
  const result = await core.sessions.main.tools.spawn_task.run({
    title: '降级测试',
    objective: '用内置执行器做事',
    worker: 'opencode',
  });
  assert.equal(result.ok, true);
  assert.equal(result.task.worker, '');
  assert.match(result.note, /内置执行器/);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(readSession(core, result.task.id).worker, '');
});

test('会话：待决策超过 24 小时自动转为可继续', () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '过期决策', objective: 'x', start: false });
  updateSession(core, task.id, {
    status: 'waiting',
    decision: {
      question: '端口用哪个？',
      at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    },
  });
  const expired = core.sessions.expireDecisions();
  assert.equal(expired, 1);
  const done = readSession(core, task.id);
  assert.equal(done.status, 'blocked');
  assert.equal(done.decision, undefined);
  assert.match(done.lastLine, /过期/);
});

test('会话工具：spawn / list / read / message', async () => {
  const core = stubCore();
  const mainTools = core.sessions.main.tools;
  const spawned = await mainTools.spawn_task.run({ title: '整理数据', objective: '把 Q4 数据整理成表' });
  assert.equal(spawned.ok, true);
  assert.equal(spawned.task.title, '整理数据');

  const listed = await mainTools.list_tasks.run({});
  assert.equal(listed.tasks.length, 1);
  assert.equal(listed.tasks[0].title, '整理数据');

  const read = await mainTools.read_task.run({ id: '整理数据' });
  assert.equal(read.task.title, '整理数据');
  assert.ok(Array.isArray(read.messages));
  assert.ok(Array.isArray(read.events));

  const sent = await mainTools.message_task.run({ id: spawned.task.id, text: '只保留最近三个月' });
  assert.equal(sent.ok, true);
});

test('会话事件：进展/待决策进入主会话收件箱', async () => {
  const core = stubCore();
  core.sessionReplies.set('task', '先停一下。');
  const task = core.sessions.createTask({ title: '事件测试', objective: '上报进展' });
  await new Promise((resolve) => setTimeout(resolve, 250));

  const tools = core.sessions.chat(task.id).tools;
  await tools.report_progress.run({ type: 'progress', summary: '已完成第一步' });
  assert.ok(pendingSessionEvents(core).some((event) => event.summary === '已完成第一步'));
  assert.ok(listSessionEvents(core, { sid: task.id }).some((event) => event.summary === '已完成第一步'));

  await tools.report_progress.run({ type: 'needs_decision', summary: '需要用户选方案' });
  assert.equal(readSession(core, task.id).status, 'waiting');
  const pending = pendingSessionEvents(core);
  assert.ok(pending.length >= 2);
  assert.ok(pending.some((event) => event.type === 'needs_decision'));

  // 主会话提示词应带上待处理事件和管理规则。
  const prompt = core.sessions.main.sessionPrompt();
  assert.match(prompt, /待处理会话事件/);
  assert.match(prompt, /\[needs_decision\]/);
  assert.match(prompt, /review_task/);
});

test('会话验收：打回后继续，再次提交并通过', async () => {
  const core = stubCore();
  core.sessionReplies.set('task', '我改好了。');
  const task = core.sessions.createTask({ title: '验收测试', objective: '做一件事', acceptance: '结果正确' });
  const chat = core.sessions.chat(task.id);
  await new Promise((resolve) => setTimeout(resolve, 250));

  await chat.tools.finish_task.run({
    status: 'done',
    note: '初版',
    checks: [{ item: '结果正确', ok: false, evidence: '还缺边界情况' }],
  });
  assert.equal(readSession(core, task.id).status, 'review');

  const rejected = await core.sessions.main.tools.reject_task.run({ id: task.id, reason: '缺少边界情况' });
  assert.equal(rejected.task.status, 'running');
  assert.equal(pendingSessionEvents(core).length, 0);
  await new Promise((resolve) => setTimeout(resolve, 250));

  await chat.tools.finish_task.run({
    status: 'done',
    note: '补上边界情况',
    checks: [{ item: '结果正确', ok: true, evidence: '边界用例已补' }],
  });
  assert.equal(readSession(core, task.id).status, 'review');
  const accepted = await core.sessions.main.tools.review_task.run({ id: task.id, decision: 'accept', note: '通过' });
  assert.equal(accepted.task.status, 'done');
  assert.equal(readSession(core, task.id).status, 'done');
});

test('会话自动续轮：maxRounds 用完后 blocked', async () => {
  const core = stubCore({ autoContinue: true });
  core.sessionReplies.set('task', '又做了一点。');
  const task = core.sessions.createTask({ title: '长任务', objective: '一直做', maxRounds: 2 });
  await new Promise((resolve) => setTimeout(resolve, 600));
  const session = readSession(core, task.id);
  assert.equal(session.rounds, 2);
  assert.equal(session.status, 'blocked');
  assert.match(session.lastLine, /跑满 2 轮/);
  assert.ok(listSessionEvents(core, { sid: task.id }).some((event) => event.type === 'blocked' || event.type === 'failed'));
});

test('任务会话不推进主目标轮次', async () => {
  const core = stubCore({ autoContinue: true });
  createGoal(core, { objective: '主目标', maxRounds: 10 });
  core.sessionReplies.set('task', '任务在跑。');
  core.sessions.createTask({ title: '并行任务', objective: '做子任务', maxRounds: 2, notify: false });
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(readGoal(core).rounds, 0);
});

test('审批结束后任务回到 running，不被当成待决策', async () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '审批测试', objective: '执行一个要批准的命令' });
  await new Promise((resolve) => setTimeout(resolve, 250));
  core.sessions.handleWaiting(task.id, '要权限：run');
  assert.equal(readSession(core, task.id).status, 'waiting');
  core.sessions.handleApprovalResolved(task.id);
  assert.equal(readSession(core, task.id).status, 'running');
});

test('多设备：spawn_task 传 devices 一次开多个并绑定设备', async () => {
  const core = stubCore();
  const result = await core.sessions.main.tools.spawn_task.run({
    title: '巡检',
    objective: '各设备跑一遍',
    devices: ['电脑A', '电脑B'],
  });
  assert.equal(result.tasks.length, 2);
  assert.equal(readSession(core, result.tasks[0].id).device, '电脑A');
  assert.equal(readSession(core, result.tasks[1].id).device, '电脑B');
  assert.ok(result.tasks[0].title.includes('电脑A'));
});

test('任务绑定设备后，带 device 参数的工具默认落到该设备', async () => {
  const core = stubCore();
  let seen = null;
  core.mode = 'server';
  core.rpc = async (id, method, path, body) => {
    seen = { id, method, path, body };
    return { ok: true, result: { entries: [] } };
  };
  const task = core.sessions.createTask({ title: '绑定设备', objective: '列目录', device: '电脑B' });
  await new Promise((resolve) => setTimeout(resolve, 200));
  const tools = core.sessions.chat(task.id).tools;
  await tools.list_dir.run({ path: '/' });
  assert.equal(seen.id, 'dev_b');
  assert.equal(seen.path, '/api/device/exec');
  assert.equal(seen.body.tool, 'list_dir');
});

test('多设备串行：parallel=false 只跑第一个，提交验收后跑下一个', async () => {
  const core = stubCore();
  const result = await core.sessions.main.tools.spawn_task.run({
    title: '串行任务',
    objective: '一台一台做',
    acceptance: '做完',
    devices: ['电脑A', '电脑B'],
    parallel: false,
  });
  assert.equal(result.serial, true);
  assert.equal(result.tasks.length, 2);
  assert.equal(readSession(core, result.tasks[0].id).status, 'running');
  assert.equal(readSession(core, result.tasks[1].id).status, 'idle');

  core.sessions.submitForReview(result.tasks[0].id, '第一个做完');
  await new Promise((resolve) => setTimeout(resolve, 350));
  const second = readSession(core, result.tasks[1].id);
  assert.notEqual(second.status, 'idle');
  assert.ok(second.rounds >= 1);
});

test('串行队列：重启后不抢跑，验收当前任务后继续下一棒', async () => {
  const core = stubCore();
  const result = await core.sessions.main.tools.spawn_task.run({
    title: '串行恢复',
    objective: '一台一台做',
    acceptance: '做完',
    devices: ['电脑A', '电脑B'],
    parallel: false,
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  // 模拟进程重启：第一个被标为 waiting，第二个仍在排队。
  updateSession(core, result.tasks[0].id, { status: 'waiting', lastLine: '进程重启' });
  const restarted = new SessionService({
    core,
    logger: silent,
    autoContinue: false,
    createChat: (sid) => new ChatService({
      core,
      sessionId: sid,
      replyDelayMs: 0,
      logger: silent,
      chatFn: async () => ({ text: core.sessionReplies.get(sid) || '收到', toolCalls: [], raw: null }),
    }),
  });
  core.sessions = restarted;
  restarted.resumeOnBoot();
  assert.equal(readSession(core, result.tasks[0].id).status, 'waiting');
  assert.equal(readSession(core, result.tasks[1].id).status, 'idle');

  await restarted.main.tools.review_task.run({
    id: result.tasks[0].id,
    decision: 'accept',
    checks: [{ item: '做完', ok: true, evidence: '重启前完成' }],
  });
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.notEqual(readSession(core, result.tasks[1].id).status, 'idle');
});

test('wait_tasks 等任务到待决策状态并返回摘要', async () => {
  const core = stubCore();
  const spawned = await core.sessions.main.tools.spawn_task.run({
    title: '并行',
    objective: '做一点',
    devices: ['电脑A', '电脑B'],
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const waited = await core.sessions.main.tools.wait_tasks.run({
    ids: spawned.tasks.map((task) => task.id),
    timeoutMs: 1000,
  });
  assert.equal(waited.timedOut, false);
  assert.equal(waited.tasks.length, 2);
  assert.ok(waited.tasks.every((task) => task.status === 'waiting'));
});

test('任务提交验收/验收通过会推送到主要渠道', async () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '渠道通知', objective: '做一件事' });
  const chat = core.sessions.chat(task.id);
  await new Promise((resolve) => setTimeout(resolve, 250));
  await chat.tools.finish_task.run({ status: 'done', note: '初版完成' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(core.pushed.some((text) => text.includes('提交验收')));
  await core.sessions.main.tools.review_task.run({ id: task.id, decision: 'accept', note: '通过' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(core.pushed.some((text) => text.includes('已完成')));
});

test('任务会话的审批也能被手机面板看到和批准', async () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '审批任务', objective: '要权限' });
  await new Promise((resolve) => setTimeout(resolve, 200));
  const chat = core.sessions.chat(task.id);
  const pending = chat.requestApproval({ tool: 'run', args: { command: 'echo hi' } });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const list = core.sessions.listApprovals();
  const item = list.find((entry) => entry.sessionId === task.id);
  assert.ok(item, '任务审批应该出现在列表里');
  assert.equal(item.tool, 'run');
  assert.equal(core.sessions.approve(item.id, true), task.id);
  const decision = await pending;
  assert.equal(decision.approved, true);
});

test('重启恢复：running 任务标为中断并写事件', async () => {
  const core = stubCore();
  const task = core.sessions.createTask({ title: '重启任务', objective: '跑到一半', notify: false });
  await new Promise((resolve) => setTimeout(resolve, 200));
  core.sessions.touch(task.id, { status: 'running', lastLine: '正在跑' });
  const interrupted = core.sessions.resumeOnBoot();
  assert.equal(interrupted.length, 1);
  assert.equal(readSession(core, task.id).status, 'waiting');
  assert.match(readSession(core, task.id).lastLine, /进程重启/);
  assert.ok(listSessionEvents(core, { sid: task.id }).some((event) => event.type === 'failed'));
});
