/**
 * 用户级「记住一件事」：把一句话变成结构化事实。
 *
 * 用户不该看到 fact/preference.xxx 这种内部 key；这里做一次轻量归类：
 *   “我叫坚果”        → fact/person.name
 *   “我住在北京”      → fact/person.city
 *   “我喜欢简洁的回答” → fact/preference.<hash>
 *   “我生日是 3 月 5 日” → fact/person.birthday
 * 其它句子按文本指纹落到 fact/memo.<hash>，同样的话会覆盖同一条。
 */
import { factKey, normalizeFact, slugFor } from './facts.js';

const RULES = [
  { slot: 'person.name', pattern: /^(?:我叫|我的名字是|叫我|请叫我)\s*([^\s，。,.!?]{1,20})/u },
  { slot: 'person.city', pattern: /^(?:我住在|我在|我家在)\s*([^\s，。,.!?]{1,20}?)(?:市|省|区|县)?[，。]?$/u },
  { slot: 'person.birthday', pattern: /^(?:我的?生日(?:是)?)\s*([^。]{1,30})/u },
  { slot: 'work.role', pattern: /^(?:我的?工作(?:是|在)?|我是做|我是一名?)\s*([^。]{1,40})/u },
  { slot: 'preference', pattern: /^(?:我(?:更)?(?:喜欢|偏好|习惯)|我希望你)\s*([^。]{1,60})/u },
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

export function buildManualFact(raw, now = new Date()) {
  const { slot, text, keywords } = classifyMemory(raw);
  const value = normalizeFact({
    text,
    kind: 'fact',
    confidence: 1,
    validFrom: now.toISOString(),
    source: 'manual',
    pinned: false,
    slot,
    keywords,
  });
  return { key: factKey(slot, text), value };
}
