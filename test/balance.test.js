import test from 'node:test';
import assert from 'node:assert/strict';
import { collectBalances, clearBalanceCache } from '../src/harness/balance.js';

const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
});

test('余额：DeepSeek 返回可用状态和分项余额', async () => {
  clearBalanceCache();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return jsonResponse({
      is_available: false,
      balance_infos: [{ currency: 'CNY', total_balance: '-0.03', granted_balance: '0.00', topped_up_balance: '-0.03' }],
    });
  };
  const result = await collectBalances([{
    id: 'deepseek',
    name: 'DeepSeek',
    baseURL: 'https://api.deepseek.com',
    apiKey: 'sk-test-deepseek',
  }], { fetchImpl, force: true });
  assert.equal(result.providers.length, 1);
  const provider = result.providers[0];
  assert.equal(provider.kind, 'balance');
  assert.equal(provider.status, 'warning');
  assert.equal(provider.available, false);
  assert.equal(provider.currency, 'CNY');
  assert.equal(provider.balance, -0.03);
  assert.equal(provider.items[1].value, 0);
  assert.ok(calls[0].endsWith('/user/balance'));
  assert.ok(!JSON.stringify(provider).includes('sk-test-deepseek'));
});

test('余额：OpenCode Go 返回 5 小时 / 周 / 月窗口和套餐上限', async () => {
  clearBalanceCache();
  const fetchImpl = async (url) => {
    if (url.endsWith('/inference/go/v1/usage')) {
      return jsonResponse({
        usage: {
          rolling: { status: 'ok', percent: 4, resetsAt: '2026-12-04T02:01:00.000Z' },
          weekly: { status: 'ok', percent: 1, resetsAt: '2026-12-07T00:00:00.000Z' },
          monthly: { status: 'ok', percent: 0, resetsAt: '2027-01-03T20:57:01.000Z' },
        },
      });
    }
    if (url.endsWith('/inference/go/v1/models')) {
      return jsonResponse({
        object: 'list',
        data: [{ id: 'deepseek-v4.1-flash', go: { monthly_usage: { go: 100, 'go-plus': 200, 'go-teams': 105 } } }],
      });
    }
    return jsonResponse({ error: 'not found' }, 404);
  };
  const result = await collectBalances([{
    id: 'opencode-go',
    name: 'OpenCode Go',
    baseURL: 'https://opencode.ai/inference/go/openai/v1',
    apiKey: 'oc_sk_test',
  }], { fetchImpl, force: true, defaultModel: 'deepseek-v4.1-flash' });
  const provider = result.providers[0];
  assert.equal(provider.kind, 'quota');
  assert.equal(provider.model, 'deepseek-v4.1-flash');
  assert.deepEqual(provider.plans, { go: 100, 'go-plus': 200, 'go-teams': 105 });
  assert.equal(provider.windows.length, 3);
  assert.equal(provider.windows[0].label, '5 小时');
  assert.equal(provider.windows[0].remainingPercent, 96);
  assert.equal(provider.windows[2].remainingPercent, 100);
  assert.equal(provider.windows[1].resetsAt, '2026-12-07T00:00:00.000Z');
});

test('余额：没有公开接口的服务商明确返回未适配', async () => {
  clearBalanceCache();
  const result = await collectBalances([{
    id: 'custom-gateway',
    name: '自定义网关',
    baseURL: 'https://example.com/v1',
    apiKey: 'sk-custom',
    doc: 'https://example.com/docs',
  }], { force: true });
  const provider = result.providers[0];
  assert.equal(provider.kind, 'unknown');
  assert.equal(provider.status, 'unsupported');
  assert.match(provider.note, /没有提供公开/);
  assert.equal(provider.billingUrl, 'https://example.com/docs');
});

test('余额：查询失败不会丢掉供应商，也不会抛整页错误', async () => {
  clearBalanceCache();
  const fetchImpl = async () => jsonResponse({ error: { message: 'Unauthorized' } }, 401);
  const result = await collectBalances([{
    id: 'deepseek',
    name: 'DeepSeek',
    baseURL: 'https://api.deepseek.com',
    apiKey: 'sk-bad',
  }], { fetchImpl, force: true });
  const provider = result.providers[0];
  assert.equal(provider.status, 'error');
  assert.match(provider.error, /Unauthorized/);
});
