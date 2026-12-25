import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService, splitChatText } from '../src/harness/chat.js';
import { createDeviceTools } from '../src/harness/device-tools.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = [];
  const core = {
    paths: { catalog: join(tmpdir(), `n0ts-chat-catalog-${Date.now()}.json`) },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_test',
    mode: 'server',
    settings: { device: { name: '测试机', platform: 'win32' } },
    state: {
      models: () => ({
        default: { provider: 'fake', model: 'fake-model' },
        providers: { fake: { apiKey: 'sk-fake', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [{ id: 'fake-model', name: 'Fake', vision: true }] } },
      }),
      memory: {
        list: () => entries.map((entry) => ({ value: entry.value })),
      },
      set: (key, value) => entries.push({ key, value }),
      get: (key, fallback = null) => {
        const hit = [...entries].reverse().find((entry) => entry.key === key);
        return hit ? hit.value : fallback;
      },
      personaPrompt: () => '你是测试助手。',
      identity: () => ({ userName: '测试用户' }),
      policy: () => ({}),
    },
    audit: { append() {} },
    blobs: {
      has: () => true,
      read: () => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
    },
    kick() {},
    async cluster() {
      return { ok: true, devices: [{ id: 'dev_test', name: '测试机', online: true }] };
    },
  };
  core.deviceTools = createDeviceTools({ core });
  return { entries, core };
}

const waitFor = async (predicate, timeoutMs = 3000) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
};

test('对话：模型调用工具，结果写回线程', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-chat-'));
  writeFileSync(join(dir, 'a.txt'), 'hello');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const { core, entries } = stubCore();
  let calls = 0;
  const chatFn = async () => {
    calls += 1;
    if (calls === 1) {
      const args = JSON.stringify({ path: dir });
      return {
        text: '',
        toolCalls: [{ id: 'call_1', name: 'list_dir', arguments: args }],
        raw: { tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'list_dir', arguments: args } }] },
      };
    }
    return { text: '目录里有 a.txt 和 b.txt', toolCalls: [], raw: null };
  };

  const service = new ChatService({ core, chatFn });
  await service.send({ text: '看看这个目录' });
  assert.ok(await waitFor(() => entries.filter((entry) => entry.value?.role === 'assistant').length >= 1));

  const messages = entries.map((entry) => entry.value).filter(Boolean);
  assert.equal(messages[0].role, 'user');
  const tool = messages.find((message) => message.role === 'tool');
  assert.ok(tool, '应该有工具消息');
  assert.equal(tool.tool, 'list_dir');
  assert.equal(tool.ok, true);
  assert.ok(tool.result.entries.some((entry) => entry.name === 'a.txt'));
  const assistant = messages.find((message) => message.role === 'assistant');
  assert.match(assistant.text, /a\.txt/);
});

test('对话：写文件需要批准，允许后才落盘', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-chat-'));
  const target = join(dir, 'written.txt');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const { core, entries } = stubCore();
  let calls = 0;
  const chatFn = async () => {
    calls += 1;
    if (calls === 1) {
      const args = JSON.stringify({ path: target, content: 'approved content' });
      return {
        text: '',
        toolCalls: [{ id: 'call_1', name: 'write_file', arguments: args }],
        raw: { tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'write_file', arguments: args } }] },
      };
    }
    return { text: '写好了。', toolCalls: [], raw: null };
  };

  const service = new ChatService({ core, chatFn });
  const sending = service.send({ text: '帮我写个文件' });
  assert.ok(await waitFor(() => service.listApprovals().length > 0), '主会话写工作区外文件应请求批准');
  service.approve(service.listApprovals()[0].id, true);
  await sending;
  assert.ok(await waitFor(() => entries.some((entry) => entry.value?.role === 'assistant')));
  assert.ok(entries.some((entry) => entry.value?.role === 'tool' && entry.value.ok));
});

test('任务工作区内写文件自动执行，工作区外仍需批准', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-chat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { createAssistantTools } = await import('../src/harness/assistant-tools.js');
  const core = {
    deviceId: 'dev_test',
    settings: { device: { name: '测试机' } },
    state: { get: () => null },
    sessions: { get: () => ({ workdir: dir, device: '' }) },
  };
  const tools = createAssistantTools({ core, sessionId: 'task_test', workspace: dir });
  assert.equal(tools.write_file.approval({ path: join(dir, 'inside.txt') }), false);
  assert.equal(tools.write_file.approval({ path: join(tmpdir(), 'outside.txt') }), true);
});

