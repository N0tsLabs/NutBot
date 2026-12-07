/**
 * Harness 导出 / 导入（备份与迁移）。
 *
 * 单机模式下这就是「把我的 Agent 打包带走」：
 *   n0ts export --out D:\backup\n0ts-2026-10-28
 *   n0ts import --from D:\backup\n0ts-2026-10-28 --home D:\new-home
 *
 * 导出的是完整目录：身份密钥、op log、记忆快照、任务、审计、附件、模型目录缓存。
 * 因此**备份文件等同于你的全部数字身份**，要像对待密码一样保管。
 *
 * 多设备模式下，服务器的那份 home 就是权威身份；在服务器上导出即可整体迁移。
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { N0tsError } from './errors.js';
import { VERSION, n0tsPaths, readJson, writeJsonAtomic } from './config.js';
import { deriveSecretKeys, openWithKeys } from './secrets.js';

const MANIFEST = 'manifest.json';
const ITEMS = [
  'harness.json',
  'data/memory.ops.jsonl',
  'data/memory.snapshot.json',
  'data/tasks.jsonl',
  'data/audit.jsonl',
  'data/links.json',
  'data/phone-secrets.json',
  'data/catalog.json',
  'data/blobs',
  'data/uploads',
];

function collect(home, relative) {
  const source = join(home, relative);
  if (!existsSync(source)) return { files: 0, bytes: 0 };
  if (statSync(source).isDirectory()) {
    let files = 0;
    let bytes = 0;
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      const child = collect(home, join(relative, entry.name));
      files += child.files;
      bytes += child.bytes;
    }
    return { files, bytes };
  }
  return { files: 1, bytes: statSync(source).size };
}

function readProfileName(paths, settings) {
  const keys = deriveSecretKeys(settings || {});
  const fromEntries = (entries = []) => {
    const hit = entries.find((entry) => entry?.key === 'harness/profile' && entry.value?.name);
    return hit ? String(hit.value.name) : '';
  };
  try {
    if (existsSync(paths.snapshot)) {
      const snapshot = JSON.parse(readFileSync(paths.snapshot, 'utf8'));
      const plain = openWithKeys(snapshot, keys);
      const name = fromEntries(plain?.entries || []);
      if (name) return name;
    }
  } catch {
    /* 快照损坏/密钥不匹配时继续看日志 */
  }
  if (!existsSync(paths.oplog)) return '';
  let name = '';
  for (const line of readFileSync(paths.oplog, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const op = openWithKeys(JSON.parse(line), keys);
      if (op.key === 'harness/profile' && op.value?.name) name = String(op.value.name);
    } catch {
      /* 跳过损坏行/未知密钥行，不影响导出 */
    }
  }
  return name;
}

export function exportHarness(options = {}) {
  const home = resolve(options.home);
  const out = resolve(options.out);
  const paths = n0tsPaths(home);
  if (!existsSync(paths.harness)) {
    throw new N0tsError(`没有可导出的 Harness：${paths.harness} 不存在`, { code: 'backup_empty', status: 400 });
  }
  if (out === home || out.startsWith(`${home}${sep}`) || home.startsWith(`${out}${sep}`)) {
    throw new N0tsError('导出目录不能和 Harness 目录互相包含', { code: 'backup_overlap', status: 400 });
  }
  if (existsSync(join(out, MANIFEST)) && !options.force) {
    throw new N0tsError(`导出目录已有备份，换个目录或加 --force：${out}`, { code: 'backup_exists', status: 400 });
  }

  mkdirSync(out, { recursive: true });
  let files = 0;
  let bytes = 0;
  for (const item of ITEMS) {
    const source = join(home, item);
    if (!existsSync(source)) continue;
    cpSync(source, join(out, item), { recursive: true, force: true });
    const collected = collect(home, item);
    files += collected.files;
    bytes += collected.bytes;
  }

  const settings = readJson(paths.harness, {}) || {};
  const manifest = {
    app: '坚果助手',
    englishName: 'N0tsBot',
    bundleVersion: 1,
    appVersion: VERSION,
    exportedAt: new Date().toISOString(),
    harnessId: settings.harnessId || '',
    harnessName: String(options.harnessName || '') || readProfileName(paths, settings),
    deviceName: settings.device?.name || '',
    mode: settings.mode || 'peer',
    files,
    bytes,
  };
  writeJsonAtomic(join(out, MANIFEST), manifest);
  return manifest;
}

export function importHarness(options = {}) {
  const from = resolve(options.from);
  const home = resolve(options.home);
  const manifest = readJson(join(from, MANIFEST), null);
  if (!manifest || manifest.app !== '坚果助手') {
    throw new N0tsError(`不是坚果助手的备份目录：${from}`, { code: 'backup_invalid', status: 400 });
  }
  if (!existsSync(join(from, 'harness.json'))) {
    throw new N0tsError('备份里缺少 harness.json', { code: 'backup_invalid', status: 400 });
  }
  const paths = n0tsPaths(home);
  const existing = ITEMS.filter((item) => existsSync(join(home, item)));
  if (existing.length && !options.force) {
    throw new N0tsError(
      `目标目录已经有 Harness 数据：${home}\n如需覆盖请加 --force（旧文件会改名为 .bak-时间戳）`,
      { code: 'import_target_exists', status: 400 },
    );
  }

  mkdirSync(home, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const item of ITEMS) {
    const source = join(from, item);
    if (!existsSync(source)) continue;
    const destination = join(home, item);
    mkdirSync(dirname(destination), { recursive: true });
    if (existsSync(destination)) {
      renameSync(destination, `${destination}.bak-${stamp}`);
    }
    cpSync(source, destination, { recursive: true, force: true });
  }
  return { ...manifest, importedAt: new Date().toISOString(), home };
}
