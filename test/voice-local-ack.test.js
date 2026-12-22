import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('唤醒应答本地 TTS：/api/voice/tts local=true 返回本机 WAV 并缓存，不走 Edge', { skip: process.platform !== 'win32', timeout: 45_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-local-ack-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });
  server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '测试机', deviceName: '本机' },
  });
  const token = server.core.settings.uiToken;
  const base = `http://127.0.0.1:${server.port}`;
  const request = () => fetch(`${base}/api/voice/tts`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ text: '我在，请讲', local: true, rate: 8 }),
  });

  const started = Date.now();
  const first = await request();
  const firstMs = Date.now() - started;
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'audio/wav');
  const wav = Buffer.from(await first.arrayBuffer());
  assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF', '必须是可直接播放的本机 WAV，而不是 MP3');
  assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.ok(wav.length > 4000, `本地合成音频太短：${wav.length}`);

  const cachedStarted = Date.now();
  const second = await request();
  const cachedMs = Date.now() - cachedStarted;
  assert.equal(second.status, 200);
  assert.deepEqual(Buffer.from(await second.arrayBuffer()), wav, '同一文案/语速命中同一缓存');
  assert.ok(cachedMs < Math.max(firstMs, 50), `第二次应命中内存缓存（首次 ${firstMs}ms，命中 ${cachedMs}ms）`);

  // 热监听不能因为改应答/音色/自动朗读而重启；只有真正影响识别器的配置才重启。
  const calls = [];
  server.core.voice = {
    listening: false,
    consoleOpen: true,
    consoleActive: true,
    restart() { calls.push('restart'); this.listening = true; },
    stop() { calls.push('stop'); this.listening = false; },
    start() { calls.push('start'); this.listening = true; },
    setConsolePresence() { calls.push('presence'); },
    status() { return { ok: true, running: this.listening, enabled: server.core.state.voice().enabled }; },
  };
  const put = (body) => fetch(`${base}/api/voice/config`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal((await put({ enabled: true, wakeReply: '我在' })).status, 200);
  assert.deepEqual(calls, ['restart'], '首次从关闭到开启需要建立监听');
  calls.length = 0;
  assert.equal((await put({ wakeReply: '嗯，请说' })).status, 200);
  assert.equal(server.core.state.voice().wakeReply, '嗯，请说');
  assert.deepEqual(calls, [], '只改唤醒应答文案不能冷重启监听');
  assert.equal((await put({ edgeRate: 12, autoSpeak: false })).status, 200);
  assert.deepEqual(calls, [], '只改音色参数/自动朗读策略不能冷重启监听');
  assert.equal((await put({ wakeWord: '小坚果,小豆' })).status, 200);
  assert.deepEqual(calls, ['restart'], '改唤醒词才需要重建热词模型');
  calls.length = 0;
  assert.equal((await put({ enabled: false })).status, 200);
  assert.deepEqual(calls, ['stop'], '关闭语音立即释放监听');
});
