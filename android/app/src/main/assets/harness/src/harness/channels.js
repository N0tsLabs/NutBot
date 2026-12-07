/**
 * 渠道（IM）服务：把外部聊天工具接进同一个助手。
 *
 * 传输分两种：
 *   webhook —— 通用签名回调（给 LangBot / 自建网关 / Zapier 这类用）
 *   koishi  —— 用 Koishi 适配器直连（QQ / OneBot / 飞书 / 企业微信 / Telegram），见 channels-koishi.js
 *
 * 目前实现 webhook 的完整链路；入站消息归一化成一句话，进同一条个人线程，
 * 回复按 runId 收集后原样返回给调用方。IM 里无法点批准，所以需要批准的工具自动拒绝并说明。
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { badRequest, conflict, N0tsError, notFound } from '../core/errors.js';
import { KoishiHost } from './channels-koishi.js';

const TS_WINDOW_MS = 5 * 60 * 1000;
const DEDUPE_MS = 10 * 60 * 1000;
const REPLY_TIMEOUT_MS = 120_000;
const OUTBOUND_DEDUPE_MS = 15_000;

/** 与 LangBot 的 HTTP Bot 相同的签名方案：sha256=HMAC(secret, "{ts}.{body}")。 */
export function signWebhook(secret, timestamp, raw) {
  return `sha256=${createHmac('sha256', String(secret)).update(`${timestamp}.`).update(raw).digest('hex')}`;
}

/** 校验时间窗（±300 秒）与签名；不合法时返回原因，方便日志。 */
export function verifyWebhook(secret, headers = {}, raw = Buffer.alloc(0), now = Date.now()) {
  const timestamp = Number(headers['x-n0ts-timestamp'] || 0);
  const signature = String(headers['x-n0ts-signature'] || '');
  if (!timestamp) return { ok: false, reason: 'missing_timestamp' };
  if (Math.abs(now - timestamp * 1000) > TS_WINDOW_MS) return { ok: false, reason: 'timestamp' };
  const expected = Buffer.from(signWebhook(secret, timestamp, raw));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, reason: 'signature' };
  }
  return { ok: true };
}

/** 从消息链里取出文本（兼容字符串、{text} 单条、以及 message 数组）。 */
export function extractText(payload = {}) {
  if (typeof payload === 'string') return payload.trim();
  if (typeof payload.text === 'string') return payload.text.trim();
  const chain = Array.isArray(payload.message) ? payload.message : [];
  const parts = chain
    .filter((item) => item && (item.type === 'Plain' || item.type === 'text'))
    .map((item) => String(item.text || '').trim())
    .filter(Boolean);
  return parts.join('\n').trim();
}

export class ChannelService {
  /**
   * @param {{ core?: any, logger?: any, outboundDedupeMs?: number }} [options]
   */
  constructor(options = {}) {
    this.core = options.core;
    this.logger = options.logger;
    /**
     * 同一时间只允许一个 IM 回合（ChatService 本身也是单回合）。
     * 必须在 send 之前就登记，否则假模型太快、run.end 可能先于 send 返回。
     * @type {{ parts: string[], notes: string[], resolve: Function, timer: any } | null}
     */
    this.active = null;
    /** 幂等键 -> 过期时间 */
    this.seen = new Map();
    /** 主动推送去重：hash -> 最近发送时间 */
    this.recentOutbound = new Map();
    this.outboundDedupeMs = Number(options.outboundDedupeMs) || OUTBOUND_DEDUPE_MS;
    this.listener = null;
    this.koishi = null;
  }

  start() {
    if (this.listener) return;
    this.listener = (event) => this.onChatEvent(event);
    this.core.events.on('chat.event', this.listener);
    // Koishi 宿主按需启动：没有 koishi 渠道时不会去 require 依赖。
    this.koishi = new KoishiHost({ core: this.core, channels: this, logger: this.logger });
    void this.koishi.start().catch((err) => {
      this.logger?.warn?.('Koishi 渠道启动失败', { error: err.message });
    });
  }

