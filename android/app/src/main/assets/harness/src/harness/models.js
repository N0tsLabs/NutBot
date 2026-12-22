/**
 * 模型供应商与模型调用。
 *
 * 目录来自 https://models.dev/api.json（构建时打包一份，运行时可刷新缓存），
 * 覆盖 200+ 供应商和几千个模型；用户也可以完全自定义（OpenAI 兼容地址）。
 *
 * 调用层只实现三种协议：
 *   - openai    绝大多数供应商（DeepSeek/OpenRouter/Groq/Moonshot/Ollama…）
 *   - anthropic Claude 原生 /v1/messages
 *   - google    Gemini generateContent
 * 复杂的鉴权（AWS Bedrock/Azure AD）留给用户自定义或后续扩展。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { badRequest, unauthorized, N0tsError } from '../core/errors.js';

const BUNDLED = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8'));
const CATALOG_TTL_MS = 24 * 60 * 60 * 1000;
const MEMO_TTL_MS = 30 * 1000;
const memo = new Map();

/** 同步状态里的默认结构。 */
export function defaultModelsConfig() {
  return { default: null, providers: {}, updatedAt: null };
}

export function bundledCatalog() {
  return BUNDLED;
}

/**
 * 读取目录：优先用未过期的缓存；缓存过期时先返回旧数据并在后台刷新；
 * 没有缓存就尝试拉取，失败则用内置目录。
 */
/**
 * @param {{ fetchImpl?: typeof fetch, cacheFile?: string, logger?: any, allowRefresh?: boolean, timeoutMs?: number }} [options]
 */
export async function loadCatalog(options = {}) {
  const { cacheFile, logger, fetchImpl = fetch, allowRefresh = true } = options;
  const memoKey = cacheFile || 'bundled';
  const hit = memo.get(memoKey);
  if (hit && Date.now() - hit.at < MEMO_TTL_MS) return hit.value;

  let cached = null;
  if (cacheFile && existsSync(cacheFile)) {
    try {
      cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
    } catch {
      cached = null;
    }
  }

  let result;
  if (cached && Date.now() - Date.parse(cached.updatedAt || 0) < CATALOG_TTL_MS) {
    result = { catalog: cached, source: 'cache' };
  } else if (cached && allowRefresh) {
    void refreshCatalog({ cacheFile, logger, fetchImpl }).catch(() => {});
    result = { catalog: cached, source: 'cache-stale' };
  } else if (allowRefresh && cacheFile) {
    // 首次没有缓存时先用内置目录，后台再刷新，避免引导页等网络。
    void refreshCatalog({ cacheFile, logger, fetchImpl }).catch(() => {});
    result = { catalog: BUNDLED, source: 'bundled' };
  } else {
    result = { catalog: BUNDLED, source: 'bundled' };
  }

  memo.set(memoKey, { at: Date.now(), value: result });
  return result;
}

/**
 * @param {{ cacheFile?: string, logger?: any, fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 */
