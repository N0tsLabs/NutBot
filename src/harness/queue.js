/**
 * 离线任务队列（服务器模式）。
 *
 * 场景：你在手机上让笔记本跑个任务，但笔记本已经合盖。比起直接报
 * 「设备不在线」，更好的做法是先把请求排在这里，等那台设备重新连上
 * 服务器时自动下发。
 *
 * 只有服务器会用到这个队列；它是服务器本地状态（不进 op log、不跨设备同步），
 * 因为「谁在等谁」本来就是某台机器上的事实。
 */
import { existsSync, readFileSync } from 'node:fs';
import { randomId } from '../core/ids.js';
import { writeJsonAtomic } from '../core/config.js';

const MAX_ITEMS = 200;

export class OfflineQueue {
  /**
   * @param {{ file: string, logger?: any }} options
   */
  constructor(options) {
    this.file = options.file;
    this.logger = options.logger;
    /** @type {Array<{ id: string, target: string, targetName?: string, method: string, path: string, body: any, title?: string, createdAt: string, attempts: number, lastError?: string }>} */
    this.items = [];
    this.load();
  }

  load() {
    if (!existsSync(this.file)) return this;
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf8'));
      if (Array.isArray(data?.items)) this.items = data.items.filter((item) => item?.id && item.target);
    } catch (err) {
      this.logger?.warn?.('离线队列损坏，已忽略', { error: err.message });
      this.items = [];
    }
    return this;
  }

  save() {
    try {
      writeJsonAtomic(this.file, { version: 1, items: this.items });
    } catch (err) {
      this.logger?.warn?.('离线队列写入失败', { error: err.message });
    }
  }

  /**
   * @param {{ target: string, targetName?: string, method?: string, path: string, body?: any, title?: string }} input
   */
  add(input) {
    const item = {
      id: randomId('q', 10),
      target: String(input.target),
      targetName: String(input.targetName || ''),
      method: String(input.method || 'POST').toUpperCase(),
      path: String(input.path),
      body: input.body ?? null,
      title: String(input.title || '').slice(0, 120),
      createdAt: new Date().toISOString(),
      attempts: 0,
      lastError: '',
    };
    this.items.push(item);
    if (this.items.length > MAX_ITEMS) this.items = this.items.slice(-MAX_ITEMS);
    this.save();
    return item;
  }

  list() {
    return this.items.map((item) => ({ ...item }));
  }

  forDevice(deviceId) {
    return this.items.filter((item) => item.target === deviceId).map((item) => ({ ...item }));
  }

  take(id) {
    const item = this.items.find((entry) => entry.id === id);
    return item ? { ...item } : null;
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
    this.save();
  }

  size() {
    return this.items.length;
  }
}
