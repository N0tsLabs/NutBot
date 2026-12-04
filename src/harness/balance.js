/**
 * 服务商余额 / 套餐额度。
 *
 * 原则：
 * - 只查已配置 API Key 的供应商；
 * - 能官方接口查余额就查，查不到就明确说“未适配”，不猜；
 * - 套餐额度按官方 usage 接口返回的窗口展示（5 小时 / 周 / 月）；
 * - 结果短时间缓存，避免打开界面就疯狂请求供应商。
 */

const UA = 'n0tsbot/0.0.1';

/** 能直接查账户余额或套餐的供应商模板。 */
export const BALANCE_TEMPLATES = {
  deepseek: {
    name: 'DeepSeek',
    kind: 'balance',
    billingUrl: 'https://platform.deepseek.com/top_up',
    docsUrl: 'https://api-docs.deepseek.com/api/get-user-balance',
  },
  'opencode-go': {
    name: 'OpenCode Go',
    kind: 'quota',
    billingUrl: 'https://opencode.ai/console/go',
    docsUrl: 'https://opencode.ai/v2/docs/console/go/#usage',
  },
  opencode: {
    name: 'OpenCode',
    kind: 'usage',
    billingUrl: 'https://opencode.ai/console',
    docsUrl: 'https://opencode.ai/v2/docs/console/billing/',
  },
  moonshotai: {
    name: 'Moonshot AI',
    kind: 'balance',
    billingUrl: 'https://platform.moonshot.ai/console/account',
    docsUrl: 'https://platform.moonshot.ai/docs/api/balance',
  },
  'moonshotai-cn': {
    name: 'Moonshot AI（中国）',
    kind: 'balance',
    billingUrl: 'https://platform.moonshot.cn/console/account',
    docsUrl: 'https://platform.moonshot.cn/docs/api/balance',
  },
  siliconflow: {
    name: 'SiliconFlow',
    kind: 'balance',
    billingUrl: 'https://cloud.siliconflow.com/account/billing',
    docsUrl: 'https://docs.siliconflow.com/en/api-reference/user-info/get-user-info',
  },
  'siliconflow-cn': {
    name: 'SiliconFlow（中国）',
    kind: 'balance',
    billingUrl: 'https://cloud.siliconflow.cn/account/billing',
    docsUrl: 'https://docs.siliconflow.cn/api-reference/user-info/get-user-info',
  },
  openrouter: {
    name: 'OpenRouter',
    kind: 'balance',
    billingUrl: 'https://openrouter.ai/settings/credits',
    docsUrl: 'https://openrouter.ai/docs/api-reference/get-credits',
  },
  openai: {
    name: 'OpenAI',
    kind: 'usage',
    billingUrl: 'https://platform.openai.com/settings/organization/billing/overview',
    docsUrl: 'https://platform.openai.com/docs/api-reference/usage',
    note: 'OpenAI 的 API Key 不能直接查余额，请在账单页查看。',
  },
  anthropic: {
    name: 'Anthropic',
    kind: 'usage',
    billingUrl: 'https://console.anthropic.com/settings/billing',
    docsUrl: 'https://docs.anthropic.com/en/api/usage',
    note: 'Anthropic 的 API Key 不能直接查余额，请在 Console 的 Billing 里查看。',
  },
  google: {
    name: 'Google Gemini',
    kind: 'usage',
    billingUrl: 'https://aistudio.google.com/apikey',
    docsUrl: 'https://ai.google.dev/gemini-api/docs/billing',
    note: 'Gemini API 的余额在 Google Cloud / AI Studio 计费里查看，没有公开的余额接口。',
  },
  groq: {
    name: 'Groq',
    kind: 'usage',
    billingUrl: 'https://console.groq.com/settings/billing',
    docsUrl: 'https://console.groq.com/docs/api-reference',
    note: 'Groq 采用按量计费，余额请在控制台 Billing 查看。',
  },
  mistral: {
    name: 'Mistral',
    kind: 'usage',
    billingUrl: 'https://console.mistral.ai/billing/',
    docsUrl: 'https://docs.mistral.ai/getting-started/models/',
    note: 'Mistral 采用按量计费，余额请在控制台 Billing 查看。',
  },
  xai: {
    name: 'xAI',
    kind: 'usage',
    billingUrl: 'https://console.x.ai/',
    docsUrl: 'https://docs.x.ai/docs/models',
    note: 'xAI 采用按量计费，余额请在控制台查看。',
  },
  zhipuai: {
    name: '智谱 AI',
    kind: 'usage',
    billingUrl: 'https://open.bigmodel.cn/finance/overview',
    docsUrl: 'https://docs.bigmodel.cn/cn/guide/start/pricing',
    note: '智谱采用预付费资源包/按量计费，额度请在控制台查看。',
  },
  alibaba: {
    name: '阿里云百炼',
    kind: 'usage',
    billingUrl: 'https://bailian.console.aliyun.com/',
    docsUrl: 'https://help.aliyun.com/zh/model-studio/models',
    note: '百炼采用按量计费/资源包，额度请在阿里云控制台查看。',
  },
  ollama: {
    name: 'Ollama',
    kind: 'local',
    billingUrl: '',
    docsUrl: 'https://ollama.com',
  },
};

