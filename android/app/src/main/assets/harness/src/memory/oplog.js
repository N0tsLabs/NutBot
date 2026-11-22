/**
 * 记忆操作日志（append-only op log）。
 *
 * 为什么不是「同步 JSON 文件」或者「整库覆盖」：
 *  - 两台电脑同时离线改同一条记忆时，整库覆盖必然丢数据；
 *  - 日志可以只传增量、断点续传、任意设备随时加入；
 *  - 每条 op 带 HLC，合并规则确定且可回放，出问题能定位到具体一台设备的一条写入。
 *
 * 每条记录带 `prev` / `hash` 组成哈希链，任何一行被悄悄改动都会在启动校验时暴露。
 * 日志过长时把「物化状态」写成快照并截断日志；晚加入的设备先拿快照再追增量。
 */
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { sha256 } from '../core/ids.js';
import { N0tsError } from '../core/errors.js';

const COMPACT_THRESHOLD_LINES = 5_000;

/** 稳定序列化：key 排序，保证同样内容永远得到同样哈希。 */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

function hashLine(prev, op) {
  return sha256(`${prev}\n${stableStringify(op)}`);
}

export class OpLog {
  /**
   * @param {{ file: string, snapshotFile?: string, logger?: any }} options
   */
  constructor(options) {
    this.file = options.file;
    this.snapshotFile = options.snapshotFile || `${options.file}.snapshot.json`;
    this.logger = options.logger;
    /** @type {any[]} */
    this.ops = [];
    this.baseSeq = 0;
    this.sequence = 0;
    this.chainOk = true;
    /** @type {any[] | null} */
    this.snapshotEntries = null;
  }

  get latestSeq() {
    return this.sequence;
  }

  get oldestSeq() {
    return this.baseSeq + 1;
  }

  /** 读取快照与日志尾部，重建内存索引。 */
  open() {
    if (existsSync(this.snapshotFile)) {
      try {
        const snapshot = JSON.parse(readFileSync(this.snapshotFile, 'utf8'));
        this.snapshotEntries = snapshot.entries || [];
        this.baseSeq = Number(snapshot.seq) || 0;
        this.sequence = this.baseSeq;
      } catch (err) {
        throw new N0tsError(`记忆快照损坏：${this.snapshotFile}`, { cause: err, code: 'snapshot_corrupt' });
      }
    }

    if (!existsSync(this.file)) return this;

    const raw = readFileSync(this.file, 'utf8');
    let expectedPrev = null;
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      let op;
      try {
        op = JSON.parse(line);
      } catch {
        // 断电可能留下半行，丢弃并提示，不阻塞启动。
        this.logger?.warn?.('记忆日志末行损坏，已截断', { file: this.file });
        break;
      }
      if (!Number.isInteger(op.seq)) continue;
      expectedPrev = this.verify(op, expectedPrev);
      if (op.seq <= this.baseSeq) continue;
      this.ops.push(op);
      this.sequence = Math.max(this.sequence, op.seq);
    }
    return this;
  }

  verify(op, expectedPrev) {
    const { hash, prev, ...body } = op;
    const computed = hashLine(prev ?? '', body);
    if (hash && computed !== hash) {
      this.chainOk = false;
      this.logger?.warn?.('记忆日志哈希链不匹配', { seq: op.seq });
    }
    if (expectedPrev !== null && prev !== expectedPrev) {
      this.chainOk = false;
      this.logger?.warn?.('记忆日志哈希链断裂', { seq: op.seq });
    }
    return hash;
  }

  ensureDirs() {
    mkdirSync(dirname(this.file), { recursive: true });
  }

  /**
   * 追加一条本地产生的操作。
   * @param {{ id: string, hlc: string, deviceId: string, kind: string, key: string, value?: any, tags?: string[] }} input
   */
  append(input) {
    this.ensureDirs();
    const body = {
      seq: this.sequence + 1,
      id: input.id,
      hlc: input.hlc,
      deviceId: input.deviceId,
      kind: input.kind,
      key: input.key,
      ...(input.value === undefined ? {} : { value: input.value }),
      ...(input.tags && input.tags.length ? { tags: input.tags } : {}),
      ts: Date.now(),
    };
    const prev = this.ops.length ? this.ops[this.ops.length - 1].hash : '';
    const op = { ...body, prev, hash: hashLine(prev, body) };
    this.sequence = op.seq;
    this.ops.push(op);
    writeFileSync(this.file, `${JSON.stringify(op)}\n`, { encoding: 'utf8', flag: 'a' });
    return op;
  }

  /**
   * 取 seq 之后的增量。
   * @param {number} since
   * @param {number} [limit]
   */
  since(since, limit = 500) {
    const from = Math.max(0, Number(since) || 0);
    if (from < this.baseSeq) {
      return { needSnapshot: true, baseSeq: this.baseSeq, ops: [], latestSeq: this.sequence };
    }
    const ops = this.ops.filter((op) => op.seq > from).slice(0, limit);
    return {
      needSnapshot: false,
      ops,
      latestSeq: this.sequence,
      hasMore: ops.length === limit && this.sequence > (ops.at(-1)?.seq ?? from),
    };
  }

  /**
   * 当日志过长时：把物化状态写入快照，然后清空日志。
   * @param {() => any[]} exportEntries
   * @param {number} [forceAbove]
   */
  compactIfNeeded(exportEntries, forceAbove = COMPACT_THRESHOLD_LINES) {
    if (this.ops.length < forceAbove) return false;
    const entries = exportEntries();
    writeFileSync(this.snapshotFile, JSON.stringify({ version: 1, seq: this.sequence, entries }), 'utf8');
    writeFileSync(this.file, '', 'utf8');
    this.baseSeq = this.sequence;
    this.ops = [];
    this.snapshotEntries = entries;
    this.logger?.info?.('记忆日志已压缩', { seq: this.baseSeq, entries: entries.length });
    return true;
  }

  /** 供 CLI / 诊断使用。 */
  stats() {
    return {
      latestSeq: this.sequence,
      oldestSeq: this.oldestSeq,
      retainedOps: this.ops.length,
      chainOk: this.chainOk,
      fileBytes: existsSync(this.file) ? fileBytes(this.file) : 0,
    };
  }
}

function fileBytes(file) {
  const fd = openSync(file, 'r');
  try {
    return fstatSync(fd).size;
  } finally {
    closeSync(fd);
  }
}

/** 以流式方式读取日志（大文件时给 CLI 用）。 */
export function tailLines(file, maxLines = 50) {
  if (!existsSync(file)) return [];
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const chunk = Math.min(size, 256 * 1024);
    const buffer = Buffer.alloc(chunk);
    readSync(fd, buffer, 0, chunk, size - chunk);
    return buffer
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
      .slice(-maxLines);
  } finally {
    closeSync(fd);
  }
}
