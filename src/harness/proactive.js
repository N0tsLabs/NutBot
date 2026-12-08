/**
 * 简报与复盘：只在固定时间、或有明确事件时主动说话。
 *
 * 不再每两小时随机找用户聊天。随机、频繁的主动消息会让人觉得很怪，
 * 真正有价值的是：
 *   - 早晨简报：今天要做什么、有什么等你决定；
 *   - 每日复盘：今天完成了什么、记住了什么、明天要注意什么；
 *   - 每周复盘：这一周的进展、偏好变化和下周建议；
 *   - 事件通知：任务失败、审批等待、设备离线、定时失败等。
 *
 * 多设备：只有服务器（或集群里 id 最小的在线设备）负责生成，避免重复。
 */
import { randomId } from '../core/ids.js';
import { isValidTimeZone, zoneDayKey, zoneMinutesOfDay } from '../core/timezone.js';
import { resolveDefaultModel, chatCompletion } from './models.js';
import { briefSystemPrompt } from './prompts.js';

export const BRIEF_KINDS = ['morning', 'daily', 'weekly'];

export const BRIEF_LABELS = {
  morning: '早晨简报',
  daily: '每日复盘',
  weekly: '每周复盘',
};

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

function startOfDay(date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function startOfWeek(date) {
  const next = startOfDay(date);
  const day = next.getDay();
  next.setDate(next.getDate() - (day === 0 ? 6 : day - 1));
  return next;
}

function short(text, max = 80) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export class ProactiveService {
  constructor(options) {
    this.core = options.core;
    this.chatFn = options.chatFn || chatCompletion;
    this.now = options.now || (() => new Date());
    this.running = false;
  }

  /** 兼容旧生命周期：现在没有常驻定时器。 */
  start() {}
  stop() {}

  /** 兼容旧接口：没有明确 kind 时不再随机说话。 */
  async tick(options = {}) {
    const kind = BRIEF_KINDS.includes(options.kind) ? options.kind : '';
    if (!kind) return null;
    return this.runBrief(kind, options);
  }

  /**
   * 生成一份简报/复盘。
   * @param {'morning'|'daily'|'weekly'} kind
   * @param {{ force?: boolean, now?: Date }} [options]
   */
  async runBrief(kind, options = {}) {
    const type = BRIEF_KINDS.includes(kind) ? kind : 'daily';
    if (this.running) return null;
    if (this.core.mode === 'client') return null;
    const config = this.core.state.briefs();
    if (!options.force && (!config.enabled || config[type]?.enabled === false)) return null;

    const now = options.now || this.now();
    const zone = this.core.state?.identity?.().timezone || '';
    const today = dayKey(now, zone);
    const lastKey = `brief/state/${type}`;
    const state = this.core.state.get(lastKey, {}) || {};
    if (!options.force && state.day === today && type !== 'weekly') return null;
    if (!options.force && type === 'weekly' && state.week === this.weekKey(now, zone)) return null;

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
      const context = await this.collectContext(type, now);
      const composed = await this.compose(type, context, now).catch((err) => {
        this.core.logger?.warn?.('简报生成失败，使用本地摘要', { error: err.message });
        return '';
      });
      const fallback = this.renderFallback(type, context, now);
      let text = String(composed || '').trim();
      if (type === 'morning') {
        const parsed = parseProactiveReply(text || fallback);
        if (!parsed.speak) {
          // 早晨没有值得说的事就保持安静，但仍然记录今天已经检查过。
          this.core.state.set(lastKey, { day: today, week: this.weekKey(now, zone), at: now.toISOString(), silent: true });
          return null;
        }
        text = parsed.text;
      } else if (!text || /^SILENCE$/i.test(text) || ANALYSIS_PATTERNS.some((pattern) => pattern.test(text))) {
        text = fallback;
      }
      if (!text) return null;
      if (text.length > 6000) text = `${text.slice(0, 6000)}…`;

      const message = {
        id: randomId('msg', 12),
        role: 'assistant',
        kind: 'brief',
        brief: true,
        briefKind: type,
        briefLabel: BRIEF_LABELS[type],
        text,
        proactive: true,
        at: now.toISOString(),
        deviceId: this.core.deviceId,
      };
      this.core.chat?.append?.(message);
      this.core.kick?.();
      this.core.events.emit('chat.event', { type: 'message', message });
      this.core.events.emit('chat.event', { type: 'run.end', runId: null, ok: true, proactive: true, brief: type });
      this.core.channels?.notifyPrimary?.(`${BRIEF_LABELS[type]}：\n${text}`, { source: 'brief', briefKind: type });
      this.core.state.set(lastKey, {
        day: today,
        week: this.weekKey(now, zone),
        at: now.toISOString(),
        messageId: message.id,
      });
      return message;
    } finally {
      this.running = false;
    }
  }

  weekKey(date, timeZone) {
    const monday = startOfWeek(date);
    return `${dayKey(monday, timeZone)}-${dayKey(new Date(monday.getTime() + 6 * 86400000), timeZone)}`;
  }

  async collectContext(kind, now) {
    const since = kind === 'weekly'
      ? startOfWeek(now)
      : kind === 'daily'
        ? startOfDay(now)
        : new Date(now.getTime() - 24 * 3600 * 1000);
    const sessions = this.core.sessions?.list?.()?.tasks || [];
    const relevant = sessions.filter((session) => {
      const at = Date.parse(session.updatedAt || session.createdAt || '');
      return Number.isFinite(at) && at >= since.getTime();
    });
    const done = relevant.filter((session) => session.status === 'done');
    const failed = relevant.filter((session) => ['blocked', 'cancelled', 'failed'].includes(session.status));
    const waiting = relevant.filter((session) => ['waiting', 'review'].includes(session.status));
    const running = relevant.filter((session) => ['running', 'idle'].includes(session.status));

    const approvals = (this.core.sessions?.listApprovals?.() || []).slice(0, 20);
    const facts = (this.core.memory?.list?.({ prefix: 'fact/', limit: 200 }) || [])
      .filter((entry) => {
        const at = Date.parse(entry.updatedAt || '');
        return Number.isFinite(at) && at >= since.getTime();
      })
      .map((entry) => ({
        key: entry.key,
        text: typeof entry.value === 'string' ? entry.value : (entry.value?.text || entry.value?.value || ''),
        at: entry.updatedAt,
      }))
      .filter((item) => item.text)
      .slice(0, 20);

    const schedules = (this.core.scheduler?.list?.() || [])
      .filter((schedule) => schedule.enabled && schedule.executor !== 'proactive')
      .sort((left, right) => String(left.nextRunAt || '').localeCompare(String(right.nextRunAt || '')))
      .slice(0, 8)
      .map((schedule) => ({
        name: schedule.name,
        at: schedule.nextRunAt,
        human: schedule.human,
        deviceId: schedule.deviceId,
      }));

    const devices = (this.core.peers?.peers?.() || []).map((device) => ({
      id: device.id,
      name: device.name,
      platform: device.platform,
      online: device.online !== false,
      self: device.id === this.core.deviceId,
    }));

    return {
      kind,
      now,
      since,
      done,
      failed,
      waiting,
      running,
      approvals,
      facts,
      schedules,
      devices,
      stats: this.core.tasks?.stats?.() || null,
      identity: this.core.state?.identity?.() || {},
      displayName: this.core.state?.displayName?.() || '坚果',
    };
  }

  fallbackLines(kind, context) {
    const lines = [];
    if (kind === 'morning') {
      if (context.approvals.length) lines.push(`有 ${context.approvals.length} 项操作等你批准。`);
      if (context.waiting.length) lines.push(`${context.waiting.length} 个任务等你验收或决定。`);
      const next = context.schedules.slice(0, 3);
      if (next.length) {
        lines.push(`接下来：${next.map((item) => `${item.name}${item.at ? `（${formatTime(item.at)}）` : ''}`).join('、')}。`);
      }
      if (!lines.length) return '';
      return `早上好。${lines.join('')}`;
    }
    const label = kind === 'weekly' ? '这一周' : '今天';
    const next = context.schedules.slice(0, 3);
    const hasActivity = context.done.length || context.failed.length || context.waiting.length
      || context.approvals.length || context.facts.length;
    if (!hasActivity) {
      const empty = kind === 'weekly' ? '这一周没有需要复盘的事。' : '今天没有需要复盘的事。';
      if (!next.length) return empty;
      return `${empty}\n${kind === 'weekly' ? '下周' : '接下来'}：${next.map((item) => `${item.name}（${formatTime(item.at)}）`).join('、')}。`;
    }
    lines.push(`${label}完成了 ${context.done.length} 个任务。`);
    if (context.failed.length) lines.push(`${context.failed.length} 个任务卡住或失败：${context.failed.slice(0, 3).map((item) => short(item.title, 30)).join('、')}。`);
    if (context.waiting.length) lines.push(`${context.waiting.length} 个任务等你验收或决定。`);
    if (context.approvals.length) lines.push(`还有 ${context.approvals.length} 项操作等你批准。`);
    if (context.facts.length) {
      lines.push(`我记住了 ${context.facts.length} 条新信息：${context.facts.slice(0, 5).map((item) => short(item.text, 40)).join('；')}。`);
    } else {
      lines.push(kind === 'weekly' ? '这一周没有新的长期记忆。' : '今天没有新的长期记忆。');
    }
    if (kind === 'weekly') {
      const next = context.schedules.slice(0, 3);
      if (next.length) lines.push(`下周会继续：${next.map((item) => item.name).join('、')}。`);
    } else {
      const next = context.schedules.slice(0, 3);
      if (next.length) lines.push(`明天/接下来：${next.map((item) => `${item.name}（${formatTime(item.at)}）`).join('、')}。`);
    }
    return lines.join('\n');
  }

  renderFallback(kind, context, _now) {
    return this.fallbackLines(kind, context);
  }

  async compose(kind, context, now) {
    // 没配置模型时直接用本地摘要，保证默认复盘一定能跑。
    let resolved;
    try {
      resolved = await resolveDefaultModel(this.core);
    } catch {
      return '';
    }
    const { provider, conf, model } = resolved;
    if (!provider || !conf?.apiKey) return '';
    const memory = this.core.memory?.prompt?.(1600) || '';
    const facts = context.facts.map((item) => `- ${item.text}`).join('\n') || '（无）';
    const tasks = [...context.done, ...context.failed, ...context.waiting]
      .slice(0, 16)
      .map((item) => `- [${item.status}] ${item.title}${item.lastLine ? `：${short(item.lastLine, 80)}` : ''}`)
      .join('\n') || '（无）';
    const approvals = context.approvals
      .slice(0, 10)
      .map((item) => `- ${item.tool}（${item.title || item.sessionId}）`)
      .join('\n') || '（无）';
    const schedules = context.schedules
      .slice(0, 10)
      .map((item) => `- ${item.name}${item.at ? `：${formatTime(item.at)}` : ''}`)
      .join('\n') || '（无）';

    const label = BRIEF_LABELS[kind];
    const system = briefSystemPrompt({
      kind,
      persona: this.core.state.personaPrompt(),
      memory,
      label,
    });

    const user = [
      `现在是 ${now.toLocaleString('zh-CN')}。`,
      `用户：${context.identity.userName || '未填写'}。`,
      `今日完成任务：\n${tasks}`,
      `等待批准：\n${approvals}`,
      `最近记住的事实：\n${facts}`,
      `接下来的定时任务/提醒：\n${schedules}`,
      `设备：${context.devices.map((device) => `${device.name}${device.online ? '' : '（离线）'}`).join('、') || '本机'}`,
    ].join('\n\n');

    const reply = await this.chatFn({
      provider,
      apiKey: conf.apiKey,
      baseURL: conf.baseURL,
      model,
      system,
      messages: [{ role: 'user', content: user }],
      maxTokens: kind === 'weekly' ? 700 : 450,
      temperature: 0.3,
    });
    const text = String(reply.text || '').trim();
    // 早晨简报交给 parseProactiveReply 处理；其它类型去掉代码围栏。
    return kind === 'morning' ? text : text.replace(/^```(?:markdown)?\s*/i, '').replace(/```\s*$/i, '').trim();
  }
}
