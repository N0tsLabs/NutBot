/**
 * 设备之间的同步与远程调用。
 *
 * 每个设备都是完整的 Harness（本地可读写、可执行任务），彼此之间没有主从。
 * 同步是「按需增量」：谁改了东西，就在几秒内把新的 op 推给其它设备，
 * 同时把对方的增量拉回来。断网时各自继续工作，恢复后按 HLC 合并。
 *
 * 任务不复制：任务只在执行它的设备上存在。发起方通过 /peer/tasks 代理创建，
 * 列表视图再把各设备的结果聚合起来 —— 这样不会出现「任务状态两边不一致」。
 */
import { EventEmitter } from 'node:events';
import { peerRequest, signHeaders } from './pairing.js';
import { defaultSyncConfig } from './defaults.js';
import { currentEpoch } from '../core/config.js';

const ONLINE_TTL_MS = 35_000;

export class PeerManager {
  /**
   * @param {{ settings: any, state: any, memory: any, blobs?: any, logger?: any, syncFilter?: (device: any) => boolean, syncConfig?: any, onRekeyRequired?: (peer: any, err: any) => Promise<any> }} options
   */
  constructor(options) {
    this.settings = options.settings;
    this.state = options.state;
    this.memory = options.memory;
    this.blobs = options.blobs;
    this.logger = options.logger;
    this.syncConfig = { ...defaultSyncConfig(), ...(options.syncConfig || {}) };
    /** @param {any} device */
    this.syncFilter = options.syncFilter || (() => true);
    /** 对端要求换钥时调用（core 实现），返回后本机 settings 已更新。 */
    this.onRekeyRequired = options.onRekeyRequired || null;
    this.events = new EventEmitter();

    /** @type {Map<string, number>} 每个 peer 已拉取到的「对方 seq」 */
    this.cursors = new Map();
    /** @type {Map<string, number>} 每个 peer 已推送到的「本地 seq」 */
    this.pushed = new Map();
    /** @type {Map<string, { at: number, error: string, version?: string }>} */
    this.status = new Map();
    /** @type {Set<string>} */
    this.inflight = new Set();

    this.timer = null;
    this.dirtyTimer = null;
    this.stopped = true;
  }

