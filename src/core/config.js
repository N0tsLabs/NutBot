/**
 * 本地文件与配置。
 *
 * 只有「这台机器自己的东西」留在本地文件里：harness 身份、共享密钥、设备 ID、
 * 监听端口、UI 令牌。人格、策略、设备列表、技能、定时任务这些属于「这个 Harness」，
 * 存在 op log 里跨设备同步 —— 换一台电脑登录同一个 Harness，看到的就是同一个助手。
 *
 * 目录（默认是当前软件目录；服务端默认是启动目录）：
 *   harness.json        身份与密钥（务必不要提交到 Git）
 *   data/memory.ops.jsonl   共享状态的操作日志（人格/配置/记忆/设备…）
 *   data/tasks.jsonl        本机任务历史（任务不跨设备复制）
 *   data/audit.jsonl        本机审计
 *   data/blobs/             内容寻址附件
 *   electron/               Chromium 缓存/localStorage（桌面版）
 *   logs/                   日志
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { homedir, hostname, networkInterfaces, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { N0tsError } from './errors.js';
import { randomId, randomToken } from './ids.js';
import { generateDeviceKeys } from './e2e.js';

export const VERSION = '0.0.1';
export const DEFAULT_PORT = 17890;
export const HARNESS_FILE_VERSION = 2;

export function resolveHomeDir(env = process.env) {
  if (env.N0TS_HOME) return resolve(expandHome(env.N0TS_HOME));
  // 本地版数据跟着软件目录；服务端版数据跟着启动目录。
  // 桌面壳会显式传 APP_HOME，命令行/服务端默认使用当前工作目录。
  return resolve(env.N0TS_APP_DIR || process.cwd());
}

export function expandHome(input) {
  if (!input) return input;
  const home = homedir();
  if (input === '~') return home;
  if (input.startsWith('~/') || input.startsWith('~\\')) return join(home, input.slice(2));
  return input;
}

/** @param {string} [home] */
export function n0tsPaths(home = resolveHomeDir()) {
  const dataDir = join(home, 'data');
  return {
    home,
    dataDir,
    harness: join(home, 'harness.json'),
    oplog: join(dataDir, 'memory.ops.jsonl'),
    snapshot: join(dataDir, 'memory.snapshot.json'),
    tasks: join(dataDir, 'tasks.jsonl'),
    audit: join(dataDir, 'audit.jsonl'),
    /** 文件写入/编辑的 before/after 快照索引（内容在 blobs 里，加密）。 */
    fileHistory: join(dataDir, 'file-history.jsonl'),
    links: join(dataDir, 'links.json'),
    catalog: join(dataDir, 'catalog.json'),
    /** 服务器模式下的离线任务队列（本机状态，不进 op log）。 */
    queue: join(dataDir, 'queue.json'),
    /** 客户端模式下大脑暂时不可达时的聊天 outbox（本机状态）。 */
    outbox: join(dataDir, 'outbox.json'),
    blobsDir: join(dataDir, 'blobs'),
    /** 聊天里粘贴/拖入的文件落在这里，模型用普通路径就能读。 */
    uploadsDir: join(dataDir, 'uploads'),
    /** 手机长期令牌：只留本机，不进共享 op log。 */
    phoneSecrets: join(dataDir, 'phone-secrets.json'),
    logsDir: join(home, 'logs'),
    /** 人可读的身份镜像（由 op log 派生，见 harness/mirror.js）。 */
    agentDir: join(home, 'agent'),
  };
}

export function ensureDirs(paths) {
  for (const dir of [paths.home, paths.dataDir, paths.blobsDir, paths.uploadsDir, paths.logsDir, paths.agentDir]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  return paths;
}

export function readJson(file, fallback = null) {
  if (!existsSync(file)) return fallback;
  // Windows 编辑器常写 BOM，JSON.parse 会直接报错。
  const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  if (!raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return unwrapVault(parsed, file);
  } catch (err) {
    // 解密/口令错误本身已经是带 code 的 N0tsError：原样抛出，别包成「配置文件损坏」。
    if (err?.code === 'vault_passphrase_missing' || err?.code === 'vault_decrypt_failed') throw err;
    throw new N0tsError(`配置文件损坏：${file}（${err.message}）`, {
      code: 'config_invalid',
      status: 500,
      cause: err,
    });
  }
}

export function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(wrapVault(value, file), null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, file);
  // 修复旧版本留下的 0644 文件；Windows 上 chmod 基本是空操作。
  try { chmodSync(file, 0o600); } catch { /* ignore */ }
  return file;
}