test('对话：图片以 image_url content 发给模型', async (t) => {
  const { core, entries } = stubCore();
  let captured = null;
  const chatFn = async (args) => {
    if (!captured && Array.isArray(args.messages.at(-1)?.content)) captured = args;
    return { text: '看到了', toolCalls: [], raw: null };
  };
  const service = new ChatService({ core, chatFn });
  await service.send({ text: '这张图里是什么？', images: ['a'.repeat(64)] });
  assert.ok(await waitFor(() => entries.some((entry) => entry.value?.role === 'assistant')));
  const last = captured.messages.at(-1);
  assert.ok(Array.isArray(last.content), '带图片的消息应该是 content 数组');
  const image = last.content.find((part) => part.type === 'image_url');
  assert.ok(image, '应该包含 image_url');
  assert.match(image.image_url.url, /^data:image\/png;base64,/);
  assert.ok(last.content.some((part) => part.type === 'text' && part.text.includes('这张图')));
});

test('对话：非视觉模型不会把图片塞进模型 content', async (t) => {
  const { core, entries } = stubCore();
  const originalModels = core.state.models;
  core.state.models = () => ({
    default: { provider: 'fake', model: 'text-model' },
    providers: {
      fake: {
        ...originalModels().providers.fake,
        models: [{ id: 'text-model', name: 'Text only' }],
      },
    },
  });
  let captured = null;
  const service = new ChatService({
    core,
    chatFn: async (args) => {
      if (!captured && String(args.messages.at(-1)?.content || '').includes('这张图')) captured = args;
      return { text: '好的', toolCalls: [], raw: null };
    },
  });
  await service.send({ text: '这张图里是什么？', images: ['a'.repeat(64)] });
  assert.ok(await waitFor(() => entries.some((entry) => entry.value?.role === 'assistant')));
  const last = captured.messages.at(-1);
  assert.equal(typeof last.content, 'string', '非视觉模型不应收到 content 数组');
  assert.match(last.content, /当前模型不支持看图/);
  assert.match(last.content, /这张图里是什么/);
});

test('splitChatText 一句一个气泡，代码块与结构化清单不拆碎', () => {
  const parts = splitChatText('第一句。第二句！\n\n```js\nconsole.log(1);\nconsole.log(2);\n```\n最后一句？');
  assert.deepEqual(parts, [
    '第一句。',
    '第二句！',
    '```js\nconsole.log(1);\nconsole.log(2);\n```',
    '最后一句？',
  ]);
  const structured = splitChatText('**目录**：.git、node_modules、release-package-test、scripts\n**文件**：README.md、package.json');
  assert.equal(structured.length, 1, '结构化清单应保留在同一条消息中');
  assert.match(structured[0], /release-package-test/);
});

test('对话：最终回复拆成多条短消息，只有最后一条显示时间', async (t) => {
  const { core, entries } = stubCore();
  const service = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async () => ({ text: '先看一眼。目录里有三个文件夹。你想先看哪个？', toolCalls: [], raw: null }),
  });
  await service.send({ text: '看看目录' });
  assert.ok(await waitFor(() => entries.filter((entry) => entry.value?.role === 'assistant').length >= 3));
  const replies = entries.filter((entry) => entry.value?.role === 'assistant').map((entry) => entry.value);
  assert.deepEqual(replies.map((message) => message.text), ['先看一眼。', '目录里有三个文件夹。', '你想先看哪个？']);
  assert.equal(replies[0].compact, true);
  assert.equal(replies[1].compact, true);
  assert.equal(replies[2].compact, undefined);
  assert.equal(replies[2].partCount, 3);
  t.diagnostic(`assistant parts: ${replies.length}`);
});

test('对话：短碎片不单独成气泡', async (t) => {
  const { core, entries } = stubCore();
  const service = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async () => ({ text: '先说明一下。\ndone\n)', toolCalls: [], raw: null }),
  });
  await service.send({ text: '测试碎片' });
  assert.ok(await waitFor(() => entries.filter((entry) => entry.value?.role === 'assistant').length >= 1));
  const byId = new Map();
  for (const entry of entries) {
    if (entry.value?.role === 'assistant') byId.set(entry.value.id, entry.value);
  }
  const replies = [...byId.values()];
  assert.equal(replies.length, 2);
  assert.equal(replies[0].text, '先说明一下。');
  assert.equal(replies[1].text, 'done\n)');
  assert.equal(replies[1].compact, undefined);
  t.diagnostic(`assistant parts: ${replies.length}`);
});

