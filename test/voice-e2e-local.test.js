/**
 * 真实本地模型 → 真实 VoiceService 的连续/停顿回归。
 * 不使用 mock 识别事件：SAPI 合成语音、ffmpeg 按真实时间回放、sherpa 分线程监听，
 * 再把协议事件原样交给状态机，验证最终送到对话的命令与本地应答事件。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VoiceService } from '../src/harness/voice.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function synthesize(wav, text) {
  return spawnSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; try{$s.SelectVoice('Microsoft Huihui Desktop')}catch{}; $s.SetOutputToWaveFile('${wav.replace(/'/g, "''")}'); $s.Speak('${text.replace(/'/g, "''")}'); $s.Dispose()`,
  ], { timeout: 60_000, encoding: 'utf8' });
}

async function runThroughService(t, wav, config) {
  const events = new EventEmitter();
  const emitted = [];
  const sent = [];
  events.on('chat.event', (event) => emitted.push(event));
  const core = {
    state: { voice: () => config },
    chat: {
      active: null,
      send({ text }) {
        sent.push(text);
        this.active = { runId: 'real-run' };
        return { runId: 'real-run', userMessage: { role: 'user', text } };
      },
    },
    events,
    paths: { dataDir: tmpdir() },
    logger: { warn() {}, error() {} },
  };
  const engine = {
    name: 'real-local-listener',
    reason: '',
    capabilities: { wake: true, ptt: true, speak: true, interrupt: true, offline: true, fastWake: true },
    startWake(handler) { this.handler = handler; },
    stopWake() {},
    startPtt() {},
    stopPtt() {},
    speak() {},
    stopSpeak() {},
  };
  const service = new VoiceService({ core, engine });
  service.setConsolePresence({ open: true, focused: true });
  service.start();
  t.after(() => service.stop());
  let startedAt = performance.now();
  const stamps = [];
  let stderr = '';
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['src/voice/sherpa-listen.mjs', 'zh-CN', '小坚果', 'wake'], {
      env: { ...process.env, N0TS_STT_WAV: wav, N0TS_STT_REALTIME: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.on('error', reject);
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.stdout.setEncoding('utf8');
    let buffer = '';
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let cut;
      while ((cut = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 1);
        if (!line.trim()) continue;
        let engineEvent;
        try { engineEvent = JSON.parse(line); } catch { continue; }
        const before = emitted.length;
        service.onEngineEvent(engineEvent);
        if (engineEvent.type === 'wake' || engineEvent.type === 'text') {
          stamps.push({ type: engineEvent.type, source: engineEvent.source, text: engineEvent.text, at: performance.now() - startedAt });
        }
        for (const ev of emitted.slice(before)) {
          if (ev.type === 'voice.speak') stamps.push({ type: 'voice.speak', text: ev.text, ack: ev.ack, local: ev.local, at: performance.now() - startedAt });
        }
      }
    });
    child.on('close', (exitCode) => resolve(exitCode));
  });
  assert.equal(code, 0, stderr);
  return { service, emitted, sent, stamps };
}

test('真实模型闭环：连着说唤醒词+命令不播应答并送后半句；单独唤醒停顿后自定义本机应答', { skip: process.platform !== 'win32', timeout: 70_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-voice-loop-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wakeOnly = join(dir, 'wake.wav');
  const raw = join(dir, 'continuous-raw.wav');
  const continuous = join(dir, 'continuous.wav');
  if (synthesize(wakeOnly, '小坚果').status !== 0 || synthesize(raw, '小坚果给我去看一下浏览器怎么样').status !== 0) {
    t.skip('这台机器没有可用的中文 SAPI 声音');
    return;
  }
  // 前面留 3 秒静音让后台 ASR worker 先热身，模拟应用已经常驻、用户连续开口的真实稳态。
  const delayed = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', raw, '-af', 'adelay=3000:all=1', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', continuous], { timeout: 20_000, encoding: 'utf8' });
  assert.equal(delayed.status, 0, delayed.stderr);
  assert.ok(existsSync(continuous));

  const base = {
    enabled: true, wakeWord: '小坚果', autoSpeak: true, chatEnabled: true, directChat: false,
    consoleOnly: true, continuous: false, bargeIn: true, echoGuard: true, ttsProvider: 'edge',
  };

  const flow = await runThroughService(t, continuous, { ...base, wakeReply: '在的' });
  assert.deepEqual(flow.sent, ['给我去看一下浏览器怎么样'], '连续命令应剥掉唤醒词，把整句后半段送进主对话');
  assert.equal(flow.stamps.filter((item) => item.type === 'wake' && item.source === 'kws').length, 1);
  assert.equal(flow.emitted.filter((event) => event.type === 'voice.speak').length, 0, '连续说话时不能播「在的」盖住用户');
  assert.equal(flow.service.status().wakeStats.replied, 0);
  assert.equal(flow.service.status().phase, 'thinking');
  assert.equal(flow.service.voiceRunId, 'real-run');

  const paused = await runThroughService(t, wakeOnly, { ...base, wakeReply: '我在，请讲' });
  assert.deepEqual(paused.sent, [], '只叫名字绝不调用大模型');
  const acks = paused.emitted.filter((event) => event.type === 'voice.speak');
  assert.equal(acks.length, 1, '停顿后只应答一次，最终整句小坚果不能重复应答');
  assert.equal(acks[0].text, '我在，请讲', '设置中的自定义应答词原样使用');
  assert.equal(acks[0].ack, true);
  assert.equal(acks[0].local, true, '应答走本机音色，不是在线普通回复');
  const wake = paused.stamps.find((item) => item.type === 'wake');
  assert.ok(wake);
  const delay = paused.service.status().lastWake.replyMs;
  assert.ok(delay >= 280, `应等短停顿再出声，实际 ${delay}ms`);
  assert.ok(delay < 1500, `停顿后本地应答不能拖太久，实际 ${delay}ms`);
  assert.equal(paused.service.status().wakeStats.detected, 1);
  assert.equal(paused.service.status().wakeStats.replied, 1);
  const speechId = paused.emitted.find((event) => event.type === 'voice.speak').speechId;
  assert.equal(paused.service.doneSpeaking(speechId), true);
  assert.equal(paused.service.status().phase, 'listening', '应答播完进入可接话状态');
  await sleep(5);
  paused.service.handleText('现在几点了');
  assert.deepEqual(paused.sent, ['现在几点了'], '只唤醒停顿后可直接说下一句，不需要再次唤醒');
});
