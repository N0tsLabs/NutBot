/**
 * 手机桥：安卓端用无障碍树/截图理解界面，执行点击、输入、滑动等动作。
 *
 * 分工：
 *   - 手机端（APK）负责「看」和「做」：读元素树、截图、注入手势；
 *   - 这里负责「排队、认领、等结果」，并把它暴露成助理可调用的工具。
 *
 * 只走手机 App 这一条通道，不再用 adb 直接驱动设备。
 * 传输用 HTTP 长轮询而不是 WebSocket：手机在后台被系统冻结时，
 * 长轮询断开重连的成本更低，也更容易在 Android 上稳定保活。
 */
import { randomInt } from 'node:crypto';
import { randomId, safeEqual } from '../core/ids.js';
import { N0tsError } from '../core/errors.js';
import { readJson, writeJsonAtomic } from '../core/config.js';
import { deriveSecretKeys, encryptJson, isEncrypted, openWithKeys } from '../core/secrets.js';

const PHONE_PREFIX = 'phone/';
const PAIR_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_WAIT_MS = 25_000;

export const PHONE_ACTIONS = [
  'tree', 'screenshot', 'click', 'longpress', 'swipe',
  'text', 'key', 'launch', 'current',
];

export class PhoneBridge {
  constructor(options) {
    this.core = options.core;
    this.logger = options.logger || null;
    // 令牌属于“这台机器上的配对关系”，不写进共享 op log，避免被同步到其它设备/备份。
    this.secretsFile = options.secretsFile
      || (this.core?.paths?.phoneSecrets ? this.core.paths.phoneSecrets : '');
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
    const secrets = this.loadSecrets();
    let migrated = false;
    const entries = this.core.state?.memory?.list?.({ prefix: PHONE_PREFIX, limit: 50 }) || [];
    for (const entry of entries) {
      const phone = { ...entry.value };
      if (!phone?.id) continue;
      if (phone.token && !secrets[phone.id]) {
        // 老版本把令牌放在共享状态里：迁移到本机文件，并从共享状态移除。
        secrets[phone.id] = phone.token;
        migrated = true;
      }
      const token = secrets[phone.id] || phone.token || '';
      if (!token) continue;
      phone.token = token;
      this.phones.set(phone.id, phone);
      if (this.secretsFile && entry.value?.token) {
        const { token: _removed, ...clean } = phone;
        this.core.state.set(`${PHONE_PREFIX}${phone.id}`, clean);
      }
    }
    if (migrated || this.needsSecretEncryption) this.saveSecrets(secrets);
  }

  loadSecrets() {
    if (!this.secretsFile) return {};
    try {
      const data = readJson(this.secretsFile, { phones: {} });
      const keys = deriveSecretKeys(this.core?.settings);
      const plain = isEncrypted(data) ? openWithKeys(data, keys) : data;
      if (isEncrypted(data)) {
        // 已经加密的文件不再处理。
      } else if (keys.length && data && typeof data === 'object') {
        // 旧版明文令牌文件：读出来后在下次保存时转成密文。
        this.needsSecretEncryption = true;
      }
      return plain?.phones && typeof plain.phones === 'object' ? { ...plain.phones } : {};
    } catch (err) {
      this.logger?.warn?.('手机令牌文件损坏，已忽略', { error: err.message });
      return {};
    }
  }

  saveSecrets(secrets) {
    if (!this.secretsFile) return;
    try {
      const keys = deriveSecretKeys(this.core?.settings);
      const payload = { version: 2, phones: secrets };
      writeJsonAtomic(this.secretsFile, keys.length ? encryptJson(payload, keys[0]) : payload);
      this.needsSecretEncryption = false;
    } catch (err) {
      this.logger?.warn?.('手机令牌写入失败', { error: err.message });
    }
  }

  save(phone) {
    if (!this.secretsFile) {
      // 没有本地文件能力时（测试/旧数据）退回共享状态，保证功能可用。
      this.core.state.set(`${PHONE_PREFIX}${phone.id}`, phone);
    } else {
      const { token, ...publicPhone } = phone;
      this.core.state.set(`${PHONE_PREFIX}${phone.id}`, publicPhone);
      if (token) {
        const secrets = this.loadSecrets();
        if (secrets[phone.id] !== token) {
          secrets[phone.id] = token;
          this.saveSecrets(secrets);
        }
      }
    }
    this.core.kick?.();
  }

