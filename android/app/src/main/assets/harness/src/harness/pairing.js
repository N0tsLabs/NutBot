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
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { N0tsError, badRequest, unauthorized } from '../core/errors.js';
import { randomPairCode } from '../core/ids.js';
import { currentEpoch } from '../core/config.js';

const PAIR_INFO = 'n0ts-pair-v1';
const SIGN_PREFIX = 'n0ts-peer-v1';
const DEFAULT_TTL_MS = 10 * 60 * 1000;
const MAX_SKEW_MS = 120 * 1000;

/* ------------------------------ 配对码 ------------------------------ */

export class PairCodeStore {
  constructor(options = {}) {
    this.ttlMs = options.ttlMs || DEFAULT_TTL_MS;
    this.logger = options.logger;
    /** @type {Map<string, { expiresAt: number, used: boolean }>} */
    this.codes = new Map();
  }

  create() {
    this.cleanup();
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomPairCode();
      if (this.codes.has(code)) continue;
      const expiresAt = Date.now() + this.ttlMs;
      this.codes.set(code, { expiresAt, used: false });
      return { code, expiresAt: new Date(expiresAt).toISOString(), ttlSec: Math.floor(this.ttlMs / 1000) };
    }
    throw new N0tsError('无法生成配对码', { code: 'pair_code_generate_failed' });
  }

  /** 一次性消费；过期/不存在/已用都返回 false。 */
  consume(code) {
    const key = normalizeCode(code);
    const entry = this.codes.get(key);
    if (!entry) return false;
    if (entry.used || entry.expiresAt < Date.now()) {
      this.codes.delete(key);
      return false;
    }
    entry.used = true;
    this.codes.delete(key);
    return true;
  }

  cleanup() {
    const now = Date.now();
    for (const [code, entry] of this.codes) {
      if (entry.expiresAt < now) this.codes.delete(code);
    }
  }
}

export function normalizeCode(code) {
  return String(code || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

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

/* ------------------------------ 配对协议 ------------------------------ */

function exportPublicKey(keyObject) {
  return keyObject.export({ type: 'spki', format: 'der' }).toString('base64');
}

function importPublicKey(base64) {
  try {
    return createPublicKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'spki' });
  } catch (err) {
    throw badRequest(`公钥格式非法：${err.message}`, 'peer_bad_key');
  }
}

function derivePairKey(sharedSecret, code) {
  const salt = createHash('sha256').update(normalizeCode(code)).digest();
  return Buffer.from(hkdfSync('sha256', sharedSecret, salt, PAIR_INFO, 32));
}

/**
 * 新设备发起配对。
 * @param {{ endpoint: string, code: string, device: { id: string, name: string, platform?: string, endpoint?: string, publicKey?: string }, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 * @returns {Promise<{ harnessId: string, name: string, key: string, keyEpoch?: number, createdAt: string }>}
 */
export async function joinHarness(options) {
  const endpoint = normalizeEndpoint(options.endpoint);
  const code = normalizeCode(options.code);
  if (!code) throw badRequest('请填写配对码');
  const fetchImpl = options.fetchImpl || fetch;

  const ephemeral = generateKeyPairSync('x25519');
  const response = await fetchImpl(`${endpoint}/peer/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      code,
      device: options.device,
      publicKey: exportPublicKey(ephemeral.publicKey),
    }),
    signal: AbortSignal.timeout(options.timeoutMs || 10_000),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new N0tsError(data?.error?.message || `配对失败（HTTP ${response.status}）`, {
      code: data?.error?.code || 'pair_failed',
      status: response.status,
    });
  }

  const shared = diffieHellman({
    privateKey: ephemeral.privateKey,
    publicKey: importPublicKey(data.publicKey),
  });
  const key = derivePairKey(shared, code);

  let plain;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(data.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(data.tag, 'base64'));
    plain = Buffer.concat([decipher.update(Buffer.from(data.payload, 'base64')), decipher.final()]);
  } catch {
    throw new N0tsError('配对响应解密失败，请重新生成配对码', { code: 'pair_decrypt_failed' });
  }

  const payload = JSON.parse(plain.toString('utf8'));
  if (!payload.harnessId || !payload.key) {
    throw new N0tsError('配对响应缺少 Harness 信息', { code: 'pair_invalid_payload' });
  }
  return payload;
}

/**
 * A 侧处理配对请求：校验一次性码 → ECDH → 加密返回 Harness 凭据。
 * @param {{ body: any, codeStore: PairCodeStore, state: any, settings: any, logger?: any }} options
 */
export function acceptPair(options) {
  const { body, codeStore, state, settings, logger } = options;
  if (!body || typeof body !== 'object') throw badRequest('配对请求体非法');
  if (!body.publicKey) throw badRequest('缺少公钥');
  const code = normalizeCode(body.code);
  if (!codeStore.consume(code)) {
    throw unauthorized('配对码无效、已使用或已过期，请在另一台设备上重新生成', 'pair_code_invalid');
  }

  const device = normalizeDevice(body.device);
  if (!device) throw badRequest('设备信息非法');

  const clientPublic = importPublicKey(body.publicKey);
  const ephemeral = generateKeyPairSync('x25519');
  const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: clientPublic });
  const key = derivePairKey(shared, code);

  // 新设备先进入名册，随后它拉取 op log 时会看到其它设备。
  state.upsertDevice(device);

  const payload = JSON.stringify({
    harnessId: settings.harnessId,
    name: state.profile().name,
    key: settings.key,
    keyEpoch: currentEpoch(settings),
    createdAt: settings.createdAt,
  });
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);

  logger?.info?.('设备配对成功', { device: device.name, id: device.id });
  return {
    ok: true,
    harnessId: settings.harnessId,
    publicKey: exportPublicKey(ephemeral.publicKey),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    payload: encrypted.toString('base64'),
  };
}

export function normalizeDevice(input) {
  if (!input || typeof input !== 'object') return null;
  const id = String(input.id || '').trim();
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id)) return null;
  return {
    id,
    name: String(input.name || '未命名设备').slice(0, 64),
    platform: String(input.platform || 'unknown').slice(0, 32),
    endpoint: input.endpoint ? normalizeEndpoint(input.endpoint) : '',
    publicKey: typeof input.publicKey === 'string' && input.publicKey.length <= 2048 ? input.publicKey : '',
    addedAt: new Date().toISOString(),
  };
}

export function normalizeEndpoint(endpoint) {
  const raw = String(endpoint || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(raw)) throw badRequest('地址需要以 http:// 或 https:// 开头');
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
