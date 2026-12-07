/**
 * 记忆工具：模型能主动查、能写，写入带审计。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssistantTools } from '../src/harness/assistant-tools.js';

function stubCore() {
  const written = [];
  const audited = [];
  const core = {
    deviceId: 'dev_mem',
    settings: { device: { name: '测试机', platform: 'win32' } },
    state: {},
    audit: { append: (entry) => audited.push(entry) },
    memory: {
      write(entry) {
        written.push(entry);
        return { seq: written.length, key: entry.key };
      },
      search(query, limit) {
        assert.equal(typeof query, 'string');
        return [{
          key: 'fact/person.name/nuts',
          value: { text: '我叫坚果', kind: 'fact', confidence: 1, source: 'manual' },
          updatedAt: Date.now(),
        }].slice(0, limit);
      },
    },
  };
  return { core, written, audited };
}

test('memory_write：写事实并记审计', async () => {
  const { core, written, audited } = stubCore();
  const tools = createAssistantTools({ core, sessionId: 'main' });
  assert.equal(tools.memory_write.approval, true, '记忆会进入系统提示，写入前需要批准');
  const result = await tools.memory_write.run({ text: '我叫坚果' });
  assert.equal(result.ok, true);
  assert.match(result.key, /^fact\/person\.name/);
  assert.equal(written.length, 1);
  assert.equal(written[0].value.text, '我叫坚果');
  assert.deepEqual(written[0].tags, ['assistant']);
  assert.equal(audited[0].action, 'memory.write');
});

test('memory_search：返回 key、文本和来源', async () => {
  const { core } = stubCore();
  const tools = createAssistantTools({ core, sessionId: 'main' });
  const result = await tools.memory_search.run({ query: '名字' });
  assert.equal(result.query, '名字');
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].text, '我叫坚果');
  assert.equal(result.items[0].kind, 'fact');
  assert.equal(result.items[0].confidence, 1);
});