/* ------------------------------- 落盘封装 ------------------------------- */

/**
 * harness.json 落盘加密（可选）：
 *   - 设置环境变量 `N0TS_VAULT_PASSPHRASE`（或 harness.json 里已有 `vault.enabled`）后，
 *     写入的 harness.json 变成 { format: 'n0ts-vault-v1', vault: { kdf, salt, ...encrypted } }；
 *   - 读取时用同一个口令解开；没有口令时给出清晰错误（不会静默丢弃身份）。
 * 不设置口令时保持原来的明文 JSON，完全兼容旧数据和所有现有测试。
 */
function vaultInfo(file) {
  return Boolean(String(process.env.N0TS_VAULT_PASSPHRASE || '')) && /harness\.json$/.test(String(file || ''));
}

export function wrapVault(value, file) {
  // 只在写入 harness.json 且明确设置了口令时加密；其它配置文件（如 links.json）保持明文。
  if (!file || !/harness\.json$/.test(String(file))) return value;
  const passphrase = String(process.env.N0TS_VAULT_PASSPHRASE || '');
  if (!passphrase || process.env.N0TS_VAULT_WRITE === '0') return value;
  const salt = randomBytes(16).toString('base64');
  const key = scryptSync(passphrase, Buffer.from(salt, 'base64'), 32, { N: 16384, r: 8, p: 1 });
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return {
    format: 'n0ts-vault-v1',
    vault: {
      kdf: 'scrypt',
      salt,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    },
  };
}

export function unwrapVault(parsed, file) {
  if (!parsed || parsed.format !== 'n0ts-vault-v1') return parsed;
  const passphrase = String(process.env.N0TS_VAULT_PASSPHRASE || '');
  if (!passphrase) {
    throw new N0tsError(`身份文件已加密（${file}），需要设置 N0TS_VAULT_PASSPHRASE 才能读取`, {
      code: 'vault_passphrase_missing',
      status: 500,
    });
  }
  try {
    const vault = parsed.vault || {};
    const key = scryptSync(passphrase, Buffer.from(vault.salt || '', 'base64'), 32, { N: 16384, r: 8, p: 1 });
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(vault.iv || '', 'base64'));
    decipher.setAuthTag(Buffer.from(vault.tag || '', 'base64'));
    const text = Buffer.concat([decipher.update(Buffer.from(vault.data || '', 'base64')), decipher.final()]).toString('utf8');
    return JSON.parse(text);
  } catch (err) {
    throw new N0tsError(`身份文件解密失败（口令错误或文件被改动）：${file}`, { code: 'vault_decrypt_failed', status: 500, cause: err });
  }
}

export function platformInfo() {
  return {
    platform: platform(),
    hostname: hostname(),
    arch: process.arch,
    node: process.version,
  };
}

/** 找一个可被局域网访问的 IPv4，用于配对时告诉对方「我在哪」。 */
export function primaryAddress() {
  const interfaces = networkInterfaces();
  const candidates = [];
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const address of addresses || []) {
      if (address.family !== 'IPv4' || address.internal) continue;
      // 跳过虚拟网卡，优先 192.168/10./172.16-31
      const isPrivate = /^192\.168\./.test(address.address) || /^10\./.test(address.address) || /^172\.(1[6-9]|2\d|3[01])\./.test(address.address);
      candidates.push({ name, address: address.address, isPrivate });
    }
  }
  candidates.sort((a, b) => Number(b.isPrivate) - Number(a.isPrivate));
  return candidates[0]?.address || '127.0.0.1';
}

export function localEndpoint(settings, port = settings?.network?.port || DEFAULT_PORT) {
  const host = settings?.network?.advertiseHost || primaryAddress();
  return `http://${host}:${port}`;
}

/**
 * 生成一份本机身份文件。`key` 是这个 Harness 的共享密钥，只在配对时以加密方式传输。
 * @param {{
 *   name?: string, deviceName?: string, port?: number, host?: string,
 *   mode?: 'peer' | 'server' | 'client', advertiseHost?: string, publicUrl?: string,
 *   serverUrl?: string, serverToken?: string, serverName?: string, serverId?: string,
 *   joinSalt?: string, joinKey?: string, allowOpenJoin?: boolean,
 * }} [options]
 */
