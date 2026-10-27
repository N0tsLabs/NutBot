/**
 * 内容寻址的文件仓（CAS）。
 *
 * 跨设备「拿个文件」不需要把文件塞进消息里：谁产生文件谁先上传，拿到 sha256，
 * 另一端按 hash 拉取。天然去重、天然可校验、断点续传只需 Range。
 */
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { badRequest, notFound } from '../core/errors.js';

const SHA_PATTERN = /^[a-f0-9]{64}$/;

export class BlobStore {
  /**
   * @param {{ dir: string, maxBytes?: number }} options
   */
  constructor(options) {
    this.dir = options.dir;
    this.maxBytes = options.maxBytes || 32 * 1024 * 1024;
    mkdirSync(this.dir, { recursive: true });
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
    const stream = createWriteStream(tmp);
    stream.end(buffer);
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
    const sha = createHash('sha256');
    let size = 0;
    const tmp = join(this.dir, `.incoming-${process.pid}-${Date.now()}`);
    readable.on('data', (chunk) => {
      size += chunk.length;
      sha.update(chunk);
      if (size > this.maxBytes) readable.destroy(badRequest('文件超过上限'));
    });
    await pipeline(readable, createWriteStream(tmp));
    const digest = sha.digest('hex');
    const target = this.pathFor(digest);
    if (!existsSync(target)) {
      mkdirSync(join(this.dir, digest.slice(0, 2)), { recursive: true });
      renameSync(tmp, target);
    } else {
      unlinkSync(tmp);
    }
    return { sha: digest, size };
  }

  read(sha) {
    if (!this.has(sha)) throw notFound('文件不存在');
    return readFileSync(this.pathFor(sha));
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
