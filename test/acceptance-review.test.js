import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('验收：忽略末尾标点，并允许条件项标记 skipped', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-accept-'));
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
  const task = core.sessions.createTask({
    title: '验收测试',
    objective: '验证验收匹配',
    acceptance: '1) 文件存在；2) 内容正确；3) 若工具不可用需如实说明，不得伪造。',
    start: false,
  });

  core.sessions.submitForReview(task.id, '完成', [
    { item: '文件存在', ok: true, evidence: 'read_file 通过' },
    { item: '内容正确。', ok: true, evidence: '内容一致' },
    { item: '若工具不可用需如实说明，不得伪造', skipped: true, evidence: '本次工具都可用，条件不适用' },
  ]);

  const reviewed = core.sessions.review(task.id, 'accept', '通过');
  assert.equal(reviewed.status, 'done');
  assert.equal(reviewed.acceptanceChecks.length, 3);
});
