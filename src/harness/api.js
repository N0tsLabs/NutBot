/**
 * 本机 API（给桌面窗口 / 浏览器用）。
 *
 * 与 `/peer/*` 的分工：
 *   /api/*   本机界面，令牌鉴权；
 *   /peer/*  设备之间，HMAC 签名。
 * 两边共用一个端口，但鉴权模型完全独立。
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { cpus, freemem, homedir, tmpdir, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { VERSION, saveLocalSettings } from '../core/config.js';
import { badRequest, N0tsError, notFound, unauthorized } from '../core/errors.js';
import { safeEqual } from '../core/ids.js';
import { parseCron, nextRun } from '../core/cron.js';
import { extractToken, initSse, sendJson, writeSse } from './http.js';
import { assertInitialized } from './core.js';
import { logFilePath } from '../core/logger.js';
import { exportHarness, importHarness } from '../core/backup.js';
import { detectRecognizers } from './voice/presets.js';
import { RateLimiter } from '../core/rate-limit.js';
import { buildManualFact } from '../memory/remember.js';
import { clearGoal, createGoal, editGoal, readGoal, setGoalStatus } from './goal.js';
import { MAIN_SESSION, acceptanceItems, archiveSession, deleteSession, readSession, unarchiveSession } from './sessions.js';
import { getFeishuRegister, publicFeishuSession, startFeishuRegister, waitFeishuReady } from './feishu-register.js';
import { getQqRegister, publicQqSession, startQqRegister, waitQqReady } from './qq-register.js';
import { listAudioInputDevices, testRecognitionCommand } from './voice/engines.js';
import { chatCompletion, loadCatalog, maskProvider, mergeProviders, providerKind, providerMeta, testProvider } from './models.js';
import { TEAM_PRESETS, TEAM_TOOL_CATALOG } from './team.js';
import { workerDefinition, workerLabel } from './workers/registry.js';
import { collectBalances } from './balance.js';
import { isOfflineError } from './outbox.js';
import { clientIpFrom, setTrustedProxies, trustedProxiesFrom, trustedProxyListNow } from './request-ip.js';
import { DEVICE_ROLES, listRoles, normalizeRole, roleLabel, setRole } from './device-roles.js';
import { voiceprintCheck, voiceprintVector } from './voice/voiceprint.js';
const HANDLED = Symbol('handled');
const execFileAsync = promisify(execFile);

/* 界面主题：只剩两套新版主题（琥珀显像管 / 北欧冷雾）。
   老版本写进配置里的 id 统一映射过来，接口层不再往外吐老页面。 */
const THEME_IDS = ['amber', 'frost'];
const LEGACY_THEME_IDS = { dark: 'amber', ether: 'amber', light: 'frost' };
function normalizeThemeId(theme) {
  const value = String(theme || '');
  if (!value) return '';
  if (THEME_IDS.includes(value)) return value;
  return LEGACY_THEME_IDS[value] || '';
}
const WEB_DIR = (() => {
  const stable = String(process.env.N0TS_WEB_DIR || '').trim();
  if (stable) {
    const dir = resolve(stable);
    if (existsSync(join(dir, 'index.html'))) return dir;
  }
  return resolve(fileURLToPath(new URL('../web', import.meta.url)));
})();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

/**
 * @param {import('./core.js').HarnessCore} core
 */
export function createApi(core) {
  // 反向代理后的真实客户端 IP：只有显式信任的来源才读 X-Forwarded-For。
  setTrustedProxies(trustedProxiesFrom(core.settings));
  // 登录/配对限流：单进程内存版，够单节点部署用。
  core.rateLimit = {
    login: new RateLimiter({ max: 30, windowMs: 60_000, lockMs: 300_000 }),
    loginFail: new RateLimiter({ max: 10, windowMs: 60_000, lockMs: 300_000 }),
    phonePair: new RateLimiter({ max: 10, windowMs: 60_000, lockMs: 600_000 }),
  };
  /** @type {Array<[string, string, 'public'|'init'|'admin', (ctx: any) => any]>} */
  const routes = [
    ['GET', '/api/health', 'public', health],
    ['GET', '/api/bootstrap', 'public', bootstrap],
    ['POST', '/api/login', 'public', login],
    ['POST', '/api/harness/init', 'init', initHarness],
    ['POST', '/api/server/join', 'init', joinServerHandler],
    ['POST', '/api/join', 'init', joinServerHandler],
    ['POST', '/api/join/check', 'init', checkJoinHandler],
    ['POST', '/api/server/merge', 'admin', mergeServerHandler],
    ['POST', '/api/server/detach', 'admin', detachServerHandler],
    ['GET', '/api/setup/catalog', 'public', setupCatalog],
    ['GET', '/api/setup/local', 'public', localModels],
    ['POST', '/api/setup/test', 'public', setupTest],

    ['GET', '/api/harness', 'admin', getHarness],
    ['PUT', '/api/harness', 'admin', updateHarness],
    ['POST', '/api/security/rotate', 'admin', rotateHarnessKey],
    ['POST', '/api/security/rotate-device-key', 'admin', rotateDeviceKeyHandler],
    ['POST', '/api/security/join-password', 'admin', setJoinPasswordHandler],

    ['GET', '/api/config', 'admin', getConfig],
    ['PUT', '/api/config', 'admin', updateConfig],

    ['GET', '/api/devices', 'admin', listDevices],
    ['GET', '/api/device-roles', 'admin', listDeviceRolesApi],
    ['POST', '/api/device-roles', 'admin', setDeviceRoleApi],
    ['GET', '/api/fs/dirs', 'admin', listDirs],
    ['GET', '/api/discovery', 'admin', listNearby],
    ['PATCH', '/api/devices/:id', 'admin', updateDevice],
    ['DELETE', '/api/devices/:id', 'admin', removeDevice],

    ['GET', '/api/tasks', 'admin', listTasks],
    ['POST', '/api/tasks', 'admin', createTask],
    ['GET', '/api/tasks/:id', 'admin', getTask],
    ['POST', '/api/tasks/:id/cancel', 'admin', cancelTask],
    ['POST', '/api/tasks/:id/approve', 'admin', approveTask],
    ['POST', '/api/tasks/:id/reject', 'admin', rejectTask],

    ['GET', '/api/memory', 'admin', listMemory],
    ['POST', '/api/memory', 'admin', writeMemory],
    ['POST', '/api/memory/remember', 'admin', rememberMemory],
    ['DELETE', '/api/memory', 'admin', deleteMemory],
    ['GET', '/api/memory/prompt', 'admin', memoryPrompt],
    ['GET', '/api/memory/recall', 'admin', memoryRecall],
    ['GET', '/api/sync/conflicts', 'admin', listSyncConflicts],
    ['DELETE', '/api/sync/conflicts', 'admin', clearSyncConflicts],
    ['GET', '/api/memory/tidy', 'admin', memoryTidyReport],
    ['POST', '/api/memory/tidy', 'admin', runMemoryTidy],
    ['GET', '/api/memory/today', 'admin', memoryToday],
    ['POST', '/api/memory/undo', 'admin', memoryUndo],
    ['POST', '/api/memory/restore', 'admin', memoryRestore],
    ['GET', '/api/memory/episodes', 'admin', memoryEpisodes],

    ['GET', '/api/skills', 'admin', listSkills],
    ['PUT', '/api/skills', 'admin', putSkill],
    ['DELETE', '/api/skills', 'admin', deleteSkill],
    ['POST', '/api/skills/import', 'admin', importSkill],
    ['GET', '/api/skills/:name/export', 'admin', exportSkill],

    ['GET', '/api/schedules', 'admin', listSchedules],
    ['POST', '/api/schedules', 'admin', createSchedule],
    ['PATCH', '/api/schedules/:id', 'admin', updateSchedule],
    ['DELETE', '/api/schedules/:id', 'admin', deleteSchedule],
    ['POST', '/api/schedules/:id/run', 'admin', runSchedule],

    ['GET', '/api/mcp', 'admin', listMcp],
    ['PUT', '/api/mcp', 'admin', putMcp],
    ['DELETE', '/api/mcp', 'admin', deleteMcp],
    ['GET', '/api/mcp/export', 'admin', exportMcp],
    ['GET', '/api/mcp/tools', 'admin', mcpTools],
    ['POST', '/api/mcp/call', 'admin', mcpCall],

    ['GET', '/api/audit', 'admin', listAudit],
    ['GET', '/api/usage', 'admin', usageStats],
    ['GET', '/api/briefs', 'admin', getBriefs],
    ['PUT', '/api/briefs', 'admin', updateBriefs],
    ['POST', '/api/briefs/run', 'admin', runBriefNow],
    ['GET', '/api/roundtable', 'admin', getRoundtable],
    ['PUT', '/api/roundtable', 'admin', updateRoundtable],
    ['POST', '/api/roundtable/run', 'admin', runRoundtable],
    ['GET', '/api/decisions', 'admin', getDecisions],
    ['POST', '/api/decisions/rules', 'admin', addDecisionRuleApi],
    ['DELETE', '/api/decisions/rules', 'admin', removeDecisionRuleApi],
    ['GET', '/api/permissions', 'admin', permissionsSummary],
    ['GET', '/api/history', 'admin', listFileHistory],
    ['GET', '/api/history/:id', 'admin', getFileHistory],
    ['POST', '/api/history/:id/restore', 'admin', restoreFileHistory],
    ['GET', '/api/models', 'admin', listModels],
    ['GET', '/api/models/local', 'admin', localModels],
    ['GET', '/api/models/requests', 'admin', modelRequests],
    ['GET', '/api/team', 'admin', listTeamApi],
    ['POST', '/api/team', 'admin', createEmployeeApi],
    ['POST', '/api/team/update', 'admin', updateEmployeeApi],
    ['DELETE', '/api/team/:id', 'admin', removeEmployeeApi],
    ['GET', '/api/chat/messages', 'admin', chatMessages],
    ['GET', '/api/sessions', 'admin', listSessionsApi],
    ['GET', '/api/approvals', 'admin', listApprovalsApi],
    ['GET', '/api/phone/status', 'admin', phoneStatus],
    ['GET', '/api/phone/connect', 'admin', phoneConnect],
    ['POST', '/api/phone/pair/start', 'admin', phonePairStart],
    ['POST', '/api/phone/policy', 'admin', phonePolicyUpdate],
    ['DELETE', '/api/phone/:id', 'admin', phoneForget],
    ['POST', '/api/phone/pair', 'public', phonePair],
    ['GET', '/api/phone/poll', 'public', phonePoll],
    ['POST', '/api/phone/result', 'public', phoneResult],
    ['POST', '/api/phone/inbound', 'public', phoneInbound],
    ['POST', '/api/phone/panel', 'public', phonePanel],
    ['GET', '/api/phone/blob', 'public', phoneBlob],
    ['POST', '/api/phone/exec', 'admin', phoneExec],
    ['POST', '/api/sessions', 'admin', createSessionApi],
    ['POST', '/api/sessions/update', 'admin', updateSessionApi],
    ['POST', '/api/sessions/bulk', 'admin', bulkSessionsApi],
    ['GET', '/api/flows', 'admin', listFlowsApi],
    ['POST', '/api/flows', 'admin', saveFlowApi],
    ['DELETE', '/api/flows/:id', 'admin', deleteFlowApi],
    ['GET', '/api/flow-runs', 'admin', listFlowRunsApi],
    ['POST', '/api/flow-runs', 'admin', startFlowRunApi],
    ['GET', '/api/flow-runs/:id', 'admin', getFlowRunApi],
    ['POST', '/api/flow-runs/:id/step', 'admin', flowRunActionApi],
    ['POST', '/api/flow-runs/:id/complete', 'admin', flowRunCompleteApi],
    ['POST', '/api/flow-runs/:id/retry', 'admin', flowRunRetryApi],
    ['POST', '/api/flow-runs/:id/cancel', 'admin', flowRunCancelApi],
    ['GET', '/api/projects', 'admin', listProjectsApi],
    ['POST', '/api/projects', 'admin', saveProjectApi],
    ['GET', '/api/projects/:id', 'admin', getProjectApi],
    ['PATCH', '/api/projects/:id', 'admin', updateProjectApi],
    ['POST', '/api/projects/:id/pin', 'admin', pinProjectApi],
    ['POST', '/api/projects/:id/agents', 'admin', projectAgentsApi],
    ['DELETE', '/api/projects/:id', 'admin', deleteProjectApi],
    ['POST', '/api/chat/messages', 'admin', chatSend],
    ['GET', '/api/chat/outbox', 'admin', chatOutbox],
    ['DELETE', '/api/chat/outbox/:id', 'admin', deleteOutboxItem],
    ['POST', '/api/chat/approve', 'admin', chatApprove],
    ['POST', '/api/chat/stop', 'admin', chatStop],
    ['POST', '/api/chat/clear', 'admin', chatClear],
    ['POST', '/api/chat/compact', 'admin', chatCompact],
    ['GET', '/api/goal', 'admin', getGoal],
    ['POST', '/api/goal', 'admin', postGoal],
    ['GET', '/api/plan', 'admin', getPlanMode],
    ['POST', '/api/plan', 'admin', postPlanMode],
    ['GET', '/api/brain', 'admin', brainStatus],
    ['GET', '/api/channels', 'admin', listChannels],
    ['PUT', '/api/channels', 'admin', putChannel],
    ['DELETE', '/api/channels', 'admin', deleteChannel],
    ['POST', '/api/channels/:name/inbound', 'public', channelInbound],
    ['POST', '/api/channels/:name/test', 'admin', testChannel],
    ['POST', '/api/channels/feishu/register', 'admin', feishuRegisterStart],
    ['GET', '/api/channels/feishu/register/:id', 'admin', feishuRegisterStatus],
    ['POST', '/api/channels/qq/register', 'admin', qqRegisterStart],
    ['GET', '/api/channels/qq/register/:id', 'admin', qqRegisterStatus],
    ['GET', '/api/diagnose', 'admin', diagnose],
    ['GET', '/api/diagnose/log', 'admin', diagnoseLog],
    ['POST', '/api/device/exec', 'admin', deviceExec],
    ['GET', '/api/voice/status', 'admin', voiceStatus],
    ['GET', '/api/voice/devices', 'admin', voiceDevices],
    ['POST', '/api/voice/console', 'admin', voiceConsolePresence],
    ['POST', '/api/voice/pcm', 'admin', voicePcmIngest],
    ['POST', '/api/voice/permission', 'admin', voicePermission],
    ['PUT', '/api/voice/config', 'admin', updateVoiceConfig],
    ['POST', '/api/voice/arm', 'admin', armVoice],
    ['POST', '/api/voice/ptt', 'admin', voicePtt],
    ['POST', '/api/voice/interrupt', 'admin', voiceInterrupt],
    ['GET', '/api/voice/engines', 'admin', voiceEngines],
    ['POST', '/api/voice/test', 'admin', voiceTest],
    ['POST', '/api/voice/tts', 'admin', voiceTts],
    ['POST', '/api/voice/spoken', 'admin', voiceSpoken],
    ['GET', '/api/voice/voiceprint', 'admin', voiceprintStatusApi],
    ['POST', '/api/voice/voiceprint/enroll', 'admin', voiceprintEnrollApi],
    ['POST', '/api/voice/voiceprint/disable', 'admin', voiceprintDisableApi],
    ['POST', '/api/voice/voiceprint/verify', 'admin', voiceprintVerifyApi],
    ['GET', '/api/browse/status', 'admin', browseStatus],
    ['POST', '/api/browse/connect', 'admin', browseConnect],
    ['POST', '/api/browse/repair', 'admin', browseRepair],
    ['GET', '/api/builtin-browser/status', 'admin', builtinBrowserStatus],
    ['POST', '/api/builtin-browser/action', 'admin', builtinBrowserAction],
    ['GET', '/api/workspace/tree', 'admin', workspaceTreeApi],
    ['GET', '/api/workspace/diff', 'admin', workspaceDiffApi],
    ['POST', '/api/workspace/git-init', 'admin', workspaceGitInitApi],
    ['GET', '/api/workspace/file', 'admin', workspaceFileApi],
    ['GET', '/api/workers', 'admin', listWorkersApi],
    ['POST', '/api/workers', 'admin', updateWorkerApi],
    ['POST', '/api/workers/install', 'admin', installWorkerApi],
    ['POST', '/api/workers/login', 'admin', loginWorkerApi],
    ['POST', '/api/workers/test', 'admin', testWorkerApi],
    ['POST', '/api/workers/repair', 'admin', repairWorkerApi],
    ['GET', '/api/gateway', 'admin', gatewayStatusApi],
    ['GET', '/api/live', 'admin', liveApi],
    ['GET', '/api/system/metrics', 'admin', systemMetricsApi],
    ['GET', '/api/opencode/status', 'admin', openCodeStatus],
    ['POST', '/api/opencode/enable', 'admin', openCodeEnable],
    ['POST', '/api/opencode/sync', 'admin', openCodeSync],
    ['GET', '/api/models/catalog', 'admin', modelCatalog],
    ['GET', '/api/models/balance', 'admin', modelBalances],
    ['GET', '/api/models/quick', 'admin', quickModels],
    ['POST', '/api/models/default', 'admin', setDefaultModel],
    ['PUT', '/api/models', 'admin', saveModelProvider],
    ['DELETE', '/api/models', 'admin', removeModelProvider],
    ['POST', '/api/models/test', 'admin', testModel],
    ['POST', '/api/models/fetch', 'admin', fetchProviderModels],
    ['POST', '/api/models/chat', 'admin', modelChat],
    ['GET', '/api/blobs/:sha', 'admin', getBlob],
    ['GET', '/api/blob/:sha', 'admin', getBlobBase64],
    ['POST', '/api/blobs', 'admin', putBlob],
    ['GET', '/api/queue', 'admin', listQueue],
    ['DELETE', '/api/queue/:id', 'admin', deleteQueueItem],
    ['POST', '/api/backup', 'admin', createBackup],
    ['POST', '/api/backup/restore', 'admin', restoreBackup],
    ['GET', '/api/backup/settings', 'admin', backupSettings],
    ['PUT', '/api/backup/settings', 'admin', updateBackupSettings],
    ['GET', '/api/events', 'admin', events],
  ];

  // 服务器只负责同步，不再作为 UI 的实时数据源。
  // 本地先读/先写，PeerManager 在后台把增量推到服务器。
  async function handle(req, res, url, rawBody) {
    if (!url.pathname.startsWith('/api/')) return false;

    // 在本机内核自己转发的请求上，actor 头标明真正的发起设备（见 core.localFetch），
    // 这样审计里不会把远端调用记成「本机用户」。
    const actor = auditActor(req);

    // 状态变更接口只接受 JSON。浏览器跨站表单/简单请求无法伪造 application/json
    // （会触发 CORS 预检），可以挡住针对未初始化实例的 CSRF 式接管。
    if (rawBody?.length && shouldRequireJson(req, url)) {
      try {
        assertJsonContentType(req);
      } catch (err) {
        sendJson(res, err.status || 415, {
          ok: false,
          error: { code: err.code || 'unsupported_media_type', message: err.message },
        });
        return true;
      }
    }

    for (const [method, pattern, auth, handler] of routes) {
      if (method !== req.method) continue;
      const params = matchPath(pattern, url.pathname);
      if (!params) continue;
      const startedAt = Date.now();

      try {
        const token = extractToken(req, url);
        if (auth === 'admin') {
          assertInitialized(core);
          if (!core.settings.uiToken || !safeEqual(token, core.settings.uiToken)) {
            throw unauthorized('密码不正确');
          }
        }
        if (auth === 'init' && core.initialized) {
          throw badRequest('这台设备已经属于一个 Harness', 'already_initialized');
        }

        const body = shouldParseBody(req, url) && rawBody?.length ? parseJson(rawBody) : {};
        const result = await handler({ req, res, url, params, body, rawBody, core });
        if (result === HANDLED) return true;
        const status = (result && typeof result === 'object' && 'status' in result) ? result.status : 200;
        const elapsedMs = Date.now() - startedAt;
        if (req.method !== 'GET') {
          const noisy = url.pathname === '/api/voice/console'
            || url.pathname === '/api/voice/pcm'
            || url.pathname === '/api/voice/spoken'
            || url.pathname === '/api/voice/arm'
            || url.pathname === '/api/voice/ptt';
          if (!noisy) {
            core.logger?.info?.('API 变更', { method: req.method, path: url.pathname, status, ms: elapsedMs });
            try {
              core.audit?.append({
                actor,
                action: `api.${req.method.toLowerCase()}`,
                target: url.pathname,
                detail: { status, ms: elapsedMs },
              });
            } catch { /* 审计失败不影响请求 */ }
          }
        } else {
          core.logger?.debug?.('API 请求', { method: req.method, path: url.pathname, status, ms: elapsedMs });
        }
        if (result && typeof result === 'object' && 'status' in result && 'body' in result) {
          sendJson(res, result.status, result.body);
        } else {
          sendJson(res, 200, result ?? { ok: true });
        }
        return true;
      } catch (err) {
        const status = err.status || 500;
        if (!res.headersSent) {
          sendJson(res, status, {
            ok: false,
            error: { code: err.code || 'internal', message: err.message || '内部错误' },
          });
        }
        const detail = { method: req.method, path: url.pathname, status, error: err.message, ms: Date.now() - startedAt };
        if (status >= 500) core.logger?.error?.('API 失败', detail);
        else core.logger?.warn?.('API 请求失败', detail);
        if (req.method !== 'GET' && url.pathname !== '/api/voice/console' && url.pathname !== '/api/voice/pcm') {
          try {
            core.audit?.append({
              actor,
              action: `api.${req.method.toLowerCase()}.failed`,
              target: url.pathname,
              ok: false,
              detail: { status, error: err.message },
            });
          } catch { /* ignore */ }
        }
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
    englishName: 'NutBot',
    version: VERSION,
    initialized: core.initialized,
    uptimeSec: Math.floor(process.uptime()),
    mode: core.mode,
    brainReachable: core.brainReachable,
    server: core.mode === 'client'
      ? {
          url: core.settings?.serverUrl || '',
          connected: Boolean(core.serverLink?.connected),
          lastError: core.serverLink?.lastError || '',
          attempt: Number(core.serverLink?.attempt) || 0,
        }
      : null,
  };
}

function bootstrap({ core, req, url }) {
  if (!core.initialized) {
    // 未初始化时只给引导页最少的信息：版本、地址、附近设备。
    // 不返回数据目录、设备名、Harness 统计。
    return {
      ok: true,
      initialized: false,
      version: VERSION,
      mode: core.mode,
      endpoint: core.endpoint(),
      nearby: core.discovery?.peers() || [],
    };
  }
  const token = extractToken(req, url);
  const authorized = Boolean(core.settings.uiToken) && safeEqual(token, core.settings.uiToken);
  if (!authorized) {
    // 登录前只需要知道“已初始化”和运行模式；人格、身份、设备列表必须登录后看。
    return { ok: true, initialized: true, version: VERSION, mode: core.mode };
  }
  return { ok: true, ...core.snapshot() };
}

function login({ core, body, req }) {
  const ip = requestIp(req);
  const gate = core.rateLimit?.login?.hit(ip);
  if (gate && !gate.ok) throw rateLimited(gate.retryAfterMs);
  const blocked = core.rateLimit?.loginFail?.blocked(ip);
  if (blocked?.blocked) throw rateLimited(blocked.retryAfterMs);
  const token = String(body?.token || '');
  if (!core.initialized || !safeEqual(token, core.settings.uiToken)) {
    core.rateLimit?.loginFail?.fail(ip);
    throw unauthorized('密码不正确');
  }
  core.rateLimit?.loginFail?.clear(ip);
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
    joinPassword: body?.joinPassword,
    allowOpenJoin: body?.allowOpenJoin === true,
  });
  return { ok: true, ...snapshot, uiToken: core.settings.uiToken };
}

