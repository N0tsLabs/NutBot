/**
 * 结构化长期事实。
 *
 * 旧格式：`fact/<随机 id>` → 纯字符串，同义事实各存一条、无法覆盖。
 * 新格式：`fact/<slot>`        → { text, kind, confidence, validFrom, validTo, source, pinned }
 *
 * slot 是 ASCII slug（例如 `preference.concise`、`work.company`）：
 * 同一个 slot 再次写入就是「同一个槽位的新值」，LWW 直接覆盖，
 * 因此「喜欢简洁」和「偏好简洁」不会并存——前提是抽取时给了同一个 slot。
 *
 * 兼容：读的时候两种格式都认；旧数据不会被改写，整理任务会把重复的归档。
 */
import { sha256 } from '../core/ids.js';

export const FACT_PREFIX = 'fact/';
const SLOT_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,79}$/;
const MAX_TEXT = 300;

export function clamp01(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0.6;
  return Math.min(1, Math.max(0, number));
}

/** 用于「是否同一句话」的判断：去空白、去标点、小写。 */
export function normalizeText(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[\s，。！？、,.!?;；:："'“”‘’（）()【】[\]《》<>]/g, '');
}

/** 没有可用 slot 时，用文本指纹兜底：同一句话永远映射到同一个 key。 */
export function slugFor(text) {
  return `memo.${sha256(normalizeText(text)).slice(0, 10)}`;
}

export function normalizeSlot(slot, text) {
  const raw = String(slot ?? '').trim().toLowerCase();
  if (SLOT_PATTERN.test(raw)) return raw;
  return slugFor(text);
}

export function factKey(slot, text) {
  return `${FACT_PREFIX}${normalizeSlot(slot, text)}`;
}

/** 把任意历史形态的值规整成事实对象。 */
export function normalizeFact(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return {
      text: String(value.text ?? '').trim().slice(0, MAX_TEXT),
      kind: String(value.kind || 'fact').slice(0, 20),
      confidence: clamp01(value.confidence),
      validFrom: value.validFrom || null,
      validTo: value.validTo || null,
      source: String(value.source || '').slice(0, 120),
      pinned: Boolean(value.pinned),
      slot: String(value.slot || '').slice(0, 80),
      // 抽取时顺带生成的关键词（同义词/相关词），用来弥补关键词召回的短板。
      keywords: Array.isArray(value.keywords)
        ? value.keywords.map((word) => String(word || '').trim()).filter((word) => word.length >= 1 && word.length <= 20).slice(0, 8)
        : [],
      // 来源消息：runId 或 messageId，UI 可点回原话。
      sourceMessageId: String(value.sourceMessageId || value.source || '').slice(0, 120),
      // 记录这次写入所属的日期（本地日期 YYYY-MM-DD），用于「今天记住了什么」。
      rememberedOn: String(value.rememberedOn || '').slice(0, 10),
      archivedReason: String(value.archivedReason || '').slice(0, 40),
    };
  }
  return {
    text: String(value ?? '').trim().slice(0, MAX_TEXT),
    kind: 'fact',
    confidence: 0.6,
    validFrom: null,
    validTo: null,
    source: '',
    pinned: false,
    slot: '',
    keywords: [],
    sourceMessageId: '',
    rememberedOn: '',
    archivedReason: '',
  };
}

export function factText(value) {
  return normalizeFact(value).text;
}

export function isActiveFact(value) {
  const fact = normalizeFact(value);
  return Boolean(fact.text) && !fact.validTo;
}

export function oneLine(value, max = 300) {
  const text = value && typeof value === 'object' && typeof value.text === 'string'
    ? value.text
    : typeof value === 'string'
      ? value
      : JSON.stringify(value ?? '');
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/**
 * 关键词切分：英文按词，中文按 2-gram（不需要分词词典，中文子串命中率够用）。
 */
export function tokenize(text, limit = 60) {
  const input = String(text || '').toLowerCase();
  const out = new Set();
  for (const word of input.match(/[a-z0-9_]{2,}/g) || []) out.add(word);
  for (const run of input.match(/[\u4e00-\u9fa5]{2,}/g) || []) {
    if (run.length <= 4) out.add(run);
    for (let i = 0; i + 2 <= run.length; i += 1) out.add(run.slice(i, i + 2));
  }
  return [...out].slice(0, limit);
}

/**
 * 召回打分：相关度 0.55 + 新近度 0.30 + 重要度 0.15，pin 直接加分。
 *
 * 相关度里「只要有命中」就拿大头（0.7），覆盖广度再补 0.3：
 * 长问题会切出很多 bigram，用纯比例会把「只命中一个关键词」的正确事实压下去。
 */
export function scoreFact(fact, tokens, now = Date.now()) {
  const hay = normalizeText(`${fact.text} ${fact.slot} ${(fact.keywords || []).join(' ')}`);
  let hits = 0;
  for (const token of tokens) {
    if (hay.includes(normalizeText(token))) hits += 1;
  }
  const coverage = hits / tokens.length;
  const relevance = hits ? 0.7 + 0.3 * coverage : 0;
  const from = Date.parse(fact.validFrom || '') || 0;
  const ageDays = from ? Math.max(0, now - from) / 86_400_000 : 0;
  const recency = Math.exp(-ageDays / 45);
  const importance = fact.confidence;
  return 0.55 * relevance + 0.3 * recency + 0.15 * importance + (fact.pinned ? 0.5 : 0);
}
