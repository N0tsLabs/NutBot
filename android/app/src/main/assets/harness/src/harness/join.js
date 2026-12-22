/**
 * 密码加入（服务器模式）。
 *
 * 场景：用户在一台有公网/常开的机器上跑 `n0ts server --password xxx`，
 * 之后每台电脑只需要填「服务器地址 + 密码」就能加入，不再需要一次性配对码。
 *
 * 密码从不明文传输：
 *   1. 客户端先拿服务器盐值，用 scrypt 派生出 joinKey；
 *   2. 用 joinKey 对「服务器ID + 随机挑战 + 设备ID」做 HMAC 证明；
 *   3. 服务器验证证明后，用 ECDH + joinKey 双重派生的密钥加密 Harness 共享密钥下发。
 *
 * 密码本身等价于服务器的入场券：拿到它就等于能加入这个 Harness。
 * 所以它应当足够长，并且只在 HTTPS / 组网隧道里填写。
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { N0tsError, badRequest, unauthorized } from '../core/errors.js';
import { assertAndroidTransport } from '../core/transport.js';

// 2026 加固：把 scrypt 成本从 N=16384 提升到 N=32768，并显式给出 maxmem（Node 默认 32MB 不够），
// 增加离线暴力破解（拿到 salt 后本地猜密码）的成本。旧密码仍用旧参数派生的 joinKey 校验，
// 改了密码 / 重新设置时自动升级到新参数。
const SCRYPT_LEGACY = { N: 16384, r: 8, p: 1 };
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const MIN_PASSWORD_LENGTH = 12;
const JOIN_INFO = 'n0ts-join-v1';
const CHALLENGE_TTL_MS = 2 * 60 * 1000;
/** 局域网免密码匹配时，ECDH 的上下文（两端写死，用来派生加密 Harness 凭据的密钥）。 */
const LAN_KEY_CONTEXT = Buffer.from('n0ts-lan-open-v1');

export function deriveJoinKey(password, salt, params = SCRYPT) {
  if (!password) throw badRequest('密码不能为空');
  return scryptSync(String(password).normalize('NFKC'), Buffer.from(salt, 'base64'), 32, params);
}

/** 加入密码的最小长度（不再只校验非空）：太短的密码等于把 Harness 交出去。 */
export function assertJoinPasswordStrength(password) {
  const text = String(password || '').normalize('NFKC');
  if (!text) throw badRequest('密码不能为空');
  if (text.length < MIN_PASSWORD_LENGTH) {
    throw badRequest(`加入密码至少 ${MIN_PASSWORD_LENGTH} 位；建议使用随机生成的长密码（可用 ` + '`n0ts password`' + ` 生成）`, 'join_password_too_short');
  }
  return text;
}

export function joinProof(joinKey, serverId, nonce, deviceId) {
  return createHmac('sha256', joinKey)
    .update(`${JOIN_INFO}\n${serverId}\n${nonce}\n${deviceId}`)
    .digest('base64url');
}

