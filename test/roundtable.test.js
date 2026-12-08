/**
 * 决策圆桌：多模型独立讨论、第二轮质疑、裁判收敛、配置读写。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { RoundtableService } from '../src/harness/roundtable.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function fakeModelServer() {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { /* ignore */ }
      const system = String(body.messages?.find((item) => item.role === 'system')?.content || '');
      const content = system.includes('裁判')
        ? JSON.stringify({
          recommendation: '先补测试，再小步重构',
          reasons: ['当前风险可控', '测试能兜住回归'],
          consensus: '先补测试、拆小步',
          dissent: '可能影响本周交付',
          confidence: 'medium',
          needsUser: false,
          nextSteps: ['先补关键路径测试', '再拆成两个小 PR'],
        })
        : system.includes('决策圆桌中的')
          ? JSON.stringify({
            recommendation: system.includes('风险派') ? '先准备回滚开关，再做最小改动' : '可以重构，但先补测试',
            reasons: ['当前改动面大', '测试能兜住回归'],
            risk: '本周上线时间可能被挤压',
            confidence: 'medium',
          })
          : system.includes('质疑')
            ? '质疑：如果本周必须上线，先补测试可能来不及；建议先做最小回滚方案。'
            : '结论：可以重构，但要先补测试。理由：当前改动面大；风险：交付时间；置信度：中。';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: 'chatcmpl-roundtable',
        object: 'chat.completion',
        model: body.model || 'fake',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 },
      }));
    });
  });
  return server;
}

test('决策圆桌：多模型讨论、两轮质疑、裁判收敛和配置读写', { timeout: 60_000 }, async (t) => {
  const fake = fakeModelServer();
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  const fakePort = fake.address().port;
  const home = mkdtempSync(join(tmpdir(), 'n0ts-roundtable-'));
  const server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '圆桌测试', deviceName: '测试机' },
  });
  t.after(async () => {
    await server.close();
    fake.close();
    rmSync(home, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.port}`;
  const headers = { authorization: `Bearer ${server.core.settings.uiToken}`, 'content-type': 'application/json' };

  const models = await fetch(`${base}/api/models`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      provider: {
        id: 'fake_roundtable',
        name: 'Fake Roundtable',
        kind: 'openai',
        baseURL: `http://127.0.0.1:${fakePort}/v1`,
        apiKey: 'sk-fake',
        custom: true,
        models: [
          { id: 'model-a', name: 'Model A' },
          { id: 'model-b', name: 'Model B' },
        ],
      },
      makeDefault: { model: 'model-a' },
    }),
  }).then((res) => res.json());
  assert.equal(models.ok, true);

  const config = await fetch(`${base}/api/roundtable`, { headers }).then((res) => res.json());
  assert.equal(config.ok, true);
  assert.equal(config.config.seats, 2);
  assert.equal(config.models.length, 2);

  const saved = await fetch(`${base}/api/roundtable`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      seats: 2,
      rounds: 2,
      models: [{ provider: 'fake_roundtable', model: 'model-a' }, { provider: 'fake_roundtable', model: 'model-b' }],
    }),
  }).then((res) => res.json());
  assert.equal(saved.config.rounds, 2);
  assert.equal(saved.config.models.length, 2);

  const result = await server.core.roundtable.run({
    question: '现在要不要重构登录模块？',
    context: '本周还要上线两个小功能，现有测试覆盖一般。',
    stakes: 'high',
    rounds: 2,
  });
  assert.equal(result.ok, true);
  assert.equal(result.participants.length, 2);
  assert.equal(result.rounds.length, 2);
  assert.ok(result.rounds[0].opinions.length >= 2);
  assert.ok(result.rounds[0].opinions.every((opinion) => opinion.recommendation));
  assert.ok(result.rounds[0].opinions.some((opinion) => opinion.risk));
  assert.equal(result.memo.recommendation, '先补测试，再小步重构');
  assert.equal(result.memo.consensus, '先补测试、拆小步');
  assert.equal(result.memo.needsUser, false);
  assert.ok(result.usage.total >= 180);
  assert.match(result.summary, /决策圆桌/);
  assert.match(result.summary, /先补测试/);

  const after = await fetch(`${base}/api/roundtable`, { headers }).then((res) => res.json());
  assert.equal(after.usage.runs, 1);
  assert.ok(after.usage.tokens > 0);

  const tools = createAssistantTools({ core: server.core, sessionId: 'main' });
  const toolResult = await tools.roundtable.run({ question: '要不要换掉当前供应商？', seats: 2, rounds: 1 });
  assert.equal(toolResult.ok, true);
  assert.equal(toolResult.needsUser, false);
  const messages = server.core.chat.messages(20).messages;
  assert.ok(messages.some((message) => message.roundtable), '圆桌结果应该写进会话，供 UI 展示');

  const decisions = await fetch(`${base}/api/decisions`, { headers }).then((res) => res.json());
  assert.ok(decisions.recent.length >= 2, '圆桌决策应写入最近决策记录');
  assert.equal(decisions.recent[0].question, '要不要换掉当前供应商？');

  const added = await fetch(`${base}/api/decisions/rules`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ mode: 'ask', question: '要不要换掉当前供应商？', recommendation: '先比较价格' }),
  }).then((res) => res.json());
  assert.equal(added.ok, true);
  assert.equal(added.rule.mode, 'ask');
  assert.match(server.core.chat.sessionPrompt(), /这类决策：必须先问我/);

  const removed = await fetch(`${base}/api/decisions/rules?id=${encodeURIComponent(added.rule.id)}`, {
    method: 'DELETE',
    headers,
  }).then((res) => res.json());
  assert.equal(removed.rules.length, 0);
});

