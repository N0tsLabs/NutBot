/**
 * 本地模型网关。
 *
 * 作用类似 CC Switch 的本地 proxy：把外部 Agent CLI 的请求翻译成 NutBot
 * 已配置的供应商调用。这样 Kimi / DeepSeek Harness / Gemini / Qwen 不必
 * 各自再配一份 OpenCode Go，也不需要知道它的特殊请求头。
 *
 * 只监听 127.0.0.1；默认不要求鉴权（本机进程可用）。支持：
 *   POST /v1/chat/completions        OpenAI Chat Completions（含流式/工具调用）
 *   GET  /v1/models                  OpenAI 模型列表
 *   POST /v1beta/models/:model:generateContent        Gemini generateContent
 *   POST /v1beta/models/:model:streamGenerateContent  Gemini SSE
 *   GET  /v1beta/models              Gemini 模型列表
 */
import { createServer } from 'node:http';
import { N0tsError } from '../core/errors.js';
import { randomId } from '../core/ids.js';
import { chatCompletion } from './models.js';
import { readJsonBody, sendJson } from './http.js';

const HOST = '127.0.0.1';
const DEFAULT_PORT = 15722;
const MAX_BODY = 32 * 1024 * 1024;

/** Gemini countTokens 的粗略估算：外部 CLI 只拿它做上下文预算。 */
export function estimateTokens(body = {}) {
  const text = [
    body.systemInstruction?.parts || body.system_instruction?.parts || [],
    ...(Array.isArray(body.contents) ? body.contents.map((item) => item?.parts || []) : []),
  ]
    .flat()
    .map((part) => part?.text || '')
    .join('\n');
  const tools = JSON.stringify(body.tools || '');
  return Math.max(1, Math.ceil((text.length + tools.length) / 4));
}

function textFromParts(parts = []) {
  return (Array.isArray(parts) ? parts : [])
    .map((part) => (part && typeof part === 'object' ? part.text : ''))
    .filter(Boolean)
    .join('\n');
}

function toolCallsToOpenAi(calls = []) {
  return calls.map((call, index) => ({
    id: call.id || `call_${index}`,
    type: 'function',
    function: {
      name: call.name || call.function?.name || 'tool',
      arguments: call.arguments || call.function?.arguments || '{}',
    },
  }));
}

/** Gemini 的 JSON Schema 类型常用大写；OpenAI 兼容供应商通常只认小写。 */
function normalizeSchema(value, depth = 0) {
  if (depth > 12 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => normalizeSchema(item, depth + 1));
  if (typeof value !== 'object') return value;
  const next = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === 'type' && typeof item === 'string') next[key] = item.toLowerCase();
    else if (['properties'].includes(key) && item && typeof item === 'object' && !Array.isArray(item)) {
      next[key] = Object.fromEntries(Object.entries(item).map(([name, schema]) => [name, normalizeSchema(schema, depth + 1)]));
    } else if (['items', 'additionalProperties', 'anyOf', 'oneOf', 'allOf'].includes(key)) {
      next[key] = normalizeSchema(item, depth + 1);
    } else if (key === 'required' && Array.isArray(item)) {
      next[key] = item.map(String);
    } else if (key === 'enum' && Array.isArray(item)) {
      next[key] = item;
    } else {
      next[key] = item;
    }
  }
  return next;
}

function geminiToolsToOpenAi(tools = []) {
  const list = [];
  for (const item of Array.isArray(tools) ? tools : []) {
    const declarations = item?.functionDeclarations || item?.function_declarations || [];
    if (!Array.isArray(declarations)) continue;
    for (const declaration of declarations) {
      if (!declaration?.name) continue;
      list.push({
        name: String(declaration.name),
        description: String(declaration.description || ''),
        parameters: normalizeSchema(declaration.parameters || { type: 'object', properties: {} }),
      });
    }
  }
  return list;
}

export function geminiToOpenAi(body = {}) {
  const messages = [];
  const system = textFromParts(body.systemInstruction?.parts || body.system_instruction?.parts);
  for (const content of Array.isArray(body.contents) ? body.contents : []) {
    const role = content.role === 'model' ? 'assistant' : 'user';
    const textParts = [];
    const calls = [];
    for (const part of Array.isArray(content.parts) ? content.parts : []) {
      if (part?.text) textParts.push(String(part.text));
      if (part?.functionCall) {
        calls.push({
          id: part.functionCall.name || `call_${calls.length}`,
          name: part.functionCall.name || 'tool',
          arguments: JSON.stringify(part.functionCall.args || {}),
        });
      }
      if (part?.functionResponse) {
        messages.push({
          role: 'tool',
          tool_call_id: part.functionResponse.name || 'tool',
          content: JSON.stringify(part.functionResponse.response || {}),
        });
      }
    }
    if (calls.length) {
      messages.push({
        role: 'assistant',
        content: textParts.join('\n') || null,
        tool_calls: toolCallsToOpenAi(calls),
      });
    } else if (textParts.length) {
      messages.push({ role, content: textParts.join('\n') });
    }
  }
  const generation = body.generationConfig || body.generation_config || {};
  return {
    messages,
    system,
    tools: geminiToolsToOpenAi(body.tools),
    maxTokens: Number(generation.maxOutputTokens || generation.max_output_tokens) || undefined,
    temperature: generation.temperature === undefined ? undefined : Number(generation.temperature),
  };
}