/** 首次引导：还没初始化时也能查目录、测 Key。 */
/** 探测本机 Ollama / LM Studio，让用户不填云 Key 也能先跑起来。 */
async function localModels() {
  const probe = async (url, kind) => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1200) });
      if (!response.ok) return { available: false, kind, models: [] };
      const data = await response.json();
      const models = kind === 'ollama'
        ? (data.models || []).map((item) => ({ id: item.name, name: item.name }))
        : (data.data || []).map((item) => ({ id: item.id, name: item.id }));
      return { available: true, kind, models: models.slice(0, 80) };
    } catch {
      return { available: false, kind, models: [] };
    }
  };
  const [ollama, lmstudio] = await Promise.all([
    probe('http://127.0.0.1:11434/api/tags', 'ollama'),
    probe('http://127.0.0.1:1234/v1/models', 'lmstudio'),
  ]);
  return {
    ok: true,
    providers: [
      { ...ollama, id: 'local_ollama', name: 'Ollama', baseURL: 'http://127.0.0.1:11434/v1', kind: 'openai', costHint: '本地' },
      { ...lmstudio, id: 'local_lmstudio', name: 'LM Studio', baseURL: 'http://127.0.0.1:1234/v1', kind: 'openai', costHint: '本地' },
    ].filter((item) => item.available || item.models.length),
  };
}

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
        ...providerMeta(provider),
      },
    };
  }
  const query = String(url.searchParams.get('q') || '').trim().toLowerCase();
  // 目录有 300+ 供应商：列表接口不能截断（之前 limit 300 会把 openai/anthropic 截掉，搜 gpt 搜不到）。
  const limit = Math.min(1000, Number(url.searchParams.get('limit')) || (query ? 60 : 200));
  const merged = mergeProviders(catalog, { providers: {} });
  const aliases = {
    gpt: ['openai', 'gpt'],
    chatgpt: ['openai', 'gpt'],
    千问: ['qwen', 'alibaba'],
    通义: ['qwen', 'alibaba'],
    文心: ['ernie', 'baidu'],
    豆包: ['doubao', 'volcengine'],
    智谱: ['zhipu', 'glm'],
    月之暗面: ['moonshot', 'kimi'],
    混元: ['hunyuan', 'tencent'],
  };
  const terms = query ? [query, ...(aliases[query] || [])] : [];
  const hits = (provider, term) =>
    provider.id.toLowerCase().includes(term)
    || provider.name.toLowerCase().includes(term)
    || (provider.models || []).some((model) => String(model.id || '').toLowerCase().includes(term) || String(model.name || '').toLowerCase().includes(term));
  const providers = query
    ? merged.filter(
        (provider) => terms.some((term) => hits(provider, term)),
      ).map((provider) => {
        // 搜索时把「官方供应商 / 推荐供应商」排前面：搜 gpt 先看到 OpenAI，而不是一堆中转站。
        const id = provider.id.toLowerCase();
        const name = provider.name.toLowerCase();
        let rank = 3;
        if (id === query) rank = 0;
        else if (terms.some((term) => id === term)) rank = 1;
        else if (terms.some((term) => id.startsWith(term) || name.startsWith(term))) rank = 2;
        else if (provider.recommended) rank = 2.5;
        if (POPULAR_PROVIDERS.includes(provider.id)) rank = Math.min(rank, 2);
        return { provider, rank };
      }).sort((a, b) => a.rank - b.rank).map((item) => item.provider)
    : [
        ...POPULAR_PROVIDERS.map((id) => merged.find((provider) => provider.id === id)).filter(Boolean),
        ...merged.filter((provider) => !POPULAR_PROVIDERS.includes(provider.id)),
      ];
  return {
    ok: true,
    total: providers.length,
    // 推荐 / 成本档位 / Key 链接来自内置静态表（PROVIDER_META），不是实时数据；模型列表来自目录。
    metaSource: 'bundled-static',
    catalogUpdatedAt: catalog.updatedAt || '',
    catalogSource: catalog.source || '',
    providers: providers.slice(0, limit).map((provider) => ({
      id: provider.id,
      name: provider.name,
      kind: providerKind(provider),
      modelCount: (provider.models || []).length,
      ...providerMeta(provider),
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

async function joinServerHandler({ core, body }) {
  const serverUrl = String(body?.serverUrl || body?.endpoint || '').trim();
  const password = String(body?.password || '');
  if (!serverUrl) throw badRequest('请填写服务器地址');
  if (!password) throw badRequest('请填写密码');
  const snapshot = await core.joinServer({ serverUrl, password, deviceName: body?.deviceName });
  return { ok: true, ...snapshot, uiToken: core.settings.uiToken };
}

/** 加入前只验证密码；不写配置、不登记设备。 */
async function checkJoinHandler({ core, body }) {
  const serverUrl = String(body?.serverUrl || body?.endpoint || '').trim();
  const password = String(body?.password || '');
  if (!serverUrl) throw badRequest('请填写服务器地址');
  if (!password) throw badRequest('请填写密码');
  return {
    ok: true,
    ...(await core.checkJoinPassword({ serverUrl, password, deviceName: body?.deviceName })),
  };
}

/** 本机已有数据时加入服务器：先把本地状态推上去，再写 client 配置。 */
async function mergeServerHandler({ core, body }) {
  assertInitialized(core);
  const result = await core.mergeIntoServer({
    serverUrl: String(body?.serverUrl || '').trim(),
    password: String(body?.password || ''),
  });
  return { ok: true, ...result };
}

/** 客户端脱离服务器，变成局域网主机（重启后生效）。 */
async function detachServerHandler({ core, body }) {
  assertInitialized(core);
  const result = await core.detachToPeer({ password: String(body?.password || '') });
  core.audit.append({ actor: 'local', action: 'server.detach', target: core.deviceId });
  return { ok: true, ...result };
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
      keyEpoch: Number(core.settings.keyEpoch) || 1,
      joinEnabled: Boolean(core.settings.joinSalt && core.settings.joinKey),
    },
    identity: core.state.identity(),
    proactive: core.state.proactive(),
    device: { ...core.settings.device, endpoint: core.endpoint() },
  };
}

/** 轮换共享密钥：移除设备或怀疑密钥泄漏后调用。 */
async function rotateHarnessKey({ core, body }) {
  assertInitialized(core);
  const result = await core.rotateKey({ skipPush: Boolean(body?.skipPush) });
  return { ok: true, ...result };
}

async function rotateDeviceKeyHandler({ core }) {
  assertInitialized(core);
  const result = await core.rotateDeviceKeyAction();
  return { ok: true, ...result };
}

/** 设置/重置集群加入密码（用于局域网自动发现后加入，也兼容服务器模式）。 */
function setJoinPasswordHandler({ core, body }) {
  assertInitialized(core);
  if (core.mode === 'client') throw badRequest('客户端模式由服务器管理加入密码');
  const password = String(body?.password || '');
  const result = core.setJoinPassword(password, { reset: Boolean(body?.reset) });
  core.audit?.append?.({ actor: 'local', action: 'security.join-password', target: 'join', ok: true });
  return { ok: true, ...result, joinEnabled: true };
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
    for (const key of ['name', 'tone', 'warmth', 'boundaries', 'systemPrompt']) {
      if (body.persona[key] === undefined) continue;
      patch[key] = key === 'systemPrompt'
        ? String(body.persona[key]).slice(0, 1000)
        : String(body.persona[key]).slice(0, 4000);
    }
    if (patch.warmth && !['warm', 'neutral', 'professional'].includes(patch.warmth)) {
      delete patch.warmth;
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

/** 每台设备自己的配置：主题、OpenCode 状态、本机路径。 */
function localConfig(core) {
  const storedWorkspace = String(core.state.get('config/workspace', '') || '').trim();
  const workspaceDefault = join(core.appDir || process.cwd(), 'work');
  return {
    workspace: storedWorkspace,
    workspaceDefault,
    workspaceIsDefault: !storedWorkspace,
    ui: {
      theme: normalizeThemeId(String(core.state.get('ui/theme', '') || '')),
      notify: core.state.get('ui/notify', true) !== false,
      goPlan: ['go', 'go-plus', 'go-teams'].includes(core.state.get('ui/goPlan', 'go'))
        ? core.state.get('ui/goPlan', 'go')
        : 'go',
    },
    opencode: core.opencode?.status?.() || { installed: false, binary: '', version: '', active: 0 },
    executors: ['shell', 'agent', 'noop'],
    sync: { intervalSec: core.peers?.syncConfig.intervalSec || 12 },
    local: {
      home: core.home,
      appDir: core.appDir || process.cwd(),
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

/** 所有设备共享的配置：助理人格、策略、工作区、主动聊天。 */
function sharedConfig(core) {
  return {
    policy: core.state.policy(),
    agent: core.state.agentConfig(),
    identity: core.state.identity(),
    proactive: core.state.proactive(),
    briefs: core.state.briefs(),
    balance: core.state.balanceConfig(),
    eventRules: core.state.eventRules(),
    autoApprove: core.state.get('config/autoApprove', false) === true,
    balanceNotify: core.state.get('config/balanceNotify', true) !== false,
    workerConfig: core.state.workerConfig(),
    gateway: core.gateway?.status?.() || null,
  };
}

async function getConfig({ core }) {
  assertInitialized(core);
  return { ok: true, ...sharedConfig(core), ...localConfig(core) };
}

function applySharedConfig(core, body) {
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
  if (body?.workspace !== undefined) {
    core.state.set('config/workspace', String(body.workspace || '').trim().slice(0, 400));
  }
  if (body?.autoApprove !== undefined) {
    core.state.set('config/autoApprove', Boolean(body.autoApprove));
  }
  if (body?.balanceNotify !== undefined) {
    core.state.set('config/balanceNotify', Boolean(body.balanceNotify));
  }
  if (body?.proactive && typeof body.proactive === 'object') {
    core.state.updateProactive(body.proactive);
  }
  if (body?.briefs && typeof body.briefs === 'object') {
    core.state.updateBriefs(body.briefs);
    core.syncBriefSchedules?.();
  }
  if (body?.balance && typeof body.balance === 'object') {
    core.state.updateBalanceConfig(body.balance);
  }
  if (body?.eventRules !== undefined) {
    if (!Array.isArray(body.eventRules)) throw badRequest('eventRules 必须是数组');
    const current = new Map(core.state.eventRules().map((rule) => [rule.id, rule]));
    for (const [id, rule] of current) {
      if (!body.eventRules.some((item) => item?.id === id)) core.state.removeEventRule(id);
    }
    for (const rule of body.eventRules.slice(0, 100)) {
      core.state.upsertEventRule(rule);
    }
  }
}

async function updateConfig({ core, body }) {
  assertInitialized(core);
  const input = body || {};
  if (input.ui && typeof input.ui === 'object') {
    if (input.ui.theme !== undefined) {
      const theme = String(input.ui.theme || '');
      // 只剩两套新版主题（琥珀显像管 / 北欧冷雾）。
      // 老版本存过的 id 写进来直接归一化，升级后不留老页面。
      const next = THEME_IDS.includes(theme) ? theme : (LEGACY_THEME_IDS[theme] || '');
      if (theme && !next) {
        throw badRequest('主题只能是 amber / frost');
      }
      core.state.set('ui/theme', next || null);
    }
    if (input.ui.notify !== undefined) {
      core.state.set('ui/notify', Boolean(input.ui.notify));
    }
    if (input.ui.goPlan !== undefined) {
      const plan = String(input.ui.goPlan || 'go');
      if (!['go', 'go-plus', 'go-teams'].includes(plan)) throw badRequest('Go 套餐只能是 go / go-plus / go-teams');
      core.state.set('ui/goPlan', plan);
    }
  }

  applySharedConfig(core, input);
  core.kick();
  return { ok: true, ...sharedConfig(core), ...localConfig(core) };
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

/* ------------------------------- 设备权限角色 ------------------------------- */

function listDeviceRolesApi({ core }) {
  assertInitialized(core);
  return { ok: true, roles: listRoles(core), options: DEVICE_ROLES.map((role) => ({ role, label: roleLabel(role) })) };
}

function setDeviceRoleApi({ core, body }) {
  assertInitialized(core);
  const deviceId = String(body?.deviceId || body?.id || '').trim();
  if (!deviceId) throw badRequest('缺少 deviceId');
  const role = setRole(core, deviceId, normalizeRole(body?.role), 'local');
  return { ok: true, deviceId, role, roleLabel: roleLabel(role) };
}

function listNearby({ core }) {
  assertInitialized(core);
  return { ok: true, devices: core.discovery?.peers() || [] };
}

/** 目录选择器：只列目录，不读文件；给任务工作区用。 */
function listDirs({ core, url }) {
  assertInitialized(core);
  const home = core.home || process.cwd();
  const workDefault = join(core.appDir || process.cwd(), 'work');
  const raw = String(url.searchParams.get('path') || '').trim();
  let target = raw ? resolve(raw) : (existsSync(workDefault) ? resolve(workDefault) : resolve(home));
  try {
    if (!statSync(target).isDirectory()) target = dirname(target);
  } catch {
    target = resolve(home);
  }
  let entries = [];
  try {
    entries = readdirSync(target, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => ({ name: entry.name, path: join(target, entry.name) }))
      .sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
      .slice(0, 300);
  } catch (err) {
    throw badRequest(`读取目录失败：${err.message}`);
  }
  const parent = dirname(target);
  return {
    ok: true,
    path: target,
    parent: parent === target ? '' : parent,
    dirs: entries,
  };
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
  if (params.id === core.deviceId) {
    if (body?.name !== undefined) core.settings.device.name = patch.name;
    saveLocalSettings(core.settings, { home: core.home });
  }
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

/* ------------------------------- 任务 ------------------------------- */

async function listTasks({ core, url }) {
  assertInitialized(core);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 30, 1), 100);
  const query = url.searchParams.get('status') ? `&status=${url.searchParams.get('status')}` : '';
  // 服务器广播时会带 local=1：只要本机任务，避免「客户端 → 服务器 → 客户端」的递归。
  const localOnly = url.searchParams.get('local') === '1';

  // 本地优先：任务列表直接读本机记录，后台同步负责把服务器/其他设备的任务合并进来。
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
  const payload = {
    executor: body?.executor,
    command: body?.command,
    prompt: body?.prompt,
    cwd: body?.cwd,
    timeoutSec: body?.timeoutSec,
    skill: body?.skill,
    title: body?.title,
  };
  try {
    const response = await remoteCall(core, deviceId, 'POST', '/api/tasks', payload);
    return { ok: response?.task?.status !== 'rejected', task: { ...response.task, remote: true } };
  } catch (err) {
    // 目标设备离线：排进服务器队列，上线后自动下发（比直接报错好用）。
    const queueable = err?.code === 'device_offline' && core.mode === 'server' && core.queue;
    if (!queueable) throw err;
    const device = core.state.device(deviceId) || {};
    const item = core.enqueueTask({
      target: deviceId,
      targetName: device.name || body?.deviceName || '',
      body: payload,
      title: body?.title || body?.command || body?.prompt || '离线任务',
    });
    return {
      ok: true,
      queued: true,
      task: {
        id: item.id,
        title: item.title,
        status: 'queued',
        executor: payload.executor || 'shell',
        deviceId,
        deviceName: device.name || deviceId,
        createdAt: item.createdAt,
        queued: true,
      },
    };
  }
}

/** 服务器上排队的离线任务。 */
function listQueue({ core }) {
  assertInitialized(core);
  return { ok: true, items: core.queue ? core.queue.list() : [] };
}

function deleteQueueItem({ core, params }) {
  assertInitialized(core);
  const removed = core.queue ? core.queue.remove(params.id) : false;
  if (!removed) throw notFound('这条排队任务不存在');
  return { ok: true, removed: true };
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

async function rejectTask({ core, params, body, url }) {
  assertInitialized(core);
  const deviceId = url.searchParams.get('deviceId');
  if (deviceId && deviceId !== core.deviceId) {
    const response = await remoteCall(core, deviceId, 'POST', `/api/tasks/${encodeURIComponent(params.id)}/reject`, {
      reason: body?.reason,
    });
    return { ok: true, task: response.task };
  }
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
  if (key) {
    // config/models 在磁盘上是密文；对外仍按“已脱敏的模型配置”展示。
    const raw = core.memory.get(key);
    const entry = key === 'config/models' && raw
      ? { ...raw, value: core.state.models() }
      : raw;
    return { ok: true, entry: sanitizeMemoryEntry(entry), stats: core.memory.stats() };
  }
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
  const resolve = (entry) => (entry.key === 'config/models' ? { ...entry, value: core.state.models() } : entry);
  return { ok: true, items: items.slice(0, limit).map(resolve).map(sanitizeMemoryEntry), stats: core.memory.stats() };
}

function writeMemory({ core, body }) {
  assertInitialized(core);
  const op = core.memory.write({ key: body?.key, value: body?.value, kind: body?.kind || 'mem.set', tags: body?.tags });
  core.audit.append({ actor: 'local', action: 'memory.write', target: body?.key, detail: { seq: op.seq } });
  core.kick();
  const entry = body?.key === 'config/models'
    ? { ...core.memory.get(body.key), value: core.state.models() }
    : core.memory.get(body?.key);
  return { ok: true, op: { seq: op.seq, key: op.key, hlc: op.hlc }, entry };
}

/** 用户级写入：一句话 → 结构化事实，不需要知道内部 key。 */
function rememberMemory({ core, body }) {
  assertInitialized(core);
  const text = String(body?.text || '').trim();
  if (!text) throw badRequest('说一句要记住的话');
  if (text.length > 300) throw badRequest('一次最多记 300 字');
  const { key, value } = buildManualFact(text);
  value.rememberedOn = core.memory.localDay();
  const op = core.memory.write({ key, value, kind: 'mem.set', tags: ['manual'] });
  core.audit.append({ actor: 'local', action: 'memory.remember', target: key, detail: { seq: op.seq } });
  core.kick();
  return { ok: true, key, fact: value };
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

/** 调试用：看「这句话会召回哪些记忆」。 */
function memoryRecall({ core, url }) {
  assertInitialized(core);
  const q = url.searchParams.get('q') || '';
  const maxChars = Math.min(Math.max(Number(url.searchParams.get('maxChars')) || 1500, 200), 8000);
  return { ok: true, query: q, recall: core.memory.recall(q, { maxChars }) };
}

function listSyncConflicts({ core, url }) {
  assertInitialized(core);
  const limit = Number(url.searchParams.get('limit')) || 50;
  return { ok: true, conflicts: core.memory.listConflicts(limit) };
}

function clearSyncConflicts({ core }) {
  assertInitialized(core);
  return { ok: true, cleared: core.memory.clearConflicts() };
}

function memoryTidyReport({ core }) {
  assertInitialized(core);
  const entry = core.memory.get('memory/tidy/last');
  return { ok: true, last: entry?.value || null };
}

function runMemoryTidy({ core }) {
  assertInitialized(core);
  const report = core.memory.tidy();
  core.audit.append({
    actor: 'local',
    action: 'memory.tidy',
    target: 'fact/*',
    detail: { archived: report.archived, duplicates: report.duplicates, stale: report.stale },
  });
  core.kick();
  return { ok: true, report };
}

/** 今天记住了什么（只看当前有效的事实，按记忆日期过滤）。 */
function memoryToday({ core, url }) {
  assertInitialized(core);
  const day = String(url?.searchParams?.get?.('day') || '') || core.memory.localDay?.() || '';
  return {
    ok: true,
    day,
    items: core.memory.todayRemembered?.(day, 500) || [],
  };
}

function memoryUndo({ core, body }) {
  assertInitialized(core);
  const result = core.memory.undoRemembered?.(String(body?.day || ''));
  core.audit.append({ actor: 'local', action: 'memory.undo', target: `day:${result?.day || ''}`, detail: { undone: result?.undone || 0 } });
  core.kick();
  return { ok: true, ...result, message: `已撤销 ${result?.undone || 0} 条` };
}

function memoryRestore({ core, body }) {
  assertInitialized(core);
  const result = core.memory.restoreUndo?.(String(body?.day || ''));
  core.audit.append({ actor: 'local', action: 'memory.restore', target: `day:${result?.day || ''}`, detail: { restored: result?.restored || 0 } });
  core.kick();
  return { ok: true, ...result, message: `已恢复 ${result?.restored || 0} 条` };
}

function memoryEpisodes({ core, url }) {
  assertInitialized(core);
  const limit = Math.min(100, Math.max(1, Number(url?.searchParams?.get?.('limit')) || 20));
  // 事件摘要也按天过滤（可选）。
  const day = String(url?.searchParams?.get?.('day') || '');
  let episodes = core.memory.episodes?.(limit) || [];
  if (day) episodes = episodes.filter((item) => item.day === day);
  return { ok: true, episodes };
}

/** 诊断：一句话说清「现在是什么状态、哪里坏了」。 */
async function diagnose({ core }) {
  assertInitialized(core);
  const memory = core.memory.stats();
  const models = core.state.models();
  const cluster = await core.cluster().catch(() => ({ devices: [] }));
  const devices = cluster.devices || [];
  const online = devices.filter((device) => device.online !== false).length;
  const logFile = logFilePath();
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const checks = [
    { name: 'Node 版本', ok: nodeMajor >= 20, detail: process.version },
    {
      name: '记忆链完整',
      ok: memory.chainOk !== false,
      detail: `${memory.keys} 个 key · seq ${memory.latestSeq}${memory.chainOk === false ? '（哈希链断裂）' : ''}`,
    },
    {
      name: '模型配置',
      // 没配模型只是「还没开始用」，不算故障；配错了才是错误。
      ok: true,
      warn: !(models.default?.provider && models.default?.model),
      detail: models.default ? `${models.default.provider} / ${models.default.model}` : '还没有配置模型（去「模型」页添加）',
    },
    { name: '设备', ok: true, detail: `${online}/${devices.length} 在线（本机 ${core.settings.device.name}）` },
    { name: '日志文件', ok: Boolean(logFile), detail: logFile || '未启用（N0TS_LOG_FILE=0）' },
    ...(() => {
      try {
        const audit = core.audit?.verifyChain?.();
        return [{
          name: '审计链完整',
          ok: audit ? audit.ok : true,
          detail: audit ? (audit.ok ? `${audit.checked} 条记录` : `第 ${audit.brokenAt + 1} 条：${audit.reason}`) : '未启用',
        }];
      } catch (err) {
        return [{ name: '审计链完整', ok: false, detail: err.message }];
      }
    })(),
  ];
  return {
    ok: checks.every((item) => item.ok),
    checks,
    info: {
      version: VERSION,
      mode: core.mode,
      home: core.home,
      port: core.port,
      platform: process.platform,
      node: process.version,
      deviceId: core.deviceId,
      deviceName: core.settings.device.name,
      harnessId: core.settings.harnessId,
      logFile,
      memoryKeys: memory.keys,
      memorySeq: memory.latestSeq,
      chainOk: memory.chainOk !== false,
      brain: core.brain,
      brainReachable: core.brainReachable,
      lastTidyAt: core.memory.lastTidyAt?.() || 0,
      uptimeSec: Math.round(process.uptime()),
      at: new Date().toISOString(),
    },
  };
}

/** 最近日志（默认 200 行），自动打码 uiToken。 */
function diagnoseLog({ core, url }) {
  assertInitialized(core);
  const file = logFilePath();
  const limit = Math.min(Math.max(Number(url.searchParams.get('lines')) || 200, 1), 2000);
  if (!file || !existsSync(file)) return { ok: true, file: file || '', lines: [] };
  const secret = core.settings?.uiToken || '';
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .slice(-limit)
    .map((line) => (secret ? line.split(secret).join('«uiToken»') : line));
  return { ok: true, file, lines };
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

/** 兼容 Agent Skills / SKILL.md：YAML frontmatter + Markdown 正文。 */
export function splitSkillMarkdown(content) {
  const raw = String(content || '').replace(/\r\n/g, '\n');
  if (!raw.startsWith('---\n')) {
    return { meta: {}, body: raw.trim(), hasFrontmatter: false };
  }
  const end = raw.indexOf('\n---', 4);
  if (end < 0) return { meta: {}, body: raw.trim(), hasFrontmatter: false };
  const head = raw.slice(4, end).split('\n');
  const meta = {};
  let currentKey = '';
  for (const line of head) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const match = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (match) {
      currentKey = match[1];
      let value = match[2].trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (value.startsWith('[') || value.startsWith('{')) {
        try {
          meta[currentKey] = JSON.parse(value.replace(/'/g, '"'));
        } catch {
          meta[currentKey] = value;
        }
      } else {
        meta[currentKey] = value;
      }
    } else if (currentKey && /^\s+/.test(line)) {
      // 缩进子项：保留成数组/字符串，足够覆盖 metadata 里的简单字段。
      const item = line.trim().replace(/^-\s*/, '');
      if (Array.isArray(meta[currentKey])) meta[currentKey].push(item);
      else if (meta[currentKey]) meta[currentKey] = `${meta[currentKey]}\n${item}`;
      else meta[currentKey] = item;
    }
  }
  return { meta, body: raw.slice(end + 4).trim(), hasFrontmatter: true };
}

function normalizeSkillName(value, fallback = '') {
  const source = String(value || fallback || '').trim().toLowerCase();
  const name = source.replace(/\s+/g, '-').replace(/[^a-z0-9._-]/g, '').replace(/^-+|-+$/g, '').slice(0, 64);
  if (!name) throw badRequest('技能需要 name，且只能包含字母、数字、. _ -');
  return name;
}

function importSkill({ core, body }) {
  assertInitialized(core);
  const content = String(body?.content || '').slice(0, 200_000);
  if (!content.trim()) throw badRequest('SKILL.md 内容不能为空');
  const { meta, body: markdown } = splitSkillMarkdown(content);
  const name = normalizeSkillName(body?.name || meta.name || meta.slug, 'imported-skill');
  const description = String(meta.description || body?.description || '').slice(0, 400);
  const allowedTools = Array.isArray(meta['allowed-tools'])
    ? meta['allowed-tools']
    : (typeof meta['allowed-tools'] === 'string'
      ? meta['allowed-tools'].split(',').map((item) => item.trim()).filter(Boolean)
      : []);
  const skill = core.state.upsertSkill({
    name,
    description,
    body: markdown,
    executor: 'agent',
    format: 'skill-md',
    license: meta.license || '',
    allowedTools,
    metadata: meta.metadata && typeof meta.metadata === 'object' ? meta.metadata : {},
    importedAt: new Date().toISOString(),
  });
  core.audit.append({ actor: 'local', action: 'skill.import', target: name });
  core.kick();
  return { ok: true, skill, parsed: { name, description, allowedTools, hasFrontmatter: Boolean(meta.name) } };
}

function exportSkill({ core, params }) {
  assertInitialized(core);
  const skill = core.state.skill(params.name);
  if (!skill) throw notFound(`技能不存在：${params.name}`);
  const quote = (value) => JSON.stringify(String(value || ''));
  const lines = ['---', `name: ${quote(skill.name)}`];
  if (skill.description) lines.push(`description: ${quote(skill.description)}`);
  if (skill.license) lines.push(`license: ${quote(skill.license)}`);
  if (Array.isArray(skill.allowedTools) && skill.allowedTools.length) {
    lines.push(`allowed-tools: ${JSON.stringify(skill.allowedTools)}`);
  }
  if (skill.metadata && Object.keys(skill.metadata).length) {
    lines.push(`metadata: ${JSON.stringify(skill.metadata)}`);
  }
  lines.push('---', '', String(skill.body || ''));
  const content = `${lines.join('\n').replace(/\n{3,}$/g, '\n')}\n`;
  return { ok: true, name: skill.name, content };
}

/* ------------------------------- 定时 ------------------------------- */

function listSchedules({ core }) {
  assertInitialized(core);
  return { ok: true, schedules: core.scheduler.list() };
}

function createSchedule({ core, body }) {
  assertInitialized(core);
  if (body?.executor === 'flow' && !core.flows?.resolveFlow(body?.flowId)) {
    throw badRequest(`流程不存在：${body?.flowId || ''}`);
  }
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
  const status = core.mcp?.status?.() || { servers: [] };
  const byName = new Map((status.servers || []).map((server) => [server.name, server]));
  const servers = core.state.mcpServers().map((server) => ({
    ...server,
    connected: Boolean(byName.get(server.name)?.connected),
    tools: Number(byName.get(server.name)?.tools) || 0,
  }));
  return { ok: true, servers };
}

function putMcp({ core, body }) {
  assertInitialized(core);
  const server = core.state.upsertMcp(body || {});
  core.audit.append({ actor: 'local', action: 'mcp.write', target: server.name });
  core.kick();
  // 配置变了就重连，不用重启进程
  void core.mcp?.reload?.().catch(() => {});
  return { ok: true, server };
}

function deleteMcp({ core, url }) {
  assertInitialized(core);
  const name = url.searchParams.get('name');
  if (!name) throw badRequest('缺少 name');
  core.state.removeMcp(name);
  core.kick();
  void core.mcp?.reload?.().catch(() => {});
  return { ok: true };
}

function exportMcp({ core }) {
  assertInitialized(core);
  return { ok: true, ...core.state.mcpClientConfig() };
}

/** 本机已连接的 MCP 工具（远程设备通过 /peer/rpc 来发现）。 */
function mcpTools({ core }) {
  assertInitialized(core);
  return { ok: true, tools: core.mcp?.entriesView?.() || [] };
}

/** 本机执行一次 MCP 工具调用（远程大脑代理过来）。 */
async function mcpCall({ core, body }) {
  assertInitialized(core);
  const server = String(body?.server || '');
  const tool = String(body?.tool || '');
  if (!server || !tool) throw badRequest('缺少 server 或 tool');
  const result = await core.mcp.call(server, tool, body?.args || {});
  return { ok: true, result };
}

/* ------------------------------- 对话 ------------------------------- */

/**
 * 客户端模式下，对话回合在服务器（大脑）上跑。
 * 这里把请求原样转发过去，本机只负责界面与设备执行。
 */
function chatMessages({ core, url }) {
  assertInitialized(core);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 80, 1), 200);
  const before = url.searchParams.get('before') || '';
  const sid = url.searchParams.get('sid') || 'main';
  if (sid !== 'main' && !core.sessions.get(sid)) throw notFound('会话不存在');
  const chat = core.sessions.chat(sid);
  const data = chat.messages(limit, { before, visibleOnly: true, beforeId: url.searchParams.get('beforeId') || '' });
  const todos = url.searchParams.get('todos') === '1'
    ? (core.state.get(`chat/todo/${sid}`, []) || [])
    : undefined;
  return { ok: true, sessionId: sid, ...data, running: Boolean(chat.active), runId: chat.active?.runId || '', ...(todos ? { todos } : {}) };
}

/** 清空界面上的对话；记忆、审计和 op log 都保留。 */
function getGoal({ core }) {
  assertInitialized(core);
  return { ok: true, goal: readGoal(core) };
}

function postGoal({ core, body }) {
  assertInitialized(core);
  const action = String(body?.action || 'create');
  if (action === 'create') {
    const goal = createGoal(core, { objective: body?.objective, maxRounds: body?.maxRounds });
    // 建完目标立刻开跑第一轮，不然它只是躺着。
    const started = core.chat?.startGoalRound?.() ?? false;
    return { ok: true, goal, started };
  }
  if (action === 'clear') return { ok: true, goal: clearGoal(core) };
  if (action === 'edit') return { ok: true, goal: editGoal(core, body || {}) };
  if (['active', 'paused', 'complete', 'blocked'].includes(action)) {
    const goal = setGoalStatus(core, action, body?.note);
    // 从暂停恢复时继续推进。
    const started = action === 'active' ? (core.chat?.startGoalRound?.() ?? false) : false;
    return { ok: true, goal, started };
  }
  throw badRequest(`不支持的操作：${action}`);
}

function getPlanMode({ core }) {
  assertInitialized(core);
  return { ok: true, planMode: Boolean(core.state.get('chat/planMode', false)) };
}

function postPlanMode({ core, body }) {
  assertInitialized(core);
  const on = Boolean(body?.planMode);
  core.state.set('chat/planMode', on);
  core.kick();
  return { ok: true, planMode: on };
}

async function chatCompact({ core }) {
  assertInitialized(core);
  const result = await core.chat.compactNow();
  core.audit.append({ actor: 'local', action: 'chat.compact', target: String(result.covered) });
  return { ok: true, ...result };
}

function chatClear({ core, body }) {
  assertInitialized(core);
  const sid = String(body?.sid || 'main');
  const marker = core.sessions.chat(sid).clear();
  core.audit.append({ actor: 'local', action: 'chat.clear', target: `${sid}:${marker.clearedAt}` });
  return { ok: true, sessionId: sid, ...marker };
}

/**
 * 手机该连哪个地址：本机/局域网用当前地址；如果这台是客户端、或者配了公网地址，
 * 就给服务器地址——手机填这个就能连上「同一个大脑」。
 */
function phoneConnect({ core }) {
  assertInitialized(core);
  const lan = String(core.endpoint?.() || '').replace(/\/+$/, '');
  const server = core.mode === 'client'
    ? ''
    : String(core.settings.publicUrl || '').replace(/\/+$/, '');
  return {
    ok: true,
    mode: server ? 'server' : 'local',
    address: server || lan,
    lan,
    server: server || '',
  };
}

async function phoneStatus({ core }) {
  assertInitialized(core);
  const status = core.phone.status();
  const { phones, devices } = await core.phone.listPhones();
  return { ok: true, ...status, phones, devices, policy: phonePolicy(core) };
}

/** 手机操作策略：是否允许助理直接动手（默认每次问）。 */
function phonePolicy(core) {
  const config = core.state.get('config/phone', null) || {};
  return {
    autoApprove: Boolean(config.autoApprove),
    allow: Array.isArray(config.allow) ? config.allow : [],
    deny: Array.isArray(config.deny) ? config.deny : [],
  };
}

function phonePolicyUpdate({ core, body }) {
  assertInitialized(core);
  const current = core.state.get('config/phone', {}) || {};
  const next = { ...current };
  if (body?.autoApprove !== undefined) next.autoApprove = Boolean(body.autoApprove);
  if (Array.isArray(body?.allow)) next.allow = body.allow.map(String).map((item) => item.trim()).filter(Boolean).slice(0, 50);
  if (Array.isArray(body?.deny)) next.deny = body.deny.map(String).map((item) => item.trim()).filter(Boolean).slice(0, 50);
  core.state.set('config/phone', next);
  core.kick?.();
  return { ok: true, policy: phonePolicy(core) };
}

function phonePairStart({ core }) {
  assertInitialized(core);
  const server = String(core.endpoint?.() || '').replace(/\/+$/, '');
  // 只给手机本地内核自配对用；界面上没有二维码/配对码入口。
  return { ok: true, ...core.phone.startPairing({ server }) };
}

/**
 * 手机渠道：手机里发的一句话，仍然在这台电脑上执行，回复直接返回给手机。
 * 和 QQ / 微信渠道走同一个 dispatch，所以人格、记忆、工具完全一致。
 */
async function phoneInbound({ core, body }) {
  assertInitialized(core);
  const phone = core.phone.assertPhone(body?.phoneId, body?.token);
  const text = String(body?.text || '').trim();
  if (!text) throw badRequest('消息不能为空');
  core.phone.touch(phone);
  const reply = await core.channels.dispatch({
    channel: 'phone',
    senderId: phone.id,
    senderName: phone.name,
    sessionId: phone.id,
    text,
  });
  return { ok: true, reply: reply?.text || '', timedOut: Boolean(reply?.timedOut) };
}

function phoneForget({ core, params }) {
  assertInitialized(core);
  return { ok: true, ...core.phone.forget(params.id) };
}

/** 调试/自动化用：直接让手机执行一个动作（和助理的工具同一条通道）。 */
async function phoneExec({ core, body }) {
  assertInitialized(core);
  const action = String(body?.action || '');
  const options = { timeoutMs: body?.timeoutMs };
  // 指定 dev:<id> 时走集群里的手机 App；指定 phone_<id> 时走本机配对的长轮询。
  if (body?.phoneId) options.phoneId = String(body.phoneId);
  const result = await core.phone.call(action, body?.args || {}, options);
  return { ok: true, ...result };
}

/**
 * 手机端面板：只读/低风险的少量能力，用手机令牌鉴权。
 * 这样单机模式不必开放整个管理 API，手机也能看模型、设备、改策略。
 */
async function phonePanel({ core, body }) {
  assertInitialized(core);
  const phone = core.phone.assertPhone(body?.phoneId, body?.token);
  core.phone.touch(phone);
  const action = String(body?.action || 'overview');

  if (action === 'overview') {
    const models = core.state.models();
    const cluster = await core.cluster();
    return {
      ok: true,
      harness: {
        name: core.state.profile().name,
        mode: core.mode,
        endpoint: core.endpoint(),
        version: VERSION,
      },
      phone: { id: phone.id, name: phone.name, model: phone.model },
      model: models.default || null,
      phones: core.phone.status().phones,
      devices: (cluster.devices || [])
        // 服务器所在电脑上的客户端实例和服务器是同一台机器，手机上只留服务器。
        .filter((device) => device.endpoint)
        .map((device) => ({
          id: device.id,
          name: device.name,
          platform: device.platform || 'unknown',
          endpoint: device.endpoint || '',
          online: Boolean(device.online),
          role: device.role,
          self: device.id === core.deviceId,
        })),
      policy: phonePolicy(core),
    };
  }

  if (action === 'models') {
    const result = await quickModels({ core });
    return { ok: true, default: result.default, options: result.options };
  }

  if (action === 'set-model') {
    return setDefaultModel({ core, body: { provider: body?.provider, model: body?.model } });
  }

  if (action === 'set-policy') {
    return phonePolicyUpdate({
      core,
      body: {
        autoApprove: body?.autoApprove,
        allow: body?.allow,
        deny: body?.deny,
      },
    });
  }

  // 授权确认：手机也能批准/拒绝需要确认的工具调用
  if (action === 'approvals') {
    return { ok: true, approvals: core.sessions?.listApprovals?.() || core.chat.listApprovals() };
  }

  if (action === 'messages') {
    const sid = String(body?.sid || 'main');
    if (sid !== 'main' && !core.sessions.get(sid)) throw notFound('会话不存在');
    const limit = Math.min(Math.max(Number(body?.limit) || 60, 1), 200);
    const before = String(body?.before || '');
    const data = core.sessions.chat(sid).messages(limit, { before });
    return {
      ok: true,
      sessionId: sid,
      hasMore: data.hasMore,
      messages: (data.messages || []).map((message) => ({
        id: message.id,
        role: message.role,
        kind: message.kind,
        text: message.text || '',
        at: message.at,
        images: Array.isArray(message.images) ? message.images : [],
        tool: message.tool || '',
        runId: message.runId || '',
        runMs: message.runMs ?? null,
        ...(message.roundtable ? {
          roundtable: {
            needsUser: message.roundtable.memo?.needsUser === true,
            question: String(message.roundtable.question || '').slice(0, 300),
            recommendation: String(message.roundtable.memo?.recommendation || '').slice(0, 500),
          },
        } : {}),
      })),
    };
  }

  if (action === 'send') {
    const text = String(body?.text || '').trim();
    if (!text) throw badRequest('消息不能为空');
    const sid = String(body?.sid || 'main');
    const chat = sid === 'main' ? core.chat : core.sessions.chat(sid);
    const sent = await chat.send({ text });
    return { ok: true, sessionId: sid, runId: sent.runId };
  }

  if (action === 'create-session') {
    const title = String(body?.title || '').trim() || '新任务';
    const objective = String(body?.objective || '').trim() || title;
    const session = core.sessions.createTask({ title, objective });
    return { ok: true, session };
  }

  if (action === 'stop-session') {
    const sid = String(body?.sid || '');
    if (!sid || sid === 'main') throw badRequest('主会话不能停止');
    core.sessions.stop(sid);
    return { ok: true };
  }

  if (action === 'tasks') {
    const limit = Math.min(Math.max(Number(body?.limit) || 20, 1), 100);
    const list = core.tasks.list({ limit });
    return {
      ok: true,
      tasks: list.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        createdAt: task.createdAt,
        finishedAt: task.finishedAt || '',
        deviceName: task.deviceName || core.settings.device.name,
      })),
      stats: core.tasks.stats(),
    };
  }

  if (action === 'memory-save') {
    const key = String(body?.key || '').trim();
    const value = String(body?.value || '').trim();
    if (!key || !value) throw badRequest('记忆的 key 和内容都不能为空');
    core.memory.write({ key, value, kind: 'mem.set', tags: ['manual'] });
    core.kick?.();
    return { ok: true };
  }

  if (action === 'memory-delete') {
    const key = String(body?.key || '').trim();
    if (!key) throw badRequest('要删除哪条记忆');
    core.state.set(key, null);
    core.kick?.();
    return { ok: true };
  }

  if (action === 'send-image') {
    const base64 = String(body?.base64 || '');
    if (!base64) throw badRequest('没有图片内容');
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length > 8 * 1024 * 1024) throw badRequest('图片太大了（上限 8MB）');
    const { sha } = await core.blobs.put(buffer);
    const sid = String(body?.sid || 'main');
    const chat = sid === 'main' ? core.chat : core.sessions.chat(sid);
    const sent = await chat.send({ text: String(body?.caption || ''), images: [sha] });
    return { ok: true, sha, runId: sent.runId, sessionId: sid };
  }

  if (action === 'sessions') {
    const list = core.sessions.list();
    const simplify = (session) => ({
      id: session.id,
      title: session.title || '主会话',
      status: session.status || 'idle',
      lastLine: String(session.lastLine || '').slice(0, 80),
      updatedAt: session.updatedAt || session.createdAt || '',
      current: session.id === core.chat.sessionId,
    });
    return {
      ok: true,
      main: list.main ? simplify(list.main) : null,
      tasks: (list.tasks || []).map(simplify).slice(0, 30),
    };
  }

  if (action === 'memory') {
    const entries = core.state.memory.list({ limit: 500 }) || [];
    const items = entries
      .filter((entry) => /^(profile|fact|journal)\//.test(entry.key))
      .slice(0, 60)
      .map((entry) => ({
        key: entry.key,
        label: entry.key.replace(/^(profile|fact|journal)\//, ''),
        value: typeof entry.value === 'string' ? entry.value : (entry.value?.text || JSON.stringify(entry.value ?? '')),
      }));
    return { ok: true, items };
  }

  if (action === 'approve') {
    const approved = Boolean(body?.approved);
    const scope = body?.scope === 'session' ? 'session' : 'once';
    const sid = core.sessions?.approve?.(body?.id, approved, scope) || '';
    if (!sid) core.chat.approve(body?.id, approved, scope);
    core.audit.append({ actor: 'phone', action: 'phone.approve', target: String(body?.id), ok: approved });
    return { ok: true, approved, scope, sessionId: sid || 'main' };
  }

  throw badRequest(`不支持的手机面板操作：${action}`);
}

/** 手机端取图片：用手机令牌鉴权，避免把 UI 令牌塞进手机。 */
function phoneBlob({ core, url, res }) {
  assertInitialized(core);
  core.phone.assertPhone(url.searchParams.get('phoneId'), url.searchParams.get('token'));
  const sha = String(url.searchParams.get('sha') || '');
  if (!/^[a-f0-9]{16,128}$/i.test(sha) || !core.blobs.has(sha)) throw notFound('图片不存在');
  const buffer = core.blobs.read(sha);
  res.writeHead(200, {
    'content-type': 'image/png',
    'cache-control': 'private, max-age=3600',
    'content-length': buffer.length,
  });
  res.end(buffer);
  return HANDLED;
}

/** 手机端：用配对码换令牌。 */
function phonePair({ core, body, req }) {
  assertInitialized(core);
  const ip = requestIp(req);
  const gate = core.rateLimit?.phonePair?.hit(ip);
  if (gate && !gate.ok) throw rateLimited(gate.retryAfterMs);
  const result = core.phone.pair({
    code: body?.code,
    name: body?.name,
    model: body?.model,
    capabilities: body?.capabilities,
    deviceKey: body?.deviceKey,
  });
  core.audit.append({ actor: 'phone', action: 'phone.pair', target: result.phoneId });
  return { ok: true, ...result };
}

/** 手机端：长轮询领命令。 */
function phonePoll({ core, url }) {
  assertInitialized(core);
  const phoneId = url.searchParams.get('phoneId');
  const token = url.searchParams.get('token');
  const wait = Number(url.searchParams.get('wait')) || 20_000;
  return core.phone.poll(phoneId, token, wait);
}

/** 手机端：回传结果。 */
function phoneResult({ core, body }) {
  assertInitialized(core);
  return core.phone.result(body?.phoneId, body?.token, body?.commandId, body);
}

function listApprovalsApi({ core }) {
  assertInitialized(core);
  const approvals = core.sessions?.listApprovals?.() || core.chat.listApprovals();
  // 子 Agent 的审批由父 Agent 处理，不进入主界面打扰用户。
  return {
    ok: true,
    approvals: approvals.filter((item) => (readSession(core, item.sessionId)?.parentId || MAIN_SESSION) === MAIN_SESSION),
  };
}

async function listSessionsApi({ core }) {
  assertInitialized(core);
  core.sessions?.maybeExpireDecisions?.();
  const data = core.sessions.list();
  const opencodeReady = Boolean(core.opencode?.available?.());
  const subagents = data.subagents || [];
  // 会话时间以「最后一条消息」为准；查看会话不能把时间刷新成现在。
  const lastMessageAt = (sid) => {
    try {
      const chat = sid === 'main' ? core.chat : core.sessions.chat(sid);
      return chat?.messages?.(1)?.messages?.[0]?.at || '';
    } catch {
      return '';
    }
  };
  // 老任务的决策信息只存在事件里；这里补一份到 task 上，前端不用再逐会话拉事件。
  const tasks = (data.tasks || []).map((task) => {
    const workerStatus = task.worker ? core.workers?.status?.(task.worker) : null;
    const workerReady = !task.worker || (task.worker === 'opencode' ? opencodeReady : workerStatus?.available === true);
    const engine = workerReady && task.worker ? task.worker : 'builtin';
    const children = subagents.filter((item) => item.parentId === task.id && !item.archived);
    const base = {
      ...task,
      acceptanceItems: acceptanceItems(task.acceptance),
      lastMessageAt: lastMessageAt(task.id) || task.updatedAt || task.createdAt,
      engine,
      engineLabel: engine === 'builtin' ? '内置' : (workerStatus?.name || workerLabel(engine)),
      engineVersion: workerStatus?.version || '',
      engineIcon: engine === 'builtin' ? 'builtin' : (workerStatus?.icon || workerLabel(engine)),
      workerReady,
      subagentCount: children.length,
      activeSubagents: children.filter((item) => ['idle', 'running', 'waiting'].includes(item.status)).length,
    };
    if (!['waiting', 'blocked'].includes(task.status) || task.decision) return base;
    const event = core.sessions.events(task.id, { limit: 20 })
      .filter((item) => !item.consumed && ['needs_decision', 'blocked'].includes(item.type))
      .at(-1);
    if (!event) return base;
    return {
      ...base,
      decision: {
        question: event.summary || task.lastLine || '',
        detail: String(event.data?.detail || ''),
        options: Array.isArray(event.data?.options) ? event.data.options : [],
        at: event.at,
      },
    };
  });
  const { subagents: _subagents, allTasks: _allTasks, ...publicData } = data;
  return {
    ok: true,
    ...publicData,
    main: publicData.main
      ? { ...publicData.main, lastMessageAt: lastMessageAt('main') || publicData.main.updatedAt || publicData.main.createdAt }
      : publicData.main,
    tasks,
    employees: core.team?.snapshot?.({ sessions: data.allTasks || [] }) || [],
    opencodeReady,
    workers: core.workers?.options?.() || [],
  };
}

async function createSessionApi({ core, body }) {
  assertInitialized(core);
  const session = core.sessions.createTask({
    title: body?.title,
    objective: body?.objective,
    acceptance: body?.acceptance,
    workdir: body?.workdir,
    maxRounds: body?.maxRounds,
    parentId: body?.parentId,
    role: body?.role,
    employee: body?.employee || body?.employeeId,
    owner: 'user',
    worker: workerDefinition(body?.worker || body?.engine)?.id || '',
    autoApprove: body?.autoApprove === true,
    // 界面上的用户操作已经通过 UI 令牌认证；工作目录选择器本身就是用户主动选择。
    allowOutsideWorkspace: true,
  });
  return { ok: true, session };
}

/* ------------------------------- 流程 ------------------------------- */

function requireFlows(core) {
  if (!core.flows) throw new N0tsError('流程服务还没准备好', { code: 'flows_missing', status: 500 });
  return core.flows;
}

function listFlowsApi({ core }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  return { ok: true, flows: flows.listFlows() };
}

function saveFlowApi({ core, body }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  const flow = flows.saveFlow(body || {}, 'local');
  return { ok: true, flow };
}

function deleteFlowApi({ core, params }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  flows.removeFlow(params.id, 'local');
  return { ok: true };
}

function flowRunView(run) {
  return { ...run, percent: Math.max(0, Math.min(100, Number(run.percent) || 0)) };
}

function listFlowRunsApi({ core, url }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  const active = url.searchParams.get('active');
  const runs = flows.listRuns({
    limit: url.searchParams.get('limit'),
    active: active === '1' || active === 'true',
    flowId: url.searchParams.get('flowId') || '',
  });
  return { ok: true, runs: runs.map(flowRunView) };
}

async function startFlowRunApi({ core, body }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  const run = await flows.start({
    flowId: body?.flowId || body?.id || '',
    params: body?.params || {},
    sessionId: body?.sessionId || 'main',
    actor: 'local',
    source: 'api',
  });
  return { ok: true, run: flowRunView(run) };
}

function getFlowRunApi({ core, params }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  return { ok: true, run: flowRunView(flows.getRun(params.id)) };
}

async function flowRunActionApi({ core, params, body }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  const action = String(body?.action || 'advance');
  if (action === 'advance') return { ok: true, run: flowRunView(await flows.advance(params.id)) };
  if (action === 'complete') return { ok: true, run: flowRunView(await flows.completeStep(params.id, body?.stepId || '', 'local')) };
  if (action === 'retry') return { ok: true, run: flowRunView(await flows.retryStep(params.id, body?.stepId || '', 'local')) };
  if (action === 'cancel') return { ok: true, run: flowRunView(flows.cancelRun(params.id, 'local')) };
  throw badRequest(`不支持的流程操作：${action}`);
}

async function flowRunCompleteApi({ core, params, body }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  return { ok: true, run: flowRunView(await flows.completeStep(params.id, body?.stepId || '', 'local')) };
}

async function flowRunRetryApi({ core, params, body }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  return { ok: true, run: flowRunView(await flows.retryStep(params.id, body?.stepId || '', 'local')) };
}

function flowRunCancelApi({ core, params }) {
  assertInitialized(core);
  const flows = requireFlows(core);
  return { ok: true, run: flowRunView(flows.cancelRun(params.id, 'local')) };
}

async function updateSessionApi({ core, body }) {
  assertInitialized(core);
  const sid = String(body?.sid || '');
  if (!sid || !core.sessions.get(sid)) throw notFound('会话不存在');
  const action = String(body?.action || 'update');
  if (action === 'read') return { ok: true, session: core.sessions.markRead(sid) };
  if (action === 'review') {
    if (core.sessions.get(sid)?.status !== 'review' || !['accept', 'rework'].includes(body?.decision)) {
      throw badRequest('任务不在待验收状态或验收操作无效');
    }
    return { ok: true, session: core.sessions.review(sid, body.decision, body.note, body.checks) };
  }
  if (action === 'reply') {
    return {
      ok: true,
      session: core.sessions.reply(sid, String(body?.text || ''), {
        autoApprove: body?.autoApprove !== undefined ? Boolean(body.autoApprove) : undefined,
      }),
    };
  }
  if (action === 'start') {
    const started = core.sessions.start(sid, {
      autoApprove: body?.autoApprove !== undefined ? Boolean(body.autoApprove) : undefined,
    });
    return { ok: true, started, session: core.sessions.get(sid) };
  }
  if (action === 'stop') {
    core.sessions.stop(sid);
    return { ok: true, session: core.sessions.touch(sid, { status: 'cancelled', lastLine: '已取消' }) };
  }
  if (action === 'ignore') {
    core.sessions.stop(sid);
    return {
      ok: true,
      session: core.sessions.touch(sid, {
        status: 'blocked',
        lastLine: '已忽略这条待决策，可继续或取消',
        decision: null,
      }),
    };
  }
  if (action === 'reassign') {
    return { ok: true, session: core.sessions.reassign(sid, body?.employee || body?.employeeId) };
  }
  if (action === 'engine') {
    core.sessions.stop(sid);
    const id = workerDefinition(body?.worker || body?.engine)?.id || '';
    const worker = id === 'builtin' ? '' : id;
    const status = worker ? core.workers?.status?.(worker) : null;
    return {
      ok: true,
      session: core.sessions.touch(sid, {
        worker,
        workerRequested: worker,
        workerLabel: worker ? (status?.name || workerLabel(worker)) : '内置',
        workerVersion: status?.version || '',
        workerSessionId: '',
        workerModel: '',
        workerState: 'idle',
        workerNote: worker && !status?.available ? `${status?.name || worker} 当前不可用` : '',
      }),
    };
  }
  if (action === 'archive') {
    core.sessions.stop(sid);
    return { ok: true, session: archiveSession(core, sid) };
  }
  if (action === 'unarchive') return { ok: true, session: unarchiveSession(core, sid) };
  if (action === 'delete') {
    core.sessions.stop(sid);
    return { ok: true, ...deleteSession(core, sid) };
  }
  return {
    ok: true,
    session: core.sessions.touch(sid, {
      status: body?.status,
      title: body?.title,
      notify: body?.notify,
    }),
  };
}

/** 批量归档 / 还原 / 彻底删除。 */
async function bulkSessionsApi({ core, body }) {
  assertInitialized(core);
  const ids = (Array.isArray(body?.ids) ? body.ids : []).map(String).filter((sid) => sid && sid !== 'main');
  const action = String(body?.action || '');
  let changed = 0;
  for (const sid of ids) {
    if (!core.sessions.get(sid)) continue;
    core.sessions.stop(sid);
    if (action === 'archive') archiveSession(core, sid);
    else if (action === 'unarchive') unarchiveSession(core, sid);
    else if (action === 'delete') deleteSession(core, sid);
    else throw badRequest(`不支持的批量操作：${action}`);
    changed += 1;
  }
  return { ok: true, changed, action };
}

/** 用户发新消息时打断当前回合：停止、等它收尾，再开下一轮。 */
async function interruptChat(core, sid) {
  const chat = sid === 'main' ? core.chat : core.sessions?.chat?.(sid);
  if (!chat?.active) return false;
  chat.stop();
  for (let attempt = 0; attempt < 300; attempt += 1) {
    if (!chat.active) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new N0tsError('上一轮还没停下来，稍等一下再发', { code: 'chat_busy', status: 409 });
}

function taskAttachments(core, sid, body) {
  const session = core.sessions.get(sid);
  const base = String(session?.workdir || core.paths.uploadsDir || '').trim();
  if (!base) return { files: [], images: [] };
  const dir = join(base, '.n0ts-attachments');
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    return { files: [], images: [] };
  }
  const files = [];
  const safeName = (name, fallback) => String(name || fallback).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || fallback;
  const write = (buffer, name) => {
    const target = join(dir, safeName(name, `file-${Date.now()}`));
    writeFileSync(target, buffer);
    files.push(target);
    return target;
  };
  for (const file of Array.isArray(body?.files) ? body.files : []) {
    const sha = typeof file === 'string' ? file : file?.sha;
    if (!sha || !core.blobs?.has?.(sha)) continue;
    write(core.blobs.read(sha), file?.name || `file-${sha.slice(0, 8)}`);
  }
  for (const image of Array.isArray(body?.images) ? body.images : []) {
    const sha = typeof image === 'string' ? image : image?.sha;
    if (!sha || !core.blobs?.has?.(sha)) continue;
    const buffer = core.blobs.read(sha);
    const ext = buffer[0] === 0x89 && buffer[1] === 0x50 ? '.png'
      : buffer[0] === 0x47 && buffer[1] === 0x49 ? '.gif'
        : buffer[8] === 0x57 && buffer[9] === 0x45 ? '.webp'
          : '.jpg';
    write(buffer, `image-${sha.slice(0, 8)}${ext}`);
  }
  return { files, images: Array.isArray(body?.images) ? body.images : [] };
}

async function chatSend({ core, body }) {
  assertInitialized(core);
  const sid = String(body?.sid || 'main');
  if (body?.interrupt) await interruptChat(core, sid);
  if (sid !== 'main') {
    if (!core.sessions.get(sid)) throw notFound('会话不存在');
    // 用户插话：任务在跑就排队，没在跑就直接开一轮。
    const attachments = taskAttachments(core, sid, body);
    core.sessions.message(sid, String(body?.text || ''), attachments, {
      autoApprove: Boolean(body?.autoApprove),
      replyTo: body?.replyTo,
    });
    return { ok: true, sessionId: sid, inserted: true };
  }
  const result = await core.chat.send({
    text: body?.text,
    images: body?.images,
    files: body?.files,
    replyTo: body?.replyTo,
    autoApprove: Boolean(body?.autoApprove),
  });
  return { ok: true, runId: result.runId, message: result.userMessage };
}

function chatOutbox({ core }) {  assertInitialized(core);
  const items = core.outbox?.list().map((item) => ({
    id: item.id,
    sid: item.sid,
    text: item.text,
    images: item.images,
    files: item.files,
    createdAt: item.createdAt,
    attempts: item.attempts,
    lastError: item.lastError || '',
  })) || [];
  return { ok: true, count: items.length, items };
}

function deleteOutboxItem({ core, params }) {
  assertInitialized(core);
  if (!core.outbox) throw badRequest('当前不是客户端模式，没有 outbox');
  const removed = core.outbox.remove(String(params.id || ''));
  if (removed) core.events.emit('outbox.updated', { count: core.outbox.count() });
  return { ok: true, removed, count: core.outbox.count() };
}

function chatStop({ core, body }) {
  assertInitialized(core);
  const sid = String(body?.sid || 'main');
  const stopped = core.sessions.stop(sid);
  if (stopped) return { ok: true, stopped: true };
  if (sid !== 'main') {
    const session = core.sessions.get(sid);
    if (session && ['running', 'waiting', 'idle'].includes(session.status)) {
      // 工具卡住/两轮之间没有 active 回调时，也把任务标记为已取消，避免按钮看起来没反应。
      core.sessions.touch(sid, { status: 'cancelled', lastLine: '已停止', decision: null });
      return { ok: true, stopped: true };
    }
  }
  return { ok: true, stopped: false };
}

function chatApprove({ core, body }) {
  assertInitialized(core);
  const id = String(body?.id || '');
  if (!id) throw badRequest('缺少批准 ID');
  const scope = body?.scope === 'session' ? 'session' : 'once';
  const approved = Boolean(body?.approve);
  const sid = core.sessions?.approve?.(id, approved, scope) || '';
  if (!sid) core.chat.approve(id, approved, scope);
  return { ok: true };
}

/** 大脑在哪、连不连得上。 */
function brainStatus({ core }) {
  assertInitialized(core);
  return {
    ok: true,
    brain: core.brain,
    mode: core.mode,
    reachable: core.brainReachable,
    serverUrl: core.mode === 'client' ? core.settings.serverUrl || '' : '',
    deviceId: core.deviceId,
  };
}

/* ------------------------------- 渠道 ------------------------------- */

/** 返回渠道状态，但永远不回传 secret。 */
function channelView(channel, core = null) {
  return {
    name: channel.name,
    transport: channel.transport,
    platform: channel.platform,
    deviceId: channel.deviceId || '',
    local: core ? Boolean(core.channels?.owns?.(channel)) : true,
    enabled: channel.enabled !== false,
    description: channel.description,
    open: channel.open === true,
    allow: channel.allow || [],
    hasSecret: Boolean(channel.secret),
    primary: channel.primary === true,
    target: channel.target || '',
    updatedAt: channel.updatedAt,
  };
}

/** 渠道测试：真实发一条消息，把 HTTP 结果直接返回给设置页。 */
async function testChannel({ core, params, body }) {
  assertInitialized(core);
  const name = String(params?.name || '').trim();
  const channel = (core.state.channels?.() || []).find((item) => item.name === name);
  if (!channel) throw badRequest(`没有渠道「${name}」`);
  if (channel.enabled === false) throw badRequest(`渠道「${name}」已停用`);
  const text = String(body?.text || '这是一条来自 NutBot 的测试消息。').slice(0, 500);
  const result = await core.channels.sendTo(channel, text, { test: true });
  return { ok: result.ok !== false, channel: name, text, ...result };
}

function listChannels({ core }) {
  assertInitialized(core);
  const status = core.channels?.status?.() || { channels: [], activeRuns: 0 };
  return {
    ok: true,
    ...status,
    channels: (core.state.channels?.() || []).map((channel) => channelView(channel, core)),
  };
}

function putChannel({ core, body }) {
  assertInitialized(core);
  const channel = core.state.upsertChannel(body || {});
  core.audit.append({ actor: 'local', action: 'channel.write', target: channel.name });
  core.kick();
  return { ok: true, channel: channelView(channel, core) };
}

function deleteChannel({ core, url }) {
  assertInitialized(core);
  const name = url.searchParams.get('name');
  if (!name) throw badRequest('缺少 name');
  core.state.removeChannel(name);
  core.audit.append({ actor: 'local', action: 'channel.remove', target: name });
  core.kick();
  return { ok: true };
}

/**
 * 通用 webhook 入站：签名由渠道自己的 secret 校验（不是 uiToken），
 * 所以这条路由是 public 的，但没签名进不来。
 */
async function channelInbound({ core, params, req, rawBody }) {
  assertInitialized(core);
  const headers = {
    'x-n0ts-timestamp': req.headers['x-n0ts-timestamp'],
    'x-n0ts-signature': req.headers['x-n0ts-signature'],
    'x-n0ts-idempotency-key': req.headers['x-n0ts-idempotency-key'],
  };
  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.alloc(0);
  return core.channels.inbound(params.name, { headers, raw });
}

/** 飞书：开始扫码创建应用（官方 registerApp，链接/二维码由飞书返回）。 */
async function feishuRegisterStart({ core }) {
  assertInitialized(core);
  const session = startFeishuRegister();
  await waitFeishuReady(session.id);
  if (!session.url && session.status === 'pending') {
    session.status = 'error';
    session.error = session.error || '飞书没有返回创建链接（检查网络或稍后重试）';
  }
  return { ok: true, ...publicFeishuSession(session) };
}

/** 飞书：查询扫码进度；成功后自动建成 koishi 渠道并重连。 */
async function feishuRegisterStatus({ core, params }) {
  assertInitialized(core);
  const session = getFeishuRegister(params.id);
  if (!session) throw notFound('这个扫码会话不存在或已过期');
  if (session.status === 'done' && session.secret && !session.saved) {
    core.state.upsertChannel({
      name: 'feishu',
      transport: 'koishi',
      platform: 'feishu',
      description: '扫码创建（飞书）',
      enabled: true,
      options: { appId: session.appId, appSecret: session.secret, protocol: 'ws' },
    });
    core.kick();
    await core.channels.restartKoishi?.();
    session.saved = true;
  }
  return { ok: true, ...publicFeishuSession(session), saved: Boolean(session.saved) };
}

/** QQ 官方：开始扫码创建机器人（腾讯官方 connector）。 */
async function qqRegisterStart({ core }) {
  assertInitialized(core);
  const session = startQqRegister();
  await waitQqReady(session.id);
  if (!session.url && session.status === 'pending') {
    session.status = 'error';
    session.error = session.error || 'QQ 没有返回二维码（检查网络或稍后重试）';
  }
  return { ok: true, ...publicQqSession(session) };
}

/** QQ 官方：查询扫码进度；成功后自动建成 koishi 渠道并重连。 */
async function qqRegisterStatus({ core, params }) {
  assertInitialized(core);
  const session = getQqRegister(params.id);
  if (!session) throw notFound('这个扫码会话不存在或已过期');
  if (session.status === 'done' && session.secret && !session.saved) {
    core.state.upsertChannel({
      name: 'qq',
      transport: 'koishi',
      platform: 'qq',
      description: '扫码创建（QQ 官方）',
      enabled: true,
      options: { id: session.appId, secret: session.secret, type: 'private', protocol: 'websocket', intents: 33554432 },
    });
    core.kick();
    await core.channels.restartKoishi?.();
    session.saved = true;
  }
  return { ok: true, ...publicQqSession(session), saved: Boolean(session.saved) };
}

async function deviceExec({ core, body, req }) {
  assertInitialized(core);
  const tool = String(body?.tool || '');
  const handler = core.deviceTools?.[tool];
  if (!handler) throw badRequest(`未知的设备工具：${tool || '(空)'}`);
  const result = await handler.run(body?.args || {}, {
    approved: Boolean(body?.approved),
    ...(body?.context && typeof body.context === 'object' ? body.context : {}),
    // 远端中继进来的调用按发起方记审计；本机直接调用则是 local。
    actor: auditActor(req),
  });
  return { ok: true, result };
}

function voiceStatus({ core }) {
  assertInitialized(core);
  return { ok: true, ...core.voice.status() };
}

/** 中控台窗口把开/关与聚焦状态告诉语音服务；带心跳租约，中控台没了麦克风也会自己停下。 */
function voiceConsolePresence({ core, body }) {
  assertInitialized(core);
  return {
    ok: true,
    ...core.voice.setConsolePresence({
      open: Boolean(body?.open),
      focused: Boolean(body?.focused),
      // 没带 clientId 的老客户端：归到同一个固定 id 上，同样受心跳租约约束，
      // 不能变成一个「永不过期的常驻锚点」。
      clientId: body?.clientId || 'default',
    }),
  };
}

/** 中控台与外层输入框共用同一份权限选择；语音自动提交的回合也必须带上它。 */
function voicePermission({ core, body }) {
  assertInitialized(core);
  if (typeof core.voice?.setAutoApprove !== 'function') throw badRequest('语音服务不支持权限同步');
  return { ok: true, ...core.voice.setAutoApprove(body?.autoApprove === true) };
}

/** 可选的录音设备列表；空 inputDevice 表示跟随 Windows 默认。 */
function voiceDevices({ core }) {
  assertInitialized(core);
  const config = core.state.voice();
  return {
    ok: true,
    devices: listAudioInputDevices(),
    current: config.inputDevice || '',
  };
}

function updateVoiceConfig({ core, body }) {
  assertInitialized(core);
  const before = core.state.voice();
  core.state.updateVoice(body || {});
  core.kick();
  const after = core.state.voice();
  if (!after.enabled) {
    core.voice.stop();
  } else {
    // 只有真正影响识别器的配置才重建进程/模型。改应答词、音色、语速、自动朗读、
    // 会话策略等只更新状态，正在热的 KWS 不能因此冷启动几秒、期间叫不醒。
    const engineFields = ['wakeWord', 'culture', 'inputDevice', 'sttCommand', 'ttsCommand', 'sttFormat', 'voiceName'];
    const engineChanged = engineFields.some((key) => before[key] !== after[key]);
    if (engineChanged || !before.enabled) {
      core.voice.restart();
    } else {
      // 幂等：不管改的是哪一项，都重新对一次「中控台在不在场」，
      // 免得只改了会话策略却没人再去把监听拉起来。
      core.voice.refreshConsolePresence?.();
    }
  }
  return { ok: true, ...core.voice.status() };
}

function armVoice({ core, body }) {
  assertInitialized(core);
  if (body?.standby) return { ok: true, ...core.voice.start() };
  return { ok: true, ...core.voice.startPtt(30) };
}

function voicePtt({ core, body }) {
  assertInitialized(core);
  if (body?.action === 'stop') return { ok: true, ...core.voice.stopPtt() };
  return { ok: true, ...core.voice.startPtt(30) };
}

/** 立即打断朗读：中控台和主界面都通过它让语音服务清空 TTS 队列。 */
function voiceInterrupt({ core, body }) {
  assertInitialized(core);
  const runId = core.voice.voiceRunId;
  const stopped = core.voice.interrupt();
  if (body?.endConversation) {
    if (runId && core.sessions.chat('main').active?.runId === runId) core.sessions.stop('main');
    core.voice.stopPtt({ drain: false });
    core.voice.endConversation();
  }
  return { ok: true, stopped, ...core.voice.status() };
}

/** 本机装了哪些离线识别器（只做 which/where，不猜）。 */
function voiceEngines({ core }) {
  assertInitialized(core);
  return { ok: true, engines: detectRecognizers(), current: core.state.voice() };
}

/** 试跑一段识别命令，最多几秒，告诉用户「有没有真的识别出句子」。 */
async function voiceTest({ core, body }) {
  assertInitialized(core);
  const config = core.state.voice();
  const command = String(body?.command ?? config.sttCommand ?? '').trim();
  const format = body?.format ? (body.format === 'lines' ? 'lines' : 'json') : config.sttFormat === 'lines' ? 'lines' : 'json';
  const result = await testRecognitionCommand({ command, format, seconds: body?.seconds });
  core.audit.append({
    actor: 'local',
    action: 'voice.test',
    target: command.slice(0, 80),
    ok: result.ok,
    detail: { reason: result.reason, events: result.events.length },
  });
  return { ok: true, ...result };
}

const voiceTtsCache = new Map();
let edgeTtsBrokenUntil = 0;

/** Edge TTS 失败时的本机兜底：Windows SAPI 生成 WAV，保证控制台一定有声音。 */
async function systemTtsWav(text, rate) {
  if (process.platform !== 'win32') return null;
  const file = join(tmpdir(), `n0ts-tts-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
  const b64 = Buffer.from(String(text || ''), 'utf8').toString('base64');
  const sapiRate = Math.max(-10, Math.min(10, Math.round(Number(rate || 0) / 10)));
  const safePath = file.replace(/'/g, "''");
  const script = [
    'Add-Type -AssemblyName System.Speech;',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
    "try { $s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, [System.Speech.Synthesis.VoiceAge]::NotSet, 0, [Globalization.CultureInfo]::GetCultureInfo('zh-CN')) } catch {};",
    `$s.Rate = ${sapiRate};`,
    `$s.SetOutputToWaveFile('${safePath}');`,
    `$s.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')));`,
    '$s.Dispose();',
  ].join(' ');
  await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    timeout: 20_000,
    windowsHide: true,
  });
  const buffer = readFileSync(file);
  try { unlinkSync(file); } catch { /* ignore */ }
  return buffer.length ? buffer : null;
}

/* ------------------------------- 声纹（最小版本） ------------------------------- */

const VOICEPRINT_SAMPLE_TEXT = '请用自然语速读这句话，我帮你记住我的声音。';

function voiceprintStatus(core) {
  const config = core.state.voice();
  return {
    ok: true,
    enabled: config.voiceprintEnabled === true,
    enrolled: Boolean(config.voiceprintPrint),
    samples: Number(config.voiceprintSamples) || 0,
    updatedAt: config.voiceprintUpdatedAt || '',
    sampleText: VOICEPRINT_SAMPLE_TEXT,
    threshold: Number(config.voiceprintThreshold) || 0.6,
  };
}

function voiceprintStatusApi({ core }) {
  assertInitialized(core);
  return voiceprintStatus(core);
}

/**
 * 录入声纹：用户的文字转成「字符 trigram 指纹」。同一说话人读同一句话会得到高相似度；
 * 这种「文字声纹」只能作为降低误触发的辅助信号，不是安全边界。
 */
function voiceprintEnrollApi({ core, body }) {
  assertInitialized(core);
  const text = String(body?.text || '').trim();
  if (text.length < 6) throw badRequest('至少说一句完整的话（6 个字以上）');
  const config = core.state.voice();
  const next = core.state.updateVoice({
    voiceprintEnabled: true,
    voiceprintPrint: JSON.stringify(voiceprintVector(text)),
    voiceprintSamples: (Number(config.voiceprintSamples) || 0) + 1,
    voiceprintUpdatedAt: new Date().toISOString(),
  });
  core.kick();
  return { ...voiceprintStatus(core), state: next };
}

function voiceprintDisableApi({ core }) {
  assertInitialized(core);
  core.state.updateVoice({
    voiceprintEnabled: false,
    voiceprintPrint: '',
    voiceprintSamples: 0,
    voiceprintUpdatedAt: new Date().toISOString(),
  });
  core.kick();
  return voiceprintStatus(core);
}

/** 校验一句话和已录入声纹的相似度。 */
function voiceprintVerifyApi({ core, body }) {
  assertInitialized(core);
  const text = String(body?.text || '').trim();
  if (!text) throw badRequest('缺少要校验的文字');
  const config = core.state.voice();
  return { ok: true, ...voiceprintCheck(text, config) };
}

/**
 * 合成一段语音给网页播放。
 * 默认用 Edge 神经语音；body.local=true 时强制用本机 Windows SAPI 生成 WAV，供唤醒应答离线预热/播放。
 */
async function voiceTts({ core, body, res }) {
  assertInitialized(core);
  const config = core.state.voice();
  const text = String(body?.text || '').trim().slice(0, 1200);
  if (!text) throw badRequest('缺少要朗读的文字');
  const voice = /^[A-Za-z0-9-]+Neural$/.test(String(body?.voice || ''))
    ? String(body.voice)
    : (config.edgeVoice || 'zh-CN-XiaoxiaoNeural');
  const rate = Math.max(-50, Math.min(50, Number(body?.rate ?? config.edgeRate) || 0));
  if (body?.local === true) {
    const localKey = `local|${rate}|${text}`;
    let local = voiceTtsCache.get(localKey);
    if (!local) {
      if (process.platform !== 'win32') {
        throw new N0tsError('当前系统没有服务端本地语音合成，将使用浏览器本机语音', { code: 'local_tts_unavailable', status: 501 });
      }
      const wav = await systemTtsWav(text, rate).catch(() => null);
      if (!wav) throw new N0tsError('本机语音合成失败', { code: 'local_tts_failed', status: 503 });
      local = { buffer: wav, type: 'audio/wav' };
      voiceTtsCache.set(localKey, local);
      if (voiceTtsCache.size > 40) voiceTtsCache.delete(voiceTtsCache.keys().next().value);
    }
    res.writeHead(200, {
      'content-type': 'audio/wav',
      'content-length': local.buffer.length,
      'cache-control': 'private, max-age=3600',
    });
    res.end(local.buffer);
    return HANDLED;
  }
  const key = `${voice}|${rate}|${text}`;
  let cached = voiceTtsCache.get(key);
  let buffer = cached?.buffer || null;
  let contentType = cached?.type || 'audio/mpeg';
  if (!buffer && Date.now() < edgeTtsBrokenUntil) {
    const fallback = await systemTtsWav(text, rate).catch(() => null);
    if (fallback) {
      buffer = fallback;
      contentType = 'audio/wav';
      // 绝不把机械音兜底写进神经语音缓存，避免后续一直读到机械音。
    }
  }
  if (!buffer) {
    let ttsModule;
    try {
      ttsModule = await import('msedge-tts');
    } catch {
      throw new N0tsError('当前设备不支持 Edge 语音合成', { code: 'tts_unavailable', status: 501 });
    }
    const { MsEdgeTTS, OUTPUT_FORMAT } = ttsModule;
    const safeText = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const synthesizeEdge = async () => {
      const tts = new MsEdgeTTS();
      try {
        await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
        const { audioStream } = await tts.toStream(safeText, { rate: 1 + rate / 100 });
        const chunks = [];
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('语音合成超时')), 12_000);
          timer.unref?.();
          audioStream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
          audioStream.on('end', () => {
            clearTimeout(timer);
            resolve();
          });
          audioStream.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
        });
        const out = Buffer.concat(chunks);
        if (!out.length) throw new Error('语音合成没有返回音频');
        return out;
      } finally {
        try { tts.close(); } catch { /* ignore */ }
      }
    };
    try {
      try {
        buffer = await synthesizeEdge();
      } catch {
        // 单次 WebSocket 波动先重试一次，避免动不动退回机械音。
        buffer = await synthesizeEdge();
      }
      contentType = 'audio/mpeg';
      voiceTtsCache.set(key, { buffer, type: contentType });
      if (voiceTtsCache.size > 40) voiceTtsCache.delete(voiceTtsCache.keys().next().value);
    } catch (err) {
      // 短时降级 4 秒（避免一次偶发抖动导致后续多句全部变机械音），且不写入缓存。
      edgeTtsBrokenUntil = Date.now() + 4_000;
      const fallback = await systemTtsWav(text, rate).catch(() => null);
      if (!fallback) {
        throw new N0tsError(`语音合成失败：${err.message}`, { code: 'voice_tts_failed', status: 502 });
      }
      buffer = fallback;
      contentType = 'audio/wav';
    }
  }
  res.writeHead(200, {
    'content-type': contentType,
    'content-length': buffer.length,
    'cache-control': 'private, max-age=86400',
  });
  res.end(buffer);
  return HANDLED;
}

function voicePcmIngest({ core, body, rawBody }) {
  assertInitialized(core);
  if (!core.voice) return { ok: false };
  let buf = null;
  if (typeof body?.pcm === 'string' && body.pcm.length) {
    buf = Buffer.from(body.pcm, 'base64');
  } else if (Buffer.isBuffer(rawBody) && rawBody.length && !String(rawBody.subarray(0, 1)).startsWith('{')) {
    buf = rawBody;
  }
  if (!buf || buf.length < 2) return { ok: false };
  const ok = core.voice.feedPcm(buf);
  return { ok };
}

/** 网页播完一段语音后告诉服务端，恢复“继续听”。 */
function voiceSpoken({ core, body }) {
  assertInitialized(core);
  // speechId 让旧音频迟到的 onended 不会误结束新的一条朗读；不传时保持旧客户端兼容。
  const accepted = core.voice?.doneSpeaking?.(body?.speechId) !== false;
  return { ok: true, accepted, ...(core.voice?.status?.() || {}) };
}

/* ------------------------------- 模型 ------------------------------- */

const POPULAR_PROVIDERS = [
  'opencode-go',
  'opencode',
  'deepseek',
  'moonshotai',
  'moonshotai-cn',
  'zhipuai',
  'minimax',
  'minimax-cn',
  'alibaba',
  'siliconflow',
  'siliconflow-cn',
  'volcengine',
  'stepfun',
  'openai',
  'anthropic',
  'google',
  'openrouter',
  'groq',
  'mistral',
  'xai',
  'ollama',
];

/** 常见供应商优先；不在名单里的排到后面。 */
function popularProviderRank(id) {
  const index = POPULAR_PROVIDERS.indexOf(String(id || ''));
  return index < 0 ? 999 : index;
}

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
    ...(conf.apiKey || conf.models?.length ? {
      models: (conf.models?.length ? conf.models : provider.models || []).map(({ id, name }) => ({ id, name: name || id })),
      usesCatalog: !conf.models?.length,
    } : {}),
    configured: Boolean(conf.apiKey),
    recommended: provider.recommended === true,
    recommendedRank: Number(provider.recommendedRank) || 100,
    popularRank: popularProviderRank(provider.id),
    costHint: provider.costHint || '',
    keyUrl: provider.keyUrl || provider.doc || '',
    pricingUrl: provider.pricingUrl || provider.doc || '',
  };
}

