/**
 * 线程：历史分页、清空对话、审批的「本次会话都允许」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatService } from '../src/harness/chat.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function makeCore() {
  const entries = new Map();
  const core = {
    paths: { catalog: join(tmpdir(), 'n0ts-chat-thread-catalog.json') },
    events: new EventEmitter(),
    deviceId: 'dev_thread',
    mode: 'peer',
    logger: silent,
    settings: { device: { name: '测试机', platform: 'win32' }, key: 'k' },
    blobs: { has: () => true, read: () => Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
    audit: { append() {} },
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => {
        entries.set(key, value);
        return { key, value };
      },
      models: () => ({
        default: { provider: 'fake', model: 'fake-model' },
        providers: { fake: { apiKey: 'sk-fake', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
      }),
      personaPrompt: () => '你是测试助手。',
      identity: () => ({ userName: '测试用户' }),
      policy: () => ({}),
      memory: {
        list: ({ prefix = '', limit = 1000 } = {}) =>
          [...entries.entries()]
            .filter(([key]) => key.startsWith(prefix))
            .map(([key, value]) => ({ key, value }))
            .slice(0, limit),
      },
    },
    kick() {},
    async cluster() {
      return { ok: true, devices: [{ id: 'dev_thread', name: '测试机', online: true }] };
    },
  };
  return core;
}

function seed(chat, count, startAt = Date.now() - count * 1000) {
  for (let index = 0; index < count; index += 1) {
    chat.append({
      id: `msg_${index}`,
      role: index % 2 ? 'assistant' : 'user',
      kind: 'text',
      text: `第 ${index} 条`,
      at: new Date(startAt + index * 1000).toISOString(),
      deviceId: 'dev_thread',
    });
  }
}

test('线程分页：向上翻页拿到更早的消息', () => {
  const core = makeCore();
  const chat = new ChatService({ core, chatFn: async () => ({ text: 'ok' }) });
  seed(chat, 120);

  const first = chat.messages(50);
  assert.equal(first.messages.length, 50);
  assert.equal(first.messages.at(-1).id, 'msg_119');
  assert.equal(first.hasMore, true);

  const second = chat.messages(50, { before: first.messages[0].at });
  assert.equal(second.messages.length, 50);
  assert.equal(second.messages.at(-1).id, 'msg_69');
  assert.equal(second.hasMore, true);

  const third = chat.messages(50, { before: second.messages[0].at });
  assert.equal(third.messages.length, 20);
  assert.equal(third.messages[0].id, 'msg_0');
  assert.equal(third.hasMore, false);
});

test('清空对话：界面清空，但 op log 与记忆保留', () => {
  const core = makeCore();
  const chat = new ChatService({ core, chatFn: async () => ({ text: 'ok' }) });
  seed(chat, 5);

  const marker = chat.clear();
  assert.ok(marker.clearedAt);

  const afterClear = chat.messages(50);
  assert.equal(afterClear.messages.length, 0);
  assert.equal(afterClear.clearedAt, marker.clearedAt);
  assert.equal(chat.rawMessages(50).length, 5, '原始消息仍在，只是界面不展示');

  // 清空之后的新消息照常出现
  chat.append({
    id: 'msg_new',
    role: 'user',
    kind: 'text',
    text: '清空之后',
    at: new Date(Date.now() + 60_000).toISOString(),
    deviceId: 'dev_thread',
  });
  const visible = chat.messages(50);
  assert.equal(visible.messages.length, 1);
  assert.equal(visible.messages[0].id, 'msg_new');
});

test('审批：本次会话都允许后，同类工具不再弹窗', async () => {
  const core = makeCore();
  let approvals = 0;
  core.events.on('chat.event', (event) => {
    if (event.type === 'approval') {
      approvals += 1;
      // 模拟用户点「本次会话都允许」
      setTimeout(() => chat.approve(event.id, true, 'session'), 5);
    }
  });

  let step = 0;
  const chatFn = async () => {
    step += 1;
    if (step <= 2) {
      return {
        text: '',
        toolCalls: [{ id: `call_${step}`, name: 'write_file', arguments: JSON.stringify({ path: 'x', content: 'y' }) }],
        raw: { tool_calls: [{ id: `call_${step}`, type: 'function', function: { name: 'write_file', arguments: '{}' } }] },
      };
    }
    return { text: '都做完了' };
  };

  const chat = new ChatService({ core, chatFn, autoApprove: false, replyDelayMs: 0 });
  chat.tools = {
    write_file: { approval: true, run: async () => ({ ok: true }) },
  };

  await chat.send({ text: '写两个文件' });
  await new Promise((resolve) => setTimeout(resolve, 300));

  assert.equal(approvals, 1, '第二次同类调用应该复用会话授权');
  assert.equal(chat.sessionAllowed.has('write_file'), true);
});

test('对话：MCP 工具会合并进工具表，模型能真的调用到', async () => {
  const core = makeCore();
  const calls = [];
  core.mcp = {
    asTools: () => ({
      mcp_demo_echo: {
        description: '假 MCP 工具',
        parameters: { type: 'object', properties: { text: { type: 'string' } } },
        approval: false,
        run: async (args) => {
          calls.push(args);
          return { server: 'demo', tool: 'echo', result: { content: [{ type: 'text', text: `echo:${args.text}` }] } };
        },
      },
    }),
  };

  let step = 0;
  const chatFn = async () => {
    step += 1;
    if (step === 1) {
      return {
        text: '',
        toolCalls: [{ id: 'call_mcp', name: 'mcp_demo_echo', arguments: JSON.stringify({ text: '你好' }) }],
        raw: { tool_calls: [{ id: 'call_mcp', type: 'function', function: { name: 'mcp_demo_echo', arguments: '{}' } }] },
      };
    }
    return { text: '回声收到了' };
  };

  const chat = new ChatService({ core, chatFn, autoApprove: false, replyDelayMs: 0 });
  await chat.send({ text: '用 mcp 回声一下' });
  await new Promise((resolve) => setTimeout(resolve, 400));

  assert.deepEqual(calls, [{ text: '你好' }], 'MCP 工具应被真实调用且参数正确');
  const messages = chat.messages(20).messages;
  assert.ok(messages.some((message) => message.role === 'tool'), '工具结果应写回线程');
  assert.ok(messages.some((message) => message.role === 'assistant' && message.text === '回声收到了'));
});
