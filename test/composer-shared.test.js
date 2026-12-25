import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const composerVue = read('frontend/src/components/chat/ChatComposer.vue');
const mainAppVue = read('frontend/src/apps/main/views/AssistantView.vue');
const deckAppVue = read('frontend/src/apps/deck/App.vue');
const orbVue = read('frontend/src/apps/deck/VoiceOrb.vue');

test('主窗口与中控台共用封装好的 ChatComposer 组件，支持斜杠命令与附件', () => {
  assert.match(mainAppVue, /<ChatComposer/);
  assert.match(deckAppVue, /<ChatComposer/);
  assert.match(composerVue, /slashVisible/);
  assert.match(composerVue, /onDrop/);
  assert.match(composerVue, /onPaste/);
});

test('中控台语音小球支持多种动态状态，不固定在静态帧', () => {
  assert.match(orbVue, /requestAnimationFrame/);
  for (const phase of ['idle', 'listening', 'thinking', 'speaking']) {
    assert.match(orbVue, new RegExp(`\\b${phase}:`), `VoiceOrb 应定义 ${phase} 状态文案`);
  }
});
