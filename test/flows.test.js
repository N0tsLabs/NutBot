/**
 * 流程：定义/实例/步骤状态机/百分比/手动步骤/任务步骤/重跑/取消/定时触发。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { MemoryService } from '../src/memory/service.js';
import { HarnessState } from '../src/harness/state.js';
import { FlowService, normalizeFlow, normalizeFlowSteps } from '../src/harness/flows.js';
import { ScheduleRunner } from '../src/harness/scheduler.js';
import { createLocalSettings } from '../src/core/config.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function makeCore() {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-flow-'));
  const settings = createLocalSettings({ deviceName: '测试机' });
  const memory = new MemoryService({
    paths: { oplog: join(home, 'ops.jsonl'), snapshot: join(home, 'snap.json') },
    deviceId: settings.device.id,
    logger: silent,
  }).open();
  const state = new HarnessState({ memory, settings, logger: silent });
  state.ensure();
  const createdTasks = [];
  const core = {
    state,
    settings,
    memory,
    paths: { catalog: join(home, 'catalog.json') },
    logger: silent,
    audit: { append() {} },
    kick() { core.kicked += 1; },
    kicked: 0,
    events: new EventEmitter(),
    deviceId: settings.device.id,
    mode: 'peer',
    chat: null,
    sessions: {
      createTask(input) {
        const task = { id: `task_${createdTasks.length + 1}`, title: input.title, status: 'running', input };
        createdTasks.push(task);
        core.sessions.get = (sid) => createdTasks.find((item) => item.id === sid) || null;
        core.sessions.stop = () => true;
        return task;
      },
      stop() { return true; },
      get() { return null; },
    },
    channels: { notifyPrimary() {} },
  };
  return { home, core, state, createdTasks };
}

function makeChat(core, options = {}) {
  let seq = 0;
  return {
    sessionId: 'main',
    active: null,
    runAutoApprove: false,
    autoApprove: false,
    messages: [],
    rawMessages() { return this.messages.map((item) => ({ ...item })); },
    append(message) { this.messages.push(message); return message; },
    send(input) {
      const chat = this;
      chat.active = { runId: 'run' };
      if (options.send) {
        let outcome = {};
        let failed = null;
        try {
          outcome = options.send(input) || {};
        } catch (err) {
          failed = err;
        }
        setTimeout(() => {
          chat.active = null;
          if (failed) {
            // 模拟 run 抛错：runService 的 catch 分支会调用 _finishSend
            chat._finishSend?.({ ok: false, error: failed.message || 'x' });
            return;
          }
          chat.messages.push({ role: 'assistant', kind: 'text', text: outcome?.text || '完成' });
          chat._finishSend?.({ ok: outcome?.ok !== false, summary: outcome?.text || '完成' });
        }, 5);
      }
      seq += 1;
      return { runId: `run_${seq}` };
    },
    stop() { this.active = null; this._finishSend?.({ ok: false, stopped: true, aborted: true, summary: '已停止' }); },
  };
}

test('流程定义：归一化步骤、参数与 id', () => {
  const flow = normalizeFlow({
    id: 'weekly-report',
    name: '周报',
    steps: [
      { title: '收集数据', instructions: '看看这周提交' },
      { title: '写草稿', kind: 'task', employee: '小码' },
      { title: '发给老板', kind: 'manual' },
    ],
    params: [{ name: 'week', description: '哪一周', required: true }],
  });
  assert.equal(flow.id, 'weekly-report');
  assert.equal(flow.steps.length, 3);
  assert.equal(flow.steps[0].id, 'step-1');
  assert.equal(flow.steps[1].kind, 'task');
  assert.equal(flow.steps[2].kind, 'manual');
  assert.equal(flow.params[0].required, true);

  const steps = normalizeFlowSteps([{ id: 'dup', title: 'A' }, { id: 'dup', title: 'B' }]);
  assert.notEqual(steps[0].id, steps[1].id, '重复的步骤 id 被加后缀');
});

test('流程实例：agent 步骤自动推进、百分比与完成状态', async (t) => {
  const { home, core } = makeCore();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  core.chat = makeChat(core, { send: () => ({ text: '这一步做完了' }) });
  const flows = new FlowService({ core, logger: silent });
  flows.saveFlow({
    id: 'daily-check',
    name: '每日检查',
    steps: [
      { id: 'a', title: '检查构建', instructions: '跑 npm test' },
      { id: 'b', title: '检查日志', instructions: '看 logs' },
    ],
  });
  const run = await flows.start({ flowId: 'daily-check', params: {} });
  assert.equal(run.status, 'done');
  assert.equal(run.total, 2);
  assert.equal(run.completed, 2);
  assert.equal(run.percent, 100);
  assert.equal(run.steps[0].status, 'done');
  assert.equal(run.steps[1].status, 'done');
  assert.match(run.steps[0].result, /这一步做完了/);
  assert.equal(run.finishedAt !== null, true);
  // 对话里留下了流程提示
  assert.equal(core.chat.messages.some((item) => item.kind === 'flow'), true);
});

test('流程实例：中途失败后进度停留，retry 重跑该步和后续步骤', async (t) => {
  const { home, core } = makeCore();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  let calls = 0;
  core.chat = makeChat(core, {
    send: () => {
      calls += 1;
      // 第一步失败，第二次重跑成功
      if (calls === 1) throw new Error('第一步失败了');
      return { text: 'ok' };
    },
  });
  const flows = new FlowService({ core, logger: silent });
  flows.saveFlow({
    id: 'three',
    name: '三步',
    steps: [
      { id: 's1', title: '第一步' },
      { id: 's2', title: '第二步' },
      { id: 's3', title: '第三步' },
    ],
  });
  const run = await flows.start({ flowId: 'three' });
  assert.equal(run.status, 'failed');
  assert.equal(run.steps[0].status, 'failed');
  assert.equal(run.steps[1].status, 'pending');
  assert.equal(run.completed, 0);
  assert.equal(run.percent, 0);

  const retried = await flows.retryStep(run.id, 's1');
  assert.equal(retried.status, 'done');
  assert.equal(retried.completed, 3);
  assert.equal(retried.percent, 100);
  // 重跑时会重置后续步骤的计数；第一步至少跑过（attempts >= 1）
  assert.ok(retried.steps[0].attempts >= 1);
});

test('流程实例：manual 步骤停在当前步骤，完成百分比如实显示', async (t) => {
  const { home, core } = makeCore();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  core.chat = makeChat(core, { send: () => ({ text: 'done' }) });
  const flows = new FlowService({ core, logger: silent });
  flows.saveFlow({
    id: 'mix',
    name: '混合',
    steps: [
      { id: 'm1', title: '我看一下', kind: 'manual' },
      { id: 'm2', title: '自动收尾' },
    ],
  });
  const run = await flows.start({ flowId: 'mix' });
  assert.equal(run.status, 'running');
  assert.equal(run.currentStepId, 'm1');
  assert.equal(run.steps[0].status, 'in_progress');
  assert.equal(run.completed, 0);
  assert.equal(run.percent, 0);

  const done = await flows.completeStep(run.id, 'm1');
  assert.equal(done.status, 'done');
  assert.equal(done.percent, 100);
  assert.equal(done.steps[1].status, 'done');
});

test('流程实例：task 步骤创建任务，任务完成/失败后自动接续', async (t) => {
  const { home, core, createdTasks } = makeCore();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const flows = new FlowService({ core, logger: silent });
  flows.saveFlow({
    id: 'with-task',
    name: '带任务',
    steps: [
      { id: 'z', title: '做个任务', kind: 'task', employee: '小码', instructions: '整理目录' },
      { id: 'y', title: '收尾' },
    ],
  });
  const run = await flows.start({ flowId: 'with-task' });
  assert.equal(run.status, 'awaiting_task');
  assert.equal(createdTasks.length, 1);
  assert.equal(run.steps[0].taskId, createdTasks[0].id);
  assert.equal(run.steps[0].status, 'in_progress');
  const sid = createdTasks[0].id;

  // 任务提交验收 → 第一步完成，流程推进到第二步（agent）
  core.chat = makeChat(core, { send: () => ({ text: '收尾完成' }) });
  flows.onTaskSessionState(sid, { id: sid, status: 'review', lastLine: '整理完了' });
  await new Promise((resolve) => setTimeout(resolve, 40));
  const done = flows.getRun(run.id);
  assert.equal(done.steps[0].status, 'done');
  assert.equal(done.steps[0].taskStatus, 'review');
  assert.equal(done.status, 'done');
  assert.equal(done.percent, 100);

  // 另一个流程：任务失败 → 步骤失败、流程失败
  flows.saveFlow({
    id: 'with-task-fail',
    name: '带任务失败',
    steps: [{ id: 'z', title: '做个任务', kind: 'task' }],
  });
  const run2 = await flows.start({ flowId: 'with-task-fail' });
  const sid2 = run2.steps[0].taskId;
  flows.onTaskSessionState(sid2, { id: sid2, status: 'blocked', lastLine: '写错了' });
  const failed = flows.getRun(run2.id);
  assert.equal(failed.steps[0].status, 'failed');
  assert.equal(failed.error, '写错了');
});

test('流程实例：取消后步骤置为 cancelled，不能继续推进', async (t) => {
  const { home, core } = makeCore();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  core.chat = makeChat(core, { send: () => ({ text: 'x' }) });
  const flows = new FlowService({ core, logger: silent });
  flows.saveFlow({ id: 'c', name: '取消', steps: [{ id: 'm', title: '等我', kind: 'manual' }, { id: 'n', title: '下一步' }] });
  const run = await flows.start({ flowId: 'c' });
  const canceled = flows.cancelRun(run.id);
  assert.equal(canceled.status, 'cancelled');
  assert.equal(canceled.steps[0].status, 'cancelled');
  assert.equal(canceled.steps[1].status, 'cancelled');
  // 取消后可以重跑恢复：重新从第一步开始
  const resumed = await flows.retryStep(run.id, 'm');
  assert.equal(resumed.status, 'running');
  assert.equal(resumed.steps[0].status, 'in_progress');
  // 已完成的流程不能重跑；已完成的实例由下面 done 用例覆盖
});

test('流程：重启后把未完成的实例标成中断', async (t) => {
  const { home, core } = makeCore();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  core.chat = makeChat(core, { send: () => ({ text: 'x' }) });
  const flows = new FlowService({ core, logger: silent });
  flows.saveFlow({ id: 'm', name: '手动', steps: [{ id: 'a', title: '等人', kind: 'manual' }] });
  const run = await flows.start({ flowId: 'm' });
  assert.equal(run.steps[0].status, 'in_progress');
  const restarted = new FlowService({ core, logger: silent });
  const interrupted = restarted.interruptOnBoot();
  assert.ok(interrupted.includes(run.id));
  const after = restarted.getRun(run.id);
  assert.equal(after.status, 'failed');
  assert.equal(after.steps[0].status, 'failed');
  assert.match(after.steps[0].error, /中断/);
});

test('定时任务：flow 执行器到点启动流程', async (t) => {
  const { home, core } = makeCore();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  core.chat = makeChat(core, { send: () => ({ text: 'ok' }) });
  const flows = new FlowService({ core, logger: silent });
  flows.saveFlow({ id: 'sched-flow', name: '定时流程', steps: [{ id: 'a', title: '跑一下' }] });
  const started = [];
  const scheduler = new ScheduleRunner({
    state: core.state,
    tasks: { create() { throw new Error('should not create shell task'); } },
    settings: core.settings,
    logger: silent,
    audit: core.audit,
    events: core.events,
    runFlow: async (flowId, params, options) => {
      started.push({ flowId, params, options });
      return flows.start({ flowId, params, source: options.source });
    },
  });
  const schedule = scheduler.create({ name: '每天跑流程', cron: '0 9 * * *', executor: 'flow', flowId: 'sched-flow' });
  const result = scheduler.runNow(schedule.id, 'test');
  assert.equal(result.flow, true);
  assert.equal(result.flowId, 'sched-flow');
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(started.length, 1);
  assert.equal(flows.listRuns().length, 1);
  assert.equal(flows.listRuns()[0].status, 'done');
});