const CACHE_TTL_MS = 8_000;
const cache = new Map();

function hostOf(value) {
  try { return new URL(String(value || '')).hostname.toLowerCase(); } catch { return ''; }
}

function originOf(value, fallback) {
  try { return new URL(String(value || '')).origin; } catch { return fallback; }
}

/** 去掉常见的 `/v1` 尾巴，余额接口往往挂在根路径。 */
function rootOf(value, fallback) {
  const origin = originOf(value, fallback);
  return origin;
}

function pickTemplate(provider) {
  const id = String(provider.id || '');
  if (BALANCE_TEMPLATES[id]) return { key: id, ...BALANCE_TEMPLATES[id] };
  const host = hostOf(provider.baseURL);
  if (host.includes('opencode.ai')) {
    return provider.baseURL.includes('/inference/go/')
      ? { key: 'opencode-go', ...BALANCE_TEMPLATES['opencode-go'] }
      : { key: 'opencode', ...BALANCE_TEMPLATES.opencode };
  }
  if (host.endsWith('deepseek.com')) return { key: 'deepseek', ...BALANCE_TEMPLATES.deepseek };
  if (host.includes('moonshot.cn')) return { key: 'moonshotai-cn', ...BALANCE_TEMPLATES['moonshotai-cn'] };
  if (host.includes('moonshot.ai')) return { key: 'moonshotai', ...BALANCE_TEMPLATES.moonshotai };
  if (host.includes('siliconflow.cn')) return { key: 'siliconflow-cn', ...BALANCE_TEMPLATES['siliconflow-cn'] };
  if (host.includes('siliconflow.com')) return { key: 'siliconflow', ...BALANCE_TEMPLATES.siliconflow };
  if (host.includes('openrouter.ai')) return { key: 'openrouter', ...BALANCE_TEMPLATES.openrouter };
  return {
    key: id || 'custom',
    name: provider.name || id || '自定义服务商',
    kind: 'unknown',
    billingUrl: String(provider.doc || ''),
    docsUrl: String(provider.doc || ''),
  };
}

