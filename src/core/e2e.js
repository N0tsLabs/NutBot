/**
 * 设备间端到端加密（E2E）。
 *
 * 为什么需要：服务器模式（或将来托管中继）里，A 让 B 干活的内容目前是明文过服务器。
 * 只要内容经过第三方，就必须保证「转发方看不懂」——否则「数据在自己手里」是空话。
 *
 * 做法：
 *   - 每台设备一对 X25519 设备密钥；公钥随设备名册同步（op log），私钥只在本机 harness.json；
 *   - 发送方用 ECDH(自己私钥, 对方公钥) 派生会话密钥（HKDF，salt = harnessId），
 *     AES-256-GCM 密封整个请求/响应；中继只看到 `{ v, iv, tag, data }`。
 *
 * 边界说明（写清楚，避免过度承诺）：
 *   - 服务器作为「一台设备」参与自己的通信时，它当然是可见方；
 *   - 由服务器发起的广播（例如聚合任务列表）仍是它自己的视角；
 *   - 本模块不替代传输层 TLS：它防的是「中继运营方/被攻破的服务器」，不是本地网络嗅探。
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import { N0tsError } from './errors.js';

const ENVELOPE_VERSION = 1;
const KEY_CACHE_LIMIT = 512;
/** @type {Map<string, Buffer>} */
const keyCache = new Map();

/** 生成一对设备密钥（DER/SPKI + PKCS8，base64）。 */
export function generateDeviceKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
  };
}

function privateKeyFrom(base64) {
  return createPrivateKey({ key: Buffer.from(String(base64), 'base64'), format: 'der', type: 'pkcs8' });
}

function publicKeyFrom(base64) {
  return createPublicKey({ key: Buffer.from(String(base64), 'base64'), format: 'der', type: 'spki' });
}

/** 短指纹，用于日志与排障（不可逆、不泄露密钥）。 */
export function keyFingerprint(publicKeyBase64) {
  return createHash('sha256').update(String(publicKeyBase64 || '')).digest('hex').slice(0, 12);
}

/**
 * 派生两台设备之间的会话密钥。ECDH 是对称的，双方算出来一致。
 * @param {string} privateKeyBase64 本机私钥
 * @param {string} peerPublicKeyBase64 对方公钥
 * @param {string} [salt] 通常传 harnessId，隔离不同 Harness
 */
export function sharedKey(privateKeyBase64, peerPublicKeyBase64, salt = '') {
  if (!privateKeyBase64 || !peerPublicKeyBase64) {
    throw new N0tsError('缺少设备密钥，无法加密', { code: 'e2e_no_key', status: 400 });
  }
  const cacheId = createHash('sha256')
    .update(`${privateKeyBase64}|${peerPublicKeyBase64}|${salt}`)
    .digest('hex')
    .slice(0, 32);
  const cached = keyCache.get(cacheId);
  if (cached) return cached;

  let secret;
  try {
    secret = diffieHellman({ privateKey: privateKeyFrom(privateKeyBase64), publicKey: publicKeyFrom(peerPublicKeyBase64) });
  } catch (err) {
    throw new N0tsError(`设备密钥无效：${err.message}`, { code: 'e2e_bad_key', status: 400 });
  }
  const key = Buffer.from(hkdfSync('sha256', secret, Buffer.from(String(salt || 'n0ts'), 'utf8'), Buffer.from('n0ts-e2e-v1', 'utf8'), 32));
  if (keyCache.size > KEY_CACHE_LIMIT) keyCache.clear();
  keyCache.set(cacheId, key);
  return key;
}

/**
 * 密封任意 JSON 载荷。
 * @param {Buffer} key
 * @param {any} payload
 */
export function seal(key, payload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plain = Buffer.from(JSON.stringify(payload ?? null), 'utf8');
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return {
    v: ENVELOPE_VERSION,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

/**
 * 解开密封载荷；格式不对或密钥不对都会抛错（GCM 自带完整性校验）。
 * @param {Buffer} key
 * @param {any} envelope
 */
export function open(key, envelope) {
  if (!envelope || envelope.v !== ENVELOPE_VERSION || !envelope.iv || !envelope.tag || typeof envelope.data !== 'string') {
    throw new N0tsError('密文格式不支持', { code: 'e2e_bad_envelope', status: 400 });
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]);
    return JSON.parse(plain.toString('utf8'));
  } catch (err) {
    throw new N0tsError(`解密失败（密钥不匹配或内容被篡改）：${err.message}`, { code: 'e2e_open_failed', status: 400 });
  }
}

/** 是否是密文信封。 */
export function isEnvelope(value) {
  return Boolean(value && typeof value === 'object' && value.v === ENVELOPE_VERSION && typeof value.data === 'string');
}

/** 仅供测试：清空派生密钥缓存。 */
export function clearKeyCache() {
  keyCache.clear();
}