  stop() {
    if (this.listener) {
      this.core.events.off('chat.event', this.listener);
      this.listener = null;
    }
    if (this.active) {
      clearTimeout(this.active.timer);
      this.active.resolve({ ok: false, text: '渠道已停止' });
      this.active = null;
    }
    void this.koishi?.stop?.();
    this.koishi = null;
  }

  channels() {
    return this.core.state?.channels?.() || [];
  }

  /**
   * 这条渠道是不是归本机管。
   * 没绑定设备 = 归大脑设备；绑了 = 只有那台设备连 IM，避免两台电脑同时登同一个账号。
   */
  owns(channel, deviceId = this.core.deviceId) {
    if (!channel) return false;
    if (!channel.deviceId) return this.core.brain === 'local';
    return channel.deviceId === deviceId;
  }

  /** 本机负责的渠道（启动适配器、接 webhook 都只认这些）。 */
  localChannels() {
    return this.channels().filter((channel) => channel.enabled !== false && this.owns(channel));
  }

  channel(name) {
    return this.core.state?.channel?.(name) || null;
  }

  status() {
    return {
      channels: this.channels().map((channel) => ({
        name: channel.name,
        transport: channel.transport,
        platform: channel.platform,
        deviceId: channel.deviceId || '',
        local: this.owns(channel),
        enabled: channel.enabled !== false,
        open: channel.open === true,
        allowCount: (channel.allow || []).length,
        hasSecret: Boolean(channel.secret),
        updatedAt: channel.updatedAt,
      })),
      activeRuns: this.active ? 1 : 0,
      koishi: this.koishi?.status?.() || null,
    };
  }

  /** 当前主要沟通渠道；绑定在别的设备上时本机不推。 */
  primaryChannel() {
    const channel = this.core.state?.primaryChannel?.() || null;
    if (!channel || channel.enabled === false) return null;
    return this.owns(channel) ? channel : null;
  }

  /**
   * 主动出站：任务完成/卡住/主动提醒推到主要渠道。
   * webhook 走 options.outboundUrl；koishi 走 bot.sendMessage(channel.target)。
   */
  async outbound(text, meta = {}) {
    const channel = this.primaryChannel();
    if (!channel) return { ok: false, reason: 'no_primary' };
    const body = String(text || '').slice(0, 4000);
    if (!body) return { ok: false, reason: 'empty' };

    // 同一段话在短时间内重复推送（任务事件抖动/重试）只发一次。
    if (meta.dedupe !== false) {
      const key = String(meta.dedupeKey || createHash('sha1').update(body).digest('hex'));
      const now = Date.now();
      for (const [item, at] of this.recentOutbound) {
        if (now - at > this.outboundDedupeMs) this.recentOutbound.delete(item);
      }
      const last = this.recentOutbound.get(key);
      if (last && now - last < this.outboundDedupeMs) {
        return { ok: true, deduped: true, channel: channel.name, reason: 'duplicate' };
      }
      this.recentOutbound.set(key, now);
    }

    const primary = await this.sendTo(channel, body, meta);
    if (primary.ok) return { ...primary, channel: channel.name };

    // 主渠道失败：按名册顺序尝试其它本机渠道，避免通知彻底丢失。
    const fallbacks = this.localChannels()
      .filter((item) => item.name !== channel.name)
      .slice(0, 3);
    for (const fallback of fallbacks) {
      const result = await this.sendTo(fallback, body, { ...meta, fallbackFrom: channel.name });
      if (result.ok) {
        this.logger?.warn?.('主渠道失败，已回退', { primary: channel.name, fallback: fallback.name });
        this.core.events?.emit?.('chat.event', {
          type: 'channel.fallback',
          primary: channel.name,
          fallback: fallback.name,
          at: Date.now(),
        });
        return {
          ...result,
          channel: fallback.name,
          fallback: true,
          primary: channel.name,
        };
      }
    }
    return {
      ...primary,
      channel: channel.name,
      tried: [channel.name, ...fallbacks.map((item) => item.name)],
    };
  }

