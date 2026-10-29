/**
 * 本机 API（给桌面窗口 / 浏览器用）。
 *
 * 与 `/peer/*` 的分工：
 *   /api/*   本机界面，令牌鉴权；
 *   /peer/*  设备之间，HMAC 签名。
 * 两边共用一个端口，但鉴权模型完全独立。
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../core/config.js';
import { badRequest, notFound, unauthorized } from '../core/errors.js';
import { safeEqual } from '../core/ids.js';
import { parseCron, nextRun } from '../core/cron.js';
import { extractToken, initSse, readJsonBody, sendJson, writeSse } from './http.js';
import { assertInitialized } from './core.js';
import { chatCompletion, loadCatalog, maskProvider, mergeProviders, providerKind, testProvider } from './models.js';

const HANDLED = Symbol('handled');
const WEB_DIR = resolve(fileURLToPath(new URL('../web', import.meta.url)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/**
 * @param {import('./core.js').HarnessCore} core
 */
export function createApi(core) {
  const routes = [
    ['GET', '/api/health', 'public', health],
    ['GET', '/api/bootstrap', 'public', bootstrap],
    ['POST', '/api/login', 'public', login],
    ['POST', '/api/harness/init', 'init', initHarness],
    ['POST', '/api/pair/join', 'init', joinHarnessHandler],
    ['POST', '/api/server/join', 'init', joinServerHandler],
    ['GET', '/api/setup/catalog', 'public', setupCatalog],
    ['POST', '/api/setup/test', 'public', setupTest],

    ['GET', '/api/harness', 'admin', getHarness],
    ['PUT', '/api/harness', 'admin', updateHarness],

    ['GET', '/api/config', 'admin', getConfig],
    ['PUT', '/api/config', 'admin', updateConfig],

    ['GET', '/api/devices', 'admin', listDevices],
    ['GET', '/api/discovery', 'admin', listNearby],
    ['PATCH', '/api/devices/:id', 'admin', updateDevice],
    ['DELETE', '/api/devices/:id', 'admin', removeDevice],
    ['POST', '/api/pair/start', 'admin', startPair],

    ['GET', '/api/tasks', 'admin', listTasks],
    ['POST', '/api/tasks', 'admin', createTask],
    ['GET', '/api/tasks/:id', 'admin', getTask],
    ['POST', '/api/tasks/:id/cancel', 'admin', cancelTask],
    ['POST', '/api/tasks/:id/approve', 'admin', approveTask],
    ['POST', '/api/tasks/:id/reject', 'admin', rejectTask],

    ['GET', '/api/memory', 'admin', listMemory],
    ['POST', '/api/memory', 'admin', writeMemory],
    ['DELETE', '/api/memory', 'admin', deleteMemory],
    ['GET', '/api/memory/prompt', 'admin', memoryPrompt],

    ['GET', '/api/skills', 'admin', listSkills],
    ['PUT', '/api/skills', 'admin', putSkill],
    ['DELETE', '/api/skills', 'admin', deleteSkill],

    ['GET', '/api/schedules', 'admin', listSchedules],
    ['POST', '/api/schedules', 'admin', createSchedule],
    ['PATCH', '/api/schedules/:id', 'admin', updateSchedule],
    ['DELETE', '/api/schedules/:id', 'admin', deleteSchedule],
    ['POST', '/api/schedules/:id/run', 'admin', runSchedule],

    ['GET', '/api/mcp', 'admin', listMcp],
    ['PUT', '/api/mcp', 'admin', putMcp],
    ['DELETE', '/api/mcp', 'admin', deleteMcp],
    ['GET', '/api/mcp/export', 'admin', exportMcp],

    ['GET', '/api/audit', 'admin', listAudit],
    ['GET', '/api/models', 'admin', listModels],
    ['GET', '/api/chat/messages', 'admin', chatMessages],
    ['POST', '/api/chat/messages', 'admin', chatSend],
    ['POST', '/api/chat/approve', 'admin', chatApprove],
    ['POST', '/api/chat/stop', 'admin', chatStop],
    ['POST', '/api/device/exec', 'admin', deviceExec],
    ['GET', '/api/voice/status', 'admin', voiceStatus],
    ['PUT', '/api/voice/config', 'admin', updateVoiceConfig],
    ['POST', '/api/voice/arm', 'admin', armVoice],
    ['POST', '/api/voice/ptt', 'admin', voicePtt],
    ['GET', '/api/browser/status', 'admin', browserStatus],
    ['GET', '/api/models/catalog', 'admin', modelCatalog],
    ['PUT', '/api/models', 'admin', saveModelProvider],
    ['DELETE', '/api/models', 'admin', removeModelProvider],
    ['POST', '/api/models/test', 'admin', testModel],
    ['POST', '/api/models/chat', 'admin', modelChat],
    ['GET', '/api/blobs/:sha', 'admin', getBlob],
    ['POST', '/api/blobs', 'admin', putBlob],
    ['GET', '/api/events', 'admin', events],
  ];

  async function handle(req, res, url, rawBody) {
    if (!url.pathname.startsWith('/api/')) return false;

    for (const [method, pattern, auth, handler] of routes) {
      if (method !== req.method) continue;
      const params = matchPath(pattern, url.pathname);
      if (!params) continue;

      try {
        const token = extractToken(req, url);
        if (auth === 'admin') {
          assertInitialized(core);
          if (!core.settings.uiToken || !safeEqual(token, core.settings.uiToken)) {
            throw unauthorized('本机访问令牌无效');
          }
        }
        if (auth === 'init' && core.initialized) {
          throw badRequest('这台设备已经属于一个 Harness', 'already_initialized');
        }

        const body = shouldParseBody(req, url) && rawBody?.length ? parseJson(rawBody) : {};
        const result = await handler({ req, res, url, params, body, rawBody, core });
        if (result === HANDLED) return true;
        if (result && typeof result === 'object' && 'status' in result && 'body' in result) {
          sendJson(res, result.status, result.body);
        } else {
          sendJson(res, 200, result ?? { ok: true });
        }
        return true;
      } catch (err) {
        if (!res.headersSent) {
          sendJson(res, err.status || 500, {
            ok: false,
            error: { code: err.code || 'internal', message: err.message || '内部错误' },
          });
        }
        if ((err.status || 500) >= 500) core.logger?.error?.('API 失败', { path: url.pathname, error: err.message });
        return true;
      }
    }

    sendJson(res, 404, { ok: false, error: { code: 'not_found', message: `未知接口 ${req.method} ${url.pathname}` } });
    return true;
  }

  return { handle, WEB_DIR };
}