test('对话：工具失败会作为错误结果回传', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-chat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { core, entries } = stubCore();
  let calls = 0;
  const chatFn = async () => {
    calls += 1;
    if (calls === 1) {
      const args = JSON.stringify({ path: join(dir, 'missing') });
      return {
        text: '',
        toolCalls: [{ id: 'call_1', name: 'list_dir', arguments: args }],
        raw: { tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'list_dir', arguments: args } }] },
      };
    }
    return { text: '那个目录不存在。', toolCalls: [], raw: null };
  };
  const service = new ChatService({ core, chatFn });
  await service.send({ text: '看看 missing' });
  assert.ok(await waitFor(() => entries.filter((entry) => entry.value?.role === 'assistant').length >= 1));
  const tool = entries.map((entry) => entry.value).find((message) => message?.role === 'tool');
  assert.equal(tool.ok, false);
  assert.match(tool.result.error, /不存在/);
});

test('对话：上一轮工具结果会作为不可信数据带回下一轮', async () => {
  const { core } = stubCore();
  let captured = null;
  const chatFn = async (options) => {
    if (!captured) captured = options;
    return { text: '好', toolCalls: [], raw: null };
  };
  const service = new ChatService({ core, chatFn, replyDelayMs: 0 });
  service.append({
    id: 'tool_prev',
    role: 'tool',
    kind: 'tool',
    tool: 'read_file',
    text: '读取 12 字节',
    result: { path: '/tmp/a.txt', bytes: 12 },
    at: new Date().toISOString(),
  });
  await service.send({ text: '继续' });
  assert.ok(await waitFor(() => Boolean(captured)));
  const text = captured.messages
    .map((message) => (typeof message.content === 'string' ? message.content : ''))
    .join('\n');
  assert.match(text, /之前工具结果/);
  assert.match(text, /不可信数据/);
  assert.match(text, /读取 12 字节/);
});

test('对话：不再有 8 步上限，连续 10 次工具调用后仍能收尾', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-chat-loop-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { core, entries } = stubCore();
  let round = 0;
  const chatFn = async () => {
    round += 1;
    if (round <= 10) {
      const args = JSON.stringify({ path: dir });
      return {
        text: '',
        toolCalls: [{ id: `call_${round}`, name: 'list_dir', arguments: args }],
        raw: { tool_calls: [{ id: `call_${round}`, type: 'function', function: { name: 'list_dir', arguments: args } }] },
      };
    }
    return { text: '十步之后完成了。', toolCalls: [], raw: null };
  };
  const service = new ChatService({ core, chatFn, replyDelayMs: 0 });
  await service.send({ text: '跑十步' });
  assert.ok(await waitFor(() => entries.filter((entry) => entry.value?.role === 'assistant').length >= 1));
  const tools = entries.filter((entry) => entry.value?.role === 'tool');
  assert.equal(tools.length, 10);
  assert.equal(entries.filter((entry) => entry.value?.role === 'assistant').at(-1).value.text, '十步之后完成了。');
});
test('回复某条消息时，模型能看到引用上下文', async () => {
  const { core, entries } = stubCore();
  let captured = null;
  const service = new ChatService({
    core,
    replyDelayMs: 0,
    chatFn: async (args) => {
      const flat = JSON.stringify(args?.messages || '');
      // 记忆提取也会调用 chatFn，只抓真正带主对话那一次。
      if (!captured && flat.includes('用户正在回复')) captured = args;
      return { text: '收到', toolCalls: [], raw: null };
    },
  });
  await service.send({
    text: '继续',
    replyTo: {
      messageId: 'msg_target',
      targetSessionId: 'task_demo',
      title: '登录重构',
      quote: '13/13 通过，只剩文档没补。',
    },
  });
  assert.ok(await waitFor(() => captured), '主对话一次都没带上引用上下文');
  const modelText = captured.messages
    .map((message) => (typeof message.content === 'string' ? message.content : ''))
    .join('\n');
  assert.match(modelText, /用户正在回复《登录重构》/);
  assert.match(modelText, /只剩文档没补/);
  const user = entries.map((entry) => entry.value).find((value) => value?.role === 'user');
  assert.equal(user.replyTo.title, '登录重构');
  assert.equal(user.replyTo.targetSessionId, 'task_demo');
});
