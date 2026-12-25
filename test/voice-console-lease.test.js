/**
 * 中控台在场的边界：
 * - 没有中控台就绝不能开麦（也不能靠一次残留的按键说话把背景谈话发进对话）；
 * - 中控台窗口被关掉、崩溃、进程被杀时，心跳一断就必须自己释放麦克风；
 * - 多个中控台同时在场时，关掉一个不该把另一个也带走。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VoiceService } from '../src/harness/voice.js';
import { HarnessState } from '../src/harness/state.js';
import { MemoryService } from '../src/memory/service.js';
import { createLocalSettings } from '../src/core/config.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeEngine(overrides = {}) {
  const calls = [];
  return {
    name: 'fake-fast-wake',
    reason: '',
    capabilities: { wake: true, ptt: true, speak: true, interrupt: true, offline: true, fastWake: true },
    calls,
    startWake(handler) { calls.push('startWake'); this.wakeHandler = handler; },
    stopWake() { calls.push('stopWake'); },
    startPtt(handler) { calls.push('startPtt'); this.pttHandler = handler; },
    stopPtt() { calls.push('stopPtt'); },
    speak(text, { onDone } = {}) { calls.push(`speak:${text}`); this.lastDone = onDone; },
    stopSpeak() { calls.push('stopSpeak'); },
    ...overrides,
  };
}

function harness(config = {}) {
  const events = new EventEmitter();
  const emitted = [];
  const sent = [];
  events.on('chat.event', (event) => emitted.push(event));
  const voice = {
    enabled: true,
    wakeWord: '小坚果',
    wakeReply: '在的',
    autoSpeak: true,
    chatEnabled: true,
    directChat: false,
    consoleOnly: true,
    continuous: false,
    bargeIn: true,
    echoGuard: true,
    ttsProvider: 'edge',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    edgeRate: 8,
    ...config,
  };
  const chat = {
    active: null,
    stop() { this.active = null; },
    send({ text }) {
      sent.push(text);
      chat.active = { runId: 'test-run' };
      return { runId: 'test-run', userMessage: { role: 'user', text } };
    },
  };
  const core = {
    state: { voice: () => voice },
    chat,
    events,
    paths: { dataDir: tmpdir() },
    logger: silent,
  };
  return { core, chat, events, emitted, sent, voice };
}

function build(t, { config = {}, leaseMs = 600 } = {}) {
  const h = harness(config);
  const engine = fakeEngine();
  const service = new VoiceService({ core: h.core, engine, wakeAckDelayMs: 5, consoleLeaseMs: leaseMs });
  t.after(() => service.stop());
  return { ...h, engine, service };
}

test('中控台不在场：按键说话直接被拒，绝不开麦', (t) => {
  const { service, engine } = build(t);
  assert.throws(() => service.startPtt(30), /中控台/);
  assert.equal(engine.calls.includes('startPtt'), false, '不在场时不能启动识别进程');
  assert.equal(service.status().ptt, false);
});

test('桌面默认在场租约留足宽限：3 秒心跳配 45 秒租约，冷启动/切屏抖动不误重启', () => {
  const h = harness();
  const service = new VoiceService({ core: h.core, engine: fakeEngine() });
  try {
    assert.equal(service.consoleLeaseMs, 45_000);
    assert.equal(service.consoleSweepMs, 3_000);
  } finally {
    service.stop();
  }
});

test('中控台不在场：引擎送来的语音一律不处理，不会发进对话', (t) => {
  const { service, sent } = build(t);
  service.onEngineEvent({ type: 'text', text: '这是一段不该被听见的谈话' });
  assert.equal(sent.length, 0, '没有中控台就不该有语音进对话');
  assert.equal(service.status().lastHeard, '');
});

test('中控台在场：带 clientId 的心跳维持监听；心跳断掉就自己释放麦克风', async (t) => {
  const { service, engine } = build(t);
  service.setConsolePresence({ open: true, focused: true, clientId: 'deck-1' });
  assert.equal(service.status().running, true, '中控台在场就该开始监听');
  assert.equal(engine.calls.includes('startWake'), true);

  // 心跳断了：中控台窗口被关掉/崩溃/进程被杀时不会有人来报「我关了」。
  await sleep(900);
  assert.equal(service.status().running, false, '心跳断了必须自己停掉监听');
  assert.equal(engine.calls.includes('stopWake'), true, '麦克风必须真正释放');
  assert.equal(service.status().consoleOpen, false);
});

test('心跳续上：窗口只是短暂卡顿，麦克风不该被误关', async (t) => {
  const { service } = build(t);
  service.setConsolePresence({ open: true, focused: true, clientId: 'deck-1' });
  for (let i = 0; i < 4; i += 1) {
    await sleep(120);
    service.setConsolePresence({ open: true, focused: true, clientId: 'deck-1' });
  }
  assert.equal(service.status().running, true, '持续心跳期间不能停监听');
});

test('多个中控台：关掉其中一个，另一个还在就不能停监听', async (t) => {
  const { service } = build(t);
  service.setConsolePresence({ open: true, focused: true, clientId: 'deck-1' });
  service.setConsolePresence({ open: true, focused: true, clientId: 'deck-2' });
  service.setConsolePresence({ open: false, focused: false, clientId: 'deck-1' });
  assert.equal(service.status().consoleOpen, true, '还有一个中控台在场');
  assert.equal(service.status().running, true);

  service.setConsolePresence({ open: false, focused: false, clientId: 'deck-2' });
  assert.equal(service.status().consoleOpen, false, '全部关掉才算离场');
  assert.equal(service.status().running, false, '全部关掉必须释放麦克风');
});

test('中控台关闭：正在进行的按键说话也要一起取消', (t) => {
  const { service, engine } = build(t);
  service.setConsolePresence({ open: true, focused: true, clientId: 'deck-1' });
  service.startPtt(30);
  assert.equal(service.status().ptt, true);
  service.setConsolePresence({ open: false, focused: false, clientId: 'deck-1' });
  assert.equal(service.status().ptt, false, '中控台关了，按键说话不能还留着');
  assert.equal(service.status().running, false);
  assert.equal(engine.calls.includes('stopPtt') || engine.calls.includes('stopWake'), true);
});

test('失焦但在场：只预热，不接收也不发送；按键说话是明确手势，放行', (t) => {
  const { service, sent } = build(t);
  service.setConsolePresence({ open: true, focused: false, clientId: 'deck-1' });
  service.onEngineEvent({ type: 'text', text: '背景里的一句话' });
  assert.equal(sent.length, 0, '失焦时背景声不能进对话');

  service.startPtt(30);
  service.onEngineEvent({ type: 'text', text: '按住说话的内容' });
  assert.equal(sent.length, 1, '按键说话是明确意图，失焦也应放行');
});

test('在场心跳过期后：残留的按键说话不能再把话发出去', async (t) => {
  const { service, sent } = build(t);
  service.setConsolePresence({ open: true, focused: true, clientId: 'deck-1' });
  service.startPtt(30);
  await sleep(900);
  assert.equal(service.status().running, false);
  assert.equal(service.status().ptt, false);
  service.onEngineEvent({ type: 'text', text: '你其实并没有打算说的话' });
  assert.equal(sent.length, 0, '中控台已经走了，语音不能再进对话');
});

test('没有 clientId 的老调用方：当作常驻锚点，不做租约回收', async (t) => {
  const { service } = build(t);
  service.setConsolePresence({ open: true, focused: true });
  await sleep(900);
  assert.equal(service.status().running, true, '不带 clientId 的调用方不受心跳租约约束');
});

test('发送失败后，同一句话要能再发一次：不能被当成重复幻听静默吞掉', async (t) => {
  const h = harness();
  const engine = fakeEngine();
  const service = new VoiceService({ core: h.core, engine, wakeAckDelayMs: 5 });
  t.after(() => service.stop());
  service.setConsolePresence({ open: true, focused: true, clientId: 'deck-1' });
  service.start();
  service.onEngineEvent({ type: 'ready', device: '测试麦克风' });
  service.acknowledgeWake('小坚果', { source: 'kws' });

  let attempts = 0;
  h.core.chat.send = () => {
    attempts += 1;
    return Promise.reject(new Error('模型服务不可用'));
  };
  await service.send('今天天气怎么样', { allowShort: true });
  await sleep(20);
  assert.equal(attempts, 1, '第一次确实发过');
  assert.equal(service.status().lastError.includes('发送失败'), true, '第一次要有失败提示');

  await service.send('今天天气怎么样', { allowShort: true });
  await sleep(20);
  assert.equal(attempts, 2, '失败后同一句话必须能重发，不能 15 秒内被去重键吞掉');
});

test('consoleOnly / directChat 是内部底线：外部改不坏', () => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-voice-'));
  const settings = createLocalSettings({ deviceName: '测试机' });
  const paths = { oplog: join(home, 'ops.jsonl'), snapshot: join(home, 'snap.json') };
  const memory = new MemoryService({ paths, deviceId: settings.device.id, logger: silent }).open();
  const state = new HarnessState({ memory, settings, logger: silent });
  state.ensure();
  state.updateVoice({ consoleOnly: false, directChat: true });
  assert.equal(state.voice().consoleOnly, true, '不能把麦克风改成「不只在中控台监听」');
  assert.equal(state.voice().directChat, false, '不能打开「听到什么就发什么」');
  state.updateVoice({ chatEnabled: true, continuous: true });
  assert.equal(state.voice().consoleOnly, true);
  assert.equal(state.voice().directChat, false);
  rmSync(home, { recursive: true, force: true });
});

test('中控台前端：空格是「按住说话」，小球是「等唤醒词」，两套语义不能混', () => {
  const source = readFileSync(new URL('../src/web/command-deck.js', import.meta.url), 'utf8');
  // 空格按下 → 按住说话（PTT），松开 → 停；不能复用「等唤醒词」的小球逻辑。
  assert.match(source, /startPushToTalk\(\)/, '空格/长按应走独立的按住说话路径');
  assert.match(source, /function startPushToTalk/, '必须有独立的按住说话实现');
  assert.doesNotMatch(
    source,
    /keydown[\s\S]{0,200}?if \(!state\.voice\?\.ptt\) startVoice\(\)/,
    '空格键不能再调用小球的 startVoice（否则松手退不出）',
  );
  // 小球 → 进入「等待唤醒词」，绝不开麦免唤醒词发送。
  assert.match(source, /state\.voiceArmed = true/, '点小球应进入等待唤醒词状态');
  assert.match(
    source,
    /if \(!status\.running\) \{[\s\S]{0,260}?api\('\/api\/voice\/arm'/,
    '只有常驻监听没跑起来时，才允许退回一次按键说话',
  );
});