/* ------------------------------- 基础 ------------------------------- */

function health({ core }) {
  return {
    ok: true,
    name: '坚果助手',
    englishName: 'N0tsBot',
    version: VERSION,
    initialized: core.initialized,
    uptimeSec: Math.floor(process.uptime()),
  };
}

function bootstrap({ core }) {
  return { ok: true, ...core.snapshot() };
}

function login({ core, body }) {
  const token = String(body?.token || '');
  if (!core.initialized || !safeEqual(token, core.settings.uiToken)) throw unauthorized('访问令牌无效');
  return { ok: true, version: VERSION };
}

async function initHarness({ core, body }) {
  const snapshot = await core.initialize({
    name: String(body?.name || '').trim() || '坚果',
    deviceName: body?.deviceName,
    userName: body?.userName ? String(body.userName).slice(0, 40) : '',
    persona: body?.persona,
    proactive: body?.proactive,
    model: body?.model,
  });
  return { ok: true, ...snapshot, uiToken: core.settings.uiToken };
}

/** 首次引导：还没初始化时也能查目录、测 Key。 */
async function setupCatalog({ core, url }) {
  if (core.initialized) throw badRequest('已经初始化，请在「模型」页配置');
  const { catalog } = await catalogFor(core);
  const providerId = url.searchParams.get('provider');
  if (providerId) {
    const provider = catalog.providers.find((item) => item.id === providerId);
    if (!provider) throw notFound('供应商不存在');
    return {
      ok: true,
      provider: {
        id: provider.id,
        name: provider.name,
        api: provider.api || '',
        kind: providerKind(provider),
        models: (provider.models || []).slice(0, 300),
      },
    };
  }
  const query = String(url.searchParams.get('q') || '').trim().toLowerCase();
  const limit = Math.min(300, Number(url.searchParams.get('limit')) || (query ? 40 : 24));
  const merged = mergeProviders(catalog, { providers: {} });
  const providers = query
    ? merged.filter(
        (provider) =>
          provider.id.toLowerCase().includes(query) ||
          provider.name.toLowerCase().includes(query) ||
          (provider.models || []).some((model) => model.id.toLowerCase().includes(query)),
      )
    : [
        ...POPULAR_PROVIDERS.map((id) => merged.find((provider) => provider.id === id)).filter(Boolean),
        ...merged.filter((provider) => !POPULAR_PROVIDERS.includes(provider.id)),
      ];
  return {
    ok: true,
    total: providers.length,
    providers: providers.slice(0, limit).map((provider) => ({
      id: provider.id,
      name: provider.name,
      kind: providerKind(provider),
      modelCount: (provider.models || []).length,
    })),
  };
}

async function setupTest({ core, body }) {
  if (core.initialized) throw badRequest('已经初始化，请在「模型」页测试');
  const { catalog } = await catalogFor(core);
  const providerId = String(body?.providerId || '').trim();
  const apiKey = String(body?.apiKey || '').trim();
  if (!apiKey) throw badRequest('请先填写 API Key');
  const model = String(body?.model || '').trim();
  if (!model) throw badRequest('请选择模型');

  let provider;
  if (providerId && providerId !== 'custom') {
    const found = catalog.providers.find((item) => item.id === providerId);
    if (!found) throw notFound('供应商不存在');
    provider = { ...found, api: body?.baseURL || found.api };
  } else {
    provider = {
      id: 'custom',
      name: body?.providerName || '自定义',
      api: String(body?.baseURL || ''),
      kind: body?.kind || 'openai',
      models: [{ id: model, name: model }],
    };
  }
  const result = await testProvider({ provider, apiKey, baseURL: body?.baseURL || undefined, model });
  return { ok: true, ...result };
}

