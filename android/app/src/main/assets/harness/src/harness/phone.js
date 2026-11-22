/**
 * 手机桥：安卓端用无障碍树/截图理解界面，执行点击、输入、滑动等动作。
 *
 * 分工：
 *   - 手机端（APK）负责「看」和「做」：读元素树、截图、注入手势；
 *   - 这里负责「排队、认领、等结果」，并把它暴露成助理可调用的工具。
 *
 * 传输用 HTTP 长轮询而不是 WebSocket：手机在后台被系统冻结时，
 * 长轮询断开重连的成本更低，也更容易在 Android 上稳定保活。
 */
import { randomId } from '../core/ids.js';
import { N0tsError } from '../core/errors.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const PHONE_PREFIX = 'phone/';
const PAIR_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_WAIT_MS = 25_000;

/** 二维码/深链：手机扫到直接打开 App 并带上服务器地址与配对码。 */
export function pairDeepLink(code, server) {
  const params = new URLSearchParams({ code: String(code) });
  if (server) params.set('server', String(server));
  return `nutbot://pair?${params.toString()}`;
}

export const PHONE_ACTIONS = [
  'tree', 'screenshot', 'click', 'longpress', 'swipe',
  'text', 'key', 'launch', 'current',
];

export class PhoneBridge {
  constructor(options) {
    this.core = options.core;
    this.logger = options.logger || null;
    /** 可选：用 adb 直接驱动一台真机（没装 APK 时也能用）。 */
    this.adb = options.adb || null;
    this.adbSnapshot = null;
    /** phoneId -> { id, name, model, token, capabilities, lastSeen } */
    this.phones = new Map();
    /** phoneId -> 命令队列 */
    this.queues = new Map();
    /** phoneId -> 正在等待命令的 poll 回调 */
    this.waiters = new Map();
    /** cmdId -> { resolve, timer, phoneId } */
    this.pending = new Map();
    this.pairing = null;
    this.load();
  }

  load() {
    const entries = this.core.state?.memory?.list?.({ prefix: PHONE_PREFIX, limit: 50 }) || [];
    for (const entry of entries) {
      const phone = entry.value;
      if (phone?.id && phone?.token) this.phones.set(phone.id, phone);
    }
  }

  save(phone) {
    this.core.state.set(`${PHONE_PREFIX}${phone.id}`, phone);
    this.core.kick?.();
  }

