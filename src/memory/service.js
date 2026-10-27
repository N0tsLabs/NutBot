/**
 * 记忆服务：把 OpLog（持久化 + 同步）与 MemoryStore（物化视图）粘在一起，
 * 并负责校验来自各设备的远端操作。
 */
import { createClock, decodeHlc } from '../core/hlc.js';
import { badRequest } from '../core/errors.js';
import { randomId } from '../core/ids.js';
import { MemoryStore, validateKey } from './store.js';
import { OpLog } from './oplog.js';

const VALID_KINDS = new Set(['mem.set', 'mem.del', 'mem.append']);

export class MemoryService {
  /**
   * @param {{ paths: any, logger?: any, maxValueBytes?: number, deviceId?: string }} options
   */
  constructor(options) {
    this.paths = options.paths;
    this.logger = options.logger;
    this.deviceId = options.deviceId || 'hub';
    this.maxValueBytes = options.maxValueBytes || 65_536;
    this.clock = createClock(this.deviceId);
    this.store = new MemoryStore({ maxValueBytes: this.maxValueBytes });
    this.oplog = new OpLog({
      file: this.paths.oplog,
      snapshotFile: this.paths.snapshot,
      logger: this.logger,
    });
    /** 近期 op id，用于幂等去重（有界）。 */
    this.recentIds = new Set();
  }

  open() {
    this.oplog.open();
    if (this.oplog.snapshotEntries?.length) this.store.hydrate(this.oplog.snapshotEntries);
    for (const op of this.oplog.ops) {
      this.store.apply(op);
      this.rememberId(op.id);
    }
    this.logger?.info?.('记忆已加载', {
      keys: this.store.stats().keys,
      seq: this.oplog.latestSeq,
      chainOk: this.oplog.chainOk,
    });
    return this;
  }

  rememberId(id) {
    if (!id) return;
    this.recentIds.add(id);
    if (this.recentIds.size > 10_000) {
      const first = this.recentIds.values().next().value;
      this.recentIds.delete(first);
    }
  }

  /**
   * 本地写入一条记忆。
   * @param {{ key: string, value?: any, kind?: string, tags?: string[], deviceId?: string }} input
   */
  write(input) {
    const kind = input.kind || 'mem.set';
    if (!VALID_KINDS.has(kind)) throw badRequest(`不支持的记忆操作：${kind}`);
    const key = validateKey(input.key);
    if (kind !== 'mem.del') this.assertValueSize(input.value);

    const op = this.oplog.append({
      id: randomId('op', 12),
      hlc: this.clock.tick(),
      deviceId: input.deviceId || this.deviceId,
      kind,
      key,
      value: kind === 'mem.del' ? undefined : input.value,
      tags: input.tags,
    });
    this.store.apply(op);
    this.rememberId(op.id);
    this.maybeCompact();
    return op;
  }

  remove(key) {
    return this.write({ key, kind: 'mem.del' });
  }

  /**
   * 接收远端设备推送的操作。返回被接受的数量，便于设备端推进游标。
   * @param {any[]} ops
   */
  ingest(ops) {
    if (!Array.isArray(ops)) throw badRequest('ops 必须是数组');
    if (ops.length > 1000) throw badRequest('单次最多推送 1000 条操作');
    let accepted = 0;
    let rejected = 0;

    for (const raw of ops) {
      const op = this.normalizeRemoteOp(raw);
      if (!op) {
        rejected += 1;
        continue;
      }
      if (this.recentIds.has(op.id)) continue;
      this.oplog.append(op);
      this.store.apply({ ...op, seq: this.oplog.latestSeq, ts: Date.now() });
      this.rememberId(op.id);
      accepted += 1;
    }

    if (accepted) this.maybeCompact();
    return { accepted, rejected, latestSeq: this.oplog.latestSeq };
  }

  normalizeRemoteOp(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (typeof raw.id !== 'string' || raw.id.length < 4 || raw.id.length > 128) return null;
    if (typeof raw.key !== 'string') return null;
    if (!VALID_KINDS.has(raw.kind)) return null;
    try {
      decodeHlc(raw.hlc);
    } catch {
      return null;
    }
    try {
      validateKey(raw.key);
    } catch {
      return null;
    }
    if (raw.kind !== 'mem.del') {
      try {
        this.assertValueSize(raw.value);
      } catch {
        return null;
      }
    }
    return {
      id: raw.id,
      hlc: raw.hlc,
      deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : 'unknown',
      kind: raw.kind,
      key: raw.key,
      value: raw.value,
      tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 16).map(String) : undefined,
    };
  }

  assertValueSize(value) {
    const bytes = Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value ?? null));
    if (bytes > this.maxValueBytes) {
      throw badRequest(`记忆值过大（${bytes} 字节，上限 ${this.maxValueBytes}）`);
    }
    if (value === undefined) throw badRequest('mem.set 需要提供 value');
  }

  maybeCompact() {
    this.oplog.compactIfNeeded(() => this.store.export());
  }

  /** 设备从 0 同步时先给快照。 */
  snapshot() {
    return {
      seq: this.oplog.baseSeq,
      latestSeq: this.oplog.latestSeq,
      entries: this.store.export(),
    };
  }

  since(seq, limit) {
    return this.oplog.since(seq, limit);
  }

  get(key) {
    return this.store.get(key);
  }

  list(query) {
    return this.store.list(query);
  }

  search(query, limit) {
    return this.store.search(query, limit);
  }

  prompt(maxChars) {
    return this.store.toPrompt(maxChars);
  }

  stats() {
    return { ...this.store.stats(), ...this.oplog.stats() };
  }
}