export function verifyJoinProof(joinKey, serverId, nonce, deviceId, proof) {
  const expected = joinProof(joinKey, serverId, nonce, deviceId);
  const a = Buffer.from(expected);
  const b = Buffer.from(String(proof || ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

function encryptionKey(sharedSecret, joinKey) {
  return Buffer.from(hkdfSync('sha256', sharedSecret, joinKey, 'n0ts-join-enc', 32));
}

export class JoinChallenges {
  constructor(options = {}) {
    this.ttlMs = options.ttlMs || CHALLENGE_TTL_MS;
    this.items = new Map();
  }

  create(deviceId) {
    this.cleanup();
    const id = randomBytes(12).toString('base64url');
    const nonce = randomBytes(16).toString('base64url');
    this.items.set(id, { nonce, deviceId, expiresAt: Date.now() + this.ttlMs });
    return { challengeId: id, nonce, expiresAt: new Date(Date.now() + this.ttlMs).toISOString() };
  }

  consume(challengeId, deviceId) {
    const item = this.items.get(challengeId);
    if (!item) return null;
    this.items.delete(challengeId);
    if (item.expiresAt < Date.now() || item.deviceId !== deviceId) return null;
    return item;
  }

  cleanup() {
    const now = Date.now();
    for (const [id, item] of this.items) {
      if (item.expiresAt < now) this.items.delete(id);
    }
  }
}

/** 服务器侧：验证证明并下发加密的 Harness 凭据。 */
export function completeJoin(options) {
  const { settings, state, body, challenges, logger } = options;
  if (!settings.joinSalt || !settings.joinKey) {
    throw new N0tsError('服务器还没有设置密码', { code: 'server_password_unset', status: 400 });
  }
  const device = normalizeClientDevice(body?.device);
  if (!device) throw badRequest('设备信息非法');

  const challenge = challenges.consume(String(body?.challengeId || ''), device.id);
  if (!challenge) throw unauthorized('加入请求已过期，请重试', 'join_challenge_invalid');

  const joinKey = Buffer.from(settings.joinKey, 'base64');
  if (!verifyJoinProof(joinKey, settings.device.id, challenge.nonce, device.id, body?.proof)) {
    throw unauthorized('密码不正确', 'join_bad_password');
  }

  // 只验证密码：不生成凭据、不登记设备，避免「下一步」检查时在对方名册里留下幽灵设备。
  if (body?.verifyOnly) {
    return {
      ok: true,
      verified: true,
      name: state.profile().name,
      mode: settings.mode || 'server',
    };
  }

  const clientPublic = importPublicKey(body?.publicKey);
  const result = issueCredentials({ settings, state, device, clientPublic, joinKey });
  logger?.info?.('设备通过密码加入', { device: device.name, id: device.id });
  return result;
}

/**
 * 局域网匹配：peer 主机没有设置密码时，同一内网的设备可以直接加入。
 * 服务器模式永远走密码，不暴露这个入口。
 */
export function completeLanJoin(options) {
  const { settings, state, body, logger } = options;
  if (settings.mode !== 'peer') {
    throw new N0tsError('只有局域网设备可以免密码匹配', { code: 'lan_join_disabled', status: 403 });
  }
  if (settings.joinSalt && settings.joinKey) {
    throw new N0tsError('这台设备设置了加入密码，请填写密码加入', { code: 'join_password_required', status: 401 });
  }
  if (settings.network?.allowOpenJoin !== true) {
    throw new N0tsError('这台设备没有开启局域网免密码加入，请先设置加入密码', {
      code: 'lan_join_disabled',
      status: 403,
    });
  }
  const device = normalizeClientDevice(body?.device);
  if (!device) throw badRequest('设备信息非法');
  const clientPublic = importPublicKey(body?.publicKey);
  const result = issueCredentials({
    settings,
    state,
    device,
    clientPublic,
    joinKey: LAN_KEY_CONTEXT,
  });
  logger?.info?.('设备通过局域网匹配加入', { device: device.name, id: device.id });
  return result;
}

/** 生成并加密下发 Harness 凭据；密码加入和局域网匹配共用。 */
function issueCredentials({ settings, state, device, clientPublic, joinKey }) {
  const ephemeral = generateKeyPairSync('x25519');
  const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: clientPublic });
  const encrypted = encryptPayload(
    JSON.stringify({
      harnessId: settings.harnessId,
      harnessKey: settings.key,
      keyEpoch: Number(settings.keyEpoch) >= 1 ? Number(settings.keyEpoch) : 1,
      mode: settings.mode || 'server',
      ...(settings.mode === 'peer'
        ? { joinSalt: settings.joinSalt || '', joinKey: settings.joinKey || '' }
        : {}),
      name: state.profile().name,
      createdAt: settings.createdAt,
    }),
    encryptionKey(shared, joinKey),
  );

  // 名册里记录设备；通道令牌由 LinkServer 单独保存（不参与同步）。
  state.upsertDevice({ ...device, role: 'device' });

  return {
    ok: true,
    harnessId: settings.harnessId,
    token: randomBytes(32).toString('base64url'),
    publicKey: ephemeral.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    iv: encrypted.iv,
    tag: encrypted.tag,
    payload: encrypted.payload,
  };
}

/** 客户端侧：用密码完成加入并解密凭据。 */
export async function joinWithPassword(options) {
  const base = String(options.serverUrl || '').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw badRequest('服务器地址需要以 http:// 或 https:// 开头');
  assertAndroidTransport(base);
  const device = options.device;
  const fetchImpl = options.fetchImpl || fetch;
  const password = String(options.password || '');

  const info = await fetchJson(`${base}/join/info`, fetchImpl);
  if (!info?.ok) throw new N0tsError('对方不是可加入的设备', { code: 'join_unavailable' });

  const lanOpen = info.mode === 'peer' && info.lanOpen === true;
  if (!password && !lanOpen) {
    throw badRequest('这台设备需要加入密码（只有同一局域网的 peer 设备可以免密码匹配）');
  }

  const ephemeral = generateKeyPairSync('x25519');
  const publicKey = ephemeral.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

  let response;
  let decryptKey;
  if (!password) {
    response = await fetchJson(`${base}/join/lan`, fetchImpl, {
      method: 'POST',
      body: { device, publicKey },
    });
    decryptKey = LAN_KEY_CONTEXT;
  } else {
    if (!info.salt) throw new N0tsError('对方没有开启密码加入（请先在对方设备设置加入密码）', { code: 'server_join_disabled' });
    const challenge = await fetchJson(`${base}/join/challenge`, fetchImpl, {
      method: 'POST',
      body: { deviceId: device.id },
    });
    if (!challenge?.challengeId) throw new N0tsError('服务器没有返回挑战', { code: 'join_challenge_failed' });
    const joinKey = deriveJoinKey(password, info.salt);
    const proof = joinProof(joinKey, info.serverId, challenge.nonce, device.id);
    response = await fetchJson(`${base}/join/complete`, fetchImpl, {
      method: 'POST',
      body: { challengeId: challenge.challengeId, device, proof, publicKey },
    });
    decryptKey = joinKey;
  }

  const shared = diffieHellman({
    privateKey: ephemeral.privateKey,
    publicKey: importPublicKey(response.publicKey),
  });
  let payload;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      encryptionKey(shared, decryptKey),
      Buffer.from(response.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(response.tag, 'base64'));
    payload = JSON.parse(
      Buffer.concat([decipher.update(Buffer.from(response.payload, 'base64')), decipher.final()]).toString('utf8'),
    );
  } catch {
    throw unauthorized('无法解密设备返回的凭据', 'join_decrypt_failed');
  }

  return { ...payload, token: response.token, serverUrl: base, serverName: info.name, serverId: info.serverId, mode: payload.mode || info.mode || 'server' };
}