  get selfId() {
    return this.settings.device.id;
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.timer = setInterval(() => void this.syncAll(), Math.max(3, this.syncConfig.intervalSec) * 1000);
    this.timer.unref?.();
    void this.syncAll();
    this.logger?.info?.('同步已启动', { intervalSec: this.syncConfig.intervalSec, peers: this.peers().length });
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.dirtyTimer) clearTimeout(this.dirtyTimer);
    this.timer = null;
    this.dirtyTimer = null;
  }

  /** 本地写入后调用：短延迟合并多次写入，然后立刻推给其它设备。 */
  markDirty() {
    if (this.stopped) return;
    if (this.dirtyTimer) return;
    this.dirtyTimer = setTimeout(() => {
      this.dirtyTimer = null;
      void this.syncAll();
    }, 700);
    this.dirtyTimer.unref?.();
  }

  /** 名册 + 在线状态。self 永远在线。 */
  peers() {
    const now = Date.now();
    return this.state
      .devices()
      .map((device) => {
        const status = this.status.get(device.id);
        const isSelf = device.id === this.selfId;
        const online = isSelf || Boolean(status && now - status.at < ONLINE_TTL_MS);
        return {
          ...device,
          self: isSelf,
          online,
          lastSeen: status ? new Date(status.at).toISOString() : device.updatedAt || null,
          lastError: isSelf ? '' : status?.error || '',
          version: status?.version || '',
        };
      })
      .sort((a, b) => Number(b.self) - Number(a.self) || String(a.name).localeCompare(String(b.name)));
  }

  peerList() {
    return this.peers().filter((peer) => !peer.self && this.syncFilter(peer));
  }

  findPeer(id) {
    return this.state.devices().find((device) => device.id === id) || null;
  }

  async syncAll() {
    const peers = this.peerList().filter((peer) => peer.endpoint);
    await Promise.allSettled(peers.map((peer) => this.syncPeer(peer)));
  }

  /** @param {{ id: string, endpoint: string, name?: string, role?: string }} peer */
  async syncPeer(peer) {
    // 客户端只跟服务器同步。服务器写进名册的可能是自己的局域网/公网地址，而客户端加入时用的
    // 是它真正能访问的地址（回环、隧道或固定入口）；优先用加入地址，否则会出现
    // 「通道已连接、同步却 fetch failed」的假在线。中继 RPC 本来就一直用 serverUrl。
    const endpoint = peer.role === 'server' && this.settings.mode === 'client' && this.settings.serverUrl
      ? this.settings.serverUrl
      : peer.endpoint;
    if (this.stopped || !endpoint || this.inflight.has(peer.id)) return;
    const target = endpoint === peer.endpoint ? peer : { ...peer, endpoint };
    this.inflight.add(peer.id);
    try {
      let cursor = this.cursors.get(peer.id) || 0;
      let pushed = this.pushed.get(peer.id) || 0;
      let rounds = 0;
      let lastResponse = null;
      let recovered = false;

      for (;;) {
        const outgoing = this.memory.since(pushed, this.syncConfig.batchSize);
        // 本机日志压缩后，游标可能永远落在 baseSeq 之前。这时不能再推增量，
        // 而是把当前物化状态作为快照推给对端。
        const outgoingSnapshot = outgoing.needSnapshot ? this.memory.snapshot() : null;
        let response;
        try {
          response = await this.call(target, '/peer/sync', {
            body: outgoingSnapshot
              ? { since: cursor, snapshot: outgoingSnapshot }
              : { since: cursor, ops: outgoing.ops },
            timeoutMs: this.syncConfig.timeoutMs,
          });
        } catch (err) {
          if (!recovered && err?.code === 'peer_rekey_required' && this.onRekeyRequired) {
            recovered = true;
            await this.onRekeyRequired(target, err);
            continue;
          }
          throw err;
        }
        lastResponse = response;

        if (response?.snapshot) this.memory.ingestSnapshot(response.snapshot);
        const incoming = Array.isArray(response?.ops) ? response.ops : [];
        if (incoming.length) this.memory.ingest(incoming);
        if (response?.snapshot && typeof response.snapshot.latestSeq === 'number') {
          cursor = response.snapshot.latestSeq;
        } else if (incoming.length) {
          cursor = incoming[incoming.length - 1].seq;
        } else if (typeof response?.lastSeq === 'number') {
          cursor = Math.max(cursor, response.lastSeq);
        }
        if (outgoingSnapshot) pushed = outgoingSnapshot.latestSeq;
        else if (outgoing.ops.length) pushed = outgoing.ops[outgoing.ops.length - 1].seq;

        this.cursors.set(peer.id, cursor);
        this.pushed.set(peer.id, pushed);

        rounds += 1;
        const more = Boolean(response?.hasMore)
          || (!outgoingSnapshot && outgoing.ops.length === this.syncConfig.batchSize)
          || (outgoingSnapshot && this.memory.oplog.latestSeq > pushed);
        if (!more || rounds > 20) break;
      }

      const previous = this.status.get(peer.id);
      this.status.set(peer.id, { at: Date.now(), error: '', version: lastResponse?.version || previous?.version });
      if (previous?.error) this.logger?.info?.('设备恢复同步', { peer: peer.name });
    } catch (err) {
      const previous = this.status.get(peer.id);
      this.status.set(peer.id, { at: previous?.at || 0, error: err.message, version: previous?.version });
      if (!previous?.error || previous.error !== err.message) {
        this.logger?.warn?.('同步失败', { peer: peer.name, error: err.message });
      }
    } finally {
      this.inflight.delete(peer.id);
      this.events.emit('peer.updated', { id: peer.id });
    }
  }

  /**
   * 已签名的 peer 请求。
   * @param {{ id: string, endpoint: string, name?: string }} peer
   */
  call(peer, path, options = {}) {
    if (!peer.endpoint) throw new Error('设备缺少地址');
    return peerRequest({
      endpoint: peer.endpoint,
      key: this.settings.key,
      deviceId: this.selfId,
      path,
      method: options.method || 'POST',
      body: options.body,
      epoch: currentEpoch(this.settings),
      timeoutMs: options.timeoutMs || 8000,
    }).then((result) => {
      // RPC 可能比第一轮同步更早完成，刚读到的远端任务也应出现在聚合列表里。
      if (path !== '/peer/sync') {
        const previous = this.status.get(peer.id);
        this.status.set(peer.id, { at: Date.now(), error: previous?.error || '', version: previous?.version });
      }
      return result;
    });
  }

  async ping(peer) {
    const response = await fetch(`${peer.endpoint.replace(/\/+$/, '')}/peer/hello`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    this.status.set(peer.id, { at: Date.now(), error: '', version: data.version });
    return data;
  }

  /* ------------------------------ 远程任务 ------------------------------ */

  async createRemoteTask(peer, spec) {
    return this.call(peer, '/peer/tasks', { body: spec });
  }

  async listRemoteTasks(peer, options = {}) {
    return this.call(peer, `/peer/tasks?limit=${Number(options.limit) || 50}`, {
      method: 'GET',
      timeoutMs: options.timeoutMs || 1600,
    });
  }

  async getRemoteTask(peer, id) {
    return this.call(peer, `/peer/tasks/${encodeURIComponent(id)}`, { method: 'GET', timeoutMs: 5000 });
  }

  async cancelRemoteTask(peer, id) {
    return this.call(peer, `/peer/tasks/${encodeURIComponent(id)}/cancel`, { body: {} });
  }

  async approveRemoteTask(peer, id) {
    return this.call(peer, `/peer/tasks/${encodeURIComponent(id)}/approve`, { body: {} });
  }

  async fetchBlob(peer, sha) {
    const response = await fetch(`${peer.endpoint.replace(/\/+$/, '')}/peer/blob/${sha}`, {
      headers: this.signedGetHeaders(`/peer/blob/${sha}`),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`拉取附件失败：HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }

  signedGetHeaders(path) {
    return signHeaders(this.settings.key, this.selfId, 'GET', path, Buffer.alloc(0), currentEpoch(this.settings));
  }

  /** 聚合各设备的任务列表，用于「看到所有设备在干什么」。 */
  async aggregateTasks(options = {}) {
    const peers = this.peerList().filter((peer) => peer.online && peer.endpoint);
    const results = await Promise.allSettled(
      peers.map(async (peer) => {
        const data = await this.listRemoteTasks(peer, { limit: options.limit || 30 });
        return (data?.tasks || []).map((task) => ({
          ...task,
          deviceId: peer.id,
          deviceName: peer.name,
          remote: true,
        }));
      }),
    );
    return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
  }
}