/** 输入框右下角的模型选择器：只列已配置 Key 的供应商与模型。 */
async function quickModels({ core }) {
  assertInitialized(core);
  const { catalog } = await catalogFor(core);
  const config = core.state.models();
  const merged = mergeProviders(catalog, config);
  const options = [];
  for (const provider of merged) {
    if (!config.providers[provider.id]?.apiKey) continue;
    for (const model of (provider.models || []).slice(0, 80)) {
      options.push({ provider: provider.id, providerName: provider.name, model: model.id, name: model.name || model.id });
    }
  }
  return { ok: true, default: config.default, options };
}

/** 已配置供应商的余额 / 套餐额度。客户端模式由 /api/models 前缀代理到服务器。 */
async function modelBalances({ core, url }) {
  assertInitialized(core);
  const { catalog } = await catalogFor(core);
  const config = core.state.models();
  const merged = mergeProviders(catalog, config);
  const providers = merged
    .map((provider) => ({ provider, conf: config.providers[provider.id] }))
    .filter((item) => item.conf?.apiKey)
    .map(({ provider, conf }) => ({
      id: provider.id,
      name: provider.name,
      baseURL: conf.baseURL || provider.api || '',
      apiKey: conf.apiKey,
      doc: provider.doc || '',
      modelCount: (provider.models || []).length,
      isDefault: config.default?.provider === provider.id,
    }));
  const result = await collectBalances(providers, {
    force: url.searchParams.get('force') === '1',
    defaultModel: config.default?.model || '',
  });
  // 每次界面刷新顺手检查一次“快用完了”，复用同一份余额结果，不重复请求供应商。
  void core.balanceMonitor?.inspect(result.providers).catch(() => {});
  return {
    ...result,
    plan: core.state.get('ui/goPlan', 'go'),
  };
}

