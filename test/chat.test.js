import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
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
        providers: { fake: { apiKey: 'sk-fake', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
      }),
      memory: {
        list: () => entries.map((entry) => ({ value: entry.value })),
      },
      set: (key, value) => entries.push({ key, value }),
      personaPrompt: () => '你是测试助手。',
      identity: () => ({ userName: '测试用户' }),
      policy: () => ({}),
    },
    audit: { append() {} },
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
  let approvalId = null;
  core.events.on('chat.event', (event) => {
    if (event.type === 'approval') approvalId = event.id;
  });

  await service.send({ text: '帮我写个文件' });
  assert.ok(await waitFor(() => approvalId !== null));
  assert.equal(service.approve(approvalId, true), true);
  assert.ok(await waitFor(() => entries.some((entry) => entry.value?.role === 'assistant')));
  assert.ok(entries.some((entry) => entry.value?.role === 'tool' && entry.value.ok));
});

test('对话：拒绝批准后不执行写入', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-chat-'));
  const target = join(dir, 'denied.txt');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const { core, entries } = stubCore();
  let calls = 0;
  const chatFn = async () => {
    calls += 1;
    if (calls === 1) {
      const args = JSON.stringify({ path: target, content: 'no' });
      return {
        text: '',
        toolCalls: [{ id: 'call_1', name: 'write_file', arguments: args }],
        raw: { tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'write_file', arguments: args } }] },
      };
    }
    return { text: '好，不写了。', toolCalls: [], raw: null };
  };

  const service = new ChatService({ core, chatFn });
  let approvalId = null;
  core.events.on('chat.event', (event) => {
    if (event.type === 'approval') approvalId = event.id;
  });
  await service.send({ text: '写文件' });
  assert.ok(await waitFor(() => approvalId !== null));
  service.approve(approvalId, false);
  assert.ok(await waitFor(() => entries.some((entry) => entry.value?.role === 'assistant')));
  const tool = entries.map((entry) => entry.value).find((message) => message?.role === 'tool');
  assert.equal(tool.ok, false);
  assert.match(tool.result.error, /拒绝/);
  assert.ok(!entries.some((entry) => entry.value?.role === 'assistant' && /写好了/.test(entry.value.text)));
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
