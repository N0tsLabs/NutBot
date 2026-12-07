/**
 * 定期备份：把 Harness 完整导出到本机备份目录，并按数量保留。
 *
 * 配置存在共享状态 `config/backup`，所以所有设备看到同一套设置；
 * 默认只在服务器（或 peer 集群里 id 最小的在线设备）执行，避免每台设备重复备份。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { exportHarness } from '../core/backup.js';
import { N0tsError } from '../core/errors.js';

const HOUR = 60 * 60 * 1000;
const TICK_MS = 10 * 60 * 1000;

const DEFAULTS = {
  enabled: true,
  intervalHours: 24,
  maxBackups: 5,
  dir: '',
  deviceId: '',
  lastBackupAt: '',
  lastBackupPath: '',
};

export function normalizeBackupSettings(raw = {}, home = '') {
  const intervalHours = Math.min(24 * 30, Math.max(1, Number(raw.intervalHours) || DEFAULTS.intervalHours));
  const maxBackups = Math.min(50, Math.max(1, Number(raw.maxBackups) || DEFAULTS.maxBackups));
  const defaultDir = home ? join(dirname(home), `${basename(home)}-backups`) : '';
  return {
    enabled: raw.enabled !== false,
    intervalHours,
    maxBackups,
    dir: String(raw.dir || defaultDir),
    deviceId: String(raw.deviceId || ''),
    lastBackupAt: String(raw.lastBackupAt || ''),
    lastBackupPath: String(raw.lastBackupPath || ''),
  };
}

export class BackupService {
  /**
   * @param {{ core: any, logger?: any, now?: () => number }} options
   */
  constructor(options) {
    this.core = options.core;
    this.logger = options.logger;
    this.now = options.now || (() => Date.now());
    this.timer = null;
    this.running = false;
  }

  settings() {
    const raw = this.core.state?.get?.('config/backup', {}) || {};
    return normalizeBackupSettings(raw, this.core.home);
  }

  update(patch = {}) {
    const current = this.settings();
    const next = normalizeBackupSettings({
      ...current,
      ...patch,
      deviceId: patch.deviceId === undefined ? current.deviceId || this.core.deviceId : patch.deviceId,
      lastBackupAt: current.lastBackupAt,
      lastBackupPath: current.lastBackupPath,
    }, this.core.home);
    if (next.dir && this.core.home && (next.dir === this.core.home || next.dir.startsWith(`${this.core.home}/`) || next.dir.startsWith(`${this.core.home}\\`))) {
      throw new N0tsError('备份目录不能放在 Harness 数据目录里面', { code: 'backup_bad_dir', status: 400 });
    }
    this.core.state.set('config/backup', next);
    this.core.kick();
    return next;
  }

  list() {
    const settings = this.settings();
    if (!settings.dir || !existsSync(settings.dir)) return [];
    const items = [];
    for (const name of readdirSync(settings.dir)) {
      if (!name.startsWith('backup-')) continue;
      const dir = join(settings.dir, name);
      try {
        if (!statSync(dir).isDirectory()) continue;
      } catch {
        continue;
      }
      let manifest = null;
      try {
        manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
      } catch {
        manifest = null;
      }
      items.push({
        name,
        path: dir,
        at: manifest?.exportedAt || statSync(dir).mtime.toISOString(),
        bytes: Number(manifest?.bytes) || 0,
      });
    }
    items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return items;
  }

  /** 当前设备是否有资格自动备份。 */
  async isOwner() {
    const settings = this.settings();
    if (settings.deviceId) return settings.deviceId === this.core.deviceId;
    if (this.core.mode === 'server') return true;
    if (this.core.mode !== 'peer') return false;
    try {
      const cluster = await this.core.cluster();
      const ids = (cluster.devices || [])
        .filter((device) => device.online !== false && device.role !== 'server')
        .map((device) => device.id)
        .sort();
      return ids[0] === this.core.deviceId;
    } catch {
      return true;
    }
  }

  async runNow(reason = 'manual') {
    if (this.running) return null;
    const settings = this.settings();
    const dir = settings.dir || join(dirname(this.core.home), `${basename(this.core.home)}-backups`);
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const out = join(dir, `backup-${stamp}`);
    this.running = true;
    try {
      const manifest = exportHarness({ home: this.core.home, out, harnessName: this.core.state?.profile?.().name });
      this.prune(settings.maxBackups);
      const next = this.settings();
      this.core.state.set('config/backup', {
        ...next,
        dir,
        deviceId: next.deviceId || this.core.deviceId,
        lastBackupAt: new Date().toISOString(),
        lastBackupPath: out,
      });
      this.core.kick();
      this.core.audit?.append?.({ actor: 'local', action: 'backup.auto', target: out, detail: { reason, bytes: manifest.bytes } });
      this.logger?.info?.('定期备份完成', { path: out, bytes: manifest.bytes, reason });
      return { path: out, manifest };
    } finally {
      this.running = false;
    }
  }

  prune(maxBackups) {
    const items = this.list();
    for (const item of items.slice(maxBackups)) {
      try {
        rmSync(item.path, { recursive: true, force: true });
        this.logger?.info?.('已删除旧备份', { path: item.path });
      } catch (err) {
        this.logger?.warn?.('删除旧备份失败', { path: item.path, error: err.message });
      }
    }
  }

  async tick() {
    const settings = this.settings();
    if (!settings.enabled) return null;
    if (this.core.mode === 'client') return null;
    const last = Date.parse(settings.lastBackupAt || '') || 0;
    if (last && this.now() - last < settings.intervalHours * HOUR) return null;
    if (!(await this.isOwner())) return null;
    return this.runNow('scheduled');
  }

  start() {
    if (this.timer) return;
    const kick = () => setTimeout(() => this.tick().catch(() => {}), 30_000);
    kick().unref?.();
    this.timer = setInterval(() => this.tick().catch(() => {}), TICK_MS);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
