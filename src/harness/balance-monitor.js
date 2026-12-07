/**
 * 余额监控：只负责“快用完了”的判断和提醒，不参与余额查询本身的展示。
 *
 * 触发方式有两种：
 *   - 每 5 分钟主动查一次（即使界面没打开）；
 *   - 界面刷新余额后顺手检查一次（复用同一份缓存，不重复打供应商接口）。
 *
 * 提醒内容会作为一条 assistant 消息写进主会话，同时发 balance.alert 事件给界面弹系统通知。
 */
import { randomId } from '../core/ids.js';
import { collectBalances } from './balance.js';
import { inQuietHours } from './proactive.js';

const WARNING_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const CRITICAL_COOLDOWN_MS = 12 * 60 * 60 * 1000;
/** 同一个供应商 30 分钟内不连续升级提醒，避免“8%”和“用完了”两条紧挨着弹。 */
const MIN_ALERT_INTERVAL_MS = 30 * 60 * 1000;

/**
 * 判断单个供应商是否“快没了”。
 * @returns {{level:'warning'|'critical', text:string}|null}
 */
export function lowBalanceAlert(provider, config = {}) {
  if (!provider || provider.status === 'error' || provider.status === 'unsupported') return null;
  const minCny = Math.max(0, Number(config.minBalanceCny ?? 10) || 0);
  const minUsd = Math.max(0, Number(config.minBalanceUsd ?? 3) || 0);
  const minQuota = Math.max(1, Math.min(100, Number(config.minQuotaPercent ?? 15) || 15));
  if (provider.kind === 'balance') {
    const value = Number(provider.balance);
    if (!Number.isFinite(value)) return null;
    const symbol = provider.currency === 'CNY' ? '¥' : '$';
    const threshold = provider.currency === 'CNY' ? minCny : minUsd;
    if (provider.available === false || value <= 0) {
      return {
        level: 'critical',
        text: `${provider.name} 余额 ${symbol}${value.toFixed(2)}，已经不够用了，建议马上充值。`,
      };
    }
    if (value <= threshold) {
      return {
        level: 'warning',
        text: `${provider.name} 余额只剩 ${symbol}${value.toFixed(2)}（提醒下限 ${symbol}${threshold.toFixed(2)}），建议尽快充值。`,
      };
    }
    return null;
  }
  if (provider.kind === 'quota') {
    const windows = Array.isArray(provider.windows) ? provider.windows : [];
    const blocked = windows.find((window) => window.status === 'rate-limited');
    if (blocked) {
      return {
        level: 'critical',
        text: `${provider.name} 的${blocked.label}额度已经用完，新的请求会被限流。`,
      };
    }
    const low = windows
      .filter((window) => Number(window.remainingPercent) <= minQuota)
      .sort((left, right) => left.remainingPercent - right.remainingPercent)[0];
    if (low) {
      return {
        level: 'warning',
        text: `${provider.name} 的${low.label}额度只剩 ${low.remainingPercent}%（提醒下限 ${minQuota}%），注意别做到一半被限流。`,
      };
    }
  }
  return null;
}

export class BalanceMonitor {
  constructor(options) {
    this.core = options.core;
    this.intervalMs = options.intervalMs || 5 * 60 * 1000;
    this.timer = null;
    this.startTimer = null;
    this.running = false;
  }

  start() {
    if (this.timer) return;
    // 启动后先等一分钟，避免刚开机就弹提醒。
    this.startTimer = setTimeout(() => this.tick().catch(() => {}), 60_000);
    this.startTimer.unref?.();
    this.timer = setInterval(() => this.tick().catch(() => {}), this.intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.startTimer) clearTimeout(this.startTimer);
    this.timer = null;
    this.startTimer = null;
  }

  enabled() {
    if (this.core.mode === 'client') return false;
    if (this.core.state.get('config/balanceNotify', true) === false) return false;
    return this.core.state.balanceConfig?.().enabled !== false;
  }

  quietNow() {
    try {
      const config = this.core.state.proactive();
      const zone = this.core.state.identity?.().timezone || '';
      return inQuietHours(new Date(), config?.quietHours, zone);
    } catch {
      return false;
    }
  }

  configuredProviders() {
    const config = this.core.state.models();
    return Object.entries(config.providers || {})
      .filter(([, conf]) => Boolean(conf?.apiKey))
      .map(([id, conf]) => ({
        id,
        name: id,
        baseURL: conf.baseURL || '',
        apiKey: conf.apiKey,
        modelCount: 0,
        isDefault: config.default?.provider === id,
      }));
  }

  async tick() {
    if (!this.enabled() || this.quietNow() || this.running) return null;
    this.running = true;
    try {
      const providers = this.configuredProviders();
      if (!providers.length) return null;
      const result = await collectBalances(providers, { defaultModel: this.core.state.models().default?.model || '' });
      return this.inspect(result.providers);
    } finally {
      this.running = false;
    }
  }

  /**
   * 用已经查到的余额做判断；界面每次刷新都会调一次，所以不需要重复请求供应商。
   * @param {Array<any>} providers
   */
  async inspect(providers) {
    if (!this.enabled() || this.quietNow()) return [];
    const list = Array.isArray(providers) ? providers : [];
    const state = this.core.state.get('balance/alertState', {}) || {};
    const next = { ...state };
    const config = this.core.state.balanceConfig?.() || {};
    const alerts = [];
    for (const provider of list) {
      const key = `${provider.id}:${provider.kind}`;
      const alert = lowBalanceAlert(provider, config);
      if (!alert) {
        delete next[key];
        continue;
      }
      const previous = state[key];
      const cooldown = alert.level === 'critical' ? CRITICAL_COOLDOWN_MS : WARNING_COOLDOWN_MS;
      const age = previous ? Date.now() - Date.parse(previous.at || 0) : Infinity;
      if (previous && previous.level === 'critical' && alert.level === 'critical') continue;
      if (previous && age < MIN_ALERT_INTERVAL_MS) continue;
      if (previous && previous.level === alert.level && age < cooldown) continue;
      next[key] = { level: alert.level, at: new Date().toISOString(), text: alert.text };
      alerts.push({ provider, ...alert });
    }
    if (JSON.stringify(next) !== JSON.stringify(state)) {
      this.core.state.set('balance/alertState', next);
    }
    if (!alerts.length) return [];
    for (const alert of alerts) this.emit(alert.provider, alert.text);
    return alerts;
  }

  emit(provider, text) {
    const message = {
      id: randomId('msg', 12),
      role: 'assistant',
      kind: 'text',
      text: `额度提醒：${text}`,
      proactive: true,
      balanceAlert: true,
      at: new Date().toISOString(),
      deviceId: this.core.deviceId,
    };
    // 主会话正在跑的时候不插消息，只发系统通知，避免打断正在生成的内容。
    if (!this.core.chat?.active) {
      this.core.chat?.append?.(message);
      this.core.events.emit('chat.event', { type: 'message', message });
    }
    this.core.events.emit('chat.event', {
      type: 'balance.alert',
      provider: {
        id: provider.id,
        name: provider.name,
        kind: provider.kind,
        status: provider.status,
        balance: provider.balance,
        currency: provider.currency,
        windows: provider.windows,
      },
      text: `额度提醒：${text}`,
      messageId: this.core.chat?.active ? '' : message.id,
    });
  }
}