async function joinHarnessHandler({ core, body }) {
  const parsed = parsePairingInput(body?.pairing) || {};
  const endpoint = String(body?.endpoint || parsed.endpoint || '').trim();
  const code = String(body?.code || parsed.code || '').trim();
  if (!endpoint || !code) throw badRequest('请粘贴配对信息，或同时填写地址与配对码');
  const snapshot = await core.join({ endpoint, code, deviceName: body?.deviceName });
  return { ok: true, ...snapshot, uiToken: core.settings.uiToken };
}

async function joinServerHandler({ core, body }) {
  const serverUrl = String(body?.serverUrl || '').trim();
  const password = String(body?.password || '');
  if (!serverUrl) throw badRequest('请填写服务器地址');
  if (!password) throw badRequest('请填写密码');
  const snapshot = await core.joinServer({ serverUrl, password, deviceName: body?.deviceName });
  return { ok: true, ...snapshot, uiToken: core.settings.uiToken };
}

/* ------------------------------- Harness ------------------------------- */

function getHarness({ core }) {
  assertInitialized(core);
  return {
    ok: true,
    harness: {
      id: core.settings.harnessId,
      createdAt: core.settings.createdAt,
      profile: core.state.profile(),
      persona: core.state.persona(),
      endpoint: core.endpoint(),
    },
    identity: core.state.identity(),
    proactive: core.state.proactive(),
    device: { ...core.settings.device, endpoint: core.endpoint() },
  };
}

async function updateHarness({ core, body }) {
  assertInitialized(core);
  if (body?.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) throw badRequest('名字不能为空');
    core.state.updateProfile({ name: name.slice(0, 40) });
  }
  if (body?.persona && typeof body.persona === 'object') {
    const patch = {};
    for (const key of ['name', 'tone', 'boundaries', 'systemPrompt']) {
      if (body.persona[key] !== undefined) patch[key] = String(body.persona[key]).slice(0, 4000);
    }
    core.state.updatePersona(patch);
  }
  if (body?.identity && typeof body.identity === 'object') {
    core.state.updateIdentity({
      userName: body.identity.userName,
      timezone: body.identity.timezone,
    });
  }
  if (body?.proactive && typeof body.proactive === 'object') {
    core.state.updateProactive(body.proactive);
  }
  core.kick();
  return {
    ok: true,
    harness: { profile: core.state.profile(), persona: core.state.persona() },
    identity: core.state.identity(),
    proactive: core.state.proactive(),
  };
}

function getConfig({ core }) {
  assertInitialized(core);
  return {
    ok: true,
    policy: core.state.policy(),
    agent: core.state.agentConfig(),
    identity: core.state.identity(),
    proactive: core.state.proactive(),
    executors: ['shell', 'agent', 'noop'],
    sync: { intervalSec: core.peers?.syncConfig.intervalSec || 12 },
    local: {
      home: core.home,
      mode: core.mode,
      endpoint: core.endpoint(),
      deviceId: core.deviceId,
      deviceName: core.settings.device.name,
      platform: core.settings.device.platform,
      workdir: core.settings.workdir,
      server: core.settings.serverUrl
        ? { url: core.settings.serverUrl, name: core.settings.serverName }
        : core.mode === 'server'
          ? { role: 'server', port: core.port, passwordSet: Boolean(core.settings.joinSalt) }
          : null,
    },
  };
}

function updateConfig({ core, body }) {
  assertInitialized(core);
  if (body?.policy && typeof body.policy === 'object') {
    const patch = {};
    if (body.policy.defaultMode !== undefined) {
      if (!['full', 'allowlist', 'ask'].includes(body.policy.defaultMode)) throw badRequest('defaultMode 只能是 full / allowlist / ask');
      patch.defaultMode = body.policy.defaultMode;
    }
    if (body.policy.onMiss !== undefined) patch.onMiss = ['ask', 'deny'].includes(body.policy.onMiss) ? body.policy.onMiss : 'ask';
    if (body.policy.maxRuntimeSec !== undefined) patch.maxRuntimeSec = Math.max(5, Math.min(86_400, Number(body.policy.maxRuntimeSec) || 900));
    if (Array.isArray(body.policy.allow)) patch.allow = body.policy.allow.map(String).slice(0, 100);
    if (Array.isArray(body.policy.deny)) patch.deny = body.policy.deny.map(String).slice(0, 100);
    core.state.updatePolicy(patch);
  }
  if (body?.agent && typeof body.agent === 'object') {
    const current = core.state.agentConfig();
    const patch = { ...current };
    if (body.agent.defaultProfile) patch.defaultProfile = String(body.agent.defaultProfile).slice(0, 40);
    if (body.agent.profiles && typeof body.agent.profiles === 'object') {
      const profiles = { ...current.profiles };
      for (const [name, template] of Object.entries(body.agent.profiles).slice(0, 20)) {
        if (!/^[A-Za-z0-9._-]{1,40}$/.test(name)) continue;
        if (Array.isArray(template) && template.length) profiles[name] = template.map(String).slice(0, 10);
      }
      patch.profiles = profiles;
    }
    core.state.set('config/agent', patch);
  }
  core.kick();
  return { ok: true, policy: core.state.policy(), agent: core.state.agentConfig() };
}

/* ------------------------------- 设备 ------------------------------- */

