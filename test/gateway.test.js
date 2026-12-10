/**
 * 本地模型网关：路由、模型列表和 Gemini ↔ OpenAI 转换。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { GatewayService, geminiToOpenAi, openAiToGemini } from '../src/harness/gateway.js';

function stubCore(options = {}) {
  const entries = new Map([
    ['config/gateway/port', options.port || 15722],
    ['config/models', {
      default: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
      providers: {
        'opencode-go': {
          name: 'OpenCode Go',
          apiKey: 'test-key',
          baseURL: options.baseURL || 'https://opencode.ai/zen/go/v1',
          kind: 'openai',
          models: [{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' }],
        },
        other: {
          name: 'Other',
          apiKey: 'other-key',
          baseURL: 'https://example.com/v1',
          kind: 'openai',
          models: [{ id: 'other-model', name: 'Other Model' }],
        },
      },
    }],
  ]);
  if (options.token) entries.set('config/gateway/token', options.token);
  return {
    deviceId: 'dev_gateway',
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
      models: () => entries.get('config/models'),
    },
  };
}

/** 假上游：记录请求，按 OpenAI 协议返回普通 JSON 或 SSE。 */
async function startUpstream() {
  const requests = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      requests.push({ url: req.url, headers: req.headers, body });
      if (body.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'O' } }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'K' } }] })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: 'upstream-1',
        model: 'deepseek-v4.1-flash',
        choices: [{
          message: {
            role: 'assistant',
            content: 'OK',
            ...(body.tools?.length ? {
              tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.js"}' } }],
            } : {}),
          },
          finish_reason: body.tools?.length ? 'tool_calls' : 'stop',
        }],
        usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function freePort(seed) {
  return 30000 + (seed % 20000);
}

test('网关：按 provider/model、模型 id、默认模型和首个可用供应商选路由', () => {
  const service = new GatewayService({ core: stubCore(), logger: null });
  assert.equal(service.routeFor('opencode-go/deepseek-v4.1-flash').providerId, 'opencode-go');
  assert.equal(service.routeFor('other-model').providerId, 'other');
  assert.equal(service.routeFor('unknown-model').providerId, 'opencode-go');
  assert.equal(service.routeFor('unknown-model').model, 'deepseek-v4.1-flash');
  assert.equal(service.routeFor('unknown-provider/model').providerId, 'opencode-go');
});

test('网关：模型列表包含已配置模型和默认模型', () => {
  const service = new GatewayService({ core: stubCore(), logger: null });
  const list = service.modelList();
  assert.ok(list.some((item) => item.id === 'opencode-go/deepseek-v4.1-flash'));
  assert.ok(list.some((item) => item.id === 'other/other-model'));
});

test('网关：Gemini 请求转换成 OpenAI 消息和工具', () => {
  const converted = geminiToOpenAi({
    systemInstruction: { parts: [{ text: '你是助手' }] },
    contents: [
      { role: 'user', parts: [{ text: '读一下文件' }] },
      { role: 'model', parts: [{ functionCall: { name: 'read_file', args: { path: 'a.js' } } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'read_file', response: { output: 'ok' } } }] },
    ],
    tools: [{
      functionDeclarations: [{
        name: 'read_file',
        description: '读取文件',
        parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      }],
    }],
  });
  assert.equal(converted.system, '你是助手');
  assert.equal(converted.messages[0].role, 'user');
  assert.equal(converted.messages[1].role, 'assistant');
  assert.equal(converted.messages[1].tool_calls[0].function.name, 'read_file');
  assert.equal(converted.messages[2].role, 'tool');
  assert.equal(converted.tools[0].name, 'read_file');
});

test('网关：OpenAI 结果转换成 Gemini candidates 和 usage', () => {
  const payload = openAiToGemini({
    text: 'OK',
    usage: { input: 3, output: 2 },
    toolCalls: [{ name: 'read_file', arguments: '{"path":"a.js"}' }],
  }, 'deepseek-v4.1-flash');
  assert.equal(payload.candidates[0].content.role, 'model');
  assert.ok(payload.candidates[0].content.parts.some((part) => part.text === 'OK'));
  assert.ok(payload.candidates[0].content.parts.some((part) => part.functionCall?.name === 'read_file'));
  assert.equal(payload.usageMetadata.totalTokenCount, 5);
});

