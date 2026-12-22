import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VoiceService, parseWake } from '../src/harness/voice.js';
import { createEngine } from '../src/harness/voice/engines.js';

/* ------------------------------ 假的引擎 ------------------------------ */

function fakeEngine(overrides = {}) {
  const calls = [];
  const engine = {
    name: 'fake',
    reason: '',
    capabilities: { wake: true, ptt: true, speak: true, interrupt: true },
    calls,
    startWake(handler) {
      calls.push('startWake');
      this.wakeHandler = handler;
    },
    stopWake() {
      calls.push('stopWake');
    },
    startPtt(handler) {
      calls.push('startPtt');
      this.pttHandler = handler;
    },
    stopPtt() {
      calls.push('stopPtt');
    },
    speak(text, { onDone } = {}) {
      calls.push(`speak:${text}`);
      this.lastDone = onDone;
    },
    stopSpeak() {
      calls.push('stopSpeak');
    },
    ...overrides,
  };
  return engine;
}

function fakeCore(voiceConfig, sent) {
  return {
    state: { voice: () => ({ enabled: true, wakeWord: '坚果', autoSpeak: true, chatEnabled: true, ...voiceConfig }) },
    chat: { active: null, send: async ({ text }) => sent.push(text) },
    events: { on() {}, off() {} },
    paths: { dataDir: tmpdir() },
  };
}

/* ------------------------------- 规则层 ------------------------------- */

test('唤醒词解析：唤醒词 + 命令', () => {
  assert.deepEqual(parseWake('坚果，帮我看看今天有什么安排', '坚果'), {
    woke: true,
    command: '帮我看看今天有什么安排',
  });
  assert.deepEqual(parseWake('坚果', '坚果'), { woke: true, command: '' });
  assert.deepEqual(parseWake('今天天气不错', '坚果'), { woke: false, command: '' });
});

test('唤醒词：唤醒后 8 秒内的下一句作为命令', () => {
  const sent = [];
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({ autoSpeak: false }, sent), engine });
  service.handleEvent({ grammar: 'wake', text: '坚果' });
  service.handleEvent({ grammar: 'dictation', text: '现在几点了' });
  assert.deepEqual(sent, ['现在几点了']);
});

test('唤醒词：唤醒词和命令在同一句', () => {
  const sent = [];
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({ autoSpeak: false }, sent), engine });
  service.handleText('坚果打开浏览器');
  assert.deepEqual(sent, ['打开浏览器']);
});

test('噪音过滤：短音、纯标点、句中出现唤醒词和重复幻听不发送', () => {
  const sent = [];
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({ autoSpeak: false }, sent), engine });
  service.handleText('嗯');
  service.handleText('。。。');
  service.handleText('今天坚果怎么样');
  service.handleText('坚果你好');
  service.handleText('坚果你好');
  assert.deepEqual(sent, ['你好']);
});

test('语音测试模式：识别到内容只展示，不自动送进对话', () => {
  const sent = [];
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({ chatEnabled: false }, sent), engine });
  service.handleEvent({ grammar: 'wake', text: '坚果' });
  service.handleEvent({ grammar: 'dictation', text: '现在几点了' });
  service.handleText('坚果打开浏览器');
  assert.deepEqual(sent, []);
  assert.equal(service.status().chatEnabled, false);
});

test('中控台直接对话：不需要唤醒词，识别到就发送', () => {
  const sent = [];
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({ directChat: true, wakeWord: '小坚果' }, sent), engine });
  service.handleText('你是谁');
  service.handleText('小坚果，打开浏览器');
  service.handleText('小坚果');
  assert.deepEqual(sent, ['你是谁', '打开浏览器']);
});

test('唤醒词别名：逗号分隔，任一命中都能唤醒', () => {
  assert.deepEqual(parseWake('加维斯，打开浏览器', '贾维斯,加维斯'), {
    woke: true,
    command: '打开浏览器',
  });
  assert.deepEqual(parseWake('贾维斯，现在几点', '贾维斯,加维斯'), {
    woke: true,
    command: '现在几点',
  });
});