  /** 定向推送到某个渠道（测试按钮/指定渠道用），不要求它是主要渠道。 */
  async sendTo(channel, text, meta = {}) {
    if (!channel) return { ok: false, reason: 'no_channel' };
    const body = String(text || '').slice(0, 4000);
    if (!body) return { ok: false, reason: 'empty' };
    let lastError = null;
    let attempts = 0;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      attempts = attempt;
      try {
        const result = channel.transport === 'koishi'
          ? await (this.koishi ? this.koishi.send(channel, body, meta) : Promise.reject(new Error('Koishi 宿主未启动')))
          : await this.sendWebhook(channel, body, meta);
        return { ...result, attempts };
      } catch (err) {
        lastError = err;
        const retryable = !(Number(err?.status) >= 400 && Number(err?.status) < 500);
        if (!retryable || attempt >= 3) break;
        await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
      }
    }
    const reason = lastError?.message || '推送失败';
    this.logger?.warn?.('渠道推送失败', { channel: channel.name, error: reason, attempts });
    this.core.events?.emit?.('chat.event', {
      type: 'channel.push_failed',
      channel: channel.name,
      error: reason,
      attempts,
      at: Date.now(),
    });
    return { ok: false, reason, attempts };
  }

  /** 通用 webhook 出站：和入站用同一套 HMAC 签名，接收方可验签。 */
  async sendWebhook(channel, text, meta = {}) {
    const url = String(channel.options?.outboundUrl || channel.target || '').trim();
    if (!url) throw new Error('webhook 渠道没有配置 outboundUrl');
    const raw = JSON.stringify({ text, source: 'n0ts', ...meta, at: new Date().toISOString() });
    const timestamp = Math.floor(Date.now() / 1000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    timer.unref?.();
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-n0ts-timestamp': String(timestamp),
          'x-n0ts-signature': signWebhook(channel.secret, timestamp, Buffer.from(raw)),
        },
        body: raw,
        signal: controller.signal,
      });
      if (!response.ok) {
        const error = Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
        throw error;
      }
      return { ok: true, channel: channel.name, status: response.status };
    } finally {
      clearTimeout(timer);
    }
  }

  notifyPrimary(text, meta = {}) {
    void this.outbound(text, { source: 'task', ...meta });
  }

  /** 入站：验签 → 解析 → 白名单 → 交给大脑 → 等待回复。 */
  async inbound(name, { headers = {}, raw = Buffer.alloc(0) } = {}) {
    const channel = this.channel(name);
    if (!channel || channel.enabled === false) throw notFound(`渠道不存在或已停用：${name}`);
    if (!this.owns(channel)) {
      throw new N0tsError('这个渠道绑定在另一台设备上', { code: 'channel_other_device', status: 409 });
    }
    if (channel.transport !== 'webhook') throw badRequest('这个渠道不是 webhook 类型');

    const verified = verifyWebhook(channel.secret, headers, raw);
    if (!verified.ok) {
      throw new N0tsError(`渠道签名校验失败（${verified.reason}）`, { code: 'channel_signature', status: 401 });
    }

    let payload;
    try {
      payload = JSON.parse(raw.toString('utf8') || '{}');
    } catch {
      throw badRequest('请求体不是合法 JSON');
    }

    const senderId = String(payload.sender?.id || payload.user_id || payload.from || '').trim();
    if (!senderId) throw badRequest('缺少 sender.id');
    const senderName = String(payload.sender?.name || payload.sender?.nickname || senderId).slice(0, 80);
    const sessionId = String(payload.session_id || payload.chat_id || senderId).slice(0, 120);

    const idempotency = String(headers['x-n0ts-idempotency-key'] || '').trim()
      || createHash('sha256').update(raw).digest('hex').slice(0, 32);
    if (this.seen.has(idempotency)) return { ok: true, duplicate: true, sessionId };
    this.seen.set(idempotency, Date.now() + DEDUPE_MS);
    if (this.seen.size > 500) {
      const now = Date.now();
      for (const [key, expires] of this.seen) if (expires < now) this.seen.delete(key);
    }

    const allowed = channel.open === true || (channel.allow || []).includes(senderId);
    if (!allowed) {
      throw new N0tsError('这个发送者不在渠道白名单里', { code: 'channel_denied', status: 403 });
    }

    const text = extractText(payload);
    if (!text) throw badRequest('消息里没有文本');
    this.core.events?.emit?.('webhook.received', {
      type: 'webhook.received',
      channel: name,
      senderId,
      senderName,
      sessionId,
      text,
    });

    const reply = await this.dispatch({ channel: name, senderId, senderName, sessionId, text });
    return { ok: true, sessionId, ...reply };
  }

  /** 真正跑一轮：发进对话线程，等 run.end，把助手回复拼起来。 */
  async dispatch({ channel, senderId, senderName, sessionId, text }) {
    if (this.active || this.core.chat?.active) throw conflict('助手正在处理另一条消息，请稍后再发');

    // 先登记再 send：模型可能快到来不及在 send 返回后注册监听。
    const response = new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.active = null;
        resolve({ ok: false, timedOut: true, text: '处理超时，请稍后再试' });
      }, REPLY_TIMEOUT_MS);
      timer.unref?.();
      this.active = { parts: [], notes: [], resolve, timer };
    });

    let runId = '';
    try {
      if (this.core.mode === 'client') {
        // 渠道绑在客户端设备：回合转发给服务器（大脑），回复靠 /link 推回来的事件。
        const sent = await this.core.rpc(this.core.settings.serverId, 'POST', '/api/chat/messages', { text });
        runId = sent?.runId || '';
      } else {
        const sent = await this.core.chat.send({ text });
        runId = sent.runId;
      }
    } catch (err) {
      if (this.active) {
        clearTimeout(this.active.timer);
        this.active = null;
      }
      throw err;
    }

    const result = await response;

    try {
      this.core.audit?.append?.({
        actor: `channel:${channel}`,
        action: 'channel.message',
        target: sessionId,
        ok: result.ok,
        detail: { sender: senderId, name: senderName },
      });
    } catch {
      /* 审计失败不影响回复 */
    }
    return { runId, ...result };
  }

  async restartKoishi() {
    await this.koishi?.stop?.();
    this.koishi = new KoishiHost({ core: this.core, channels: this, logger: this.logger });
    try {
      await this.koishi.start();
    } catch (err) {
      this.logger?.warn?.('Koishi 重启失败', { error: err.message });
    }
    return this.koishi.status?.() || null;
  }

  onChatEvent(event) {
    if (!event || typeof event !== 'object') return;
    const active = this.active;
    if (!active) return;

    if (event.type === 'message' && event.message?.role === 'assistant' && event.message.kind === 'text') {
      active.parts.push(event.message.text);
      return;
    }

    if (event.type === 'approval') {
      // IM 里没有批准按钮：明确告诉用户，并拒绝这次操作，避免卡住。
      active.notes.push(`（需要你批准「${event.tool}」，请到电脑上确认）`);
      if (this.core.mode === 'client') {
        void this.core
          .rpc(this.core.settings.serverId, 'POST', '/api/chat/approve', { id: event.id, approve: false })
          .catch(() => {});
      } else {
        try {
          this.core.chat.approve(event.id, false);
        } catch {
          /* 已失效 */
        }
      }
      return;
    }

    if (event.type === 'run.end') {
      clearTimeout(active.timer);
      this.active = null;
      const text = [...active.parts, ...active.notes].filter(Boolean).join('\n\n');
      active.resolve({ ok: event.ok !== false, text });
    }
  }
}
