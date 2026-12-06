/**
 * 用户级「记住一件事」：把一句话变成结构化事实。
 *
 * 用户不该看到 fact/preference.xxx 这种内部 key；这里做一次轻量归类：
 *   “我叫坚果”        → fact/person.name
 *   “我住在上海”      → fact/person.city
 *   “我喜欢简洁的回答” → fact/preference.<hash>
 *   “我生日是 3 月 5 日” → fact/person.birthday
 * 其它句子按文本指纹落到 fact/memo.<hash>，同样的话会覆盖同一条。
 */
import { factKey, normalizeFact, slugFor } from './facts.js';

const RULES = [
  { slot: 'person.name', pattern: /^(?:我叫|我的名字是|叫我|请叫我)\s*([^\s，。,.!?]{1,20})/u },
  { slot: 'person.city', pattern: /^(?:我住在|我在|我家在|我来自|住在)\s*([^\s，。,.!?]{1,20}?)(?:市|省|区|县)?[，。]?$/u },
  { slot: 'person.birthday', pattern: /^(?:我的?生日(?:是)?)\s*([^。]{1,30})/u },
  { slot: 'work.role', pattern: /^(?:我的?工作(?:是|在)?|我是做|我是一名?|我做)\s*([^。]{1,40})/u },
  { slot: 'preference', pattern: /^(?:我)?(?:平时|平常)?(?:更)?(?:喜欢|偏好|习惯)\s*([^。]{1,60})/u },
  { slot: 'routine.daily', pattern: /^(?:我)?(?:每天|早上|晚上|中午|平时)?\s*([^。]{2,60}(?:起床|睡觉|睡|上班|下班|锻炼|吃饭)[^。]{0,20})$/u },
];

export function classifyMemory(raw) {
  const text = String(raw || '').trim().slice(0, 300);
  for (const rule of RULES) {
    const match = text.match(rule.pattern);
    if (!match) continue;
    const captured = String(match[1] || '').trim();
    if (!captured) continue;
    const slot = rule.slot === 'preference'
      ? `preference.${slugFor(captured).replace(/^memo\./, '')}`
      : rule.slot;
    return { slot, text, keywords: [captured.slice(0, 20)] };
  }
  return { slot: slugFor(text), text, keywords: [] };
}

export function buildManualFact(raw, now = new Date(), options = {}) {
  const { slot, text, keywords } = classifyMemory(raw);
  const value = normalizeFact({
    text,
    kind: slot.startsWith('preference.') ? 'preference' : 'fact',
    confidence: 1,
    validFrom: now.toISOString(),
    source: options.source || 'manual',
    pinned: false,
    slot,
    keywords,
  });
  return { key: factKey(slot, text), value };
}

/**
 * 一句话里可能有多条事实（“我住在杭州，喜欢美式，早上七点起床”）。
 * 返回 facts 和可直接写入 profile/* 的汇总，避免“事实进了记忆，关于你仍是空”。
 */
export function buildManualMemories(raw, now = new Date(), options = {}) {
  const text = String(raw || '')
    .replace(/^\s*(?:请)?记住\s*[:：]?\s*/u, '')
    .trim()
    .slice(0, 800);
  const clauses = text
    .split(/[，,。；;]+/u)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2);
  const parts = clauses.length ? clauses : (text ? [text] : []);

  const facts = [];
  const seen = new Set();
  for (const part of parts) {
    const fact = buildManualFact(part, now, options);
    if (seen.has(fact.key)) continue;
    seen.add(fact.key);
    facts.push(fact);
  }

  const profile = {};
  for (const fact of facts) {
    const slot = String(fact.value.slot || '');
    const value = String(fact.value.text || '').trim();
    if (slot === 'person.city') {
      profile.city = value.replace(/^(?:我住在|我在|我家在|我来自|住在)\s*/u, '').replace(/[。.]$/u, '').trim();
    } else if (slot === 'work.role') {
      profile.work = value.replace(/^(?:我的?工作(?:是|在)?|我是做|我是一名?|我做)\s*/u, '').trim();
    } else if (slot.startsWith('preference.')) {
      (profile.preferences ||= []).push(value);
    } else if (slot.startsWith('routine.')) {
      (profile.routines ||= []).push(value);
    }
  }
  return { facts, profile };
}
