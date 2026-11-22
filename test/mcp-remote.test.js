/**
 * MCP 按设备路由：工具装在笔记本上，大脑在服务器，也能调用。
 * 走 /peer/rpc（签名 + 有条件加密），目标设备执行自己的 MCP。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'remote-mcp-password-123';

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
    else if (message.method === 'tools/list') result = { tools: [{ name: 'echo', description: '回显', inputSchema: { type: 'object', properties: { text: { type: 'string' } } }, annotations: { readOnlyHint: true } }] };
    else if (message.method === 'tools/call') result = { content: [{ type: 'text', text: 'echo:' + (message.params?.arguments?.text ?? '') }] };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\\n');
  }
});
`;

async function waitFor(fn, { timeout = 20_000, interval = 100 } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

test('MCP 按设备：服务器大脑能调用笔记本上的 MCP 工具', { timeout: 90_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';
  const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-rmcp-server-'));
  const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-rmcp-client-'));
  const mcpDir = mkdtempSync(join(tmpdir(), 'n0ts-rmcp-tool-'));
  const script = join(mcpDir, 'server.mjs');
  writeFileSync(script, FAKE_MCP, 'utf8');

  let server = null;
  let client = null;
  t.after(async () => {
    await client?.close();
    await server?.close();
    for (const dir of [serverHome, clientHome, mcpDir]) rmSync(dir, { recursive: true, force: true });
    if (previousAdvertise === undefined) delete process.env.N0TS_ADVERTISE_HOST;
    else process.env.N0TS_ADVERTISE_HOST = previousAdvertise;
  });

  server = await startHarness({
    home: serverHome,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '坚果', deviceName: '服务器' },
  });
  client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent });
  const joined = await fetch(`http://127.0.0.1:${client.port}/api/server/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: `http://127.0.0.1:${server.port}`, password: PASSWORD, deviceName: '笔记本' }),
  }).then((res) => res.json());
  assert.ok(joined.ok, JSON.stringify(joined));
  await waitFor(() => client.core.serverLink.connected);

  // MCP 装在笔记本上，并且只绑这台设备
  client.core.state.upsertMcp({
    name: 'fake',
    transport: 'stdio',
    command: process.execPath,
    args: [script],
    deviceId: client.core.deviceId,
  });
  await client.core.mcp.reload();
  assert.equal(client.core.mcp.entriesView().length, 1);

  // 服务器本机没有这个 MCP，但能发现并调用笔记本上的
  assert.deepEqual(server.core.mcp.asTools(), {});
  server.core.invalidateMcpCache();
  const remote = await server.core.remoteMcpTools();
  const key = Object.keys(remote).find((name) => name.startsWith('mcp_') && name.endsWith('_fake_echo'));
  assert.ok(key, `没有发现远程工具：${Object.keys(remote).join(',')}`);
  const result = await remote[key].run({ text: '你好' });
  assert.equal(result?.result?.content?.[0]?.text, 'echo:你好');

  // 对话回合里也会带上，模型能直接选到
  server.core.state.models = () => ({
    default: { provider: 'fake', model: 'fake-model' },
    providers: { fake: { kind: 'openai', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'sk-fake', models: [] } },
  });
  let step = 0;
  server.core.chat.chatFn = async ({ tools }) => {
    step += 1;
    if (step === 1) {
      const toolName = tools.map((tool) => tool.name).find((name) => name.startsWith('mcp_'));
      return {
        text: '',
        toolCalls: [{ id: 'call_remote', name: toolName, arguments: JSON.stringify({ text: '来自服务器' }) }],
        raw: { tool_calls: [{ id: 'call_remote', type: 'function', function: { name: toolName, arguments: '{}' } }] },
      };
    }
    return { text: '远程工具用完了' };
  };

  await server.core.chat.send({ text: '用笔记本上的工具' });
  await waitFor(() => server.core.chat.messages(30).messages.some((message) => message.text === '远程工具用完了'));
  const toolMessage = server.core.chat.messages(30).messages.find((message) => message.role === 'tool' && String(message.tool || '').startsWith('mcp_'));
  assert.ok(toolMessage, '应该有一条 MCP 工具结果');
  assert.equal(toolMessage.ok, true);
});
