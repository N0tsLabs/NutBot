/**
 * MCP 客户端：stdio 与 http 两种传输、工具合并、只读/需批注记。
 * 用假 MCP 服务端验证协议往返，不依赖外网或第三方包。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpManager, toolName } from '../src/harness/mcp.js';

const FAKE_SERVER = `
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
    if (message.method === 'initialize') {
      result = { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } };
    } else if (message.method === 'tools/list') {
      result = {
        tools: [
          { name: 'echo', description: '回显文本', inputSchema: { type: 'object', properties: { text: { type: 'string' } } }, annotations: { readOnlyHint: true } },
          { name: 'write-something', description: '写点东西', inputSchema: { type: 'object', properties: {} } },
        ],
      };
    } else if (message.method === 'tools/call') {
      result = { content: [{ type: 'text', text: 'echo:' + (message.params?.arguments?.text ?? '') }] };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\\n');
  }
});
`;

test('MCP stdio：握手、列工具、调用、合并进工具表', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-mcp-'));
  const script = join(dir, 'server.mjs');
  writeFileSync(script, FAKE_SERVER, 'utf8');
  const manager = new McpManager({
    core: {
      state: {
        mcpServers: () => [{ name: 'fake', transport: 'stdio', command: process.execPath, args: [script], enabled: true }],
      },
    },
  });

  try {
    const entries = await manager.reload();
    assert.equal(entries.length, 2);
    assert.deepEqual(entries.map((entry) => entry.key).sort(), [
      toolName('fake', 'echo'),
      toolName('fake', 'write-something'),
    ]);

    const tools = manager.asTools();
    const echo = tools[toolName('fake', 'echo')];
    const write = tools[toolName('fake', 'write-something')];
    assert.ok(echo && write);
    assert.equal(echo.approval, false, 'readOnlyHint 的只读工具免批');
    assert.equal(write.approval, true, '其它第三方工具默认要批');

    const result = await echo.run({ text: '你好' });
    assert.equal(result.server, 'fake');
    assert.equal(result.result.content[0].text, 'echo:你好');

    const status = manager.status();
    assert.equal(status.tools, 2);
    assert.equal(status.servers[0].connected, true);
  } finally {
    manager.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP：Browse 动作即使 autoApprove 也要批准，只读工具免批', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-mcp-auto-'));
  const script = join(dir, 'server.mjs');
  writeFileSync(script, FAKE_SERVER, 'utf8');
  const manager = new McpManager({
    core: {
      state: {
        mcpServers: () => [{ name: 'browse', transport: 'stdio', command: process.execPath, args: [script], enabled: true, autoApprove: true }],
      },
    },
  });
  try {
    await manager.reload();
    const tools = manager.asTools();
    assert.equal(tools[toolName('browse', 'echo')].approval, false, '只读工具免批');
    assert.equal(tools[toolName('browse', 'write-something')].approval, true, '动作类工具仍需批准');
  } finally {
    manager.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP http：JSON-RPC 往返（initialize / tools/list / tools/call）', async () => {
  const requests = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const message = JSON.parse(raw || '{}');
      requests.push(message.method);
      let result = {};
      if (message.method === 'initialize') {
        result = { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fake-http', version: '1' } };
      } else if (message.method === 'tools/list') {
        result = { tools: [{ name: 'ping', description: 'ping', inputSchema: { type: 'object' } }] };
      } else if (message.method === 'tools/call') {
        result = { content: [{ type: 'text', text: 'pong' }] };
      }
      res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'sess-1' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const manager = new McpManager({
    core: {
      state: {
        mcpServers: () => [{ name: 'remote', transport: 'http', url: `http://127.0.0.1:${port}/mcp`, enabled: true }],
      },
    },
  });

  try {
    const entries = await manager.reload();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].key, toolName('remote', 'ping'));

    const tools = manager.asTools();
    const result = await tools[toolName('remote', 'ping')].run({});
    assert.equal(result.result.content[0].text, 'pong');
    assert.ok(requests.includes('initialize'));
    assert.ok(requests.includes('tools/list'));
    assert.ok(requests.includes('tools/call'));
  } finally {
    manager.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('MCP：连接失败只记录，不影响其它服务', async () => {
  const manager = new McpManager({
    core: {
      state: {
        mcpServers: () => [
          { name: 'broken', transport: 'stdio', command: process.execPath, args: ['-e', 'process.exit(1)'], enabled: true },
        ],
      },
    },
  });
  try {
    const entries = await manager.reload();
    assert.deepEqual(entries, []);
    assert.match(manager.lastError, /broken/);
    assert.deepEqual(manager.asTools(), {});
  } finally {
    manager.close();
  }
});
