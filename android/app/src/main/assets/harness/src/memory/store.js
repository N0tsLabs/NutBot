/**
 * 记忆物化视图。
 *
 * 合并语义（确定性，任何设备按任意顺序回放都得到同一结果）：
 *  - `mem.set` / `mem.del`：按 HLC 做 LWW（后写覆盖），删除是墓碑；
 *  - `mem.append`：只在 list 类 key 上生效，按 HLC 排序、按 op.id 去重，
 *    因此两台电脑往同一条日记里追加内容不会互相覆盖；
 *  - 一条 `mem.set` 的 HLC 若比某个 append 更晚，则该 append 视为已被覆盖（丢弃）。
 *
 * 键空间约定：
 *   `profile/*`  长期偏好（注入系统提示）
 *   `fact/*`     事实性记忆
 *   `journal/*`  过程性记录（可 append）
 *   `device/<id>/*` 设备本地记忆（不跨设备）
 */
import { compareHlc } from '../core/hlc.js';
import { badRequest } from '../core/errors.js';

const MAX_KEY_LENGTH = 256;
const KEY_PATTERN = /^[A-Za-z0-9._:/-]+$/;

export function validateKey(key) {
  if (typeof key !== 'string' || !key.trim()) throw badRequest('记忆 key 不能为空');
  if (key.length > MAX_KEY_LENGTH) throw badRequest(`记忆 key 过长（上限 ${MAX_KEY_LENGTH}）`);
  if (!KEY_PATTERN.test(key)) {
    throw badRequest('记忆 key 只允许字母、数字、. _ : / -');
  }
  return key;
}

export class MemoryStore {
  /**
   * @param {{ maxValueBytes?: number, onConflict?: (item: any) => void }} [options]
   */
  constructor(options = {}) {
    this.maxValueBytes = options.maxValueBytes || 65_536;
    this.onConflict = options.onConflict || null;
    /** @type {Map<string, any>} */
    this.entries = new Map();
    this.appliedOps = 0;
  }

  hydrate(entries = []) {
    for (const entry of entries) {
      if (!entry?.key) continue;
      this.entries.set(entry.key, { ...entry, items: entry.items ? [...entry.items] : undefined });
    }
    return this;
  }

  /** @param {any} op */
  apply(op) {
    if (!op || typeof op.key !== 'string') return false;
    if (!KEY_PATTERN.test(op.key) || op.key.length > MAX_KEY_LENGTH) return false;

    if (op.kind === 'mem.del') return this.applyScalar(op, true);
    if (op.kind === 'mem.append') return this.applyAppend(op);
    return this.applyScalar(op, false);
  }

  applyScalar(op, deleted) {
    const current = this.entries.get(op.key);
    if (current && compareHlc(op.hlc, current.hlc) <= 0) return false;
    this.noteConflict(op, current);

    if (deleted) {
      this.entries.set(op.key, {
        key: op.key,
        type: 'value',
        value: null,
        deleted: true,
        tags: current?.tags ?? [],
        hlc: op.hlc,
        scalarHlc: op.hlc,
        deviceId: op.deviceId,
        updatedAt: op.ts || Date.now(),
      });
      return true;
    }

    this.entries.set(op.key, {
      key: op.key,
      type: 'value',
      value: op.value,
      deleted: false,
      tags: op.tags || [],
      hlc: op.hlc,
      scalarHlc: op.hlc,
      deviceId: op.deviceId,
      updatedAt: op.ts || Date.now(),
    });
    return true;
  }

  /** 两台设备在 60 秒内各自改了同一个 key：记录一次并发覆盖，供 UI 查看。 */
  noteConflict(op, current) {
    if (!this.onConflict || !current) return;
    if (!op.deviceId || !current.deviceId || op.deviceId === current.deviceId) return;
    const incomingAt = Number(op.ts) || Date.now();
    const currentAt = Number(current.updatedAt) || 0;
    if (Math.abs(incomingAt - currentAt) > 60_000) return;
    let changed = false;
    try {
      changed = JSON.stringify(current.value) !== JSON.stringify(op.value);
    } catch {
      changed = true;
    }
    if (!changed) return;
    this.onConflict({
      key: op.key,
      at: new Date().toISOString(),
      winner: {
        deviceId: op.deviceId,
        hlc: op.hlc,
        value: op.value,
        updatedAt: new Date(incomingAt).toISOString(),
      },
      loser: {
        deviceId: current.deviceId,
        hlc: current.hlc,
        value: current.value,
        updatedAt: currentAt ? new Date(currentAt).toISOString() : null,
      },
    });
  }

