/**
 * 双机实测（本机模拟）：真实起一个后端进程 + 另一个内核实例通过「地址+密码」加入。
 *
 * 覆盖：服务器模式启动、局域网加入、客户端本地对话、双向同步、模型快切、附件跨设备取回。
 * 用法：node scripts/live-lan.mjs
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('live', { level: 'silent' });
const PASSWORD = 'live-lan-password-42';
const results = [];

function ok(name, detail = '') {
  results.push({ name, pass: true, detail });
  console.log(`  ✓ ${name}${detail ? `  ${detail}` : ''}`);
}

async function waitFor(fn, timeout = 30_000) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('等待超时');
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/* ------------------------- 假模型（OpenAI 兼容） ------------------------- */

const fakeModel = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : {};
    const lastUser = [...(body.messages || [])].reverse().find((message) => message.role === 'user');
    const text = String(lastUser?.content || '').replace(/\[附件\][\s\S]*$/, '').trim();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-live',
      object: 'chat.completion',
      model: body.model || 'fake-lan',
      choices: [{ index: 0, message: { role: 'assistant', content: `局域网回复：${text}` }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 5, completion_tokens: 7 },
    }));
  });
});
await new Promise((resolve) => fakeModel.listen(0, '127.0.0.1', resolve));
const fakePort = fakeModel.address().port;

/* ------------------------------ 起后端进程 ------------------------------ */

const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-live-server-'));
const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-live-client-'));
const serverPort = await freePort();
const child = spawn(process.execPath, ['bin/n0ts.js', 'server', '--home', serverHome, '--port', String(serverPort), '--host', '127.0.0.1', '--password', PASSWORD], {
  cwd: process.cwd(),
  env: { ...process.env, N0TS_HOME: serverHome },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.setEncoding('utf8');
child.stderr.setEncoding('utf8');
let serverLog = '';
child.stdout.on('data', (chunk) => { serverLog += chunk; });
child.stderr.on('data', (chunk) => { serverLog += chunk; });

const serverBase = `http://127.0.0.1:${serverPort}`;
let client = null;

try {
  await waitFor(async () => {
    try {
      const res = await fetch(`${serverBase}/api/bootstrap`);
      return res.ok;
    } catch {
      return false;
    }
  });
  ok('后端进程启动', serverBase);

  const boot = await fetch(`${serverBase}/api/bootstrap`).then((res) => res.json());
  if (boot.mode !== 'server') throw new Error(`后端不是 server 模式：${boot.mode}`);
  ok('后端处于服务器模式', `mode=${boot.mode}`);

  const serverToken = JSON.parse(readFileSync(join(serverHome, 'harness.json'), 'utf8')).uiToken;
  const serverHeaders = { authorization: `Bearer ${serverToken}`, 'content-type': 'application/json' };

  // 给服务器配一个假模型（真实走 HTTP，验证模型链路）
  const saved = await fetch(`${serverBase}/api/models`, {
    method: 'PUT',
    headers: serverHeaders,
    body: JSON.stringify({
      provider: {
        id: 'custom_lan',
        name: 'Fake LAN',
        baseURL: `http://127.0.0.1:${fakePort}/v1`,
        apiKey: 'sk-fake',
        custom: true,
        models: [{ id: 'fake-lan', name: 'Fake LAN' }],
      },
      makeDefault: { model: 'fake-lan' },
    }),
  }).then((res) => res.json());
  if (!saved.ok) throw new Error(`配置模型失败：${JSON.stringify(saved)}`);
  ok('服务器配置模型', 'custom_lan / fake-lan');

  /* ------------------------- 另一个实例加入 ------------------------- */

  client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent });
  const clientBase = `http://127.0.0.1:${client.port}`;
  const joined = await fetch(`${clientBase}/api/server/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: serverBase, password: PASSWORD, deviceName: '笔记本' }),
  }).then((res) => res.json());
  if (!joined.ok) throw new Error(`加入失败：${JSON.stringify(joined)}`);
  const clientToken = joined.uiToken;
  const clientHeaders = { authorization: `Bearer ${clientToken}`, 'content-type': 'application/json' };
  await waitFor(() => client.core.serverLink.connected);
  ok('局域网加入成功', 'device=笔记本');

  const brain = await fetch(`${clientBase}/api/brain`, { headers: clientHeaders }).then((res) => res.json());
  if (brain.mode !== 'client' || brain.brain !== 'local' || !brain.reachable) throw new Error(`大脑状态不对：${JSON.stringify(brain)}`);
  ok('客户端在本机执行对话', JSON.stringify({ brain: brain.brain, reachable: brain.reachable }));

  await waitFor(() => client.core.state.models().providers?.custom_lan);
  const quick = await fetch(`${clientBase}/api/models/quick`, { headers: clientHeaders }).then((res) => res.json());
  if (!quick.options.some((item) => item.model === 'fake-lan')) throw new Error('客户端拿不到服务器模型');
  ok('模型配置同步到客户端', `${quick.options.length} 个可选`);

  /* --------------------------- 本地执行与同步 --------------------------- */

  const sent = await fetch(`${clientBase}/api/chat/messages`, {
    method: 'POST',
    headers: clientHeaders,
    body: JSON.stringify({ text: '局域网测试' }),
  }).then((res) => res.json());
  if (!sent.ok) throw new Error(`发送失败：${JSON.stringify(sent)}`);
  await waitFor(() => client.core.chat.messages(20).messages.some(
    (message) => message.role === 'assistant' && message.text === '局域网回复：局域网测试'
  ));
  ok('客户端生成回复');
  await waitFor(async () => {
    const data = await fetch(`${serverBase}/api/chat/messages?limit=20`, { headers: serverHeaders }).then((res) => res.json());
    return (data.messages || []).some((message) => message.text === '局域网回复：局域网测试');
  });
  ok('本机对话同步到服务器', '服务器线程里有回复');

  const clientThread = await fetch(`${clientBase}/api/chat/messages?limit=20`, { headers: clientHeaders }).then((res) => res.json());
  if (!(clientThread.messages || []).some((message) => message.text === '局域网回复：局域网测试')) {
    throw new Error('客户端读不到服务器线程');
  }
  ok('客户端读到同一线程');

  /* ------------------------- 附件跨设备取回 ------------------------- */

  const payload = Buffer.from('跨设备附件内容 live-lan', 'utf8');
  const uploaded = await fetch(`${clientBase}/api/blobs`, {
    method: 'POST',
    headers: { authorization: `Bearer ${clientToken}`, 'content-type': 'application/octet-stream' },
    body: payload,
  }).then((res) => res.json());
  const fetched = await fetch(`${serverBase}/api/blobs/${uploaded.sha}?token=${encodeURIComponent(serverToken)}`).then(async (res) => ({
    status: res.status,
    body: Buffer.from(await res.arrayBuffer()),
  }));
  if (fetched.status !== 200 || fetched.body.toString('utf8') !== payload.toString('utf8')) {
    throw new Error(`附件取回失败：${fetched.status}`);
  }
  ok('附件跨设备取回', `${payload.length} 字节`);
} finally {
  await client?.close();
  child.kill();
  await new Promise((resolve) => setTimeout(resolve, 300));
  rmSync(serverHome, { recursive: true, force: true });
  rmSync(clientHome, { recursive: true, force: true });
  fakeModel.close();
  if (results.some((item) => !item.pass)) {
    console.error(serverLog.slice(-2000));
  }
}

console.log(`\n通过 ${results.length} 项`);
process.exit(0);
