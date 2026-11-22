/**
 * 单机全功能实测：真实内核 + 假模型（HTTP），把主要链路一条条走一遍。
 * 用法：node scripts/live-local.mjs
 */
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('live', { level: 'silent' });
const checks = [];
const ok = (name, detail = '') => {
  checks.push({ name, pass: true });
  console.log(`  ✓ ${name}${detail ? `  ${detail}` : ''}`);
};
async function waitFor(fn, timeout = 20_000) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('等待超时');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/* 假模型：普通问题直接回；用户提到「命令」时先要求调用 run，再收尾。 */
const model = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : {};
    const messages = body.messages || [];
    const last = messages.at(-1) || {};
    const hasTool = messages.some((message) => message.role === 'tool');
    const userText = [...messages].reverse().find((message) => message.role === 'user')?.content || '';
    let message;
    if (!hasTool && String(userText).includes('命令')) {
      message = { role: 'assistant', content: '', tool_calls: [{ id: 'call_live', type: 'function', function: { name: 'run', arguments: JSON.stringify({ command: 'echo live' }) } }] };
    } else if (hasTool) {
      message = { role: 'assistant', content: `命令执行完毕` };
    } else {
      message = { role: 'assistant', content: `收到：${String(userText).slice(0, 120)}` };
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'chatcmpl-local', object: 'chat.completion', model: body.model || 'fake', choices: [{ index: 0, message, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 6 } }));
  });
});
await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve));
const modelPort = model.address().port;

const home = mkdtempSync(join(tmpdir(), 'n0ts-live-local-'));
let server = null;
try {
  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  const base = `http://127.0.0.1:${server.port}`;
  const headers = { authorization: `Bearer ${server.core.settings.uiToken}`, 'content-type': 'application/json' };
  ok('初始化', server.core.state.profile().name);

  const saved = await fetch(`${base}/api/models`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      provider: { id: 'custom_live', name: 'Fake Live', baseURL: `http://127.0.0.1:${modelPort}/v1`, apiKey: 'sk-fake', custom: true, models: [{ id: 'fake-live', name: 'Fake Live' }] },
      makeDefault: { model: 'fake-live' },
    }),
  }).then((res) => res.json());
  if (!saved.ok) throw new Error(JSON.stringify(saved));
  ok('配置模型', 'custom_live / fake-live');

  const voice = await fetch(`${base}/api/voice/status`, { headers }).then((res) => res.json());
  ok('语音状态', `engine=${voice.engine} wake=${voice.capabilities.wake}`);

  const diagnose = await fetch(`${base}/api/diagnose`, { headers }).then((res) => res.json());
  ok('诊断', `chainOk=${diagnose.info.chainOk}`);

  // 对话 + 工具（完全权限）
  const chat = await fetch(`${base}/api/chat/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ text: '帮我跑个命令', autoApprove: true }),
  }).then((res) => res.json());
  await waitFor(() => server.core.chat.messages(20).messages.some((message) => message.text === '命令执行完毕'));
  const toolMessage = server.core.chat.messages(20).messages.find((message) => message.role === 'tool');
  if (!toolMessage?.ok) throw new Error('工具没有执行成功');
  ok('对话 + 工具调用', `run ok=${toolMessage.ok}`);

  // 附件：上传 → 发消息 → 落盘
  const bytes = Buffer.from('附件 live 内容', 'utf8');
  const blob = await fetch(`${base}/api/blobs`, { method: 'POST', headers: { authorization: headers.authorization, 'content-type': 'application/octet-stream' }, body: bytes }).then((res) => res.json());
  const withFile = await fetch(`${base}/api/chat/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ text: '读一下附件', files: [{ sha: blob.sha, name: 'note.txt' }] }),
  }).then((res) => res.json());
  const userMessage = (await fetch(`${base}/api/chat/messages?limit=20`, { headers }).then((res) => res.json())).messages.find((message) => message.id === withFile.message.id);
  if (!existsSync(userMessage.files[0].path)) throw new Error('附件没有落盘');
  await waitFor(() => !server.core.chat.active, 20_000);
  ok('附件上传与落盘', userMessage.files[0].path.split(/[\\/]/).pop());

  // 定时任务
  const schedule = await fetch(`${base}/api/schedules`, { method: 'POST', headers, body: JSON.stringify({ name: 'live 定时', cron: '0 9 * * *', executor: 'shell', command: 'echo live' }) }).then((res) => res.json());
  if (!schedule.ok) throw new Error(JSON.stringify(schedule));
  ok('定时任务创建', schedule.schedule.id);

  // MCP（假 stdio 服务）
  const mcpScript = join(home, 'fake-mcp.mjs');
  writeFileSync(mcpScript, `let b='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>{b+=c;const ls=b.split(/\\r?\\n/);b=ls.pop()||'';for(const l of ls){if(!l.trim())continue;let m;try{m=JSON.parse(l)}catch{continue}if(m.id===undefined)continue;let r={};if(m.method==='initialize')r={protocolVersion:'2024-11-05',capabilities:{},serverInfo:{name:'f',version:'1'}};else if(m.method==='tools/list')r={tools:[{name:'echo',description:'e',inputSchema:{type:'object'}}]};else if(m.method==='tools/call')r={content:[{type:'text',text:'ok'}]};process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:r})+'\\n')}});`, 'utf8');
  const mcp = await fetch(`${base}/api/mcp`, { method: 'PUT', headers, body: JSON.stringify({ name: 'live', transport: 'stdio', command: process.execPath, args: [mcpScript] }) }).then((res) => res.json());
  if (!mcp.ok) throw new Error(JSON.stringify(mcp));
  await waitFor(async () => (await fetch(`${base}/api/mcp/tools`, { headers }).then((res) => res.json())).tools.length > 0);
  ok('MCP 连接与工具发现');

  // IM 渠道：签名 webhook → 大脑 → 回复
  const secret = 'live-channel-secret';
  await fetch(`${base}/api/channels`, { method: 'PUT', headers, body: JSON.stringify({ name: 'hook', transport: 'webhook', secret, allow: ['u1'] }) });
  const payload = Buffer.from(JSON.stringify({ session_id: 's1', sender: { id: 'u1' }, text: '渠道消息' }));
  const ts = Math.floor(Date.now() / 1000);
  const sig = `sha256=${createHmac('sha256', secret).update(`${ts}.`).update(payload).digest('hex')}`;
  const inbound = await fetch(`${base}/api/channels/hook/inbound`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-n0ts-timestamp': String(ts), 'x-n0ts-signature': sig },
    body: payload,
  }).then((res) => res.json());
  if (!inbound.ok || !inbound.text) throw new Error(JSON.stringify(inbound));
  ok('IM webhook 端到端', inbound.text);

  // 备份
  const backupPath = mkdtempSync(join(tmpdir(), 'n0ts-live-backup-'));
  const backup = await fetch(`${base}/api/backup`, { method: 'POST', headers, body: JSON.stringify({ out: backupPath }) }).then((res) => res.json());
  if (!backup.ok || !existsSync(join(backupPath, 'harness.json'))) throw new Error('备份失败');
  ok('导出备份', backupPath);
} finally {
  await server?.close();
  rmSync(home, { recursive: true, force: true });
  model.close();
}

console.log(`\n通过 ${checks.length} 项`);
process.exit(0);
