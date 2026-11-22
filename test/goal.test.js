/**
 * 长期目标 + 计划模式：状态、轮次推进、模型自评（complete/blocked）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import {
  DEFAULT_MAX_ROUNDS, GOAL_KEY, advanceGoalRound, clearGoal, createGoal, editGoal, goalPrompt, readGoal, setGoalStatus,
} from '../src/harness/goal.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  const core = {
    paths: { catalog: join(tmpdir(), `n0ts-goal-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-goal-uploads') },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_goal',
    harnessId: 'hs_goal',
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

test('目标：创建、推进轮次、完成', () => {
  const { core } = stubCore();
  const goal = createGoal(core, { objective: '把文档写完' });
  assert.equal(goal.status, 'active');
  assert.equal(goal.rounds, 0);
  assert.equal(goal.maxRounds, DEFAULT_MAX_ROUNDS);
  assert.ok(goalPrompt(readGoal(core)).includes('把文档写完'));

  const first = advanceGoalRound(core);
  assert.equal(first.continue, true);
  assert.equal(first.goal.rounds, 1);

  setGoalStatus(core, 'complete');
  assert.equal(readGoal(core).status, 'complete');
  assert.equal(advanceGoalRound(core).continue, false);

  clearGoal(core);
  assert.equal(readGoal(core), null);
});

test('目标：连续 3 轮无实际进展自动暂停', () => {
  const { core } = stubCore();
  createGoal(core, { objective: '写一个不会自己推进的目标' });
  assert.equal(advanceGoalRound(core, { progressed: false }).continue, true);
  assert.equal(advanceGoalRound(core, { progressed: false }).continue, true);
  const third = advanceGoalRound(core, { progressed: false });
  assert.equal(third.continue, false);
  assert.equal(third.reason, 'stale');
  const goal = readGoal(core);
  assert.equal(goal.status, 'paused');
  assert.equal(goal.staleRounds, 3);
  assert.match(goal.note, /没有实际进展/);
});

test('目标：同时只能有一个进行中的目标；可编辑上限', () => {
  const { core } = stubCore();
  createGoal(core, { objective: 'A' });
  assert.throws(() => createGoal(core, { objective: 'B' }), /进行中的目标/);
  const edited = editGoal(core, { objective: 'A2', maxRounds: 3 });
  assert.equal(edited.objective, 'A2');
  assert.equal(edited.maxRounds, 3);
});

test('目标：跑满轮数后停下来，不再续行', () => {
  const { core } = stubCore();
  createGoal(core, { objective: '小目标', maxRounds: 2 });
  assert.equal(advanceGoalRound(core).continue, true);
  const second = advanceGoalRound(core);
  assert.equal(second.continue, false);
  assert.equal(second.goal.rounds, 2);
});

test('对话：目标会自动续行，模型说完成就停', async () => {
  const { core } = stubCore();
  createGoal(core, { objective: '数到三', maxRounds: 5 });
  const prompts = [];
  let round = 0;
  const chatFn = async (options) => {
    prompts.push(options.messages.map((message) => String(message.content || '')).join('\n'));
    round += 1;
    // 第一轮只汇报进度（结束本轮）；续行那轮才宣布完成。
    const calls = round === 2
      ? [{ id: 'c2', name: 'update_goal', arguments: JSON.stringify({ status: 'complete', note: '做完了' }) }]
      : [];
    return {
      text: `第 ${round} 轮`,
      toolCalls: calls,
      raw: calls.length ? { tool_calls: calls.map((call) => ({ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } })) } : null,
    };
  };
  const chat = new ChatService({ core, chatFn, replyDelayMs: 0 });
  // 只留 update_goal，避免真去动设备
  chat.tools = {
    update_goal: {
      description: 'goal',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async run(args) { setGoalStatus(core, args.status, args.note); return { ok: true }; },
    },
  };
  await chat.send({ text: '开始' });
  await new Promise((resolve) => setTimeout(resolve, 2500));
  assert.equal(readGoal(core).status, 'complete');
  assert.ok(prompts.some((text) => text.includes('[目标续行]')), '应该出现续行提示');
});

test('计划模式：开启后提示词出现规划要求，提交计划后自动关闭', async () => {
  const { core } = stubCore();
  core.state.set('chat/planMode', true);
  const seen = [];
  let round = 0;
  const chatFn = async (options) => {
    seen.push(String(options.system || ''));
    round += 1;
    if (round === 1) {
      const args = JSON.stringify({ plan: '1. 读文件 2. 改代码' });
      return {
        text: '',
        toolCalls: [{ id: 'p1', name: 'present_plan', arguments: args }],
        raw: { tool_calls: [{ id: 'p1', type: 'function', function: { name: 'present_plan', arguments: args } }] },
      };
    }
    return { text: '开始执行', toolCalls: [], raw: null };
  };
  const chat = new ChatService({ core, chatFn, replyDelayMs: 0, autoApprove: true });
  chat.tools = {
    present_plan: {
      description: 'plan',
      approval: false,
      parameters: { type: 'object', properties: { plan: { type: 'string' } }, additionalProperties: false },
      async run() {
        core.state.set('chat/planMode', false);
        return { approved: true };
      },
    },
  };
  await chat.send({ text: '帮我改代码' });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.match(seen[0], /计划模式/);
  assert.equal(core.state.get('chat/planMode'), false);
  assert.equal(core.state.get(GOAL_KEY, null), null);
});