export async function refreshCatalog({ cacheFile, logger, fetchImpl = fetch, timeoutMs = 20_000 } = {}) {
  const response = await fetchImpl('https://models.dev/api.json', { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new N0tsError(`models.dev 返回 ${response.status}`, { code: 'catalog_fetch_failed' });
  const raw = await response.json();
  const catalog = normalizeCatalog(raw);
  if (cacheFile) {
    mkdirSync(dirname(cacheFile), { recursive: true });
    writeFileSync(cacheFile, `${JSON.stringify(catalog)}\n`, 'utf8');
  }
  logger?.info?.('模型目录已更新', { providers: catalog.providers.length });
  return catalog;
}

/** 首页/引导默认顺序：常见国产模型优先，然后国际常用。 */
export const PROVIDER_META = {
  deepseek: { rank: 0, cost: '低', keyUrl: 'https://platform.deepseek.com/api_keys', pricingUrl: 'https://api-docs.deepseek.com/quick_start/pricing' },
  moonshotai: { rank: 1, cost: '低', keyUrl: 'https://platform.moonshot.cn/console/api-keys', pricingUrl: 'https://platform.moonshot.cn/docs/pricing' },
  'moonshotai-cn': { rank: 1, cost: '低', keyUrl: 'https://platform.moonshot.cn/console/api-keys', pricingUrl: 'https://platform.moonshot.cn/docs/pricing' },
  zhipuai: { rank: 2, cost: '低', keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys', pricingUrl: 'https://open.bigmodel.cn/pricing' },
  minimax: { rank: 3, cost: '低', keyUrl: 'https://platform.minimaxi.com/user-center/basic-information/interface-key', pricingUrl: 'https://platform.minimaxi.com/document/price' },
  'minimax-cn': { rank: 3, cost: '低', keyUrl: 'https://platform.minimaxi.com/user-center/basic-information/interface-key', pricingUrl: 'https://platform.minimaxi.com/document/price' },
  alibaba: { rank: 4, cost: '低', keyUrl: 'https://bailian.console.aliyun.com/?apiKey=1#/api-key', pricingUrl: 'https://help.aliyun.com/zh/model-studio/models' },
  siliconflow: { rank: 5, cost: '低', keyUrl: 'https://cloud.siliconflow.cn/account/ak', pricingUrl: 'https://cloud.siliconflow.cn/models' },
  'siliconflow-cn': { rank: 5, cost: '低', keyUrl: 'https://cloud.siliconflow.cn/account/ak', pricingUrl: 'https://cloud.siliconflow.cn/models' },
  volcengine: { rank: 6, cost: '低', keyUrl: 'https://console.volcengine.com/ark', pricingUrl: 'https://www.volcengine.com/docs/82379/1099320' },
  stepfun: { rank: 7, cost: '低', keyUrl: 'https://platform.stepfun.com/interface-key', pricingUrl: 'https://platform.stepfun.com/docs/pricing' },
  openai: { rank: 10, cost: '中', keyUrl: 'https://platform.openai.com/api-keys', pricingUrl: 'https://openai.com/api/pricing/' },
  anthropic: { rank: 11, cost: '中高', keyUrl: 'https://console.anthropic.com/settings/keys', pricingUrl: 'https://www.anthropic.com/pricing' },
  google: { rank: 12, cost: '中', keyUrl: 'https://aistudio.google.com/app/apikey', pricingUrl: 'https://ai.google.dev/gemini-api/docs/pricing' },
  openrouter: { rank: 13, cost: '中', keyUrl: 'https://openrouter.ai/settings/keys', pricingUrl: 'https://openrouter.ai/models' },
  groq: { rank: 14, cost: '低', keyUrl: 'https://console.groq.com/keys', pricingUrl: 'https://groq.com/pricing/' },
  xai: { rank: 15, cost: '中高', keyUrl: 'https://console.x.ai/', pricingUrl: 'https://x.ai/api' },
  mistral: { rank: 16, cost: '中', keyUrl: 'https://console.mistral.ai/api-keys/', pricingUrl: 'https://mistral.ai/pricing' },
  opencode: { rank: 17, cost: '订阅', keyUrl: 'https://opencode.ai/auth', pricingUrl: 'https://opencode.ai/docs/zen/' },
};

/**
 * 推荐 / 成本档位 / 获取 Key 的链接：内置表只是给常见供应商的「入口链接」。
 * 是否推荐与成本档位优先从目录的模型价格（costIn / costOut，跟随目录更新）推导，
 * 内置表只在目录推不出来时兜底。keyUrl/pricingUrl 是官方页面链接，不会实时变化。
 */
export const PROVIDER_META_SOURCE = 'catalog-cost';

/** 从目录里的模型价格推导成本档位（美元 / 百万 token，取 input+output 的中位）。 */
function catalogCostHint(provider) {
  const prices = (provider?.models || [])
    .map((model) => {
      const input = Number(model.costIn);
      const output = Number(model.costOut);
      if (!Number.isFinite(input) || !Number.isFinite(output)) return null;
      return (input + output) / 2;
    })
    .filter((value) => value !== null && value >= 0)
    .sort((a, b) => a - b);
  if (!prices.length) return '';
  const mid = prices[Math.floor(prices.length / 2)];
  if (mid <= 1) return '低';
  if (mid <= 5) return '中';
  if (mid <= 20) return '中高';
  return '高';
}

export function providerMeta(provider) {
  const meta = PROVIDER_META[provider?.id] || null;
  const catalogCost = catalogCostHint(provider);
  // 目录里有价格就以目录为准（更接近实时）；没有才用内置表的兜底值。
  const costHint = catalogCost || meta?.cost || '';
  const recommended = Boolean(meta) || Boolean(catalogCost);
  if (!meta) {
    return {
      recommended,
      recommendedRank: 100,
      costHint,
      keyUrl: provider?.doc || '',
      pricingUrl: provider?.doc || '',
    };
  }
  return {
    recommended: true,
    recommendedRank: meta.rank,
    costHint,
    keyUrl: meta.keyUrl,
    pricingUrl: meta.pricingUrl,
  };
}

export function normalizeCatalog(raw) {
  const list = Array.isArray(raw) ? raw : Object.values(raw || {});
  const providers = list
    .map((provider) => ({
      id: provider.id,
      name: provider.name || provider.id,
      api: provider.api || '',
      env: provider.env || [],
      npm: provider.npm || '',
      doc: provider.doc || '',
      models: Object.values(provider.models || {})
        .map((model) => ({
          id: model.id,
          name: model.name || model.id,
          reasoning: Boolean(model.reasoning),
          toolCall: Boolean(model.tool_call),
          context: model.limit?.context || 0,
          costIn: model.cost?.input ?? null,
          costOut: model.cost?.output ?? null,
          releaseDate: model.release_date || '',
        }))
        .sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate))),
    }))
    .filter((provider) => provider.id && provider.models.length)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { source: 'https://models.dev/api.json', updatedAt: new Date().toISOString(), providers };
}