/**
 * 只验证「地址 + 密码」是否正确，不加入、不登记设备。
 * 引导页在密码那一步点“下一步”时调用，错了就停在当前页改。
 */
export async function verifyJoinPassword(options) {
  const base = String(options.serverUrl || '').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw badRequest('服务器地址需要以 http:// 或 https:// 开头');
  assertAndroidTransport(base);
  if (!options.password) throw badRequest('请填写密码');
  const device = options.device;
  if (!device?.id) throw badRequest('缺少设备信息');
  const fetchImpl = options.fetchImpl || fetch;

  const info = await fetchJson(`${base}/join/info`, fetchImpl);
  if (!info?.ok || !info.salt) {
    throw new N0tsError('对方没有开启密码加入（请先在对方设备设置加入密码）', { code: 'server_join_disabled' });
  }
  const challenge = await fetchJson(`${base}/join/challenge`, fetchImpl, {
    method: 'POST',
    body: { deviceId: device.id },
  });
  if (!challenge?.challengeId) throw new N0tsError('服务器没有返回挑战', { code: 'join_challenge_failed' });

  const joinKey = deriveJoinKey(options.password, info.salt);
  const proof = joinProof(joinKey, info.serverId, challenge.nonce, device.id);
  const result = await fetchJson(`${base}/join/complete`, fetchImpl, {
    method: 'POST',
    body: { challengeId: challenge.challengeId, device, proof, verifyOnly: true },
  });
  return {
    ok: true,
    verified: Boolean(result?.verified),
    name: result?.name || info.name || '',
    mode: result?.mode || info.mode || 'server',
    serverId: info.serverId || '',
    serverUrl: base,
  };
}

async function fetchJson(url, fetchImpl, options = {}) {
  const response = await fetchImpl(url, {
    method: options.method || 'GET',
    headers: { 'content-type': 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new N0tsError(data?.error?.message || `服务器返回 ${response.status}`, {
      code: data?.error?.code || 'join_failed',
      status: response.status,
    });
  }
  return data;
}

function encryptPayload(text, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const payload = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), payload: payload.toString('base64') };
}

function importPublicKey(base64) {
  try {
    return createPublicKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'spki' });
  } catch (err) {
    throw badRequest(`公钥格式非法：${err.message}`, 'join_bad_key');
  }
}

function normalizeClientDevice(input) {
  if (!input || typeof input !== 'object') return null;
  const id = String(input.id || '').trim();
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id)) return null;
  return {
    id,
    name: String(input.name || '未命名设备').slice(0, 64),
    platform: String(input.platform || 'unknown').slice(0, 32),
    endpoint: input.endpoint ? String(input.endpoint).slice(0, 200) : '',
    publicKey: typeof input.publicKey === 'string' && input.publicKey.length <= 2048 ? input.publicKey : '',
    role: 'device',
    addedAt: new Date().toISOString(),
  };
}

export function generateServerCredentials(password) {
  assertJoinPasswordStrength(password);
  const salt = randomBytes(16);
  const joinKey = deriveJoinKey(password, salt.toString('base64'));
  return { joinSalt: salt.toString('base64'), joinKey: joinKey.toString('base64') };
}
