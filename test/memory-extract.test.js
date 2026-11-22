import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MemoryExtractor } from '../src/harness/memory-extract.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = [];
  const memory = {
    list: ({ prefix }) => entries.filter((entry) => entry.key.startsWith(prefix)).map((entry) => ({ key: entry.key, value: entry.value })),
    write: ({ key, value }) => {
      const existing = entries.findIndex((entry) => entry.key === key);
      if (existing >= 0) entries[existing] = { key, value };
      else entries.push({ key, value });
    },
  };
  return {
    entries,
    core: {
      paths: { catalog: join(tmpdir(), `n0ts-mem-catalog-${Date.now()}.json`) },
      logger: silent,
      events: new EventEmitter(),
      memory,
      state: {
        models: () => ({
          default: { provider: 'fake', model: 'fake-model' },
          providers: { fake: { apiKey: 'sk-fake', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
        }),
        memory,
        set: (key, value) => memory.write({ key, value }),
      },
      kick() {},
    },
  };
}

test('记忆抽取：写入 fact/* 并去重', async () => {
  const { core, entries } = stubCore();
  const chatFn = async () => ({ text: '{"facts":["用户叫测试用户","用户喜欢简洁的回答"]}' });
  const extractor = new MemoryExtractor({ core, chatFn });
  const saved = await extractor.extract({ userText: '我叫测试用户，喜欢简洁', assistantText: '记住了' });
  assert.equal(saved.length, 2);
  const facts = entries.filter((entry) => entry.key.startsWith('fact/'));
  assert.equal(facts.length, 2);
  assert.equal(facts[0].value.text, '用户叫测试用户');

  const again = await extractor.extract({ userText: '我叫测试用户，喜欢简洁', assistantText: '记住了' });
  assert.equal(again.length, 0);
  assert.equal(entries.filter((entry) => entry.key.startsWith('fact/')).length, 2);
});

test('记忆抽取：同一个 slot 覆盖旧值，不并存', async () => {
  const { core, entries } = stubCore();
  let step = 0;
  const chatFn = async () => {
    step += 1;
    return {
      text: JSON.stringify({
        facts: [{
          text: step === 1 ? '用户偏好先看结论' : '用户偏好先给一句话总结',
          slot: 'preference.conclusion_first',
          kind: 'preference',
          confidence: 0.8,
        }],
      }),
    };
  };
  const extractor = new MemoryExtractor({ core, chatFn });
  await extractor.extract({ userText: '先给结论', assistantText: '好' });
  await extractor.extract({ userText: '以后先一句话总结', assistantText: '好' });

  const facts = entries.filter((entry) => entry.key === 'fact/preference.conclusion_first');
  assert.equal(facts.length, 1);
  assert.equal(facts[0].value.text, '用户偏好先给一句话总结');
  assert.equal(facts[0].value.confidence, 0.8);
  assert.equal(facts[0].value.validTo, null);
});

test('记忆抽取：保存关键词，供同义召回使用', async () => {
  const { core, entries } = stubCore();
  const chatFn = async () => ({
    text: JSON.stringify({
      facts: [{
        text: '用户喜欢摄影，主力相机是富士 X-T5',
        slot: 'hobby.photo',
        kind: 'fact',
        confidence: 0.9,
        keywords: ['拍照', '照片', '相机'],
      }],
    }),
  });
  const extractor = new MemoryExtractor({ core, chatFn });
  await extractor.extract({ userText: '我喜欢拍照，用富士', assistantText: '记下了' });
  const fact = entries.find((entry) => entry.key === 'fact/hobby.photo');
  assert.deepEqual(fact.value.keywords, ['拍照', '照片', '相机']);
});

test('记忆抽取：把已有槽位喂给模型，避免槽位漂移', async () => {
  const { core, entries } = stubCore();
  entries.push({ key: 'fact/preference.conclusion_first', value: { text: '用户偏好先看结论', slot: 'preference.conclusion_first' } });
  let captured = null;
  const chatFn = async (payload) => {
    captured = payload;
    return { text: '{"facts":[]}' };
  };
  const extractor = new MemoryExtractor({ core, chatFn });
  await extractor.extract({ userText: '我想先看总结', assistantText: '好' });
  const prompt = captured.messages[0].content;
  assert.match(prompt, /preference\.conclusion_first/);
  assert.match(prompt, /复用/);
});

test('记忆抽取：容忍 ```json 包裹，忽略无效内容', async () => {
  const { core, entries } = stubCore();
  const chatFn = async () => ({ text: '```json\n{"facts":["用户在工作站上写代码"]}\n```' });
  const extractor = new MemoryExtractor({ core, chatFn });
  const saved = await extractor.extract({ userText: '我在工作站写代码', assistantText: '好' });
  assert.equal(saved.length, 1);
  const fact = entries.find((entry) => entry.key.startsWith('fact/'));
  assert.equal(fact.value.text, '用户在工作站上写代码');
  assert.match(fact.key, /^fact\/memo\./);
});

test('记忆抽取：结构化 profile 写入 profile/* 并合并数组', async () => {
  const { core, entries } = stubCore();
  const chatFn = async () => ({
    text: JSON.stringify({
      facts: [],
      profile: { work: '独立开发者', interests: ['摄影', '开源'], city: '北京' },
    }),
  });
  const extractor = new MemoryExtractor({ core, chatFn });
  await extractor.extract({ userText: '我做独立开发，喜欢摄影和开源，在北京', assistantText: '记住了' });
  assert.ok(entries.some((entry) => entry.key === 'profile/work' && entry.value === '独立开发者'));
  assert.ok(entries.some((entry) => entry.key === 'profile/city' && entry.value === '北京'));
  assert.ok(entries.some((entry) => entry.key === 'profile/interests' && entry.value.includes('摄影')));
  assert.equal(entries.filter((entry) => entry.key.startsWith('profile/')).length, 3);
});

test('记忆抽取：模型输出不是 JSON 时安静失败', async () => {
  const { core, entries } = stubCore();
  const chatFn = async () => ({ text: '抱歉，我不确定。' });
  const extractor = new MemoryExtractor({ core, chatFn });
  assert.deepEqual(await extractor.extract({ userText: '随便', assistantText: '好' }), []);
  assert.equal(entries.length, 0);
});

test('记忆抽取：profile 数组去重合并', async () => {
  const { core, entries } = stubCore();
  let step = 0;
  const chatFn = async () => {
    step += 1;
    return {
      text: JSON.stringify({
        facts: [],
        profile: { interests: step === 1 ? ['摄影'] : ['摄影', '开源'] },
      }),
    };
  };
  const extractor = new MemoryExtractor({ core, chatFn });
  await extractor.extract({ userText: '我喜欢摄影', assistantText: '好' });
  await extractor.extract({ userText: '也喜欢开源', assistantText: '好' });
  assert.equal(entries.find((entry) => entry.key === 'profile/interests').value, '摄影、开源');
});


