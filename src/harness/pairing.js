/**
 * 设备配对与点对点请求签名。
 *
 * 目标：新电脑装好软件后，输入另一个设备上显示的一串配对码就能「加入同一个 Harness」，
 * 不需要服务器、不需要账号系统。
 *
 * 配对流程（一次性、10 分钟有效）：
 *   1. 已在 Harness 中的设备 A 生成配对码，显示 码 + 局域网地址；
 *   2. 新设备 B 生成临时 X25519 密钥对，把公钥和自身信息发给 A；
 *   3. A 用一次性配对码校验，做 ECDH，派生 AES-256-GCM 密钥，
 *      把 {harnessId, 共享密钥, 名称} 加密后返回；
 *   4. B 解密并落盘，随后用共享密钥做 HMAC 签名，开始增量同步。
 *
 * 之后所有 peer 请求都带 HMAC 签名（时间戳 + 随机 nonce 防重放）。
 * 这是「局域网内互信」模型：拿到共享密钥的设备就是这个 Harness 的一部分，
 * 所以配对码等同于临时入场券，务必短时效、一次性、限流。
 */
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { N0tsError, unauthorized } from '../core/errors.js';
import { currentEpoch } from '../core/config.js';

const SIGN_PREFIX = 'n0ts-peer-v1';
const MAX_SKEW_MS = 120 * 1000;

/* ------------------------------ 防重放 ------------------------------ */

export class NonceCache {
  constructor(options = {}) {
    this.ttlMs = options.ttlMs || MAX_SKEW_MS * 2;
    this.max = options.max || 5000;
    /** @type {Map<string, number>} */
    this.seen = new Map();
  }

  /** 首次出现返回 true；重放返回 false。 */
  check(deviceId, nonce) {
    this.cleanup();
    const key = `${deviceId}:${nonce}`;
    if (this.seen.has(key)) return false;
    this.seen.set(key, Date.now());
    if (this.seen.size > this.max) {
      const oldest = this.seen.keys().next().value;
      this.seen.delete(oldest);
    }
    return true;
  }

  cleanup() {
    const deadline = Date.now() - this.ttlMs;
    for (const [key, at] of this.seen) {
      if (at < deadline) this.seen.delete(key);
      else break;
    }
  }
}

/* ------------------------------ 请求签名 ------------------------------ */

export function canonicalRequest(deviceId, timestamp, nonce, method, path, bodyBuffer) {
  const bodyHash = createHash('sha256').update(bodyBuffer || Buffer.alloc(0)).digest('hex');
  return [SIGN_PREFIX, deviceId, String(timestamp), nonce, String(method).toUpperCase(), path, bodyHash].join('\n');
}

export function signHeaders(key, deviceId, method, path, bodyBuffer, epoch = 1) {
  const timestamp = Date.now();
  const nonce = randomBytes(12).toString('base64url');
  const signature = createHmac('sha256', key)
    .update(canonicalRequest(deviceId, timestamp, nonce, method, path, bodyBuffer))
    .digest('base64url');
  return {
    'x-n0ts-device': deviceId,
    'x-n0ts-ts': String(timestamp),
    'x-n0ts-nonce': nonce,
    'x-n0ts-epoch': String(Number(epoch) || 1),
    'x-n0ts-sig': signature,
  };
}

/**
 * 校验签名。返回 { deviceId }；失败抛 401。
 * @param {{ key: string, req: any, path: string, rawBody: Buffer, nonces: NonceCache, allowedDeviceIds?: Set<string> }} options
 */
export function verifySignature(options) {
  const { key, req, path, rawBody, nonces, allowedDeviceIds } = options;
  const headers = req.headers || {};
  const deviceId = String(headers['x-n0ts-device'] || '');
  const timestamp = Number(headers['x-n0ts-ts'] || 0);
  const nonce = String(headers['x-n0ts-nonce'] || '');
  const signature = String(headers['x-n0ts-sig'] || '');

  if (!deviceId || !Number.isFinite(timestamp) || !nonce || !signature) {
    throw unauthorized('缺少签名信息', 'peer_unsigned');
  }
  if (allowedDeviceIds && !allowedDeviceIds.has(deviceId)) {
    throw unauthorized('设备不在这个 Harness 中', 'peer_unknown_device');
  }
  if (Math.abs(Date.now() - timestamp) > MAX_SKEW_MS) {
    throw unauthorized('请求时间戳超出允许范围', 'peer_clock_skew');
  }

  const expected = createHmac('sha256', key)
    .update(canonicalRequest(deviceId, timestamp, nonce, req.method, path, rawBody))
    .digest('base64url');

  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw unauthorized('签名校验失败', 'peer_bad_signature');
  }
  if (!nonces.check(deviceId, nonce)) {
    throw unauthorized('请求重放', 'peer_replay');
  }
  return { deviceId };
}

/** 地址归一化，供已签名 HTTP 客户端使用。 */
export function normalizeEndpoint(endpoint) {
  const raw = String(endpoint || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(raw)) {
    throw new N0tsError('地址需要以 http:// 或 https:// 开头', { code: 'bad_endpoint', status: 400 });
  }
  return raw;
}

/* --------------------------- 已签名 HTTP 客户端 --------------------------- */

/**
 * @param {{ endpoint: string, key: string, deviceId: string, path: string, method?: string, body?: any, timeoutMs?: number, fetchImpl?: typeof fetch, raw?: any, epoch?: number }} options
 */
export async function peerRequest(options) {
  const method = (options.method || 'POST').toUpperCase();
  const endpoint = normalizeEndpoint(options.endpoint);
  const bodyBuffer =
    options.raw !== undefined
      ? Buffer.isBuffer(options.raw)
        ? options.raw
        : Buffer.from(options.raw)
      : options.body === undefined
        ? Buffer.alloc(0)
        : Buffer.from(JSON.stringify(options.body));

  const headers = signHeaders(options.key, options.deviceId, method, options.path, bodyBuffer, options.epoch);
  headers['content-type'] = 'application/json';
  headers.accept = 'application/json';

  const fetchImpl = /** @type {any} */ (options.fetchImpl || fetch);
  const response = await fetchImpl(`${endpoint}${options.path}`, {
    method,
    headers,
    body: ['GET', 'HEAD'].includes(method) ? undefined : bodyBuffer,
    signal: AbortSignal.timeout(options.timeoutMs || 8000),
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }
  if (!response.ok) {
    throw new N0tsError(data?.error?.message || `对端返回 ${response.status}`, {
      code: data?.error?.code || 'peer_error',
      status: response.status,
    });
  }
  return data;
}
