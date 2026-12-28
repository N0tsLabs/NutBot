import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVoicePlayback, speechParts } from '../frontend/src/services/voicePlayback.js';

test('长回答按句子分段，不截断文字或表情', () => {
  for (const text of ['短回答', '中'.repeat(680) + '。' + '文'.repeat(1900), '话'.repeat(1199) + '🎉结束']) {
    const parts = speechParts(text);
    assert.equal(parts.join(''), text);
    assert.ok(parts.every(part => part.length <= 1200 && !/[\uD800-\uDBFF]$/.test(part)));
  }
  assert.equal(speechParts('中'.repeat(680) + '。' + '文'.repeat(1900))[0].length, 681);
});

test('中控台朗读队列只在末段回执，打断会取消预取和旧回执', async (t) => {
  const players = [], requests = [], receipts = [], warnings = [];
  const originalFetch = globalThis.fetch;
  const originalAudio = globalThis.Audio;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalAudio) globalThis.Audio = originalAudio;
    else delete globalThis.Audio;
  });
  globalThis.fetch = async (url, options) => {
    const data = JSON.parse(options.body);
    if (url.endsWith('/spoken')) receipts.push(data.speechId);
    else requests.push(data.text);
    return new Response('{}');
  };
  globalThis.Audio = class {
    async play() { players.push(this); }
    pause() { this.paused = true; }
  };
  const playback = createVoicePlayback('desk', {}, msg => warnings.push(msg));
  const send = (speechId, text, clientId = 'desk') =>
    playback.receive({ type: 'voice.speak', clientId, consoleOpen: true, text, speechId });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  send('wrong', '其他中控台', 'other');
  send('a', '第一段。'.repeat(450));
  await tick();
  assert.equal(players.length, 1);
  players[0].onended();
  await tick();
  assert.equal(players.length, 2);
  assert.deepEqual(receipts, []);
  players[1].onended();
  await tick();
  assert.deepEqual(receipts, ['a']);
  send('b', '长'.repeat(3700));
  send('c', '过时的回答');
  await tick();
  playback.receive({ type: 'voice.stop' });
  send('d', '下一条问题的回答');
  await tick();
  assert.ok(players[2].paused);
  assert.equal(requests.length, 5);
  assert.equal(requests.at(-1), '下一条问题的回答');
  players[3].onended();
  await tick();
  assert.deepEqual(receipts, ['a', 'd']);
  assert.deepEqual(warnings, []);
});
