/**
 * 审计日志：谁、什么时候、在哪台设备、执行了什么、结果如何。
 *
 * 只追加、自动轮转、不记录密钥。任务与配置变更都要留痕，
 * 否则「一个能操作你所有电脑的助手」是不可被信任的。
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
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
    this.migrateEncryption();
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
      const encoded = this.keys.length ? encryptJson(record, this.keys[0]) : record;
      appendFileSync(this.file, `${JSON.stringify(encoded)}\n`, { encoding: 'utf8', mode: 0o600 });
      try { chmodSync(this.file, 0o600); } catch { /* ignore */ }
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
