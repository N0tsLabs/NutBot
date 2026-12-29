import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessState } from '../src/harness/state.js';
import {
  VoiceService,
  configuredWakeReply,
  isDismissCommand,
  isFollowUpUsable,
  looksLikeWakeOnlyMishear,
  parseWake,
  parseWakeSpoken,
} from '../src/harness/voice.js';
import { MemoryService } from '../src/memory/service.js';
import { createLocalSettings } from '../src/core/config.js';
import { createLogger } from '../src/core/logger.js';
import { buildKwsKeywordLines, encodeKwsKeyword, fastWakeWordList, parseKwsTokens } from '../src/voice/kws-keywords.mjs';

const TOKENS_FILE = new URL('../assets/voice/models/kws-zipformer-wenetspeech-3.3M/tokens.txt', import.meta.url);
const TOKENS_TEXT = readFileSync(TOKENS_FILE, 'utf8');
const TOKENS = parseKwsTokens(TOKENS_TEXT);
const silent = createLogger('test', { level: 'silent' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tick = () => new Promise((resolve) => setImmediate(resolve));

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
  const payloads = [];
  const calls = { chatStops: 0 };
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
    stop() {
      calls.chatStops += 1;
      this.active = null;
    },
    send(input) {
      sent.push(input.text);
      payloads.push({ ...input });
      chat.active = { runId: 'test-run' };
      return { runId: 'test-run', userMessage: { role: 'user', text: input.text } };
    },
  };
  const core = {
    state: { voice: () => voice },
    chat,
    events,
    paths: { dataDir: tmpdir() },
    logger: silent,
  };
  return { core, chat, events, emitted, sent, payloads, calls, voice };
}

function serviceOnly(t, config = {}, options = {}) {
  const h = harness(config);
  const engine = fakeEngine();
  const service = new VoiceService({ core: h.core, engine, wakeAckDelayMs: options.ackDelay ?? 12 });
  service.setConsolePresence({ open: true, focused: true });
  if (options.start !== false) {
    service.start();
    service.onEngineEvent({ type: 'ready', device: '测试麦克风' });
  }
  t.after(() => service.stop());
  return { ...h, engine, service };
}

const liveService = (t, config = {}, options = {}) => serviceOnly(t, config, options);
const speaks = (emitted) => emitted.filter((event) => event.type === 'voice.speak');
const acks = (emitted) => speaks(emitted).filter((event) => event.ack === true);
const replies = (emitted) => speaks(emitted).filter((event) => !event.ack);
const stops = (emitted) => emitted.filter((event) => event.type === 'voice.stop');

function replyEvent(runId, text, sessionId = 'main') {
  return {
    type: 'message',
    sessionId,
    message: { role: 'assistant', kind: 'text', text, runId, sessionId },
  };
}

async function wakeAndAck(t, service, emitted, source = 'kws', text = '小坚果') {
  service.onEngineEvent({ type: 'wake', text, source });
  await sleep((service.wakeAckDelayMs || 0) + 15);
  return acks(emitted).at(-1);
}

test('唤醒词热词编码：小坚果 → 模型拼音 token，近音别名只扩安全的长词', () => {
  assert.equal(encodeKwsKeyword('小坚果', TOKENS).line, 'x iǎo j iān g uǒ @小坚果');
  assert.equal(encodeKwsKeyword('小豆', TOKENS).line, 'x iǎo d òu @小豆');
  assert.equal(encodeKwsKeyword('贾维斯', TOKENS).line, 'j iǎ w éi s ī @贾维斯');
  assert.equal(encodeKwsKeyword('Hello', TOKENS), null, '非中文不能假装能走拼音热词模型');

  const fast = fastWakeWordList('小坚果');
  assert.ok(fast.includes('小坚果'));
  assert.ok(fast.includes('小结果'));
  assert.ok(fast.includes('小仙果'));
  assert.ok(!fast.includes('小结'), '高频普通词不能进常驻热词');
  assert.deepEqual(fastWakeWordList('小豆'), ['小豆'], '两字短词不自动扩近音');

  const built = buildKwsKeywordLines('小坚果,小豆', TOKENS_TEXT);
  assert.deepEqual(built.words, ['小坚果', '小豆']);
  assert.deepEqual(built.skipped, []);
  assert.equal(built.content.trim().split('\n').length, 2);
  const unsupported = buildKwsKeywordLines('小坚果,Hello', TOKENS_TEXT);
  assert.deepEqual(unsupported.skipped, ['Hello']);
  assert.match(unsupported.content, /@小坚果/);
});

test('语音配置：默认小坚果/在的，自定义应答持久化，留空可关闭，重启后仍在', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-voice-config-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const settings = createLocalSettings({ deviceName: '测试机' });
  const paths = { oplog: join(home, 'ops.jsonl'), snapshot: join(home, 'snap.json') };
  const memory = new MemoryService({ paths, deviceId: settings.device.id, logger: silent }).open();
  const state = new HarnessState({ memory, settings, logger: silent });
  state.ensure();

  assert.deepEqual(
    { wakeWord: state.voice().wakeWord, wakeReply: state.voice().wakeReply },
    { wakeWord: '小坚果', wakeReply: '在的' },
  );
  state.updateVoice({ wakeReply: '  我在呢\n请讲  ' });
  assert.equal(state.voice().wakeReply, '我在呢 请讲');
  state.updateVoice({ wakeWord: '小坚果,坚果' });
  assert.equal(state.voice().wakeReply, '我在呢 请讲', '只改唤醒词不能丢掉自定义应答');
  state.updateVoice({ wakeReply: '' });
  assert.equal(state.voice().wakeReply, '', '显式留空表示关闭');
  assert.equal(state.voice().wakeWord, '小坚果,坚果');
  state.updateVoice({ wakeReply: '很'.repeat(80) });
  assert.equal(state.voice().wakeReply.length, 40);
  state.updateVoice({ wakeWord: '' });
  assert.equal(state.voice().wakeWord, '小坚果');
  assert.equal(configuredWakeReply({}), '在的');
  memory.close?.();
});

