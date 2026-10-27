/**
 * Harness 内核：把这台机器上的记忆、状态、任务、同步、定时装在一起。
 *
 * 关键点：每个安装都是「完整的一份 Harness」，没有客户端/服务端之分。
 * 第一次安装时创建一个 Harness（生成共享密钥），之后其它设备通过配对码加入，
 * 拉取同一份 op log —— 于是人格、配置、设备列表、记忆在每台电脑上都一样。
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
import { BlobStore } from '../memory/blobs.js';
import { MemoryService } from '../memory/service.js';
import {
  DEFAULT_PORT,
  VERSION,
  createLocalSettings,
  ensureDirs,
  loadLocalSettings,
  localEndpoint,
  primaryAddress,
  saveLocalSettings,
} from '../core/config.js';
import { badRequest, conflict, N0tsError } from '../core/errors.js';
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
    this.activated = false;
  }

  get initialized() {
    return Boolean(this.settings);
  }

  get deviceId() {
    return this.settings?.device?.id || '';
  }

  async boot() {
    if (this.initialized) await this.activate();
    return this;
  }

  /**
   * 创建新 Harness（第一次安装）。
   * @param {{ name?: string, deviceName?: string }} [options]
   */
  async initialize(options = {}) {
    if (this.initialized) throw conflict('这台设备已经属于一个 Harness');
    const settings = createLocalSettings({
      port: this.port,
      deviceName: options.deviceName,
      advertiseHost: process.env.N0TS_ADVERTISE_HOST || '',
    });
    settings.workdir = homedir();
    this.settings = settings;
    this.port = settings.network.port;
    await this.activate({ fresh: true, save: true, name: options.name });
    return this.snapshot();
  }

  /**
   * 加入已有 Harness。先完成配对并拉取全量状态，成功后才落盘；
   * 失败则保持「未初始化」，不会生成一个空的人格覆盖掉原来那台。
   * @param {{ endpoint: string, code: string, deviceName?: string }} options
   */
  async join(options) {
    if (this.initialized) throw conflict('这台设备已经属于一个 Harness');
    const endpoint = String(options.endpoint || '').trim();
    if (!endpoint) throw badRequest('请填写另一台设备的地址');
    if (!options.code) throw badRequest('请填写配对码');

    const provisional = createLocalSettings({ port: this.port, deviceName: options.deviceName });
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

    // 拉取失败会抛错，此时还没有写 harness.json。
    await this.activate({ bootstrapEndpoint: endpoint, save: true });
    return this.snapshot();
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
      logger: this.logger.child('peer'),
    });

    this.peers = new PeerManager({
      settings,
      state: this.state,
      memory: this.memory,
      blobs: this.blobs,
      logger: this.logger.child('sync'),
    });

    this.scheduler = new ScheduleRunner({
      state: this.state,
      tasks: this.tasks,
      settings,
      logger: this.logger,
      audit: this.audit,
      events: this.events,
    });

    // 自己的地址写进名册，配对时对方才能回连。
    this.state.upsertDevice({
      id: settings.device.id,
      name: settings.device.name,
      platform: settings.device.platform,
      endpoint: this.endpoint(),
    });

    if (options.save) saveLocalSettings(settings, { home: this.home });

    this.tasks.events.on('task.updated', (task) => this.events.emit('task.updated', task));
    this.tasks.events.on('task.output', (payload) => this.events.emit('task.output', payload));
    this.peers.events.on('peer.updated', (payload) => this.events.emit('device.updated', payload));
    this.scheduler.events = this.events;

    this.peers.start();
    this.scheduler.start();
    this.activated = true;
    this.logger.info('Harness 已就绪', {
      harness: settings.harnessId,
      device: settings.device.name,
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

  /** 本机在局域网中的地址（用于配对与名册）。 */
  endpoint(port = this.port) {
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
      };
    }
    const profile = this.state.profile();
    return {
      initialized: true,
      version: VERSION,
      home: this.home,
      endpoint: this.endpoint(),
      harness: {
        id: this.settings.harnessId,
        name: profile.name,
        createdAt: profile.createdAt,
        persona: this.state.persona(),
      },
      device: { ...this.settings.device, endpoint: this.endpoint() },
      devices: this.peers?.peers() || [],
      counts: { tasks: this.tasks?.stats() || null, memory: this.memory?.stats() || null },
      schedules: this.scheduler?.list().length || 0,
    };
  }

  /** 写操作后调用：立刻把变更推给其它设备。 */
  kick() {
    this.peers?.markDirty();
    this.events.emit('state.updated', { at: Date.now() });
  }

  async close() {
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