/** 目录 + 用户配置合并后的供应商视图。 */
export function mergeProviders(catalog, modelsConfig) {
  const map = new Map();
  for (const provider of catalog.providers || []) {
    map.set(provider.id, { ...provider, ...providerMeta(provider), custom: false });
  }
  for (const [id, config] of Object.entries(modelsConfig.providers || {})) {
    const base = map.get(id) || { id, name: config.name || id, api: config.baseURL || '', models: [], custom: true };
    map.set(id, {
      ...base,
      ...config,
      id,
      name: config.name || base.name || id,
      custom: Boolean(config.custom),
      models: config.models?.length ? config.models : base.models || [],
    });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function providerKind(provider) {
  if (provider?.kind) return provider.kind;
  const npm = String(provider?.npm || '');
  if (provider?.id === 'anthropic' || npm.includes('anthropic')) return 'anthropic';
  if (provider?.id === 'google' || npm.includes('google')) return 'google';
  return 'openai';
}

export function providerBaseUrl(provider, override) {
  return String(override || provider?.api || '').replace(/\/+$/, '');
}

function authHeaders(kind, apiKey) {
  if (kind === 'anthropic') return { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
  if (kind === 'google') return {};
  return { authorization: `Bearer ${apiKey}` };
}

/** 我们自己的 UA；OpenCode Go 这类网关明确要求客户端自报身份，不能用通用 SDK 名。 */
const CLIENT_UA = 'n0tsbot/0.0.1';

/**
 * OpenCode Go 要求每个会话带稳定的 `x-opencode-session`，否则返回 400
 * （Request is missing x-opencode-session...）。其它网关忽略这个头，无害。
 */
export function isOpenCodeGateway(provider, baseURL) {
  const text = `${provider?.id || ''} ${provider?.name || ''} ${baseURL || ''} ${provider?.api || ''}`.toLowerCase();
  return text.includes('opencode');
}

export function gatewayHeaders(provider, baseURL, sessionId) {
  const headers = { 'user-agent': CLIENT_UA };
  if (isOpenCodeGateway(provider, baseURL)) {
    headers['x-opencode-session'] = String(sessionId || 'n0tsbot-session').slice(0, 128);
    headers['x-opencode-client'] = CLIENT_UA;
  }
  return headers;
}

function openaiEndpoint(base, path) {
  if (/\/v\d+$/i.test(base)) return `${base}${path}`;
  return `${base}/v1${path}`;
}

async function requestJson(url, options, fetchImpl = fetch) {
  const response = await fetchImpl(url, options);
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  return { response, data };
}

function explainError(status, data) {
  const message = data?.error?.message || data?.message || data?.raw || `HTTP ${status}`;
  if (status === 401 || status === 403) return new N0tsError(`API Key 无效或没有权限：${message}`, { code: 'model_unauthorized', status });
  if (status === 429) return new N0tsError(`触发限流：${message}`, { code: 'model_rate_limited', status });
  if (status === 404) return new N0tsError(`接口或模型不存在：${message}`, { code: 'model_not_found', status });
  return new N0tsError(`模型服务返回 ${status}：${message}`, { code: 'model_error', status: status >= 500 ? 502 : 400 });
}

/**
 * 测试连接：先试 /models（OpenAI 系），不行再用一次极小的对话请求。
 * @param {{ provider: any, apiKey: string, baseURL?: string, model?: string, fetchImpl?: typeof fetch, cacheFile?: string, logger?: any, sessionId?: string }} options
 */
export async function testProvider(options) {
  const { provider, apiKey, model, fetchImpl = fetch } = options;
  if (!apiKey) throw unauthorized('请先填写 API Key', 'model_missing_key');
  const kind = providerKind(provider);
  const base = providerBaseUrl(provider, options.baseURL);
  if (!base) throw badRequest('缺少接口地址');
  const started = Date.now();

  if (kind === 'openai') {
    try {
      const { response, data } = await requestJson(openaiEndpoint(base, '/models'), {
        headers: { ...authHeaders(kind, apiKey), ...gatewayHeaders(provider, base, options.sessionId) },
        signal: AbortSignal.timeout(15_000),
      }, fetchImpl);
      if (response.ok) {
        return {
          ok: true,
          latencyMs: Date.now() - started,
          models: (data?.data || []).map((item) => item.id).slice(0, 200),
        };
      }
      if (response.status === 401 || response.status === 403) throw explainError(response.status, data);
    } catch (err) {
      if (err.code === 'model_unauthorized') throw err;
      // /models 不可用（部分兼容网关），继续用对话探测
    }
  }

  const probeModel = model || provider.models?.[0]?.id;
  if (!probeModel) throw badRequest('缺少可测试的模型 ID');
  const reply = await chatCompletion({
    provider,
    apiKey,
    baseURL: base,
    model: probeModel,
    messages: [{ role: 'user', content: 'ping' }],
    maxTokens: 8,
    timeoutMs: 20_000,
    fetchImpl,
  });
  return { ok: true, latencyMs: Date.now() - started, text: (reply.text || '').slice(0, 80) };
}

/**
 * 统一对话调用。
 * @param {{ provider: any, apiKey: string, baseURL?: string, model: string, messages: any[], system?: string, temperature?: number, maxTokens?: number, timeoutMs?: number, fetchImpl?: typeof fetch, signal?: AbortSignal, tools?: any[], toolChoice?: any, stream?: boolean, onDelta?: (text: string) => void, sessionId?: string }} options
 */
export async function chatCompletion(options) {
  const { provider, apiKey, model, messages = [], system } = options;
  if (!apiKey) throw unauthorized('请先配置 API Key', 'model_missing_key');
  if (!model) throw badRequest('请选择模型');
  const kind = providerKind(provider);
  const base = providerBaseUrl(provider, options.baseURL);
  const timeoutMs = options.timeoutMs || 120_000;
  const fetchImpl = options.fetchImpl || fetch;
  const signal = options.signal
    ? AbortSignal.any([AbortSignal.timeout(timeoutMs), options.signal])
    : AbortSignal.timeout(timeoutMs);

  if (options.tools?.length && kind !== 'openai') {
    throw new N0tsError('当前供应商暂不支持工具调用，请换用 OpenAI 兼容的供应商', { code: 'tools_unsupported', status: 400 });
  }

  if (kind === 'anthropic') {
    const body = {
      model,
      max_tokens: options.maxTokens || 1024,
      messages: messages.filter((item) => item.role !== 'system').map((item) => ({ role: item.role, content: item.content })),
      ...(system ? { system } : {}),
      ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    };
    const { response, data } = await requestJson(`${base}/v1/messages`, {
      method: 'POST',
      headers: { ...authHeaders(kind, apiKey), 'content-type': 'application/json', ...gatewayHeaders(provider, base, options.sessionId) },
      body: JSON.stringify(body),
      signal,
    }, fetchImpl);
    if (!response.ok) throw explainError(response.status, data);
    const text = (data?.content || []).filter((item) => item.type === 'text').map((item) => item.text).join('');
    return { text, usage: data?.usage || null, model, provider: provider.id };
  }

  if (kind === 'google') {
    const url = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const contents = messages
      .filter((item) => item.role !== 'system')
      .map((item) => ({ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: item.content }] }));
    const body = {
      contents,
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      generationConfig: {
        ...(options.maxTokens ? { maxOutputTokens: options.maxTokens } : {}),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
      },
    };
    const { response, data } = await requestJson(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    }, fetchImpl);
    if (!response.ok) throw explainError(response.status, data);
    const text = (data?.candidates?.[0]?.content?.parts || []).map((part) => part.text || '').join('');
    return { text, usage: data?.usageMetadata || null, model, provider: provider.id };
  }

  // OpenAI 兼容：base 带 /v1 就直接拼，否则先试 base+path，再试 base/v1+path。
  const payload = {
    model,
    messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages],
    stream: Boolean(options.stream),
    ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
    ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options.tools?.length
      ? {
          tools: options.tools.map((tool) => ({ type: 'function', function: tool })),
          tool_choice: options.toolChoice || 'auto',
        }
      : {}),
  };
  const attempts = /\/v\d+$/i.test(base)
    ? [`${base}/chat/completions`]
    : [`${base}/chat/completions`, `${base}/v1/chat/completions`];

  let lastError = null;
  for (const url of attempts) {
    if (options.stream) {
      try {
        return await streamOpenAI({
          url,
          payload,
          headers: { ...authHeaders(kind, apiKey), 'content-type': 'application/json', ...gatewayHeaders(provider, base, options.sessionId) },
          signal,
          fetchImpl,
          model,
          provider,
          onDelta: options.onDelta,
        });
      } catch (err) {
        if (![404, 405].includes(err.status)) throw err;
        lastError = err;
        continue;
      }
    }
    const { response, data } = await requestJson(url, {
      method: 'POST',
      headers: { ...authHeaders(kind, apiKey), 'content-type': 'application/json', ...gatewayHeaders(provider, base, options.sessionId) },
      body: JSON.stringify(payload),
      signal,
    }, fetchImpl);
    if (response.ok) return readOpenAiMessage(data, model, provider);
    lastError = explainError(response.status, data);
    if (![404, 405].includes(response.status)) throw lastError;
  }
  throw lastError || new N0tsError('模型调用失败', { code: 'model_error' });
}

