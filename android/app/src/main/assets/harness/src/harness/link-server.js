/**
 * 服务器模式：设备通道 + 任务中继。
 *
 * 设备从内网主动连出来，服务器不需要能反向访问它们：
 *   GET  /link/stream       设备保持一条 SSE 长连接
 *   POST /link/heartbeat    心跳
 *   POST /link/rpc-result   响应服务器转发的调用
 *
 * 客户端要操作另一台设备时，调用服务器签名的 /peer/rpc，服务器把请求
 * 从对应设备的通道转发过去，再把结果原样带回来。任务仍然只存在于执行它的设备上，
 * 服务器不复制任务状态 —— 只做路由。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { N0tsError, forbidden, unauthorized } from '../core/errors.js';
import { randomId } from '../core/ids.js';
import { readJson, writeJsonAtomic, VERSION } from '../core/config.js';
import { initSse, sendJson, writeSse } from './http.js';
import { completeJoin, JoinChallenges } from './join.js';
import { checkPeerRpc } from './peer-rpc-policy.js';
import { RateLimiter } from '../core/rate-limit.js';
import { clientIpFrom, setTrustedProxies, trustedProxiesFrom, trustedProxyListNow } from './request-ip.js';

const ONLINE_TTL_MS = 30_000;
const RPC_TIMEOUT_MS = 15_000;

export class LinkServer {
  /**
   * @param {{ settings: any, state: any, linksFile: string, logger?: any, localFetch: Function, onDeviceOnline?: (deviceId: string) => void }} options
   */
  constructor(options) {
    this.settings = options.settings;
    this.state = options.state;
    this.linksFile = options.linksFile;
    this.logger = options.logger;
    this.localFetch = options.localFetch;
    this.onDeviceOnline = options.onDeviceOnline || null;
    this.challenges = new JoinChallenges();
    // 加入接口限流：challenge 防刷，complete 只对失败计数并锁定。
    this.joinLimiter = new RateLimiter({ max: 30, windowMs: 60_000, lockMs: 600_000 });
    this.joinFailLimiter = new RateLimiter({ max: 8, windowMs: 60_000, lockMs: 600_000 });
    this.trustedProxies = trustedProxiesFrom(options.settings);
    setTrustedProxies(this.trustedProxies);
    /** @type {Map<string, any>} deviceId -> SSE response */
    this.channels = new Map();
    /** @type {Map<string, { resolve: Function, timer: NodeJS.Timeout }>} */
    /** @type {Map<string, { resolve: Function, reject: Function, timer: any, encrypted?: boolean }>} */
    this.pending = new Map();
    /** @type {Map<string, { tokenHash: string, lastSeen: number, name: string, online?: boolean }>} */
    this.links = new Map();
    this.load();
  }

  get serverId() {
    return this.settings.device.id;
  }

  load() {
    if (!existsSync(this.linksFile)) return;
    const data = readJson(this.linksFile, { devices: {} });
    // online 不落盘：重启后必须等设备重新连上/心跳，避免把上次的在线状态带进来。
    for (const [id, entry] of Object.entries(data.devices || {})) {
      this.links.set(id, { ...entry, online: false });
    }
  }

  save() {
    mkdirSync(dirname(this.linksFile), { recursive: true });
    writeJsonAtomic(this.linksFile, {
      version: 1,
      devices: Object.fromEntries(this.links),
    });
  }

  /* ------------------------------ 加入 ------------------------------ */

  joinInfo() {
    return {
      ok: true,
      mode: this.settings.mode || 'server',
      serverId: this.serverId,
      name: this.state.profile().name,
      salt: this.settings.joinSalt,
      version: VERSION,
      joinEnabled: Boolean(this.settings.joinSalt && this.settings.joinKey),
    };
  }

  joinChallenge(body) {
    if (!this.settings.joinSalt) throw new N0tsError('服务器还没有设置密码', { code: 'server_password_unset', status: 400 });
    const deviceId = String(body?.deviceId || '');
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(deviceId)) throw new N0tsError('设备 ID 非法', { code: 'bad_device' });
    return { ok: true, ...this.challenges.create(deviceId) };
  }

  joinComplete(body) {
    const result = completeJoin({
      settings: this.settings,
      state: this.state,
      body,
      challenges: this.challenges,
      logger: this.logger,
    });
    this.issueToken(body.device.id, body.device.name, result.token);
    return result;
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {URL} url @param {Buffer} raw */
  handleJoin(req, res, url, raw) {
    if (url.pathname === '/join/info' && req.method === 'GET') {
      sendJson(res, 200, this.joinInfo());
      return true;
    }
    if (url.pathname === '/join/challenge' && req.method === 'POST') {
      const gate = this.joinLimiter.hit(requestIp(req));
      if (!gate.ok) throw rateLimited(gate.retryAfterMs);
      sendJson(res, 200, this.joinChallenge(parseJson(raw)));
      return true;
    }
    if (url.pathname === '/join/complete' && req.method === 'POST') {
      const ip = requestIp(req);
      const blocked = this.joinFailLimiter.blocked(ip);
      if (blocked.blocked) throw rateLimited(blocked.retryAfterMs);
      try {
        const result = this.joinComplete(parseJson(raw));
        this.joinFailLimiter.clear(ip);
        sendJson(res, 200, result);
        return true;
      } catch (err) {
        this.joinFailLimiter.fail(ip);
        throw err;
      }
    }
    sendJson(res, 404, { ok: false, error: { code: 'not_found', message: '未知加入接口' } });
    return true;
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {URL} url @param {Buffer} raw @param {string} token */
  handleLink(req, res, url, raw, token) {
    const deviceId = this.authenticateToken(token);
    if (!deviceId) throw unauthorized('设备令牌无效', 'link_unauthorized');

    if (url.pathname === '/link/stream' && req.method === 'GET') {
      this.stream(req, res, token);
      return true;
    }
    if (url.pathname === '/link/heartbeat' && req.method === 'POST') {
      sendJson(res, 200, this.heartbeat(deviceId, req));
      return true;
    }
    if (url.pathname === '/link/rpc-result' && req.method === 'POST') {
      const body = parseJson(raw);
      const resolved = this.resolveRpc(body?.id, body);
      sendJson(res, 200, { ok: resolved });
      return true;
    }
    sendJson(res, 404, { ok: false, error: { code: 'not_found', message: `未知通道接口 ${url.pathname}` } });
    return true;
  }

  /* ------------------------------ 令牌 ------------------------------ */

  issueToken(deviceId, name, token) {
    this.links.set(deviceId, {
      tokenHash: hashToken(token),
      name: String(name || '').slice(0, 64),
      lastSeen: Date.now(),
    });
    this.save();
  }

  authenticateToken(token) {
    if (!token) return null;
    const hash = hashToken(token);
    for (const [deviceId, entry] of this.links) {
      if (entry.tokenHash === hash) return deviceId;
    }
    return null;
  }

  touch(deviceId) {
    const entry = this.links.get(deviceId);
    if (!entry) return;
    entry.lastSeen = Date.now();
    entry.online = true;
  }

  /** 通道主动断开时立刻判离线；lastSeen 保留为最后一次真实联系时间用于展示。 */
  markOffline(deviceId) {
    const entry = this.links.get(deviceId);
    if (entry) entry.online = false;
  }

  isOnline(deviceId) {
    if (deviceId === this.serverId) return true;
    const entry = this.links.get(deviceId);
    if (!entry) return false;
    if (Date.now() - Number(entry.lastSeen || 0) >= ONLINE_TTL_MS) return false;
    // 通道存在不代表还活着（半开连接要靠心跳超时）；主动断开时 cleanup 会把 online 置 false。
    if (entry.online === false) return false;
    return this.channels.has(deviceId) || entry.online === true;
  }

  revoke(deviceId) {
    this.links.delete(deviceId);
    this.save();
    const channel = this.channels.get(deviceId);
    if (channel) {
      try {
        channel.end();
      } catch {
        /* ignore */
      }
    }
    this.channels.delete(deviceId);
  }

  /* ------------------------------ 通道 ------------------------------ */

  stream(req, res, token) {
    const deviceId = this.authenticateToken(token);
    if (!deviceId) throw unauthorized('设备令牌无效', 'link_unauthorized');

    const previous = this.channels.get(deviceId);
    if (previous) {
      try {
        previous.end();
      } catch {
        /* ignore */
      }
    }
    initSse(res);
    writeSse(res, 'hello', { deviceId, version: VERSION, serverTime: new Date().toISOString() });
    this.channels.set(deviceId, res);
    this.touch(deviceId);
    this.logger?.info?.('设备已连接', { deviceId, name: this.links.get(deviceId)?.name });
    try {
      this.onDeviceOnline?.(deviceId);
    } catch (err) {
      this.logger?.warn?.('设备上线回调失败', { deviceId, error: err.message });
    }

    const ping = setInterval(() => {
      try {
        res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        /* ignore */
      }
    }, 15_000);
    ping.unref?.();

    const cleanup = () => {
      clearInterval(ping);
      if (this.channels.get(deviceId) === res) {
        this.channels.delete(deviceId);
        this.markOffline(deviceId);
        this.save();
        this.logger?.info?.('设备离线', { deviceId, name: this.links.get(deviceId)?.name || '' });
      }
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    return true;
  }

  heartbeat(deviceId, req = null) {
    this.touch(deviceId);
    // 设备换了 IP 时自动更新地址，不让用户手改。
    const device = this.state.device(deviceId);
    const ip = typeof requestIp === 'function' ? requestIp(req) : '';
    if (device?.endpoint && ip && ip !== 'unknown') {
      let port = '';
      try {
        port = new URL(device.endpoint).port;
      } catch {
        port = '';
      }
      const endpoint = `http://${ip}:${port || 17890}`;
      if (device.endpoint !== endpoint) {
        this.state.upsertDevice({ ...device, endpoint });
      }
    }
    return { ok: true, serverTime: new Date().toISOString() };
  }

  /* ------------------------------ RPC ------------------------------ */

  /**
   * @param {string} target 设备 ID 或 `*`
   */
  /** 向所有在线设备推一条事件（对话事件用；不落盘、不重试）。 */
  broadcastEvent(event, payload) {
    let sent = 0;
    for (const channel of this.channels.values()) {
      if (writeSse(channel, event, payload)) sent += 1;
    }
    return sent;
  }

  /**
   * 向目标设备发起一次调用。
   * 传入 options.enc 时只转发密文（服务器读不到内容），由发起方解密响应。
   */
  async rpc(target, method = 'GET', path = '/api/health', body, options = {}) {
    if (target === '*') return this.broadcast(method, path);
    if (target === this.serverId) {
      // 服务器本机执行：仍然按发起方记账（远端设备经 /peer/rpc 进来时带 from）。
      // 白名单在入口（peer-server）已经校验过，这里再兜一次底。
      const allowed = checkPeerRpc(method, path);
      if (!allowed.ok) throw forbidden(allowed.message, allowed.code);
      return this.localFetch(path, method, body, options.from ? { actor: `peer:${options.from}` } : {});
    }
    const channel = this.channels.get(target);
    if (!channel) throw new N0tsError('目标设备当前不在线', { code: 'device_offline', status: 409 });

    const id = randomId('rpc', 10);
    const encrypted = Boolean(options?.enc);
    const promise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new N0tsError('设备响应超时', { code: 'device_timeout', status: 504 }));
      }, RPC_TIMEOUT_MS);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer, encrypted });
    });

    const payload = encrypted
      ? { id, enc: options.enc, from: options.from || '' }
      // 明文也要带 from：目标设备把这次调用记在发起方名下，而不是冒充本机。
      : { id, method, path, body, from: options.from || '' };
    const sent = writeSse(channel, 'rpc', payload);
    if (!sent) {
      this.pending.delete(id);
      throw new N0tsError('设备通道不可用', { code: 'device_offline', status: 409 });
    }
    return promise;
  }

  resolveRpc(id, result) {
    const entry = this.pending.get(id);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.pending.delete(id);

    // 密文响应：服务器不判断成功与否，原样交给发起方解密（错误也在密文里）。
    if (entry.encrypted) {
      if (result?.enc) entry.resolve(result.enc);
      else {
        entry.reject(
          new N0tsError(result?.error?.message || '目标设备没有返回密文', {
            code: result?.error?.code || 'device_error',
            status: result?.status || 500,
          }),
        );
      }
      return true;
    }

    if (result?.ok === false || (typeof result?.status === 'number' && result.status >= 400)) {
      entry.reject(
        new N0tsError(result?.error?.message || result?.body?.error?.message || '设备调用失败', {
          code: result?.error?.code || result?.body?.error?.code || 'device_error',
          status: result?.status || 500,
        }),
      );
    } else {
      entry.resolve(result?.body ?? result);
    }
    return true;
  }

  async broadcast(method, path) {
    const ids = [this.serverId, ...this.channels.keys()];
    // 任务列表要的是「每台设备本机任务」，否则客户端会把广播再转发回服务器，形成递归。
    const targetPath = path.startsWith('/api/tasks') ? `${path}${path.includes('?') ? '&' : '?'}local=1` : path;
    const settled = await Promise.allSettled(ids.map((id) => this.rpc(id, method, targetPath)));
    const responses = settled.filter((item) => item.status === 'fulfilled').map((item) => item.value);

    if (path.startsWith('/api/tasks')) {
      const tasks = [];
      for (let index = 0; index < responses.length; index++) {
        const response = responses[index];
        const device = this.deviceInfo(ids[index]);
        for (const task of response?.tasks || []) {
          tasks.push({ ...task, deviceId: ids[index], deviceName: device.name, remote: ids[index] !== this.serverId });
        }
      }
      tasks.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return { ok: true, tasks, devices: this.cluster().devices };
    }
    return { ok: true, responses };
  }

  /* ------------------------------ 集群信息 ------------------------------ */

  deviceInfo(deviceId) {
    if (deviceId === this.serverId) {
      return {
        ...(this.state.device(this.serverId) || {}),
        id: this.serverId,
        name: this.settings.device.name,
        platform: this.settings.device.platform,
        role: 'server',
      };
    }
    const device = this.state.device(deviceId) || {};
    const link = this.links.get(deviceId);
    return {
      ...device,
      id: deviceId,
      name: device.name || link?.name || deviceId,
      role: device.role || 'device',
    };
  }

  cluster() {
    const known = new Set([this.serverId, ...this.links.keys(), ...this.state.devices().map((d) => d.id)]);
    const devices = [...known].map((id) => {
      const base = this.deviceInfo(id);
      const lastSeen = id === this.serverId ? Date.now() : this.links.get(id)?.lastSeen;
      return {
        ...base,
        online: this.isOnline(id),
        lastSeen: lastSeen ? new Date(lastSeen).toISOString() : base.updatedAt || null,
      };
    }).filter((device) => device.id === this.serverId || device.endpoint);
    devices.sort((a, b) => Number(b.role === 'server') - Number(a.role === 'server') || Number(b.online) - Number(a.online));
    // 同一台电脑可能因为重装/重新加入留下多条记录；按「地址 + 平台」去重。
    // 如果服务器自己就在这台电脑上，同地址的客户端实例也一并隐藏（它就是服务器本机）。
    const keyOf = (device) => {
      try {
        const url = new URL(String(device.endpoint || ''));
        return `${url.hostname.toLowerCase()}:${url.port || 'default'}`;
      } catch {
        return '';
      }
    };
    const rank = (device) => (device.role === 'server' ? 4 : 0) + (device.online ? 2 : 0) + (device.id === this.serverId ? 1 : 0);
    const grouped = new Map();
    for (const device of devices) {
      const endpoint = keyOf(device);
      const key = endpoint ? `${endpoint}:${device.platform || 'unknown'}` : `id:${device.id}`;
      const previous = grouped.get(key);
      if (!previous || rank(device) > rank(previous)) grouped.set(key, device);
    }
    return { ok: true, devices: [...grouped.values()] };
  }

  close() {
    for (const channel of this.channels.values()) {
      try {
        channel.end();
      } catch {
        /* ignore */
      }
    }
    this.channels.clear();
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new N0tsError('服务器关闭', { code: 'server_closed', status: 503 }));
      this.pending.delete(id);
    }
    this.save();
  }
}

function hashToken(token) {
  return createHash('sha256').update(`n0ts:link:v1:${token}`).digest('hex');
}

function requestIp(req) {
  return clientIpFrom(req, trustedProxyListNow());
}

function rateLimited(retryAfterMs) {
  const seconds = Math.max(1, Math.ceil((Number(retryAfterMs) || 1000) / 1000));
  return new N0tsError(`请求过于频繁，请 ${seconds} 秒后再试`, {
    code: 'rate_limited',
    status: 429,
  });
}

function parseJson(raw) {
  if (!raw || !raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new N0tsError('请求体不是合法 JSON', { code: 'invalid_json', status: 400 });
  }
}
