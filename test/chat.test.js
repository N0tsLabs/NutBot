import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = [];
  return {
    entries,
    core: {
      paths: { catalog: join(tmpdir(), `n0ts-chat-catalog-${Date.now()}.json`) },
      logger: silent,
      events: new EventEmitter(),
      deviceId: 'dev_test',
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
      },
      kick() {},
    },
  };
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