  /** 本机内核给自己发一个内部配对码（用户不可见），换长期手机令牌。 */
  startPairing(options = {}) {
    const code = String(randomInt(100000, 1000000));
    this.pairing = { code, expiresAt: Date.now() + PAIR_TTL_MS };
    return {
      code,
      expiresAt: new Date(this.pairing.expiresAt).toISOString(),
      server: String(options.server || '').replace(/\/+$/, ''),
    };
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
    if (!phone || !safeEqual(phone.token, String(token || ''))) {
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
    if (typeof options.phoneId === 'string' && options.phoneId.startsWith('dev:')) {
      const deviceId = options.phoneId.slice(4);
      if (this.core?.rpc) {
        return this.core.rpc(deviceId, 'POST', '/api/phone/exec', { action, args }, { plain: true });
      }
      throw new N0tsError('这台手机没有可用的远程执行通道', { code: 'phone_offline', status: 409 });
    }
    // 没有指定手机时，优先用最近 30 秒内有心跳的配对手机；
    // 都没有就把命令转给集群里在线的安卓设备（手机 App 自己执行）。
    let phoneId = options.phoneId || this.onlinePhone()?.id || '';
    if (!phoneId) {
      const remote = await this.clusterPhone();
      if (remote && this.core?.rpc) {
        return this.core.rpc(remote.id, 'POST', '/api/phone/exec', { action, args }, { plain: true });
      }
      throw new N0tsError('没有在线的手机：请先在手机上打开坚果助手，确认已加入同一集群', {
        code: 'phone_offline',
        status: 409,
      });
    }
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

    return pending;
  }

  /** 最近 30 秒内有心跳的配对手机。 */
  onlinePhone() {
    const now = Date.now();
    return [...this.phones.values()]
      .filter((phone) => now - Date.parse(phone.lastSeen || 0) < 30_000)
      .sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)))[0] || null;
  }

  status() {
    const now = Date.now();
    return {
      pairing: this.pairing && this.pairing.expiresAt > now
        ? { code: this.pairing.code, expiresAt: new Date(this.pairing.expiresAt).toISOString() }
        : null,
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

  /** 可操作的手机列表：本机配对的 App + 集群里的安卓设备，统一格式。 */
  async listPhones() {
    const now = Date.now();
    const phones = /** @type {any[]} */ ([...this.phones.values()].map((phone) => ({
      id: phone.id,
      name: phone.name,
      model: phone.model,
      capabilities: phone.capabilities,
      lastSeen: phone.lastSeen,
      // 30 秒内有心跳就算在线
      online: now - Date.parse(phone.lastSeen || 0) < 30_000,
    })));
    const cluster = await this.core?.cluster?.().catch(() => null);
    const androidDevices = (cluster?.devices || [])
      .filter((device) => String(device.platform || '').toLowerCase() === 'android')
      .map((device) => ({ id: device.id, name: device.name, online: device.online !== false, role: device.role || 'device' }));
    // 集群里的安卓设备也是可操作的手机；统一放进 phones，模型/界面不用再猜。
    for (const device of androidDevices) {
      if (phones.some((phone) => phone.id === device.id || phone.id === `dev:${device.id}`)) continue;
      phones.push({
        id: `dev:${device.id}`,
        deviceId: device.id,
        name: device.name,
        model: 'Android',
        online: device.online,
        remote: true,
        capabilities: [],
      });
    }
    return { phones, devices: androidDevices };
  }

  /** 集群里另一台在线的安卓设备（手机 App 自己就是一台设备）。 */
  async clusterPhone() {
    try {
      const cluster = await this.core?.cluster?.();
      return (cluster?.devices || []).find((device) =>
        device.online !== false
        && device.id !== this.core?.deviceId
        && String(device.platform || '').toLowerCase() === 'android') || null;
    } catch {
      return null;
    }
  }

  forget(phoneId) {
    const phone = this.phones.get(String(phoneId || ''));
    if (!phone) return { ok: true };
    this.phones.delete(phone.id);
    this.queues.delete(phone.id);
    this.core.state.set(`${PHONE_PREFIX}${phone.id}`, null);
    if (this.secretsFile) {
      const secrets = this.loadSecrets();
      if (secrets[phone.id]) {
        delete secrets[phone.id];
        this.saveSecrets(secrets);
      }
    }
    this.core.kick?.();
    return { ok: true };
  }
}
