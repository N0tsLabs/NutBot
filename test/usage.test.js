import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('用量：按员工和项目拆分，并统计今天', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-usage-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });
  server = await startHarness({
    home,
    appDir: home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '测试机' },
  });
  const core = server.core;
  const task = core.sessions.createTask({
    title: '整理下载文件夹',
    objective: '把文件归类',
    employee: '小勤',
    start: false,
  });
  core.state.set('thread/msg/msg_usage_1', {
    id: 'msg_usage_1',
    role: 'assistant',
    kind: 'text',
    text: '完成',
    sessionId: task.id,
    model: 'deepseek-v4-flash',
    usage: { input: 10, output: 5 },
    at: new Date().toISOString(),
  });
  core.state.set('thread/msg/msg_usage_2', {
    id: 'msg_usage_2',
    role: 'assistant',
    kind: 'text',
    text: '完成',
    sessionId: 'main',
    model: 'deepseek-v4-flash',
    usage: { input: 100, output: 50 },
    at: new Date().toISOString(),
  });
  const response = await fetch(`http://127.0.0.1:${server.port}/api/usage`, {
    headers: { authorization: `Bearer ${core.settings.uiToken}` },
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.input, 110);
  assert.equal(data.output, 55);
  assert.equal(data.today.input, 110);
  const employee = data.byEmployee.find((item) => item.name === '小勤');
  assert.ok(employee);
  assert.equal(employee.total, 15);
  const project = data.byProject.find((item) => item.name === '整理下载文件夹');
  assert.ok(project);
  assert.equal(project.total, 15);
});