/** 只切默认模型，不动供应商配置。 */
function setDefaultModel({ core, body }) {
  assertInitialized(core);
  const provider = String(body?.provider || '').trim();
  const model = String(body?.model || '').trim();
  if (!provider || !model) throw badRequest('缺少 provider 或 model');
  const config = core.state.models();
  if (!config.providers[provider]?.apiKey) throw badRequest('这个供应商还没有配置 API Key');
  core.state.setModels({ ...config, default: { provider, model } });
  core.kick();
  return { ok: true, default: { provider, model } };
}

function modelRequests({ core }) {
  assertInitialized(core);
  return {
    ok: true,
    ...(core.modelRequests?.snapshot?.() || { scope: 'local', models: {}, active: [], updatedAt: new Date().toISOString() }),
  };
}

/* -------------------------------- 团队 -------------------------------- */

function listTeamApi({ core }) {
  assertInitialized(core);
  const employees = core.team?.snapshot?.() || [];
  return {
    ok: true,
    employees,
    tools: TEAM_TOOL_CATALOG,
    presets: Object.entries(TEAM_PRESETS).map(([id, preset]) => ({
      id,
      name: preset.name,
      label: preset.label || preset.name,
      role: preset.role,
      avatar: preset.avatar,
      color: preset.color,
      whenToUse: preset.whenToUse,
      model: preset.model,
      tools: preset.tools,
      maxRounds: preset.maxRounds,
    })),
  };
}

