import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VoiceService, parseWake } from '../src/harness/voice.js';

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
  const core = {
    state: { voice: () => ({ enabled: true, wakeWord: '坚果', autoSpeak: false }) },
    chat: { active: null, send: async ({ text }) => sent.push(text) },
    events: { on() {}, off() {} },
  };
  const service = new VoiceService({ core });
  service.handleEvent({ grammar: 'wake', text: '坚果' });
  service.handleEvent({ grammar: 'dictation', text: '现在几点了' });
  assert.deepEqual(sent, ['现在几点了']);
});

test('唤醒词：唤醒词和命令在同一句', () => {
  const sent = [];
  const core = {
    state: { voice: () => ({ enabled: true, wakeWord: '坚果', autoSpeak: false }) },
    chat: { active: null, send: async ({ text }) => sent.push(text) },
    events: { on() {}, off() {} },
  };
  const service = new VoiceService({ core });
  service.handleText('坚果打开浏览器');
  assert.deepEqual(sent, ['打开浏览器']);
});

test('按键说话：不需要唤醒词，直接接收下一句', () => {
  const sent = [];
  const core = {
    state: { voice: () => ({ enabled: true, wakeWord: '坚果', autoSpeak: false }) },
    chat: { active: null, send: async ({ text }) => sent.push(text) },
    events: { on() {}, off() {} },
  };
  const service = new VoiceService({ core });
  service.child = { kill() {} };
  assert.equal(service.arm(8).awaiting, true);
  service.handleText('现在几点了');
  assert.deepEqual(sent, ['现在几点了']);
});

test('按键说话：语音没开启时也能直接开始（不再要求先开常驻语音）', (t) => {
  const core = {
    state: { voice: () => ({ enabled: false, wakeWord: '坚果', autoSpeak: false }) },
    chat: { active: null, send: async () => {} },
    events: { on() {}, off() {} },
  };
  const service = new VoiceService({ core });
  if (!service.supported) return t.skip('当前平台不支持语音');
  const started = service.startPtt(2);
  assert.equal(started.awaiting, true);
  assert.equal(started.ptt, true);
  service.stopPtt();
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

test('Windows 离线 TTS + 唤醒词语法能识别「坚果」', { skip: process.platform !== 'win32' }, () => {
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
    assert.equal(synth.status, 0, synth.stderr);
    assert.ok(statSync(wav).size > 1024);

    const recognize = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -AssemblyName System.Speech; $e=$null; foreach($i in [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()){ if($i.Culture.Name -eq 'zh-CN'){ $e=New-Object System.Speech.Recognition.SpeechRecognitionEngine $i; break } }; if(-not $e){ exit 3 }; $c=New-Object System.Speech.Recognition.Choices; $c.Add('坚果'); $c.Add('你好坚果'); $b=New-Object System.Speech.Recognition.GrammarBuilder; $b.Culture=$e.RecognizerInfo.Culture; $b.Append($c); $g=New-Object System.Speech.Recognition.Grammar($b); $g.Name='wake'; $d=New-Object System.Speech.Recognition.DictationGrammar; $d.Name='dictation'; $e.LoadGrammar($g); $e.LoadGrammar($d); $e.SetInputToWaveFile('${wav.replace(/'/g, "''")}'); $r=$e.Recognize(); if($r){"$($r.Grammar.Name)|$($r.Text)"}; $e.Dispose()`,
      ],
      { timeout: 60_000, encoding: 'utf8' },
    );
    assert.equal(recognize.status, 0, recognize.stderr);
    assert.match(recognize.stdout, /(wake|dictation)\|坚果/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('中文「贾维斯」唤醒词语法可识别', { skip: process.platform !== 'win32' }, () => {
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
    assert.equal(synth.status, 0, synth.stderr);

    const recognize = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -AssemblyName System.Speech; $e=$null; foreach($i in [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()){ if($i.Culture.Name -eq 'zh-CN'){ $e=New-Object System.Speech.Recognition.SpeechRecognitionEngine $i; break } }; if(-not $e){ exit 3 }; $c=New-Object System.Speech.Recognition.Choices; $c.Add('贾维斯'); $c.Add('加维斯'); $c.Add('杰维斯'); $b=New-Object System.Speech.Recognition.GrammarBuilder; $b.Culture=$e.RecognizerInfo.Culture; $b.Append($c); $g=New-Object System.Speech.Recognition.Grammar($b); $g.Name='wake'; $e.LoadGrammar($g); $e.SetInputToWaveFile('${wav.replace(/'/g, "''")}'); $r=$e.Recognize(); if($r){"$($r.Grammar.Name)|$($r.Text)"}; $e.Dispose()`,
      ],
      { timeout: 60_000, encoding: 'utf8' },
    );
    assert.equal(recognize.status, 0, recognize.stderr);
    assert.match(recognize.stdout, /wake\|/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
