/**
 * 记忆服务：把 OpLog（持久化 + 同步）与 MemoryStore（物化视图）粘在一起，
 * 并负责校验来自各设备的远端操作。
 */
import { createClock, decodeHlc } from '../core/hlc.js';
import { badRequest } from '../core/errors.js';
import { randomId, sha256 } from '../core/ids.js';
import { deriveSecretKeys } from '../core/secrets.js';
import { MemoryStore, validateKey } from './store.js';
import { OpLog } from './oplog.js';
import { FACT_PREFIX, normalizeFact, oneLine, scoreFact, tokenize } from './facts.js';
import { lastTidyAt, tidyFacts } from './consolidate.js';

const VALID_KINDS = new Set(['mem.set', 'mem.del', 'mem.append']);
const EPISODE_PREFIX = 'memory/episode/';

export class MemoryService {
  /**
   * @param {{ paths: any, logger?: any, maxValueBytes?: number, deviceId?: string, keys?: Buffer[], settings?: any, onIngest?: () => void }} options
   */
  constructor(options) {
    this.paths = options.paths;
    this.onIngest = options.onIngest;
    this.logger = options.logger;
    this.deviceId = options.deviceId || 'hub';
    this.maxValueBytes = options.maxValueBytes || 65_536;
    this.clock = createClock(this.deviceId);
    this.keys = Array.isArray(options.keys)
      ? options.keys.slice()
      : (options.settings ? deriveSecretKeys(options.settings) : []);
    /** 最近的并发覆盖记录（只保留在内存，供 UI 查看）。 */
    this.conflicts = [];
    this.store = new MemoryStore({
      maxValueBytes: this.maxValueBytes,
      onConflict: (item) => {
        const text = (value) => {
          if (typeof value === 'string') return value.slice(0, 500);
          try {
            return JSON.stringify(value).slice(0, 500);
          } catch {
            return String(value).slice(0, 500);
          }
        };
        this.conflicts.unshift({
          ...item,
          winner: { ...item.winner, value: text(item.winner?.value) },
          loser: { ...item.loser, value: text(item.loser?.value) },
        });
        if (this.conflicts.length > 100) this.conflicts.length = 100;
      },
    });
    this.oplog = new OpLog({
      file: this.paths.oplog,
      snapshotFile: this.paths.snapshot,
      logger: this.logger,
      keys: this.keys,
    });
    /** 近期 op id，用于幂等去重（有界）。 */
    this.recentIds = new Set();
  }

  /** 共享密钥轮换后刷新落盘加密密钥，并把当前状态压成新密钥的快照。 */
  refreshSecretKeys(settings) {
    this.keys = deriveSecretKeys(settings);
    this.oplog.setKeys(this.keys);
    try {
      this.oplog.compactIfNeeded(() => this.store.export(), 0);
    } catch (err) {
      this.logger?.warn?.('换钥后重写记忆快照失败', { error: err.message });
    }
  }

  /** 近期同步冲突（并发覆盖）记录。 */
  listConflicts(limit = 50) {
    return this.conflicts.slice(0, Math.min(100, Math.max(1, Number(limit) || 50)));
  }

  clearConflicts() {
    const count = this.conflicts.length;
    this.conflicts.length = 0;
    return count;
  }

