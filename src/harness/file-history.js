/**
 * 文件操作时光机：写文件 / 精确编辑之前保存旧内容，之后记录新内容。
 *
 * 内容放在 core.blobs（加密、内容寻址），索引放在 data/file-history.jsonl（加密）。
 * 用户可以在任务详情或「文件历史」里看 diff，并一键恢复。
 */
import {
  appendFileSync,
  chmodSync,
  existsSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { deriveSecretKeys, encryptJson, isEncrypted, openWithKeys } from '../core/secrets.js';
import { createPathGuard } from './tools.js';
import { notFound, N0tsError } from '../core/errors.js';

const MAX_RECORDS = 500;
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
const MAX_BLOB_BYTES = 4 * 1024 * 1024;
const MAX_DIFF_LINES = 600;

function sha(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export class FileHistory {
  constructor(options) {
    this.core = options.core;
    this.logger = options.logger;
    this.file = this.core.paths?.fileHistory;
    this.settings = this.core.settings;
    this.keys = deriveSecretKeys(this.settings || {});
    this.records = [];
    this.guard = createPathGuard(this.core);
    this.load();
  }

  load() {
    if (!this.file || !existsSync(this.file)) return this;
    let corrupt = 0;
    for (const line of readFileSync(this.file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line);
        const record = isEncrypted(parsed) ? openWithKeys(parsed, this.keys) : parsed;
        if (record?.id && record.path) this.records.push(record);
      } catch (err) {
        if (err.code === 'vault_key_missing') {
          throw new N0tsError(`文件历史已加密，但本机没有可用的解密密钥：${this.file}`, {
            code: 'vault_key_missing',
            status: 500,
          });
        }
        corrupt += 1;
      }
    }
    if (corrupt) this.logger?.warn?.('文件历史存在损坏行', { corrupt });
    this.prune();
    return this;
  }

  prune() {
    const cutoff = Date.now() - MAX_AGE_MS;
    this.records = this.records
      .filter((record) => Date.parse(record.at || 0) >= cutoff)
      .slice(-MAX_RECORDS);
  }

  append(record) {
    this.records.push(record);
    this.prune();
    if (!this.file) return record;
    const envelope = this.keys.length ? encryptJson(record, this.keys[0]) : record;
    appendFileSync(this.file, `${JSON.stringify(envelope)}\n`, { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(this.file, 0o600);
    } catch {
      /* Windows 上可能不支持 */
    }
    return record;
  }

  /** 保存一份文件内容到 blob；不存在或太大时返回空。 */
  async snapshot(target) {
    const path = this.guard.assertWritable(String(target || ''));
    if (!existsSync(path)) return { sha: '', size: 0, exists: false };
    const info = statSync(path);
    if (!info.isFile()) return { sha: '', size: 0, exists: false };
    if (info.size > MAX_BLOB_BYTES) return { sha: '', size: info.size, exists: true, skipped: true };
    const buffer = readFileSync(path);
    const stored = await this.core.blobs.put(buffer);
    return { sha: stored.sha, size: buffer.length, exists: true };
  }

  /**
   * 记录一次写入/编辑。
   * @param {{ path: string, before: any, after: any, tool?: string, mode?: string, context?: any }} input
   */
  record(input) {
    const path = resolve(String(input.path || ''));
    const before = input.before || { sha: '', size: 0 };
    const after = input.after || { sha: '', size: 0 };
    if (!before.sha && !after.sha) return null;
    const record = {
      id: `fh_${randomBytes(8).toString('base64url')}`,
      path,
      beforeSha: before.sha || '',
      afterSha: after.sha || '',
      beforeSize: Number(before.size) || 0,
      afterSize: Number(after.size) || 0,
      beforeExists: before.exists !== false,
      afterExists: after.exists !== false,
      tool: String(input.tool || 'write_file').slice(0, 40),
      mode: String(input.mode || 'write').slice(0, 20),
      at: new Date().toISOString(),
      deviceId: this.core.deviceId,
      sessionId: String(input.context?.sessionId || '').slice(0, 80),
      runId: String(input.context?.runId || '').slice(0, 80),
      taskId: String(input.context?.taskId || input.context?.sessionId || '').slice(0, 80),
      employeeName: String(input.context?.employeeName || '').slice(0, 40),
    };
    this.append(record);
    this.core.events?.emit?.('file.history', { record });
    this.core.events?.emit?.('file.changed', { type: 'file.changed', record });
    this.core.audit?.append?.({
      actor: 'file-history',
      action: 'file.change',
      target: record.path,
      detail: { id: record.id, tool: record.tool, before: record.beforeSha, after: record.afterSha },
    });
    return record;
  }

  list(options = {}) {
    const path = options.path ? resolve(String(options.path)) : '';
    const taskId = String(options.taskId || '');
    const sessionId = String(options.sessionId || '');
    const limit = Math.max(1, Math.min(200, Number(options.limit) || 50));
    return this.records
      .filter((record) => !path || record.path === path)
      .filter((record) => !taskId || record.taskId === taskId)
      .filter((record) => !sessionId || record.sessionId === sessionId)
      .slice()
      .sort((left, right) => String(right.at).localeCompare(String(left.at)))
      .slice(0, limit)
      .map((record) => this.publicRecord(record, false));
  }

  get(id) {
    const record = this.records.find((item) => item.id === id);
    if (!record) throw notFound('文件历史不存在');
    return record;
  }

  publicRecord(record, includeCurrent = true) {
    return {
      ...record,
      name: record.path.split(/[\\/]/).pop(),
      ...(includeCurrent ? { current: this.currentFingerprint(record.path) } : {}),
    };
  }

  currentFingerprint(path) {
    try {
      if (!existsSync(path)) return { exists: false, sha: '', size: 0 };
      const buffer = readFileSync(path);
      return { exists: true, sha: sha(buffer), size: buffer.length };
    } catch {
      return { exists: false, sha: '', size: 0 };
    }
  }

  async diff(id) {
    const record = this.get(id);
    const before = record.beforeSha ? this.readText(record.beforeSha) : '';
    const after = record.afterSha ? this.readText(record.afterSha) : '';
    return {
      ...this.publicRecord(record),
      before,
      after,
      diff: unifiedDiff(before, after),
    };
  }

  readText(sha) {
    if (!sha) return '';
    try {
      const buffer = this.core.blobs.read(sha);
      return buffer.subarray(0, 256 * 1024).toString('utf8');
    } catch {
      return '';
    }
  }

  async restore(id, options = {}) {
    const record = this.get(id);
    const path = this.guard.assertWritable(record.path);
    const current = this.currentFingerprint(path);
    if (current.sha && record.afterSha && current.sha !== record.afterSha && options.force !== true) {
      throw new N0tsError('文件在保存历史之后又被修改过，确认要覆盖吗？', {
        code: 'history_conflict',
        status: 409,
      });
    }
    if (record.beforeSha) {
      const buffer = this.core.blobs.read(record.beforeSha);
      writeFileSync(path, buffer, { mode: 0o600 });
      try {
        chmodSync(path, 0o600);
      } catch {
        /* ignore */
      }
    } else {
      // 原来没有这个文件：恢复 = 删除这次新建的文件。
      try {
        rmSync(path, { force: true });
      } catch {
        /* ignore */
      }
    }
    const restored = {
      id: `fh_${randomBytes(8).toString('base64url')}`,
      path,
      beforeSha: record.afterSha || '',
      afterSha: record.beforeSha || '',
      beforeSize: record.afterSize || 0,
      afterSize: record.beforeSize || 0,
      beforeExists: record.afterExists !== false,
      afterExists: record.beforeExists !== false,
      tool: 'restore',
      mode: 'restore',
      at: new Date().toISOString(),
      deviceId: this.core.deviceId,
      sessionId: '',
      runId: '',
      taskId: '',
      restoredFrom: record.id,
    };
    this.append(restored);
    this.core.audit?.append?.({
      actor: 'file-history',
      action: 'file.restore',
      target: path,
      detail: { from: record.id, new: restored.id },
    });
    return restored;
  }
}

/** 简单的行级 diff；超过上限时只给统计，避免把大文件塞进响应。 */
export function unifiedDiff(before, after) {
  const a = String(before || '').replace(/\r\n/g, '\n').split('\n');
  const b = String(after || '').replace(/\r\n/g, '\n').split('\n');
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return `文件较大，已省略逐行 diff（前 ${a.length} 行 → 后 ${b.length} 行）`;
  }
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  let context = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      if (context < 3) out.push(`  ${a[i]}`);
      context += 1;
      i += 1;
      j += 1;
    } else {
      context = 0;
      if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push(`- ${a[i]}`);
        i += 1;
      } else {
        out.push(`+ ${b[j]}`);
        j += 1;
      }
    }
  }
  while (i < m) out.push(`- ${a[i++]}`);
  while (j < n) out.push(`+ ${b[j++]}`);
  return out.slice(0, 4000).join('\n');
}