async function listDevices({ core }) {
  assertInitialized(core);
  const cluster = await core.cluster();
  const devices = (cluster.devices || []).map((device) => ({
    ...device,
    self: device.id === core.deviceId,
  }));
  return { ok: true, devices };
}

function listNearby({ core }) {
  assertInitialized(core);
  return { ok: true, devices: core.discovery?.peers() || [] };
}

function updateDevice({ core, params, body }) {
  assertInitialized(core);
  const device = core.state.device(params.id);
  if (!device) throw notFound('设备不存在');
  const patch = { ...device };
  if (body?.name !== undefined) patch.name = String(body.name).slice(0, 64) || device.name;
  if (body?.endpoint !== undefined) {
    const endpoint = String(body.endpoint || '').trim();
    if (endpoint && !/^https?:\/\//i.test(endpoint)) throw badRequest('地址需要以 http:// 或 https:// 开头');
    patch.endpoint = endpoint.replace(/\/+$/, '');
  }
  core.state.upsertDevice(patch);
  core.kick();
  core.peers?.syncAll();
  return { ok: true, device: core.state.device(params.id) };
}

function removeDevice({ core, params }) {
  assertInitialized(core);
  if (params.id === core.deviceId) throw badRequest('不能移除当前设备');
  if (!core.state.device(params.id)) throw notFound('设备不存在');
  core.state.removeDevice(params.id);
  // 服务器模式下同时吊销通道令牌，设备会立刻掉线并需要重新加入。
  core.linkServer?.revoke(params.id);
  core.kick();
  return { ok: true };
}

function startPair({ core }) {
  assertInitialized(core);
  if (core.mode === 'client') throw badRequest('客户端模式下由服务器负责配对');
  const pair = core.codeStore.create();
  const endpoint = core.endpoint();
  const link = `n0ts://pair?endpoint=${encodeURIComponent(endpoint)}&code=${encodeURIComponent(pair.code)}`;
  return {
    ok: true,
    ...pair,
    endpoint,
    harnessId: core.settings.harnessId,
    harnessName: core.state.profile().name,
    link,
    payload: Buffer.from(JSON.stringify({ endpoint, code: pair.code }), 'utf8').toString('base64url'),
  };
}

/* ------------------------------- 任务 ------------------------------- */

async function listTasks({ core, url }) {
  assertInitialized(core);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 30, 1), 100);
  const query = url.searchParams.get('status') ? `&status=${url.searchParams.get('status')}` : '';
  // 服务器广播时会带 local=1：只要本机任务，避免「客户端 → 服务器 → 客户端」的递归。
  const localOnly = url.searchParams.get('local') === '1';

  // 客户端：向服务器要整个集群的任务（服务器会并行问每台在线设备）。
  if (core.mode === 'client' && !localOnly) {
    try {
      const result = await core.rpc('*', 'GET', `/api/tasks?limit=${limit}${query}`);
      return { ok: true, tasks: result.tasks || [], stats: core.tasks.stats(), devices: result.devices || [] };
    } catch (err) {
      core.logger?.warn?.('从服务器拉取任务失败，展示本地记录', { error: err.message });
    }
  }

  const local = core.tasks.list({ limit, status: url.searchParams.get('status') || undefined });
  const localTasks = local.map((task) => ({ ...task, deviceId: core.deviceId, deviceName: core.settings.device.name, remote: false }));
  if (core.mode === 'client' || core.mode === 'server' || localOnly) {
    return { ok: true, tasks: localTasks, stats: core.tasks.stats(), devices: core.peers.peers() };
  }

  const remote = await core.peers.aggregateTasks({ limit });
  const tasks = [...localTasks, ...remote]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit);
  return { ok: true, tasks, stats: core.tasks.stats(), devices: core.peers.peers() };
}

/** 跨设备调用：局域网直连走签名 peer 请求；服务器模式走中继。 */
async function remoteCall(core, deviceId, method, path, body) {
  if (core.mode === 'peer') {
    const peer = core.peers.findPeer(deviceId);
    if (!peer) throw notFound('目标设备不存在');
    return core.peers.call(peer, '/peer/rpc', { method: 'POST', body: { path, method, body } });
  }
  return core.rpc(deviceId, method, path, body);
}

async function createTask({ core, body }) {
  assertInitialized(core);
  const deviceId = String(body?.deviceId || '').trim();
  if (!deviceId || deviceId === core.deviceId) {
    const task = core.tasks.create(body, 'local');
    return { ok: task.status !== 'rejected', task: { ...task, deviceName: core.settings.device.name, remote: false } };
  }
  const response = await remoteCall(core, deviceId, 'POST', '/api/tasks', {
    executor: body?.executor,
    command: body?.command,
    prompt: body?.prompt,
    cwd: body?.cwd,
    timeoutSec: body?.timeoutSec,
    skill: body?.skill,
    title: body?.title,
  });
  return { ok: response?.task?.status !== 'rejected', task: { ...response.task, remote: true } };
}

async function getTask({ core, params, url }) {
  assertInitialized(core);
  const deviceId = url.searchParams.get('deviceId');
  if (deviceId && deviceId !== core.deviceId) {
    const response = await remoteCall(core, deviceId, 'GET', `/api/tasks/${encodeURIComponent(params.id)}`);
    return { ok: true, task: response.task };
  }
  return {
    ok: true,
    task: { ...core.tasks.publicView(core.tasks.get(params.id), 200), deviceName: core.settings.device.name, remote: false },
  };
}