test('网关：HTTP 非流式、流式和 Gemini 接口都能转发到上游', async (t) => {
  const upstream = await startUpstream();
  const port = freePort(process.pid + 1);
  const service = new GatewayService({ core: stubCore({ baseURL: `http://127.0.0.1:${upstream.port}/v1`, port }), logger: null });
  await service.start();
  t.after(async () => {
    service.close();
    await upstream.close();
  });
  assert.equal(service.running, true);

  const plain = await fetch(`${service.url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-v4.1-flash', messages: [{ role: 'user', content: 'hi' }] }),
  });
  assert.equal(plain.status, 200);
  const plainBody = await plain.json();
  assert.equal(plainBody.choices[0].message.content, 'OK');
  assert.equal(upstream.requests[0].headers.authorization, 'Bearer test-key');

  const streamed = await fetch(`${service.url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-v4.1-flash', stream: true, messages: [{ role: 'user', content: 'hi' }] }),
  });
  assert.equal(streamed.status, 200);
  const text = await streamed.text();
  assert.match(text, /data: .*"O"/);
  assert.match(text, /data: .*"K"/);
  assert.match(text, /data: \[DONE\]/);

  const gemini = await fetch(`${service.url}/v1beta/models/deepseek-v4.1-flash:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }),
  });
  assert.equal(gemini.status, 200);
  const geminiBody = await gemini.json();
  assert.equal(geminiBody.candidates[0].content.parts[0].text, 'OK');
  assert.equal(geminiBody.usageMetadata.totalTokenCount, 7);

  const counted = await fetch(`${service.url}/v1beta/models/deepseek-v4.1-flash:countTokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hello world' }] }] }),
  });
  assert.equal(counted.status, 200);
  assert.ok((await counted.json()).totalTokens > 0);

  const info = await fetch(`${service.url}/v1beta/models/deepseek-v4.1-flash`);
  assert.equal(info.status, 200);
  assert.equal((await info.json()).name, 'models/deepseek-v4.1-flash');

  // Gemini CLI 有时会带 provider/model，网关也要能识别。
  const composite = await fetch(`${service.url}/v1beta/models/opencode-go/deepseek-v4.1-flash`);
  assert.equal(composite.status, 200);
  assert.equal((await composite.json()).name, 'models/opencode-go/deepseek-v4.1-flash');
});

test('网关：工具调用会转换成 OpenAI tool_calls 和 Gemini functionCall', async (t) => {
  const upstream = await startUpstream();
  const port = freePort(process.pid + 2);
  const service = new GatewayService({ core: stubCore({ baseURL: `http://127.0.0.1:${upstream.port}/v1`, port }), logger: null });
  await service.start();
  t.after(async () => {
    service.close();
    await upstream.close();
  });

  const openai = await fetch(`${service.url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'deepseek-v4.1-flash',
      messages: [{ role: 'user', content: '读 a.js' }],
      tools: [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object', properties: {} } } }],
    }),
  });
  const openaiBody = await openai.json();
  assert.equal(openaiBody.choices[0].finish_reason, 'tool_calls');
  assert.equal(openaiBody.choices[0].message.tool_calls[0].function.name, 'read_file');
  assert.equal(upstream.requests[0].body.tools[0].function.name, 'read_file');

  const gemini = await fetch(`${service.url}/v1beta/models/deepseek-v4.1-flash:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: '读 a.js' }] }],
      tools: [{ functionDeclarations: [{ name: 'read_file', description: '读取文件', parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' } } } }] }],
    }),
  });
  const geminiBody = await gemini.json();
  const call = geminiBody.candidates[0].content.parts.find((part) => part.functionCall);
  assert.equal(call.functionCall.name, 'read_file');
  assert.deepEqual(call.functionCall.args, { path: 'a.js' });
  assert.equal(upstream.requests[1].body.tools[0].function.parameters.type, 'object');
  assert.equal(upstream.requests[1].body.tools[0].function.parameters.properties.path.type, 'string');
});

test('网关：配置 token 后拒绝未鉴权请求', async (t) => {
  const upstream = await startUpstream();
  const port = freePort(process.pid + 3);
  const service = new GatewayService({
    core: stubCore({ baseURL: `http://127.0.0.1:${upstream.port}/v1`, port, token: 'secret-token' }),
    logger: null,
  });
  await service.start();
  t.after(async () => {
    service.close();
    await upstream.close();
  });

  const denied = await fetch(`${service.url}/v1/models`);
  assert.equal(denied.status, 401);
  const body = await denied.json();
  assert.equal(body.error.code, 'gateway_unauthorized');

  const allowed = await fetch(`${service.url}/v1/models`, {
    headers: { authorization: 'Bearer secret-token' },
  });
  assert.equal(allowed.status, 200);
  const list = await allowed.json();
  assert.ok(list.data.some((item) => item.id === 'opencode-go/deepseek-v4.1-flash'));
});
