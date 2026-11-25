/**
 * 让任务会话真正能改代码的工具：分页读、精确编辑、搜索、计划、项目约定。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { maybeCompact } from '../src/harness/compaction.js';
import { createLocalTools } from '../src/harness/tools.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore(entries = new Map()) {
  return {
    paths: { catalog: join(tmpdir(), `n0ts-agent-${Date.now()}.json`), uploadsDir: join(tmpdir(), 'n0ts-agent') },
    home: tmpdir(),
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_agent',
    harnessId: 'hs_agent',
    mode: 'peer',
    settings: { device: { name: '测试机', platform: 'win32' }, key: 'k' },
    audit: { append() {} },
    kick() {},
    blobs: { has: () => true, read: () => Buffer.from('') },
    deviceTools: {},
    cluster: async () => ({ devices: [] }),
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
      skills: () => [],
      skill: () => null,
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
}

test('read_file：按行分页，给出下一页位置', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-read-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'a.txt');
  writeFileSync(file, 'one\ntwo\nthree\nfour\n', 'utf8');
  const tools = createLocalTools({});

  const page = await tools.read_file.run({ path: file, offset: 2, limit: 2 });
  assert.equal(page.text, 'two\nthree');
  assert.equal(page.offset, 2);
  assert.equal(page.next, 4);
  assert.equal(page.totalLines, 5);
});

test('edit_file：精确替换、重复报错、replaceAll', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-edit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'a.ts');
  writeFileSync(file, 'const a = 1;\nconst b = 2;\nconst b2 = 2;\n', 'utf8');
  const tools = createLocalTools({});

  const once = await tools.edit_file.run({
    path: file,
    oldString: 'const a = 1;',
    newString: 'const a = 10;',
  });
  assert.equal(once.replacements, 1);
  assert.match(await tools.read_file.run({ path: file }).then((result) => result.text), /const a = 10;/);

  await assert.rejects(
    () => tools.edit_file.run({ path: file, oldString: '= 2;', newString: '= 3;' }),
    /出现 2 次/,
  );
  const all = await tools.edit_file.run({
    path: file,
    oldString: '= 2;',
    newString: '= 3;',
    replaceAll: true,
  });
  assert.equal(all.replacements, 2);
  await assert.rejects(
    () => tools.edit_file.run({ path: file, oldString: 'not-there', newString: 'x' }),
    /找不到 oldString/,
  );
});

test('grep / glob：定位代码位置和文件', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-search-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'a.ts'), 'export function target() {\n  return 1;\n}\n', 'utf8');
  writeFileSync(join(dir, 'b.js'), 'const target = 2;\n', 'utf8');
  const tools = createLocalTools({});

  const grep = await tools.grep.run({ pattern: 'target', path: dir, include: '*.ts' });
  assert.equal(grep.matches.length, 1);
  assert.equal(grep.matches[0].line, 1);

  const glob = await tools.glob.run({ pattern: '**/*.ts', path: dir });
  assert.ok(glob.files.some((item) => item.relative === 'a.ts'));
  assert.ok(!glob.files.some((item) => item.relative === 'b.js'));
});

test('任务工作区：edit_file 不能改到工作区外', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-edit-workspace-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const inside = join(dir, 'inside.txt');
  writeFileSync(inside, 'a', 'utf8');
  const core = stubCore();
  core.deviceTools = createLocalTools({ core });
  const tools = createAssistantTools({ core, sessionId: 'task_x', workspace: dir });

  const changed = await tools.edit_file.run({ path: inside, oldString: 'a', newString: 'b' });
  assert.equal(changed.replacements, 1);

  const outside = join(tmpdir(), `n0ts-outside-${Date.now()}.txt`);
  writeFileSync(outside, 'a', 'utf8');
  t.after(() => rmSync(outside, { force: true }));
  await assert.rejects(
    async () => tools.edit_file.run({ path: outside, oldString: 'a', newString: 'b' }),
    /工作区/,
  );
});

test('todo_write：保存计划并出现在下一轮系统提示里', async () => {
  const entries = new Map();
  const core = stubCore(entries);
  const chat = new ChatService({ core, sessionId: 'task_todo', chatFn: async () => ({ text: '' }) });
  const tools = createAssistantTools({ core, sessionId: 'task_todo', workspace: '' });
  const result = await tools.todo_write.run({
    todos: [
      { content: '读现有代码', status: 'completed' },
      { content: '实现改动', status: 'in_progress' },
    ],
  });
  assert.equal(result.ok, true);
  assert.match(chat.todoPrompt(), /\[x\] 读现有代码/);
  assert.match(chat.todoPrompt(), /\[>\] 实现改动/);
});

test('AGENTS.md：任务会话自动带项目约定', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-agents-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'AGENTS.md'), '必须运行 npm test。\n不要改 package.json。\n', 'utf8');
  const entries = new Map();
  const core = stubCore(entries);
  core.sessions = { get: () => ({ id: 'task_agents', workdir: dir }) };
  const chat = new ChatService({ core, sessionId: 'task_agents', chatFn: async () => ({ text: '' }) });
  const text = chat.projectInstructions();
  assert.match(text, /必须运行 npm test/);
  assert.match(text, /不要改 package.json/);
});

test('压缩：摘要提示要求保留目标、下一步和文件路径', async () => {
  const core = stubCore();
  let system = '';
  await maybeCompact({
    core,
    chatFn: async (options) => {
      system = options.system;
      return { text: '## 目标\n- 继续改代码' };
    },
    provider: { id: 'fake' },
    apiKey: 'k',
    model: 'fake',
    messages: Array.from({ length: 8 }, (_, index) => ({
      id: `m${index}`,
      role: index % 2 ? 'assistant' : 'user',
      content: `第 ${index} 条 ${'很长的历史。'.repeat(80)}`,
    })),
    threshold: 100,
    keepRecent: 2,
  });
  assert.match(system, /## 下一步/);
  assert.match(system, /## 相关文件/);
  assert.match(system, /## 重要上下文/);
});