test('唤醒词近音容错：小结果/小仙果也能命中「小坚果」', () => {
  assert.deepEqual(parseWake('小结果打开浏览器', '小坚果'), {
    woke: true,
    command: '打开浏览器',
  });
  assert.deepEqual(parseWake('小仙果，今天有什么任务', '小坚果'), {
    woke: true,
    command: '今天有什么任务',
  });
});

/* ------------------------------ 状态机 ------------------------------ */

test('启动/停止：常驻监听随配置启停', () => {
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({}, []), engine });
  service.start();
  assert.equal(service.status().running, true);
  assert.deepEqual(engine.calls, ['startWake']);
  service.stop();
  assert.equal(service.status().running, false);
  assert.ok(engine.calls.includes('stopWake'));
});

test('配置关闭时 start 不会启动监听', () => {
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({ enabled: false }, []), engine });
  service.start();
  assert.deepEqual(engine.calls, []);
  assert.equal(service.status().running, false);
});

test('按键说话：不需要唤醒词，直接接收下一句', () => {
  const sent = [];
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({}, sent), engine });
  const started = service.arm(8);
  assert.equal(started.awaiting, true);
  assert.equal(started.ptt, true);
  service.handleText('现在几点了');
  assert.deepEqual(sent, ['现在几点了']);
  service.stop();
});

test('按键说话：平台没有识别能力时给出明确错误，而不是假装能用', () => {
  const engine = fakeEngine({
    name: 'macos-say',
    reason: '已支持语音朗读；唤醒与识别需要配置 sttCommand',
    capabilities: { wake: false, ptt: false, speak: true, interrupt: true },
  });
  const service = new VoiceService({ core: fakeCore({}, []), engine });
  assert.throws(() => service.startPtt(5), /sttCommand/);
  assert.equal(service.status().capabilities.ptt, false);
  assert.equal(service.status().supported, true, '能朗读也算支持语音');
});

test('朗读：自动朗读回复；说话时打断，并清空待播队列', () => {
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({}, []), engine });

  service.voiceRunId = 'run-test';
  service.onChatEvent({ type: 'message', message: { role: 'assistant', kind: 'text', text: '第一句', runId: 'run-test' } });
  assert.equal(service.status().speaking, true);
  assert.deepEqual(engine.calls, ['speak:第一句']);

  // 正在朗读时又来一条：进队列，不打断
  service.onChatEvent({ type: 'message', message: { role: 'assistant', kind: 'text', text: '第二句', runId: 'run-test' } });
  assert.equal(engine.calls.length, 1);

  // 用户按说话键：立即打断，队列清空
  service.startPtt(5);
  assert.equal(service.status().speaking, false);
  assert.ok(engine.calls.includes('stopSpeak'));
  assert.deepEqual(service.speechQueue, []);

  // 旧进程迟到的 onDone 不能把队列接回去
  engine.lastDone?.();
  assert.equal(service.status().speaking, false);
  service.stop();
});

test('朗读完成后接着播队列里的下一条', () => {
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({}, []), engine });
  service.speak('一');
  service.speak('二');
  assert.deepEqual(engine.calls, ['speak:一']);
  engine.lastDone?.();
  assert.deepEqual(engine.calls, ['speak:一', 'speak:二']);
  service.stop();
});

test('自动朗读关闭时，助手消息不发声', () => {
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({ autoSpeak: false }, []), engine });
  service.voiceRunId = 'run-test';
  service.onChatEvent({ type: 'message', message: { role: 'assistant', kind: 'text', text: '不该读', runId: 'run-test' } });
  assert.deepEqual(engine.calls, []);
});

test('引擎报错会记录到 status，并结束按键说话', () => {
  const engine = fakeEngine();
  const service = new VoiceService({ core: fakeCore({}, []), engine });
  service.startPtt(5);
  service.onEngineEvent({ type: 'error', message: '没有麦克风' });
  assert.match(service.status().lastError, /麦克风/);
  assert.equal(service.status().ptt, false);
  service.stop();
});

