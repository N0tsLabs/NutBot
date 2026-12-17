/**
 * 从一轮对话里抽取长期记忆。
 *
 * 只抽取「关于用户、长期有效」的事实；一次性任务不记。
 * 写入结构化 fact（key = fact/<slot>），同一个 slot 再次写入就是覆盖，
 * 因此「喜欢简洁」和「偏好简洁」不会并存。抽取失败绝不影响对话本身。
 */
import { resolveDefaultModel } from './models.js';
import { FACT_PREFIX, clamp01, factKey, normalizeFact, normalizeText } from '../memory/facts.js';
import { localDay } from '../memory/service.js';

const SYSTEM = `你是记忆整理器。从一轮对话中提取关于用户的、长期有效的信息。
只输出一个 JSON 对象，格式：
{"facts":[{"text":"用户偏好先给结论","slot":"preference.conclusion_first","kind":"preference","confidence":0.8,"keywords":["简洁","一句话","总结","结论"]}],"profile":{"work":"","interests":[],"hobbies":[],"goals":[],"city":"","preferences":[],"routines":[],"important_people":[]}}
规则：
- facts 只记用户明确说出的长期事实、偏好、承诺；不记一次性任务、临时状态、助手的推测；
- text 是一条完整、可独立读懂的中文陈述，不超过 80 字；
- slot 是这个事实的「槽位」，用小写英文和点，例如 preference.conclusion_first、work.company、routine.sleep、person.wife；同一主题必须复用同一个 slot，这样新值会覆盖旧值；
- keywords 是 2-4 个用户以后可能说到的同义词/相关词，用来在换一种说法时也能想起来（例如「摄影」配「拍照、相机、照片」）；
- kind 取 fact / preference / relation / commitment 之一；confidence 是 0 到 1 的数字；
- profile 只填用户明确说过的内容，没提到就省略该字段，不要猜；
- work/city 用简短字符串；interests/hobbies/goals/preferences/routines/important_people 用字符串数组；
- facts 最多 5 条；没有就输出 {"facts":[],"profile":{}}。`;

const PROFILE_KEYS = ['work', 'interests', 'hobbies', 'goals', 'city', 'preferences', 'routines', 'important_people'];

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

