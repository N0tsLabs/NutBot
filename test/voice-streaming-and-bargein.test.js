import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { VoiceService } from '../src/harness/voice.js';

function createMockCore(voiceConfig = {}) {
  const events = new EventEmitter();
  const cfg = {
    enabled: true,
    chatEnabled: true,
    autoSpeak: true,
    bargeIn: true,
    echoGuard: true,
    consoleOnly: false,
    ttsProvider: 'edge',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    wakeWord: '小坚果',
    wakeReply: '在的',
    ...voiceConfig,
  };
  return {
    deviceId: 'dev-test',
    events,
    state: {
      voice: () => cfg,
      get: (k, def) => (k === 'config/voice' ? cfg : def),
      set: () => {},
    },
    chat: {
      active: null,
      stop() {},
      async send() { return { runId: 'run-mock' }; },
    },
  };
}

test('流式 delta：首分句遇到逗号立即触发语音合成，且 message 不重复播报，run.end 补播尾句', () => {
  const core = createMockCore();
  const spoken = [];
  core.events.on('chat.event', (e) => {
    if (e.type === 'voice.speak') spoken.push(e.text);
  });

  const voice = new VoiceService({ core, engine: { capabilities: () => ({ listen: true, speak: true }) } });
  voice.consoles.set('deck-1', { open: true, focused: true, at: Date.now() });
  voice.voiceRunId = 'run-1';
  voice.voiceSessionId = 'main';

  // 模拟大模型逐字流式吐出：首句遇到逗号（>=7字）立刻触发第一次 voice.speak
  voice.onChatEvent({ type: 'delta', sessionId: 'main', runId: 'run-1', text: '今天北京天气晴朗，' });
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0], '今天北京天气晴朗，');

  // 后续继续吐出第二句，遇到句号触发第二次 voice.speak
  voice.onChatEvent({ type: 'delta', sessionId: 'main', runId: 'run-1', text: '气温二十二度非常适合出门散步。' });
  assert.equal(spoken.length, 2);
  assert.equal(spoken[1], '气温二十二度非常适合出门散步。');

  // 残留最后半句（没有标点）
  voice.onChatEvent({ type: 'delta', sessionId: 'main', runId: 'run-1', text: '记得带墨镜' });
  assert.equal(spoken.length, 2);

  // message 落地时绝不重复整段播报
  voice.onChatEvent({
    type: 'message',
    sessionId: 'main',
    message: {
      role: 'assistant',
      kind: 'text',
      runId: 'run-1',
      text: '今天北京天气晴朗，气温二十二度非常适合出门散步。记得带墨镜',
    },
  });
  assert.equal(spoken.length, 2);

  // run.end 自动补播残留的最后半句
  voice.onChatEvent({ type: 'run.end', sessionId: 'main', runId: 'run-1', ok: true });
  assert.equal(spoken.length, 3);
  assert.equal(spoken[2], '记得带墨镜');
});

test('快速打断（Barge-In）：AI 朗读中途用户开口说 2 个字立即广播 voice.stop 并切回聆听', () => {
  const core = createMockCore({ bargeIn: true });
  let stopCount = 0;
  core.events.on('chat.event', (e) => {
    if (e.type === 'voice.stop') stopCount += 1;
  });

  const voice = new VoiceService({ core, engine: { capabilities: () => ({ listen: true, speak: true }) } });
  voice.consoles.set('deck-1', { open: true, focused: true, at: Date.now() });
  voice.listening = true;
  voice.speakClient('这是一段很长的回复内容，正在娓娓道来。');
  assert.equal(voice.speaking, true);
  assert.equal(voice.speakingKind, 'reply');

  // 1) 回声内容（与正在播报的话高度重合）不应触发自打断
  voice.onEngineEvent({ type: 'partial', text: '这是一段很长的' });
  assert.equal(voice.speaking, true);
  assert.equal(stopCount, 0);

  // 2) 用户插话（非回声、>= 2 字）立即触发打断停播！
  voice.onEngineEvent({ type: 'partial', text: '等等停下' });
  assert.equal(voice.speaking, false);
  assert.equal(stopCount, 1);
});

test('bargeIn 关闭时：AI 朗读期间普通插话预览不打断', () => {
  const core = createMockCore({ bargeIn: false });
  let stopCount = 0;
  core.events.on('chat.event', (e) => {
    if (e.type === 'voice.stop') stopCount += 1;
  });

  const voice = new VoiceService({ core, engine: { capabilities: () => ({ listen: true, speak: true }) } });
  voice.consoles.set('deck-1', { open: true, focused: true, at: Date.now() });
  voice.listening = true;
  voice.speakClient('正在播报一段重要通知。');

  voice.onEngineEvent({ type: 'partial', text: '打断测试' });
  assert.equal(voice.speaking, true);
  assert.equal(stopCount, 0);
});