test('连续说话：KWS 命中先进入接话，不抢着播应答；后半句命令直接送进对话', async (t) => {
  const { service, emitted, sent } = liveService(t, { wakeReply: '我在，请讲' }, { ackDelay: 35 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  assert.equal(service.status().phase, 'listening');
  assert.equal(acks(emitted).length, 0);
  assert.equal(service.status().wakeStats.detected, 1);
  assert.equal(service.status().wakeStats.replied, 0, '命令还没说完，不应提前算已应答');
  assert.deepEqual(sent, [], '唤醒本身绝不调用模型');

  // 用户没有停顿：流式预览已经出现后半句，30ms 防抖到时也不能插嘴。
  service.onEngineEvent({ type: 'partial', text: '小坚果给我去看一下浏览器' });
  await sleep(55);
  assert.equal(acks(emitted).length, 0, '连续下命令不能播放应答盖住用户');
  assert.equal(service.status().wakeStats.replied, 0);

  // 同一句的整句识别仍负责提取命令；已经进入本句的唤醒不计第二次。
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果给我去看一下浏览器' });
  assert.deepEqual(sent, ['给我去看一下浏览器']);
  assert.equal(service.status().phase, 'thinking');
  assert.equal(speaks(emitted).length, 0);
  assert.equal(service.status().wakeStats.detected, 1);
  assert.equal(service.status().lastWake.source, 'kws');

  // 热词事件晚于预览到达：命中前预览里已经有「小坚果 + 命令」，也不能补播应答。
  const late = liveService(t, {}, { ackDelay: 15 });
  late.service.onEngineEvent({ type: 'partial', text: '小坚果打开浏览器' });
  late.service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(30);
  assert.equal(acks(late.emitted).length, 0, '命中前预览已有后半句时同样视为连续说话');
  late.service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果打开浏览器' });
  assert.deepEqual(late.sent, ['打开浏览器']);
  assert.equal(sent.length, 1);
});

test('唤醒词与正文切割：只送唤醒词后的正文；小苹果等误写不长按唤醒词、不把唤醒词送进对话', async (t) => {
  // 纯规则：近形纠错只在 KWS 已确认这一句唤醒时剥首段，不能单独唤醒。
  assert.deepEqual(parseWakeSpoken('小苹果，给我打开浏览器', '小坚果'), { woke: true, command: '给我打开浏览器', approximate: true });
  assert.equal(looksLikeWakeOnlyMishear('小苹果', '小坚果'), true);
  assert.equal(looksLikeWakeOnlyMishear('小苹果是谁唱的', '小坚果'), false);
  assert.equal(parseWakeSpoken('小苹果', '小坚果').woke, true);
  assert.equal(parseWake('小苹果', '小坚果').woke, false, '普通 ASR 路径不能用近形误写单独唤醒');

  const { service, emitted, sent } = liveService(t, {}, { ackDelay: 10 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  // ASR 把句首小坚果写成小苹果，但正文完整：只剥误写首段，后续正文一次送出。
  service.onEngineEvent({ type: 'partial', text: '小苹果给我打开浏览器' });
  await sleep(25);
  assert.equal(acks(emitted).length, 0, '同句有正文时不播应答');
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小苹果，给我打开浏览器' });
  assert.deepEqual(sent, ['给我打开浏览器'], '对话里不能出现半点唤醒词误写');
  const heard = emitted.filter((event) => event.type === 'voice.heard');
  assert.equal(heard.at(-1).text, '给我打开浏览器', '实时展示给用户的也是切割后的正文');
  assert.equal(heard.at(-1).wake, true);
  assert.equal(service.status().lastHeard, '给我打开浏览器');

  // 只喊唤醒词但 ASR 写成小苹果：KWS 可让本地应答响一次，但绝不能把“小苹果”当正文送进去。
  const bare = liveService(t, {}, { ackDelay: 10 });
  bare.service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(25);
  const bareAck = acks(bare.emitted)[0];
  assert.equal(bareAck.text, '在的');
  bare.service.doneSpeaking(bareAck.speechId);
  bare.service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小苹果' });
  assert.deepEqual(bare.sent, [], '单独的唤醒词误写绝不当成第一句命令');
  assert.equal(bare.emitted.filter((event) => event.type === 'voice.heard').length, 1, '只保留 KWS 唤醒提示，不把小苹果展示为正文');
  assert.equal(bare.service.status().lastHeard, '小坚果');

  // 唤醒后真正要说的下一句：问号/单字噪声丢弃；有效正文在停顿端点后一次性发送。
  bare.service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '？' });
  assert.deepEqual(bare.sent, []);
  assert.equal(isFollowUpUsable('？', '小坚果'), false);
  assert.equal(isFollowUpUsable('好', '小坚果'), true);
  assert.equal(isFollowUpUsable('小苹果', '小坚果'), false);
  bare.service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '帮我打开浏览器' });
  assert.deepEqual(bare.sent, ['帮我打开浏览器'], '唤醒后下一段有效正文只发一次');
  assert.equal(bare.emitted.filter((event) => event.type === 'voice.heard').at(-1).text, '帮我打开浏览器');
});

