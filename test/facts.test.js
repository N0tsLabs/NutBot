/**
 * 结构化事实 + 召回 + 整理。
 *
 * 验四件事：
 *   1. 同一个 slot 再写入就是覆盖，不会并存；
 *   2. 召回按「相关度 + 新近度 + 重要度」排序，不是只取最近的；
 *   3. 旧格式（纯字符串 fact）仍然可读、可召回；
 *   4. 整理任务只归档重复/过期的，可回滚（validTo 而不是删除），且幂等。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryService } from '../src/memory/service.js';
import { tidyFacts } from '../src/memory/consolidate.js';
import { normalizeFact } from '../src/memory/facts.js';

function makeService(t) {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-facts-'));
  const service = new MemoryService({
    paths: { oplog: join(dir, 'ops.jsonl'), snapshot: join(dir, 'snap.json') },
    maxValueBytes: 64 * 1024,
  }).open();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return service;
}

function fact(text, extra = {}) {
  return {
    text,
    kind: extra.kind || 'fact',
    confidence: extra.confidence ?? 0.7,
    validFrom: extra.validFrom || new Date().toISOString(),
    validTo: extra.validTo || null,
    pinned: Boolean(extra.pinned),
    slot: extra.slot || '',
  };
}

test('同一个槽位：再写入是覆盖，不并存', (t) => {
  const service = makeService(t);
  service.write({ key: 'fact/preference.conclusion', value: fact('用户偏好先看结论', { slot: 'preference.conclusion' }) });
  service.write({ key: 'fact/preference.conclusion', value: fact('用户偏好先给一句话总结', { slot: 'preference.conclusion' }) });

  const entries = service.list({ prefix: 'fact/', limit: 10 });
  assert.equal(entries.length, 1);
  assert.equal(normalizeFact(entries[0].value).text, '用户偏好先给一句话总结');

  const recall = service.recall('结论');
  assert.match(recall, /一句话总结/);
  assert.doesNotMatch(recall, /先看结论/);
});

test('同义词召回：靠抽取时生成的关键词命中', (t) => {
  const service = makeService(t);
  service.write({
    key: 'fact/hobby.photo',
    value: fact('用户喜欢摄影，主力相机是富士 X-T5', { slot: 'hobby.photo', keywords: ['拍照', '照片', '相机'] }),
  });
  // 问题里没有「摄影」，只有「照片」——靠 keywords 命中。
  const recall = service.recall('周末想拍点照片');
  assert.match(recall, /富士/);
});

test('召回：相关但更老的事实排在最近的无关事实前面', (t) => {
  const service = makeService(t);
  service.write({
    key: 'fact/hobby.photo',
    value: fact('用户喜欢摄影，常用富士相机', {
      validFrom: new Date(Date.now() - 200 * 86_400_000).toISOString(),
      confidence: 0.8,
    }),
  });
  service.write({
    key: 'fact/work.expense',
    value: fact('用户要报销上个月的出差费用', { validFrom: new Date().toISOString(), confidence: 0.9 }),
  });

  // 注意：关键词召回按 2-gram 命中，所以问题里要真的出现「摄影」这类词；
  // 「照片」和「摄影」同义但字面不重叠，那是向量检索要解决的问题（见知识库评估）。
  const recall = service.recall('我周末想去摄影');
  const photo = recall.indexOf('富士');
  const expense = recall.indexOf('报销');
  assert.ok(photo >= 0, '摄影事实应该被召回');
  assert.ok(expense === -1 || photo < expense, '相关事实应排在无关事实前面');
});

test('旧格式（纯字符串 fact）仍可读、可召回', (t) => {
  const service = makeService(t);
  service.write({ key: 'fact/legacy-1', value: '用户养了一只猫叫团子' });
  const recall = service.recall('我家猫最近不吃饭');
  assert.match(recall, /团子/);
});

test('召回遵守字符预算', (t) => {
  const service = makeService(t);
  for (let index = 0; index < 40; index += 1) {
    service.write({ key: `fact/bulk.${index}`, value: fact(`第 ${index} 条测试事实，内容长度中等，用来撑满预算`) });
  }
  const recall = service.recall('测试事实', { maxChars: 300 });
  assert.ok(recall.length <= 300, `召回长度 ${recall.length} 超过预算`);
});

test('整理：重复归档、过期归档、pin 保留、幂等', (t) => {
  const service = makeService(t);
  const stale = new Date(Date.now() - 400 * 86_400_000).toISOString();
  // 两条不同 key、同一句话（模拟旧格式重复）
  service.write({ key: 'fact/legacy-a', value: '用户喜欢在早上工作' });
  service.write({ key: 'fact/legacy-b', value: '用户喜欢在早上工作' });
  // 过期低置信度
  service.write({ key: 'fact/temp.old', value: fact('用户的临时偏好：周末去爬山', { validFrom: stale, confidence: 0.2 }) });
  // 同样过期，但 pin 了
  service.write({ key: 'fact/keep.pinned', value: fact('用户要求永远记住：会议提前 10 分钟', { validFrom: stale, confidence: 0.2, pinned: true }) });

  const report = tidyFacts(service);
  assert.equal(report.checked, 4);
  assert.equal(report.duplicates, 1, '重复的两条应归档一条');
  assert.equal(report.stale, 1, '过期低置信度应归档一条');
  assert.equal(report.archived, 2);

  const active = service
    .list({ prefix: 'fact/', limit: 50 })
    .map((entry) => normalizeFact(entry.value))
    .filter((value) => !value.validTo);
  assert.equal(active.length, 2);
  assert.ok(active.some((value) => value.text.includes('早上工作')));
  assert.ok(active.some((value) => value.text.includes('会议提前')));

  // 归档不是删除：值还在，只是带 validTo，可以回看/恢复
  const archived = service
    .list({ prefix: 'fact/', limit: 50 })
    .map((entry) => normalizeFact(entry.value))
    .filter((value) => value.validTo);
  assert.equal(archived.length, 2);
  assert.ok(archived.every((value) => value.text.length > 0));

  // 再整理一次不该产生新的归档
  const second = tidyFacts(service);
  assert.equal(second.archived, 0);
  assert.equal(second.checked, 2);
});

test('整理后：归档的事实不再被召回', (t) => {
  const service = makeService(t);
  service.write({ key: 'fact/legacy-x', value: '用户的旧地址在望京' });
  service.write({ key: 'fact/legacy-y', value: '用户的旧地址在望京' });
  tidyFacts(service);
  const recall = service.recall('我住哪');
  assert.equal((recall.match(/望京/g) || []).length, 1);
});