function createEmployeeApi({ core, body }) {
  assertInitialized(core);
  const employee = core.team.create(body || {}, { actor: 'ui' });
  core.kick();
  return {
    ok: true,
    employee: core.team.snapshot().find((item) => item.id === employee.id) || employee,
  };
}

function updateEmployeeApi({ core, body }) {
  assertInitialized(core);
  const id = String(body?.id || body?.employeeId || '').trim();
  if (!id) throw badRequest('缺少员工 id');
  const patch = { ...(body || {}) };
  delete patch.id;
  delete patch.employeeId;
  const employee = core.team.update(id, patch, { actor: 'ui' });
  core.kick();
  return {
    ok: true,
    employee: core.team.snapshot().find((item) => item.id === employee.id) || employee,
  };
}

function removeEmployeeApi({ core, params }) {
  assertInitialized(core);
  const result = core.team.remove(params.id, { actor: 'ui' });
  core.kick();
  return result;
}

async function listModels({ core }) {  assertInitialized(core);
  const { catalog, source } = await catalogFor(core);
  const config = core.state.models();
  const merged = mergeProviders(catalog, config);
  const providers = merged.map((provider) => providerSummary(provider, config));
  const popularRank = (id) => {
    const index = POPULAR_PROVIDERS.indexOf(id);
    return index < 0 ? 999 : index;
  };
  const rank = (provider) => (provider.configured ? -1 : popularRank(provider.id));
  providers.sort((a, b) => rank(a) - rank(b)
    || (Number(a.recommendedRank) || 100) - (Number(b.recommendedRank) || 100)
    || a.name.localeCompare(b.name));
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
  const exactId = String(url.searchParams.get('id') || '').trim();
  const merged = mergeProviders(catalog, config);

  let providers = merged;
  if (exactId) {
    // 点开某个供应商时按 id 精确查找：不能再用 q（“deepseek”会命中一堆提供 deepseek 模型的供应商）。
    const match = merged.find((provider) => provider.id === exactId);
    if (!match) throw notFound(`供应商不存在：${exactId}`);
    providers = [match];
  } else if (query) {
    // 供应商名/id 命中优先，模型名命中放后面。
    // 之前 q=deepseek 会命中所有“提供 deepseek 模型”的聚合商，DeepSeek 本人被挤出前 40。
    const scored = [];
    for (const provider of merged) {
      const id = String(provider.id || '').toLowerCase();
      const name = String(provider.name || '').toLowerCase();
      const nameHit = id === query || name === query
        ? 0
        : id.startsWith(query) || name.startsWith(query)
          ? 1
          : id.includes(query) || name.includes(query)
            ? 2
            : -1;
      const modelHit = (provider.models || []).some(
        (model) => String(model.id || '').toLowerCase().includes(query)
          || String(model.name || '').toLowerCase().includes(query),
      );
      if (nameHit < 0 && !modelHit) continue;
      scored.push({ provider, rank: nameHit >= 0 ? nameHit : 3 });
    }
    scored.sort((left, right) => left.rank - right.rank
      || popularProviderRank(left.provider.id) - popularProviderRank(right.provider.id)
      || (Number(left.provider.recommendedRank) || 100) - (Number(right.provider.recommendedRank) || 100)
      || String(left.provider.name || '').localeCompare(String(right.provider.name || '')));
    providers = scored.map((item) => item.provider);
  } else {
    // 已配置的放最前（默认供应商再优先），其次热门，最后其余。
    const configured = merged
      .filter((provider) => config.providers[provider.id]?.apiKey)
      .sort((left, right) =>
        Number(config.default?.provider === right.id) - Number(config.default?.provider === left.id)
        || String(left.name || '').localeCompare(String(right.name || ''), 'zh-CN'));
    const configuredIds = new Set(configured.map((provider) => provider.id));
    const popular = POPULAR_PROVIDERS
      .filter((id) => !configuredIds.has(id))
      .map((id) => merged.find((provider) => provider.id === id))
      .filter(Boolean);
    const rest = merged.filter((provider) => !configuredIds.has(provider.id) && !POPULAR_PROVIDERS.includes(provider.id));
    providers = [...configured, ...popular, ...rest];
  }

  const limit = Number(url.searchParams.get('limit')) || (query ? 40 : 60);
  return {
    ok: true,
    source,
    updatedAt: catalog.updatedAt,
    total: providers.length,
    returned: Math.min(providers.length, limit),
    providers: providers.slice(0, limit).map((provider) => {
      const conf = config.providers[provider.id] || {};
      const models = (provider.models || [])
        .filter(
          (model) =>
            !query
            || model.id.toLowerCase().includes(query)
            || model.name.toLowerCase().includes(query)
            || provider.name.toLowerCase().includes(query)
            || provider.id.toLowerCase().includes(query),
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

async function fetchProviderModels({ core, body }) {
  assertInitialized(core);
  const providerId = String(body?.providerId || '').trim();
  const { catalog } = await catalogFor(core);
  const config = core.state.models();
  const merged = mergeProviders(catalog, config);
  const known = providerId ? merged.find((item) => item.id === providerId) : null;
  const conf = providerId ? (config.providers[providerId] || {}) : {};
  const apiKey = String(body?.apiKey || conf.apiKey || '').trim();
  const baseURL = String(body?.baseURL || conf.baseURL || known?.baseURL || '').trim().replace(/\/+$/, '');
  const kind = String(body?.kind || known?.kind || 'openai').trim();
  const fallbackModels = (known?.models || []).map((m) => ({
    id: String(m.id || ''),
    name: String(m.name || m.id || ''),
  })).filter((m) => m.id);

  if (apiKey && baseURL && kind !== 'anthropic') {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const url = baseURL.endsWith('/models') ? baseURL : `${baseURL}/models`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json();
        const list = Array.isArray(json?.data) ? json.data : (Array.isArray(json?.models) ? json.models : []);
        const models = list
          .map((item) => ({
            id: String(item.id || item.name || '').trim(),
            name: String(item.name || item.id || '').trim(),
          }))
          .filter((item) => item.id)
          .slice(0, 200);
        if (models.length) return { ok: true, source: 'remote', models };
      }
    } catch {
      /* 回退到目录模型 */
    }
  }
  return { ok: true, source: 'catalog', models: fallbackModels };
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

function browseBinary() {
  const name = process.platform === 'win32' ? 'browse.exe' : 'browse';
  return [join(homedir(), '.local', 'bin', name), name].find((candidate) => candidate === name || existsSync(candidate)) || name;
}

function browsePayload(result) {
  if (result && typeof result === 'object' && Array.isArray(result.content)) {
    const text = result.content.find((item) => item?.type === 'text' && typeof item.text === 'string')?.text;
    if (text) {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    }
  }
  return result && typeof result === 'object' ? result : null;
}

/** OpenCode Browse：原生 MCP + 浏览器扩展，直接操作日常浏览器（含登录态）。 */
async function browseStatus({ core }) {
  assertInitialized(core);
  const configured = core.state.mcpServers().some((server) => server.name === 'browse' && server.enabled !== false);
  const installed = existsSync(browseBinary());
  if (!configured) {
    return {
      ok: true,
      installed,
      configured: false,
      connected: false,
      installUrl: 'https://opencode.ai/product/browse',
      sourceUrl: 'https://github.com/anomalyco/browse',
      error: '',
      fix: installed
        ? '打开 https://opencode.ai/product/browse 添加浏览器扩展，然后点「重新检测」。'
        : '先安装 Browse CLI，再打开 https://opencode.ai/product/browse 添加浏览器扩展。',
    };
  }
  if (!installed) {
    return {
      ok: true,
      installed: false,
      configured: true,
      connected: false,
      installUrl: 'https://opencode.ai/product/browse',
      sourceUrl: 'https://github.com/anomalyco/browse',
      error: '',
      fix: '先安装 Browse CLI，再打开 https://opencode.ai/product/browse 添加浏览器扩展。',
    };
  }
  let data = null;
  let error = '';
  try {
    data = browsePayload(await core.mcp.call('browse', 'status', {}));
  } catch (err) {
    // 如果 MCP 已配置但尚未建立连接（例如刚重启或旧路径），尝试重连一次
    if (err?.code === 'mcp_not_connected') {
      try {
        await core.mcp.reload();
        data = browsePayload(await core.mcp.call('browse', 'status', {}));
      } catch (retryErr) {
        error = retryErr.message;
      }
    } else {
      error = err.message;
    }
  }
  const browsers = data?.extension?.browsers || [];
  const browser = browsers.find((item) => item.default) || browsers[0] || null;
  return {
    ok: true,
    installed,
    configured: true,
    connected: Boolean(data?.connected && data?.extension?.connected),
    relay: data?.relay || null,
    extension: data?.extension
      ? {
        connected: Boolean(data.extension.connected),
        version: data.extension.version || '',
        browsers: browsers.map((item) => ({
          id: item.id,
          name: item.name,
          version: item.version || '',
          tabs: Number(item.tabs) || 0,
          default: item.default === true,
        })),
      }
      : null,
    browser: browser
      ? { id: browser.id, name: browser.name, version: browser.version || '', tabs: Number(browser.tabs) || 0 }
      : null,
    installUrl: 'https://opencode.ai/product/browse',
    sourceUrl: 'https://github.com/anomalyco/browse',
    protocolCompatible: data?.extension?.protocolCompatible !== false,
    warning: data?.extension?.protocolCompatible === false ? '浏览器扩展协议不兼容，请更新 browse 扩展' : '',
    error: error || (!data ? 'Browse relay 没有返回状态' : ''),
    fix: error
      ? (/401|token|relay/i.test(error)
        ? '在终端运行 browse restart；如果仍失败，结束旧的 browse.exe serve 进程后重新 browse install --agent none。'
        : '打开 https://opencode.ai/product/browse 添加浏览器扩展，或在扩展里确认已启用，然后点「重新检测」。')
      : (!data ? '运行 browse status --json 检查 relay 和扩展状态。' : ''),
  };
}

/** 执行引擎：本机检测、开关、测试。 */
function listWorkersApi({ core, url }) {
  assertInitialized(core);
  if (!core.workers) return { ok: true, workers: [], options: [], default: '', device: null };
  const force = url.searchParams.get('refresh') === '1';
  const workers = core.workers.list({ force });
  return {
    ok: true,
    workers,
    options: core.workers.options(),
    default: core.workers.config().default || '',
    device: {
      id: core.deviceId,
      name: core.settings?.device?.name || '本机',
      platform: core.settings?.device?.platform || process.platform,
    },
  };
}

function gatewayStatusApi({ core }) {
  assertInitialized(core);
  const status = core.gateway?.status?.() || { running: false };
  return {
    ok: true,
    ...status,
    models: core.gateway ? core.gateway.modelList().slice(0, 30) : [],
  };
}

function updateWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  if (body?.refresh === true) core.workers.detect(def.id, true);
  if (body?.enabled !== undefined) core.workers.setEnabled(def.id, body.enabled !== false);
  if (body?.default !== undefined) {
    core.workers.setDefault(body.default === true ? def.id : 'builtin');
  }
  if (body?.test === true) return { ok: true, worker: core.workers.diagnose(def.id) };
  return {
    ok: true,
    worker: core.workers.status(def.id, body?.refresh === true),
    workers: core.workers.list({ force: body?.refresh === true }),
    default: core.workers.config().default || '',
  };
}

async function installWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  const result = await core.workers.install(def.id);
  return {
    ...result,
    workers: core.workers.list({ force: false }),
    default: core.workers.config().default || '',
  };
}

function loginWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  return core.workers.launchLogin(def.id);
}

async function testWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  return core.workers.testWorker(def.id);
}

