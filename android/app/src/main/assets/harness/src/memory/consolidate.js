/**
 * 记忆整理（consolidation）。
 *
 * 只做「可解释、可回滚」的确定性操作，不调用模型：
 *   1. 同一句话存了多份（旧格式随机 key、或多路径写入）→ 保留最新的，其余打 validTo；
 *   2. 太久没更新且置信度低的事实 → 打 validTo（归档，不物理删除）；
 *   3. pin 的事实永不归档。
 *
 * 归档 = 写一条带 validTo 的新值，op log 里旧的写入仍然在，可以回看、可以恢复。
 * 需要模型参与的那部分（把一天对话压成 episode 摘要）是下一步，不在这里假装做了。
 */
import { FACT_PREFIX, normalizeFact, normalizeText, oneLine } from './facts.js';

export const TIDY_KEY = 'memory/tidy/last';

/** 上次整理时间（毫秒），没有则 0。 */
export function lastTidyAt(memory) {
  const entry = memory.get(TIDY_KEY);
  const at = Number(entry?.value?.at);
  return Number.isFinite(at) ? at : 0;
}

/**
 * @param {any} memory MemoryService
 * @param {{ now?: number, staleDays?: number, minConfidence?: number }} [options]
 */
export function tidyFacts(memory, options = {}) {
  const now = options.now || Date.now();
  const staleDays = options.staleDays ?? 120;
  const minConfidence = options.minConfidence ?? 0.5;
  const entries = memory
    .list({ prefix: FACT_PREFIX, limit: 500 })
    .filter((entry) => entry.type === 'value' && !entry.deleted)
    .map((entry) => ({
      key: entry.key,
      updatedAt: entry.updatedAt || 0,
      fact: normalizeFact(entry.value),
    }))
    .filter((item) => item.fact.text);

  const active = entries.filter((item) => !item.fact.validTo);
  const archived = [];

  const archive = (item, reason) => {
    memory.write({
      key: item.key,
      value: { ...item.fact, validTo: new Date(now).toISOString(), archivedReason: reason },
    });
    archived.push({ key: item.key, reason, text: oneLine(item.fact.text, 80) });
  };

  // 1) 同文本去重：保留最新的一份。
  const keepByText = new Map();
  for (const item of active) {
    const norm = normalizeText(item.fact.text);
    const kept = keepByText.get(norm);
    if (!kept || item.updatedAt > kept.updatedAt) {
      if (kept) archive(kept, 'duplicate');
      keepByText.set(norm, item);
    } else {
      archive(item, 'duplicate');
    }
  }

  // 2) 过期归档：长时间没更新、置信度低、没有 pin。
  const survivors = [...keepByText.values()];
  const kept = [];
  for (const item of survivors) {
    const from = Date.parse(item.fact.validFrom || '') || item.updatedAt || 0;
    const ageDays = from ? (now - from) / 86_400_000 : 0;
    if (!item.fact.pinned && item.fact.confidence < minConfidence && ageDays > staleDays) {
      archive(item, 'stale');
      continue;
    }
    kept.push(item.key);
  }

  const report = {
    at: now,
    checked: active.length,
    kept: kept.length,
    archived: archived.length,
    duplicates: archived.filter((item) => item.reason === 'duplicate').length,
    stale: archived.filter((item) => item.reason === 'stale').length,
    samples: archived.slice(0, 20),
  };

  memory.write({ key: TIDY_KEY, value: { at: now, ...report } });
  return report;
}
