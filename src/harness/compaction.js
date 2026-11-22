/**
 * 会话压缩：长对话接近上下文上限时，把较早的历史换成一条摘要。
 *
 * 参考 DSH 的 compaction：不是丢掉历史，而是让模型写一段摘要，
 * 之后每轮都带着这段摘要 + 最近若干条原文继续。
 *
 * 存储：state 里一条 `chat/summary`：
 *   { text, upToId, at, covered }
 *   upToId 是「已经压缩到哪条消息」，之后的原文照旧带上。
 */
import { N0tsError } from '../core/errors.js';

export const SUMMARY_KEY = 'chat/summary';

/** 每个会话独立摘要；主会话沿用旧 key，升级不丢历史摘要。 */
export function summaryKeyFor(sessionId = 'main') {
  return sessionId === 'main' ? SUMMARY_KEY : `chat/summary/${sessionId}`;
}

/** 粗略估算 token：中文约 1 字 1 token，英文约 4 字符 1 token。 */
export function estimateTokens(text) {
  const value = String(text || '');
  if (!value) return 0;
  let cjk = 0;
  let other = 0;
  for (const char of value) {
    if (/[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/.test(char)) cjk += 1;
    else other += 1;
  }
  return cjk + Math.ceil(other / 4);
}

export function estimateMessages(messages) {
  return (messages || []).reduce((sum, message) => sum + estimateTokens(message.content || message.text || ''), 0);
}

/** 默认阈值：历史超过这个 token 数就压缩。 */
export const DEFAULT_COMPACT_THRESHOLD = 6000;
/** 压缩后保留最近这么多条原文。 */
export const DEFAULT_KEEP_RECENT = 8;

const SUMMARY_PROMPT = [
  '你在压缩一段对话历史。把下面的对话写成一段供自己后续参考的摘要。',
  '要求：',
  '1. 保留事实、决定、用户的偏好与约束、还没做完的事和已知的坑；',
  '2. 去掉寒暄、重复和已经失效的中间过程；',
  '3. 用第三人称、紧凑的条目式中文，最多 500 字；',
  '4. 只输出摘要正文，不要解释你在做什么。',
].join('\n');

/**
 * 从后往前挑出「这一轮要原文发给模型」的窗口。
 * 只要窗口装不下，多出来的部分就必须先压缩——所以上下文永远不会超。
 */
export function selectWindow(messages, budget, maxCount = 40) {
  const list = messages || [];
  let used = 0;
  let index = list.length;
  while (index > 0) {
    const text = String(list[index - 1].content || list[index - 1].text || '');
    const tokens = estimateTokens(text);
    // 至少保留最后一条，否则会卡死。
    if (index < list.length && used + tokens > budget) break;
    used += tokens;
    index -= 1;
    if (list.length - index >= maxCount) break;
  }
  return { kept: list.slice(index), dropped: list.slice(0, index), used };
}

/**
 * 决定是否需要压缩，并生成新摘要。
 * @returns {Promise<{ summary: object|null, reason: string }>}
 */
export async function maybeCompact({ core, chatFn, provider, apiKey, baseURL, model, messages, threshold = DEFAULT_COMPACT_THRESHOLD, keepRecent = DEFAULT_KEEP_RECENT, force = false, summaryKey = SUMMARY_KEY }) {
  const all = (messages || []).filter((message) => message.role === 'user' || message.role === 'assistant');
  const existing = core.state.get(summaryKey, null);
  const pending = existing?.upToId
    ? all.slice(Math.max(0, all.findIndex((message) => message.id === existing.upToId) + 1))
    : all;
  const source = pending.length ? pending : all;

  // 预算里要先扣掉摘要本身占的 token。
  const summaryTokens = estimateTokens(existing?.text || '');
  const window = selectWindow(source, Math.max(500, threshold - summaryTokens), keepRecent);
  if (!force && !window.dropped.length) return { summary: null, reason: 'fits' };
  if (!force && window.dropped.length < 2) return { summary: null, reason: 'too-few' };
  if (!window.dropped.length) return { summary: null, reason: 'too-few' };

  const older = window.dropped;
  const transcript = older
    .map((message) => `${message.role === 'user' ? '用户' : '助手'}：${String(message.content || message.text || '').slice(0, 800)}`)
    .join('\n');
  const previous = existing?.text ? `已有摘要（可以合并进去）：\n${existing.text}\n\n` : '';

  let text = '';
  try {
    const reply = await chatFn({
      provider,
      apiKey,
      baseURL,
      model,
      system: SUMMARY_PROMPT,
      messages: [{ role: 'user', content: `${previous}要压缩的对话：\n${transcript}` }],
      maxTokens: 700,
      temperature: 0.2,
    });
    text = String(reply.text || '').trim();
  } catch (err) {
    throw new N0tsError(`压缩失败：${err.message}`, { code: 'compaction_failed' });
  }
  if (!text) return { summary: null, reason: 'empty' };

  const summary = {
    text: text.slice(0, 4000),
    // 记「压缩到哪条为止」，之后从它的下一条开始取原文。
    upToId: older.at(-1)?.id || '',
    at: new Date().toISOString(),
    covered: older.length,
  };
  // 压缩结果只写一次状态，不污染消息流。
  core.state.set(summaryKey, summary);
  return { summary, reason: 'compacted' };
}

/** 把摘要拼成一条给模型看的消息。 */
export function summaryMessage(summary) {
  if (!summary?.text) return null;
  return {
    role: 'user',
    content: `[之前对话的摘要]\n${summary.text}`,
  };
}
