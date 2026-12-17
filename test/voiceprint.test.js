/**
 * 文字声纹（最小版本）：同一句话 / 同类说话者相似度高，不相关文本低；开关与阈值生效。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceprintVector, cosineSimilarity, voiceprintCheck } from '../src/harness/voice/voiceprint.js';

test('文字声纹：同一句话相似度 1，不同内容明显更低', () => {
  const a = voiceprintVector('你好，帮我把今天的报表整理一下，然后发给我');
  const b = voiceprintVector('你好，帮我把今天的报表整理一下，然后发给我');
  const c = voiceprintVector('今天的天气怎么样，适合出门吗');
  assert.ok(Math.abs(cosineSimilarity(a, b) - 1) < 1e-9);
  const diff = cosineSimilarity(a, c);
  assert.ok(diff < 0.35, `不同内容相似度应低，实际 ${diff}`);
});

test('文字声纹：检查开关、阈值与录入数据', () => {
  const stored = JSON.stringify(Object.fromEntries(voiceprintVector('请用自然语速读这句话，我帮你记住我的声音。')));
  // 未开启：直接通过
  assert.equal(voiceprintCheck('随便说点什么', { voiceprintEnabled: false }).passed, true);
  // 开启且相似：通过
  const match = voiceprintCheck('请用自然语速读这句话，我帮你记住我的声音。', {
    voiceprintEnabled: true,
    voiceprintPrint: stored,
    voiceprintThreshold: 0.6,
  });
  assert.equal(match.checked, true);
  assert.equal(match.passed, true);
  assert.ok(match.similarity > 0.99);
  // 开启但不相似：不通过
  const miss = voiceprintCheck('完全无关的一句话，说的是别的东西', {
    voiceprintEnabled: true,
    voiceprintPrint: stored,
    voiceprintThreshold: 0.6,
  });
  assert.equal(miss.checked, true);
  assert.equal(miss.passed, false);
  assert.equal(miss.reason, 'low_similarity');
  // 坏数据：不拦截
  const bad = voiceprintCheck('你好', { voiceprintEnabled: true, voiceprintPrint: 'not-json' });
  assert.equal(bad.passed, true);
  assert.equal(bad.reason, 'voiceprint_bad_data');
});