test('环境里中途提及唤醒词触发 KWS 时：不播应答、不把环境后半句发送到对话，整段作废并回到待机', async (t) => {
  const { service, emitted, sent } = liveService(t, {}, { ackDelay: 25 });
  service.onEngineEvent({ type: 'partial', text: '今天小坚果怎么样' });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  assert.equal(service.pendingAck?.spoken, false);
  service.onEngineEvent({ type: 'partial', text: '今天小坚果怎么样' });
  assert.equal(service.pendingWakeAmbient, true);
  await sleep(40);
  assert.equal(acks(emitted).length, 0, '预览表明是句中提及，短停顿不能播应答');
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '今天小坚果怎么样' });
  assert.deepEqual(sent, [], '环境提及后的整句不能当命令');
  assert.match(service.status().lastIgnoredWakeText, /环境提及/);
  assert.equal(service.status().awaitingUntil, undefined);
  assert.equal(service.awaitingUntil, 0);
  assert.equal(service.conversationUntil, 0);
  assert.equal(service.phase, 'idle');
  assert.equal(sent.length, 0);
  // 丢弃段之后环境声不再被当成接话窗口内容；下一次真实唤醒可重新工作。
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '随便说点什么' });
  assert.deepEqual(sent, []);
  assert.equal(service.status().lastHeard, '小坚果', '待机环境声不进入识别展示');
  service.lastWakeAt = Date.now() - 1500;
  service.onEngineEvent({ type: 'partial', text: '小坚果' });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(40);
  assert.equal(acks(emitted).length, 1, '误触发被丢弃后，下一次真实唤醒仍能正常应答');
});

test('停顿接话：只喊小坚果，停下后用自定义本地音色应答；随后可直接说下一句', async (t) => {
  const { service, emitted, sent } = liveService(t, { wakeReply: '我在，请讲' }, { ackDelay: 12 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  assert.equal(acks(emitted).length, 0, '给用户一个短停顿判断是否继续说');
  await sleep(25);
  const first = acks(emitted);
  assert.equal(first.length, 1);
  assert.equal(first[0].text, '我在，请讲');
  assert.equal(first[0].local, true, '唤醒应答标记为本地音频，不交给在线 Edge');
  assert.match(first[0].speechId, /^speech-\d+$/);
  assert.deepEqual(sent, [], '唤醒应答不调用大模型');
  assert.equal(service.status().phase, 'speaking');
  assert.equal(service.status().lastWake.replyMs >= 12, true);
  assert.equal(service.status().wakeStats.replied, 1);

  // 应答期间到达同一句的最终识别「小坚果」：不重复应答；播完后仍保留接话窗口。
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果' });
  assert.equal(acks(emitted).length, 1);
  assert.equal(service.doneSpeaking(first[0].speechId), true);
  assert.equal(service.status().phase, 'listening');

  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '现在几点了' });
  assert.deepEqual(sent, ['现在几点了']);
  assert.equal(service.status().phase, 'thinking');
});

test('连续说话但应答已经起播：预览出现后半句时立即停掉应答并继续等命令', async (t) => {
  const { service, emitted, sent } = liveService(t, { wakeReply: '在的' }, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  const ack = acks(emitted)[0];
  assert.equal(ack.text, '在的');
  assert.equal(service.speakingKind, 'ack');
  const stopsBefore = stops(emitted).length;

  service.onEngineEvent({ type: 'partial', text: '小坚果，帮我查一下明天的会议' });
  assert.equal(service.status().speaking, false, '应答不能在用户继续说话时还占着扬声器');
  assert.equal(service.status().phase, 'listening');
  assert.ok(stops(emitted).length > stopsBefore, '必须通知网页停掉应答音频');
  assert.equal(service.doneSpeaking(ack.speechId), false, '已停掉的应答不能再回执结束新一轮');

  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果，帮我查一下明天的会议' });
  assert.deepEqual(sent, ['帮我查一下明天的会议']);
  assert.equal(acks(emitted).length, 1, '只播过那一次，最终命令不会再补一声应答');
});

test('应答文案：自定义原样播报；留空或关闭自动朗读则立即无声进入聆听', async (t) => {
  const custom = liveService(t, { wakeReply: '嗯，你说' }, { ackDelay: 5 });
  custom.service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  assert.equal(acks(custom.emitted)[0].text, '嗯，你说');
  assert.equal(custom.service.status().wakeReply, '嗯，你说');

  for (const config of [{ wakeReply: '' }, { wakeReply: '在的', autoSpeak: false }]) {
    const silentCase = liveService(t, config, { ackDelay: 5 });
    silentCase.service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
    assert.equal(silentCase.service.status().phase, 'listening');
    assert.equal(silentCase.service.status().wakeReplyEnabled, config.wakeReply !== '');
    await sleep(20);
    assert.equal(speaks(silentCase.emitted).length, 0);
    assert.equal(silentCase.service.status().wakeStats.detected, 1);
    assert.equal(silentCase.service.status().wakeStats.replied, 0);
  }
});

test('近音唤醒：小结果通过 KWS 命中同样走停顿判断并规范显示为小坚果', async (t) => {
  const { service, emitted } = liveService(t, {}, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小结果', source: 'kws' });
  assert.equal(emitted.filter((event) => event.type === 'voice.heard').at(-1).text, '小坚果');
  assert.equal(service.status().phase, 'listening');
  await sleep(20);
  assert.equal(acks(emitted)[0].text, '在的');
  assert.equal(service.status().lastWake.word, '小坚果');
});

test('流式兜底：漏检 KWS 时预览稳定也能唤醒；随后 KWS/最终结果不重复，连续命令不插嘴', async (t) => {
  const { service, emitted, sent } = liveService(t, {}, { ackDelay: 20 });
  service.onEngineEvent({ type: 'partial', text: '小坚果' });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'stream' });
  assert.equal(service.status().lastWake.source, 'stream');
  assert.equal(acks(emitted).length, 0, '流式命中同样先等短停顿');
  service.onEngineEvent({ type: 'partial', text: '小坚果帮我打开浏览器' });
  await sleep(35);
  assert.equal(acks(emitted).length, 0);
  assert.equal(service.status().wakeStats.detected, 1);
  assert.equal(service.status().wakeStats.replied, 0);

  // 热词模型稍后也报了同一个词：800ms 内只算一次、不排应答。
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  assert.equal(service.status().wakeStats.detected, 1);
  assert.equal(speaks(emitted).length, 0);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果帮我打开浏览器' });
  assert.deepEqual(sent, ['帮我打开浏览器']);
  assert.equal(service.status().wakeStats.detected, 1);
  assert.equal(speaks(emitted).length, 0);
});