async function repairWorkerApi({ core, body }) {
  assertInitialized(core);
  if (!core.workers) throw notFound('执行引擎服务还没准备好');
  const id = String(body?.id || body?.worker || '').trim();
  const def = workerDefinition(id);
  if (!def) throw badRequest(`没有这个执行引擎：${id || '(空)'}`);
  return core.workers.repairWorker(def.id);
}

function listProjectsApi({ core, url }) {
  assertInitialized(core);
  if (!core.projects) return { ok: true, projects: [] };
  const includeArchived = url.searchParams.get('archived') === '1';
  const status = url.searchParams.get('status') || '';
  const query = url.searchParams.get('q') || '';
  const projects = core.projects.list({ includeArchived, status, query }).map((p) => core.projects.enrich(p));
  return { ok: true, projects };
}

function getProjectApi({ core, params }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const project = core.projects.get(params.id);
  if (!project) throw notFound(`没有找到项目：${params.id}`);
  return { ok: true, project: core.projects.enrich(project) };
}

function saveProjectApi({ core, body }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const id = String(body?.id || '').trim();
  const project = id && core.projects.get(id)
    ? core.projects.update(id, body)
    : core.projects.create(body || {});
  return { ok: true, project: core.projects.enrich(project) };
}

function updateProjectApi({ core, params, body }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const project = core.projects.update(params.id, body || {});
  return { ok: true, project: core.projects.enrich(project) };
}