  /** 电脑端生成配对码，手机端拿它换长期令牌。 */
  startPairing(options = {}) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    this.pairing = { code, expiresAt: Date.now() + PAIR_TTL_MS };
    const server = String(options.server || '').replace(/\/+$/, '');
    // 二维码用自定义 scheme：手机相机扫到会直接打开 NutBot，而不是浏览器。
    const url = pairDeepLink(code, server);
    return {
      code,
      expiresAt: new Date(this.pairing.expiresAt).toISOString(),
      url,
      server,
      webUrl: server ? `${server}/#pair=${code}` : '',
    };
  }

  /** 给某一次配对码生成二维码（data URL）。 */
  async qrFor(code, server) {
    const url = pairDeepLink(code, server);
    try {
      const QRCode = require('qrcode');
      const qr = await Promise.resolve(QRCode.toDataURL(url, { margin: 1, width: 260 }));
      return { url, qr };
    } catch {
      return { url, qr: '' };
    }
  }

  /** 配对二维码（data URL），给设置页和渠道页显示。 */
  async pairingQr(options = {}) {
    const info = this.pairing && this.pairing.expiresAt > Date.now()
      ? { code: this.pairing.code }
      : this.startPairing(options);
    const url = options.server ? `${String(options.server).replace(/\/+$/, '')}/#pair=${info.code}` : `nutbot://pair?code=${info.code}`;
    try {
      const QRCode = require('qrcode');
      const qr = await Promise.resolve(QRCode.toDataURL(url, { margin: 1, width: 260 }));
      return { ...info, url, qr };
    } catch {
      return { ...info, url, qr: '' };
    }
  }

  /** @param {{ code?: string, name?: string, model?: string, capabilities?: string[], deviceKey?: string }} input */
  pair(input = {}) {
    const { code, name, model, capabilities, deviceKey } = input;
    const expected = this.pairing;
    if (!expected || Date.now() > expected.expiresAt) {
      throw new N0tsError('配对码已过期，请在电脑上重新生成', { code: 'phone_pair_expired', status: 400 });
    }
    if (String(code || '').trim() !== expected.code) {
      throw new N0tsError('配对码不对', { code: 'phone_pair_invalid', status: 400 });
    }
    this.pairing = null;
    // 同一台手机重新配对时复用旧记录，别在列表里堆出好几台
    const existing = deviceKey
      ? [...this.phones.values()].find((item) => item.deviceKey && item.deviceKey === deviceKey)
      : null;
    const phone = {
      id: existing?.id || randomId('phone', 8),
      name: String(name || '我的手机').slice(0, 40),
      model: String(model || '').slice(0, 60),
      deviceKey: String(deviceKey || existing?.deviceKey || ''),
      token: randomId('ptk', 16),
      capabilities: Array.isArray(capabilities) ? capabilities.map(String).slice(0, 20) : [],
      lastSeen: new Date().toISOString(),
      pairedAt: existing?.pairedAt || new Date().toISOString(),
    };
    this.phones.set(phone.id, phone);
    this.save(phone);
    return { phoneId: phone.id, token: phone.token, name: phone.name };
  }

  assertPhone(phoneId, token) {
    const phone = this.phones.get(String(phoneId || ''));
    if (!phone || phone.token !== String(token || '')) {
      throw new N0tsError('手机未配对或令牌无效', { code: 'phone_unauthorized', status: 401 });
    }
    return phone;
  }

  touch(phone) {
    phone.lastSeen = new Date().toISOString();
    this.save(phone);
  }

  /**
   * 手机端长轮询：有命令立刻返回，没有就等一会儿。
   * @returns {Promise<{command: object|null}>}
   */
  async poll(phoneId, token, waitMs = MAX_WAIT_MS) {
    const phone = this.assertPhone(phoneId, token);
    this.touch(phone);
    const queued = this.shift(phone.id);
    if (queued) return { command: queued };
    const wait = Math.min(MAX_WAIT_MS, Math.max(0, Number(waitMs) || 0));
    if (!wait) return { command: null };
    return new Promise((resolve) => {
      const list = this.waiters.get(phone.id) || [];
      const done = (command) => {
        clearTimeout(timer);
        const current = this.waiters.get(phone.id) || [];
        this.waiters.set(phone.id, current.filter((item) => item !== done));
        resolve({ command: command || null });
      };
      const timer = setTimeout(() => done(null), wait);
      list.push(done);
      this.waiters.set(phone.id, list);
    });
  }

  shift(phoneId) {
    const queue = this.queues.get(phoneId);
    if (!queue?.length) return null;
    const command = queue.shift();
    return command;
  }

  /** 手机端回传执行结果。 */
  result(phoneId, token, commandId, payload = {}) {
    const phone = this.assertPhone(phoneId, token);
    this.touch(phone);
    const entry = this.pending.get(String(commandId || ''));
    if (!entry) return { ok: true, ignored: true };
    clearTimeout(entry.timer);
    this.pending.delete(commandId);
    entry.resolve({ ok: payload.ok !== false, result: payload.result ?? null, error: payload.error || null });
    return { ok: true };
  }

  /**
   * 让手机做一件事，等它回结果。
   * @returns {Promise<{ok: boolean, result: any, error?: string|null, via?: string}>}
   */
  async call(action, args = {}, options = {}) {
    if (!PHONE_ACTIONS.includes(action)) {
      throw new N0tsError(`手机不支持这个动作：${action}`, { code: 'phone_bad_action', status: 400 });
    }
    // 优先走 USB 直连（adb）：不需要装 APK，命令立刻执行。
    if (this.adb && (options.prefer === 'adb' || !this.phones.size)) {
      const info = await this.refreshAdb();
      if (info?.connected) {
        try {
          const result = await this.adb.call(action, args);
          return { ok: true, result, via: 'adb' };
        } catch (err) {
          throw new N0tsError(`手机执行失败：${err.message}`, { code: 'phone_adb_failed', status: 502 });
        }
      }
      if (!this.phones.size) {
        const reason = info?.state === 'unauthorized'
          ? '手机还没授权 USB 调试：在手机上点「允许」'
          : '没有检测到手机（USB 调试或配对都没有）';
        throw new N0tsError(reason, { code: 'phone_offline', status: 409 });
      }
    }
    const phoneId = options.phoneId || this.defaultPhone()?.id;
    if (!phoneId) throw new N0tsError('没有已连接的手机，先在电脑上配对', { code: 'phone_offline', status: 409 });
    const phone = this.phones.get(phoneId);
    if (!phone) throw new N0tsError('手机未配对', { code: 'phone_unauthorized', status: 401 });

    const command = {
      id: randomId('cmd', 10),
      action,
      args,
      at: new Date().toISOString(),
    };
    const timeoutMs = Math.min(120_000, Math.max(1000, Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS));
    const pending = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(command.id);
        reject(new N0tsError(`手机 ${timeoutMs / 1000} 秒没有回结果，可能在后台被系统冻结了`, {
          code: 'phone_timeout',
          status: 504,
        }));
      }, timeoutMs);
      this.pending.set(command.id, { resolve, timer, phoneId });
      const queue = this.queues.get(phoneId) || [];
      queue.push(command);
      this.queues.set(phoneId, queue);
      // 有人正在长轮询就立刻叫醒它
      const waiters = this.waiters.get(phoneId) || [];
      const waiter = waiters.shift();
      if (waiter) {
        this.waiters.set(phoneId, waiters);
        const next = this.shift(phoneId);
        waiter(next);
      }
    });

    // App 里截图/读树失败时，只要 USB 还连着就退回 adb 执行——两条通道互补。
    if (!this.adb || !['screenshot', 'tree', 'current'].includes(action)) return pending;
    try {
      return await pending;
    } catch (err) {
      const info = await this.refreshAdb();
      if (!info?.connected) throw err;
      this.logger?.warn?.('手机执行失败，改走 adb', { action, error: err.message });
      const result = await this.adb.call(action, args);
      return { ok: true, result, via: 'adb-fallback' };
    }
  }

  defaultPhone() {
    const list = [...this.phones.values()].sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)));
    return list[0] || null;
  }

  status() {
    const now = Date.now();
    return {
      pairing: this.pairing && this.pairing.expiresAt > now
        ? { code: this.pairing.code, expiresAt: new Date(this.pairing.expiresAt).toISOString() }
        : null,
      adb: this.adbSnapshot,
      phones: [...this.phones.values()].map((phone) => ({
        id: phone.id,
        name: phone.name,
        model: phone.model,
        capabilities: phone.capabilities,
        lastSeen: phone.lastSeen,
        // 30 秒内有心跳就算在线
        online: now - Date.parse(phone.lastSeen || 0) < 30_000,
      })),
    };
  }

  /** 刷新 adb 直连状态（USB 调试），给状态接口和工具用。 */
  async refreshAdb() {
    if (!this.adb) return null;
    try {
      this.adbSnapshot = await this.adb.detect();
    } catch (err) {
      this.adbSnapshot = { connected: false, state: 'error', error: err.message };
    }
    return this.adbSnapshot;
  }

  forget(phoneId) {
    const phone = this.phones.get(String(phoneId || ''));
    if (!phone) return { ok: true };
    this.phones.delete(phone.id);
    this.queues.delete(phone.id);
    this.core.state.set(`${PHONE_PREFIX}${phone.id}`, null);
    this.core.kick?.();
    return { ok: true };
  }
}