test('一口气唤醒并下命令：已起播的应答不掐断，模型回复排在应答之后，旧回执被忽略', async (t) => {
  const { service, events, emitted, sent } = liveService(t, {}, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  const ack = acks(emitted)[0];
  assert.equal(ack.text, '在的');
  const stopCountBefore = stops(emitted).length;

  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果现在几点了' });
  assert.deepEqual(sent, ['现在几点了']);
  assert.equal(acks(emitted).length, 1, '整句识别不重复应答');
  assert.equal(stops(emitted).length, stopCountBefore, '发命令不能主动掐断已起播的应答');
  assert.equal(service.status().speaking, true);

  events.emit('chat.event', replyEvent('test-run', '现在十二点。'));
  const all = speaks(emitted);
  assert.deepEqual(all.map((item) => item.text), ['在的', '现在十二点。']);
  assert.ok(!all[1].ack);
  assert.equal(all[1].local, undefined, '普通回复仍可按配置使用在线音色');
  assert.notEqual(all[1].speechId, ack.speechId);
  assert.equal(service.status().speaking, true);
  assert.equal(service.doneSpeaking(ack.speechId), false, '应答旧回执不能结束新回复');
  assert.equal(service.doneSpeaking(all[1].speechId), true);
  assert.equal(service.status().phase, 'idle');
});

test('应答先播完、模型还在想：保持思考态，不错误退回聆听；后续回复仍可正常播报', async (t) => {
  const { service, events, emitted, sent, calls } = liveService(t, {}, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  const ack = acks(emitted)[0];
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果打开浏览器' });
  assert.deepEqual(sent, ['打开浏览器']);
  assert.equal(service.doneSpeaking(ack.speechId), true);
  assert.equal(service.status().speaking, false);
  assert.equal(service.status().phase, 'thinking');
  assert.equal(service.doneSpeaking(ack.speechId), false, '同一条音频只能回执一次');

  events.emit('chat.event', replyEvent('test-run', '好的，正在打开。'));
  const reply = speaks(emitted).at(-1);
  assert.equal(reply.text, '好的，正在打开。');
  assert.ok(!reply.ack);
  assert.equal(calls.chatStops, 0);
  service.doneSpeaking(reply.speechId);
  events.emit('chat.event', { type: 'run.end', sessionId: 'main', runId: 'test-run', ok: true });
  assert.equal(service.status().phase, 'idle');
});

test('PTT-only：常驻监听关闭时也能接收回复并朗读完整一轮，不再卡在思考态', async (t) => {
  const { service, engine, emitted, events, sent } = liveService(t, { enabled: false }, { start: false });
  assert.equal(service.bound, false);
  const started = service.startPtt(25);
  assert.equal(started.ptt, true);
  assert.equal(service.bound, true, 'PTT 必须自己订阅回复事件');
  assert.equal(service.status().running, false);
  let drains = 0;
  let killed = 0;
  engine.drainPtt = () => { drains += 1; return true; };
  engine.stopPtt = () => { killed += 1; };
  const released = service.stopPtt();
  assert.equal(released.draining, true, '松手先请求冲刷尾句，而不是立即强杀识别器');
  assert.equal(released.ptt, true);
  assert.equal(drains, 1);
  assert.equal(killed, 0);
  // 上一轮还在等尾句时用户又按下说话：旧收尾必须让位，新一轮不能被旧进程退出事件清掉。
  const restarted = service.startPtt(25);
  assert.equal(restarted.ptt, true);
  assert.equal(service.pttDraining, false);
  assert.equal(killed, 1, '重入时独立监听会先终止旧的退出中进程，再启动新 PTT');
  engine.pttHandler({ type: 'text', grammar: 'ptt', text: '打开浏览器' });
  assert.deepEqual(sent, ['打开浏览器']);
  assert.equal(service.status().phase, 'thinking');
  assert.equal(service.pttActive, false);
  engine.pttHandler({ type: 'exit', mode: 'ptt', code: 0 });
  assert.equal(killed, 1, '自然收尾不需要额外 taskkill');

  events.emit('chat.event', replyEvent('test-run', '好的，已经打开浏览器。'));
  const reply = replies(emitted).at(-1);
  assert.equal(reply?.text, '好的，已经打开浏览器。');
  assert.equal(service.status().phase, 'speaking');
  assert.equal(service.doneSpeaking(reply.speechId), true);
  assert.equal(service.status().phase, 'idle');
  events.emit('chat.event', { type: 'run.end', sessionId: 'main', runId: 'test-run', ok: true });
  assert.equal(service.voiceRunId, '');
});

test('取消后的旧命令不会在冲突重试里偷偷重发，也不会绑定成新的语音 run', async (t) => {
  const h = harness();
  const attempts = [];
  h.chat.send = ({ text }) => {
    attempts.push(text);
    if (attempts.length === 1) throw new Error('另一个回合正在执行，请先完成或停止');
    return { runId: 'late-run' };
  };
  const service = new VoiceService({ core: h.core, engine: fakeEngine(), wakeAckDelayMs: 5 });
  service.setConsolePresence({ open: true, focused: true });
  service.start();
  t.after(() => service.stop());
  const pending = service.send('第一条语音命令');
  await sleep(30);
  assert.deepEqual(attempts, ['第一条语音命令']);
  service.interrupt();
  await pending;
  await sleep(320);
  assert.deepEqual(attempts, ['第一条语音命令'], '取消后等待中的 250ms 重试不能再次调用 chat.send');
  assert.equal(service.voiceRunId, '');
  assert.equal(service.pendingCommand, false);
});

test('唤醒可打断旧语音回合：先停旧朗读/模型，再在停顿后本地应答', async (t) => {
  const { service, events, emitted, chat, engine, calls, sent } = liveService(t, {}, { ackDelay: 10 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(25);
  const oldAck = acks(emitted)[0];
  service.doneSpeaking(oldAck.speechId);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果帮我查天气' });
  assert.deepEqual(sent, ['帮我查天气']);
  events.emit('chat.event', replyEvent('test-run', '这是上一轮很长的一段回答。'));
  const oldReply = replies(emitted).at(-1);
  assert.equal(chat.active.runId, 'test-run');

  service.lastWakeAt = Date.now() - 1500;
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  assert.equal(calls.chatStops, 1);
  assert.ok(engine.calls.includes('stopSpeak'));
  assert.equal(service.doneSpeaking(oldReply.speechId), false);
  assert.equal(service.status().phase, 'listening');
  await sleep(25);
  const latest = acks(emitted).at(-1);
  assert.equal(latest.text, '在的');
  assert.notEqual(latest.speechId, oldReply.speechId);
  assert.equal(service.status().speaking, true);
  assert.equal(service.voiceRunId, '');
});

test('ASR 兜底：KWS/流式都没命中时整句结果仍可唤醒；带命令时直接收下命令并本地应答一次', async (t) => {
  const { service, emitted, sent } = liveService(t, {}, { ackDelay: 50 });
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小结果，打开浏览器' });
  assert.deepEqual(sent, ['打开浏览器']);
  const first = acks(emitted);
  assert.equal(first.length, 1, '整句已经确认停顿，直接走本地应答');
  assert.equal(first[0].local, true);
  assert.equal(service.status().lastWake.source, 'asr');
  assert.equal(service.status().phase, 'speaking');
  assert.equal(service.doneSpeaking(first[0].speechId), true);
  assert.equal(service.status().phase, 'thinking');

  const bare = liveService(t, {}, { ackDelay: 50 });
  bare.service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果' });
  assert.equal(acks(bare.emitted).length, 1, '只叫名字的整句兜底也立即回应');
  assert.deepEqual(bare.sent, []);
});

test('回声保护：只拦正在播放或刚结束的相近文本，不再吞掉回复播完后的重复命令', async (t) => {
  const { service, emitted, sent } = liveService(t, {}, { ackDelay: 5 });
  service.speakClient('好的，打开浏览器。');
  const oldReply = replies(emitted).at(-1);
  assert.ok(oldReply);

  // 播放中仍可拦住高度相似的自回声。
  service.awaitingUntil = Date.now() + 8000;
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '打开浏览器' });
  assert.deepEqual(sent, [], '播放中相似文本仍按回声过滤');
  assert.equal(service.doneSpeaking(oldReply.speechId), true);
  // 历史回复仍然保留用于极短尾音窗口，但过了 600ms 绝不能再拦真实命令。
  await sleep(700);
  service.awaitingUntil = Date.now() + 8000;
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '打开浏览器' });
  assert.deepEqual(sent, ['打开浏览器'], '刚答完“打开浏览器”后用户再说同样命令必须能执行');
  const detectedBeforeAck = service.status().wakeStats.detected;
  service.lastWakeAt = Date.now() - 1500;
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  assert.equal(acks(emitted).at(-1).text, '在的');
  service.onEngineEvent({ type: 'wake', text: '在的', source: 'kws' });
  assert.equal(service.status().wakeStats.detected, detectedBeforeAck + 1, '短应答自身的回声不能二次唤醒');
});