function pinProjectApi({ core, params, body }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const current = core.projects.get(params.id);
  if (!current) throw notFound(`没有找到项目：${params.id}`);
  const pinned = body?.pinned !== undefined ? Boolean(body.pinned) : !current.pinned;
  const project = core.projects.setPinned(params.id, pinned);
  return { ok: true, project: core.projects.enrich(project) };
}

function projectAgentsApi({ core, params, body }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  const action = String(body?.action || 'assign').trim().toLowerCase();
  let project;
  if (action === 'remove') {
    project = core.projects.removeAgent(params.id, body?.agentId || body?.worker || '');
  } else {
    project = core.projects.assignAgent(params.id, body || {});
  }
  return { ok: true, project: core.projects.enrich(project) };
}

function deleteProjectApi({ core, params }) {
  assertInitialized(core);
  if (!core.projects) throw notFound('项目服务还没准备好');
  return core.projects.delete(params.id);
}

/** 正在干活的任务与参与者；侧边栏/任务现场用。 */
function liveApi({ core }) {
  assertInitialized(core);
  const data = core.sessions.list();
  const all = data.allTasks || [];
  const workerFor = (session) => {
    const id = session.worker || '';
    const status = id ? core.workers?.status?.(id) : null;
    const ready = !id || status?.available === true;
    return {
      id: ready ? (id || 'builtin') : 'builtin',
      requested: id,
      label: !id ? '内置' : (status?.name || workerLabel(id)),
      icon: !id ? 'builtin' : (status?.icon || 'custom'),
      color: status?.color || '',
      version: status?.version || '',
      ready,
      note: ready ? '' : (status?.error || session.workerNote || ''),
    };
  };
  const member = (session, isSubagent = false) => {
    const worker = workerFor(session);
    const employee = session.employeeId ? core.team?.get?.(session.employeeId) : null;
    return {
      sessionId: session.id,
      id: session.id,
      title: session.title,
      isSubagent,
      parentId: session.parentId,
      depth: session.depth,
      status: session.status,
      statusLabel: {
        idle: '排队', running: '进行中', waiting: '待决策', review: '待验收',
        done: '已完成', blocked: '卡住', cancelled: '已取消',
      }[session.status] || session.status,
      employeeId: session.employeeId,
      employeeName: session.employeeName,
      employeeAvatar: employee?.avatar || '',
      employeeColor: employee?.color || '',
      roleName: session.roleName,
      worker: worker.id,
      workerLabel: worker.label,
      workerIcon: worker.icon,
      workerColor: worker.color,
      workerVersion: worker.version,
      workerReady: worker.ready,
      workerNote: worker.note || session.workerNote || '',
      workerState: session.workerState || 'idle',
      model: session.workerModel || session.modelLabel || session.model || '',
      modelLabel: session.workerModel || session.modelLabel || session.model || '',
      provider: String(session.workerModel || session.model || '').includes('/')
        ? String(session.workerModel || session.model).split('/')[0]
        : '',
      device: session.device || '',
      rounds: session.rounds,
      maxRounds: session.maxRounds,
      lastLine: session.lastLine,
      startedAt: session.createdAt,
      updatedAt: session.updatedAt,
      active: ['idle', 'running'].includes(session.status),
    };
  };
  const groups = (data.tasks || [])
    .filter((task) => !task.archived && ['idle', 'running', 'waiting', 'review', 'blocked'].includes(task.status))
    .map((task) => {
      const children = all.filter((item) => item.parentId === task.id && !item.archived);
      const members = [member(task, false), ...children.map((child) => member(child, true))];
      const active = members.filter((item) => item.active);
      return {
        id: task.id,
        title: task.title,
        status: task.status,
        device: task.device || '',
        employeeName: task.employeeName,
        model: task.workerModel || task.modelLabel || task.model || '',
        engine: workerFor(task).id,
        engineLabel: workerFor(task).label,
        engineIcon: workerFor(task).icon,
        engineColor: workerFor(task).color,
        active: active.length > 0,
        members,
        activeMembers: active.length,
        subagentCount: children.length,
        updatedAt: task.updatedAt,
        lastLine: task.lastLine,
      };
    })
    .sort((left, right) => Number(right.active) - Number(left.active)
      || String(right.updatedAt).localeCompare(String(left.updatedAt)));
  return {
    ok: true,
    active: groups.filter((group) => group.active).length,
    tasks: groups,
    main: core.chat?.active
      ? {
        id: 'main',
        title: core.state?.displayName?.() || '主助理',
        status: 'running',
        active: true,
        engine: 'builtin',
        engineLabel: '内置',
        engineIcon: 'builtin',
        members: [{
          sessionId: 'main',
          id: 'main',
          title: core.state?.displayName?.() || '主助理',
          status: 'running',
          statusLabel: '进行中',
          worker: 'builtin',
          workerLabel: '内置',
          workerIcon: 'builtin',
          model: core.state?.models?.()?.default
            ? `${core.state.models().default.provider}/${core.state.models().default.model}`
            : '',
          provider: core.state?.models?.()?.default?.provider || '',
          active: true,
        }],
      }
      : null,
  };
}

/** 可选执行引擎：OpenCode CLI 是否可用。 */
function openCodeStatus({ core }) {
  assertInitialized(core);
  return { ok: true, ...(core.opencode?.status?.() || { installed: false }) };
}

function openCodeEnable({ core, body }) {
  assertInitialized(core);
  core.state.set('config/opencode/enabled', body?.enabled !== false);
  core.opencode?.detect?.(true);
  if (core.opencode) {
    core.opencode.apiCheckedAt = 0;
    core.opencode.apiReady = false;
  }
  return { ok: true, ...(core.opencode?.status?.() || { installed: false }) };
}

async function openCodeSync({ core, body }) {
  assertInitialized(core);
  const sid = String(body?.sid || '');
  if (!sid || !core.sessions.get(sid)) throw notFound('会话不存在');
  return { ok: true, ...(await core.sessions.syncOpenCodeSession(sid, { merge: true })) };
}

/** 一键把 browse MCP 接入这个 Harness；扩展配对仍由用户在浏览器里完成。 */
async function browseConnect({ core }) {
  assertInitialized(core);
  core.state.upsertMcp({
    name: 'browse',
    transport: 'stdio',
    command: browseBinary(),
    args: ['mcp'],
    enabled: true,
    autoApprove: false,
    description: 'OpenCode Browse：操作你日常浏览器的登录态',
  });
  core.audit.append({ actor: 'local', action: 'browse.connect', target: 'browse' });
  await core.mcp.reload();
  return { ok: true, ...(await browseStatus({ core })) };
}

async function stopBrowseRelay() {
  try {
    if (process.platform === 'win32') {
      const script = "Get-CimInstance Win32_Process -Filter \"Name='browse.exe'\" | Where-Object { $_.CommandLine -match 'serve' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }";
      await execFileAsync('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 10_000, windowsHide: true });
    } else {
      await execFileAsync('sh', ['-c', "pkill -f 'browse.*serve' || true"], { timeout: 10_000 });
    }
  } catch {
    /* 没有 relay 或没有权限时忽略 */
  }
}

/** 一键修 Browse：先 restart；401/未连接时停掉旧 relay 再 install 配对。 */
async function browseRepair({ core }) {
  assertInitialized(core);
  const bin = browseBinary();
  const run = async (args, timeout = 30_000) => {
    try {
      const { stdout, stderr } = await execFileAsync(bin, args, { timeout, windowsHide: true });
      return { ok: true, output: String(stdout || stderr || '').trim() };
    } catch (err) {
      return { ok: false, output: String(err?.stdout || err?.stderr || err?.message || '').trim() };
    }
  };
  let repaired = await run(['restart']);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  let status = await browseStatus({ core }).catch(() => null);
  if (!repaired.ok || !status?.connected) {
    await stopBrowseRelay();
    repaired = await run(['install', '--agent', 'none', '--wait-seconds', '15'], 45_000);
    await new Promise((resolve) => setTimeout(resolve, 800));
    status = await browseStatus({ core }).catch(() => null);
  }
  core.audit.append({ actor: 'local', action: 'browse.repair', target: 'browse', ok: Boolean(status?.connected), detail: { output: repaired.output } });
  return { ok: true, ...(status || {}), output: repaired.output };
}

async function builtinBrowserStatus({ core }) {
  assertInitialized(core);
  if (!core.builtinBrowser?.available) {
    return { ok: true, available: false, visible: false, url: '', title: '' };
  }
  return { ok: true, available: true, ...(await core.builtinBrowser.status()) };
}

async function builtinBrowserAction({ core, body }) {
  assertInitialized(core);
  if (!core.builtinBrowser?.available) {
    throw new N0tsError('内置浏览器只在桌面版可用', { code: 'builtin_browser_unavailable', status: 503 });
  }
  const action = String(body?.action || '').toLowerCase();
  const args = body?.args && typeof body.args === 'object' ? body.args : {};
  const bridge = core.builtinBrowser;
  if (action === 'navigate') return { ok: true, result: await bridge.navigate(String(args.url || '')) };
  if (action === 'snapshot') return { ok: true, result: await bridge.snapshot() };
  if (action === 'click') return { ok: true, result: await bridge.click(String(args.ref || args.selector || '')) };
  if (action === 'fill') return { ok: true, result: await bridge.fill(String(args.ref || args.selector || ''), String(args.value ?? '')) };
  if (action === 'screenshot') return { ok: true, result: await bridge.screenshot() };
  if (action === 'status') return { ok: true, result: await bridge.status() };
  if (action === 'close') return { ok: true, result: await bridge.close() };
  if (['back', 'forward', 'reload'].includes(action)) return { ok: true, result: await bridge[action]() };
  throw badRequest(`不支持的内置浏览器动作：${action}`);
}

const WORKSPACE_SKIP_DIRS = new Set(['node_modules', '.git', '.next', '.nuxt', '__pycache__', '.venv', 'venv', 'target']);

function resolveWorkspaceRoot(core) {
  const configured = String(core.state.get('config/workspace', '') || '').trim();
  const fallback = core.paths?.workspace || core.paths?.home || process.cwd();
  const root = resolve(configured || fallback);
  return existsSync(root) ? root : resolve(process.cwd());
}

function resolveInsideWorkspace(root, relPath = '') {
  const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const target = resolve(root, cleanRel || '.');
  const normRoot = root.endsWith(sep) ? root : `${root}${sep}`;
  if (target !== root && !target.startsWith(normRoot)) {
    throw badRequest('路径超出工作区范围');
  }
  return target;
}

let prevCpuTimes = null;
function sampleCpuPercent() {
  const list = cpus();
  let idle = 0;
  let total = 0;
  for (const c of list) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  const prev = prevCpuTimes;
  prevCpuTimes = { idle, total };
  if (!prev || total <= prev.total) return 0;
  const diffTotal = total - prev.total;
  const diffIdle = idle - prev.idle;
  return Math.max(0, Math.min(100, Math.round((1 - diffIdle / diffTotal) * 100)));
}

function systemMetricsApi({ core }) {
  assertInitialized(core);
  const totalBytes = totalmem();
  const freeBytes = freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const memPct = totalBytes ? Math.round((usedBytes / totalBytes) * 100) : 0;
  const cpuPct = sampleCpuPercent();
  const schedules = (core.scheduler?.list?.() || []).filter((s) => s.enabled !== false);
  const channels = (core.channels?.list?.() || []).map((c) => ({
    id: c.id || c.platform,
    name: c.name || c.platform,
    platform: c.platform,
    connected: c.connected !== false && c.enabled !== false,
  }));
  return {
    ok: true,
    cpuPct,
    cpuCores: cpus().length,
    memPct,
    memUsedGb: Number((usedBytes / (1024 ** 3)).toFixed(1)),
    memTotalGb: Number((totalBytes / (1024 ** 3)).toFixed(1)),
    uptimeSec: Math.round(process.uptime()),
    scheduleCount: schedules.length,
    nextSchedule: schedules[0] ? { name: schedules[0].name || schedules[0].id, cron: schedules[0].cron || schedules[0].human || '' } : null,
    channels,
  };
}

function workspaceDiffApi({ core, url }) {
  assertInitialized(core);
  const requestedWorkdir = String(url.searchParams.get('workdir') || '').trim();
  // 没有显式传入项目目录时，绝不默认暴露软件自身源码目录的 Git 变更
  if (!requestedWorkdir) {
    return { ok: true, isGit: false, noProject: true, root: '', branch: '', files: [], diff: '' };
  }
  if (!existsSync(requestedWorkdir)) {
    return { ok: true, isGit: false, root: requestedWorkdir, branch: '', files: [], diff: '' };
  }
  const root = requestedWorkdir;
  const targetFile = String(url.searchParams.get('file') || '').trim();
  const git = (args) => {
    try {
      return execFileSync('git', args, {
        cwd: root,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 4000,
        maxBuffer: 2 * 1024 * 1024,
      });
    } catch {
      return null;
    }
  };
  const inside = git(['rev-parse', '--is-inside-work-tree']);
  if (inside === null || inside.trim() !== 'true') {
    return { ok: true, isGit: false, root, branch: '', files: [], diff: '' };
  }
  const branch = (git(['symbolic-ref', '--short', 'HEAD']) || git(['rev-parse', '--abbrev-ref', 'HEAD']) || 'main').trim();
  const statusOut = git(['status', '--porcelain=v1', '-uall']) || '';
  const numstatOut = (git(['diff', '--numstat']) || '') + '\n' + (git(['diff', '--cached', '--numstat']) || '');
  const statMap = new Map();
  for (const line of numstatOut.split(/\r?\n/)) {
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const added = Number(parts[0]) || 0;
    const deleted = Number(parts[1]) || 0;
    const file = parts[2].trim();
    const prev = statMap.get(file) || { added: 0, deleted: 0 };
    statMap.set(file, { added: prev.added + added, deleted: prev.deleted + deleted });
  }
  const files = [];
  for (const rawLine of statusOut.split(/\r?\n/)) {
    if (!rawLine || rawLine.length < 4) continue;
    const code = rawLine.slice(0, 2);
    const rel = rawLine.slice(3).trim().replace(/^"|"$/g, '');
    const st = code.includes('?') ? '?' : code.includes('D') ? 'D' : code.includes('A') ? 'A' : 'M';
    const counts = statMap.get(rel) || { added: 0, deleted: 0 };
    files.push({ path: rel, status: st, added: counts.added, deleted: counts.deleted });
  }
  let diff = '';
  if (targetFile) {
    diff = git(['diff', 'HEAD', '--', targetFile]) || git(['diff', '--', targetFile]) || '';
    if (!diff) {
      const full = join(root, targetFile);
      if (existsSync(full)) {
        try {
          const content = readFileSync(full, 'utf8').slice(0, 80_000);
          diff = content.split(/\r?\n/).map((l) => `+${l}`).join('\n');
        } catch {
          diff = '';
        }
      }
    }
  }
  return { ok: true, isGit: true, root, branch, files: files.slice(0, 200), diff: diff.slice(0, 120_000) };
}

function workspaceGitInitApi({ core, body }) {
  assertInitialized(core);
  const workdir = String(body?.workdir || '').trim();
  if (!workdir || !existsSync(workdir)) {
    throw badRequest('项目目录不存在，无法初始化 Git 仓库');
  }
  try {
    execFileSync('git', ['init'], {
      cwd: workdir,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000,
    });
  } catch (err) {
    throw badRequest(`初始化 Git 失败：${err?.message || err}`);
  }
  return { ok: true, workdir };
}

function workspaceTreeApi({ core, url }) {
  assertInitialized(core);
  const root = resolveWorkspaceRoot(core);
  const relDir = String(url.searchParams.get('dir') || '').trim();
  const targetDir = resolveInsideWorkspace(root, relDir);
  if (!existsSync(targetDir)) throw notFound('目录不存在');
  const stat = statSync(targetDir);
  if (!stat.isDirectory()) throw badRequest('目标不是目录');
  const raw = readdirSync(targetDir, { withFileTypes: true });
  const entries = [];
  for (const dirent of raw) {
    if (dirent.isDirectory() && WORKSPACE_SKIP_DIRS.has(dirent.name) && !relDir) continue;
    const full = join(targetDir, dirent.name);
    const rel = full.slice(root.length).replace(/^[\\/]+/, '').replace(/\\/g, '/');
    let size = 0;
    try {
      if (dirent.isFile()) size = statSync(full).size;
    } catch { /* ignore */ }
    entries.push({
      name: dirent.name,
      path: rel,
      type: dirent.isDirectory() ? 'dir' : 'file',
      size,
    });
  }
  entries.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
  return { ok: true, root, dir: relDir, entries: entries.slice(0, 300) };
}

function workspaceFileApi({ core, url }) {
  assertInitialized(core);
  const root = resolveWorkspaceRoot(core);
  const relPath = String(url.searchParams.get('path') || '').trim();
  if (!relPath) throw badRequest('请提供文件路径');
  const target = resolveInsideWorkspace(root, relPath);
  if (!existsSync(target)) throw notFound('文件不存在');
  const stat = statSync(target);
  if (!stat.isFile()) throw badRequest('目标不是文件');
  const maxBytes = 512 * 1024;
  if (stat.size > maxBytes) {
    return { ok: true, path: relPath, size: stat.size, tooLarge: true, binary: false, content: '' };
  }
  const buf = readFileSync(target);
  const sampleLen = Math.min(buf.length, 4096);
  let binary = false;
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) {
      binary = true;
      break;
    }
  }
  if (binary) {
    return { ok: true, path: relPath, size: stat.size, binary: true, tooLarge: false, content: '' };
  }
  return {
    ok: true,
    path: relPath,
    size: stat.size,
    ext: extname(target).slice(1).toLowerCase(),
    binary: false,
    tooLarge: false,
    content: buf.toString('utf8'),
  };
}

