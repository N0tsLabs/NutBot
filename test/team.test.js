import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryService } from '../src/memory/service.js';
import { HarnessState } from '../src/harness/state.js';
import { TeamService, GENERAL_EMPLOYEE_ID } from '../src/harness/team.js';
import { resolveModelCandidates } from '../src/harness/models.js';
import { SessionService } from '../src/harness/session-service.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { EventEmitter } from 'node:events';
import { createLocalSettings } from '../src/core/config.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function makeTeam() {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-team-'));
  const settings = createLocalSettings({ deviceName: '测试机' });
  const memory = new MemoryService({
    paths: { oplog: join(home, 'ops.jsonl'), snapshot: join(home, 'snap.json') },
    deviceId: settings.device.id,
    logger: silent,
  }).open();
  const state = new HarnessState({ memory, settings, logger: silent });
  state.ensure();
  state.setModels({
    default: { provider: 'fakeA', model: 'a-default' },
    providers: {
      fakeA: { apiKey: 'ka', kind: 'openai', baseURL: 'https://a.example/v1', models: [{ id: 'a-default' }, { id: 'a-small' }] },
      fakeB: { apiKey: 'kb', kind: 'openai', baseURL: 'https://b.example/v1', models: [{ id: 'b-default' }] },
    },
  });
  const core = {
    state,
    paths: { catalog: join(home, 'catalog.json') },
    logger: silent,
    audit: { append() {} },
    kick() {},
    sessions: null,
    settings,
  };
  const team = new TeamService({ core, logger: silent });
  team.ensure();
  core.team = team;
  return { home, core, team, state };
}

test('团队：默认内置通用执行，重复 ensure 不重复创建', (t) => {
  const { home, team } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const general = team.general();
  assert.equal(general.id, GENERAL_EMPLOYEE_ID);
  assert.equal(general.name, '通用执行');
  assert.equal(general.builtin, true);
  team.ensure();
  assert.equal(team.list().filter((employee) => employee.id === GENERAL_EMPLOYEE_ID).length, 1);
});

test('团队：从模板创建员工，可按名字/岗位解析，并保留模型绑定', (t) => {
  const { home, team } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const employee = team.create({
    preset: 'designer',
    name: '小美',
    model: { provider: 'fakeA', model: 'a-small', label: 'A Small' },
  });
  assert.equal(employee.role, 'UI 设计师');
  assert.equal(employee.builtin, false);
  assert.equal(team.resolve('小美').id, employee.id);
  assert.equal(team.resolve('UI 设计师').id, employee.id);
  assert.equal(team.modelFor(employee).model, 'a-small');
  assert.equal(team.modelFor(team.general()).model, 'a-default', '通用执行跟随默认模型');
});

test('团队：显式清空模型和工具，不会被旧值悄悄覆盖', (t) => {
  const { home, team } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const employee = team.create({
    preset: 'designer',
    name: '小美',
    model: { provider: 'fakeA', model: 'a-small' },
  });
  const cleared = team.update(employee.id, { model: null, tools: null });
  assert.equal(cleared.model, null);
  assert.equal(cleared.tools, null);
});

test('团队：工具白名单收口，但任务收尾工具始终保留', (t) => {
  const { home, team } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const employee = team.create({ preset: 'designer', name: '小美' });
  const tools = {
    read_file: {}, write_file: {}, run: {}, browser: {}, finish_task: {}, report_progress: {},
    mcp_demo_search: {},
  };
  const filtered = team.filterTools(tools, employee);
  assert.ok(filtered.read_file);
  assert.ok(filtered.write_file);
  assert.ok(filtered.browser);
  assert.equal(filtered.run, undefined, '设计岗位默认不能跑命令');
  assert.ok(filtered.finish_task, '验收工具始终保留');
  assert.ok(filtered.report_progress, '进度工具始终保留');
  assert.equal(filtered.mcp_demo_search, undefined, 'MCP 默认被白名单收口');
});

test('团队：内置员工不能删除，也不能停用；自定义员工无任务时可删除', (t) => {
  const { home, team } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  assert.throws(() => team.remove(GENERAL_EMPLOYEE_ID), /内置员工不能删除/);
  const general = team.update(GENERAL_EMPLOYEE_ID, { enabled: false });
  assert.equal(general.enabled, true, '通用执行必须保持启用');
  const employee = team.create({ preset: 'frontend', name: '小王' });
  assert.deepEqual(team.remove(employee.id), { ok: true, id: employee.id });
  assert.equal(team.get(employee.id), null);
});

