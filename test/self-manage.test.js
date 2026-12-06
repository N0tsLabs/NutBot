/**
 * Harness 的自我管理能力：模型能给自己建技能、排定时任务、接 MCP。
 * 用真实内核（临时目录）验证「说一句就能做到」，而不是只读配置。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { toolSchemas } from '../src/harness/tools.js';

const silent = createLogger('test', { level: 'silent' });

const FAKE_MCP = `
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  const lines = buffer.split(/\\r?\\n/);
  buffer = lines.pop() || '';
  for (const line of lines) {
    if (!line.trim()) continue;
    let message;
    try { message = JSON.parse(line); } catch { continue; }
    if (message.id === undefined) continue;
    let result = {};
    if (message.method === 'initialize') result = { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'fake', version: '1' } };
    else if (message.method === 'tools/list') result = { tools: [{ name: 'echo', description: 'echo', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }] };
    else if (message.method === 'tools/call') result = { content: [{ type: 'text', text: 'ok' }] };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\\n');
  }
});
`;

test('自我管理：技能 / 定时任务 / MCP 都能由工具直接创建', { timeout: 90_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-self-'));
  const mcpDir = mkdtempSync(join(tmpdir(), 'n0ts-self-mcp-'));
  const mcpScript = join(mcpDir, 'server.mjs');
  writeFileSync(mcpScript, FAKE_MCP, 'utf8');

  let server = null;
  const removeDir = async (dir) => {
    // Windows 上 MCP 子进程刚被 kill 时，目录句柄可能还没释放；重试几次再放弃。
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        rmSync(dir, { recursive: true, force: true });
        return;
      } catch (err) {
        if (attempt === 19) throw err;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  };
  t.after(async () => {
    await server?.close();
    await removeDir(home);
    await removeDir(mcpDir);
  });

  server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '测试机' },
  });
  const core = server.core;
  const tools = createAssistantTools({ core });

  // 三个工具都要出现在 schema 里，模型才可能调用
  const schemaNames = toolSchemas(tools).map((item) => item.name);
  for (const name of ['manage_skills', 'manage_schedule', 'manage_mcp']) {
    assert.ok(schemaNames.includes(name), `缺少工具 ${name}`);
  }

  /* ----------------------------- 技能 ----------------------------- */
  const saved = await tools.manage_skills.run({
    action: 'save',
    name: 'weekly-report',
    description: '每周汇总工作记录',
    body: '1. 读本周 journal；2. 汇总成 5 条；3. 写到桌面',
  });
  assert.equal(saved.ok, true);
  assert.ok(core.state.skill('weekly-report'));
  assert.equal(core.state.skills().length, 1);

  const listed = await tools.manage_skills.run({ action: 'list' });
  assert.deepEqual(listed.skills.map((item) => item.name), ['weekly-report']);

  await tools.manage_skills.run({ action: 'remove', name: 'weekly-report' });
  assert.equal(core.state.skill('weekly-report'), null);

  /* ---------------------------- 定时任务 ---------------------------- */
  const created = await tools.manage_schedule.run({
    action: 'create',
    name: '每天九点提醒',
    cron: '0 9 * * *',
    executor: 'shell',
    command: 'echo morning',
  });
  assert.equal(created.ok, true);
  assert.equal(created.schedule.deviceName, '测试机');
  const schedules = await tools.manage_schedule.run({ action: 'list' });
  // 新 Harness 会自动带一条「主动聊天」定时任务，这里只断言用户新建的那条。
  const userSchedules = schedules.schedules.filter((schedule) => schedule.executor !== 'proactive');
  assert.equal(userSchedules.length, 1);
  assert.equal(userSchedules[0].cron, '0 9 * * *');

  const ran = await tools.manage_schedule.run({ action: 'run', id: created.schedule.id });
  assert.ok(ran.taskId);
  assert.ok(core.tasks.get(ran.taskId));

  await assert.rejects(
    () => tools.manage_schedule.run({ action: 'create', name: '坏 cron', cron: 'not-a-cron', executor: 'shell', command: 'echo x' }),
    /cron/i,
  );

  await tools.manage_schedule.run({ action: 'remove', id: created.schedule.id });
  assert.equal(core.state.schedules().filter((schedule) => schedule.executor !== 'proactive').length, 0);

  /* ------------------------------ MCP ------------------------------ */
  const added = await tools.manage_mcp.run({
    action: 'add',
    name: 'fake',
    transport: 'stdio',
    command: process.execPath,
    args: [mcpScript],
    description: '测试用',
  });
  assert.equal(added.ok, true);
  assert.equal(added.tools, 1, '新增 MCP 后应该已经连上并列出工具');
  assert.ok(core.state.mcp('fake'));

  const status = await tools.manage_mcp.run({ action: 'list' });
  const fake = status.servers.find((server) => server.name === 'fake');
  assert.ok(fake, '列表里应该有刚添加的 fake MCP');
  assert.equal(fake.connected, true);
  assert.ok(core.mcp.asTools().mcp_fake_echo, 'MCP 工具应合并进对话工具表');

  await tools.manage_mcp.run({ action: 'remove', name: 'fake' });
  assert.equal(core.state.mcp('fake'), null);
  assert.deepEqual(core.mcp.asTools(), {});
});