/** 兼容两种写法：字符串数组（旧）与对象数组（新）。 */
function parseFacts(text) {
  const data = parseJson(text);
  const raw = Array.isArray(data?.facts) ? data.facts : [];
  const out = [];
  for (const item of raw.slice(0, 5)) {
    if (typeof item === 'string') {
      const value = item.trim();
      if (value.length >= 2 && value.length <= 120) out.push({ text: value });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const value = String(item.text ?? '').trim();
    if (value.length < 2 || value.length > 120) continue;
    out.push({
      text: value,
      slot: typeof item.slot === 'string' ? item.slot : '',
      kind: typeof item.kind === 'string' ? item.kind : 'fact',
      confidence: item.confidence === undefined ? 0.6 : clamp01(item.confidence),
      keywords: Array.isArray(item.keywords)
        ? item.keywords.map((word) => String(word || '').trim()).filter((word) => word.length >= 1 && word.length <= 20).slice(0, 8)
        : [],
    });
  }
  return out;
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
    const memory = this.core.memory || this.core.state.memory;

    // 把已有的槽位喂给模型：同一个主题必须复用同一个 slot，否则「喜欢简洁」和
    // 「偏好简洁」会落到两个 key 上，覆盖就失效了。
    const knownSlots = [...new Set(
      memory
        .list({ prefix: FACT_PREFIX, limit: 200 })
        .map((entry) => normalizeFact(entry.value).slot || String(entry.key).slice(FACT_PREFIX.length))
        .filter(Boolean),
    )].slice(0, 60);

    const reply = await this.chatFn({
      provider,
      apiKey: conf.apiKey,
      baseURL: conf.baseURL,
      model,
      messages: [
        {
          role: 'user',
          content: [
            `用户说：${userText.slice(0, 4000)}`,
            '',
            `助手回答：${assistantText.slice(0, 4000)}`,
            '',
            knownSlots.length ? `已经有这些槽位，同一主题请直接复用：${knownSlots.join('、')}` : '还没有任何槽位。',
            '提取长期记忆。',
          ].join('\n'),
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
      memory
        .list({ prefix: FACT_PREFIX, limit: 500 })
        .map((entry) => normalizeText(normalizeFact(entry.value).text))
        .filter(Boolean),
    );
    const now = new Date().toISOString();
    const day = localDay(new Date());
    const saved = [];
    for (const fact of facts) {
      const key = factKey(fact.slot, fact.text);
      const normalized = normalizeText(fact.text);
      if (!normalized || existing.has(normalized)) continue;
      existing.add(normalized);
      // 同一个 slot = 同一个 key：新值走 LWW 覆盖旧值，不会并存。
      memory.write({
        key,
        value: {
          text: fact.text,
          slot: key.slice(FACT_PREFIX.length),
          kind: fact.kind || 'fact',
          confidence: fact.confidence ?? 0.6,
          validFrom: now,
          validTo: null,
          source: runId || 'chat',
          sourceMessageId: runId || '',
          rememberedOn: day,
          pinned: false,
          keywords: fact.keywords || [],
        },
      });
      saved.push({ text: fact.text, key, runId });
    }

    let profileSaved = 0;
    const knownProfile = new Map(
      memory.list({ prefix: 'profile/', limit: 50 }).map((entry) => [entry.key, entry.value]),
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
      memory.write({ key, value: next });
      profileSaved += 1;
    }
    if (saved.length || profileSaved) this.core.kick();
    return saved;
  }

  /**
   * 事件摘要（L3）：把一轮对话压成「发生了什么 / 关键决定 / 未完成事项」。
   * 只保存短摘要，不保存原文；失败静默跳过，不影响回复。
   */
  async episode({ userText, assistantText, runId, sessionId = 'main' }) {
    if (process.env.N0TS_MEMORY === '0') return null;
    if (!userText || !assistantText) return null;
    const memory = this.core.memory || this.core.state.memory;
    if (!memory?.write) return null;
    const { provider, conf, model } = await resolveDefaultModel(this.core);
    const reply = await this.chatFn({
      provider,
      apiKey: conf.apiKey,
      baseURL: conf.baseURL,
      model,
      messages: [
        {
          role: 'user',
          content: [
            `用户说：${String(userText).slice(0, 3000)}`,
            '',
            `助手回答：${String(assistantText).slice(0, 3000)}`,
            '',
            '输出一个 JSON：{"summary":"一句话总结这次对话发生了什么（不超过 80 字）","decisions":["关键决定（0-3 条）"],"open":["未完成事项（0-3 条）"],"topics":["2-4 个主题词"]}',
          ].join('\n'),
        },
      ],
      system: '你是对话摘要器。只输出一个 JSON 对象，不要输出其它文字。内容只记录用户和助手实际说过的事。',
      maxTokens: 300,
      temperature: 0,
    });
    const data = parseJson(reply.text);
    const summary = String(data?.summary || '').trim().slice(0, 160);
    if (!summary) return null;
    const clean = (value, max) => (Array.isArray(value) ? value.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 3).map((item) => item.slice(0, 100)) : []).slice(0, max);
    const day = localDay(new Date());
    const at = new Date();
    const key = `memory/episode/${day}/${at.getTime().toString(36)}_${String(runId || 'run').slice(0, 12)}`;
    const value = {
      id: key.slice('memory/episode/'.length),
      day,
      at: at.toISOString(),
      sessionId: String(sessionId || 'main').slice(0, 40),
      runId: String(runId || '').slice(0, 60),
      sourceMessageId: String(runId || '').slice(0, 60),
      text: summary,
      decisions: clean(data?.decisions, 3),
      open: clean(data?.open, 3),
      keywords: clean(data?.topics, 4),
    };
    memory.write({ key, value, tags: ['episode'] });
    this.core.kick?.();
    return value;
  }
}
