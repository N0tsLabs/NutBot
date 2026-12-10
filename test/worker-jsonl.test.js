/**
 * 外部引擎 JSONL 归一化：每个引擎的格式不同，但都要落成同一套事件。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createJsonlParser } from '../src/harness/workers/adapters/jsonl.js';

function feed(parser, lines) {
  const events = [];
  for (const line of lines) events.push(...parser.feed(line));
  events.push(...parser.flush());
  return events;
}

test('Claude Code：文本、工具、用量和会话 ID', () => {
  const parser = createJsonlParser('claude');
  const events = feed(parser, [
    JSON.stringify({ type: 'system', subtype: 'init', session_id: 'ses_c', model: 'claude-opus-5-5' }),
    JSON.stringify({
      type: 'assistant',
      session_id: 'ses_c',
      message: {
        id: 'msg_1',
        model: 'claude-opus-5-5',
        content: [
          { type: 'text', text: '我先读文件。' },
          { type: 'tool_use', id: 'tool_1', name: 'Read', input: { path: 'a.js' } },
        ],
        usage: { input_tokens: 12, output_tokens: 3 },
      },
    }),
    JSON.stringify({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 'tool_1', content: 'const a = 1;' }] },
    }),
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      session_id: 'ses_c',
      result: '改完了',
      usage: { input_tokens: 12, output_tokens: 8 },
      total_cost_usd: 0.001,
    }),
  ]);
  assert.ok(events.some((event) => event.type === 'session' && event.sessionId === 'ses_c'));
  assert.ok(events.some((event) => event.type === 'text' && event.text.includes('我先读文件')));
  assert.ok(events.some((event) => event.type === 'tool' && event.tool === 'Read' && event.ok));
  assert.ok(events.some((event) => event.type === 'usage' && event.output === 8));
  assert.ok(events.some((event) => event.type === 'done' && event.ok === true));
  assert.equal(parser.result().sessionId, 'ses_c');
  assert.equal(parser.result().model, 'claude-opus-5-5');
});

test('Claude Code：登录失败是错误，不会假装成功', () => {
  const parser = createJsonlParser('claude');
  const events = feed(parser, [
    JSON.stringify({
      type: 'assistant',
      session_id: 'ses_x',
      message: { id: 'm', content: [{ type: 'text', text: 'Not logged in' }] },
    }),
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      session_id: 'ses_x',
      is_error: true,
      result: 'Not logged in · Please run /login',
    }),
  ]);
  assert.ok(events.some((event) => event.type === 'error' && event.message.includes('Not logged in')));
  assert.equal(events.find((event) => event.type === 'done')?.ok, false);
});

test('Codex：thread + item.completed + turn.completed', () => {
  const parser = createJsonlParser('codex');
  const events = feed(parser, [
    JSON.stringify({ type: 'thread.started', thread_id: 'th_1' }),
    JSON.stringify({ type: 'turn.started' }),
    JSON.stringify({ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'npm test', status: 'in_progress' } }),
    JSON.stringify({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'npm test', aggregated_output: 'ok', exit_code: 0, status: 'completed' } }),
    JSON.stringify({ type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: '测试通过' } }),
    JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 20, output_tokens: 4 } }),
  ]);
  assert.ok(events.some((event) => event.type === 'session' && event.sessionId === 'th_1'));
  assert.ok(events.some((event) => event.type === 'tool' && event.tool === 'shell' && event.ok));
  assert.ok(events.some((event) => event.type === 'text' && event.text === '测试通过'));
  assert.ok(events.some((event) => event.type === 'usage' && event.input === 20));
});

test('Gemini / Qwen：init、message、tool_use、tool_result、result', () => {
  const parser = createJsonlParser('gemini');
  const events = feed(parser, [
    JSON.stringify({ type: 'init', session_id: 'g1', model: 'gemini-3' }),
    JSON.stringify({ type: 'message', role: 'assistant', content: '查一下' }),
    JSON.stringify({ type: 'tool_use', tool_id: 't1', tool_name: 'read_file', parameters: { path: 'x' } }),
    JSON.stringify({ type: 'tool_result', tool_id: 't1', status: 'success', output: 'ok' }),
    JSON.stringify({ type: 'result', status: 'success', stats: { inputTokens: 5, outputTokens: 2 } }),
  ]);
  assert.ok(events.some((event) => event.type === 'session' && event.sessionId === 'g1'));
  assert.ok(events.some((event) => event.type === 'tool' && event.tool === 'read_file'));
  assert.ok(events.some((event) => event.type === 'text' && event.text === '查一下'));
  assert.ok(events.some((event) => event.type === 'usage' && event.input === 5));
});

test('Kimi：OpenAI Message 格式与 tool_calls', () => {
  const parser = createJsonlParser('kimi');
  const events = feed(parser, [
    JSON.stringify({ type: 'session', session_id: 'k1' }),
    JSON.stringify({
      role: 'assistant',
      content: '我来查',
      tool_calls: [{ id: 'call_1', function: { name: 'search', arguments: '{"q":"x"}' } }],
    }),
    JSON.stringify({ role: 'tool', tool_call_id: 'call_1', content: '结果' }),
    JSON.stringify({ type: 'result', ok: true, text: '完成' }),
  ]);
  assert.ok(events.some((event) => event.type === 'text' && event.text === '我来查'));
  assert.ok(events.some((event) => event.type === 'tool' && event.tool === 'search'));
});

test('MiniMax：session/turn/item 事件', () => {
  const parser = createJsonlParser('minimax');
  const events = feed(parser, [
    JSON.stringify({ type: 'session.started', sessionId: 'm1' }),
    JSON.stringify({ type: 'item.completed', item: { id: 'a1', type: 'agent_message', text: '好的' } }),
    JSON.stringify({ type: 'item.started', item: { id: 't1', type: 'tool_call', name: 'shell', arguments: { command: 'ls' }, status: 'in_progress' } }),
    JSON.stringify({ type: 'item.completed', item: { id: 't1', type: 'tool_call', name: 'shell', status: 'completed', output: 'ok' } }),
    JSON.stringify({
      type: 'turn.completed',
      model: { providerId: 'minimax', modelId: 'MiniMax-M3.1-Flash' },
      usage: { inputTokens: 9, outputTokens: 3 },
    }),
    JSON.stringify({ type: 'exec.completed', status: 'succeeded' }),
  ]);
  assert.ok(events.some((event) => event.type === 'session' && event.sessionId === 'm1'));
  assert.equal(parser.result().model, 'minimax/MiniMax-M3.1-Flash');
  assert.ok(events.some((event) => event.type === 'text' && event.text === '好的'));
  assert.ok(events.some((event) => event.type === 'tool' && event.tool === 'shell'));
  assert.ok(events.some((event) => event.type === 'usage' && event.input === 9));
  assert.ok(events.some((event) => event.type === 'done' && event.ok === true));
});
