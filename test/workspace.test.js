import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';

const silent = createLogger('test', { level: 'silent' });

test('默认工作区跟随软件目录，不跟随数据目录', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-home-'));
  const appDir = mkdtempSync(join(tmpdir(), 'n0ts-app-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
    rmSync(appDir, { recursive: true, force: true });
  });
  server = await startHarness({
    home,
    appDir,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '测试机' },
  });
  const task = server.core.sessions.createTask({ title: '目录测试', objective: 'x', start: false });
  assert.match(task.workdir, new RegExp(appDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\\\/]+work[\\\\/]+目录测试$'));
  assert.equal(task.workdir.startsWith(home), false);
});

test('任务默认工作区：work/任务名，并且只能在工作区内写文件', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-workspace-'));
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
    title: '沙盒测试任务',
    objective: '验证工作区',
    start: false,
  });
  assert.match(task.workdir, /work[\\/]+沙盒测试任务$/);
  assert.equal(existsSync(task.workdir), true);

  const tools = createAssistantTools({ core, sessionId: task.id, workspace: task.workdir });
  const inside = join(task.workdir, 'inside.txt');
  await tools.write_file.run({ path: inside, content: 'ok' });
  assert.equal(existsSync(inside), true);

  await assert.rejects(
    async () => tools.write_file.run({ path: join(tmpdir(), 'n0ts-outside.txt'), content: 'no' }),
    /工作区/,
  );
  await assert.rejects(
    async () => tools.run.run({ command: 'echo hi', cwd: tmpdir() }),
    /工作区/,
  );
});
