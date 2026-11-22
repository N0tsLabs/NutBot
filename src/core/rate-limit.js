/**
 * 进程内限流：按 key（通常是 IP）统计请求/失败次数，超过阈值锁一段时间。
 *
 * 只做单进程内存限流：对单机/单节点部署够用；多节点要换 Redis 之类的共享存储。
 */
export class RateLimiter {
  /**
   * @param {{ max?: number, windowMs?: number, lockMs?: number, now?: () => number }} [options]
   */
  constructor(options = {}) {
    this.max = Math.max(1, Number(options.max) || 10);
    this.windowMs = Math.max(1000, Number(options.windowMs) || 60_000);
    this.lockMs = Math.max(1000, Number(options.lockMs) || 300_000);
    this.now = options.now || (() => Date.now());
    /** @type {Map<string, {count: number, resetAt: number, lockedUntil: number}>} */
    this.entries = new Map();
  }

  state(key) {
    const now = this.now();
    const current = this.entries.get(key);
    if (!current) return { count: 0, resetAt: now + this.windowMs, lockedUntil: 0 };
    if (current.resetAt <= now) {
      current.count = 0;
      current.resetAt = now + this.windowMs;
    }
    return current;
  }

  /** 只读检查：当前是否被锁。 */
  blocked(key) {
    const entry = this.state(key);
    if (entry.lockedUntil > this.now()) {
      return { blocked: true, retryAfterMs: entry.lockedUntil - this.now() };
    }
    return { blocked: false, retryAfterMs: 0 };
  }

  /** 记录一次请求；超过 max 次/窗口就锁。 */
  hit(key) {
    const now = this.now();
    const entry = this.state(key);
    if (entry.lockedUntil > now) return { ok: false, retryAfterMs: entry.lockedUntil - now };
    entry.count += 1;
    if (entry.count > this.max) {
      entry.lockedUntil = now + this.lockMs;
      this.entries.set(key, entry);
      return { ok: false, retryAfterMs: this.lockMs };
    }
    this.entries.set(key, entry);
    return { ok: true, remaining: Math.max(0, this.max - entry.count) };
  }

  /** 记录一次失败；达到 max 次就锁。 */
  fail(key) {
    const now = this.now();
    const entry = this.state(key);
    if (entry.lockedUntil > now) return { ok: false, retryAfterMs: entry.lockedUntil - now };
    entry.count += 1;
    if (entry.count >= this.max) {
      entry.lockedUntil = now + this.lockMs;
      this.entries.set(key, entry);
      return { ok: false, retryAfterMs: this.lockMs };
    }
    this.entries.set(key, entry);
    return { ok: true, remaining: Math.max(0, this.max - entry.count) };
  }

  clear(key) {
    this.entries.delete(key);
  }

  /** 清理过期条目，避免长期运行时 Map 无限增长。 */
  cleanup() {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.lockedUntil <= now && entry.resetAt <= now) this.entries.delete(key);
    }
  }
}
