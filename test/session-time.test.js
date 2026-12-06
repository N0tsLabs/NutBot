import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('会话时间：点开只清未读，不刷新 updatedAt；列表用最后一条消息时间', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-time-'));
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
  const task = core.sessions.createTask({ title: '时间测试', objective: 'x', start: false });
  const at = '2026-12-04T10:00:00.000Z';
  core.sessions.chat(task.id).append({
    id: 'msg_time_test',
    role: 'assistant',
    kind: 'text',
    text: '最后一句话',
    at,
  });
  const before = core.sessions.get(task.id);
  core.sessions.markRead(task.id);
  const after = core.sessions.get(task.id);
  assert.equal(after.unread, 0);
  assert.equal(after.updatedAt, before.updatedAt, 'markRead 不应刷新 updatedAt');

  const response = await fetch(`http://127.0.0.1:${server.port}/api/sessions`, {
    headers: { authorization: `Bearer ${core.settings.uiToken}` },
  }).then((res) => res.json());
  const view = response.tasks.find((item) => item.id === task.id);
  assert.equal(view.lastMessageAt, at);
});