export function openAiToGemini(result, model) {
  const parts = [];
  if (result.text) parts.push({ text: String(result.text) });
  for (const call of result.toolCalls || []) {
    let args = {};
    try {
      args = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : (call.arguments || {});
    } catch {
      args = { raw: String(call.arguments || '') };
    }
    parts.push({ functionCall: { name: call.name, args } });
  }
  const usage = result.usage || {};
  const input = Number(usage.input || usage.prompt_tokens || 0) || 0;
  const output = Number(usage.output || usage.completion_tokens || 0) || 0;
  return {
    candidates: [{
      content: { role: 'model', parts },
      finishReason: 'STOP',
      index: 0,
    }],
    usageMetadata: {
      promptTokenCount: input,
      candidatesTokenCount: output,
      totalTokenCount: input + output,
    },
    modelVersion: model || result.model || '',
  };
}

export class GatewayService {
  /** @param {{ core?: any, logger?: any, port?: number }} [options] */
  constructor({ core, logger, port } = {}) {
    this.core = core;
    this.logger = logger;
    this.preferredPort = Number(port || core?.state?.get?.('config/gateway/port', DEFAULT_PORT)) || DEFAULT_PORT;
    this.port = 0;
    this.server = null;
    this.startedAt = 0;
    this.lastError = '';
  }

  get running() {
    return Boolean(this.server?.listening);
  }

  get url() {
    return this.port ? `http://${HOST}:${this.port}` : '';
  }

  get token() {
    return String(this.core?.state?.get?.('config/gateway/token', '') || '').trim();
  }

  status() {
    const models = this.core?.state?.models?.() || {};
    const def = models.default || null;
    return {
      running: this.running,
      url: this.url,
      port: this.port,
      host: HOST,
      authRequired: Boolean(this.token),
      default: def ? `${def.provider}/${def.model}` : '',
      startedAt: this.startedAt ? new Date(this.startedAt).toISOString() : '',
      error: this.lastError,
    };
  }

