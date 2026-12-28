/**
 * 项目管理服务、多 Agent 分配、置顶排序、助理工具权限与 CLI 认证检测测试。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectService } from '../src/harness/projects.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { WorkerService } from '../src/harness/workers/service.js';
import { workerDefinition, workerDefinitions, workerInstallHint } from '../src/harness/workers/registry.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test-projects', { level: 'silent' });

function createMockCore() {
  const storeMap = new Map();
  const tasks = [];
  const core = {
    deviceId: 'dev_proj',
    appDir: process.cwd(),
    events: { emit() {} },
    kick() {},
    logger: silent,
    settings: { device: { name: '工作站' } },
    state: {
      get: (key, fallback = null) => (storeMap.has(key) ? storeMap.get(key) : fallback),
      set: (key, value) => { storeMap.set(key, value); return { key, value }; },
      remove: (key) => { storeMap.delete(key); },
      keys: (prefix = '') => [...storeMap.keys()].filter((key) => key.startsWith(prefix)),
      models: () => ({ default: { provider: 'openai', model: 'gpt-5' } }),
    },
    sessions: {
      list: () => ({ tasks, allTasks: tasks }),
      createTask: (input) => {
        const t = { id: `task_${tasks.length + 1}`, status: 'idle', createdAt: new Date().toISOString(), ...input };
        tasks.push(t);
        return t;
      },
      createSerialTasks: (inputs) => inputs.map((i) => core.sessions.createTask(i)),
    },
  };
  core.workers = new WorkerService({ core, logger: silent });
  core.projects = new ProjectService({ core, logger: silent });
  return core;
}

test('项目服务：创建、手动置顶排序、多 Agent 分配、移除与删除', () => {
  const core = createMockCore();
  const p1 = core.projects.create({ name: '常规项目', description: '日常维护' });
  const p2 = core.projects.create({ name: '核心重构', description: '长期主线', pinned: true });
  const p3 = core.projects.create({ name: '前端改版' });

  // 置顶项目必须在最前面
  const firstList = core.projects.list();
  assert.equal(firstList[0].id, p2.id);
  assert.equal(firstList[0].pinned, true);

  // 手动置顶 p3 后，p3 成为最新置顶排第一
  core.projects.setPinned(p3.id, true);
  const afterPin = core.projects.list();
  assert.equal(afterPin[0].id, p3.id);

  // 单个项目内分配多个 Agent
  core.projects.assignAgent(p2.id, { worker: 'codex', role: '架构决策' });
  core.projects.assignAgent(p2.id, { worker: 'gemini', role: '前端开发' });
  core.projects.assignAgent(p2.id, { worker: 'deepseek', role: '后端开发' });
  const updated = core.projects.get(p2.id);
  assert.equal(updated.agents.length, 3);
  assert.deepEqual(
    updated.agents.map((a) => `${a.worker}:${a.role}`),
    ['codex:架构决策', 'gemini:前端开发', 'deepseek:后端开发'],
  );

  // 移除其中一个 Agent
  core.projects.removeAgent(p2.id, 'deepseek');
  assert.equal(core.projects.get(p2.id).agents.length, 2);

  // 归档默认不出现在 list，但传 includeArchived 可见
  core.projects.update(p1.id, { status: 'archived' });
  assert.equal(core.projects.list().length, 2);
  assert.equal(core.projects.list({ includeArchived: true }).length, 3);

  // 删除项目
  core.projects.delete(p1.id);
  assert.equal(core.projects.get(p1.id), null);
});

test('助理权限：manage_project 与 spawn_task(projectId) 完整联动', async () => {
  const core = createMockCore();
  const tools = createAssistantTools({ core, sessionId: 'main' });

  const created = await tools.manage_project.run({
    action: 'create',
    name: 'AI 协作平台',
    description: '多 Agent 编排',
    workdir: 'D:\\work\\ai-platform',
    pinned: true,
    worker: 'codex',
    role: '架构师',
  });
  assert.equal(created.ok, true);
  assert.equal(created.project.pinned, true);
  assert.equal(created.project.createdBy, 'assistant');
  assert.equal(created.project.agents.length, 1);

  const assigned = await tools.manage_project.run({
    action: 'assign_agent',
    projectId: created.project.id,
    worker: 'gemini',
    role: '前端开发',
  });
  assert.equal(assigned.project.agents.length, 2);

  // spawn_task 传入 projectId 自动关联会话并继承项目 workdir
  const spawned = await tools.spawn_task.run({
    title: '搭建前端页面',
    objective: '完成项目看板',
    projectId: created.project.id,
  });
  assert.equal(spawned.ok, true);
  assert.equal(spawned.task.workdir, 'D:\\work\\ai-platform');
  const enriched = core.projects.enrich(core.projects.get(created.project.id));
  assert.equal(enriched.sessionIds.includes(spawned.task.id), true);

  // 取消置顶
  const unpinned = await tools.manage_project.run({
    action: 'unpin',
    projectId: created.project.id,
  });
  assert.equal(unpinned.project.pinned, false);
});

test('CLI 注册表：覆盖主流国产与海外 Agent，支持安装提示与登录状态检测', () => {
  const ids = workerDefinitions().map((d) => d.id);
  for (const id of [
    'claude-code', 'codex', 'gemini', 'opencode', 'cursor', 'copilot', 'grok', 'goose', 'amp',
    'qwen', 'kimi', 'minimax', 'deepseek', 'codebuddy', 'glm', 'trae',
    'cline', 'kilocode', 'aider', 'auggie', 'crush', 'droid', 'openhands',
  ]) {
    assert.ok(ids.includes(id), `缺少已知 CLI Agent: ${id}`);
  }

  assert.equal(workerDefinition('tencent').id, 'codebuddy');
  assert.equal(workerDefinition('zhipu').id, 'glm');
  assert.equal(workerDefinition('doubao').id, 'trae');
  assert.ok(workerInstallHint('aider').includes('pip install -U aider-chat'));
  assert.ok(workerInstallHint('codebuddy').includes('npm install -g @tencent-ai/codebuddy-code'));

  const core = createMockCore();
  const notInstalledAuth = core.workers.detectAuth(workerDefinition('codex'), false);
  assert.equal(notInstalledAuth.status, 'not_installed');
  assert.equal(notInstalledAuth.canLogin, false);

  const gatewayAuth = core.workers.detectAuth(workerDefinition('gemini'), true);
  assert.ok(['api_key', 'logged_in', 'gateway'].includes(gatewayAuth.status));
  assert.equal(gatewayAuth.canLogin, true);
});
