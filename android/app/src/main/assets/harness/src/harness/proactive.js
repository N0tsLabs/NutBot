/**
 * 主动交互：在没有用户消息的时候，按策略决定要不要说一句话。
 *
 * 约束（宁可不说，也不要变骚扰）：
 *   - 总开关默认开，可随时关；
 *   - 静默时段（默认 23:00–08:00）；
 *   - 最小间隔、每日上限；
 *   - 用户刚聊过、或正在跑回合时不插话；
 *   - 模型可以返回 SILENCE 表示「这次不说」。
 *
 * 多设备：只有服务器（或集群里 id 最小的在线设备）负责触发，避免三台电脑同时开口。
 */
import { randomId } from '../core/ids.js';
import { isValidTimeZone, zoneDayKey, zoneMinutesOfDay } from '../core/timezone.js';
import { resolveDefaultModel, chatCompletion } from './models.js';

const IDLE_MINUTES = 180;

/** 出现这些词就说明模型在“想”，不是在“说”——直接丢弃。 */
const ANALYSIS_PATTERNS = [
  /\bSILENCE\b/i,
  /\blet me\b/i,
  /\bI (?:should|need|will|can|think|am)\b/i,
  /\bthe (?:user|conversation|context)\b/i,
  /\boutput\b/i,
  /\breason(?:ing)?\b/i,
  /\bactually\b/i,
  /\bmaybe\b/i,
];

/**
 * 解析主动交互的输出：优先 JSON，其次只接受“短、干净、像一句话”的文本。
 * 模型偶尔会把推理过程写出来（英文思考、SILENCE 之类），绝不能当成回复发出去。
 */
export function parseProactiveReply(raw) {
  const text = String(raw || '').trim();
  if (!text) return { speak: false, text: '' };

  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const data = JSON.parse(jsonMatch[0]);
      if (data && data.speak === false) return { speak: false, text: '' };
      if (data && typeof data.text === 'string') return finalizeProactive(data.text);
    } catch {
      /* 不是 JSON，按纯文本处理 */
    }
  }
  return finalizeProactive(text);
}