async function cancelTask({ core, params, url }) {
  assertInitialized(core);
  const deviceId = url.searchParams.get('deviceId');
  if (deviceId && deviceId !== core.deviceId) {
    const response = await remoteCall(core, deviceId, 'POST', `/api/tasks/${encodeURIComponent(params.id)}/cancel`);
    return { ok: true, task: response.task };
  }
  return { ok: true, task: core.tasks.cancel(params.id, 'local') };
}

async function approveTask({ core, params, url }) {
  assertInitialized(core);
  const deviceId = url.searchParams.get('deviceId');
  if (deviceId && deviceId !== core.deviceId) {
    const response = await remoteCall(core, deviceId, 'POST', `/api/tasks/${encodeURIComponent(params.id)}/approve`);
    return { ok: true, task: response.task };
  }
  return { ok: true, task: core.tasks.approve(params.id, 'local') };
}

async function rejectTask({ core, params, body }) {
  assertInitialized(core);
  return { ok: true, task: core.tasks.reject(params.id, 'local', body?.reason) };
}

/* ------------------------------- 记忆 ------------------------------- */

const MEMORY_PREFIXES = ['fact/', 'profile/', 'journal/', 'identity/'];

/** 记忆页默认只展示「记忆」，不把线程、模型 Key、设备名册这些内部状态倒出来。 */
function isMemoryKey(key) {
  return MEMORY_PREFIXES.some((prefix) => String(key).startsWith(prefix));
}

/** 即便显式请求全部，也不能把模型 Key 原样返回。 */
function sanitizeMemoryEntry(entry) {
  if (!entry?.key) return entry;
  if (entry.key === 'config/models' && entry.value?.providers) {
    const providers = {};
    for (const [id, provider] of Object.entries(entry.value.providers)) {
      providers[id] = {
        ...provider,
        apiKey: undefined,
        hasKey: Boolean(provider.apiKey),
        keyHint: provider.apiKey ? `••••${String(provider.apiKey).slice(-4)}` : '',
      };
    }
    return { ...entry, value: { ...entry.value, providers } };
  }
  return entry;
}

function listMemory({ core, url }) {
  assertInitialized(core);
  const key = url.searchParams.get('key');
  if (key) return { ok: true, entry: sanitizeMemoryEntry(core.memory.get(key)), stats: core.memory.stats() };
  const q = url.searchParams.get('q');
  const all = url.searchParams.get('all') === '1';
  const limit = Number(url.searchParams.get('limit')) || 50;
  let items = q
    ? core.memory.search(q, limit)
    : core.memory.list({
        prefix: url.searchParams.get('prefix') || undefined,
        tag: url.searchParams.get('tag') || undefined,
        limit: all ? limit : Math.max(limit, 200),
      });
  if (!all) items = items.filter((entry) => isMemoryKey(entry.key));
  return { ok: true, items: items.slice(0, limit).map(sanitizeMemoryEntry), stats: core.memory.stats() };
}

function writeMemory({ core, body }) {
  assertInitialized(core);
  const op = core.memory.write({ key: body?.key, value: body?.value, kind: body?.kind || 'mem.set', tags: body?.tags });
  core.audit.append({ actor: 'local', action: 'memory.write', target: body?.key, detail: { seq: op.seq } });
  core.kick();
  return { ok: true, op: { seq: op.seq, key: op.key, hlc: op.hlc }, entry: core.memory.get(body?.key) };
}

function deleteMemory({ core, url }) {
  assertInitialized(core);
  const key = url.searchParams.get('key');
  if (!key) throw badRequest('缺少 key');
  const op = core.memory.remove(key);
  core.audit.append({ actor: 'local', action: 'memory.delete', target: key });
  core.kick();
  return { ok: true, op: { seq: op.seq, key: op.key } };
}

function memoryPrompt({ core }) {
  assertInitialized(core);
  return { ok: true, prompt: core.memory.prompt(4000), persona: core.state.personaPrompt() };
}

/* ------------------------------- 技能 ------------------------------- */

function listSkills({ core }) {
  assertInitialized(core);
  return { ok: true, skills: core.state.skills() };
}

function putSkill({ core, body }) {
  assertInitialized(core);
  const skill = core.state.upsertSkill(body || {});
  core.audit.append({ actor: 'local', action: 'skill.write', target: skill.name });
  core.kick();
  return { ok: true, skill };
}

function deleteSkill({ core, url }) {
  assertInitialized(core);
  const name = url.searchParams.get('name');
  if (!name) throw badRequest('缺少 name');
  core.state.removeSkill(name);
  core.kick();
  return { ok: true };
}

/* ------------------------------- 定时 ------------------------------- */

function listSchedules({ core }) {
  assertInitialized(core);
  return { ok: true, schedules: core.scheduler.list() };
}

function createSchedule({ core, body }) {
  assertInitialized(core);
  const schedule = core.scheduler.create(body || {}, 'local');
  core.kick();
  return { ok: true, schedule: { ...schedule, human: core.scheduler.list().find((item) => item.id === schedule.id)?.human } };
}

