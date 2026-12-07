/**
 * 输入框增强：文件落盘、完全权限（本轮自动批准）、run.end 统计。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLocalTools } from '../src/harness/tools.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function fakeModels(core) {
  core.state.models = () => ({
    default: { provider: 'fake', model: 'fake' },
    providers: { fake: { kind: 'openai', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'sk-fake', models: [] } },
  });
}

async function waitFor(fn, timeout = 15_000) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

test('文件附件：落盘到 data/uploads，模型能在上下文里看到路径', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-composer-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });
  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  const core = server.core;
  fakeModels(core);

  let seen = '';
  core.chat.chatFn = async ({ messages }) => {
    seen = messages.map((message) => message.content).join('\n');
    return { text: '收到附件' };
  };

  const blob = await core.blobs.put(Buffer.from('附件内容 hello', 'utf8'));
  const sent = await core.chat.send({ text: '看下这个文件', files: [{ sha: blob.sha, name: '笔记.txt' }] });
  assert.ok(sent.userMessage.files?.length === 1);
  const saved = sent.userMessage.files[0].path;
  assert.equal(existsSync(saved), true, '附件应该真的写到磁盘');
  assert.equal(saved.startsWith(core.paths.uploadsDir), true);
  assert.doesNotMatch(readFileSync(saved, 'utf8'), /附件内容 hello/, '上传副本应加密落盘');
  const tools = createLocalTools({ core });
  const read = await tools.read_file.run({ path: saved });
  assert.equal(read.text, '附件内容 hello');

  await waitFor(() => core.chat.messages(10).messages.some((message) => message.text === '收到附件'));
  assert.match(seen, /笔记\.txt/);
  assert.match(seen, new RegExp(saved.replace(/\\/g, '\\\\')));
});

test('完全权限：本轮工具自动批准，不需要 approval 事件', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-autoapprove-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });
  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  const core = server.core;
  fakeModels(core);

  let approvals = 0;
  core.events.on('chat.event', (event) => {
    if (event.type === 'approval') approvals += 1;
  });

  let step = 0;
  core.chat.chatFn = async () => {
    step += 1;
    if (step === 1) {
      return {
        text: '',
        toolCalls: [{ id: 'call_run', name: 'run', arguments: JSON.stringify({ command: 'echo hi' }) }],
        raw: { tool_calls: [{ id: 'call_run', type: 'function', function: { name: 'run', arguments: '{}' } }] },
      };
    }
    return { text: '跑完了', usage: { prompt_tokens: 10, completion_tokens: 5 } };
  };

  const stats = [];
  core.events.on('chat.event', (event) => {
    if (event.type === 'run.end') stats.push(event);
  });

  await core.chat.send({ text: '跑个命令', autoApprove: true });
  await waitFor(() => core.chat.messages(10).messages.some((message) => message.text === '跑完了'));

  assert.equal(approvals, 0, '完全权限下不应弹批准');
  const toolMessage = core.chat.messages(20).messages.find((message) => message.role === 'tool');
  assert.equal(toolMessage?.ok, true);
  const end = stats.at(-1);
  assert.equal(end.steps, 2);
  assert.equal(end.tools, 1);
  assert.deepEqual(end.usage, { input: 10, output: 5 });
});