/* ---------------------------- 引擎选择矩阵 ---------------------------- */

test('引擎选择：Windows 用自带 System.Speech', () => {
  const engine = createEngine({ platform: 'win32', config: {}, probe: () => false });
  assert.equal(engine.name, 'windows-system-speech');
  assert.deepEqual(
    { wake: engine.capabilities.wake, ptt: engine.capabilities.ptt, speak: engine.capabilities.speak },
    { wake: true, ptt: true, speak: true },
  );
});

test('引擎选择：macOS 用 say 朗读，识别默认关闭', () => {
  const engine = createEngine({ platform: 'darwin', config: {}, probe: (name) => name === 'say' });
  assert.equal(engine.name, 'macos-say');
  assert.equal(engine.capabilities.speak, true);
  assert.equal(engine.capabilities.wake, false);
  assert.equal(engine.capabilities.ptt, false);
  assert.match(engine.reason, /sttCommand/);
});

test('引擎选择：Linux 依次尝试 spd-say / espeak-ng / espeak', () => {
  const engine = createEngine({ platform: 'linux', config: {}, probe: (name) => name === 'spd-say' });
  assert.equal(engine.name, 'linux-spd-say');
  assert.equal(engine.capabilities.speak, true);

  const none = createEngine({ platform: 'linux', config: {}, probe: () => false });
  assert.equal(none.name, 'none');
  assert.equal(none.capabilities.speak, false);
  assert.match(none.reason, /没有可用的语音朗读命令/);
});

test('引擎选择：配置了 sttCommand 时优先用命令引擎（跨平台）', () => {
  const engine = createEngine({
    platform: 'darwin',
    config: { sttCommand: 'sherpa-onnx --mic', ttsCommand: 'piper | aplay' },
    probe: () => false,
  });
  assert.equal(engine.name, 'command');
  assert.deepEqual(
    { wake: engine.capabilities.wake, ptt: engine.capabilities.ptt, speak: engine.capabilities.speak },
    { wake: true, ptt: true, speak: true },
  );

  const sttOnly = createEngine({ platform: 'linux', config: { sttCommand: 'whisper-stream' }, probe: () => false });
  assert.equal(sttOnly.capabilities.speak, false);
});

test('命令引擎：真的能拉起外部识别/朗读进程（macOS/Linux 的实际路径）', async () => {
  const { CommandEngine } = await import('../src/harness/voice/engines.js');
  const fs = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-cmdvoice-'));
  const outFile = join(dir, 'spoken.txt');
  const sttFile = join(dir, 'stt.mjs');
  const ttsFile = join(dir, 'tts.mjs');

  // 写成脚本文件再调用，避免 Windows PowerShell 的嵌套引号问题
  fs.writeFileSync(
    sttFile,
    "console.log(JSON.stringify({type:'ready'}));\n"
      + "console.log(JSON.stringify({type:'text',text:'打开浏览器',grammar:'dictation'}));\n"
      + 'setInterval(() => {}, 1000);\n',
    'utf8',
  );
  fs.writeFileSync(
    ttsFile,
    `import { writeFileSync } from 'node:fs';\n`
      + `let text = '';\n`
      + `process.stdin.setEncoding('utf8');\n`
      + `process.stdin.on('data', (chunk) => { text += chunk; });\n`
      + `process.stdin.on('end', () => writeFileSync(${JSON.stringify(outFile)}, text, 'utf8'));\n`,
    'utf8',
  );
  const quote = (path) => `"${path.replace(/\\/g, '/')}"`;
  const stt = `node ${quote(sttFile)}`;
  const tts = `node ${quote(ttsFile)}`;
  let engine = null;

  try {
    engine = new CommandEngine({ platform: process.platform, sttCommand: stt, ttsCommand: tts });
    assert.deepEqual(
      { wake: engine.capabilities.wake, ptt: engine.capabilities.ptt, speak: engine.capabilities.speak },
      { wake: true, ptt: true, speak: true },
    );

    const events = [];
    engine.startWake((event) => events.push(event));
    const got = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 10_000);
      const check = setInterval(() => {
        const hit = events.find((item) => item.type === 'text');
        if (hit) {
          clearInterval(check);
          clearTimeout(timer);
          resolve(hit);
        }
      }, 50);
    });
    assert.equal(got?.text, '打开浏览器');
    assert.ok(events.some((item) => item.type === 'ready'));
    engine.stopWake();

    engine.speak('你好呀');
    const written = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 8000);
      const check = setInterval(() => {
        if (fs.existsSync(outFile)) {
          clearInterval(check);
          clearTimeout(timer);
          resolve(fs.readFileSync(outFile, 'utf8'));
        }
      }, 50);
    });
    assert.equal(written, '你好呀');
  } finally {
    engine?.stopWake?.();
    engine?.stopSpeak?.();
    rmSync(dir, { recursive: true, force: true });
  }
});