test('模型候选：员工绑定 + fallback=none 只用自己的模型', async (t) => {
  const { home, core } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const list = await resolveModelCandidates(core, {
    binding: { provider: 'fakeA', model: 'a-small', label: 'A Small' },
    fallback: 'none',
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].providerId, 'fakeA');
  assert.equal(list[0].model, 'a-small');
});

test('模型候选：员工绑定 + same-provider 只加同供应商模型', async (t) => {
  const { home, core } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const list = await resolveModelCandidates(core, {
    binding: { provider: 'fakeA', model: 'a-small' },
    fallback: 'same-provider',
  });
  assert.ok(list.length >= 2);
  assert.ok(list.every((item) => item.providerId === 'fakeA'));
  assert.ok(!list.some((item) => item.model === 'a-small' && list.indexOf(item) > 0));
});

test('任务创建：按员工解析并写入 employeeId / model 快照', (t) => {
  const { home, core, team } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const employee = team.create({
    preset: 'designer',
    name: '小美',
    model: { provider: 'fakeA', model: 'a-small', label: 'A Small' },
  });
  core.events = new EventEmitter();
  core.appDir = home;
  const sessions = new SessionService({
    core,
    logger: silent,
    createChat: () => ({ active: false }),
  });
  core.sessions = sessions;
  const session = sessions.createTask({
    title: '首页改版',
    objective: '出一版视觉',
    employee: '小美',
    start: false,
  });
  assert.equal(session.employeeId, employee.id);
  assert.equal(session.employeeName, '小美');
  assert.equal(session.roleName, 'UI 设计师');
  assert.equal(session.model, 'fakeA/a-small');
  assert.equal(session.modelLabel, 'A Small');
});

test('任务改派：更新员工与模型快照，运行中拒绝改派', (t) => {
  const { home, core, team } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const designer = team.create({ preset: 'designer', name: '小美' });
  const frontend = team.create({
    preset: 'frontend',
    name: '小王',
    model: { provider: 'fakeB', model: 'b-default', label: 'B Default' },
  });
  core.events = new EventEmitter();
  core.appDir = home;
  const sessions = new SessionService({
    core,
    logger: silent,
    createChat: () => ({ active: false }),
  });
  core.sessions = sessions;
  const task = sessions.createTask({ title: '改派测试', objective: '验证改派', employee: '小美', start: false });
  sessions.touch(task.id, { status: 'review' });
  const next = sessions.reassign(task.id, '小王');
  assert.equal(next.employeeId, frontend.id);
  assert.equal(next.employeeName, '小王');
  assert.equal(next.roleName, '前端工程师');
  assert.equal(next.model, 'fakeB/b-default');
  assert.equal(next.modelLabel, 'B Default');
  assert.equal(next.status, 'idle');
  sessions.touch(task.id, { status: 'running' });
  assert.throws(() => sessions.reassign(task.id, designer.id), /先停止/);
});

test('协调者工具：list_team 能看员工，manage_team 能招聘和改模型', async (t) => {
  const { home, core } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const tools = createAssistantTools({ core });
  const listed = await tools.list_team.run();
  assert.ok(listed.employees.some((employee) => employee.id === GENERAL_EMPLOYEE_ID));
  const created = await tools.manage_team.run({
    action: 'create',
    preset: 'researcher',
    name: '小研',
    provider: 'fakeB',
    model: 'b-default',
    modelLabel: 'B Default',
  });
  assert.equal(created.employee.name, '小研');
  assert.equal(created.employee.role, '调研员');
  assert.equal(created.employee.modelLabel, 'B Default');
  const updated = await tools.manage_team.run({
    action: 'update',
    id: '小研',
    provider: 'fakeA',
    model: 'a-small',
  });
  assert.equal(updated.employee.model.provider, 'fakeA');
  assert.equal(updated.employee.model.model, 'a-small');
});

test('员工提示词：包含岗位、适用场景和岗位要求，不冒充另一个人', (t) => {
  const { home, team } = makeTeam();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const employee = team.create({
    preset: 'reviewer',
    name: '老张',
    instructions: '只做验收，不改代码。',
  });
  const prompt = team.prompt(employee);
  assert.match(prompt, /当前岗位：审查员（老张）/);
  assert.match(prompt, /只做验收，不改代码/);
  assert.match(prompt, /不要声称自己是另一个人/);
});
