/**
 * 审计日志：谁、什么时候、在哪台设备、执行了什么、结果如何。
 *
 * 只追加、自动轮转、不记录密钥。任务与配置变更都要留痕，
 * 否则「一个能操作你所有电脑的助手」是不可被信任的。
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { tailLines } from '../memory/oplog.js';

const MAX_BYTES = 8 * 1024 * 1024;

export class AuditLog {
  constructor(options) {
    this.file = options.file;
    this.logger = options.logger;
    mkdirSync(dirname(this.file), { recursive: true });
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
      appendFileSync(this.file, `${JSON.stringify(record)}\n`, 'utf8');
    } catch (err) {
      this.logger?.warn?.('审计日志写入失败', { error: err.message });
    }
    return record;
  }

  rotateIfNeeded() {
    if (!existsSync(this.file)) return;
    if (statSync(this.file).size < MAX_BYTES) return;
    renameSync(this.file, `${this.file}.1`);
  }

  tail(limit = 100) {
    return tailLines(this.file, limit)
      .map((line) => {
        try {
          return JSON.parse(line);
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
