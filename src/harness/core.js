/**
 * Harness 内核：把身份、共享状态、任务、同步、定时装在一起。
 *
 * 三种形态共用同一套状态模型：
 *   peer    —— 局域网内设备直连（地址 + 加入密码）
 *   server  —— 中心服务器，设备用「地址 + 密码」加入，服务器负责中继
 *   client  —— 连接到服务器，只做出站连接
 *
 * 状态永远以 op log 为准，所以三种形态之间可以迁移：局域网直连的 Harness
 * 也能把状态同步到服务器上。
 */
import { EventEmitter } from 'node:events';
import { PeerManager } from './peers.js';
import { PeerServer } from './peer-server.js';
import { ScheduleRunner } from './scheduler.js';
import { TaskService } from './tasks.js';
import { runTask } from './runner.js';
import { AuditLog } from './audit.js';
import { HarnessState } from './state.js';
import { NonceCache, peerRequest } from './pairing.js';
import { LinkServer } from './link-server.js';
import { ServerLink } from './link-client.js';
import { DiscoveryService } from './discovery.js';
import { SessionService } from './session-service.js';
import { TeamService } from './team.js';
import { ModelRequestTracker } from './model-requests.js';
import { OpenCodeWorker } from './opencode.js';
import { WorkerService } from './workers/service.js';
import { GatewayService } from './gateway.js';
import { ensureMainSession } from './sessions.js';
import { PhoneBridge } from './phone.js';

import { AgentMirror } from './mirror.js';
import { OfflineQueue } from './queue.js';
import { McpManager } from './mcp.js';
import { ChannelService } from './channels.js';
import { createDeviceTools } from './device-tools.js';
import { ProactiveService } from './proactive.js';
import { EventAutomation } from './events.js';
import { BalanceMonitor } from './balance-monitor.js';
import { RoundtableService } from './roundtable.js';
import { FileHistory } from './file-history.js';
import { VoiceService } from './voice.js';
import { FlowService } from './flows.js';
import { ProjectService } from './projects.js';
import { generateServerCredentials, joinWithPassword, verifyJoinPassword, deriveJoinKey } from './join.js';
import { buildRekey, pushRekeyPackages, recoverKeyFrom, applyRekeyPackage, isRekeyError, rotateDeviceKey, DEVICE_KEY_ROTATE_PATH } from './rekey.js';
import { ChatOutbox } from './outbox.js';
import { JoinService } from './join-service.js';
import { BackupService } from './backup-service.js';
import { BlobStore } from '../memory/blobs.js';
import { MemoryService } from '../memory/service.js';
import {
  DEFAULT_PORT,
  VERSION,
  createLocalSettings,
  currentEpoch,
  ensureDirs,
  loadLocalSettings,
  localEndpoint,
  platformInfo,
  primaryAddress,
  saveLocalSettings,
} from '../core/config.js';
import { badRequest, conflict, N0tsError } from '../core/errors.js';
import { randomId } from '../core/ids.js';
import { createLogger } from '../core/logger.js';
import { generateDeviceKeys, keyFingerprint, open as openEnvelope, seal as sealEnvelope, sharedKey } from '../core/e2e.js';

