import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chatCompletion,
  maskProvider,
  mergeProviders,
  normalizeCatalog,
  providerKind,
  testProvider,
} from '../src/harness/models.js';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

test('normalizeCatalog 裁剪并排序供应商与模型', () => {
  const catalog = normalizeCatalog({
    deepseek: {
      id: 'deepseek',
      name: 'DeepSeek',
      api: 'https://api.deepseek.com',
      models: {
        a: { id: 'a', name: 'A', limit: { context: 128000 }, release_date: '2026-01-01' },
        b: { id: 'b', name: 'B', release_date: '2026-05-01', reasoning: true },
      },
    },
    empty: { id: 'empty', name: 'Empty', models: {} },
  });
  assert.equal(catalog.providers.length, 1, '没有模型的供应商被过滤');
  assert.equal(catalog.providers[0].models[0].id, 'b', '按发布日期倒序');
  assert.equal(catalog.providers[0].models[1].context, 128000);
});

test('providerKind 识别 Anthropic/Google，其余按 OpenAI 兼容', () => {
  assert.equal(providerKind({ id: 'anthropic', npm: '@ai-sdk/anthropic' }), 'anthropic');
  assert.equal(providerKind({ id: 'google', npm: '@ai-sdk/google' }), 'google');
  assert.equal(providerKind({ id: 'deepseek', npm: '@ai-sdk/openai-compatible' }), 'openai');
  assert.equal(providerKind({ id: 'custom_x', kind: 'google' }), 'google');
});

test('mergeProviders 把自定义供应商与目录合并，配置优先', () => {
  const catalog = { providers: [{ id: 'deepseek', name: 'DeepSeek', api: 'https://api.deepseek.com', models: [] }] };
  const merged = mergeProviders(catalog, {
    providers: {
      deepseek: { apiKey: 'sk-x', baseURL: 'https://proxy.example.com', models: [] },
      custom_1: { name: '公司网关', baseURL: 'https://gw.example.com/v1', apiKey: 'sk-y', custom: true, models: [{ id: 'm1', name: 'M1' }] },
    },
  });
  const deepseek = merged.find((provider) => provider.id === 'deepseek');
  assert.equal(deepseek.baseURL, 'https://proxy.example.com');
  assert.equal(deepseek.custom, false);
  const custom = merged.find((provider) => provider.id === 'custom_1');
  assert.equal(custom.name, '公司网关');
  assert.equal(custom.custom, true);
  assert.equal(custom.models[0].id, 'm1');
});

test('testProvider 用 /models 验证 Key', async () => {
  let called = '';
  const fetchImpl = async (url) => {
    called = url;
    return jsonResponse({ data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }] });
  };
  const result = await testProvider({
    provider: { id: 'deepseek', api: 'https://api.deepseek.com', npm: '@ai-sdk/openai-compatible', models: [] },
    apiKey: 'sk-test',
    fetchImpl,
  });
  assert.equal(result.ok, true);
  assert.match(called, /\/models$/);
  assert.deepEqual(result.models, ['deepseek-flash', 'deepseek-v4-pro']);
});

test('testProvider 遇到 401 直接报 Key 无效', async () => {
  const fetchImpl = async () => jsonResponse({ error: { message: 'bad key' } }, 401);
  await assert.rejects(
    () => testProvider({ provider: { id: 'openai', api: 'https://api.openai.com/v1', models: [] }, apiKey: 'x', fetchImpl }),
    /API Key 无效/,
  );
});

test('chatCompletion 解析 OpenAI 兼容响应（含 reasoning 兜底）', async () => {
  let body = null;
  const fetchImpl = async (url, options) => {
    body = JSON.parse(options.body);
    return jsonResponse({ model: body.model, choices: [{ message: { content: '', reasoning_content: '思考结果' } }], usage: { total_tokens: 3 } });
  };
  const result = await chatCompletion({
    provider: { id: 'deepseek', api: 'https://api.deepseek.com', npm: '@ai-sdk/openai-compatible' },
    apiKey: 'sk-test',
    model: 'deepseek-flash',
    messages: [{ role: 'user', content: 'hi' }],
    fetchImpl,
  });
  assert.equal(body.model, 'deepseek-flash');
  assert.equal(body.stream, false);
  assert.equal(result.text, '思考结果');
});

test('chatCompletion 在 404 时回退到 /v1 路径', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (urls.length === 1) return jsonResponse({ error: { message: 'not found' } }, 404);
    return jsonResponse({ choices: [{ message: { content: 'ok' } }] });
  };
  const result = await chatCompletion({
    provider: { id: 'custom', api: 'https://gw.example.com', kind: 'openai' },
    apiKey: 'k',
    model: 'm',
    messages: [{ role: 'user', content: 'hi' }],
    fetchImpl,
  });
  assert.equal(result.text, 'ok');
  assert.match(urls[0], /\/chat\/completions$/);
  assert.match(urls[1], /\/v1\/chat\/completions$/);
});

test('chatCompletion 流式返回并逐段回调', async () => {
  const encoder = new TextEncoder();
  const chunks = [
    'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
    'data: [DONE]\n\n',
  ];
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  const fetchImpl = async () => ({ ok: true, status: 200, body, text: async () => '' });
  const deltas = [];
  const result = await chatCompletion({
    provider: { id: 'deepseek', api: 'https://api.deepseek.com', npm: '@ai-sdk/openai-compatible' },
    apiKey: 'sk-test',
    model: 'deepseek-flash',
    messages: [{ role: 'user', content: 'hi' }],
    stream: true,
    onDelta: (text) => deltas.push(text),
    fetchImpl,
  });
  assert.equal(result.text, '你好');
  assert.deepEqual(deltas, ['你', '好']);
});

test('maskProvider 不泄漏 Key', () => {
  const masked = maskProvider({ apiKey: 'sk-1234567890', baseURL: 'https://x' });
  assert.equal(masked.apiKey, undefined);
  assert.equal(masked.hasKey, true);
  assert.equal(masked.keyHint, '••••7890');
  assert.ok(!JSON.stringify(masked).includes('1234567890'));
});