function finalizeProactive(value) {
  const text = String(value || '')
    .trim()
    .replace(/^["'“”「」]+|["'“”「」]+$/g, '')
    .trim();
  if (!text) return { speak: false, text: '' };
  // 半截 JSON（模型没按格式收尾）绝不能当成人话发出去。
  if (text.startsWith('{') || text.startsWith('[')) return { speak: false, text: '' };
  if (/"speak"|"text"\s*:/.test(text)) return { speak: false, text: '' };
  if (text.length > 120) return { speak: false, text: '' };
  if (text.split(/\n+/).filter(Boolean).length > 3) return { speak: false, text: '' };
  if (ANALYSIS_PATTERNS.some((pattern) => pattern.test(text))) return { speak: false, text: '' };
  return { speak: true, text: text.slice(0, 200) };
}

function minutesOf(clock) {
  const [hour, minute] = String(clock || '00:00').split(':').map(Number);
  return (hour || 0) * 60 + (minute || 0);
}

/** 静默时段按用户时区判断，服务器跑在 UTC 也不会算错。 */
export function inQuietHours(date, quiet, timeZone) {
  const current = isValidTimeZone(timeZone)
    ? zoneMinutesOfDay(date, timeZone)
    : date.getHours() * 60 + date.getMinutes();
  const start = minutesOf(quiet?.start);
  const end = minutesOf(quiet?.end);
  if (start === end) return false;
  return start < end ? current >= start && current < end : current >= start || current < end;
}

function dayKey(date, timeZone) {
  if (isValidTimeZone(timeZone)) return zoneDayKey(date, timeZone);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export class ProactiveService {
  constructor(options) {
    this.core = options.core;
    this.chatFn = options.chatFn || chatCompletion;
    this.now = options.now || (() => new Date());
    this.intervalMs = options.intervalMs || 60_000;
    this.timer = null;
    this.running = false;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick().catch(() => {}), this.intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** 找一个「该不该开口」的答案；测试可以直接调用。 */
  async tick(options = {}) {
    const force = Boolean(options.force);
    const ignoreIdle = Boolean(options.ignoreIdle) || force;
    if (this.running) return null;
    const config = this.core.state.proactive();
    if (!config.enabled && !force) return null;
    if (this.core.mode === 'client') return null;

    const now = this.now();
    const zone = this.core.state?.identity?.().timezone || '';
    if (!force && inQuietHours(now, config.quietHours, zone)) return null;

    const state = this.core.state.get('proactive/state', {}) || {};
    const today = dayKey(now, zone);
    const count = state.day === today ? Number(state.count) || 0 : 0;
    if (!force && count >= (config.maxPerDay || 4)) return null;
    if (!force && state.lastAt) {
      const last = Date.parse(state.lastAt);
      if (Number.isFinite(last) && now.getTime() - last < (config.minIntervalMin || 90) * 60_000) return null;
    }

    // 正在对话/执行时不插话。
    if (this.core.chat?.active) return null;

    const messages = this.core.chat?.messages(20).messages || [];
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    if (!ignoreIdle) {
      const reference = lastUser ? Date.parse(lastUser.at) : 0;
      if (!reference || now.getTime() - reference < IDLE_MINUTES * 60_000) return null;
    }

    // 集群里只让一台设备负责：服务器大脑优先；peer 模式按 id 最小。
    try {
      const cluster = await this.core.cluster();
      const online = (cluster.devices || []).filter((device) => device.online !== false);
      const selfIsServer = online.some((device) => device.id === this.core.deviceId && device.role === 'server');
      if (!selfIsServer && online.length > 1) {
        const owner = online.map((device) => device.id).sort()[0];
        if (owner !== this.core.deviceId) return null;
      }
    } catch {
      /* 集群信息拿不到时按单机处理 */
    }

    this.running = true;
    try {
      const parsed = parseProactiveReply(await this.compose(messages, now));
      if (!parsed.speak) return null;

      const message = {
        id: randomId('msg', 12),
        role: 'assistant',
        kind: 'text',
        text: parsed.text,
        proactive: true,
        at: now.toISOString(),
        deviceId: this.core.deviceId,
      };
      this.core.state.set(`thread/msg/${message.id}`, message);
      this.core.state.set('proactive/state', {
        lastAt: message.at,
        day: today,
        count: count + 1,
      });
      this.core.kick();
      this.core.events.emit('chat.event', { type: 'message', message });
      this.core.events.emit('chat.event', { type: 'run.end', runId: null, ok: true, proactive: true });
      this.core.channels?.notifyPrimary?.(parsed.text, { source: 'proactive' });
      return message;
    } finally {
      this.running = false;
    }
  }

  async compose(messages, now) {
    const { provider, conf, model } = await resolveDefaultModel(this.core);
    const memory = this.core.memory?.prompt?.(1200) || '';
    const transcript = messages
      .slice(-8)
      .map((message) => `${message.role === 'user' ? '用户' : '助手'}：${String(message.text || '').slice(0, 300)}`)
      .join('\n');
    const system = [
      this.core.state.personaPrompt(),
      memory ? `长期记忆：\n${memory}` : '',
      '现在是你主动找用户，不是回复。说一句简短、具体、有价值的话（提醒、跟进、关心都可以）。',
      '只输出一行 JSON：{"speak":true,"text":"要说的那一句话"}；如果此刻没有合适的理由开口，就输出 {"speak":false}。',
      '不要输出推理过程、不要解释、不要英文思考。',
    ]
      .filter(Boolean)
      .join('\n');

    const reply = await this.chatFn({
      provider,
      apiKey: conf.apiKey,
      baseURL: conf.baseURL,
      model,
      system,
      messages: [
        {
          role: 'user',
          content: `现在是 ${now.toLocaleString('zh-CN')}。\n最近的对话：\n${transcript || '（还没有对话）'}\n\n要主动说点什么吗？`,
        },
      ],
      maxTokens: 120,
      temperature: 0.4,
    });
    return String(reply.text || '').trim();
  }
}