test('回声保护：旧回复里提到小坚果不会吞掉下一轮真实唤醒；PTT 明确绕过回声历史', async (t) => {
  const { service, emitted, sent } = liveService(t, {}, { ackDelay: 5 });
  service.speakClient('我是小坚果。');
  const oldReply = replies(emitted).at(-1);
  service.doneSpeaking(oldReply.speechId);
  await sleep(700);
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  assert.equal(service.status().wakeStats.detected, 1, '回复播完后不能再因旧文本把真实唤醒当回声');
  await sleep(20);
  assert.equal(acks(emitted).at(-1).text, '在的');
  service.doneSpeaking(acks(emitted).at(-1).speechId);

  // PTT 是明确按键意图：就算上一段回复刚刚说了同样内容，也必须收下。
  service.speakClient('好的，打开浏览器。');
  const newer = replies(emitted).at(-1);
  service.startPtt(25);
  assert.equal(service.status().speaking, false);
  assert.equal(service.doneSpeaking(newer.speechId), false);
  service.handleText('打开浏览器');
  assert.deepEqual(sent, ['打开浏览器']);
});

test('KWS 重复触发去抖，但两次独立呼唤都会在停顿后应答', async (t) => {
  const { service, emitted } = liveService(t, {}, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  assert.equal(service.status().wakeStats.detected, 1, '同一瞬间重复事件只算一次');
  assert.equal(acks(emitted).length, 1);
  // 模拟一秒多后的第二次真实呼唤。
  service.doneSpeaking(acks(emitted)[0].speechId);
  service.lastWakeAt = Date.now() - 1500;
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  assert.equal(service.status().wakeStats.detected, 2);
  assert.equal(acks(emitted).length, 2);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果' });
  assert.equal(acks(emitted).length, 2, '第二句的最终识别仍不重复应答');
});

test('重复命令：助手完整答过一轮后再问同样的话照常发送，不靠误吞来防回声', async (t) => {
  const { service, events, emitted, sent } = liveService(t, {}, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  service.doneSpeaking(acks(emitted).at(-1).speechId);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果现在几点了' });
  assert.deepEqual(sent, ['现在几点了']);
  events.emit('chat.event', replyEvent('test-run', '好的，现在几点了我来查一下。'));
  const firstReply = replies(emitted).at(-1);
  service.doneSpeaking(firstReply.speechId);
  events.emit('chat.event', { type: 'run.end', sessionId: 'main', runId: 'test-run', ok: true });
  await sleep(650);

  // 用户再次真实呼唤，并且又说同一句话；不能被旧回复的文本重合误判为回声。
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果现在几点了' });
  assert.deepEqual(sent, ['现在几点了', '现在几点了']);
  assert.equal(acks(emitted).length, 2);
});

test('文字指纹不再充当语音门禁：录入过完全不相关的句子，真实命令和 PTT 仍照常通过', async (t) => {
  const fingerprint = JSON.stringify({ '#你好': 1, '@你': 1, '@好': 1 });
  const { service, emitted, sent } = liveService(t, {
    voiceprintEnabled: true,
    voiceprintPrint: fingerprint,
    voiceprintThreshold: 0.6,
  }, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果' });
  service.doneSpeaking(acks(emitted)[0].speechId);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '帮我打开浏览器' });
  assert.deepEqual(sent, ['帮我打开浏览器']);
  assert.equal(emitted.some((event) => event.type === 'voice.voiceprint'), false);
});

test('自动朗读只跟随语音发起的主会话回合；后台任务、他人会话和旧 runId 都不抢扬声器', async (t) => {
  const { service, events, emitted, sent } = liveService(t, {}, { ackDelay: 5 });
  // 未由语音触发时，即使主会话打字产生了助手消息也不自动朗读。
  events.emit('chat.event', replyEvent('typed-run', '这是打字得到的回复。'));
  assert.equal(speaks(emitted).length, 0, '没有语音 runId 不应出声');

  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  service.doneSpeaking(acks(emitted).at(-1).speechId);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果查看任务' });
  assert.deepEqual(sent, ['查看任务']);
  assert.equal(service.voiceRunId, 'test-run');

  events.emit('chat.event', replyEvent('test-run', '来自任务子会话的进度', 'task-123'));
  events.emit('chat.event', replyEvent('test-run', '来自手机的文本', 'phone-device'));
  events.emit('chat.event', replyEvent('old-run', '上一轮迟到的回复'));
  assert.equal(replies(emitted).length, 0, '非主会话和旧 run 的文本都不能被朗读');

  events.emit('chat.event', replyEvent('test-run', '好的，任务正常。'));
  const reply = replies(emitted);
  assert.deepEqual(reply.map((item) => item.text), ['好的，任务正常。']);
  events.emit('chat.event', { type: 'run.end', sessionId: 'main', runId: 'test-run', ok: true });
  assert.equal(service.voiceRunId, '');
  assert.equal(service.doneSpeaking(reply[0].speechId), true);
  assert.equal(service.status().phase, 'idle');
});

test('关闭自动朗读时也按语音 runId 收尾，不被其它会话的文本提前结束思考态', async (t) => {
  const { service, emitted, events, sent } = liveService(t, { autoSpeak: false }, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  assert.equal(service.status().phase, 'listening');
  assert.equal(speaks(emitted).length, 0);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果帮我读一下' });
  assert.deepEqual(sent, ['帮我读一下']);
  assert.equal(service.status().phase, 'thinking');
  events.emit('chat.event', replyEvent('other-run', '无关回复'));
  events.emit('chat.event', replyEvent('test-run', '语音这轮的回复', 'task-9'));
  assert.equal(service.status().phase, 'thinking');
  assert.equal(speaks(emitted).length, 0);
  events.emit('chat.event', { type: 'run.end', sessionId: 'main', runId: 'test-run', ok: true });
  assert.equal(service.status().phase, 'listening');
  assert.equal(service.pendingCommand, false);
});

test('bargeIn 开关真正生效：关闭时普通语音不能打断回复，唤醒词/PTT 仍可插话', async (t) => {
  const off = liveService(t, { bargeIn: false, continuous: true }, { ackDelay: 5 });
  off.service.armConversation(120_000);
  off.service.speakClient('好的，正在回复一段很长的话。');
  off.service.handleText('换个话题');
  assert.deepEqual(off.sent, [], 'bargeIn=false 时普通语音不能在回复期间插话');
  assert.equal(off.service.status().speaking, true);

  off.service.handleText('小坚果打开设置');
  assert.deepEqual(off.sent, ['打开设置'], '带唤醒词的明确插话始终允许');
  assert.equal(off.service.speakingKind, 'ack', '旧回复被打断，新唤醒进入本地应答阶段');

  const on = liveService(t, { bargeIn: true, continuous: true }, { ackDelay: 5 });
  on.service.armConversation(120_000);
  on.service.speakClient('好的，正在回复一段很长的话。');
  on.service.handleText('换个话题');
  assert.deepEqual(on.sent, ['换个话题'], 'bargeIn=true 时连续对话窗口内的新语音可以打断');
});

test('中控台失焦只预热监听：不广播或记录部分识别/电平/频谱，也不唤醒应答或执行命令', (t) => {
  const { service, emitted, sent } = liveService(t, {}, { ackDelay: 5 });
  service.setConsolePresence({ open: true, focused: false });
  const before = emitted.length;
  service.onEngineEvent({ type: 'partial', text: '这是失焦时说的话' });
  service.onEngineEvent({ type: 'level', rms: 0.2, peak: 0.4, dc: 0 });
  service.onEngineEvent({ type: 'spectrum', bins: [0.5] });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果打开浏览器' });
  assert.equal(emitted.length, before, '失焦期间不得向界面广播或记录语音诊断内容');
  assert.equal(service.status().lastHeard, '');
  assert.equal(service.status().level, null);
  assert.deepEqual(sent, []);
  assert.equal(speaks(emitted).length, 0, '中控台失焦不能播放应答或自动进入对话');
  assert.equal(service.status().wakeStats.detected, 0);
  assert.equal(service.pendingAck, null);
  service.setConsolePresence({ open: true, focused: true });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  assert.ok(service.pendingAck);
});

test('监听器状态：KWS ready 后允许先唤醒，asr-ready 单独上报；降级只记 warning', (t) => {
  const { service } = serviceOnly(t, {}, { start: false });
  service.start();
  assert.equal(service.status().running, true);
  assert.equal(service.status().asrReady, false);
  service.onEngineEvent({ type: 'ready', device: '麦克风' });
  assert.equal(service.status().phase, 'listening');
  service.onEngineEvent({ type: 'warning', component: 'kws', message: '热词不可用，退回整句' });
  assert.equal(service.status().lastWarning, '热词不可用，退回整句');
  assert.equal(service.status().phase, 'listening', '降级不能把监听打成 error');
  service.onEngineEvent({ type: 'asr-ready' });
  assert.equal(service.status().asrReady, true);
  service.onEngineEvent({ type: 'exit', mode: 'wake', code: 1 });
  assert.equal(service.status().running, false);
  assert.equal(service.status().asrReady, false);
});

test('交互窗口与待机分离：常驻 KWS 就绪不算 engaged，仅唤醒/接话/PTT 等真实交互才激活，窗口过期自动归还待机', async (t) => {
  const { service, emitted, sent } = liveService(t, {}, { ackDelay: 5 });
  assert.equal(service.status().phase, 'listening');
  assert.equal(service.status().engaged, false, '引擎常驻等唤醒词不是活跃对话');
  assert.equal(service.status().engagedUntil, null);

  // 待机环境普通语音即使被整句识别，也不进入界面事件、不更新最近识别、更不算唤醒。
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '随便聊聊天气' });
  assert.equal(emitted.filter((event) => event.type === 'voice.heard').length, 0);
  assert.equal(service.status().lastHeard, '');
  assert.equal(service.status().lastIgnoredWakeText, '随便聊聊天气');
  assert.equal(service.status().engaged, false);
  assert.deepEqual(sent, []);

  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  const wakeHeard = emitted.filter((event) => event.type === 'voice.heard').at(-1);
  assert.equal(wakeHeard.wake, true, 'KWS 唤醒记录必须标记 wake，供前端只在该时刻进入活跃视觉');
  assert.equal(wakeHeard.wakeOnly, true);
  assert.equal(service.status().engaged, true);
  await sleep(20);
  assert.equal(acks(emitted).length, 1);
  service.doneSpeaking(acks(emitted)[0].speechId);
  const waiting = service.status();
  assert.equal(waiting.engaged, true, '应答后的接话窗口内仍属于活跃交互');
  assert.ok(Number.isFinite(Date.parse(waiting.engagedUntil)));
  assert.ok(Date.parse(waiting.engagedUntil) > Date.now() + 5000);

  // 模拟 8 秒接话窗口过去：后台仍 running/listening，但前端可见的 engaged 必须归零。
  service.awaitingUntil = Date.now() - 1;
  const idle = service.status();
  assert.equal(idle.running, true);
  assert.equal(idle.phase, 'listening');
  assert.equal(idle.engaged, false);
  assert.equal(idle.engagedUntil, null);

  // PTT 是明确触发，按下即 engaged；取消/结束后恢复待机。
  service.startPtt(25);
  assert.equal(service.status().engaged, true);
  service.stop();
  assert.equal(service.status().engaged, false);
});

