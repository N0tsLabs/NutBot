/**
 * 内容寻址的文件仓（CAS）。
 *
 * 跨设备「拿个文件」不需要把文件塞进消息里：谁产生文件谁先上传，拿到 sha256，
 * 另一端按 hash 拉取。天然去重、天然可校验、断点续传只需 Range。
 */
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { badRequest, notFound } from '../core/errors.js';
import { deriveSecretKeys, encryptBuffer, isEncryptedBuffer, openBufferWithKeys } from '../core/secrets.js';

const SHA_PATTERN = /^[a-f0-9]{64}$/;

export class BlobStore {
  /**
   * @param {{ dir: string, maxBytes?: number, keys?: Buffer[], settings?: any }} options
   */
  constructor(options) {
    this.dir = options.dir;
    this.maxBytes = options.maxBytes || 32 * 1024 * 1024;
    this.keys = Array.isArray(options.keys)
      ? options.keys.slice()
      : (options.settings ? deriveSecretKeys(options.settings) : []);
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }

  refreshSecretKeys(settings) {
    this.keys = deriveSecretKeys(settings);
  }

  pathFor(sha) {
    if (!SHA_PATTERN.test(String(sha))) throw badRequest('非法的 blob 摘要');
    return join(this.dir, sha.slice(0, 2), sha);
  }

  has(sha) {
    return SHA_PATTERN.test(String(sha)) && existsSync(this.pathFor(sha));
  }

  /** 从 Buffer 写入，返回摘要。 */
  put(buffer) {
    if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
    if (buffer.length > this.maxBytes) {
      throw badRequest(`文件超过上限 ${Math.round(this.maxBytes / 1024 / 1024)}MB`);
    }
    const sha = createHash('sha256').update(buffer).digest('hex');
    if (this.has(sha)) return { sha, size: buffer.length, deduped: true };
    const target = this.pathFor(sha);
    mkdirSync(join(this.dir, sha.slice(0, 2)), { recursive: true });
    const tmp = `${target}.tmp-${process.pid}`;
    const stored = this.keys.length ? encryptBuffer(buffer, this.keys[0]) : buffer;
    const stream = createWriteStream(tmp, { mode: 0o600 });
    stream.end(stored);
    return new Promise((resolve, reject) => {
      stream.on('finish', () => {
        renameSync(tmp, target);
        resolve({ sha, size: buffer.length, deduped: false });
      });
      stream.on('error', (err) => {
        try {
          unlinkSync(tmp);
        } catch {
          /* ignore */
        }
        reject(err);
      });
    });
  }

  /** 从流写入（大文件），返回摘要。 */
  async putStream(readable) {
    const chunks = [];
    let size = 0;
    for await (const chunk of readable) {
      size += chunk.length;
      if (size > this.maxBytes) throw badRequest(`文件超过上限 ${Math.round(this.maxBytes / 1024 / 1024)}MB`);
      chunks.push(Buffer.from(chunk));
    }
    return this.put(Buffer.concat(chunks));
  }

  read(sha) {
    if (!this.has(sha)) throw notFound('文件不存在');
    const file = this.pathFor(sha);
    const raw = readFileSync(file);
    if (!this.keys.length) return raw;
    if (!isEncryptedBuffer(raw)) {
      // 旧版本明文附件：读一次时顺手加密迁移。
      try { writeFileSync(file, encryptBuffer(raw, this.keys[0]), { mode: 0o600 }); } catch { /* ignore */ }
      return raw;
    }
    return openBufferWithKeys(raw, this.keys);
  }

  stat(sha) {
    if (!this.has(sha)) throw notFound('文件不存在');
    const info = statSync(this.pathFor(sha));
    return { sha, size: info.size, mtime: info.mtime.toISOString() };
  }

  list(limit = 100) {
    const out = [];
    for (const prefix of readdirSync(this.dir)) {
      if (prefix.length !== 2) continue;
      const dir = join(this.dir, prefix);
      for (const name of readdirSync(dir)) {
        const info = statSync(join(dir, name));
        out.push({ sha: name, size: info.size, mtime: info.mtime.toISOString() });
      }
    }
    out.sort((a, b) => b.mtime.localeCompare(a.mtime));
    return out.slice(0, limit);
  }
}
