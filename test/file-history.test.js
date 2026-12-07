import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('文件历史：写入/编辑前保存快照，可以看 diff 并恢复', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-history-'));
  const workspace = mkdtempSync(join(tmpdir(), 'n0ts-history-work-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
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
  const file = join(workspace, 'note.txt');
  writeFileSync(file, '第一版\n', 'utf8');

  const first = await core.deviceTools.write_file.run({
    path: file,
    content: '第二版\n第二行\n',
  }, { approved: true, sessionId: 'main', runId: 'run_1' });
  assert.ok(first.historyId);
  assert.equal(readFileSync(file, 'utf8'), '第二版\n第二行\n');

  const second = await core.deviceTools.edit_file.run({
    path: file,
    oldString: '第二行',
    newString: '第三行',
  }, { approved: true, sessionId: 'main', runId: 'run_2' });
  assert.ok(second.historyId);

  const items = core.fileHistory.list({ path: file, limit: 10 });
  assert.equal(items.length, 2);
  assert.equal(items[0].tool, 'edit_file');
  assert.equal(items[1].tool, 'write_file');

  const diff = await core.fileHistory.diff(items[1].id);
  assert.match(diff.before, /第一版/);
  assert.match(diff.after, /第二版/);

  await core.fileHistory.restore(items[1].id, { force: true });
  assert.equal(readFileSync(file, 'utf8'), '第一版\n');

  // 索引落盘是密文，不应包含明文内容。
  const raw = readFileSync(core.paths.fileHistory, 'utf8');
  assert.equal(raw.includes('第一版'), false);
});

test('文件历史：新建文件恢复时删除文件', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-history-new-'));
  const workspace = mkdtempSync(join(tmpdir(), 'n0ts-history-new-work-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  });
  server = await startHarness({
    home,
    appDir: home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '测试机' },
  });
  const file = join(workspace, 'created.txt');
  const result = await server.core.deviceTools.write_file.run({
    path: file,
    content: '新建',
  }, { approved: true, sessionId: 'main' });
  assert.ok(existsSync(file));
  await server.core.fileHistory.restore(result.historyId, { force: true });
  assert.equal(existsSync(file), false);
});
