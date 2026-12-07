/**
 * 落盘加密：用当前 Harness 共享密钥派生出的 AES-256-GCM 密钥保护
 * 记忆 op log、快照和手机令牌文件。
 *
 * 这不是「磁盘加密」的替代品：共享密钥仍在 harness.json 里（等同于密码），
 * 但它能把「只拿到 data/ 目录或丢失的备份」与「完整控制权」分开。
 * 轮换共享密钥后，旧密钥保留在 retiredKeys，用于解密历史数据。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const INFO = 'n0ts-atrest-v1';

function deriveFrom(key, harnessId) {
  return createHash('sha256')
    .update(`${INFO}\n${String(harnessId || '')}\n${String(key || '')}`)
    .digest();
}

/** 当前密钥优先，然后是仍保留的旧密钥。 */
export function deriveSecretKeys(settings) {
  const harnessId = settings?.harnessId || '';
  const out = [];
  const seen = new Set();
  const add = (key, id = harnessId) => {
    if (!key) return;
    const derived = deriveFrom(key, id);
    const hex = derived.toString('hex');
    if (seen.has(hex)) return;
    seen.add(hex);
    out.push(derived);
  };
  add(settings?.key);
  // 换 Harness（例如把单机数据合并到另一台主机）时，旧钥要连同旧 harnessId 一起保留，
  // 否则派生出来的不是同一把 AES 密钥，旧快照会被误判成「损坏」。
  for (const item of settings?.retiredKeys || []) add(item?.key, item?.harnessId ?? harnessId);
  return out;
}

export function encryptText(text, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('落盘加密密钥无效');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

export function decryptText(envelope, key) {
  if (!envelope?.iv || !envelope?.tag || !envelope?.data) throw new Error('落盘密文格式无效');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(envelope.data, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** 写入磁盘的对象信封；读回时用 decryptJson 还原。 */
export function encryptJson(value, key) {
  return { v: 2, alg: 'aes-256-gcm', ...encryptText(JSON.stringify(value), key) };
}

export function decryptJson(envelope, key) {
  return JSON.parse(decryptText(envelope, key));
}

export function isEncrypted(value) {
  return Boolean(value && value.v === 2 && value.iv && value.tag && value.data);
}

const BLOB_MAGIC = Buffer.from('N0TSB1');

/** 二进制附件格式：magic(6) + iv(12) + tag(16) + ciphertext。 */
export function encryptBuffer(buffer, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('落盘加密密钥无效');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([BLOB_MAGIC, iv, cipher.getAuthTag(), data]);
}

export function isEncryptedBuffer(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= BLOB_MAGIC.length + 28
    && buffer.subarray(0, BLOB_MAGIC.length).equals(BLOB_MAGIC);
}

export function decryptBuffer(buffer, key) {
  if (!isEncryptedBuffer(buffer)) return buffer;
  const ivStart = BLOB_MAGIC.length;
  const tagStart = ivStart + 12;
  const dataStart = tagStart + 16;
  const decipher = createDecipheriv('aes-256-gcm', key, buffer.subarray(ivStart, tagStart));
  decipher.setAuthTag(buffer.subarray(tagStart, dataStart));
  return Buffer.concat([decipher.update(buffer.subarray(dataStart)), decipher.final()]);
}

export function openBufferWithKeys(buffer, keys = []) {
  if (!isEncryptedBuffer(buffer)) return buffer;
  let lastError = null;
  for (const key of keys) {
    try {
      return decryptBuffer(buffer, key);
    } catch (err) {
      lastError = err;
    }
  }
  const error = /** @type {any} */ (new Error('附件已加密，但本机没有可用的解密密钥'));
  error.code = 'vault_key_missing';
  error.cause = lastError;
  throw error;
}

/** 依次尝试当前/历史密钥，返回第一个能解开的明文。 */
export function openWithKeys(value, keys = []) {
  if (!isEncrypted(value)) return value;
  let lastError = null;
  for (const key of keys) {
    try {
      return decryptJson(value, key);
    } catch (err) {
      lastError = err;
    }
  }
  const error = /** @type {any} */ (new Error('数据文件已加密，但本机没有可用的解密密钥'));
  error.code = 'vault_key_missing';
  error.cause = lastError;
  throw error;
}