  async start() {
    if (this.running) return this;
    let port = this.preferredPort;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      try {
        this.server = createServer((req, res) => {
          this.handle(req, res).catch((err) => {
            this.logger?.warn?.('网关请求失败', { path: req.url, error: err.message });
            if (!res.headersSent) {
              sendJson(res, err.status || 500, {
                error: {
                  code: err.code || 'gateway_error',
                  message: err.message || '本地模型网关出错',
                  status: err.status || 500,
                },
              });
            } else {
              try { res.end(); } catch { /* ignore */ }
            }
          });
        });
        await new Promise((resolve, reject) => {
          const onError = (err) => {
            this.server?.off?.('listening', onListening);
            reject(err);
          };
          const onListening = () => {
            this.server?.off?.('error', onError);
            resolve();
          };
          this.server.once('error', onError);
          this.server.once('listening', onListening);
          this.server.listen(port, HOST);
        });
        this.port = port;
        this.startedAt = Date.now();
        this.lastError = '';
        this.server.unref?.();
        this.logger?.info?.('本地模型网关已启动', { url: this.url });
        return this;
      } catch (err) {
        this.lastError = err.message;
        try { this.server?.close(); } catch { /* ignore */ }
        this.server = null;
        if (err.code !== 'EADDRINUSE') break;
        port += 1;
      }
    }
    this.logger?.warn?.('本地模型网关启动失败', { port: this.preferredPort, error: this.lastError });
    return this;
  }

  close() {
    const server = this.server;
    this.server = null;
    this.port = 0;
    if (!server) return;
    try { server.close(); } catch { /* ignore */ }
  }

  checkAuth(req, url) {
    const token = this.token;
    if (!token) return;
    const header = String(req.headers.authorization || '');
    const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    const key = String(
      bearer
      || req.headers['x-api-key']
      || req.headers['x-goog-api-key']
      || url.searchParams.get('key')
      || url.searchParams.get('token')
      || '',
    ).trim();
    if (key !== token) {
      throw new N0tsError('本地模型网关密钥无效', { code: 'gateway_unauthorized', status: 401 });
    }
  }

  /** 从模型名或默认配置里选一个可用的上游供应商。 */
  routeFor(model) {
    const config = this.core?.state?.models?.() || {};
    const providers = config.providers || {};
    const pick = (providerId, modelId) => {
      const provider = providers[providerId];
      if (!provider || !provider.apiKey) return null;
      return {
        provider: { ...provider, id: providerId },
        providerId,
        apiKey: provider.apiKey,
        baseURL: provider.baseURL || '',
        model: modelId || (provider.models?.[0]?.id || ''),
      };
    };
    const requested = String(model || '').trim();
    if (requested.includes('/')) {
      const [providerId, ...rest] = requested.split('/');
      const hit = pick(providerId, rest.join('/'));
      if (hit) return hit;
    }
    if (requested) {
      for (const [providerId, provider] of Object.entries(providers)) {
        if (!provider?.apiKey) continue;
        if ((provider.models || []).some((item) => item.id === requested)) {
          return pick(providerId, requested);
        }
      }
    }
    if (config.default?.provider && config.default?.model) {
      const hit = pick(config.default.provider, config.default.model);
      if (hit) return hit;
    }
    for (const [providerId, provider] of Object.entries(providers)) {
      if (!provider?.apiKey) continue;
      const modelId = provider.models?.[0]?.id;
      if (modelId) return pick(providerId, modelId);
    }
    throw new N0tsError('本地模型网关没有可用的上游模型：请先在「模型」页配置一个供应商和默认模型', {
      code: 'gateway_no_model',
      status: 503,
    });
  }

  modelList() {
    const config = this.core?.state?.models?.() || {};
    const data = [];
    for (const [providerId, provider] of Object.entries(config.providers || {})) {
      if (!provider?.apiKey) continue;
      for (const model of provider.models || []) {
        data.push({
          id: `${providerId}/${model.id}`,
          object: 'model',
          created: Math.floor(Date.now() / 1000),
          owned_by: providerId,
          name: model.name || model.id,
        });
      }
    }
    if (config.default?.provider && config.default?.model
      && !data.some((item) => item.id === `${config.default.provider}/${config.default.model}`)) {
      data.unshift({
        id: `${config.default.provider}/${config.default.model}`,
        object: 'model',
        created: Math.floor(Date.now() / 1000),
        owned_by: config.default.provider,
        name: config.default.label || config.default.model,
      });
    }
    return data;
  }

  async call(body = {}) {
    const route = this.routeFor(body.model);
    const result = await chatCompletion({
      provider: route.provider,
      apiKey: route.apiKey,
      baseURL: route.baseURL,
      model: route.model,
      messages: Array.isArray(body.messages) ? body.messages : [],
      system: body.system,
      tools: Array.isArray(body.tools) ? body.tools.map((item) => item.function || item) : [],
      toolChoice: body.tool_choice || body.toolChoice,
      temperature: body.temperature,
      maxTokens: body.max_completion_tokens || body.max_tokens,
      stream: body.stream === true,
      onDelta: body.onDelta,
      sessionId: body.sessionId || `n0ts-gateway-${this.core?.deviceId || 'local'}`,
      signal: body.signal,
      timeoutMs: 10 * 60 * 1000,
    });
    return { result, route };
  }

  async handle(req, res) {
    const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${this.port}`}`);
    const pathname = url.pathname;
    this.checkAuth(req, url);

    if (pathname === '/health' || pathname === '/v1/health') {
      sendJson(res, 200, { ok: true, gateway: this.status() });
      return;
    }

    if (req.method === 'GET' && pathname === '/v1/models') {
      sendJson(res, 200, { object: 'list', data: this.modelList() });
      return;
    }
    if (req.method === 'GET' && pathname === '/v1beta/models') {
      const models = this.modelList().map((item) => ({
        name: `models/${item.id}`,
        displayName: item.name || item.id,
        description: `NutBot 网关 · ${item.owned_by}`,
        supportedGenerationMethods: ['generateContent', 'streamGenerateContent', 'countTokens'],
      }));
      sendJson(res, 200, { models });
      return;
    }
    const geminiInfo = /^\/v1beta\/models\/(.+)$/.exec(pathname);
    if (req.method === 'GET' && geminiInfo) {
      const id = decodeURIComponent(geminiInfo[1]);
      const found = this.modelList().find((item) => item.id === id);
      sendJson(res, 200, {
        name: `models/${id}`,
        displayName: found?.name || id,
        description: found ? `NutBot 网关 · ${found.owned_by}` : 'NutBot 网关模型',
        supportedGenerationMethods: ['generateContent', 'streamGenerateContent', 'countTokens'],
      });
      return;
    }
    const countTokens = /^\/v1beta\/models\/(.+):countTokens$/.exec(pathname);
    if (req.method === 'POST' && countTokens) {
      const body = await readJsonBody(req, MAX_BODY);
      sendJson(res, 200, { totalTokens: estimateTokens(body) });
      return;
    }

    if (req.method === 'POST' && pathname === '/v1/chat/completions') {
      const body = await readJsonBody(req, MAX_BODY);
      await this.handleOpenAiChat(req, res, body);
      return;
    }

    const gemini = /^\/v1beta\/models\/(.+):(generateContent|streamGenerateContent)$/.exec(pathname);
    if (req.method === 'POST' && gemini) {
      const body = await readJsonBody(req, MAX_BODY);
      await this.handleGemini(req, res, decodeURIComponent(gemini[1]), gemini[2], body, url);
      return;
    }

    this.logger?.warn?.('本地模型网关收到未支持路径', { method: req.method, pathname });
    throw new N0tsError('本地模型网关不支持这个接口', { code: 'gateway_not_found', status: 404 });
  }

  async handleOpenAiChat(req, res, body) {
    const controller = new AbortController();
    req.on('close', () => controller.abort());
    const id = `chatcmpl_${randomId('gw', 10)}`;
    const created = Math.floor(Date.now() / 1000);
    const model = String(body.model || '');
    if (body.stream === true) {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      const write = (payload) => {
        if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
      };
      write({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }] });
      const { result } = await this.call({
        ...body,
        stream: true,
        signal: controller.signal,
        onDelta: (text) => write({
          id, object: 'chat.completion.chunk', created, model,
          choices: [{ index: 0, delta: { content: text }, finish_reason: null }],
        }),
      });
      if (result.toolCalls?.length) {
        write({
          id,
          object: 'chat.completion.chunk',
          created,
          model: result.model || model,
          choices: [{
            index: 0,
            delta: {
              tool_calls: result.toolCalls.map((call, index) => ({
                index,
                id: call.id || `call_${index}`,
                type: 'function',
                function: { name: call.name, arguments: call.arguments || '{}' },
              })),
            },
            finish_reason: null,
          }],
        });
      }
      write({
        id,
        object: 'chat.completion.chunk',
        created,
        model: result.model || model,
        choices: [{ index: 0, delta: {}, finish_reason: result.toolCalls?.length ? 'tool_calls' : 'stop' }],
        ...(result.usage ? { usage: result.usage } : {}),
      });
      if (!res.writableEnded) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
      return;
    }

    const { result } = await this.call({ ...body, signal: controller.signal });
    sendJson(res, 200, {
      id,
      object: 'chat.completion',
      created,
      model: result.model || model,
      choices: [{
        index: 0,
        message: {
          role: 'assistant',
          content: result.text || null,
          ...(result.toolCalls?.length ? { tool_calls: toolCallsToOpenAi(result.toolCalls) } : {}),
        },
        finish_reason: result.toolCalls?.length ? 'tool_calls' : 'stop',
      }],
      usage: result.usage || {},
    });
  }

  async handleGemini(req, res, model, method, body, url) {
    const controller = new AbortController();
    req.on('close', () => controller.abort());
    const converted = geminiToOpenAi(body);
    const stream = method === 'streamGenerateContent';
    const sse = stream && (url.searchParams.get('alt') === 'sse' || /text\/event-stream/i.test(String(req.headers.accept || '')));

    if (stream && sse) {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      const write = (payload) => {
        if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
      };
      const { result } = await this.call({
        model,
        messages: converted.messages,
        system: converted.system,
        tools: converted.tools,
        tool_choice: 'auto',
        max_tokens: converted.maxTokens,
        temperature: converted.temperature,
        stream: true,
        signal: controller.signal,
        onDelta: (text) => write({
          candidates: [{ content: { role: 'model', parts: [{ text }] }, index: 0 }],
        }),
      });
      if (result.toolCalls?.length) {
        write(openAiToGemini({ ...result, text: '' }, model));
      }
      write({
        candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'STOP', index: 0 }],
        usageMetadata: openAiToGemini(result, model).usageMetadata,
      });
      if (!res.writableEnded) res.end();
      return;
    }

    const { result } = await this.call({
      model,
      messages: converted.messages,
      system: converted.system,
      tools: converted.tools,
      tool_choice: 'auto',
      max_tokens: converted.maxTokens,
      temperature: converted.temperature,
      stream: false,
      signal: controller.signal,
    });
    const payload = openAiToGemini(result, model);
    if (stream) {
      sendJson(res, 200, [payload]);
      return;
    }
    sendJson(res, 200, payload);
  }
}