function updateSchedule({ core, params, body }) {
  assertInitialized(core);
  const schedule = core.scheduler.update(params.id, body || {}, 'local');
  core.kick();
  return { ok: true, schedule };
}

function deleteSchedule({ core, params }) {
  assertInitialized(core);
  core.scheduler.remove(params.id, 'local');
  core.kick();
  return { ok: true };
}

function runSchedule({ core, params }) {
  assertInitialized(core);
  const task = core.scheduler.runNow(params.id, 'local');
  return { ok: true, task };
}

/* -------------------------------- MCP -------------------------------- */

function listMcp({ core }) {
  assertInitialized(core);
  return { ok: true, servers: core.state.mcpServers() };
}

function putMcp({ core, body }) {
  assertInitialized(core);
  const server = core.state.upsertMcp(body || {});
  core.audit.append({ actor: 'local', action: 'mcp.write', target: server.name });
  core.kick();
  return { ok: true, server };
}

function deleteMcp({ core, url }) {
  assertInitialized(core);
  const name = url.searchParams.get('name');
  if (!name) throw badRequest('缺少 name');
  core.state.removeMcp(name);
  core.kick();
  return { ok: true };
}

function exportMcp({ core }) {
  assertInitialized(core);
  return { ok: true, ...core.state.mcpClientConfig() };
}

/* ------------------------------- 对话 ------------------------------- */

function chatMessages({ core }) {
  assertInitialized(core);
  return { ok: true, messages: core.chat.messages(80) };
}

async function chatSend({ core, body }) {
  assertInitialized(core);
  const result = await core.chat.send({ text: body?.text, images: body?.images });
  return { ok: true, runId: result.runId, message: result.userMessage };
}

function chatStop({ core }) {
  assertInitialized(core);
  return { ok: true, stopped: core.chat.stop() };
}

function chatApprove({ core, body }) {
  assertInitialized(core);
  const id = String(body?.id || '');
  if (!id) throw badRequest('缺少批准 ID');
  core.chat.approve(id, Boolean(body?.approve));
  return { ok: true };
}

async function deviceExec({ core, body }) {
  assertInitialized(core);
  const tool = String(body?.tool || '');
  const handler = core.deviceTools?.[tool];
  if (!handler) throw badRequest(`未知的设备工具：${tool || '(空)'}`);
  const result = await handler.run(body?.args || {}, { approved: Boolean(body?.approved) });
  return { ok: true, result };
}

function voiceStatus({ core }) {
  assertInitialized(core);
  return { ok: true, ...core.voice.status() };
}

function updateVoiceConfig({ core, body }) {
  assertInitialized(core);
  core.state.updateVoice(body || {});
  core.kick();
  if (core.state.voice().enabled) core.voice.restart();
  else core.voice.stop();
  return { ok: true, ...core.voice.status() };
}

function armVoice({ core }) {
  assertInitialized(core);
  return { ok: true, ...core.voice.startPtt(30) };
}

function voicePtt({ core, body }) {
  assertInitialized(core);
  if (body?.action === 'stop') return { ok: true, ...core.voice.stopPtt() };
  return { ok: true, ...core.voice.startPtt(30) };
}

/* ------------------------------- 模型 ------------------------------- */

const POPULAR_PROVIDERS = [
  'deepseek',
  'openai',
  'anthropic',
  'google',
  'openrouter',
  'groq',
  'mistral',
  'xai',
  'moonshotai',
  'zhipuai',
  'alibaba',
  'siliconflow',
  'ollama',
];

async function catalogFor(core) {
  return loadCatalog({ cacheFile: core.paths.catalog, logger: core.logger });
}

function providerSummary(provider, config) {
  const conf = config.providers[provider.id] || {};
  return {
    id: provider.id,
    name: provider.name,
    kind: providerKind(provider),
    custom: Boolean(provider.custom),
    baseURL: conf.baseURL || provider.api || '',
    hasKey: Boolean(conf.apiKey),
    keyHint: conf.apiKey ? `••••${String(conf.apiKey).slice(-4)}` : '',
    modelCount: (provider.models || []).length,
    configured: Boolean(conf.apiKey),
  };
}

async function listModels({ core }) {
  assertInitialized(core);
  const { catalog, source } = await catalogFor(core);
  const config = core.state.models();
  const merged = mergeProviders(catalog, config);
  const providers = merged.map((provider) => providerSummary(provider, config));
  const rank = (provider) => (provider.configured ? 0 : POPULAR_PROVIDERS.includes(provider.id) ? 1 : 2);
  providers.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const defaultProvider = config.default?.provider ? providers.find((item) => item.id === config.default.provider) : null;
  return {
    ok: true,
    source,
    updatedAt: catalog.updatedAt,
    default: config.default,
    defaultProvider: defaultProvider || null,
    providers,
  };
}