test('语音与外层权限同步：默认需批准；完全权限透传到同一 ChatService，关闭后立即恢复需批准', async (t) => {
  const { service, payloads, sent } = liveService(t, {}, { ackDelay: 5 });
  assert.equal(service.autoApprove, false);
  assert.equal(service.status().autoApprove, false);
  service.handleText('小坚果帮我打开浏览器');
  await sleep(10);
  assert.deepEqual(sent, ['帮我打开浏览器']);
  assert.equal(payloads.at(-1).autoApprove, false, '默认不能静默放大权限');
  service.stop();
  const second = liveService(t, {}, { ackDelay: 5 });
  second.service.setAutoApprove(true);
  assert.equal(second.service.status().autoApprove, true);
  second.service.handleText('小坚果帮我打开浏览器');
  await sleep(10);
  assert.equal(second.payloads.at(-1).autoApprove, true, '完全权限必须跟语音消息一起送进同一轮 ChatService');
  assert.equal(second.payloads.at(-1).interrupt, true);
  second.service.setAutoApprove(false);
  assert.equal(second.service.status().autoApprove, false);
});

test('真机语音回归：分线程后 KWS 与流式兜底都能在整句识别之前唤醒', { skip: process.platform !== 'win32' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-kws-wav-'));
  const wav = join(dir, 'wake.wav');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const synth = spawnSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-Command',
    `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; try{$s.SelectVoice('Microsoft Huihui Desktop')}catch{}; $s.SetOutputToWaveFile('${wav.replace(/'/g, "''")}'); $s.Speak('小坚果'); $s.Dispose()`,
  ], { timeout: 60_000, encoding: 'utf8' });
  if (synth.status !== 0 || !existsSync(wav)) {
    t.skip('这台机器没有可用的中文 SAPI 声音，无法生成声学输入');
    return;
  }
  for (const scenario of [{ source: 'kws', extra: {} }, { source: 'stream', extra: { N0TS_KWS_ENABLED: '0' } }]) {
    const result = spawnSync(process.execPath, [
      'src/voice/sherpa-listen.mjs', 'zh-CN', '小坚果', 'wake',
    ], {
      env: { ...process.env, N0TS_STT_WAV: wav, N0TS_STT_REALTIME: '1', ...scenario.extra },
      timeout: 25_000,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, `${result.stderr}\n${result.stdout.slice(-1800)}`);
    const events = result.stdout.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    const wakes = events.filter((event) => event.type === 'wake' && event.text === '小坚果');
    assert.equal(wakes.length, 1, `${scenario.source} 通道应只广播一次唤醒：${JSON.stringify(wakes)}`);
    assert.equal(wakes[0].source, scenario.source);
    const wakeIndex = events.indexOf(wakes[0]);
    const textIndex = events.findIndex((event) => event.type === 'text' && /小坚果/.test(event.text || ''));
    assert.ok(textIndex > wakeIndex, `${scenario.source} 快通道 wake 必须先于最终整句识别到达`);
    const ready = events.find((event) => event.type === 'ready');
    assert.ok(ready && events.indexOf(ready) < wakeIndex);
  }
});

