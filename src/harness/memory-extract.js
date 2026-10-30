/**
 * 从一轮对话里抽取长期记忆。
 *
 * 只抽取「关于用户、长期有效」的事实；一次性任务不记。
 * 写入 fact/*，后续回合通过 memory.prompt() 注入上下文。
 * 抽取失败绝不影响对话本身。
 */
import { randomId } from '../core/ids.js';
import { resolveDefaultModel } from './models.js';

const SYSTEM = `你是记忆整理器。从一轮对话中提取关于用户的、长期有效的信息。
只输出一个 JSON 对象，格式：
{"facts":["..."],"profile":{"work":"","interests":[],"hobbies":[],"goals":[],"city":"","preferences":[],"routines":[],"important_people":[]}}
规则：
- facts 只记用户明确说出的长期事实、偏好、承诺；不记一次性任务、临时状态、助手的推测；
- profile 只填用户明确说过的内容，没提到就省略该字段，不要猜；
- work/city 用简短字符串；interests/hobbies/goals/preferences/routines/important_people 用字符串数组；
- 每条不超过 80 个汉字；
- facts 最多 5 条；没有就输出 {"facts":[],"profile":{}}。`;

const PROFILE_KEYS = ['work', 'interests', 'hobbies', 'goals', 'city', 'preferences', 'routines', 'important_people'];

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s，。！？、,.!?;；:："'“”‘’（）()]/g, '');
}

function parseJson(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

function parseFacts(text) {
  const data = parseJson(text);
  return (Array.isArray(data?.facts) ? data.facts : [])
    .map((item) => String(item || '').trim())
    .filter((item) => item.length >= 2 && item.length <= 120)
    .slice(0, 5);
}

function parseProfile(text) {
  const data = parseJson(text);
  const raw = data?.profile;
  if (!raw || typeof raw !== 'object') return {};
  const profile = {};
  for (const key of PROFILE_KEYS) {
    const value = raw[key];
    if (Array.isArray(value)) {
      const items = value.map((item) => String(item || '').trim()).filter((item) => item.length >= 2 && item.length <= 120).slice(0, 8);
      if (items.length) profile[key] = items;
    } else if (typeof value === 'string') {
      const text = value.trim();
      if (text.length >= 2 && text.length <= 120) profile[key] = text;
    }
  }
  return profile;
}

export class MemoryExtractor {
  constructor(options) {
    this.core = options.core;
    this.chatFn = options.chatFn;
  }

  async extract({ userText, assistantText, runId }) {
    if (process.env.N0TS_MEMORY === '0') return [];
    if (!userText || !assistantText) return [];

    const { provider, conf, model } = await resolveDefaultModel(this.core);
    const reply = await this.chatFn({
      provider,
      apiKey: conf.apiKey,
      baseURL: conf.baseURL,
      model,
      messages: [
        {
          role: 'user',
          content: `用户说：${userText.slice(0, 4000)}\n\n助手回答：${assistantText.slice(0, 4000)}\n\n提取长期记忆。`,
        },
      ],
      system: SYSTEM,
      maxTokens: 400,
      temperature: 0,
    });

    const facts = parseFacts(reply.text);
    const profile = parseProfile(reply.text);
    if (!facts.length && !Object.keys(profile).length) return [];

    const existing = new Set(
      this.core.state.memory
        .list({ prefix: 'fact/', limit: 500 })
        .map((entry) => normalize(entry.value))
        .filter(Boolean),
    );
    const saved = [];
    for (const fact of facts) {
      const key = normalize(fact);
      if (!key || existing.has(key)) continue;
      existing.add(key);
      this.core.state.set(`fact/${randomId('f', 10)}`, fact);
      saved.push({ text: fact, runId });
    }

    let profileSaved = 0;
    const knownProfile = new Map(
      this.core.state.memory.list({ prefix: 'profile/', limit: 50 }).map((entry) => [entry.key, entry.value]),
    );
    for (const [name, value] of Object.entries(profile)) {
      const key = `profile/${name}`;
      let next = Array.isArray(value) ? value.join('、') : String(value);
      if (Array.isArray(value) && knownProfile.has(key)) {
        const merged = new Set(
          String(knownProfile.get(key) || '')
            .split('、')
            .map((item) => item.trim())
            .filter(Boolean),
        );
        for (const item of value) merged.add(item);
        next = [...merged].join('、');
      }
      if (knownProfile.get(key) === next) continue;
      this.core.state.set(key, next);
      profileSaved += 1;
    }
    if (saved.length || profileSaved) this.core.kick();
    return saved;
  }
}