test('决策圆桌：只有一个模型时标记为单模型多角色推演', { timeout: 60_000 }, async (t) => {
  const fake = fakeModelServer();
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  const fakePort = fake.address().port;
  const home = mkdtempSync(join(tmpdir(), 'n0ts-roundtable-single-'));
  const server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '单模型圆桌', deviceName: '测试机' },
  });
  t.after(async () => {
    await server.close();
    fake.close();
    rmSync(home, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.port}`;
  const headers = { authorization: `Bearer ${server.core.settings.uiToken}`, 'content-type': 'application/json' };
  await fetch(`${base}/api/models`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      provider: {
        id: 'fake_single',
        name: 'Fake Single',
        kind: 'openai',
        baseURL: `http://127.0.0.1:${fakePort}/v1`,
        apiKey: 'sk-fake',
        custom: true,
        models: [{ id: 'only-model', name: 'Only Model' }],
      },
      makeDefault: { model: 'only-model' },
    }),
  });
  const result = await server.core.roundtable.run({ question: '要不要换供应商？', seats: 3, rounds: 1 });
  assert.equal(result.diversity, 'single');
  assert.match(result.summary, /单模型多角色/);
});

test('决策圆桌：需要拍板时推送到主要渠道，自动结论不推', () => {
  const sent = [];
  const service = new RoundtableService({ core: { channels: { notifyPrimary: (text) => sent.push(text) } } });
  service.notifyDecision({ question: '要不要上线？', memo: { needsUser: true, recommendation: '先灰度', dissent: '回滚成本高' } });
  service.notifyDecision({ question: '今天先写代码？', memo: { needsUser: false, recommendation: '先写代码' } });
  assert.equal(sent.length, 1);
  assert.match(sent[0], /需要你拍板/);
  assert.match(sent[0], /先灰度/);
});

test('决策圆桌：席位 JSON 被截断时仍能提取字段', () => {
  const service = new RoundtableService({ core: {} });
  const truncated = '```json\n{"recommendation":"先修配置页","reasons":["用户会静默误选","修起来快"],"risk":"圆桌记录暂时丢失","confidence":"hi';
  const parsed = service.parseSeatOutput(truncated);
  assert.equal(parsed.recommendation, '先修配置页');
  assert.deepEqual(parsed.reasons, ['用户会静默误选', '修起来快']);
  assert.equal(parsed.risk, '圆桌记录暂时丢失');
  assert.equal(parsed.confidence, 'medium');
});