/** 把非流式的 OpenAI 兼容响应整理成统一结构（流式请求被供应商忽略时也走这里）。 */
function readOpenAiMessage(data, model, provider) {
  const message = data?.choices?.[0]?.message || {};
  const toolCalls = Array.isArray(message.tool_calls)
    ? message.tool_calls.map((call) => ({
        id: call.id || `call_${Math.random().toString(36).slice(2, 10)}`,
        name: call.function?.name || '',
        arguments: call.function?.arguments || '{}',
      }))
    : [];
  return {
    text: message.content || message.reasoning_content || '',
    toolCalls,
    raw: message,
    usage: data?.usage || null,
    model: data?.model || model,
    provider: provider.id,
  };
}

/** OpenAI 兼容的流式对话：边读边回调，最后返回完整文本和工具调用。 */
async function streamOpenAI(options) {
  const { url, payload, headers, signal, fetchImpl, model, provider, onDelta } = options;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });
  if (!response.ok) {
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 500) };
    }
    throw explainError(response.status, data);
  }
  // 有些「OpenAI 兼容」供应商会忽略 stream:true，直接回一整段 JSON。
  // 这时按普通响应解析，别让用户以为模型没有回复。
  const contentType = String(response.headers?.get?.('content-type') || '');
  if (contentType && !/text\/event-stream/i.test(contentType)) {
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new N0tsError('供应商返回了无法解析的流式响应', {
        code: 'stream_bad_response',
        status: 502,
      });
    }
    const result = readOpenAiMessage(data, model, provider);
    if (result.text) onDelta?.(result.text);
    return result;
  }
  if (!response.body) throw new N0tsError('供应商没有返回流式响应', { code: 'stream_unavailable', status: 502 });

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let reasoning = '';
  const pendingCalls = [];
  let finished = false;

  while (!finished) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';
    for (const block of blocks) {
      const line = block
        .split('\n')
        .find((item) => item.startsWith('data:'));
      if (!line) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') {
        finished = true;
        break;
      }
      let chunk;
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      const delta = chunk.choices?.[0]?.delta || {};
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        onDelta?.(delta.content);
      }
      if (typeof delta.reasoning_content === 'string') reasoning += delta.reasoning_content;
      if (Array.isArray(delta.tool_calls)) {
        for (const call of delta.tool_calls) {
          const index = Number.isInteger(call.index) ? call.index : 0;
          pendingCalls[index] = pendingCalls[index] || { id: '', name: '', arguments: '' };
          if (call.id) pendingCalls[index].id = call.id;
          if (call.function?.name) {
            pendingCalls[index].name = pendingCalls[index].name
              ? `${pendingCalls[index].name}${call.function.name}`
              : call.function.name;
          }
          if (call.function?.arguments) pendingCalls[index].arguments += call.function.arguments;
        }
      }
    }
  }

  const toolCalls = pendingCalls
    .filter(Boolean)
    .filter((call) => call.name)
    .map((call, index) => ({
      id: call.id || `call_${index}`,
      name: call.name,
      arguments: call.arguments || '{}',
    }));
  const raw = {
    role: 'assistant',
    content: content || '',
    tool_calls: toolCalls.map((call) => ({
      id: call.id,
      type: 'function',
      function: { name: call.name, arguments: call.arguments },
    })),
  };
  return {
    text: content || reasoning,
    toolCalls,
    raw,
    usage: null,
    model,
    provider: provider.id,
  };
}

