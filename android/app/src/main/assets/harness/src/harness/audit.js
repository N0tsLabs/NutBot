/**
 * 审计日志：谁、什么时候、在哪台设备、执行了什么、结果如何。
 *
 * 只追加、自动轮转、不记录密钥。任务与配置变更都要留痕，
 * 否则「一个能操作你所有电脑的助手」是不可被信任的。
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { tailLines } from '../memory/oplog.js';
import { deriveSecretKeys, encryptJson, isEncrypted, openWithKeys } from '../core/secrets.js';

const MAX_BYTES = 8 * 1024 * 1024;

export class AuditLog {
  constructor(options) {
    this.file = options.file;
    this.logger = options.logger;
    this.keys = Array.isArray(options.keys)
      ? options.keys.slice()
      : (options.settings ? deriveSecretKeys(options.settings) : []);
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    /** 上一条审计记录的哈希；每条记录带 prev/hash 形成哈希链，删改可被 verifyChain 发现。 */
    this.lastHash = this.seedHash();
    this.migrateEncryption();
  }

  /** 从现有文件最后一条有效记录恢复链头（重启后继续接上）。 */
  seedHash() {
    try {
      if (!existsSync(this.file)) return 'genesis';
      const lines = tailLines(this.file, 1);
      if (!lines.length) return 'genesis';
      const record = openWithKeys(JSON.parse(lines[lines.length - 1]), this.keys);
      return record?.hash || 'genesis';
    } catch {
      return 'genesis';
    }
  }

  /** 旧版明文审计日志：启动/轮转时改写为密文。 */
  migrateFile(file) {
    if (!this.keys.length || !existsSync(file)) return;
    try {
      const raw = readFileSync(file, 'utf8');
      let changed = false;
      const lines = [];
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line);
          if (isEncrypted(parsed)) {
            lines.push(JSON.stringify(parsed));
          } else {
            changed = true;
            lines.push(JSON.stringify(encryptJson(parsed, this.keys[0])));
          }
        } catch {
          /* 损坏行保留原样，不阻塞启动 */
          lines.push(line);
        }
      }
      if (changed) writeFileSync(file, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
    } catch (err) {
      this.logger?.warn?.('审计日志加密迁移失败', { error: err.message });
    }
  }

  migrateEncryption() {
    this.migrateFile(this.file);
  }

  refreshSecretKeys(settings) {
    this.keys = deriveSecretKeys(settings || {});
    this.migrateEncryption();
  }

  /**
   * @param {{ actor?: string, action: string, target?: string, ok?: boolean, detail?: any }} entry
   */
  append(entry) {
    /** @type {any} */
    const record = {
      at: new Date().toISOString(),
      actor: entry.actor || 'system',
      action: entry.action,
      target: entry.target || '',
      ok: entry.ok !== false,
      ...(entry.detail === undefined ? {} : { detail: redact(entry.detail) }),
    };
    try {
      this.rotateIfNeeded();
      // 轮转后新文件的第一条记录，prev 仍指向旧文件最后一条（链不断）。
      record.prev = this.lastHash || 'genesis';
      record.hash = chainHash(record);
      const encoded = this.keys.length ? encryptJson(record, this.keys[0]) : record;
      appendFileSync(this.file, `${JSON.stringify(encoded)}\n`, { encoding: 'utf8', mode: 0o600 });
      try { chmodSync(this.file, 0o600); } catch { /* ignore */ }
      this.lastHash = record.hash;
    } catch (err) {
      this.logger?.warn?.('审计日志写入失败', { error: err.message });
    }
    return record;
  }

  rotateIfNeeded() {
    if (!existsSync(this.file)) return;
    if (statSync(this.file).size < MAX_BYTES) return;
    const rotated = `${this.file}.1`;
    renameSync(this.file, rotated);
    this.migrateFile(rotated);
    // 轮转后链头延续到新文件（第一条新记录的 prev 指向旧文件最后一条）。
  }

  /**
   * 校验审计哈希链：逐条检查 prev 是否等于上一条的 hash、hash 是否匹配内容。
   * 返回 { ok, checked, brokenAt, reason }；brokenAt 为第一条被改动的记录下标（0 起）。
   */
  verifyChain(file = this.file, includeRotated = true) {
    const files = [file];
    const rotated = `${file}.1`;
    if (includeRotated && existsSync(rotated)) files.unshift(rotated);
    let previous = 'genesis';
    let index = 0;
    for (const target of files) {
      if (!existsSync(target)) continue;
      const raw = readFileSync(target, 'utf8');
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        let record;
        try {
          record = openWithKeys(JSON.parse(line), this.keys);
        } catch {
          return { ok: false, checked: index, brokenAt: index, reason: '记录无法解密或不是合法 JSON' };
        }
        if (record?.prev !== previous) {
          return { ok: false, checked: index, brokenAt: index, reason: `prev 不匹配（期望 ${previous.slice(0, 12)}…）` };
        }
        const expected = chainHash(record);
        if (record.hash !== expected) {
          return { ok: false, checked: index, brokenAt: index, reason: 'hash 与记录内容不匹配（内容被改动）' };
        }
        previous = record.hash;
        index += 1;
      }
    }
    return { ok: true, checked: index, brokenAt: -1, reason: '' };
  }

  tail(limit = 100) {
    return tailLines(this.file, limit)
      .map((line) => {
        try {
          return openWithKeys(JSON.parse(line), this.keys);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .reverse();
  }
}

const SECRET_KEYS = /token|secret|password|apikey|api_key|authorization|key$/i;

/** 审计链哈希：对除 hash 外的字段做稳定序列化再 sha256。 */
function chainHash(record) {
  const { hash: _hash, ...rest } = record;
  const stable = JSON.stringify(rest, Object.keys(rest).sort());
  return createHash('sha256').update(stable).digest('hex');
}

/** 递归抹掉疑似密钥字段，避免审计日志变成泄漏源。 */
function redact(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1));
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = SECRET_KEYS.test(key) ? '[redacted]' : redact(item, depth + 1);
  }
  return out;
}