  applyAppend(op) {
    const current = this.entries.get(op.key);

    // 只有「更晚的 set/del」才能让 append 失效；append 之间按 HLC 排序，不做整体丢弃。
    // 这一点很关键：两台离线设备各自追加日记，晚到的旧 append 不能丢。
    if (current?.scalarHlc && compareHlc(op.hlc, current.scalarHlc) <= 0) return false;

    const item = { id: op.id, text: op.value, hlc: op.hlc, deviceId: op.deviceId, at: op.ts || Date.now() };
    const isList = current?.type === 'list' && Array.isArray(current.items);

    if (!isList) {
      const entry = {
        key: op.key,
        type: 'list',
        value: null,
        items: [item],
        deleted: false,
        tags: current?.tags || op.tags || [],
        hlc: op.hlc,
        scalarHlc: null,
        deviceId: op.deviceId,
        updatedAt: op.ts || Date.now(),
      };
      this.entries.set(op.key, entry);
      return true;
    }

    if (current.items.some((existing) => existing.id === item.id)) return false;

    const items = [...current.items];
    const index = items.findIndex((existing) => compareHlc(item.hlc, existing.hlc) < 0);
    if (index === -1) items.push(item);
    else items.splice(index, 0, item);

    current.items = items;
    if (compareHlc(item.hlc, current.hlc) > 0) current.hlc = item.hlc;
    current.updatedAt = Math.max(current.updatedAt || 0, item.at);
    current.deleted = false;
    return true;
  }

  get(key) {
    return this.entries.get(key) || null;
  }

  /** @param {{ prefix?: string, tag?: string, limit?: number, includeDeleted?: boolean }} [query] */
  list(query = {}) {
    // 会话历史分页会请求 2000 条，删除会话会请求 5000 条；
    // 原来的 1000 上限会让更早的消息静默消失。
    const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 5000);
    const out = [];
    for (const entry of this.entries.values()) {
      if (!query.includeDeleted && entry.deleted) continue;
      if (query.prefix && !entry.key.startsWith(query.prefix)) continue;
      if (query.tag && !(entry.tags || []).includes(query.tag)) continue;
      out.push(entry);
    }
    out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return out.slice(0, limit);
  }

  /**
   * 朴素检索：分词 + 关键词命中 + 前缀加成。
   * 中文按子串匹配，英文按词。向量检索留到后续版本。
   */
  search(text, limit = 20) {
    const query = String(text || '').trim();
    if (!query) return this.list({ limit });
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    const scored = [];

    for (const entry of this.entries.values()) {
      if (entry.deleted) continue;
      const haystack = `${entry.key} ${entry.type === 'list' ? (entry.items || []).map((i) => i.text).join(' ') : stableValue(entry.value)} ${(entry.tags || []).join(' ')}`.toLowerCase();
      let score = 0;
      let matchedAll = true;
      for (const token of tokens) {
        if (!haystack.includes(token)) {
          matchedAll = false;
          break;
        }
        const occurrences = haystack.split(token).length - 1;
        score += occurrences;
        if (entry.key.toLowerCase().includes(token)) score += 5;
      }
      if (!matchedAll) continue;
      scored.push({ entry, score });
    }

    scored.sort((a, b) => b.score - a.score || (b.entry.updatedAt || 0) - (a.entry.updatedAt || 0));
    return scored.slice(0, limit).map((hit) => hit.entry);
  }

  stats() {
    let total = 0;
    let lists = 0;
    let tombstones = 0;
    let bytes = 0;
    for (const entry of this.entries.values()) {
      total += 1;
      if (entry.type === 'list') lists += 1;
      if (entry.deleted) tombstones += 1;
      bytes += Buffer.byteLength(stableValue(entry.value) || '') + (entry.items ? Buffer.byteLength(entry.items.map((i) => i.text).join('')) : 0);
    }
    return { keys: total, lists, tombstones, approxBytes: bytes };
  }

  export() {
    return [...this.entries.values()].map((entry) => ({ ...entry, items: entry.items ? [...entry.items] : undefined }));
  }

  /** 生成注入模型上下文的紧凑文本，按 importance/recency 截断。 */
  toPrompt(maxChars = 4000) {
    const preferred = this.list({ prefix: 'profile/', limit: 50 });
    const facts = this.list({ prefix: 'fact/', limit: 80 });
    const lines = [...preferred, ...facts]
      .filter((entry) => entry.type === 'value' && !entry.deleted)
      .map((entry) => `- ${entry.key}: ${oneLine(entry.value)}`);

    let out = '';
    for (const line of lines) {
      if (out.length + line.length + 1 > maxChars) break;
      out += `${line}\n`;
    }
    return out.trim();
  }
}

function stableValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function oneLine(value) {
  const text = value && typeof value === 'object' && typeof value.text === 'string'
    ? value.text
    : typeof value === 'string'
      ? value
      : JSON.stringify(value);
  return String(text).replace(/\s+/g, ' ').slice(0, 300);
}
