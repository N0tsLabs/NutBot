/**
 * Harness 内核：把身份、共享状态、任务、同步、定时装在一起。
 *
 * 三种形态共用同一套状态模型：
 *   peer    —— 局域网内设备直连（配对码）
 *   server  —— 中心服务器，设备用「地址 + 密码」加入，服务器负责中继
 *   client  —— 连接到服务器，只做出站连接
 *
 * 状态永远以 op log 为准，所以三种形态之间可以迁移：局域网直连的 Harness
 * 也能把状态同步到服务器上。
 */
import { EventEmitter } from 'node:events';
import { homedir } from 'node:os';
import { PeerManager } from './peers.js';
import { PeerServer } from './peer-server.js';
import { ScheduleRunner } from './scheduler.js';
import { TaskService } from './tasks.js';
import { runTask } from './runner.js';
import { AuditLog } from './audit.js';
import { HarnessState } from './state.js';
import { NonceCache, PairCodeStore, joinHarness, peerRequest } from './pairing.js';
import { LinkServer } from './link-server.js';
import { ServerLink } from './link-client.js';
import { DiscoveryService } from './discovery.js';
import { ChatService } from './chat.js';
import { createDeviceTools } from './device-tools.js';
import { ProactiveService } from './proactive.js';
import { VoiceService } from './voice.js';
import { KimiBrowser } from './browser.js';
import { generateServerCredentials, joinWithPassword, deriveJoinKey } from './join.js';
import { BlobStore } from '../memory/blobs.js';
import { MemoryService } from '../memory/service.js';
import {
  DEFAULT_PORT,
  VERSION,
  createLocalSettings,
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

export class HarnessCore {
  /**
   * @param {{ home?: string, logger?: any }} [options]
   */
  constructor(options = {}) {
    this.logger = options.logger || createLogger('harness');
    const loaded = loadLocalSettings({ home: options.home });
    this.home = loaded.home;
    this.paths = ensureDirs(loaded.paths);
    this.settings = loaded.settings;
    this.port = this.settings?.network?.port || DEFAULT_PORT;
    this.events = new EventEmitter();
    this.codeStore = new PairCodeStore({ logger: this.logger });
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
    this.deviceTools = null;
    this.proactive = null;
    this.voice = null;
    this.linkServer = null;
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
   * @param {{ name?: string, deviceName?: string, mode?: 'peer'|'server', password?: string, publicUrl?: string, userName?: string, persona?: any, proactive?: any }} [options]
   */
  async initialize(options = {}) {
    if (this.initialized) throw conflict('这台设备已经属于一个 Harness');
    const mode = options.mode === 'server' ? 'server' : 'peer';
    if (mode === 'server' && !options.password) throw badRequest('服务器模式需要设置密码');

    const settings = createLocalSettings({
      mode,
      port: this.port,
      deviceName: options.deviceName,
      advertiseHost: process.env.N0TS_ADVERTISE_HOST || '',
      publicUrl: options.publicUrl || '',
    });
    if (mode === 'server') {
      Object.assign(settings, generateServerCredentials(options.password));
      settings.publicUrl = options.publicUrl || '';
    }
    settings.workdir = homedir();
    this.settings = settings;
    this.port = settings.network.port;
    await this.activate({ fresh: true, save: true, name: options.name });

    // 首次引导的答案：助手名字、你的昵称、性格、主动交互开关。
    if (options.userName) this.state.updateIdentity({ userName: options.userName });
    if (options.persona && typeof options.persona === 'object') {
      const patch = {};
      for (const key of ['tone', 'boundaries', 'systemPrompt']) {
        if (options.persona[key] !== undefined) patch[key] = String(options.persona[key]).slice(0, 4000);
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

  /** 加入局域网内的 Harness（配对码）。 */
  async join(options) {
    if (this.initialized) throw conflict('这台设备已经属于一个 Harness');
    const endpoint = String(options.endpoint || '').trim();
    if (!endpoint) throw badRequest('请填写另一台设备的地址');
    if (!options.code) throw badRequest('请填写配对码');

    const provisional = createLocalSettings({ mode: 'peer', port: this.port, deviceName: options.deviceName });
    provisional.workdir = homedir();

    const payload = await joinHarness({
      endpoint,
      code: options.code,
      device: {
        id: provisional.device.id,
        name: provisional.device.name,
        platform: provisional.device.platform,
        endpoint: localEndpoint(provisional, this.port),
      },
    });

    provisional.harnessId = payload.harnessId;
    provisional.key = payload.key;
    provisional.createdAt = payload.createdAt || provisional.createdAt;
    provisional.endpoint = localEndpoint(provisional, this.port);
    this.settings = provisional;
    await this.activate({ bootstrapEndpoint: endpoint, save: true });
    return this.snapshot();
  }

  /** 加入服务器（地址 + 密码）。 */
  async joinServer(options) {
    if (this.initialized) throw conflict('这台设备已经属于一个 Harness');
    const serverUrl = String(options.serverUrl || '').trim().replace(/\/+$/, '');
    if (!serverUrl) throw badRequest('请填写服务器地址');
    if (!options.password) throw badRequest('请填写密码');

    const provisional = createLocalSettings({ mode: 'client', port: this.port, deviceName: options.deviceName });
    provisional.workdir = homedir();

    const payload = await joinWithPassword({
      serverUrl,
      password: options.password,
      device: {
        id: provisional.device.id,
        name: provisional.device.name,
        platform: provisional.device.platform,
        endpoint: localEndpoint(provisional, this.port),
      },
    });

    provisional.harnessId = payload.harnessId;
    provisional.key = payload.harnessKey;
    provisional.createdAt = payload.createdAt || provisional.createdAt;
    provisional.serverUrl = payload.serverUrl;
    provisional.serverToken = payload.token;
    provisional.serverName = payload.serverName || '';
    provisional.serverId = payload.serverId || '';
    provisional.endpoint = localEndpoint(provisional, this.port);
    this.settings = provisional;

    // 拉取失败会抛错，此时还没有写 harness.json。
    await this.activate({ bootstrapEndpoint: serverUrl, save: true });
    return this.snapshot();
  }

  /** 服务器模式：设置/重置加入密码（不落明文，只存 scrypt 结果）。 */
  setServerPassword(password, options = {}) {
    if (!this.settings) throw new N0tsError('还没有 Harness', { code: 'not_initialized' });
    if (!password) throw badRequest('密码不能为空');
    if (!this.settings.joinSalt) {
      Object.assign(this.settings, generateServerCredentials(password));
      saveLocalSettings(this.settings, { home: this.home });
      return { changed: true };
    }
    const derived = deriveJoinKey(password, this.settings.joinSalt);
    const current = Buffer.from(this.settings.joinKey || '', 'base64');
    const same = current.length === derived.length && derived.equals(current);
    if (same) return { changed: false };
    if (!options.reset) {
      throw new N0tsError('服务器密码已设置；如果要换密码，请加 --reset-password', {
        code: 'server_password_mismatch',
        status: 400,
      });
    }
    Object.assign(this.settings, generateServerCredentials(password));
    saveLocalSettings(this.settings, { home: this.home });
    return { changed: true };
  }

  /**
   * @param {{ fresh?: boolean, save?: boolean, bootstrapEndpoint?: string, name?: string }} [options]
   */
  async activate(options = {}) {
    if (this.activated) return;
    const settings = this.settings;
    if (!settings) return;
    settings.endpoint = this.endpoint();
    this.audit = new AuditLog({ file: this.paths.audit, logger: this.logger });

    this.memory = new MemoryService({
      paths: this.paths,
      logger: this.logger,
      deviceId: settings.device.id,
      maxValueBytes: 2 * 1024 * 1024,
    }).open();

    if (options.bootstrapEndpoint) {
      await this.pullFrom(options.bootstrapEndpoint);
    }

    this.state = new HarnessState({ memory: this.memory, settings, logger: this.logger });
    if (options.fresh && options.name) {
      this.state.set('harness/profile', { name: String(options.name).slice(0, 40), createdAt: settings.createdAt });
    }
    this.state.ensure();

    // 设备本地执行能力（读写文件、命令），供本机工具和 /api/device/exec 使用。
    this.deviceTools = createDeviceTools({ core: this });

    // 对话回合：模型 + 工具 + 线程。
    this.chat = new ChatService({ core: this });
    this.proactive = new ProactiveService({ core: this });
    this.voice = new VoiceService({ core: this });
    this.browser = new KimiBrowser();
    if (this.state.voice().enabled) this.voice.start();

    this.blobs = new BlobStore({ dir: this.paths.blobsDir });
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
      memory: this.memory,
      tasks: this.tasks,
      blobs: this.blobs,
      codeStore: this.codeStore,
      nonces: this.nonces,
      linkServer: this.linkServer,
      localFetch: (path, method, body) => this.localFetch(path, method, body),
      logger: this.logger.child('peer'),
    });

    const mode = settings.mode || 'peer';
    this.peers = new PeerManager({
      settings,
      state: this.state,
      memory: this.memory,
      blobs: this.blobs,
      logger: this.logger.child('sync'),
      syncFilter: mode === 'server' ? () => false : mode === 'client' ? (device) => device.role === 'server' : () => true,
    });

    if (mode === 'server') {
      this.linkServer = new LinkServer({
        settings,
        state: this.state,
        linksFile: this.paths.links,
        logger: this.logger.child('link'),
        localFetch: (path, method, body) => this.localFetch(path, method, body),
      });
      this.peerServer.linkServer = this.linkServer;
    }

    if (mode === 'client') {
      this.serverLink = new ServerLink({
        settings,
        logger: this.logger.child('link'),
        localFetch: (path, method, body) => this.localFetch(path, method, body),
        onStatus: (connected, error) => this.events.emit('server.status', { connected, error }),
      });
    }

    this.scheduler = new ScheduleRunner({
      state: this.state,
      tasks: this.tasks,
      settings,
      logger: this.logger,
      audit: this.audit,
      events: this.events,
    });

    // 自己的地址写进名册：服务器用 publicUrl，客户端用局域网地址。
    this.state.upsertDevice({
      id: settings.device.id,
      name: settings.device.name,
      platform: settings.device.platform,
      endpoint: mode === 'server' ? settings.publicUrl || this.endpoint() : this.endpoint(),
      role: mode === 'server' ? 'server' : 'device',
    });

    if (options.save) saveLocalSettings(settings, { home: this.home });

    this.tasks.events.on('task.updated', (task) => this.events.emit('task.updated', task));
    this.tasks.events.on('task.output', (payload) => this.events.emit('task.output', payload));
    this.peers.events.on('peer.updated', (payload) => this.events.emit('device.updated', payload));

    this.peers.start();
    if (mode !== 'client') this.scheduler.start();
    if (mode === 'client') this.serverLink.start();
    if (mode !== 'client') this.proactive.start();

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
        path: '/peer/sync',
        body: { since, ops: [] },
        timeoutMs: 20_000,
      });
      const ops = Array.isArray(data?.ops) ? data.ops : [];
      if (ops.length) this.memory.ingest(ops);
      since = ops.length ? ops[ops.length - 1].seq : data?.lastSeq || since;
      rounds += 1;
      if (!data?.hasMore || rounds > 50) break;
    }
    this.logger.info('已从对端拉取 Harness 状态', { endpoint, seq: this.memory.oplog.latestSeq });
  }

  /** 调用自己的 HTTP API（服务器/客户端中继用）。 */
  async localFetch(path, method = 'GET', body) {
    const response = await fetch(`http://127.0.0.1:${this.port}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.settings.uiToken}`,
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

  /** 跨设备调用：服务器直接路由，客户端经服务器转发。 */
  async rpc(target, method = 'GET', path = '/api/health', body) {
    if (this.mode === 'server' && this.linkServer) {
      return this.linkServer.rpc(target, method, path, body);
    }
    if (this.mode === 'client') {
      return peerRequest({
        endpoint: this.settings.serverUrl,
        key: this.settings.key,
        deviceId: this.settings.device.id,
        path: '/peer/rpc',
        body: { target, method, path, body },
        timeoutMs: 25_000,
      });
    }
    throw new N0tsError('当前是局域网直连模式，不支持中继调用', { code: 'rpc_unsupported', status: 400 });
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
      },
      identity: this.state.identity(),
      proactive: this.state.proactive(),
      device: { ...this.settings.device, endpoint: this.endpoint() },
      server: this.settings.serverUrl
        ? { url: this.settings.serverUrl, name: this.settings.serverName, id: this.settings.serverId, connected: Boolean(this.serverLink?.connected) }
        : null,
      devices: this.peers?.peers() || [],
      nearby: this.discovery?.peers() || [],
      counts: { tasks: this.tasks?.stats() || null, memory: this.memory?.stats() || null },
      schedules: this.scheduler?.list().length || 0,
    };
  }

  kick() {
    this.peers?.markDirty();
    this.events.emit('state.updated', { at: Date.now() });
  }

  async close() {
    this.voice?.stop();
    this.proactive?.stop();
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

export function assertInitialized(core) {
  if (!core.initialized || !core.state) {
    throw new N0tsError('这台设备还没有加入任何 Harness', { code: 'not_initialized', status: 409 });
  }
}
