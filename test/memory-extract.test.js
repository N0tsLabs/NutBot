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
  return {
    entries,
    core: {
      paths: { catalog: join(tmpdir(), `n0ts-mem-catalog-${Date.now()}.json`) },
      logger: silent,
      events: new EventEmitter(),
      state: {
        models: () => ({
          default: { provider: 'fake', model: 'fake-model' },
          providers: { fake: { apiKey: 'sk-fake', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
        }),
        memory: {
          list: ({ prefix }) => entries.filter((entry) => entry.key.startsWith(prefix)).map((entry) => ({ key: entry.key, value: entry.value })),
        },
        set: (key, value) => {
          const existing = entries.findIndex((entry) => entry.key === key);
          if (existing >= 0) entries[existing] = { key, value };
          else entries.push({ key, value });
        },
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

  const again = await extractor.extract({ userText: '我叫测试用户，喜欢简洁', assistantText: '记住了' });
  assert.equal(again.length, 0);
  assert.equal(entries.filter((entry) => entry.key.startsWith('fact/')).length, 2);
});

test('记忆抽取：容忍 ```json 包裹，忽略无效内容', async () => {
  const { core, entries } = stubCore();
  const chatFn = async () => ({ text: '```json\n{"facts":["用户在工作站上写代码"]}\n```' });
  const extractor = new MemoryExtractor({ core, chatFn });
  const saved = await extractor.extract({ userText: '我在工作站写代码', assistantText: '好' });
  assert.equal(saved.length, 1);
  assert.ok(entries.some((entry) => entry.value === '用户在工作站上写代码'));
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