test('待机实时字幕隔离：未唤醒前 partial 不广播不显示，唤醒后才广播', async (t) => {
  const { service, emitted } = liveService(t, {}, { ackDelay: 5 });
  assert.equal(service.status().phase, 'listening');
  assert.equal(service.status().engaged, false);

  service.onEngineEvent({ type: 'partial', text: '我在旁边自言自语' });
  assert.equal(service.status().partial, '');
  assert.equal(emitted.filter((e) => e.type === 'voice.partial').length, 0);

  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  service.onEngineEvent({ type: 'partial', text: '小坚果帮我打开设置' });
  assert.equal(service.status().partial, '小坚果帮我打开设置');
  assert.ok(emitted.some((e) => e.type === 'voice.partial' && e.text === '小坚果帮我打开设置'));
});

test('唤醒应答回声自录过滤：播完“在的/在呢”被麦克风录进去时自动剥离，不污染用户输入', async (t) => {
  const { service, emitted, sent } = liveService(t, {}, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(25);
  const ack = acks(emitted).at(-1);
  assert.ok(ack);
  service.doneSpeaking(ack.speechId);

  // 纯回声“在呢”不能记录也不发送
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '在呢' });
  assert.deepEqual(sent, []);

  // 混入应答前缀的真实话语“在呢，你是谁”自动剥离“在呢”后发送“你是谁”
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '在呢，你是谁' });
  assert.deepEqual(sent, ['你是谁']);
});

