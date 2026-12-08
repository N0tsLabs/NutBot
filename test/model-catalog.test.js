/**
 * 模型目录：点开某个供应商必须按 id 精确命中。
 * 之前用 ?q=deepseek&limit=5，q 会连同「提供 deepseek 模型的其它供应商」一起命中，
 * 结果 DeepSeek 本人被挤出前 5 条，界面提示「供应商不存在」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('模型目录：按 id 精确取供应商，不受 q 的模糊命中影响', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-catalog-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent, init: { name: '坚果', deviceName: '本机' } });
  const base = `http://127.0.0.1:${server.port}`;
  const headers = { authorization: `Bearer ${server.core.settings.uiToken}` };

  const exact = await fetch(`${base}/api/models/catalog?id=deepseek`, { headers }).then((res) => res.json());
  assert.equal(exact.ok, true);
  assert.equal(exact.providers.length, 1);
  assert.equal(exact.providers[0].id, 'deepseek');
  assert.ok((exact.providers[0].models || []).length > 0, '应该带出模型列表');

  const missing = await fetch(`${base}/api/models/catalog?id=no-such-provider`, { headers });
  assert.equal(missing.status, 404);

  // 搜索仍然可用（q 不再被 id 查询影响），并且供应商名命中排在模型命中前面。
  const search = await fetch(`${base}/api/models/catalog?q=deepseek&limit=5`, { headers }).then((res) => res.json());
  assert.equal(search.ok, true);
  assert.ok(search.providers.length > 0);
  assert.equal(search.providers[0].id, 'deepseek');
  assert.ok((search.providers[0].models || []).length > 0, 'DeepSeek 应带出自己的模型');

  // 默认排序：OpenCode Go、国产/常用模型在前，并带推荐、成本档位和取 Key 链接。
  const popular = await fetch(`${base}/api/models/catalog`, { headers }).then((res) => res.json());
  assert.equal(popular.providers[0].id, 'opencode-go');
  const deepseek = popular.providers.find((provider) => provider.id === 'deepseek');
  assert.ok(deepseek, 'DeepSeek 应在第一屏');
  assert.equal(deepseek.recommended, true);
  assert.ok(deepseek.keyUrl.startsWith('https://'));
  assert.ok(deepseek.costHint);
  const ranks = popular.providers.slice(0, 8).map((provider) => provider.popularRank);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), '常见供应商应按 popularRank 递增');

  // 已配置的供应商要排在最前，默认供应商再优先。
  await fetch(`${base}/api/models`, {
    method: 'PUT',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      provider: { id: 'openai', apiKey: 'sk-test', models: [{ id: 'gpt-test', name: 'GPT Test' }] },
      makeDefault: { model: 'gpt-test' },
    }),
  });
  const list = await fetch(`${base}/api/models/catalog`, { headers }).then((res) => res.json());
  assert.equal(list.providers[0].id, 'openai', '已配置且默认的供应商应在第一个');
  assert.equal(list.providers[0].configured, true);
});
