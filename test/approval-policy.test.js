import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('审批策略：任务工作区内自动，工作区外/跨设备/配置变更需要批准', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-approval-'));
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
    init: { name: '坚果', deviceName: '测试机' },
  });
  const core = server.core;
  const task = core.sessions.createTask({ title: '审批测试', objective: 'x', start: false });
  const tools = createAssistantTools({ core, sessionId: task.id, workspace: task.workdir });
  const inside = join(task.workdir, 'a.txt');
  const outside = join(tmpdir(), 'n0ts-outside-approval.txt');

  assert.equal(tools.write_file.approval({ path: inside }), false);
  assert.equal(tools.write_file.approval({ path: outside }), true);
  assert.equal(tools.edit_file.approval({ path: inside }), false);
  assert.equal(tools.run.approval({ command: 'echo hi', cwd: task.workdir }), false);
  assert.equal(tools.run.approval({ command: 'echo hi', cwd: tmpdir() }), true);
  assert.equal(tools.write_file.approval({ device: '另一台设备', path: inside }), true);
  assert.equal(tools.manage_schedule.approval({ action: 'list' }), false);
  assert.equal(tools.manage_schedule.approval({ action: 'create' }), true);
  assert.equal(tools.phone_tap.approval(), true);

  const mainTools = createAssistantTools({ core, sessionId: 'main', workspace: '' });
  assert.equal(mainTools.write_file.approval({ path: inside }), true);
  assert.equal(mainTools.run.approval({ command: 'echo hi' }), true);

  // 工作区里的目录联接指向外部时，路径按真实落点判断，不能被当成「工作区内」。
  const outsideDir = mkdtempSync(join(tmpdir(), 'n0ts-approval-outside-'));
  const link = join(task.workdir, 'escape');
  try {
    symlinkSync(outsideDir, link, 'junction');
    assert.equal(tools.write_file.approval({ path: join(link, 'a.txt') }), true);
    assert.equal(tools.edit_file.approval({ path: join(link, 'a.txt') }), true);
  } catch (err) {
    // 没有创建链接的权限时跳过（Windows 受限账户）。
    if (err.code !== 'EPERM' && err.code !== 'EACCES') throw err;
  } finally {
    rmSync(link, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  }
});