async function modelCatalog({ core, url }) {
  assertInitialized(core);
  const { catalog, source } = await catalogFor(core);
  const config = core.state.models();
  const query = String(url.searchParams.get('q') || '').trim().toLowerCase();
  const merged = mergeProviders(catalog, config);

  let providers = merged;
  if (query) {
    providers = merged.filter(
      (provider) =>
        provider.id.toLowerCase().includes(query) ||
        provider.name.toLowerCase().includes(query) ||
        (provider.models || []).some(
          (model) => model.id.toLowerCase().includes(query) || model.name.toLowerCase().includes(query),
        ),
    );
  } else {
    const popular = POPULAR_PROVIDERS.map((id) => merged.find((provider) => provider.id === id)).filter(Boolean);
    const rest = merged.filter((provider) => !POPULAR_PROVIDERS.includes(provider.id));
    providers = [...popular, ...rest];
  }

  const limit = Number(url.searchParams.get('limit')) || (query ? 40 : 60);
  return {
    ok: true,
    source,
    updatedAt: catalog.updatedAt,
    total: providers.length,
    providers: providers.slice(0, limit).map((provider) => {
      const conf = config.providers[provider.id] || {};
      const models = (provider.models || [])
        .filter(
          (model) =>
            !query || model.id.toLowerCase().includes(query) || model.name.toLowerCase().includes(query) || provider.name.toLowerCase().includes(query),
        )
        .slice(0, query ? 120 : 80)
        .map((model) => ({
          id: model.id,
          name: model.name,
          reasoning: Boolean(model.reasoning),
          toolCall: Boolean(model.toolCall),
          context: model.context || 0,
          costIn: model.costIn,
          costOut: model.costOut,
        }));
      return {
        ...providerSummary(provider, config),
        baseURL: conf.baseURL || provider.api || '',
        doc: provider.doc || '',
        models,
      };
    }),
  };
}

async function saveModelProvider({ core, body }) {
  assertInitialized(core);
  const input = body?.provider || {};
  const id = String(input.id || '').trim();
  if (!/^[A-Za-z0-9._:-]{1,64}$/.test(id)) throw badRequest('供应商 ID 只能包含字母、数字、. _ : -');

  const config = core.state.models();
  const providers = { ...config.providers };
  const existing = providers[id] || {};
  const isCustom = Boolean(input.custom ?? existing.custom ?? id.startsWith('custom_'));
  const baseURL = input.baseURL !== undefined ? String(input.baseURL).trim().replace(/\/+$/, '') : existing.baseURL || '';
  if (isCustom && !baseURL) throw badRequest('自定义供应商需要填写接口地址');

  const next = {
    ...existing,
    name: String(input.name || existing.name || id).slice(0, 80),
    baseURL,
    kind: input.kind || existing.kind || 'openai',
    custom: isCustom,
    updatedAt: new Date().toISOString(),
  };
  if (input.apiKey !== undefined) {
    const key = String(input.apiKey).trim();
    if (key) next.apiKey = key.slice(0, 400);
    else delete next.apiKey;
  }
  if (Array.isArray(input.models) && input.models.length) {
    next.models = input.models
      .map((model) => ({ id: String(model.id || '').slice(0, 120), name: String(model.name || model.id || '').slice(0, 160) }))
      .filter((model) => model.id)
      .slice(0, 200);
  }
  providers[id] = next;

  let def = config.default;
  const requestedModel = String(body?.makeDefault?.model || body?.model || '').trim();
  if (body?.makeDefault || !def) {
    if (!requestedModel) throw badRequest('请选择一个默认模型');
    def = { provider: id, model: requestedModel };
  }

  core.state.setModels({ ...config, providers, default: def });
  core.kick();
  return { ok: true, default: def, provider: maskProvider(next) };
}

function removeModelProvider({ core, url }) {
  assertInitialized(core);
  const id = url.searchParams.get('provider');
  if (!id) throw badRequest('缺少 provider');
  const config = core.state.models();
  if (!config.providers[id]) throw notFound('该供应商还没有配置');
  const providers = { ...config.providers };
  delete providers[id];
  const def = config.default?.provider === id ? null : config.default;
  core.state.setModels({ ...config, providers, default: def });
  core.kick();
  return { ok: true };
}

async function resolveProviderConfig(core, providerId) {
  const { catalog } = await catalogFor(core);
  const config = core.state.models();
  const provider = mergeProviders(catalog, config).find((item) => item.id === providerId);
  if (!provider) throw notFound('供应商不存在');
  const conf = config.providers[providerId] || {};
  return { provider, conf, config };
}

async function testModel({ core, body }) {
  assertInitialized(core);
  const providerId = String(body?.providerId || '').trim();
  if (!providerId) throw badRequest('缺少 providerId');
  const { provider, conf } = await resolveProviderConfig(core, providerId);
  const apiKey = String(body?.apiKey || conf.apiKey || '').trim();
  if (!apiKey) throw badRequest('请先填写 API Key');
  const model =
    String(body?.model || '').trim() ||
    (core.state.models().default?.provider === providerId ? core.state.models().default.model : '') ||
    provider.models?.[0]?.id;
  const result = await testProvider({
    provider,
    apiKey,
    baseURL: conf.baseURL,
    model,
  });
  core.audit.append({ actor: 'local', action: 'model.test', target: providerId, ok: true, detail: { model, latencyMs: result.latencyMs } });
  return { ok: true, ...result };
}

