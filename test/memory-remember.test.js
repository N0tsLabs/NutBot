/**
 * 用户级记忆写入：一句话 → 结构化事实（不需要用户懂 key）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyMemory, buildManualFact, buildManualMemories } from '../src/memory/remember.js';

test('记住一句话：名字/城市/生日/工作/偏好都能归类', () => {
  assert.equal(classifyMemory('我叫坚果').slot, 'person.name');
  assert.equal(classifyMemory('我住在北京').slot, 'person.city');
  assert.equal(classifyMemory('我的生日是 3 月 5 日').slot, 'person.birthday');
  assert.equal(classifyMemory('我的工作是产品经理').slot, 'work.role');
  assert.match(classifyMemory('我喜欢简洁的回答').slot, /^preference\./);
});

test('记住一句话：普通句子落到 memo 槽位，同一句话覆盖同一条', () => {
  const first = buildManualFact('下周三要交季度报告');
  const second = buildManualFact('下周三要交季度报告');
  assert.equal(first.key, second.key);
  assert.match(first.key, /^fact\/memo\./);
  assert.equal(first.value.text, '下周三要交季度报告');
  assert.equal(first.value.source, 'manual');
  assert.equal(first.value.confidence, 1);
  assert.ok(first.value.validFrom);
});

test('记住一句话：不同偏好不会互相覆盖', () => {
  const a = buildManualFact('我喜欢简洁的回答');
  const b = buildManualFact('我喜欢喝美式');
  assert.notEqual(a.key, b.key);
  assert.match(a.key, /^fact\/preference\./);
});

test('一句话多条事实：拆分并汇总到 profile', () => {
  const { facts, profile } = buildManualMemories(
    '记住：我住在杭州，平时喜欢喝美式咖啡，早上七点起床。',
    new Date('2026-12-04T00:00:00.000Z'),
    { source: 'chat' },
  );
  assert.equal(facts.length, 3);
  assert.ok(facts.some((item) => item.value.slot === 'person.city'));
  assert.ok(facts.some((item) => item.value.slot.startsWith('preference.')));
  assert.ok(facts.some((item) => item.value.slot.startsWith('routine.')));
  assert.equal(facts[0].value.source, 'chat');
  assert.equal(profile.city, '杭州');
  assert.ok(profile.preferences.length >= 1);
  assert.ok(profile.routines.length >= 1);
});