function listAudit({ core, url }) {
  assertInitialized(core);
  return { ok: true, entries: core.audit.tail(Number(url.searchParams.get('limit')) || 100) };
}

/** 本机累计用量：按已保存消息里的 usage 汇总，不包含供应商后台的隐藏成本。 */
function usageStats({ core }) {
  assertInitialized(core);
  // 主窗口和设置页会频繁刷新；5 秒内复用同一份统计，避免反复扫全量消息。
  if (core._usageCache && Date.now() - core._usageCache.at < 5000) return core._usageCache.value;
  const entries = core.memory?.list?.({ prefix: 'thread/msg/', limit: 100_000 }) || [];
  const sessions = new Map();
  for (const key of core.state.keys('session/')) {
    const session = core.state.get(key, null);
    if (session?.id) sessions.set(session.id, session);
  }
  let input = 0;
  let output = 0;
  let messages = 0;
  const models = new Map();
  const byEmployee = new Map();
  const byProject = new Map();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let todayInput = 0;
  let todayOutput = 0;
  const add = (map, key, value) => {
    const current = map.get(key) || { input: 0, output: 0, messages: 0 };
    current.input += value.input;
    current.output += value.output;
    current.messages += value.messages;
    map.set(key, current);
  };
  for (const entry of entries) {
    const message = entry?.value;
    const usage = message?.usage;
    if (!usage) continue;
    const inTokens = Number(usage.input ?? usage.prompt_tokens ?? 0) || 0;
    const outTokens = Number(usage.output ?? usage.completion_tokens ?? 0) || 0;
    const value = { input: inTokens, output: outTokens, messages: 1 };
    input += inTokens;
    output += outTokens;
    messages += 1;
    if (Date.parse(message.at || entry.updatedAt || 0) >= today.getTime()) {
      todayInput += inTokens;
      todayOutput += outTokens;
    }
    const model = String(message.model || 'unknown');
    add(models, model, value);
    const session = sessions.get(String(message.sessionId || 'main'));
    const employee = session?.employeeName || (message.sessionId && message.sessionId !== 'main' ? '未分配员工' : '主助理');
    add(byEmployee, employee, value);
    const project = session?.workdir
      ? basename(String(session.workdir).replace(/[\\/]+$/, '')) || '未命名项目'
      : (session?.kind === 'task' ? '未指定项目' : '主对话');
    add(byProject, project, value);
  }
  const rows = (map) => [...map.entries()]
    .map(([name, value]) => ({ name, ...value, total: value.input + value.output }))
    .sort((left, right) => right.total - left.total)
    .slice(0, 20);
  const value = {
    ok: true,
    input,
    output,
    messages,
    today: { input: todayInput, output: todayOutput },
    models: rows(models).map((item) => ({ ...item, model: item.name })),
    byEmployee: rows(byEmployee),
    byProject: rows(byProject),
  };
  core._usageCache = { at: Date.now(), value };
  return value;
}

function getBriefs({ core }) {
  assertInitialized(core);
  return {
    ok: true,
    briefs: core.state.briefs(),
    schedules: (core.scheduler?.list?.() || []).filter((schedule) => schedule.executor === 'proactive'),
  };
}

function updateBriefs({ core, body }) {
  assertInitialized(core);
  const briefs = core.state.updateBriefs(body || {});
  core.syncBriefSchedules?.();
  core.kick?.();
  return { ok: true, briefs, schedules: (core.scheduler?.list?.() || []).filter((schedule) => schedule.executor === 'proactive') };
}

async function runBriefNow({ core, body }) {
  assertInitialized(core);
  const kind = ['morning', 'daily', 'weekly'].includes(String(body?.kind)) ? String(body.kind) : 'daily';
  const message = await core.proactive?.runBrief(kind, { force: true });
  return { ok: true, kind, message };
}

async function getRoundtable({ core }) {
  assertInitialized(core);
  return {
    ok: true,
    config: core.state.roundtable(),
    models: (await core.roundtable?.models?.()) || [],
    usage: core.roundtable?.usageToday?.() || { date: '', tokens: 0, runs: 0 },
    rules: core.state.decisionRules(),
    recent: core.state.decisionLog(),
  };
}

async function updateRoundtable({ core, body }) {
  assertInitialized(core);
  const config = core.state.updateRoundtable(body || {});
  return {
    ok: true,
    config,
    models: (await core.roundtable?.models?.()) || [],
    usage: core.roundtable?.usageToday?.() || { date: '', tokens: 0, runs: 0 },
    rules: core.state.decisionRules(),
    recent: core.state.decisionLog(),
  };
}

async function runRoundtable({ core, body }) {
  assertInitialized(core);
  const result = await core.roundtable.run({
    question: body?.question,
    context: body?.context,
    options: body?.options,
    stakes: body?.stakes,
    seats: body?.seats,
    rounds: body?.rounds,
    models: body?.models,
    sessionId: 'main',
  });
  try {
    const message = core.chat.append({
      id: `msg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      role: 'assistant',
      kind: 'text',
      text: result.summary,
      roundtable: result,
      at: new Date().toISOString(),
      deviceId: core.deviceId,
      usage: result.usage,
    });
    core.chat.emit({ type: 'message', message });
  } catch {
    /* 结果已经返回 */
  }
  return { ok: true, result };
}

function getDecisions({ core }) {
  assertInitialized(core);
  return {
    ok: true,
    rules: core.state.decisionRules(),
    recent: core.state.decisionLog(),
  };
}

function addDecisionRuleApi({ core, body }) {
  assertInitialized(core);
  const question = String(body?.question || '').trim();
  if (!question) throw badRequest('缺少决策问题');
  const rule = core.state.addDecisionRule({
    mode: body?.mode,
    question,
    recommendation: body?.recommendation,
  });
  core.kick();
  return { ok: true, rule, rules: core.state.decisionRules() };
}

function removeDecisionRuleApi({ core, url }) {
  assertInitialized(core);
  const id = url.searchParams.get('id');
  if (!id) throw badRequest('缺少规则 id');
  const rules = core.state.removeDecisionRule(id);
  core.kick();
  return { ok: true, rules };
}

function permissionsSummary({ core }) {
  assertInitialized(core);
  const policy = core.state.policy();
  const devices = (core.peers?.peers?.() || []).map((device) => ({
    id: device.id,
    name: device.name,
    platform: device.platform || '',
    online: device.online !== false,
    self: device.id === core.deviceId,
    role: device.role || 'device',
    capabilities: {
      files: true,
      shell: !['android'].includes(String(device.platform || '').toLowerCase()),
      browser: !['android'].includes(String(device.platform || '').toLowerCase()),
      phone: String(device.platform || '').toLowerCase() === 'android',
    },
  }));
  const approvals = core.sessions?.listApprovals?.() || core.chat?.listApprovals?.() || [];
  return {
    ok: true,
    mode: core.mode,
    workspace: core.state.get('config/workspace', '') || core.paths?.home || '',
    autoApprove: core.state.get('config/autoApprove', false) === true,
    policy,
    devices,
    approvals: {
      count: approvals.length,
      items: approvals.slice(0, 20),
    },
    summary: {
      workspaceWrites: '自动执行',
      outsideWorkspace: policy.onMiss === 'deny' ? '拒绝' : '需要批准',
      crossDevice: '需要批准',
      phoneWrites: '需要批准',
      configChanges: '需要批准',
      fullAccess: core.state.get('config/autoApprove', false) === true,
    },
  };
}

function listFileHistory({ core, url }) {
  assertInitialized(core);
  const path = String(url.searchParams.get('path') || '').trim();
  return {
    ok: true,
    items: core.fileHistory?.list({
      path,
      taskId: String(url.searchParams.get('taskId') || ''),
      sessionId: String(url.searchParams.get('sessionId') || ''),
      limit: Number(url.searchParams.get('limit')) || 50,
    }) || [],
  };
}

async function getFileHistory({ core, params }) {
  assertInitialized(core);
  return { ok: true, ...(await core.fileHistory.diff(params.id)) };
}

async function restoreFileHistory({ core, params, body }) {
  assertInitialized(core);
  const record = await core.fileHistory.restore(params.id, { force: body?.force === true });
  return { ok: true, record };
}

/**
 * 老版本手机截图走过 Windows 文本管道，PNG 里的 \n 被写成 \r\n。
 * 已经存进 CAS 的坏图不重传，读出来时修一次即可。
 */
function repairTextModePng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 10) return buffer;
  if (buffer.subarray(0, 9).toString('hex') !== '89504e470d0d0a1a0d') return buffer;
  return Buffer.from(buffer.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
}

async function getBlob({ core, params, res }) {
  assertInitialized(core);
  let buffer;
  if (core.blobs.has(params.sha)) {
    buffer = core.blobs.read(params.sha);
  } else {
    // 本机没有：去集群里找（另一台电脑发的图片，手机/服务器也能看到）。
    buffer = await core.fetchBlobFromCluster?.(params.sha);
    if (!buffer) throw notFound('文件不存在');
  }
  buffer = repairTextModePng(buffer);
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

/** 给「跨设备取附件」用的 base64 版本（JSON 通道传不了裸二进制）。 */
function getBlobBase64({ core, params }) {
  assertInitialized(core);
  const buffer = core.blobs.read(params.sha);
  return { ok: true, sha: params.sha, bytes: buffer.length, base64: buffer.toString('base64') };
}

/** 一键导出备份到软件目录旁边。 */
function createBackup({ core, body }) {
  assertInitialized(core);
  if (core.backups && !body?.out) {
    return core.backups.runNow('manual').then((result) => {
      if (!result) throw new N0tsError('备份正在进行中', { code: 'backup_busy', status: 409 });
      core.audit.append({ actor: 'local', action: 'backup.export', target: result.path });
      return { ok: true, path: result.path, manifest: result.manifest, settings: core.backups.settings(), backups: core.backups.list() };
    });
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fallback = join(dirname(core.home), `${basename(core.home)}-backup-${stamp}`);
  const out = String(body?.out || '').trim() || fallback;
  const manifest = exportHarness({ home: core.home, out, harnessName: core.state?.profile?.().name });
  core.audit.append({ actor: 'local', action: 'backup.export', target: out });
  return { ok: true, path: out, manifest };
}

function restoreBackup({ core, body }) {
  assertInitialized(core);
  const target = String(body?.path || '').trim();
  const item = (core.backups?.list() || []).find((entry) => entry.path === target);
  if (!item) throw badRequest('只能恢复备份列表里的目录');
  const manifest = importHarness({ from: item.path, home: core.home, force: true });
  core.audit.append({ actor: 'local', action: 'backup.restore', target: item.path });
  return {
    ok: true,
    manifest,
    restartRequired: true,
    note: '恢复完成。请重启 NutBot，让恢复的数据生效。',
  };
}

function backupSettings({ core }) {  assertInitialized(core);
  return { ok: true, settings: core.backups.settings(), backups: core.backups.list() };
}

function updateBackupSettings({ core, body }) {
  assertInitialized(core);
  const settings = core.backups.update(body || {});
  return { ok: true, settings, backups: core.backups.list() };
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
    ['flow.event', forward('flow.event')],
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
  if (file !== WEB_DIR && !file.startsWith(`${WEB_DIR}${sep}`)) {
    sendJson(res, 403, { ok: false, error: { code: 'forbidden', message: '非法路径' } });
    return true;
  }
  if (!existsSync(file) || !statSync(file).isFile()) {
    // 页面 / 脚本本身缺失时给一个能看懂的错误页；接口和资源请求仍然返回 JSON。
    if (String(req.headers.accept || '').includes('text/html')) {
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8"><title>界面文件缺失</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#131511;color:#ebebeb;font:14px 'Microsoft YaHei',sans-serif"><div style="padding:28px 32px;border:2px solid #333333;background:#1b1e18;box-shadow:6px 6px 0 #000"><b style="display:block;margin-bottom:8px">界面文件缺失</b><span style="color:#bababa">请重新启动坚果助手；如果仍然出现，请重新安装或重新解压软件。</span></div></body>`);
      return true;
    }
    sendJson(res, 404, { ok: false, error: { code: 'not_found', message: '文件不存在' } });
    return true;
  }
  const ext = extname(file).toLowerCase();
  const stat = statSync(file);
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const versioned = /\?v=/.test(String(req.url || ''));
  const isHtml = ext === '.html' || relative === 'index.html';
  const cache = isHtml
    ? 'no-cache'
    : versioned
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=86400';
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { etag, 'cache-control': cache });
    res.end();
    return true;
  }
  const compressible = ['.js', '.css', '.html', '.svg', '.json', '.webmanifest', '.txt', '.map'].includes(ext);
  const gzip = compressible && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    etag,
    'cache-control': cache,
    'content-security-policy':
      "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'self'",
    'x-frame-options': 'SAMEORIGIN',
    'x-content-type-options': 'nosniff',
    ...(gzip ? { 'content-encoding': 'gzip', vary: 'Accept-Encoding' } : { 'content-length': stat.size }),
  });
  const stream = createReadStream(file);
  if (gzip) stream.pipe(createGzip()).pipe(res);
  else stream.pipe(res);
  return true;
}

/* -------------------------------- 工具 -------------------------------- */

/**
 * 这次 API 调用该记在谁名下。
 * 只有内核自己转发的请求会带 `x-n0ts-actor`（见 core.localFetch），
 * 普通本机请求没有这个头，仍然记成 local。
 */
function auditActor(req) {
  const value = String(req?.headers?.['x-n0ts-actor'] || '').trim();
  return value ? value.slice(0, 100) : 'local';
}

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

function shouldRequireJson(req, url) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return false;
  // 裸二进制上传。
  if (url?.pathname === '/api/blobs') return false;
  // 渠道 webhook 用原始 body 做 HMAC，签名方不一定带 JSON Content-Type。
  if (/^\/api\/channels\/[^/]+\/inbound$/.test(url?.pathname || '')) return false;
  return true;
}

function assertJsonContentType(req) {
  const type = String(req.headers['content-type'] || '').toLowerCase();
  if (/^application\/json\b/.test(type)) return;
  throw new N0tsError('请求体必须是 JSON（Content-Type: application/json）', {
    code: 'unsupported_media_type',
    status: 415,
  });
}

function parseJson(raw) {
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw badRequest('请求体不是合法 JSON');
  }
}

/* ------------------------------- 工具 ------------------------------- */

function requestIp(req) {
  // 默认只用 socket 地址；只有来源在受信代理列表里才读 X-Forwarded-For。
  return clientIpFrom(req, trustedProxyListNow());
}

function rateLimited(retryAfterMs) {
  const seconds = Math.max(1, Math.ceil((Number(retryAfterMs) || 1000) / 1000));
  return new N0tsError(`请求过于频繁，请 ${seconds} 秒后再试`, {
    code: 'rate_limited',
    status: 429,
  });
}

export { nextRun, parseCron };
