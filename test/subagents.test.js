/**
 * 子 Agent 最小闭环：
 * - 顶层任务能开子 Agent，子 Agent 有自己的会话/上下文
 * - 默认最多三层（顶层 depth=0，子=1，孙=2）
 * - 子 Agent 不出现在办公室/顶层会话列表，也不把过程推给主助理
 * - 父 Agent 可以等、读、验收自己的子 Agent
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { appendSessionEvent, MAX_SUBAGENT_DEPTH, pendingSessionEvents, pendingSubagentEvents } from '../src/harness/sessions.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'subagent-password';

test('子 Agent：单父会话支持 100 路 fan-out，但不会无限开', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-fanout-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });
  server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '测试', deviceName: '服务器' },
    lock: false,
  });
  const parent = server.core.sessions.createTask({ title: 'Fan-out', objective: '开 100 个', start: false });
  for (let i = 0; i < 100; i += 1) {
    server.core.sessions.createTask({ title: `子 ${i + 1}`, objective: `任务 ${i + 1}`, parentId: parent.id, start: false });
  }
  const children = server.core.sessions.list().subagents.filter((item) => item.parentId === parent.id);
  assert.equal(children.length, 100);
  assert.throws(
    () => server.core.sessions.createTask({ title: '第 101 个', objective: '超出', parentId: parent.id, start: false }),
    /最多|最多同时/,
  );
});

test('子 Agent：父子、深度、隐藏和验收闭环', { timeout: 90_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-subagent-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '测试', deviceName: '服务器' },
    lock: false,
  });
  const core = server.core;
  const base = `http://127.0.0.1:${server.port}`;
  const token = core.settings.uiToken;

  const parent = core.sessions.createTask({ title: '父任务', objective: '拆给子 Agent', start: false });
  const child1 = core.sessions.createTask({ title: '子任务 A', objective: 'A', parentId: parent.id, start: false });
  const child2 = core.sessions.createTask({ title: '子任务 B', objective: 'B', parentId: parent.id, start: false });
  const grandchild = core.sessions.createTask({ title: '孙任务', objective: 'C', parentId: child1.id, start: false });

  assert.equal(child1.parentId, parent.id);
  assert.equal(child1.rootId, parent.id);
  assert.equal(child1.depth, 1);
  assert.equal(grandchild.depth, 2);
  assert.throws(
    () => core.sessions.createTask({ title: '第四层', objective: 'D', parentId: grandchild.id, start: false }),
    /最多 2 层/,
  );

  // 顶层列表只给办公室/会话列表；子 Agent 单独收在 subagents 里。
  const listed = core.sessions.list();
  assert.deepEqual(listed.tasks.map((item) => item.id), [parent.id]);
  assert.deepEqual(
    listed.subagents.map((item) => item.id).sort(),
    [child1.id, child2.id, grandchild.id].sort(),
  );

  // 子事件进父收件箱，不进主助理收件箱。
  appendSessionEvent(core, child1.id, { type: 'progress', summary: '子 Agent 有进展' });
  assert.ok(pendingSubagentEvents(core, parent.id).some((event) => event.sessionId === child1.id));
  assert.ok(!pendingSessionEvents(core).some((event) => event.sessionId === child1.id));

  // API 只返回顶层任务，并带上子 Agent 数量。
  const response = await fetch(`${base}/api/sessions`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.tasks.map((item) => item.id), [parent.id]);
  assert.equal(data.tasks[0].subagentCount, 2);
  assert.ok(!data.subagents, 'API 不应把子 Agent 明细泄露给办公室');

  // 父 Agent 的工具：等、读、验收自己的子 Agent。
  const parentTools = createAssistantTools({ core, sessionId: parent.id, workspace: parent.workdir });
  core.sessions.touch(child1.id, { status: 'review', lastLine: '子任务 A 完成' });
  const waited = await parentTools.wait_subagents.run({ ids: [child1.id], timeoutMs: 2000 });
  assert.equal(waited.timedOut, false);
  assert.equal(waited.tasks[0].status, 'review');
  const reviewed = await parentTools.review_subagent.run({ id: child1.id, decision: 'accept' });
  assert.equal(reviewed.subagent.status, 'done');

  const read = await parentTools.read_subagent.run({ id: child2.id });
  assert.equal(read.subagent.id, child2.id);

  // 子 Agent 提交验收不能把「任务卡」推给主会话/用户。
  const mainBefore = core.chat.messages(80).messages.length;
  core.sessions.submitForReview(child2.id, '子任务 B 完成');
  const mainAfter = core.chat.messages(80).messages.length;
  assert.equal(mainAfter, mainBefore);
  assert.ok(pendingSubagentEvents(core, parent.id).some((event) => event.sessionId === child2.id));
  assert.ok(!pendingSessionEvents(core).some((event) => event.sessionId === child2.id));

  // 深度到顶后不能再开子 Agent。
  const leafTools = createAssistantTools({ core, sessionId: grandchild.id, workspace: grandchild.workdir });
  await assert.rejects(
    () => leafTools.spawn_subagent.run({ objective: '再开一层' }),
    /最多 2 层/,
  );

  // 主助理/顶层任务仍能开自己的顶层任务。
  const parentToolsAgain = createAssistantTools({ core, sessionId: parent.id, workspace: parent.workdir });
  const spawned = await parentToolsAgain.spawn_subagent.run({
    tasks: [{ objective: '并行子任务 1' }, { objective: '并行子任务 2' }],
  });
  assert.equal(spawned.count, 2);
  const directChildren = core.sessions.list().subagents.filter((item) => item.parentId === parent.id);
  assert.equal(directChildren.length, 4);
  for (const child of directChildren) core.sessions.stop(child.id);

  assert.equal(MAX_SUBAGENT_DEPTH, 2);
});