async function modelChat({ core, body }) {
  assertInitialized(core);
  const config = core.state.models();
  const providerId = String(body?.providerId || config.default?.provider || '').trim();
  if (!providerId) throw badRequest('还没有配置模型供应商');
  const { provider, conf } = await resolveProviderConfig(core, providerId);
  if (!conf.apiKey) throw badRequest('该供应商还没有 API Key');
  const model = String(body?.model || (config.default?.provider === providerId ? config.default.model : '') || '').trim();
  if (!model) throw badRequest('请选择模型');

  const messages = Array.isArray(body?.messages) && body.messages.length
    ? body.messages.map((message) => ({ role: String(message.role || 'user'), content: String(message.content || '') })).slice(-20)
    : [{ role: 'user', content: String(body?.prompt || '').slice(0, 8000) }];
  if (!messages[0]?.content) throw badRequest('请输入内容');

  const result = await chatCompletion({
    provider,
    apiKey: conf.apiKey,
    baseURL: conf.baseURL,
    model,
    messages,
    system: typeof body?.system === 'string' ? body.system : core.state.personaPrompt(),
    temperature: body?.temperature !== undefined ? Number(body.temperature) : undefined,
    maxTokens: body?.maxTokens ? Number(body.maxTokens) : 800,
  });
  core.audit.append({ actor: 'local', action: 'model.chat', target: `${providerId}/${model}`, detail: { chars: (result.text || '').length } });
  return { ok: true, ...result };
}

/* ------------------------------- 审计/附件 ------------------------------- */

async function browserStatus({ core }) {
  assertInitialized(core);
  return { ok: true, ...(await core.browser.status()) };
}

function listAudit({ core, url }) {
  assertInitialized(core);
  return { ok: true, entries: core.audit.tail(Number(url.searchParams.get('limit')) || 100) };
}

function getBlob({ core, params, res }) {
  assertInitialized(core);
  const buffer = core.blobs.read(params.sha);
  const mime = buffer[0] === 0x89 && buffer[1] === 0x50
    ? 'image/png'
    : buffer[0] === 0xff && buffer[1] === 0xd8
      ? 'image/jpeg'
      : buffer[0] === 0x47 && buffer[1] === 0x49
        ? 'image/gif'
        : 'application/octet-stream';
  res.writeHead(200, {
    'content-type': mime,
    'content-length': buffer.length,
    'cache-control': 'public, max-age=31536000, immutable',
  });
  res.end(buffer);
  return HANDLED;
}

async function putBlob({ core, rawBody }) {
  assertInitialized(core);
  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.alloc(0);
  const result = await core.blobs.put(raw);
  return { ok: true, ...result };
}

/* -------------------------------- SSE -------------------------------- */

function events({ core, req, res }) {
  assertInitialized(core);
  initSse(res);
  writeSse(res, 'hello', { version: VERSION, time: new Date().toISOString() });

  const forward = (event) => (payload) => writeSse(res, event, payload);
  const subscriptions = [
    ['task.updated', forward('task.updated')],
    ['task.output', forward('task.output')],
    ['device.updated', forward('device.updated')],
    ['discovery.updated', forward('discovery.updated')],
    ['chat.event', forward('chat.event')],
    ['state.updated', forward('state.updated')],
    ['schedule.updated', forward('schedule.updated')],
  ];
  for (const [event, handler] of subscriptions) core.events.on(event, handler);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      /* ignore */
    }
  }, 20_000);
  heartbeat.unref?.();

  const cleanup = () => {
    clearInterval(heartbeat);
    for (const [event, handler] of subscriptions) core.events.off(event, handler);
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
  return HANDLED;
}

/* ------------------------------- 静态文件 ------------------------------- */

export function serveStatic(req, res, pathname) {
  let relative = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  if (!relative || relative === '.') relative = 'index.html';
  const file = resolve(join(WEB_DIR, relative));
  if (!file.startsWith(WEB_DIR)) {
    sendJson(res, 403, { ok: false, error: { code: 'forbidden', message: '非法路径' } });
    return true;
  }
  if (!existsSync(file) || !statSync(file).isFile()) {
    sendJson(res, 404, { ok: false, error: { code: 'not_found', message: '文件不存在' } });
    return true;
  }
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
    'content-length': statSync(file).size,
    // 本地应用：宁可每次重新加载，也不要升级后还跑着缓存的旧前端。
    'cache-control': 'no-store',
    'content-security-policy':
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
  });
  createReadStream(file).pipe(res);
  return true;
}

/* -------------------------------- 工具 -------------------------------- */

function matchPath(pattern, pathname) {
  const a = pattern.split('/').filter(Boolean);
  const b = pathname.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

function shouldParseBody(req, url) {
  if (url?.pathname === '/api/blobs') return false;
  return ['POST', 'PUT', 'PATCH'].includes(req.method);
}

function parseJson(raw) {
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw badRequest('请求体不是合法 JSON');
  }
}

/** 支持三种粘贴格式：n0ts:// 链接、base64 配对串、或纯 JSON。 */
export function parsePairingInput(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  try {
    if (text.startsWith('n0ts://')) {
      const url = new URL(text);
      return { endpoint: url.searchParams.get('endpoint') || '', code: url.searchParams.get('code') || '' };
    }
    if (text.startsWith('{')) {
      const parsed = JSON.parse(text);
      return { endpoint: parsed.endpoint, code: parsed.code };
    }
    const parsed = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    return { endpoint: parsed.endpoint, code: parsed.code };
  } catch {
    return null;
  }
}

export { nextRun, parseCron };
