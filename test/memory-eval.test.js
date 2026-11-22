/**
 * 记忆评估集：固定的事实 + 固定的问题，检查「该记得的有没有被召回」。
 *
 * 这是 docs/memory.md 第 10 节里说的「召回率」的最小可执行版本：
 * 不评估措辞，只评估「这条事实有没有进入上下文」——模型再怎么好，
 * 没进上下文就是记不住。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryService } from '../src/memory/service.js';

const SEED = [
  { key: 'fact/work.company', text: '用户在一家做工业软件的公司上班，职位是后端工程师' },
  { key: 'fact/work.hours', text: '用户通常晚上十点后才有空处理私人事情' },
  { key: 'fact/preference.conclusion_first', text: '用户偏好先看结论，再看细节' },
  { key: 'fact/preference.no_emoji', text: '用户不喜欢回复里出现多余的表情符号' },
  { key: 'fact/family.wife', text: '用户的妻子叫林岚，是一名医生' },
  { key: 'fact/pet.cat', text: '用户养了一只橘猫，名字叫团子' },
  { key: 'fact/hobby.photo', text: '用户喜欢摄影，主力相机是富士 X-T5' },
  { key: 'fact/project.n0ts', text: '用户正在做一个叫坚果助手的个人助理项目' },
  { key: 'fact/health.sleep', text: '用户长期睡眠不足，通常在凌晨一点左右睡觉' },
  { key: 'fact/city.home', text: '用户住在北京，公司在滨江' },
  { key: 'fact/travel.plan', text: '用户计划十一月去日本京都看红叶' },
  { key: 'fact/commitment.report', text: '用户答应这周五之前把季度报告交上去' },
];

/** 每个场景：问一句话，期望召回里出现的关键词。 */
const CASES = [
  { question: '我周末想带相机出去转转', expect: '富士' },
  { question: '团子今天又吐了，要不要去医院', expect: '橘猫' },
  { question: '我老婆最近值夜班比较多', expect: '林岚' },
  { question: '这个季度报告还差一点', expect: '季度报告' },
  { question: '我最近总是睡不够', expect: '睡眠' },
  { question: '十一月想请几天假', expect: '京都' },
  { question: '公司离我住的地方远吗', expect: '滨江' },
  { question: '我这个项目后面怎么规划', expect: '坚果助手' },
  { question: '回复我简短一点就行', expect: '结论' },
  { question: '帮我看看这个接口怎么改', expect: '后端工程师' },
];

test('记忆评估集：10 个问题都能召回对应事实', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-eval-'));
  const service = new MemoryService({
    paths: { oplog: join(dir, 'ops.jsonl'), snapshot: join(dir, 'snap.json') },
    maxValueBytes: 64 * 1024,
  }).open();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  for (const item of SEED) {
    service.write({
      key: item.key,
      value: {
        text: item.text,
        kind: 'fact',
        confidence: 0.75,
        validFrom: new Date(Date.now() - 7 * 86_400_000).toISOString(),
        validTo: null,
        pinned: false,
        slot: item.key.slice('fact/'.length),
      },
    });
  }

  const failures = [];
  for (const item of CASES) {
    const recall = service.recall(item.question, { maxChars: 1500 });
    if (!recall.includes(item.expect)) failures.push(`${item.question} → 期望「${item.expect}」`);
  }
  assert.deepEqual(failures, [], `未召回：\n${failures.join('\n')}`);
  t.diagnostic(`10/10 命中，平均上下文 ${Math.round(service.recall('随便聊聊').length)} 字`);
});

test('记忆评估集：无关问题不会把整库都塞进去', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-eval2-'));
  const service = new MemoryService({
    paths: { oplog: join(dir, 'ops.jsonl'), snapshot: join(dir, 'snap.json') },
    maxValueBytes: 64 * 1024,
  }).open();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  for (const item of SEED) {
    service.write({ key: item.key, value: { text: item.text, confidence: 0.75, validFrom: new Date().toISOString(), validTo: null } });
  }
  const recall = service.recall('今天天气怎么样', { maxChars: 150 });
  assert.ok(recall.length <= 150);
  // 12 条事实不可能全进来：预算封顶后只保留一小部分。
  const included = SEED.filter((item) => recall.includes(item.text.slice(0, 8))).length;
  assert.ok(included < SEED.length, `应只召回一部分，实际 ${included}/${SEED.length}`);
  assert.ok(included <= 8, `150 字预算内不该塞进 ${included} 条`);
});
