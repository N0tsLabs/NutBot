/**
 * 记忆补全：事件摘要（L3）、今天记住了什么、撤销/恢复、来源消息。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryService, localDay } from '../src/memory/service.js';
import { MemoryExtractor } from '../src/harness/memory-extract.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function makeMemory() {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-episode-'));
  const memory = new MemoryService({
    paths: { oplog: join(home, 'ops.jsonl'), snapshot: join(home, 'snap.json') },
    deviceId: 'dev_ep',
    logger: silent,
  }).open();
  return { home, memory };
}

test('事件摘要：写一条 L3 episode，召回按相关度带上', async (t) => {
  const { home, memory } = makeMemory();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const core = {
    memory,
    paths: { catalog: join(home, 'catalog.json') },
    state: {
      memory,
      models: () => ({
        default: { provider: 'fake', model: 'fake' },
        providers: { fake: { apiKey: 'k', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
      }),
    },
    kick() {},
    blobs: {},
  };
  const extractor = new MemoryExtractor({
    core,
    chatFn: async ({ messages }) => {
      const prompt = String(messages?.[0]?.content || '');
      if (prompt.includes('输出一个 JSON：{"summary"')) {
        return { text: JSON.stringify({ summary: '用户和我讨论了周报模板，决定每周五生成', decisions: ['每周五生成周报'], open: ['等设计师给封面'], topics: ['周报', '周五'] }) };
      }
      return { text: JSON.stringify({ facts: [{ text: '用户喜欢周五生成周报', slot: 'preference.weekly_report', kind: 'preference', confidence: 0.8, keywords: ['周报'] }], profile: {} }) };
    },
  });
  const episode = await extractor.episode({ userText: '以后每周五帮我生成周报', assistantText: '好的，每周五会生成周报', runId: 'run_1', sessionId: 'main' });
  assert.ok(episode?.text.includes('周报'));
  assert.equal(episode.day, localDay());
  const all = memory.episodes(10);
  assert.equal(all.length, 1);
  assert.equal(all[0].text, episode.text);
  const recall = memory.recall('周报', { maxChars: 2000 });
  assert.match(recall, /事件摘要|\[.*\] 用户和我讨论了周报模板|用户和我讨论了周报模板/);
});

test('今天记住了什么 + 撤销/恢复', (t) => {
  const { home, memory } = makeMemory();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const day = localDay();
  memory.write({ key: 'fact/preference.weekend', value: { text: '周末喜欢爬山', kind: 'preference', confidence: 0.8, validFrom: new Date().toISOString(), validTo: null, source: 'run_a', sourceMessageId: 'run_a', rememberedOn: day, pinned: false } });
  memory.write({ key: 'fact/person.name', value: { text: '用户叫阿城', kind: 'fact', confidence: 0.9, validFrom: new Date().toISOString(), validTo: null, source: 'run_b', sourceMessageId: 'run_b', rememberedOn: '2020-01-01', pinned: false } });
  const today = memory.todayRemembered();
  assert.equal(today.length, 1);
  assert.equal(today[0].text, '周末喜欢爬山');
  const undone = memory.undoRemembered();
  assert.equal(undone.undone, 1);
  assert.equal(memory.todayRemembered().length, 0, '撤销后不再出现在今天列表');
  const archived = memory.get('fact/preference.weekend').value;
  assert.ok(archived.validTo, '撤销 = 归档（validTo），不物理删除');
  const restored = memory.restoreUndo();
  assert.equal(restored.restored, 1);
  assert.equal(memory.todayRemembered().length, 1, '恢复后重新出现');
  assert.equal(memory.get('fact/preference.weekend').value.validTo, null);
});