/** 解析当前 Harness 的默认模型（聊天与记忆抽取共用）。 */
export async function resolveDefaultModel(core) {
  const config = core.state.models();
  if (!config.default?.provider || !config.default?.model) {
    throw new N0tsError('还没有配置模型：打开「模型」页（左侧导航）选择一个供应商并填入 API Key', {
      code: 'chat_no_model',
      status: 400,
    });
  }
  const providerId = config.default.provider;
  const conf = config.providers[providerId] || {};
  if (!conf.apiKey) {
    throw new N0tsError('默认供应商还没有 API Key：打开「模型」页（左侧导航）补上', { code: 'chat_no_key', status: 400 });
  }
  const { catalog } = await loadCatalog({
    cacheFile: core.paths.catalog,
    logger: core.logger,
    allowRefresh: false,
  });
  const provider = mergeProviders(catalog, config).find((item) => item.id === providerId);
  if (!provider) {
    throw new N0tsError('默认供应商不在目录里，请在「模型」页（左侧导航）重新选择', { code: 'chat_no_provider', status: 400 });
  }
  return { config, provider, conf, model: config.default.model, providerId };
}

/**
 * 默认模型 + 备用模型候选。
 *
 * options.binding 指定员工绑定的 provider/model 时，以它为主；
 * options.fallback 控制失败后能不能换：
 *   none          只试绑定模型（便宜员工默认，避免悄悄用上贵模型）
 *   same-provider 同供应商内换一个模型
 *   default       沿用旧行为：再找其它已配置供应商
 */