/* -------------------------- 识别器探测与试跑 -------------------------- */

test('纯文本行模式：whisper.cpp 这类「每行一句话」的引擎能直接接', async () => {
  const { testRecognitionCommand } = await import('../src/harness/voice/engines.js');
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-lines-'));
  const script = join(dir, 'fake-asr.mjs');
  writeFileSync(script, "console.log('你好');\nconsole.log('打开浏览器');\nsetInterval(() => {}, 1000);\n", 'utf8');
  try {
    const result = await testRecognitionCommand({
      command: `node ${JSON.stringify(script.replace(/\\/g, '/'))}`,
      format: 'lines',
      seconds: 8,
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(
      result.events.filter((event) => event.type === 'text').map((event) => event.text),
      ['你好', '打开浏览器'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('试跑：没有输出时按超时返回，不假装成功', async () => {
  const { testRecognitionCommand } = await import('../src/harness/voice/engines.js');
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-silent-'));
  const script = join(dir, 'silent.mjs');
  writeFileSync(script, 'setInterval(() => {}, 1000);\n', 'utf8');
  try {
    const result = await testRecognitionCommand({
      command: `node ${JSON.stringify(script.replace(/\\/g, '/'))}`,
      format: 'json',
      seconds: 1,
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'timeout');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('识别器探测：只报真实存在的命令', async () => {
  const { detectRecognizers, KNOWN_RECOGNIZERS } = await import('../src/harness/voice/presets.js');
  const all = detectRecognizers(() => true);
  assert.equal(all.length, KNOWN_RECOGNIZERS.length);
  assert.ok(all.every((item) => item.found === true));

  const onlyWhisper = detectRecognizers((name) => name === 'whisper-stream');
  const found = onlyWhisper.filter((item) => item.found).map((item) => item.id);
  assert.deepEqual(found, ['whisper-stream']);
  assert.ok(onlyWhisper.find((item) => item.id === 'whisper-stream').template.includes('whisper-stream'));
});

test('引擎选择：sttFormat 透传给命令引擎', async () => {
  const engine = createEngine({
    platform: 'darwin',
    config: { sttCommand: 'whisper-stream -m model.bin', sttFormat: 'lines' },
    probe: () => false,
  });
  assert.equal(engine.name, 'command');
  assert.equal(engine.sttFormat, 'lines');
});

/* --------------------------- Windows 真机测试 --------------------------- */
test('Windows 监听脚本强制 UTF-8 输出（中文唤醒词不乱码）', () => {
  const script = readFileSync(new URL('../src/voice/listen.ps1', import.meta.url), 'utf8');
  assert.match(script, /\[Console\]::OutputEncoding\s*=\s*New-Object System\.Text\.UTF8Encoding/);
});

test('Windows 离线 TTS + 唤醒词语法能识别「坚果」', { skip: process.platform !== 'win32' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-voice-'));
  const wav = join(dir, 'wake.wav');
  try {
    const synth = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice('Microsoft Huihui Desktop'); $s.SetOutputToWaveFile('${wav.replace(/'/g, "''")}'); $s.Speak('坚果'); $s.Dispose()`,
      ],
      { timeout: 60_000, encoding: 'utf8' },
    );
    let size = 0;
    try { size = statSync(wav).size; } catch { /* 没生成 */ }
    if (synth.status !== 0 || size <= 1024) {
      t.skip('这台机器没有可用的 Microsoft Huihui Desktop 中文语音');
      return;
    }

    const recognize = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Speech; $e=$null; foreach($i in [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()){ if($i.Culture.Name -eq 'zh-CN'){ $e=New-Object System.Speech.Recognition.SpeechRecognitionEngine $i; break } }; if(-not $e){ exit 3 }; $c=New-Object System.Speech.Recognition.Choices; $c.Add('坚果'); $c.Add('你好坚果'); $b=New-Object System.Speech.Recognition.GrammarBuilder; $b.Culture=$e.RecognizerInfo.Culture; $b.Append($c); $g=New-Object System.Speech.Recognition.Grammar($b); $g.Name='wake'; $d=New-Object System.Speech.Recognition.DictationGrammar; $d.Name='dictation'; $e.LoadGrammar($g); $e.LoadGrammar($d); $e.SetInputToWaveFile('${wav.replace(/'/g, "''")}'); $r=$e.Recognize(); if($r){"$($r.Grammar.Name)|$($r.Text)"}; $e.Dispose()`,
      ],
      { timeout: 60_000, encoding: 'utf8' },
    );
    if (recognize.status === 3) {
      t.skip('这台机器没有 zh-CN 语音识别器');
      return;
    }
    assert.equal(recognize.status, 0, recognize.stderr);
    assert.match(recognize.stdout, /(wake|dictation)\|坚果/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('中文「贾维斯」唤醒词语法可识别', { skip: process.platform !== 'win32' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-wake-'));
  const wav = join(dir, 'jiaweisi.wav');
  try {
    const synth = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice('Microsoft Huihui Desktop'); $s.SetOutputToWaveFile('${wav.replace(/'/g, "''")}'); $s.Speak('贾维斯'); $s.Dispose()`,
      ],
      { timeout: 60_000, encoding: 'utf8' },
    );
    let size = 0;
    try { size = statSync(wav).size; } catch { /* 没生成 */ }
    if (synth.status !== 0 || size <= 1024) {
      t.skip('这台机器没有可用的 Microsoft Huihui Desktop 中文语音');
      return;
    }

    const recognize = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -AssemblyName System.Speech; $e=$null; foreach($i in [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()){ if($i.Culture.Name -eq 'zh-CN'){ $e=New-Object System.Speech.Recognition.SpeechRecognitionEngine $i; break } }; if(-not $e){ exit 3 }; $c=New-Object System.Speech.Recognition.Choices; $c.Add('贾维斯'); $c.Add('加维斯'); $c.Add('杰维斯'); $b=New-Object System.Speech.Recognition.GrammarBuilder; $b.Culture=$e.RecognizerInfo.Culture; $b.Append($c); $g=New-Object System.Speech.Recognition.Grammar($b); $g.Name='wake'; $e.LoadGrammar($g); $e.SetInputToWaveFile('${wav.replace(/'/g, "''")}'); $r=$e.Recognize(); if($r){"$($r.Grammar.Name)|$($r.Text)"}; $e.Dispose()`,
      ],
      { timeout: 60_000, encoding: 'utf8' },
    );
    if (recognize.status === 3) {
      t.skip('这台机器没有 zh-CN 语音识别器');
      return;
    }
    assert.equal(recognize.status, 0, recognize.stderr);
    assert.match(recognize.stdout, /wake\|/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Edge 客户端朗读：助手消息通过 voice.speak 事件发给网页', () => {
  const events = new EventEmitter();
  const emitted = [];
  events.on('chat.event', (event) => {
    if (event.type === 'voice.speak') emitted.push(event.text);
  });
  const core = {
    state: { voice: () => ({ enabled: true, autoSpeak: true, chatEnabled: true, ttsProvider: 'edge' }) },
    chat: { active: null, send: async () => {} },
    events,
    paths: { dataDir: tmpdir() },
  };
  const service = new VoiceService({ core, engine: fakeEngine() });
  service.start();
  service.voiceRunId = 'run-test';
  events.emit('chat.event', { sessionId: 'main', type: 'message', message: { role: 'assistant', kind: 'text', text: '你好呀', runId: 'run-test' } });
  assert.deepEqual(emitted, ['你好呀']);
  assert.equal(service.status().phase, 'speaking');
  service.stop();
});

test('连续对话：唤醒后不需要重复唤醒', () => {
  const sent = [];
  const service = new VoiceService({ core: fakeCore({ autoSpeak: false, continuous: true }, sent), engine: fakeEngine() });
  service.handleEvent({ grammar: 'wake', text: '坚果' });
  service.handleText('第一句');
  service.handleText('第二句');
  assert.deepEqual(sent, ['第一句', '第二句']);
  service.stop();
});

test('插话：正在生成时先停止旧回合，再发新问题', () => {
  const sent = [];
  let stopped = 0;
  const core = fakeCore({ autoSpeak: false, continuous: true }, sent);
  core.chat.active = { runId: 'old' };
  core.chat.stop = () => {
    stopped += 1;
    core.chat.active = null;
  };
  const service = new VoiceService({ core, engine: fakeEngine() });
  service.send('先停一下，我改主意了');
  assert.equal(stopped, 1);
  assert.deepEqual(sent, ['先停一下，我改主意了']);
  service.stop();
});

test('客户端模式：语音直接走本地对话，服务器离线也能回复', async () => {
  const sent = [];
  let rpcCalls = 0;
  const core = {
    mode: 'client',
    settings: { serverId: 'dev_remote' },
    rpc: () => {
      rpcCalls += 1;
      return Promise.reject(new Error('fetch failed'));
    },
    state: { voice: () => ({ enabled: true, chatEnabled: true, autoSpeak: false }) },
    chat: {
      active: null,
      send: async ({ text }) => {
        sent.push(text);
        return { runId: 'run-local' };
      },
    },
    events: { on() {}, off() {} },
    paths: { dataDir: tmpdir() },
  };
  const service = new VoiceService({ core, engine: fakeEngine() });
  await service.send('你好');
  assert.deepEqual(sent, ['你好']);
  assert.equal(rpcCalls, 0);
  service.stop();
});

test('语音发送：上一轮还没停稳时自动重试，不会静默丢掉', async () => {
  const sent = [];
  let calls = 0;
  const core = {
    state: { voice: () => ({ enabled: true, chatEnabled: true, autoSpeak: false }) },
    chat: {
      active: { runId: 'old' },
      stop() { this.active = null; },
      async send({ text }) {
        calls += 1;
        if (calls === 1) throw new Error('另一个回合正在执行，请先完成或停止');
        sent.push(text);
        return { runId: 'run-2' };
      },
    },
    events: { on() {}, off() {} },
    paths: { dataDir: tmpdir() },
  };
  const service = new VoiceService({ core, engine: fakeEngine() });
  await service.send('你好');
  assert.equal(calls, 2);
  assert.deepEqual(sent, ['你好']);
  service.stop();
});

test('回声保护：朗读时忽略与朗读内容相近的识别结果', () => {
  const sent = [];
  const service = new VoiceService({ core: fakeCore({ autoSpeak: false, continuous: true }, sent), engine: fakeEngine() });
  service.handleEvent({ grammar: 'wake', text: '坚果' });
  service.speak('今天天气很好，适合出门走走。');
  service.handleText('今天天气很好适合出门走走');
  assert.deepEqual(sent, []);
  service.handleText('帮我打开浏览器');
  assert.deepEqual(sent, ['帮我打开浏览器']);
  service.stop();
});
