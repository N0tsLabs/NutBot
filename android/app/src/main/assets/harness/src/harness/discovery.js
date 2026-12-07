/**
 * 局域网自动发现（UDP 组播 + 广播兜底）。
 *
 * 每台设备每 5 秒广播一条很小的 JSON：我是谁、Harness 是谁、我在哪个地址。
 * 只广播「可公开的元信息」，不带任何密钥；加入仍然需要「地址 + 加入密码」。
 *
 * 为什么不用 mDNS：零依赖实现完整 DNS-SD 解析容易出错；这里只需要「发现」，
 * 用自定义组播 + 广播已经够用，且 Windows/macOS/Linux 行为一致。
 * 网络不支持组播时，255.255.255.255 广播通常会兜底成功。
 */
import dgram from 'node:dgram';
import { VERSION, primaryAddress } from '../core/config.js';

const GROUP = '239.255.42.99';
const PORT = 17899;
const TTL_MS = 15_000;
const INTERVAL_MS = 5_000;

export class DiscoveryService {
  /**
   * @param {{ settings: any, logger?: any, onUpdate?: Function }} options
   */
  constructor(options) {
    this.settings = options.settings;
    this.logger = options.logger;
    this.onUpdate = options.onUpdate;
    this.socket = null;
    this.timer = null;
    this.pruneTimer = null;
    /** @type {Map<string, any>} */
    this.items = new Map();
    this.started = false;
  }

  get deviceId() {
    return this.settings.device.id;
  }

  start() {
    if (this.started || !this.settings) return;
    this.started = true;
    this.socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    this.socket.on('error', (err) => {
      this.logger?.warn?.('局域网发现套接字异常', { error: err.message });
      try {
        this.socket?.close();
      } catch {
        /* ignore */
      }
      this.socket = null;
    });

    this.socket.on('message', (buffer, rinfo) => this.receive(buffer, rinfo));

    this.socket.bind(PORT, '0.0.0.0', () => {
      try {
        this.socket.addMembership(GROUP);
      } catch (err) {
        this.logger?.debug?.('加入组播失败，只依赖广播', { error: err.message });
      }
      try {
        this.socket.setMulticastTTL(1);
        this.socket.setMulticastLoopback(true);
        this.socket.setBroadcast(true);
      } catch {
        /* ignore */
      }
      this.announce();
    });

    this.timer = setInterval(() => this.announce(), INTERVAL_MS);
    this.timer.unref?.();
    this.pruneTimer = setInterval(() => this.prune(), INTERVAL_MS);
    this.pruneTimer.unref?.();
  }

  stop() {
    this.started = false;
    if (this.timer) clearInterval(this.timer);
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    this.timer = null;
    this.pruneTimer = null;
    try {
      this.socket?.close();
    } catch {
      /* ignore */
    }
    this.socket = null;
    this.items.clear();
  }

  announcement() {
    return {
      v: 1,
      harnessId: this.settings.harnessId,
      deviceId: this.settings.device.id,
      name: this.settings.device.name,
      platform: this.settings.device.platform,
      port: this.settings.network?.port || 0,
      endpoint: `http://${primaryAddress()}:${this.settings.network?.port || 0}`,
      mode: this.settings.mode || 'peer',
      // 客户端模式本身不收人，但把大脑地址公开出来，别人可以直接加入它的服务器。
      serverUrl: this.settings.mode === 'client' ? String(this.settings.serverUrl || '') : '',
      serverName: this.settings.mode === 'client' ? String(this.settings.serverName || '') : '',
      serverId: this.settings.mode === 'client' ? String(this.settings.serverId || '') : '',
      lanOpen: (this.settings.mode || 'peer') === 'peer'
        && !this.settings.joinSalt
        && this.settings.network?.allowOpenJoin === true,
      // 只有服务器和已设置加入密码的局域网主机出现在“附近设备”里；
      // 普通成员/客户端不再广播成可加入的主机。
      discoverable: (this.settings.mode || 'peer') === 'server'
        || ((this.settings.mode || 'peer') === 'peer' && Boolean(this.settings.joinSalt && this.settings.joinKey)),
      version: VERSION,
      ts: Date.now(),
    };
  }

  announce() {
    if (!this.socket) return;
    const buffer = Buffer.from(JSON.stringify(this.announcement()));
    try {
      this.socket.send(buffer, PORT, GROUP);
    } catch {
      /* ignore */
    }
    try {
      this.socket.send(buffer, PORT, '255.255.255.255');
    } catch {
      /* ignore */
    }
  }

  receive(buffer, rinfo) {
    let payload;
    try {
      payload = JSON.parse(buffer.toString('utf8'));
    } catch {
      return;
    }
    if (!payload || payload.v !== 1) return;
    if (!payload.deviceId || payload.deviceId === this.deviceId) return;
    if (typeof payload.name !== 'string') return;

    const endpoint = typeof payload.endpoint === 'string' && /^https?:\/\//.test(payload.endpoint)
      ? payload.endpoint.replace(/\/+$/, '')
      : `http://${rinfo.address}:${Number(payload.port) || 17890}`;

    this.items.set(payload.deviceId, {
      deviceId: String(payload.deviceId).slice(0, 64),
      name: String(payload.name).slice(0, 64),
      platform: String(payload.platform || 'unknown').slice(0, 32),
      harnessId: String(payload.harnessId || ''),
      endpoint,
      address: rinfo.address,
      port: Number(payload.port) || 0,
      mode: String(payload.mode || 'peer'),
      serverUrl: String(payload.serverUrl || '').replace(/\/+$/, ''),
      serverName: String(payload.serverName || ''),
      serverId: String(payload.serverId || ''),
      lanOpen: Boolean(payload.lanOpen),
      discoverable: payload.discoverable !== false,
      version: String(payload.version || ''),
      lastSeen: Date.now(),
      seenAt: new Date().toISOString(),
    });
    this.onUpdate?.(this.peers());
  }

  prune() {
    const now = Date.now();
    let changed = false;
    for (const [id, item] of this.items) {
      if (now - item.lastSeen > TTL_MS) {
        this.items.delete(id);
        changed = true;
      }
    }
    if (changed) this.onUpdate?.(this.peers());
  }

  peers() {
    const now = Date.now();
    const unique = new Map();
    for (const item of this.items.values()) {
      if (now - item.lastSeen > TTL_MS) continue;
      // 已经在同一个 Harness 里，不需要再“加入”一次。
      if (item.harnessId && item.harnessId === this.settings.harnessId) continue;
      if (!item.discoverable) continue;
      if (item.mode === 'client') continue;
      // 按设备 ID 去重；同一台电脑上的 server + client 是两个真实实例，都保留。
      unique.set(item.deviceId, item);
    }
    return [...unique.values()]
      .map((item) => ({
        ...item,
        // 客户端自己没有加入密码，不能直接收人；但可以加入它背后的服务器。
        joinTarget: item.mode === 'client' ? (item.serverUrl || '') : item.endpoint,
        joinable: item.mode !== 'client' || Boolean(item.serverUrl),
        joinMode: item.mode === 'client' ? 'server' : item.lanOpen ? 'lan' : 'password',
      }))
      .sort((a, b) => b.lastSeen - a.lastSeen);
  }
}

export { GROUP as DISCOVERY_GROUP, PORT as DISCOVERY_PORT };