/** 工具名/设备 id 里只保留字母数字下划线，避免模型看到奇怪的键名。 */
function toolKeyPart(value) {
  return String(value || '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40);
}

export class HarnessCore {  /**
   * @param {{ home?: string, appDir?: string, logger?: any }} [options]
   */
  constructor(options = {}) {
    this.logger = options.logger || createLogger('harness');
    const loaded = loadLocalSettings({ home: options.home });
    this.home = loaded.home;
    /** 软件所在目录：默认工作区等“用户产物”优先放这里，而不是 home 数据目录。 */
    this.appDir = options.appDir || process.env.N0TS_APP_DIR || process.cwd();
    this.paths = ensureDirs(loaded.paths);
    this.settings = loaded.settings;
    this.port = Number(options.port) || this.settings?.network?.port || DEFAULT_PORT;
    this.events = new EventEmitter();
    this.nonces = new NonceCache();

    this.memory = null;
    this.state = null;
    this.tasks = null;
    this.peers = null;
    this.scheduler = null;
    this.peerServer = null;
    this.blobs = null;
    this.audit = null;
    this.chat = null;
    this.gateway = null;
    this.opencode = null;
    this.workers = null;
    this.deviceTools = null;
    /** @type {{ available?: boolean, navigate?: Function, snapshot?: Function, click?: Function, fill?: Function, inspect?: Function, screenshot?: Function, status?: Function, close?: Function, back?: Function, forward?: Function, reload?: Function } | null} */
    this.builtinBrowser = null;
    this.proactive = null;
    this.voice = null;
    this.linkServer = null;
    /** @type {{ login: any, loginFail: any, phonePair: any } | null} */
    this.rateLimit = null;
    this.serverLink = null;
    this.discovery = null;
    this.activated = false;
  }

  get initialized() {
    return Boolean(this.settings);
  }

  get mode() {
    return this.settings?.mode || 'peer';
  }

  get deviceId() {
    return this.settings?.device?.id || '';
  }

  /**
   * 这台设备是不是「大脑」。
   * 客户端模式由服务器当大脑；其余模式（单机 / 局域网 / 服务器本机）本机就是大脑。
   */
  get brain() {
    // 本地优先：无论是否连接服务器，本机都能独立运行；服务器只负责同步。
    return 'local';
  }

  /** 本机大脑是否可用；服务器离线不影响本地对话。 */
  get brainReachable() {
    return Boolean(this.initialized);
  }

  invalidateMcpCache() {
    this.mcpRemoteCache = null;
  }

  /**
   * 把「绑定在其它设备上的 MCP 工具」也并进大脑的工具表。
   * 只有服务器（或集群里的协调者）需要；通过 /peer/rpc 走目标设备的 /api/mcp/tools 与 /api/mcp/call，
   * 传输沿用现有的签名/加密通道，不额外开端口。
   */
  async remoteMcpTools() {
    if (this.mode !== 'server') return {};
    const cache = this.mcpRemoteCache;
    if (cache && Date.now() - cache.at < 300_000) return cache.tools;

    const devices = (this.state.devices?.() || []).filter((device) => device.id !== this.deviceId);
    const tools = {};
    await Promise.all(
      devices.map(async (device) => {
        try {
          const data = await this.rpc(device.id, 'GET', '/api/mcp/tools');
          for (const entry of data?.tools || []) {
            const key = `mcp_${toolKeyPart(device.id)}_${toolKeyPart(entry.server)}_${toolKeyPart(entry.name)}`;
            tools[key] = {
              description: `[MCP:${entry.server}@${device.name || device.id}] ${entry.description || ''}`.slice(0, 500),
              approval: !entry.readOnly,
              parameters: entry.parameters || { type: 'object', properties: {} },
              run: async (args) => this.rpc(device.id, 'POST', '/api/mcp/call', {
                server: entry.server,
                tool: entry.name,
                args: args || {},
              }),
            };
          }
        } catch {
          // 设备离线，或旧版本没有 /api/mcp/tools；下一轮再试
        }
      }),
    );
    this.mcpRemoteCache = { at: Date.now(), tools };
    return tools;
  }

  async boot() {
    if (this.initialized) await this.activate();
    return this;
  }

  /**
   * 未初始化时也能被局域网发现（用于「加入已有 Harness」的附近设备列表）。
   * 初始化后 activate 会换成本机真实身份。
   */
  startDiscovery() {
    if (this.discovery) return;
    if (process.env.N0TS_DISCOVERY === '0') return;
    const info = platformInfo();
    const settings =
      this.settings ||
      {
        harnessId: '',
        device: { id: randomId('dev', 10), name: info.hostname || '这台电脑', platform: info.platform },
        network: { port: this.port },
        mode: 'peer',
      };
    this.discovery = new DiscoveryService({
      settings,
      logger: this.logger.child('discovery'),
      onUpdate: () => this.events.emit('discovery.updated', { at: Date.now() }),
    });
    this.discovery.start();
  }

  /**
   * 创建新 Harness。
   * @param {{ name?: string, deviceName?: string, mode?: 'peer'|'server', password?: string, joinPassword?: string, publicUrl?: string, userName?: string, persona?: any, proactive?: any, model?: any, allowOpenJoin?: boolean }} [options]
   */
  async initialize(options = {}) {
    if (this.initialized) throw conflict('这台设备已经属于一个 Harness');
    const mode = options.mode === 'server' ? 'server' : 'peer';
    if (mode === 'server' && !options.password) throw badRequest('主机模式需要设置密码');

    const settings = createLocalSettings({
      mode,
      port: this.port,
      deviceName: options.deviceName,
      advertiseHost: process.env.N0TS_ADVERTISE_HOST || '',
      publicUrl: options.publicUrl || '',
      allowOpenJoin: options.allowOpenJoin === true,
    });
    if (mode === 'server') {
      Object.assign(settings, generateServerCredentials(options.password));
      settings.publicUrl = options.publicUrl || '';
    } else if (options.joinPassword) {
      Object.assign(settings, generateServerCredentials(options.joinPassword));
    }
    settings.workdir = this.paths.home;
    this.settings = settings;
    this.port = settings.network.port;
    await this.activate({ fresh: true, save: true, name: options.name });

    // 首次引导的答案：助手名字、你的昵称、性格、主动交互开关。
    if (options.userName) this.state.updateIdentity({ userName: options.userName });
    if (options.persona && typeof options.persona === 'object') {
      const patch = {};
      for (const key of ['tone', 'warmth', 'boundaries', 'systemPrompt']) {
        if (options.persona[key] === undefined) continue;
        patch[key] = key === 'systemPrompt'
          ? String(options.persona[key]).slice(0, 1000)
          : String(options.persona[key]).slice(0, 4000);
      }
      if (patch.warmth && !['warm', 'neutral', 'professional'].includes(patch.warmth)) {
        delete patch.warmth;
      }
      if (Object.keys(patch).length) this.state.updatePersona(patch);
    }
    if (options.proactive && typeof options.proactive === 'object') {
      this.state.updateProactive(options.proactive);
    }
    // 首次引导里选的模型：直接写进共享状态，后续所有设备共用。
    if (options.model?.providerId && options.model?.apiKey && options.model?.model) {
      const model = options.model;
      const provider = {
        name: String(model.providerName || model.providerId).slice(0, 80),
        baseURL: String(model.baseURL || '').replace(/\/+$/, ''),
        kind: model.kind || 'openai',
        apiKey: String(model.apiKey).slice(0, 400),
        custom: Boolean(model.custom),
        models:
          Array.isArray(model.models) && model.models.length
            ? model.models.slice(0, 200).map((item) => ({ id: String(item.id), name: String(item.name || item.id) }))
            : [{ id: String(model.model), name: String(model.model) }],
        updatedAt: new Date().toISOString(),
      };
      this.state.setModels({
        default: { provider: String(model.providerId), model: String(model.model) },
        providers: { [String(model.providerId)]: provider },
      });
    }
    this.kick();
    return this.snapshot();
  }

  /** 只验证加入密码，不落盘、不登记设备；引导页“下一步”用。 */
  async checkJoinPassword(options = {}) {
    const provisional = this.settings || createLocalSettings({ mode: 'client', port: this.port });
    return verifyJoinPassword({
      serverUrl: options.serverUrl,
      password: options.password,
      device: {
        id: provisional.device.id,
        name: options.deviceName || provisional.device.name,
        platform: provisional.device.platform,
        endpoint: localEndpoint(provisional, this.port),
      },
    });
  }

  /**
   * 用「地址 + 密码」加入集群：目标可以是服务器（client 模式）或局域网主设备（peer 模式）。
   */
  async joinServer(options) {
    if (this.initialized) throw conflict('这台设备已经属于一个 Harness');
    const serverUrl = String(options.serverUrl || '').trim().replace(/\/+$/, '');
    if (!serverUrl) throw badRequest('请填写集群地址');

    const provisional = createLocalSettings({ mode: 'client', port: this.port, deviceName: options.deviceName });
    provisional.workdir = this.paths.home;

    const payload = await joinWithPassword({
      serverUrl,
      password: options.password,
      device: {
        id: provisional.device.id,
        name: provisional.device.name,
        platform: provisional.device.platform,
        endpoint: localEndpoint(provisional, this.port),
        publicKey: provisional.deviceKey.publicKey,
      },
    });

    const mode = payload.mode === 'peer' ? 'peer' : 'client';
    provisional.mode = mode;
    provisional.harnessId = payload.harnessId;
    provisional.key = payload.harnessKey;
    provisional.keyEpoch = Number(payload.keyEpoch) >= 1 ? Number(payload.keyEpoch) : 1;
    provisional.createdAt = payload.createdAt || provisional.createdAt;
    provisional.endpoint = localEndpoint(provisional, this.port);
    if (mode === 'client') {
      provisional.serverUrl = payload.serverUrl;
      provisional.serverToken = payload.token;
      provisional.serverName = payload.serverName || '';
      provisional.serverId = payload.serverId || '';
      provisional.joinSalt = '';
      provisional.joinKey = '';
    } else {
      provisional.serverUrl = '';
      provisional.serverToken = '';
      provisional.serverName = '';
      provisional.serverId = '';
      provisional.joinSalt = payload.joinSalt || '';
      provisional.joinKey = payload.joinKey || '';
    }
    this.settings = provisional;

    // 拉取失败会抛错，此时还没有写 harness.json。
    await this.activate({ bootstrapEndpoint: serverUrl, save: true });
    return this.snapshot();
  }

  /**
   * 本机已有数据时加入服务器：把本地状态作为 op 推给服务器，再写入 client 配置。
   * 当前进程不切换模式；调用方重启内核后，client 模式会从服务器拉全量并完成合并。
   */
  async mergeIntoServer(options = {}) {
    if (!this.initialized) return this.joinServer(options);
    if (this.mode !== 'peer') {
      throw conflict('只有单机模式可以合并到主机；客户端模式不需要');
    }
    const serverUrl = String(options.serverUrl || '').trim().replace(/\/+$/, '');
    const password = String(options.password || '');
    if (!serverUrl || !password) throw badRequest('需要主机地址和密码');

    const payload = await joinWithPassword({
      serverUrl,
      password,
      device: {
        id: this.settings.device.id,
        name: this.settings.device.name,
        platform: this.settings.device.platform,
        endpoint: this.endpoint(),
        publicKey: this.settings.deviceKey?.publicKey,
      },
    });

    // 本地可能已经 compact 成快照：直接导出物化条目，转成带 HLC 的 op 推给服务器。
    const entries = this.memory?.store?.export?.() || [];
    const skip = /^(config\/(uiToken|models)|harness\/|server\/|phone\/|link\/)/;
    const ops = entries
      .filter((entry) => entry?.key && entry.hlc && !skip.test(entry.key))
      .map((entry) => ({
        id: randomId('op', 12),
        hlc: entry.hlc,
        deviceId: entry.deviceId || this.settings.device.id,
        key: entry.key,
        value: entry.value,
        tags: entry.tags || [],
        kind: entry.deleted ? 'mem.del' : (entry.type === 'append' ? 'mem.append' : 'mem.set'),
        ts: entry.updatedAt || Date.now(),
      }));

    let accepted = 0;
    for (let index = 0; index < ops.length; index += 500) {
      const batch = ops.slice(index, index + 500);
      const response = await peerRequest({
        endpoint: serverUrl,
        key: payload.harnessKey,
        deviceId: this.settings.device.id,
        epoch: Number(payload.keyEpoch) >= 1 ? Number(payload.keyEpoch) : 1,
        path: '/peer/sync',
        body: { since: 0, ops: batch },
        timeoutMs: 30_000,
      });
      accepted += Number(response?.accepted) || 0;
    }

    // 合并会换成目标 Harness 的密钥；本机旧快照/附件还是用旧钥加密的，
    // 旧钥必须留在 retiredKeys 里，否则重启后会报「快照损坏」。
    const retired = Array.isArray(this.settings.retiredKeys) ? this.settings.retiredKeys.slice() : [];
    if (this.settings.key && this.settings.key !== payload.harnessKey
      && !retired.some((item) => item?.key === this.settings.key)) {
      retired.push({
        epoch: Number(this.settings.keyEpoch) || 1,
        key: this.settings.key,
        harnessId: this.settings.harnessId || '',
      });
    }

    const mode = payload.mode === 'peer' ? 'peer' : 'client';
    const next = {
      ...this.settings,
      mode,
      harnessId: payload.harnessId,
      key: payload.harnessKey,
      retiredKeys: retired.slice(-10),
      keyEpoch: Number(payload.keyEpoch) >= 1 ? Number(payload.keyEpoch) : 1,
      createdAt: payload.createdAt || this.settings.createdAt,
      serverUrl: mode === 'client' ? payload.serverUrl : '',
      serverToken: mode === 'client' ? payload.token : '',
      serverName: mode === 'client' ? payload.serverName || '' : '',
      serverId: mode === 'client' ? payload.serverId || '' : '',
      joinSalt: mode === 'peer' ? payload.joinSalt || '' : '',
      joinKey: mode === 'peer' ? payload.joinKey || '' : '',
    };
    saveLocalSettings(next, { home: this.home });
    return {
      ok: true,
      mergedEntries: entries.length,
      pushedOps: ops.length,
      accepted,
      mode,
      server: mode === 'client'
        ? { url: payload.serverUrl, name: payload.serverName || '', id: payload.serverId || '' }
        : { url: serverUrl, name: payload.serverName || '', id: payload.serverId || '' },
      restartRequired: true,
    };
  }

  /**
   * 从服务器脱离，改成局域网 peer 主机：保留本机数据，生成自己的加入密码。
   * 需要重启内核后生效；之后别的设备用「地址 + 密码」直接加入这台机器。
   */
  async detachToPeer(options = {}) {
    if (!this.initialized) throw badRequest('这台设备还没有加入任何集群', 'not_initialized');
    if (!['client', 'server'].includes(this.mode)) throw conflict('当前模式不能切换为局域网主机');
    const password = String(options.password || '');
    const credentials = password
      ? generateServerCredentials(password)
      : {
          joinSalt: this.settings.joinSalt || '',
          joinKey: this.settings.joinKey || '',
        };
    const next = {
      ...this.settings,
      mode: 'peer',
      serverUrl: '',
      serverToken: '',
      serverName: '',
      serverId: '',
      joinSalt: credentials.joinSalt,
      joinKey: credentials.joinKey,
    };
    saveLocalSettings(next, { home: this.home });
    this.settings = next;
    return {
      ok: true,
      mode: 'peer',
      endpoint: this.endpoint(),
      restartRequired: true,
    };
  }

  /** 设置/重置集群加入密码（不落明文，只存 scrypt 结果）。 */
  setJoinPassword(password, options = {}) {
    if (!this.settings) throw new N0tsError('还没有 Harness', { code: 'not_initialized' });
    if (!password) throw badRequest('密码不能为空');
    if (!this.settings.joinSalt) {
      Object.assign(this.settings, generateServerCredentials(password));
      saveLocalSettings(this.settings, { home: this.home });
      this.publishJoinPassword();
      return { changed: true };
    }
    const derived = deriveJoinKey(password, this.settings.joinSalt);
    const current = Buffer.from(this.settings.joinKey || '', 'base64');
    const same = current.length === derived.length && derived.equals(current);
    if (same) return { changed: false };
    if (!options.reset) {
      throw new N0tsError('加入密码已设置；如果要换密码，请明确选择重置', {
        code: 'join_password_mismatch',
        status: 400,
      });
    }
    Object.assign(this.settings, generateServerCredentials(password));
    saveLocalSettings(this.settings, { home: this.home });
    this.publishJoinPassword();
    return { changed: true };
  }

  /** 局域网 peer 的密码校验值也要同步，否则改密后其它设备仍认旧密码。 */
  publishJoinPassword() {
    if (this.mode !== 'peer' || !this.state) return;
    if (!this.settings.joinSalt || !this.settings.joinKey) return;
    this.state.set('config/joinPassword', {
      salt: this.settings.joinSalt,
      key: this.settings.joinKey,
      updatedAt: new Date().toISOString(),
    });
    this.kick();
  }

  /** 从共享状态接收其它设备改过的加入密码。 */
  syncJoinPasswordFromState() {
    if (this.mode !== 'peer' || !this.state) return false;
    const config = this.state.get('config/joinPassword', null);
    if (!config?.salt || !config?.key) return false;
    if (config.salt === this.settings.joinSalt && config.key === this.settings.joinKey) return false;
    this.settings.joinSalt = String(config.salt);
    this.settings.joinKey = String(config.key);
    saveLocalSettings(this.settings, { home: this.home });
    return true;
  }

  /** 兼容旧调用：服务器密码就是集群加入密码。 */
  setServerPassword(password, options = {}) {
    return this.setJoinPassword(password, options);
  }

  /**
   * @param {{ fresh?: boolean, save?: boolean, bootstrapEndpoint?: string, name?: string }} [options]
   */
  async activate(options = {}) {
    if (this.activated) return;
    const settings = this.settings;
    if (!settings) return;
    // 旧版本的 harness.json 没有设备密钥：补一对并落盘（只影响中继加密，不动其它数据）。
    if (!settings.deviceKey?.privateKey || !settings.deviceKey?.publicKey) {
      settings.deviceKey = generateDeviceKeys();
      saveLocalSettings(settings, { home: this.home });
      this.logger.info('已生成设备加密密钥', { fingerprint: keyFingerprint(settings.deviceKey.publicKey) });
    }
    settings.endpoint = this.endpoint();
    this.audit = new AuditLog({ file: this.paths.audit, settings, logger: this.logger });

    this.memory = new MemoryService({
      // 收到远端数据后通知界面重新读取。这里不调用 kick，避免触发反向同步。
      onIngest: () => this.events.emit('state.updated', { at: Date.now(), remote: true }),
      paths: this.paths,
      logger: this.logger,
      deviceId: settings.device.id,
      maxValueBytes: 2 * 1024 * 1024,
      settings,
    }).open();

    if (options.bootstrapEndpoint) {
      await this.pullFrom(options.bootstrapEndpoint);
    }

    this.state = new HarnessState({ memory: this.memory, settings, logger: this.logger });
    if (options.fresh && options.name) {
      // 用 updateProfile 而不是直接 set：它会把名字同步到 persona.name，
      // 否则设置页会出现「Harness 叫小豆、助手自称坚果」。
      this.state.updateProfile({ name: String(options.name).slice(0, 40), createdAt: settings.createdAt });
    }
    this.state.ensure();
    // 团队：固定员工是任务执行者的能力边界；默认内置一个「通用执行」兜底。
    this.team = new TeamService({ core: this, logger: this.logger.child('team') });
    this.team.ensure();
    this.modelRequests = new ModelRequestTracker({ logger: this.logger.child('model') });
    if (this.mode === 'peer') {
      if (this.syncJoinPasswordFromState()) {
        this.logger.info('已从集群同步加入密码');
      } else if (this.settings.joinSalt && this.settings.joinKey) {
        this.publishJoinPassword();
      }
      this.events.on('state.updated', () => this.syncJoinPasswordFromState());
    }

    // 设备本地执行能力（读写文件、命令），供本机工具和 /api/device/exec 使用。
    this.deviceTools = createDeviceTools({ core: this });
    // 可选执行引擎：OpenCode / Claude Code / Codex…；主助理和会话管理仍由我们负责。
    this.opencode = new OpenCodeWorker({ core: this, logger: this.logger.child('opencode') });
    this.workers = new WorkerService({ core: this, logger: this.logger.child('worker') });
    // 本地模型网关：给 Kimi / DSH / Gemini / Qwen 这类外部 CLI 提供统一的
    // OpenAI / Gemini 兼容入口，复用 NutBot 已配置的供应商。
    if (this.mode !== 'client') {
      this.gateway = new GatewayService({ core: this, logger: this.logger.child('gateway') });
      await this.gateway.start().catch((err) => {
        this.logger.warn?.('本地模型网关启动失败', { error: err.message });
      });
    }

    // MCP 客户端：把配置里的服务连上，工具并入对话工具表（异步，不拖慢启动）。
    this.mcp = new McpManager({ core: this, logger: this.logger.child('mcp') });
    if (this.state.mcpServers().length) {
      void this.mcp.reload().catch((err) => this.logger.warn?.('MCP 初始化失败', { error: err.message }));
    }

    // 会话：主会话 + 助理自己开的任务会话。每个会话一个 ChatService。
    this.sessions = new SessionService({ core: this, logger: this.logger.child('session') });
    ensureMainSession(this);
    this.chat = this.sessions.main;
    this.sessions.resumeOnBoot();
    // 流程：可复用的步骤模板 + 本机运行实例（进度/百分比/单步重跑）。
    this.flows = new FlowService({ core: this, logger: this.logger.child('flow') });
    this.projects = new ProjectService({ core: this, logger: this.logger.child('project') });
    this.flows.interruptOnBoot();
    this.events.on('chat.event', (payload) => {
      if (payload?.type === 'session.updated' && payload.session?.id && payload.session.id !== 'main') {
        this.flows?.onTaskSessionState?.(payload.session.id, payload.session);
      }
    });

    // 手机桥：安卓端长轮询领命令、回结果（无障碍树 / 截图 / 点击 / 输入）。
    // 所有手机动作都走手机 App，不再挂 adb 直连。
    this.phone = new PhoneBridge({
      core: this,
      logger: this.logger.child('phone'),
    });
    // 任务跑完 / 要权限时，更新会话状态并回报主会话。
    this.events.on('chat.event', (payload) => {
      if (!payload?.sessionId) return;
      if (payload.type === 'run.end' && payload.sessionId !== 'main') {
        this.sessions.handleRunEnd(payload.sessionId, payload);
      }
      if (payload.type === 'approval' && payload.sessionId !== 'main') {
        this.sessions.handleWaiting(
          payload.sessionId,
          payload.tool === 'opencode'
            ? '要权限：OpenCode 请求授权，等用户在授权卡上允许或拒绝'
            : `要权限：${payload.tool}`,
        );
      }
      if (payload.type === 'approval.resolved' && payload.sessionId !== 'main') {
        this.sessions.handleApprovalResolved(payload.sessionId);
      }
    });

    // IM 渠道：每条渠道绑定一台设备（为空则归大脑设备），避免多台机器同时登同一个账号。
    this.channels = new ChannelService({ core: this, logger: this.logger.child('channel') });
    this.channels.start();
    this.proactive = new ProactiveService({ core: this });
    this.roundtable = new RoundtableService({ core: this, logger: this.logger.child('roundtable') });
    this.eventAutomation = new EventAutomation({ core: this, logger: this.logger.child('event') });
    this.balanceMonitor = new BalanceMonitor({ core: this });
    this.balanceMonitor.start();
    this.backups = new BackupService({ core: this, logger: this.logger.child('backup') });
    this.backups.start();
    this.voice = new VoiceService({ core: this });
    if (this.state.voice().enabled) this.voice.start();

    // 身份的可读镜像：op log 是机器格式，agent/ 是给人（和别的 AI）读的派生文本。
    this.mirror = new AgentMirror({
      core: this,
      dir: this.paths.agentDir,
      logger: this.logger.child('mirror'),
    });
    this.events.on('state.updated', () => this.mirror?.schedule());
    this.mirror.flush(true);

    // 记忆整理：每天最多一次，延后跑，不拖慢启动。
    this.scheduleTidy();

    this.blobs = new BlobStore({ dir: this.paths.blobsDir, settings });
    this.fileHistory = new FileHistory({ core: this, logger: this.logger.child('history') });
    this.tasks = new TaskService({
      file: this.paths.tasks,
      settings,
      state: this.state,
      logger: this.logger.child('task'),
      audit: this.audit,
      runTask: (task, ctx) => runTask(task, { ...ctx, blobs: this.blobs }),
    });
    this.tasks.start();

    this.peerServer = new PeerServer({
      settings,
      state: this.state,
      core: this,
      memory: this.memory,
      tasks: this.tasks,
      blobs: this.blobs,
      nonces: this.nonces,
      linkServer: this.linkServer,
      audit: this.audit,
      localFetch: (path, method, body, options) => this.localFetch(path, method, body, options),
      onRekeyApplied: (applied) => {
        saveLocalSettings(this.settings, { home: this.home });
        this.refreshSecretKeys();
        if (applied?.epoch) this.events.emit('key.rotated', { ...applied, recovered: true });
      },
      logger: this.logger.child('peer'),
    });

    const mode = settings.mode || 'peer';
    if (mode !== 'server') {
      this.joinService = new JoinService({
        settings,
        state: this.state,
        logger: this.logger.child('join'),
      });
    }
    this.peers = new PeerManager({
      settings,
      state: this.state,
      memory: this.memory,
      blobs: this.blobs,
      logger: this.logger.child('sync'),
      syncFilter: mode === 'server' ? () => false : mode === 'client' ? (device) => device.role === 'server' : () => true,
      onRekeyRequired: (peer) => this.recoverKey(peer),
    });

    if (mode === 'server') {
      this.queue = new OfflineQueue({ file: this.paths.queue, logger: this.logger.child('queue') });
      this.linkServer = new LinkServer({
        settings,
        state: this.state,
        linksFile: this.paths.links,
        logger: this.logger.child('link'),
        localFetch: (path, method, body, options) => this.localFetch(path, method, body, options),
        // 设备重新上线：把为它排队的离线任务下发出去，并刷新远程 MCP 工具缓存。
        onDeviceOnline: (deviceId) => {
          this.invalidateMcpCache();
          void this.flushQueue(deviceId);
        },
      });
      this.peerServer.linkServer = this.linkServer;
      // 对话同步到客户端。原始识别、播放与打断只属于本机中控台。
      this.events.on('chat.event', (payload) => {
        if (!payload?.type?.startsWith('voice.')) this.linkServer?.broadcastEvent?.('chat', payload);
      });
    }

    if (mode === 'client') {
      this.serverLink = new ServerLink({
        settings,
        logger: this.logger.child('link'),
        localFetch: (path, method, body, options) => this.localFetch(path, method, body, options),
        onStatus: (connected, error) => this.events.emit('server.status', { connected, error }),
        // 兼容仍会转发本机语音事件的旧服务端。
        onChatEvent: (payload) => {
          if (!payload?.type?.startsWith('voice.')) this.events.emit('chat.event', payload);
        },
        onRekey: (payload) => this.applyRemoteRekey(payload),
        // 中继过来的密文在这里解、响应在这里封：服务器全程只看到密文。
        decrypt: (from, envelope) => this.openFrom(from, envelope),
        encrypt: (to, payload) => this.sealFor(to, payload),
      });
    }

    if (mode === 'client') {
      // 大脑不可达时的聊天 outbox：恢复后自动补发，避免用户重打。
      this.outbox = new ChatOutbox({ file: this.paths.outbox, logger: this.logger.child('outbox') });
      this.outboxTimer = setInterval(() => void this.flushOutbox(), 15_000);
      this.outboxTimer.unref?.();
      this.events.on('server.status', ({ connected }) => {
        if (connected) void this.flushOutbox();
      });
    }

    this.scheduler = new ScheduleRunner({
      state: this.state,
      tasks: this.tasks,
      settings,
      logger: this.logger,
      audit: this.audit,
      events: this.events,
      runProactive: (kind) => this.proactive.runBrief(kind || 'daily'),
      runFlow: (flowId, params, options) => this.flows.start({ flowId, params, actor: options?.actor, source: options?.source || 'schedule', sessionId: 'main' }),
    });

    // 自己的地址写进名册：服务器用 publicUrl，客户端用局域网地址。
    // publicKey 是设备级公钥（私钥只在 harness.json），中继加密靠它找对方。
    this.state.upsertDevice({
      id: settings.device.id,
      name: settings.device.name,
      platform: settings.device.platform,
      endpoint: mode === 'server' ? settings.publicUrl || this.endpoint() : this.endpoint(),
      role: mode === 'server' ? 'server' : 'device',
      publicKey: settings.deviceKey.publicKey,
    });

    if (options.save) saveLocalSettings(settings, { home: this.home });

    this.tasks.events.on('task.updated', (task) => {
      this.events.emit('task.updated', task);
      // 定时任务的结果主动推到主要渠道（成功/失败/超时/拒绝）。
      if (task?.scheduleId && ['succeeded', 'failed', 'timeout', 'rejected'].includes(task.status)) {
        const summary = task.status === 'succeeded'
          ? '已完成'
          : `失败：${String(task.error || task.status).slice(0, 160)}`;
        this.channels?.notifyPrimary?.(`定时任务《${task.title}》${summary}`, {
          source: 'schedule',
          taskId: task.id,
          scheduleId: task.scheduleId,
        });
      }
    });
    this.tasks.events.on('task.output', (payload) => this.events.emit('task.output', payload));
    this.peers.events.on('peer.updated', (payload) => this.events.emit('device.updated', { type: 'device.updated', ...payload }));

    this.peers.start();
    // 三种形态都要跑调度器：tick 只处理 schedule.deviceId === 本机 的条目，
    // 所以客户端设备也必须启动，否则「在有笔记本上跑的定时任务」永远不会触发。
    this.scheduler.start();
    this.eventAutomation.start();
    if (mode === 'client') this.serverLink.start();
    if (mode !== 'client') this.ensureBriefSchedules();

    // 局域网自动发现：两台设备打开后能互相看到，加入时不用手输 IP。
    this.discovery?.stop();
    this.discovery = new DiscoveryService({
      settings,
      logger: this.logger.child('discovery'),
      onUpdate: () => this.events.emit('discovery.updated', { at: Date.now() }),
    });
    this.discovery.start();

    this.activated = true;
    this.logger.info('Harness 已就绪', {
      harness: settings.harnessId,
      device: settings.device.name,
      mode,
      endpoint: this.endpoint(),
      version: VERSION,
    });
  }

  /** 加入时的全量拉取：重复拉到没有更多为止。 */
  async pullFrom(endpoint) {
    let since = 0;
    let rounds = 0;
    for (;;) {
      const data = await peerRequest({
        endpoint,
        key: this.settings.key,
        deviceId: this.settings.device.id,
        epoch: currentEpoch(this.settings),
        path: '/peer/sync',
        body: { since, ops: [] },
        timeoutMs: 20_000,
      });
      if (data?.snapshot) this.memory.ingestSnapshot(data.snapshot);
      const ops = Array.isArray(data?.ops) ? data.ops : [];
      if (ops.length) this.memory.ingest(ops);
      if (data?.snapshot && typeof data.snapshot.latestSeq === 'number') since = data.snapshot.latestSeq;
      else since = ops.length ? ops[ops.length - 1].seq : data?.lastSeq || since;
      rounds += 1;
      if (!data?.hasMore || rounds > 50) break;
    }
    this.logger.info('已从对端拉取 Harness 状态', { endpoint, seq: this.memory.oplog.latestSeq });
  }

  /** 调用自己的 HTTP API（服务器/客户端中继用）。 */
  async localFetch(path, method = 'GET', body, options = {}) {
    // actor 只由内核设置（远端设备 ID），用来把审计记在发起方名下。
    const actor = String(options?.actor || '').trim();
    const response = await fetch(`http://127.0.0.1:${this.port}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.settings.uiToken}`,
        // 内部转发（服务器 → 某台设备）必须在这台设备本地执行，
        // 不能又被 client 代理回服务器，否则设备级 RPC 会绕圈。
        'x-n0ts-local': '1',
        ...(actor ? { 'x-n0ts-actor': actor } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new N0tsError(data?.error?.message || `本地接口返回 ${response.status}`, {
        code: data?.error?.code || 'local_error',
        status: response.status,
      });
    }
    return data;
  }

  /* --------------------------- 端到端加密 --------------------------- */

  /**
   * 与某台设备派生出的会话密钥；任一方没有公钥时返回 null（退回明文，兼容旧设备）。
   * @param {string} deviceId
   * @returns {Buffer | null}
   */
  e2eKeyFor(deviceId) {
    const mine = this.settings?.deviceKey;
    const peer = this.state?.device?.(deviceId)?.publicKey;
    if (!mine?.privateKey || !peer) return null;
    try {
      return sharedKey(mine.privateKey, peer, this.settings.harnessId || '');
    } catch (err) {
      this.logger.warn?.('派生会话密钥失败', { deviceId, error: err.message });
      return null;
    }
  }

  /** 密封给某台设备的载荷；做不到就返回 null。 */
  sealFor(deviceId, payload) {
    const key = this.e2eKeyFor(deviceId);
    if (!key) return null;
    return sealEnvelope(key, payload);
  }

  /** 解开来自某台设备的密文。 */
  openFrom(deviceId, envelope) {
    const key = this.e2eKeyFor(deviceId);
    if (!key) throw new N0tsError('缺少与该设备的共享密钥', { code: 'e2e_no_key', status: 400 });
    return openEnvelope(key, envelope);
  }

  /** 解密 RPC 响应：成功返回业务数据，失败按原始错误抛出。 */
  openRpcResponse(deviceId, envelope) {
    if (!envelope || typeof envelope !== 'object' || envelope.v !== 1) {
      if (envelope?.ok === false) {
        throw new N0tsError(envelope?.error?.message || '设备调用失败', {
          code: envelope?.error?.code || 'device_error',
          status: envelope?.status || 500,
        });
      }
      throw new N0tsError('响应不是密文，可能是旧版本设备', { code: 'e2e_plain_response', status: 502 });
    }
    const decoded = this.openFrom(deviceId, envelope);
    if (decoded?.ok === false) {
      throw new N0tsError(decoded?.error?.message || '设备调用失败', {
        code: decoded?.error?.code || 'device_error',
        status: decoded?.status || 500,
      });
    }
    return decoded?.body ?? decoded;
  }

  /**
   * 轮换共享密钥：生成新密钥，密封给当前名册里的每台设备。
   * 旧密钥只保留给 `/peer/rekey`，其它接口从此刻起只认新密钥。
   */
  async rotateKey(options = {}) {
    if (!this.initialized || !this.state) {
      throw new N0tsError('这台设备还没有属于任何 Harness', { code: 'not_initialized', status: 409 });
    }
    if (this.mode === 'client') {
      throw conflict('客户端不能发起轮换；请在服务器上执行 n0ts rotate');
    }
    const devices = this.state.devices();
    const built = buildRekey({
      settings: this.settings,
      devices,
      selfId: this.deviceId,
      sealFor: (deviceId, payload) => this.sealFor(deviceId, payload),
    });
    const oldKey = this.settings.key;
    const oldEpoch = currentEpoch(this.settings);
    const retired = Array.isArray(this.settings.retiredKeys) ? this.settings.retiredKeys.slice() : [];
    retired.push({ epoch: oldEpoch, key: oldKey });
    this.settings.retiredKeys = retired.slice(-10);
    this.settings.key = built.key;
    this.settings.keyEpoch = built.epoch;
    this.settings.rekey = {
      epoch: built.epoch,
      by: this.deviceId,
      at: new Date().toISOString(),
      packages: built.packages,
    };
    saveLocalSettings(this.settings, { home: this.home });
    this.refreshSecretKeys();
    this.events.emit('key.rotated', { epoch: built.epoch, by: this.deviceId, local: true });
    this.audit?.append?.({
      actor: 'local',
      action: 'security.rotate',
      target: `epoch:${oldEpoch}->${built.epoch}`,
      detail: { devices: Object.keys(built.packages).length, skipped: built.skipped.length },
    });

    let delivered = [];
    let failed = [];
    let offline = [];
    if (this.mode === 'server' && this.linkServer) {
      // 在线客户端立即换钥；离线客户端下次同步时走 /peer/rekey 恢复。
      this.linkServer.broadcastEvent('rekey', {
        epoch: built.epoch,
        by: this.deviceId,
        packages: built.packages,
      });
      delivered = [...this.linkServer.channels.keys()].filter((id) => built.packages[id]);
      offline = Object.keys(built.packages).filter((id) => !this.linkServer.channels.has(id));
    }
    if (this.mode === 'peer' && !options.skipPush) {
      /** @type {Record<string, string>} */
      const endpoints = {};
      for (const device of devices) if (device.endpoint) endpoints[device.id] = device.endpoint;
      const pushed = await pushRekeyPackages({
        oldKey,
        oldEpoch,
        deviceId: this.deviceId,
        packages: built.packages,
        endpoints,
      });
      delivered = pushed.delivered;
      failed = pushed.failed;
      offline = pushed.offline;
    }
    this.logger.info('共享密钥已轮换', {
      epoch: built.epoch,
      devices: Object.keys(built.packages).length,
      delivered: delivered.length,
      failed: failed.length,
      offline: offline.length,
      skipped: built.skipped.length,
    });
    return {
      ok: true,
      epoch: built.epoch,
      devices: Object.keys(built.packages).length,
      delivered,
      failed,
      offline,
      skipped: built.skipped,
    };
  }

  /**
   * 收到服务器经 /link 推送的换钥事件：只取属于自己的密封包。
   * @param {{ epoch?: number, by?: string, packages?: Record<string, any> }} payload
   */
  applyRemoteRekey(payload) {
    const pkg = payload?.packages?.[this.deviceId];
    if (!pkg) return null;
    const applied = applyRekeyPackage({
      settings: this.settings,
      state: this.state,
      by: String(payload.by || ''),
      packageEnvelope: pkg,
      expectedEpoch: payload.epoch,
    });
    if (payload.packages && typeof payload.packages === 'object') {
      this.settings.rekey = {
        epoch: applied.epoch,
        by: applied.by,
        at: new Date().toISOString(),
        packages: payload.packages,
      };
    }
    saveLocalSettings(this.settings, { home: this.home });
    this.refreshSecretKeys();
    this.events.emit('key.rotated', { ...applied, recovered: true });
    this.logger.info('已应用服务器下发的共享密钥', { epoch: applied.epoch });
    return applied;
  }

  /**
   * 设备密钥轮换：只轮换本机这一对 X25519 设备密钥（中继 E2E 用），不用重新配对。
   * 新公钥写进名册并随 op log 同步；旧私钥保留有限份用于解历史密封包。
   */
  async rotateDeviceKeyAction() {
    if (!this.initialized || !this.state) {
      throw new N0tsError('这台设备还没有属于任何 Harness', { code: 'not_initialized', status: 409 });
    }
    const previous = this.settings.deviceKey ? { ...this.settings.deviceKey } : null;
    const next = rotateDeviceKey({ settings: this.settings, state: this.state }).next;
    const self = this.state.device(this.deviceId);
    if (self) this.state.upsertDevice({ ...self, publicKey: next.publicKey, keyRotatedAt: new Date().toISOString() });
    saveLocalSettings(this.settings, { home: this.home });
    this.refreshSecretKeys();
    // 通知在线设备：新公钥写进了名册（随同步也会到，这里是即时提醒）。
    const devices = this.state.devices().filter((device) => device.id !== this.deviceId && device.publicKey);
    let delivered = 0;
    for (const device of devices) {
      if (!device.endpoint) continue;
      try {
        await peerRequest({
          endpoint: device.endpoint,
          key: this.settings.key,
          deviceId: this.deviceId,
          epoch: currentEpoch(this.settings),
          method: 'POST',
          path: DEVICE_KEY_ROTATE_PATH,
          body: { publicKey: next.publicKey, previousPublicKey: previous?.publicKey || '', deviceId: this.deviceId },
          timeoutMs: 6000,
        });
        delivered += 1;
      } catch {
        /* 对方离线：名册里的 publicKey 会随同步更新 */
      }
    }
    this.audit?.append?.({
      actor: 'local',
      action: 'security.rotate_device_key',
      target: this.deviceId,
      detail: { delivered, fingerprint: keyFingerprint(next.publicKey) },
    });
    this.events.emit('key.rotated', { deviceKey: true, by: this.deviceId });
    return { ok: true, publicKey: next.publicKey, previousPublicKey: previous?.publicKey || '', delivered };
  }

  /**
   * 对端说我们密钥过期：用旧密钥向它（或任意有地址的设备）换回新密钥。
   * @param {{ id: string, endpoint?: string, name?: string }} peer
   */
  async recoverKey(peer) {
    const candidates = [];
    if (peer?.endpoint) candidates.push({ id: peer.id, endpoint: peer.endpoint, name: peer.name });
    for (const device of this.state?.devices?.() || []) {
      if (!device.endpoint || device.id === this.deviceId) continue;
      if (!candidates.some((item) => item.id === device.id)) candidates.push(device);
    }
    let lastError = null;
    for (const candidate of candidates) {
      try {
        const applied = await recoverKeyFrom({
          settings: this.settings,
          state: this.state,
          deviceId: candidate.id,
          endpoint: candidate.endpoint,
        });
        saveLocalSettings(this.settings, { home: this.home });
        this.refreshSecretKeys();
        this.events.emit('key.rotated', { ...applied, recovered: true });
        this.logger.info('共享密钥已更新', { epoch: applied.epoch, by: applied.by });
        return applied;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new N0tsError('没有可用的设备来更新密钥，请重新配对', { code: 'rekey_no_peer', status: 503 });
  }


  /** 跨设备调用：服务器直接路由，客户端经服务器转发。内容默认端到端加密。 */
  async rpc(target, method = 'GET', path = '/api/health', body, options = {}) {
    // 自己与服务器本身都是「参与方」，不需要绕道加密；只有 A→B 这种中继才加密。
    // 手机控制允许 plain：目标设备还没同步到服务器公钥时也能操作，链路由设备令牌保护。
    const selfIds = new Set([this.deviceId, this.settings?.serverId || ''].filter(Boolean));
    const relayed = Boolean(target) && !selfIds.has(target) && !options.plain;
    const sealed = relayed ? this.sealFor(target, { method, path, body }) : null;

    if (this.mode === 'server' && this.linkServer) {
      // 加密时连 method/path 都不交给中继：它只拿到一个信封。
      const result = sealed
        ? await this.linkServer.rpc(target, 'POST', '/peer/rpc', undefined, { enc: sealed, from: this.deviceId })
        // 明文中继也带 from：目标设备把审计记在发起方名下，而不是冒充本机。
        : await this.linkServer.rpc(target, method, path, body, { from: this.deviceId });
      return sealed ? this.openRpcResponse(target, result) : result;
    }
    if (this.mode === 'client') {
      const send = () => peerRequest({
        endpoint: this.settings.serverUrl,
        key: this.settings.key,
        deviceId: this.settings.device.id,
        epoch: currentEpoch(this.settings),
        path: '/peer/rpc',
        body: sealed ? { target, enc: sealed, from: this.deviceId } : { target, method, path, body },
        timeoutMs: 25_000,
      });
      let data;
      try {
        data = await send();
      } catch (err) {
        if (!isRekeyError(err)) throw err;
        await this.recoverKey({ id: this.settings.serverId, endpoint: this.settings.serverUrl, name: this.settings.serverName });
        data = await send();
      }
      return sealed ? this.openRpcResponse(target, data) : data;
    }
    throw new N0tsError('当前是局域网直连模式，不支持中继调用', { code: 'rpc_unsupported', status: 400 });
  }

  /**
   * 客户端 outbox：能连上服务器时把排队的消息逐条补发。
   * 附件先按内容哈希推到服务器，保证服务器渲染图片/文件时找得到。
   */
  async flushOutbox() {
    if (!this.outbox || this.mode !== 'client' || this.outboxFlushing) return { sent: 0 };
    if (!this.brainReachable) return { sent: 0 };
    this.outboxFlushing = true;
    let sent = 0;
    try {
      for (const item of this.outbox.list()) {
        try {
          for (const sha of item.images || []) await this.ensureServerBlob(sha);
          for (const file of item.files || []) await this.ensureServerBlob(file.sha);
          await this.rpc(this.settings.serverId, 'POST', '/api/chat/messages', {
            sid: item.sid,
            text: item.text,
            images: item.images,
            files: item.files,
            autoApprove: item.autoApprove,
          });
          this.outbox.remove(item.id);
          sent += 1;
        } catch (err) {
          this.outbox.markAttempt(item.id, err.message);
          this.logger.warn?.('outbox 补发失败', { id: item.id, error: err.message });
          if (!this.brainReachable) break;
        }
      }
    } finally {
      this.outboxFlushing = false;
    }
    if (sent) {
      this.logger.info('outbox 已补发', { sent });
      this.events.emit('outbox.updated', { count: this.outbox.count(), sent });
    }
    return { sent };
  }

  /** 把本机附件推到服务器（内容寻址，重复推送无害）。 */
  async ensureServerBlob(sha) {
    if (!sha || !this.blobs?.has?.(sha)) return false;
    const buffer = this.blobs.read(sha);
    const send = () => peerRequest({
      endpoint: this.settings.serverUrl,
      key: this.settings.key,
      deviceId: this.settings.device.id,
      epoch: currentEpoch(this.settings),
      method: 'POST',
      path: '/peer/blob',
      raw: buffer,
      timeoutMs: 30_000,
    });
    try {
      await send();
    } catch (err) {
      if (!isRekeyError(err)) throw err;
      await this.recoverKey({ id: this.settings.serverId, endpoint: this.settings.serverUrl, name: this.settings.serverName });
      await send();
    }
    return true;
  }

  /**
   * 目标设备离线：把请求排进队列，等它上线再发。
   * 只有服务器模式有队列（客户端不承担中继职责）。
   */
  enqueueTask({ target, targetName, body, title }) {
    if (!this.queue) return null;
    return this.queue.add({ target, targetName, body, title, path: '/api/tasks', method: 'POST' });
  }

  /** 设备上线后，把为它排队的任务依次下发；失败的留在队列里等下次。 */
  async flushQueue(deviceId) {
    if (!this.queue) return [];
    const pending = this.queue.forDevice(deviceId);
    const sent = [];
    for (const item of pending) {
      try {
        await this.rpc(item.target, item.method, item.path, item.body);
        this.queue.remove(item.id);
        sent.push(item.id);
        this.logger.info('离线任务已下发', { deviceId, id: item.id });
      } catch (err) {
        this.queue.markAttempt(item.id, err.message);
        this.logger.warn?.('离线任务下发失败', { deviceId, id: item.id, error: err.message });
      }
    }
    if (sent.length) {
      this.events.emit('queue.updated', { deviceId, sent: sent.length });
      this.events.emit('task.updated', { id: '', status: 'queued', deviceId, queuedFlushed: sent.length });
    }
    return sent;
  }

  /**
   * 跨设备取附件：本机没有就去集群里找一台有它的设备，取回后缓存。
   * 这样手机/另一台电脑也能看到别人发的图片。
   */
  async fetchBlobFromCluster(sha) {
    const digest = String(sha || '');
    if (!/^[a-f0-9]{64}$/.test(digest)) return null;
    if (this.blobs?.has(digest)) return this.blobs.read(digest);

    // 客户端（桌面/手机）本地没有图片时，先从服务器取；否则老图片在客户端会 404。
    if (this.mode === 'client' && this.settings.serverId) {
      try {
        const data = await this.rpc(this.settings.serverId, 'GET', `/api/blob/${digest}`);
        if (data?.ok && data.base64) {
          const buffer = Buffer.from(data.base64, 'base64');
          await this.blobs.put(buffer);
          return buffer;
        }
      } catch (err) {
        this.logger.debug?.('从服务器取附件失败', { sha: digest, error: err.message });
      }
    }

    let devices = [];
    try {
      devices = (await this.cluster()).devices || [];
    } catch {
      devices = [];
    }

    for (const device of devices) {
      if (!device?.id || device.id === this.deviceId || device.online === false) continue;
      try {
        let buffer = null;
        if (this.mode === 'peer') {
          const peer = this.peers?.findPeer?.(device.id);
          if (peer) buffer = await this.peers.fetchBlob(peer, digest);
        } else {
          const data = await this.rpc(device.id, 'GET', `/api/blob/${digest}`);
          if (data?.ok && data.base64) buffer = Buffer.from(data.base64, 'base64');
        }
        if (buffer?.length) {
          await this.blobs.put(buffer);
          this.logger.info('已从设备取回附件', { deviceId: device.id, sha: digest, bytes: buffer.length });
          return buffer;
        }
      } catch (err) {
        this.logger.debug?.('从设备取附件失败', { deviceId: device.id, error: err.message });
      }
    }
    return null;
  }

  /** 集群视图：谁在线、谁是服务器。 */
  async cluster() {
    if (this.mode === 'server' && this.linkServer) return this.linkServer.cluster();
    if (this.mode === 'client') {
      try {
        const data = await peerRequest({
          endpoint: this.settings.serverUrl,
          key: this.settings.key,
          deviceId: this.settings.device.id,
          epoch: currentEpoch(this.settings),
          path: '/peer/cluster',
          method: 'GET',
          timeoutMs: 4000,
        });
        return data;
      } catch {
        return { ok: true, devices: this.peers.peers(), stale: true };
      }
    }
    return { ok: true, devices: this.peers.peers() };
  }

  /** 服务器对外地址变化时更新名册。 */
  setPublicUrl(url) {
    if (!this.settings || this.mode !== 'server') return false;
    const next = String(url || '').trim().replace(/\/+$/, '');
    if (!next || next === this.settings.publicUrl) return false;
    this.settings.publicUrl = next;
    saveLocalSettings(this.settings, { home: this.home });
    const self = this.state?.device(this.deviceId);
    if (self) this.state.upsertDevice({ ...self, endpoint: next });
    return true;
  }

  /** 本机在局域网中的地址（用于配对与名册）。 */
  endpoint(port = this.port) {
    if (this.settings?.publicUrl) return this.settings.publicUrl.replace(/\/+$/, '');
    const host = this.settings?.network?.advertiseHost || process.env.N0TS_ADVERTISE_HOST || primaryAddress();
    return `http://${host}:${port}`;
  }

  /** 端口确定后同步地址（监听 0 或换端口时用）。 */
  updatePort(port) {
    if (!port || port === this.port) return;
    this.port = port;
    if (!this.settings) return;
    this.settings.network.port = port;
    this.settings.endpoint = this.endpoint();
    saveLocalSettings(this.settings, { home: this.home });
    if (this.state) {
      const self = this.state.device(this.deviceId);
      if (self) this.state.upsertDevice({ ...self, endpoint: this.endpoint() });
    }
  }

  /** 共享密钥轮换后，刷新所有落盘加密组件。 */
  refreshSecretKeys() {
    this.memory?.refreshSecretKeys?.(this.settings);
    this.tasks?.refreshSecretKeys?.(this.settings);
    this.audit?.refreshSecretKeys?.(this.settings);
    this.blobs?.refreshSecretKeys?.(this.settings);
  }

  snapshot() {
    if (!this.initialized || !this.state) {
      return {
        initialized: false,
        version: VERSION,
        home: this.home,
        endpoint: this.endpoint(),
        deviceName: this.settings?.device?.name || '',
        nearby: this.discovery?.peers() || [],
      };
    }
    const profile = this.state.profile();
    return {
      initialized: true,
      version: VERSION,
      home: this.home,
      mode: this.mode,
      endpoint: this.endpoint(),
      harness: {
        id: this.settings.harnessId,
        name: profile.name,
        createdAt: profile.createdAt,
        persona: this.state.persona(),
        keyEpoch: Number(this.settings.keyEpoch) || 1,
        joinEnabled: Boolean(this.settings.joinSalt && this.settings.joinKey),
      },
      identity: this.state.identity(),
      proactive: this.state.proactive(),
      device: { ...this.settings.device, endpoint: this.endpoint() },
      server: this.settings.serverUrl
        ? { url: this.settings.serverUrl, name: this.settings.serverName, id: this.settings.serverId, connected: Boolean(this.serverLink?.connected) }
        : null,
      devices: this.peers?.peers() || [],
      nearby: this.discovery?.peers() || [],
      gateway: this.gateway?.status?.() || null,
      counts: { tasks: this.tasks?.stats() || null, memory: this.memory?.stats() || null },
      schedules: this.scheduler?.list().length || 0,
    };
  }

  kick() {
    this.peers?.markDirty();
    this.events.emit('state.updated', { at: Date.now() });
  }

  /**
   * 每天最多整理一次记忆：把重复/过期的 fact 归档（不删除）。
   * 延后执行，避免拖慢启动；失败只记日志，不影响其它功能。
   */
  /**
   * 默认简报/复盘：早晨 08:30、每天 21:00、周日 18:00。
   * 旧版的「每 2 小时随机主动聊天」会在这里迁移掉，避免升级后继续打扰。
   */
  ensureBriefSchedules() {
    if (!this.scheduler || this.mode === 'client') return;
    const version = Number(this.state.get('config/briefSchedulesInitialized', 0)) || 0;
    if (version >= 2) return;
    // 只清理旧版默认任务；用户改过名字/时间的保留。
    for (const schedule of this.state.schedules()) {
      if (schedule.executor === 'proactive' && !schedule.briefKind) {
        try {
          this.scheduler.update(schedule.id, { enabled: false }, 'system');
        } catch {
          /* 已不存在 */
        }
      }
    }
    this.state.set('config/briefSchedulesInitialized', 2);
    this.syncBriefSchedules();
  }

  /** 根据 brief/config 创建/更新/停用三条默认简报任务。 */
  syncBriefSchedules() {
    if (!this.scheduler || this.mode === 'client') return;
    const config = this.state.briefs();
    for (const kind of ['morning', 'daily', 'weekly']) {
      const id = `sch_brief_${kind}`;
      const item = config[kind] || {};
      const enabled = config.enabled !== false && item.enabled !== false;
      const cron = briefCron(kind, item);
      const existing = this.state.schedule(id);
      try {
        if (!enabled) {
          if (existing?.enabled) this.scheduler.update(id, { enabled: false }, 'system');
          continue;
        }
        if (!existing) {
          this.scheduler.create({
            id,
            name: kind === 'morning' ? '早晨简报' : kind === 'weekly' ? '每周复盘' : '每日复盘',
            executor: 'proactive',
            briefKind: kind,
            cron,
            deviceId: this.deviceId,
            enabled: true,
          }, 'system');
        } else {
          const patch = {};
          if (existing.cron !== cron) patch.cron = cron;
          if (existing.briefKind !== kind) patch.briefKind = kind;
          if (existing.deviceId !== this.deviceId) patch.deviceId = this.deviceId;
          if (existing.enabled === false) patch.enabled = true;
          if (Object.keys(patch).length) this.scheduler.update(id, patch, 'system');
        }
      } catch (err) {
        this.logger?.warn?.('同步简报任务失败', { kind, error: err.message });
      }
    }
  }

  scheduleTidy() {
    if (!this.memory) return;
    const last = this.memory.lastTidyAt?.() || 0;
    if (Date.now() - last < 24 * 3600 * 1000) return;
    this.tidyTimer = setTimeout(() => {
      try {
        const report = this.memory.tidy();
        this.logger.info('记忆已整理', {
          checked: report.checked,
          archived: report.archived,
          duplicates: report.duplicates,
          stale: report.stale,
        });
        if (report.archived) this.kick();
      } catch (err) {
        this.logger.warn?.('记忆整理失败', { error: err.message });
      }
    }, 20_000);
    this.tidyTimer.unref?.();
  }

  async close() {
    this.flows?.stop?.();
    this.gateway?.close();
    this.mcp?.close();
    this.channels?.stop();
    if (this.tidyTimer) clearTimeout(this.tidyTimer);
    this.mirror?.close();
    this.voice?.stop();
    this.proactive?.stop();
    this.eventAutomation?.stop();
    this.balanceMonitor?.stop();
    this.chat?.stopAll();
    this.discovery?.stop();
    this.serverLink?.stop();
    this.linkServer?.close();
    this.peers?.stop();
    this.scheduler?.stop();
    this.tasks?.stop();
    this.activated = false;
  }
}

/** 把 08:30 / 21:00 / 周日 18:00 转成 cron。 */
function briefCron(kind, item = {}) {
  const [hour, minute] = String(item.time || '09:00').split(':').map(Number);
  const h = Math.max(0, Math.min(23, Number(hour) || 0));
  const m = Math.max(0, Math.min(59, Number(minute) || 0));
  if (kind === 'weekly') {
    const weekday = Math.max(0, Math.min(6, Number(item.weekday) || 0));
    return `${m} ${h} * * ${weekday}`;
  }
  return `${m} ${h} * * *`;
}

export function assertInitialized(core) {
  if (!core.initialized || !core.state) {
    throw new N0tsError('这台设备还没有加入任何 Harness', { code: 'not_initialized', status: 409 });
  }
}