async function fetchJson(url, apiKey, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout || 8000);
  try {
    const response = await fetchImpl(url, {
      headers: {
        authorization: `Bearer ${apiKey}`,
        'user-agent': UA,
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 300) }; }
    if (!response.ok) {
      const message = data?.error?.message || data?.message || data?.raw || `HTTP ${response.status}`;
      throw new Error(String(message).slice(0, 240));
    }
    return data;
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('查询超时');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function windowsFromUsage(usage) {
  const table = [
    ['rolling', '5 小时'],
    ['weekly', '本周'],
    ['monthly', '本月'],
  ];
  return table.map(([id, label]) => {
    const item = usage?.[id] || {};
    const percent = Math.max(0, Math.min(100, number(item.percent)));
    return {
      id,
      label,
      percent,
      remainingPercent: Math.max(0, 100 - percent),
      status: String(item.status || 'ok'),
      resetsAt: String(item.resetsAt || ''),
    };
  });
}

async function queryDeepSeek(provider, options) {
  const data = await fetchJson(`${rootOf(provider.baseURL, 'https://api.deepseek.com')}/user/balance`, provider.apiKey, options);
  const info = (data.balance_infos || [])[0] || {};
  return {
    kind: 'balance',
    status: data.is_available === false ? 'warning' : 'ok',
    available: data.is_available !== false,
    currency: String(info.currency || 'CNY'),
    balance: number(info.total_balance),
    items: [
      { label: '充值余额', value: number(info.topped_up_balance) },
      { label: '赠送余额', value: number(info.granted_balance) },
    ],
    note: data.is_available === false ? '余额不足或账户不可用，请充值后再试' : '',
  };
}

async function queryOpenCodeGo(provider, options) {
  const origin = originOf(provider.baseURL, 'https://opencode.ai');
  const headers = { 'x-opencode-client': UA };
  const usage = await fetchJson(`${origin}/inference/go/v1/usage`, provider.apiKey, { ...options, headers });
  const windows = windowsFromUsage(usage.usage);
  let plans = null;
  let model = String(options.defaultModel || '');
  try {
    const models = await fetchJson(`${origin}/inference/go/v1/models`, provider.apiKey, { ...options, headers });
    const list = Array.isArray(models.data) ? models.data : [];
    const item = list.find((entry) => entry.id === model) || list[0];
    model = String(item?.id || model);
    if (item?.go?.monthly_usage && typeof item.go.monthly_usage === 'object') {
      plans = {};
      for (const [plan, value] of Object.entries(item.go.monthly_usage)) {
        plans[plan] = number(value);
      }
    }
  } catch {
    /* 套餐上限拿不到不影响百分比展示 */
  }
  return {
    kind: 'quota',
    status: windows.some((window) => window.status === 'rate-limited') ? 'warning' : 'ok',
    model,
    plans,
    windows,
    note: '进度条显示各窗口的剩余比例；美元金额按当前所选套餐的月度上限换算。',
  };
}

async function queryMoonshot(provider, options) {
  const data = await fetchJson(`${rootOf(provider.baseURL, 'https://api.moonshot.ai')}/v1/users/me/balance`, provider.apiKey, options);
  const info = data.data || data;
  return {
    kind: 'balance',
    status: 'ok',
    available: true,
    currency: hostOf(provider.baseURL).includes('.cn') ? 'CNY' : 'USD',
    balance: number(info.available_balance ?? info.availableBalance),
    items: [
      { label: '现金余额', value: number(info.cash_balance ?? info.cashBalance) },
      { label: '赠送余额', value: number(info.voucher_balance ?? info.voucherBalance) },
    ],
  };
}

async function querySiliconFlow(provider, options) {
  const data = await fetchJson(`${rootOf(provider.baseURL, 'https://api.siliconflow.com')}/v1/user/info`, provider.apiKey, options);
  const info = data.data || data;
  return {
    kind: 'balance',
    status: 'ok',
    available: true,
    currency: 'CNY',
    balance: number(info.totalBalance ?? info.balance),
    items: [
      { label: '充值余额', value: number(info.chargeBalance) },
      { label: '赠送余额', value: number(info.balance) },
    ],
  };
}

async function queryOpenRouter(provider, options) {
  const data = await fetchJson('https://openrouter.ai/api/v1/credits', provider.apiKey, options);
  const info = data.data || data;
  const total = number(info.total_credits);
  const used = number(info.total_usage);
  return {
    kind: 'balance',
    status: 'ok',
    available: true,
    currency: 'USD',
    balance: total - used,
    items: [
      { label: '已充值', value: total },
      { label: '已使用', value: used },
    ],
  };
}

async function queryProvider(provider, template, options) {
  if (template.key === 'deepseek') return queryDeepSeek(provider, options);
  if (template.key === 'opencode-go') return queryOpenCodeGo(provider, options);
  if (template.key === 'moonshotai' || template.key === 'moonshotai-cn') return queryMoonshot(provider, options);
  if (template.key === 'siliconflow' || template.key === 'siliconflow-cn') return querySiliconFlow(provider, options);
  if (template.key === 'openrouter') return queryOpenRouter(provider, options);
  if (template.key === 'ollama') {
    return { kind: 'local', status: 'ok', note: '本地模型不走账户余额' };
  }
  if (template.key === 'opencode' || template.kind === 'usage') {
    return {
      kind: 'usage',
      status: 'unsupported',
      note: template.note
        || 'OpenCode Console 是预付费余额，官方暂未开放余额查询接口；可在 Console 的 Billing 里查看。',
    };
  }
  return {
    kind: 'unknown',
    status: 'unsupported',
    note: '这个服务商没有提供公开的余额查询接口。',
  };
}

/**
 * @param {Array<{id:string,name:string,baseURL:string,apiKey:string,doc?:string,modelCount?:number,isDefault?:boolean}>} providers
 * @param {{force?:boolean, defaultModel?:string, fetchImpl?:Function}} options
 */
export async function collectBalances(providers, options = {}) {
  const list = Array.isArray(providers) ? providers : [];
  const results = await Promise.all(list.map(async (provider) => {
    const template = pickTemplate(provider);
    const cacheKey = `${provider.id}:${template.key}`;
    const cached = cache.get(cacheKey);
    if (!options.force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return { ...cached.value, cached: true };
    }
    let value;
    try {
      value = await queryProvider(provider, template, options);
    } catch (err) {
      value = {
        kind: template.kind,
        status: 'error',
        error: String(err?.message || err).slice(0, 240),
        note: '查询失败，可能是接口变更、Key 权限不足或网络问题。',
      };
    }
    const merged = {
      id: provider.id,
      name: template.name || provider.name || provider.id,
      keyHint: provider.apiKey ? `••••${String(provider.apiKey).slice(-4)}` : '',
      modelCount: Number(provider.modelCount) || 0,
      isDefault: provider.isDefault === true,
      billingUrl: template.billingUrl || '',
      docsUrl: template.docsUrl || '',
      updatedAt: new Date().toISOString(),
      ...value,
    };
    cache.set(cacheKey, { at: Date.now(), value: merged });
    return { ...merged, cached: false };
  }));
  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    templates: Object.keys(BALANCE_TEMPLATES).length,
    providers: results,
  };
}

/** 只给测试用：清掉进程内缓存。 */
export function clearBalanceCache() {
  cache.clear();
}