  open() {
    this.oplog.open();
    if (this.oplog.snapshotEntries?.length) this.store.hydrate(this.oplog.snapshotEntries);
    for (const op of this.oplog.ops) {
      this.store.apply(op);
      this.rememberId(op.id);
    }
    // 本地时钟必须从已落盘的 HLC 继续，否则重启后（或系统时间回拨后）
    // 新写入可能比历史条目“更旧”，被 LWW 静默丢掉。
    for (const entry of this.store.entries.values()) {
      const hlc = entry?.scalarHlc || entry?.hlc;
      if (hlc) this.clock.observe(hlc);
    }
    // 从旧版本升级：把明文日志/快照就地压成加密快照。
    if (this.oplog.needsEncryption) {
      this.oplog.compactIfNeeded(() => this.store.export(), 0);
      this.logger?.info?.('记忆日志已加密迁移');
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
      // 吸收远端时钟：HLC 的因果一致性依赖这一步。缺了它，时钟偏快的设备
      // 会让其它设备的本地写入永远“更旧”。
      this.clock.observe(op.hlc);
      this.oplog.append(op);
      this.store.apply({ ...op, seq: this.oplog.latestSeq, ts: Date.now() });
      this.rememberId(op.id);
      accepted += 1;
    }

    if (accepted) {
      this.maybeCompact();
      this.onIngest?.();
    }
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

  /**
   * 接收对端快照。把物化条目还原成带原 HLC 的 op 合并进内存视图，
   * 这样本地已有但更新的数据不会被旧快照覆盖，重复接收也保持幂等。
   * 合并后整体写成新的本地快照，避免把同一批数据反向推回对端。
   */
  ingestSnapshot(snapshot = {}) {
    const entries = Array.isArray(snapshot?.entries) ? snapshot.entries : [];
    const ops = [];
    const snapshotId = (key, hlc) => `snap_${sha256(`${key}\n${hlc}`).slice(0, 32)}`;

    for (const entry of entries) {
      if (!entry || typeof entry.key !== 'string' || typeof entry.hlc !== 'string') continue;
      try { decodeHlc(entry.hlc); } catch { continue; }
      const baseDevice = typeof entry.deviceId === 'string' ? entry.deviceId : 'snapshot';
      if (entry.type === 'list' && Array.isArray(entry.items)) {
        for (const item of entry.items) {
          if (!item || typeof item.hlc !== 'string') continue;
          try { decodeHlc(item.hlc); } catch { continue; }
          const itemId = typeof item.id === 'string' && item.id.length >= 4
            ? item.id
            : snapshotId(entry.key, item.hlc);
          ops.push({
            id: itemId,
            hlc: item.hlc,
            deviceId: typeof item.deviceId === 'string' ? item.deviceId : baseDevice,
            kind: 'mem.append',
            key: entry.key,
            value: item.text,
            tags: entry.tags,
          });
        }
        continue;
      }
      ops.push({
        id: snapshotId(entry.key, entry.hlc),
        hlc: entry.hlc,
        deviceId: baseDevice,
        kind: entry.deleted ? 'mem.del' : 'mem.set',
        key: entry.key,
        value: entry.deleted ? undefined : entry.value,
        tags: entry.tags,
      });
    }

    let accepted = 0;
    for (const op of ops) {
      // 快照已经是物化状态，不需要再逐条写 op log；先按 HLC 合并到内存视图，
      // 再整体压成新的本地快照。这样既持久化，又不会把同一批数据反向推回对端。
      this.clock.observe(op.hlc);
      if (this.store.apply({ ...op, seq: 0, ts: Date.now() })) accepted += 1;
    }
    // forceAbove=0：即使当前日志为空，也把合并后的状态落成快照。
    this.oplog.compactIfNeeded(() => this.store.export(), 0);
    if (accepted) this.onIngest?.();
    return {
      accepted,
      entries: entries.length,
      seq: Number(snapshot?.seq) || 0,
      latestSeq: this.oplog.latestSeq,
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

  /**
   * 按当前问题召回上下文：profile 永远带，fact 按「相关度 + 新近度 + 重要度」排序后按预算截断。
   * 这取代了「按更新时间取前 N 条」——同样的预算里，与这句话相关的事实优先。
   * @param {string} query 用户这句话
   * @param {{ maxChars?: number, now?: number }} [options]
   */
  recall(query, options = {}) {
    const maxChars = Math.max(100, Number(options.maxChars) || 1500);
    const now = options.now || Date.now();
    const lines = [];
    let used = 0;
    const push = (line) => {
      if (used + line.length + 1 > maxChars) return false;
      lines.push(line);
      used += line.length + 1;
      return true;
    };

    for (const entry of this.list({ prefix: 'profile/', limit: 50 })) {
      if (entry.type !== 'value' || entry.deleted || entry.value === '' || entry.value == null) continue;
      push(`- ${String(entry.key).replace(/^profile\//, '')}: ${oneLine(entry.value, 200)}`);
    }

    const tokens = tokenize(query);
    const facts = this.list({ prefix: FACT_PREFIX, limit: 500 })
      .filter((entry) => entry.type === 'value' && !entry.deleted)
      .map((entry) => ({ key: entry.key, updatedAt: entry.updatedAt || 0, fact: normalizeFact(entry.value) }))
      .filter((item) => item.fact.text && !item.fact.validTo)
      .map((item) => ({ ...item, score: scoreFact(item.fact, tokens, now) }))
      .sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);

    for (const item of facts) {
      if (!push(`- ${item.fact.text}`)) break;
    }
    // L3 事件摘要：近 30 天，按相关度 + 新近度取前 3 条。
    const episodes = this.episodes(30)
      .map((episode) => ({
        episode,
        score: scoreFact(
          { text: episode.text, slot: '', keywords: episode.keywords || [], validFrom: episode.at || '', confidence: 0.6, pinned: false },
          tokens,
          now,
        ),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    for (const { episode } of episodes) {
      if (!push(`- [${episode.day || ''}] ${String(episode.text).replace(/\s+/g, ' ').slice(0, 220)}`)) break;
    }
    return lines.join('\n');
  }

  /** 兼容旧接口：不带问题，按新近度取。 */
  prompt(maxChars) {
    return this.recall('', { maxChars });
  }

  /** 整理：归档重复与过期事实，返回报告。 */
  tidy(options = {}) {
    return tidyFacts(this, options);
  }

  /* ----------------------------- 事件摘要 ----------------------------- */

  localDay(date = new Date()) {
    return localDay(date);
  }

  /** 今天（本地日期 YYYY-MM-DD）记住了什么：引用当前有效的事实，不复制内容。 */
  todayRemembered(day = '', limit = 50) {
    const target = day || localDay();
    return this.list({ prefix: FACT_PREFIX, limit: 500 })
      .filter((entry) => entry.type === 'value' && !entry.deleted)
      .map((entry) => ({ key: entry.key, fact: normalizeFact(entry.value), updatedAt: entry.updatedAt || 0 }))
      .filter((item) => item.fact.text && !item.fact.validTo && item.fact.rememberedOn === target)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit)
      .map((item) => ({
        key: item.key,
        text: item.fact.text,
        kind: item.fact.kind,
        confidence: item.fact.confidence,
        sourceMessageId: item.fact.sourceMessageId || item.fact.source || '',
        rememberedOn: item.fact.rememberedOn,
      }));
  }

  /**
   * 撤销今天（或指定日期）记住的事实：
   * 不是物理删除，而是写入一条「撤销」墓碑记录；撤销后的事实打 validTo 归档，
   * 并且不再出现在召回里。撤销记录本身可以再恢复（restore）。
   */
  undoRemembered(day = '', now = new Date()) {
    const target = day || localDay(now);
    const items = this.todayRemembered(target, 500);
    const archived = [];
    // 直接读取原始条目并归档（保留原事实内容，只加 validTo）。
    for (const item of items) {
      const raw = this.get(item.key)?.value;
      const fact = normalizeFact(raw);
      this.write({
        key: item.key,
        value: { ...fact, validTo: new Date(now).toISOString(), archivedReason: 'undo' },
      });
      archived.push({ key: item.key, text: fact.text });
    }
    if (archived.length) {
      this.write({
        key: `memory/undo/${target}/${Date.now()}`,
        value: { at: now.toISOString(), day: target, keys: archived.map((row) => row.key), count: archived.length },
      });
    }
    return { day: target, undone: archived.length, items: archived };
  }

  /** 恢复最近一次撤销（把归档原因是 undo 的事实恢复有效）。 */
  restoreUndo(day = '', now = new Date()) {
    const target = day || localDay(now);
    // 找到最近一次撤销记录（按 key 里的时间戳倒序）。
    const records = this.list({ prefix: `memory/undo/${target}/`, limit: 50 })
      .map((entry) => ({ key: entry.key, value: entry.value || {} }))
      .sort((a, b) => String(b.key).localeCompare(String(a.key)));
    const last = records[0];
    if (!last) return { day: target, restored: 0 };
    let restored = 0;
    for (const key of last.value.keys || []) {
      const raw = this.get(key)?.value;
      if (!raw) continue;
      const fact = normalizeFact(raw);
      if (fact.archivedReason !== 'undo') continue;
      this.write({
        key,
        value: { ...fact, validTo: null, archivedReason: '' },
      });
      restored += 1;
    }
    this.write({ key: last.key, value: { ...last.value, restoredAt: now.toISOString(), restored } });
    return { day: target, restored };
  }

  /** 最近的事件摘要（L3）。 */
  episodes(limit = 20) {
    return this.list({ prefix: EPISODE_PREFIX, limit: 200 })
      .filter((entry) => entry.type === 'value' && !entry.deleted && entry.value?.text)
      .sort((a, b) => String(b.key).localeCompare(String(a.key)))
      .slice(0, limit)
      .map((entry) => ({ key: entry.key, ...entry.value }));
  }

  /** 上次整理时间（毫秒）。 */
  lastTidyAt() {
    return lastTidyAt(this);
  }

  stats() {
    return { ...this.store.stats(), ...this.oplog.stats() };
  }
}

/** 本地日期 YYYY-MM-DD。 */
export function localDay(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}