export function createLocalSettings(options = {}) {
  const info = platformInfo();
  return {
    version: HARNESS_FILE_VERSION,
    /** peer = 局域网直连；server = 中心服务器；client = 连接到服务器 */
    mode: options.mode || 'peer',
    harnessId: randomId('hs', 10),
    key: randomToken(32),
    /** 共享密钥的 epoch；轮换一次 +1。旧密钥留在 retiredKeys，只用于换钥端点。 */
    keyEpoch: 1,
    retiredKeys: [],
    /** 设备级 X25519 密钥对：公钥进名册，私钥只留在这个文件里（用于中继端到端加密）。 */
    deviceKey: generateDeviceKeys(),
    createdAt: new Date().toISOString(),
    device: {
      id: randomId('dev', 10),
      name: sanitizeDeviceName(options.deviceName || info.hostname || '这台电脑'),
      platform: info.platform,
      hostname: info.hostname,
    },
    network: {
      port: Number(options.port) || DEFAULT_PORT,
      host: options.host || '0.0.0.0',
      advertiseHost: options.advertiseHost || '',
      // 无密码的局域网直接匹配默认关闭；需要时显式打开。
      // 否则“单机模式”在共享局域网里等于对所有人开放执行能力。
      allowOpenJoin: options.allowOpenJoin === true || process.env.N0TS_ALLOW_OPEN_JOIN === '1',
    },
    publicUrl: options.publicUrl || '',
    serverUrl: options.serverUrl || '',
    serverToken: options.serverToken || '',
    serverName: options.serverName || '',
    serverId: options.serverId || '',
    joinSalt: options.joinSalt || '',
    joinKey: options.joinKey || '',
    uiToken: randomToken(24),
  };
}

/** @param {{ home?: string }} [options] */
export function loadLocalSettings(options = {}) {
  const home = options.home || resolveHomeDir();
  const paths = ensureDirs(n0tsPaths(home));
  const settings = readJson(paths.harness, null);
  if (!settings) return { settings: null, paths, home };
  if (!settings.harnessId || !settings.key || !settings.device?.id) {
    throw new N0tsError(`身份文件不完整：${paths.harness}`, { code: 'identity_invalid', status: 500 });
  }
  return { settings: normalizeSettings(settings), paths, home };
}

export function normalizeSettings(settings) {
  const merged = {
    ...settings,
    version: HARNESS_FILE_VERSION,
    keyEpoch: Number(settings.keyEpoch) >= 1 ? Number(settings.keyEpoch) : 1,
    retiredKeys: Array.isArray(settings.retiredKeys) ? settings.retiredKeys.filter((item) => item?.key) : [],
    network: { port: DEFAULT_PORT, host: '0.0.0.0', advertiseHost: '', allowOpenJoin: false, trustedProxies: [], ...(settings.network || {}) },
    device: { ...settings.device, name: sanitizeDeviceName(settings.device?.name) },
  };
  return merged;
}

/** 当前共享密钥的 epoch（旧文件没有这个字段，视为 1）。 */
export function currentEpoch(settings) {
  return Number(settings?.keyEpoch) >= 1 ? Number(settings.keyEpoch) : 1;
}

/** 按 epoch 找共享密钥：当前密钥或仍在历史里的旧密钥。 */
export function keyForEpoch(settings, epoch) {
  const wanted = Number(epoch) || 1;
  if (wanted === currentEpoch(settings)) return settings?.key || '';
  const found = (settings?.retiredKeys || []).find((item) => Number(item?.epoch) === wanted);
  return found?.key || '';
}

export function saveLocalSettings(settings, options = {}) {
  const home = options.home || resolveHomeDir();
  const paths = ensureDirs(n0tsPaths(home));
  writeJsonAtomic(paths.harness, normalizeSettings(settings));
  return paths;
}

export function sanitizeDeviceName(name) {
  const value = String(name || '').trim().replace(/[^\w\u4e00-\u9fa5 ._-]/g, '');
  return (value || '未命名设备').slice(0, 64);
}

/** UI 令牌：Electron 由 preload 注入，浏览器访问时手动输入。 */
export function resolveUiToken(settings) {
  if (!settings) return '';
  return settings.uiToken || settings.uiKey || '';
}
