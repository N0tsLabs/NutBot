/**
 * 执行引擎注册表 / 参数拼装 / 状态开关。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workerDefinition, workerLabel, workerDefinitions } from '../src/harness/workers/registry.js';
import { WorkerService } from '../src/harness/workers/service.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test-worker', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  return {
    deviceId: 'dev_worker',
    events: { emit() {} },
    kick() {},
    logger: silent,
    entries,
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
    },
    opencode: {
      status: () => ({ installed: true, enabled: true, version: '1.18.0', binary: 'opencode.exe', active: 0 }),
      available: () => true,
      models: () => ['opencode-go/deepseek'],
    },
    team: {
      get: () => null,
      prompt: () => '',
    },
  };
}

test('引擎：常见别名都能解析到同一个 id', () => {
  assert.equal(workerDefinition('claude').id, 'claude-code');
  assert.equal(workerDefinition('gpt').id, 'codex');
  assert.equal(workerDefinition('dsh').id, 'deepseek');
  assert.equal(workerDefinition('mcode').id, 'minimax');
  assert.equal(workerDefinition('cursor-agent').id, 'cursor');
  assert.equal(workerDefinition('不存在的引擎'), null);
  assert.equal(workerLabel('claude-code'), 'Claude Code');
});

test('引擎：注册表包含主流 CLI 和内置兜底', () => {
  const ids = workerDefinitions().map((item) => item.id);
  for (const id of ['builtin', 'opencode', 'claude-code', 'codex', 'gemini', 'qwen', 'kimi', 'minimax', 'deepseek', 'cursor']) {
    assert.ok(ids.includes(id), `缺少 ${id}`);
  }
});

test('Claude Code：新会话带 session-id，续跑带 resume，auto 才开放权限', () => {
  const core = stubCore();
  const service = new WorkerService({ core, logger: silent });
  const def = workerDefinition('claude-code');
  const fresh = service.buildArgs(def, {
    sessionId: '11111111-1111-4111-8111-111111111111',
    resume: false,
    prompt: 'hello',
    autoApprove: false,
  });
  assert.ok(fresh.includes('--session-id'));
  assert.ok(!fresh.includes('--resume'));
  assert.ok(fresh.includes('acceptEdits'));
  const resumed = service.buildArgs(def, {
    sessionId: '11111111-1111-4111-8111-111111111111',
    resume: true,
    prompt: 'hello',
    autoApprove: true,
  });
  assert.ok(resumed.includes('--resume'));
  assert.ok(!resumed.includes('--session-id'));
  assert.ok(resumed.includes('--dangerously-skip-permissions'));
});

test('Codex：exec --json、stdin 标记、resume 和工作区沙箱', () => {
  const core = stubCore();
  const service = new WorkerService({ core, logger: silent });
  const def = workerDefinition('codex');
  const args = service.buildArgs(def, {
    prompt: 'hello',
    autoApprove: false,
    model: 'gpt-5-codex',
  });
  assert.deepEqual(args.slice(0, 4), ['exec', '--json', '--skip-git-repo-check', '-c']);
  assert.ok(args.includes('approval_policy="never"'));
  assert.ok(args.includes('--sandbox'));
  assert.ok(args.includes('workspace-write'));
  assert.ok(args.includes('gpt-5-codex'));
  assert.equal(args.at(-1), '-');
  const resumed = service.buildArgs(def, {
    sessionId: 'thread_1',
    resume: true,
    prompt: 'next',
  });
  assert.deepEqual(resumed.slice(0, 3), ['exec', 'resume', '--json']);
  assert.ok(resumed.includes('thread_1'));
});

test('Gemini / Qwen：新会话用 session-id，各自用正确的 prompt 参数', () => {
  const core = stubCore();
  const service = new WorkerService({ core, logger: silent });
  const gemini = service.buildArgs(workerDefinition('gemini'), {
    sessionId: '22222222-2222-4222-8222-222222222222',
    resume: false,
    prompt: '查资料',
  });
  assert.ok(gemini.includes('--session-id'));
  assert.ok(gemini.includes('--prompt'));
  assert.ok(gemini.includes('查资料'));
  assert.ok(!gemini.includes('-p'));
  const qwen = service.buildArgs(workerDefinition('qwen'), {
    sessionId: '33333333-3333-4333-8333-333333333333',
    resume: true,
    prompt: '继续',
  });
  assert.ok(qwen.includes('--resume'));
  assert.equal(qwen.at(-1), '继续');
});

test('引擎开关：builtin 始终可用，opencode 兼容旧开关', () => {
  const core = stubCore();
  const service = new WorkerService({ core, logger: silent });
  assert.equal(service.status('builtin').available, true);
  assert.equal(service.status('opencode').available, true);
  service.setEnabled('opencode', false);
  assert.equal(service.status('opencode', true).available, false);
  assert.equal(core.entries.get('config/opencode/enabled'), false);
  service.setEnabled('opencode', true);
  assert.equal(service.status('opencode', true).available, true);
});

test('JSONL 引擎：真实进程事件能归一化并返回会话/文本/用量', async () => {
  const core = stubCore();
  const service = new WorkerService({ core, logger: silent });
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-worker-'));
  const script = join(dir, 'fake-claude.mjs');
  writeFileSync(script, [
    "const lines = [",
    "  { type: 'system', subtype: 'init', session_id: 'ses_fake', model: 'claude-test' },",
    "  { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: '做完了' }], usage: { input_tokens: 7, output_tokens: 3 } } },",
    "  { type: 'result', subtype: 'success', session_id: 'ses_fake', result: '做完了', usage: { input_tokens: 7, output_tokens: 3 } },",
    "];",
    "for (const line of lines) console.log(JSON.stringify(line));",
  ].join('\n'), 'utf8');
  const def = {
    ...workerDefinition('claude-code'),
    id: 'claude-code',
    command: process.execPath,
    binCandidates: [process.execPath],
    runArgs: [script],
    promptMode: 'stdin',
    permission: { ask: [], edit: [], auto: [] },
  };
  service.detect = () => ({ installed: true, version: 'test', binary: process.execPath, error: '', resolved: { command: process.execPath, prefixArgs: [] } });
  const events = [];
  const result = await service.runJsonl(def, {
    workdir: dir,
    prompt: 'hello',
    onEvent: (event) => events.push(event),
  });
  assert.equal(result.ok, true);
  assert.equal(result.sessionId, 'ses_fake');
  assert.equal(result.model, 'claude-test');
  assert.equal(result.lastText, '做完了');
  assert.ok(events.some((event) => event.type === 'text' && event.text === '做完了'));
  assert.ok(events.some((event) => event.type === 'usage' && event.input === 7));
});
