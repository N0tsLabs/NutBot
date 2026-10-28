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
import { resolveDefaultModel, chatCompletion } from './models.js';

const IDLE_MINUTES = 180;

function minutesOf(clock) {
  const [hour, minute] = String(clock || '00:00').split(':').map(Number);
  return (hour || 0) * 60 + (minute || 0);
}

function inQuietHours(date, quiet) {
  const current = date.getHours() * 60 + date.getMinutes();
  const start = minutesOf(quiet?.start);
  const end = minutesOf(quiet?.end);
  if (start === end) return false;
  return start < end ? current >= start && current < end : current >= start || current < end;
}

function dayKey(date) {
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
    if (!force && inQuietHours(now, config.quietHours)) return null;

    const state = this.core.state.get('proactive/state', {}) || {};
    const today = dayKey(now);
    const count = state.day === today ? Number(state.count) || 0 : 0;
    if (!force && count >= (config.maxPerDay || 4)) return null;
    if (!force && state.lastAt) {
      const last = Date.parse(state.lastAt);
      if (Number.isFinite(last) && now.getTime() - last < (config.minIntervalMin || 90) * 60_000) return null;
    }

    // 正在对话/执行时不插话。
    if (this.core.chat?.active) return null;

    const messages = this.core.chat?.messages(20) || [];
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    if (!ignoreIdle) {
      const reference = lastUser ? Date.parse(lastUser.at) : 0;
      if (!reference || now.getTime() - reference < IDLE_MINUTES * 60_000) return null;
    }

    // 集群里只让一台设备负责。
    try {
      const cluster = await this.core.cluster();
      const online = (cluster.devices || []).filter((device) => device.online !== false);
      if (online.length > 1) {
        const owner = online.map((device) => device.id).sort()[0];
        if (owner !== this.core.deviceId) return null;
      }
    } catch {
      /* 集群信息拿不到时按单机处理 */
    }

    this.running = true;
    try {
      const text = await this.compose(messages, now);
      if (!text || /^SILENCE$/i.test(text.trim())) return null;

      const message = {
        id: randomId('msg', 12),
        role: 'assistant',
        kind: 'text',
        text: text.trim().slice(0, 400),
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
      '如果此刻没有合适的理由开口，只输出 SILENCE。不要寒暄式废话。',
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
      maxTokens: 200,
      temperature: 0.4,
    });
    return String(reply.text || '').trim();
  }
}
