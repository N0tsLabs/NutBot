/**
 * 引导页模型供应商搜索：搜 GPT 要找到 OpenAI 且排最前；中文别名（千问）可用。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('引导页目录：搜索 gpt / openai / 千问 把官方供应商排最前', { timeout: 120_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-cat-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const app = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.port}`;

  const gpt = await fetch(`${base}/api/setup/catalog?q=gpt&limit=12`).then((r) => r.json());
  assert.equal(gpt.ok, true);
  assert.ok(gpt.total >= 50, 'gpt 应该匹配到很多供应商');
  assert.equal(gpt.providers[0].id, 'openai', '搜 gpt 时 OpenAI 排最前');
  assert.equal(gpt.metaSource, 'bundled-static');

  const openai = await fetch(`${base}/api/setup/catalog?q=openai&limit=12`).then((r) => r.json());
  assert.equal(openai.providers[0].id, 'openai');

  const qianwen = await fetch(`${base}/api/setup/catalog?q=${encodeURIComponent('千问')}&limit=8`).then((r) => r.json());
  assert.equal(qianwen.providers[0].id, 'alibaba');

  const claude = await fetch(`${base}/api/setup/catalog?q=claude&limit=8`).then((r) => r.json());
  assert.equal(claude.providers[0].id, 'anthropic');

  const all = await fetch(`${base}/api/setup/catalog?limit=300`).then((r) => r.json());
  assert.ok(all.total > 200, '目录包含 200+ 供应商');
  const ids = all.providers.map((p) => p.id);
  assert.ok(ids.includes('openai') && ids.includes('anthropic') && ids.includes('google'), '常见供应商都在目录里');
});
