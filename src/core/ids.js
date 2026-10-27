/**
 * 常量与小工具：ID、令牌、哈希。
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * 生成 `<prefix>_<时间戳36进制><随机>` 形式的短 ID，天然按时间粗略有序。
 * @param {string} [prefix]
 * @param {number} [size] 随机部分长度
 */
export function randomId(prefix = '', size = 10) {
  const ts = Date.now().toString(36);
  const bytes = randomBytes(size);
  let out = '';
  for (let i = 0; i < size; i++) out += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  return prefix ? `${prefix}_${ts}${out}` : `${ts}${out}`;
}

/** 生成 URL 安全的高熵令牌。 */
export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

/** 生成人眼易读的配对码，例如 `K7M2-9QXA`。 */
export function randomPairCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[bytes[i] % alphabet.length];
    if (i === 3) out += '-';
  }
  return out;
}

export function sha256(input) {
  return createHash('sha256').update(input).digest('hex');
}

/** 令牌只以哈希形式落盘。 */
export function hashToken(token) {
  return sha256(`n0ts:v1:${token}`);
}

/** 恒定时间比较，避免时序侧信道。 */
export function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