export async function resolveModelCandidates(core, options = {}) {
  const binding = options.binding?.provider && options.binding?.model ? options.binding : null;
  const fallback = binding
    ? (['none', 'same-provider', 'default'].includes(options.fallback) ? options.fallback : 'none')
    : 'default';

  let base;
  if (binding) {
    const config = core.state.models();
    const conf = config.providers[binding.provider] || {};
    if (!conf.apiKey) {
      throw new N0tsError(`员工绑定的供应商「${binding.provider}」还没有 API Key，请到「模型」页补上`, {
        code: 'chat_no_key',
        status: 400,
      });
    }
    const { catalog } = await loadCatalog({
      cacheFile: core.paths.catalog,
      logger: core.logger,
      allowRefresh: false,
    });
    const provider = mergeProviders(catalog, config).find((item) => item.id === binding.provider);
    if (!provider) {
      throw new N0tsError(`员工绑定的供应商「${binding.provider}」不在目录里，请到「模型」页重新选择`, {
        code: 'chat_no_provider',
        status: 400,
      });
    }
    base = {
      config,
      provider,
      conf,
      model: binding.model,
      providerId: binding.provider,
      modelLabel: binding.label || binding.model,
    };
  } else {
    base = await resolveDefaultModel(core);
  }

  const { catalog } = await loadCatalog({
    cacheFile: core.paths.catalog,
    logger: core.logger,
    allowRefresh: false,
  });
  const providers = mergeProviders(catalog, base.config);
  const candidates = [base];
  if (fallback === 'none') return candidates;

  if (fallback === 'same-provider') {
    const seen = new Set([base.model]);
    const same = [
      ...(base.conf?.models || []).map((item) => item.id),
      ...(base.provider?.models || []).map((item) => item.id),
    ];
    for (const model of same) {
      if (!model || seen.has(model)) continue;
      seen.add(model);
      candidates.push({ ...base, model, modelLabel: model });
      if (candidates.length >= 4) break;
    }
    return candidates;
  }

  const seen = new Set([`${base.providerId}:${base.model}`]);
  for (const provider of providers) {
    if (provider.id === base.providerId) continue;
    const conf = base.config.providers[provider.id] || {};
    if (!conf.apiKey) continue;
    const model = conf.models?.[0]?.id || provider.models?.[0]?.id || '';
    if (!model) continue;
    const key = `${provider.id}:${model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({ config: base.config, provider, conf, model, providerId: provider.id });
    if (candidates.length >= 4) break;
  }
  return candidates;
}

/** 这些错误值得换备用模型重试；400/401/403 换也没用。 */
export function isRetryableModelError(err) {
  const status = Number(err?.status);
  if (status === 429 || (status >= 500 && status <= 599)) return true;
  const code = String(err?.code || '');
  if (['model_rate_limited', 'model_timeout'].includes(code)) return true;
  const message = String(err?.message || '').toLowerCase();
  return message.includes('fetch failed')
    || message.includes('timeout')
    || message.includes('econnreset')
    || message.includes('enotfound')
    || message.includes('socket hang up');
}

/** 给 UI 的脱敏视图。 */export function maskProvider(config) {
  const key = String(config.apiKey || '');
  return {
    ...config,
    apiKey: undefined,
    hasKey: Boolean(key),
    keyHint: key ? `••••${key.slice(-4)}` : '',
  };
}
