#!/usr/bin/env node
/**
 * Android 真机测试用的主机：假模型 + 带加入密码的 Harness。
 * 用法：node scripts/android-e2e-host.mjs
 * 手机连接：http://<本机局域网 IP>:17890，密码 android-test
 */
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const logger = createLogger('android-host', { level: 'info' });
const PASSWORD = process.env.N0TS_ANDROID_PASSWORD || 'android-test';
const PORT = Number(process.env.N0TS_ANDROID_HOST_PORT || 17891);

const model = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { /* ignore */ }
    const messages = body.messages || [];
    const last = messages[messages.length - 1] || {};
    const toolResult = messages.some((message) => message.role === 'tool');
    const userText = [...messages].reverse().find((message) => message.role === 'user')?.content || '';
    const text = typeof userText === 'string' ? userText : JSON.stringify(userText);
    let message;
    if (!toolResult && /命令|执行/.test(text)) {
      message = {
        role: 'assistant',
        content: '',
        tool_calls: [{
          id: 'call_android_1',
          type: 'function',
          function: { name: 'run', arguments: JSON.stringify({ command: 'echo android-e2e' }) },
        }],
      };
    } else if (!toolResult && /写|文件/.test(text)) {
      message = {
        role: 'assistant',
        content: '',
        tool_calls: [{
          id: 'call_android_2',
          type: 'function',
          function: {
            name: 'write_file',
            arguments: JSON.stringify({ path: join(tmpdir(), 'n0ts-android-e2e.txt'), content: 'android-e2e' }),
          },
        }],
      };
    } else if (toolResult) {
      message = { role: 'assistant', content: '执行完了：android-e2e' };
    } else {
      message = { role: 'assistant', content: `收到：${String(text).slice(0, 120)}` };
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-android',
      object: 'chat.completion',
      model: body.model || 'fake',
      choices: [{ index: 0, message, finish_reason: 'stop' }],
      usage: { prompt_tokens: 12, completion_tokens: 8 },
    }));
  });
});

await new Promise((resolve) => model.listen(18100, '127.0.0.1', resolve));
const home = mkdtempSync(join(tmpdir(), 'n0ts-android-host-'));
const server = await startHarness({
  home,
  appDir: home,
  port: PORT,
  host: '0.0.0.0',
  strictPort: true,
  logger,
  init: { name: 'Android 测试主机', deviceName: 'e2e-host', mode: 'server', password: PASSWORD },
});
const base = `http://127.0.0.1:${server.port}`;
const headers = { authorization: `Bearer ${server.core.settings.uiToken}`, 'content-type': 'application/json' };
await fetch(`${base}/api/models`, {
  method: 'PUT',
  headers,
  body: JSON.stringify({
    provider: {
      id: 'custom_android',
      name: 'Android Fake',
      baseURL: 'http://127.0.0.1:18100/v1',
      apiKey: 'sk-android',
      custom: true,
      models: [{ id: 'android-fake', name: 'Android Fake' }],
    },
    makeDefault: { model: 'android-fake' },
  }),
});
console.log(`ANDROID_E2E_HOST ${base} password=${PASSWORD} token=${server.core.settings.uiToken}`);
console.log('Ctrl+C 结束');
process.on('SIGINT', async () => {
  await server.close();
  model.close();
  process.exit(0);
});