test('声学声纹门禁与 WebRTC AEC PCM 链路：唤醒后屏蔽旁人插话，放行唤醒者本人', async (t) => {
  const { service, sent } = liveService(t, {}, { ackDelay: 5 });
  const receivedPcm = [];
  service.engine.writePcm = (buf) => { receivedPcm.push(buf.length); return true; };

  assert.equal(service.feedPcm(Buffer.alloc(1920)), true);
  assert.equal(service.status().aecActive, true);
  assert.deepEqual(receivedPcm, [1920]);

  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  service.awaitingUntil = Date.now() + 8000;

  // 旁人说话（speakerMatch=false）：直接拦截，不发给 AI
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '你今天吃什么', speakerScore: 0.18, speakerMatch: false });
  assert.deepEqual(sent, []);
  assert.equal(service.status().ignoredSpeakers, 1);

  // 唤醒者本人说话（speakerMatch=true）：正常放行秒发给 AI
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '帮我查一下明天天气', speakerScore: 0.78, speakerMatch: true });
  assert.deepEqual(sent, ['帮我查一下明天天气']);
});

test('语音退出监听口令（退下吧/滚/没事了）直接回到待命，不发给 AI，且不误伤正常指令', async (t) => {
  for (const phrase of ['退下吧', '我说你退一下吧', '滚', '滚蛋', '闭嘴', '没事了', '先这样吧', '拜拜', 'stop listening']) {
    assert.equal(isDismissCommand(phrase), true, `应识别为退出监听：${phrase}`);
  }
  for (const keep of ['帮我退一下机票', '退一下今天的订单', '今天有什么任务要做吗', '给我看看天气']) {
    assert.equal(isDismissCommand(keep), false, `不能误判为退出监听：${keep}`);
  }

  const { service, emitted, sent } = liveService(t, { noiseSuppression: 'high' }, { ackDelay: 5 });
  assert.equal(service.status().noiseSuppression, 'high');

  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  service.awaitingUntil = Date.now() + 8000;
  assert.equal(service.status().engaged, true);

  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '我说你退一下吧' });
  assert.deepEqual(sent, [], '退出监听口令绝不能发给大模型');
  assert.equal(service.status().engaged, false);
  assert.equal(service.status().phase, 'idle');
  assert.ok(emitted.some((e) => e.type === 'voice.dismissed'));
});

test('异步后台任务回传结果：语音发出的任务在后续新 run 汇报结果时自动语音播报，跳过内部验收横幅', async (t) => {
  const { service, events, emitted, sent } = liveService(t, {}, { ackDelay: 5 });
  service.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
  await sleep(20);
  service.doneSpeaking(acks(emitted).at(-1).speechId);
  service.onEngineEvent({ type: 'text', grammar: 'dictation', text: '小坚果查一下上海天气' });
  assert.deepEqual(sent, ['查一下上海天气']);

  // 第一轮先回复“去查了”并结束 run
  events.emit('chat.event', replyEvent('test-run', '好，我去查上海天气。'));
  const first = replies(emitted).at(-1);
  assert.equal(first.text, '好，我去查上海天气。');
  events.emit('chat.event', { type: 'run.end', sessionId: 'main', runId: 'test-run', ok: true });
  service.doneSpeaking(first.speechId);
  assert.equal(service.voiceRunId, '');

  // 几十秒后后台任务回传：原始系统横幅跳过，助理自然语言总结自动播报
  events.emit('chat.event', replyEvent('async-task-run', '《查上海天气》提交验收：多云 10℃'));
  assert.equal(replies(emitted).length, 1, '内部系统横幅不应朗读');
  events.emit('chat.event', replyEvent('async-task-run', '上海今天多云，气温 2 到 10 度。'));
  assert.equal(replies(emitted).length, 2, '异步任务汇报的自然语言结果应自动语音播报');
  assert.equal(replies(emitted).at(-1).text, '上海今天多云，气温 2 到 10 度。');
});
