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
只输出一个 JSON 对象，格式：{"facts":["..."]}
规则：
- 只记用户明确说出的长期事实、偏好、称呼、设备/项目、承诺；
- 不记一次性任务、临时状态、助手的推测；
- 每条不超过 40 个汉字，用第三人称陈述（例如「用户喜欢简洁的回答」）；
- 最多 5 条；没有就输出 {"facts":[]}。`;

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s，。！？、,.!?;；:："'“”‘’（）()]/g, '');
}

function parseFacts(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  try {
    const data = JSON.parse(raw.slice(start, end + 1));
    return (Array.isArray(data?.facts) ? data.facts : [])
      .map((item) => String(item || '').trim())
      .filter((item) => item.length >= 2 && item.length <= 120)
      .slice(0, 5);
  } catch {
    return [];
  }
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
      maxTokens: 300,
      temperature: 0,
    });

    const facts = parseFacts(reply.text);
    if (!facts.length) return [];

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
    if (saved.length) this.core.kick();
    return saved;
  }
}
