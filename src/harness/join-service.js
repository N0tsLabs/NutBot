/**
 * 密码加入服务（局域网 peer 模式）。
 *
 * 服务器模式由 LinkServer 处理 /join/*；局域网 peer 也使用同一套「地址 + 密码」加入。
 * 这个服务复用 join.js 的 scrypt 挑战/应答，不保存明文密码。
 */
import { RateLimiter } from '../core/rate-limit.js';
import { N0tsError } from '../core/errors.js';
import { VERSION } from '../core/config.js';
import { sendJson } from './http.js';
import { completeJoin, completeLanJoin, JoinChallenges } from './join.js';
import { clientIpFrom, setTrustedProxies, trustedProxiesFrom, trustedProxyListNow } from './request-ip.js';

export class JoinService {
  constructor(options) {
    this.settings = options.settings;
    this.state = options.state;
    this.logger = options.logger;
    this.challenges = new JoinChallenges();
    this.joinLimiter = new RateLimiter({ max: 30, windowMs: 60_000, lockMs: 600_000 });
    this.joinFailLimiter = new RateLimiter({ max: 8, windowMs: 60_000, lockMs: 600_000 });
    this.trustedProxies = trustedProxiesFrom(options.settings);
    setTrustedProxies(this.trustedProxies);
  }

  info() {
    const hasPassword = Boolean(this.settings.joinSalt && this.settings.joinKey);
    const peer = (this.settings.mode || 'peer') === 'peer';
    const openJoin = peer && !hasPassword && this.settings.network?.allowOpenJoin === true;
    return {
      ok: true,
      mode: this.settings.mode || 'peer',
      serverId: this.settings.device.id,
      name: this.state.profile().name,
      salt: this.settings.joinSalt || '',
      version: VERSION,
      joinEnabled: hasPassword || openJoin,
      // 局域网 peer 且没设密码，并且明确打开了 allowOpenJoin 时，才允许直接匹配。
      lanOpen: openJoin,
    };
  }

  challenge(body) {
    if (!this.settings.joinSalt) {
      throw new N0tsError('这台设备还没有设置加入密码', { code: 'join_password_unset', status: 400 });
    }
    const deviceId = String(body?.deviceId || '');
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(deviceId)) throw new N0tsError('设备 ID 非法', { code: 'bad_device' });
    return { ok: true, ...this.challenges.create(deviceId) };
  }

  complete(body) {
    return completeJoin({
      settings: this.settings,
      state: this.state,
      body,
      challenges: this.challenges,
      logger: this.logger,
    });
  }

  completeLan(body) {
    return completeLanJoin({
      settings: this.settings,
      state: this.state,
      body,
      logger: this.logger,
    });
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {URL} url @param {Buffer} raw */
  handleJoin(req, res, url, raw) {
    if (url.pathname === '/join/info' && req.method === 'GET') {
      sendJson(res, 200, this.info());
      return true;
    }
    if (url.pathname === '/join/challenge' && req.method === 'POST') {
      const gate = this.joinLimiter.hit(requestIp(req));
      if (!gate.ok) throw rateLimited(gate.retryAfterMs);
      sendJson(res, 200, this.challenge(parseJson(raw)));
      return true;
    }
    if (url.pathname === '/join/lan' && req.method === 'POST') {
      const ip = requestIp(req);
      // 免密码只允许内网/本机，公网 IP 永远走密码。
      if (!isPrivateIp(ip)) {
        throw new N0tsError('局域网免密码匹配只允许内网设备，公网请使用加入密码', {
          code: 'lan_only',
          status: 403,
        });
      }
      const gate = this.joinLimiter.hit(ip);
      if (!gate.ok) throw rateLimited(gate.retryAfterMs);
      sendJson(res, 200, this.completeLan(parseJson(raw)));
      return true;
    }
    if (url.pathname === '/join/complete' && req.method === 'POST') {
      const ip = requestIp(req);
      const blocked = this.joinFailLimiter.blocked(ip);
      if (blocked.blocked) throw rateLimited(blocked.retryAfterMs);
      try {
        const result = this.complete(parseJson(raw));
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
}

function requestIp(req) {
  return clientIpFrom(req, trustedProxyListNow());
}

/** 内网/链路本地/回环才算「同一局域网」。 */
function isPrivateIp(ip) {
  const value = String(ip || '').toLowerCase();
  if (!value) return false;
  if (value === '127.0.0.1' || value === '::1') return true;
  if (value.startsWith('10.') || value.startsWith('192.168.') || value.startsWith('169.254.')) return true;
  if (value.startsWith('172.')) {
    const second = Number(value.split('.')[1]);
    return second >= 16 && second <= 31;
  }
  if (value.includes(':')) {
    return value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80');
  }
  return false;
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
