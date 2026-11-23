/**
 * 客户端聊天 outbox（本机状态，不进 op log）。
 *
 * 场景：大脑在服务器，但网络/服务器短暂不可达。与其直接报 503 让用户重打一遍，
 * 不如先把这条消息存进本机 outbox，等 `/link` 恢复或下一次重试时自动发出去。
 *
 * 和 Android 端的 outbox 语义一致：只有客户端模式使用；服务器/局域网模式不排队。
 */
import { existsSync, readFileSync } from 'node:fs';
import { randomId } from '../core/ids.js';
import { writeJsonAtomic } from '../core/config.js';

const MAX_ITEMS = 100;
const MAX_ATTEMPTS = 50;

export class ChatOutbox {
  /**
   * @param {{ file: string, logger?: any }} options
   */
  constructor(options) {
    this.file = options.file;
    this.logger = options.logger;
    /** @type {Array<{ id: string, sid: string, text: string, images: string[], files: Array<{sha: string, name: string}>, autoApprove: boolean, createdAt: string, attempts: number, lastError?: string }>} */
    this.items = [];
    this.load();
  }

  load() {
    if (!existsSync(this.file)) return this;
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf8'));
      if (Array.isArray(data?.items)) {
        this.items = data.items.filter((item) => item?.id && (item.text || item.images?.length || item.files?.length));
      }
    } catch (err) {
      this.logger?.warn?.('outbox 损坏，已忽略', { error: err.message });
      this.items = [];
    }
    return this;
  }

  save() {
    try {
      writeJsonAtomic(this.file, { version: 1, items: this.items });
    } catch (err) {
      this.logger?.warn?.('outbox 写入失败', { error: err.message });
    }
  }

  add(input) {
    const item = {
      id: randomId('out', 10),
      sid: String(input.sid || 'main'),
      text: String(input.text || ''),
      images: Array.isArray(input.images) ? input.images.map(String).slice(0, 20) : [],
      files: Array.isArray(input.files)
        ? input.files.slice(0, 20).map((file) => ({ sha: String(file.sha || ''), name: String(file.name || 'file') })).filter((file) => file.sha)
        : [],
      autoApprove: Boolean(input.autoApprove),
      createdAt: new Date().toISOString(),
      attempts: 0,
      lastError: '',
    };
    this.items.push(item);
    if (this.items.length > MAX_ITEMS) this.items = this.items.slice(-MAX_ITEMS);
    this.save();
    return { ...item };
  }

  list() {
    return this.items.map((item) => ({ ...item }));
  }

  count() {
    return this.items.length;
  }

  remove(id) {
    const before = this.items.length;
    this.items = this.items.filter((item) => item.id !== id);
    if (this.items.length !== before) this.save();
    return this.items.length !== before;
  }

  markAttempt(id, error) {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return;
    item.attempts += 1;
    item.lastError = String(error || '').slice(0, 200);
    // 连续失败太多次（例如消息格式被服务器永久拒绝）就丢掉，避免永远卡住。
    if (item.attempts >= MAX_ATTEMPTS) this.remove(id);
    else this.save();
  }

  clear() {
    const count = this.items.length;
    this.items = [];
    if (count) this.save();
    return count;
  }
}

/** 这个错误是否值得排队重试（网络/大脑离线），而不是用户错误。 */
export function isOfflineError(err) {
  if (!err) return false;
  if (['brain_offline', 'device_offline', 'device_timeout', 'peer_key_ahead'].includes(err.code)) return true;
  if ([502, 503, 504].includes(err.status)) return true;
  return /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket hang up|network/i.test(String(err.message || err.cause?.message || ''));
}
