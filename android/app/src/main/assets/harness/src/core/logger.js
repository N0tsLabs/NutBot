/**
 * 极简结构化日志。人类模式带颜色，`N0TS_LOG=json` 时输出 JSON Lines，
 * 方便接入 Loki / journald。
 *
 * 另外可选落盘：桌面版没有控制台，用户报「它不动了」时只有文件日志能救命。
 * `initFileLogging(<home>/logs)` 之后，每条日志同时写入 `logs/n0ts-YYYY-MM-DD.log`，
 * 单文件超 5MB 自动改名保留，超过 7 天的旧文件启动时清理。
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const COLORS = { debug: '\x1b[90m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m' };
const RESET = '\x1b[0m';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const KEEP_DAYS = 7;

/** @type {{ dir: string } | null} */
let fileTarget = null;
let fileDay = '';

function today() {
  return new Date().toISOString().slice(0, 10);
}

function prune(dir) {
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!/^n0ts-\d{4}-\d{2}-\d{2}\.log/.test(name)) continue;
    const full = join(dir, name);
    try {
      if (statSync(full).mtimeMs < cutoff) unlinkSync(full);
    } catch {
      /* 被占用就跳过，下次再清 */
    }
  }
}

function rotateIfNeeded(file) {
  try {
    if (existsSync(file) && statSync(file).size > MAX_FILE_BYTES) {
      renameSync(file, `${file}.${Date.now()}`);
    }
  } catch {
    /* 轮转失败不影响继续写 */
  }
}

function fileFor(dir) {
  const day = today();
  if (fileDay !== day) {
    fileDay = day;
    prune(dir);
  }
  return join(dir, `n0ts-${day}.log`);
}

/**
 * 打开文件日志。`N0TS_LOG_FILE=0` 可关闭。
 * @returns {string} 日志文件路径，失败时返回空串
 */
export function initFileLogging(dir, options = {}) {
  if (!dir || process.env.N0TS_LOG_FILE === '0') return '';
  try {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `n0ts-${today()}.log`);
    fileTarget = { dir };
    fileDay = today();
    if (options.prune !== false) prune(dir);
    rotateIfNeeded(file);
    try {
      if (existsSync(file)) chmodSync(file, 0o600);
    } catch {
      /* ignore */
    }
    return file;
  } catch {
    fileTarget = null;
    return '';
  }
}

/** 当前日志文件路径（诊断用）。 */
export function logFilePath() {
  return fileTarget ? fileFor(fileTarget.dir) : '';
}

export function closeFileLogging() {
  fileTarget = null;
}

export function createLogger(scope = 'n0ts', options = {}) {
  const level = options.level || process.env.N0TS_LOG_LEVEL || 'info';
  const json = options.json ?? process.env.N0TS_LOG === 'json';
  const stream = options.stream || process.stderr;
  const threshold = LEVELS[level] ?? LEVELS.info;
  const scopeTag = `[${scope}]`;
  const color = !json && stream.isTTY;

  function emit(levelName, message, fields) {
    if (LEVELS[levelName] < threshold) return;
    const time = new Date().toISOString();
    let line;
    if (json) {
      line = `${JSON.stringify({ time, level: levelName, scope, msg: message, ...fields })}\n`;
    } else {
      const tag = color ? `${COLORS[levelName]}${levelName.padEnd(5)}${RESET}` : levelName.padEnd(5);
      const extra = fields && Object.keys(fields).length ? ` ${JSON.stringify(fields)}` : '';
      line = `${time} ${tag} ${scopeTag} ${message}${extra}\n`;
    }
    try {
      stream.write(line);
    } catch {
      /* 控制台不可写时仍然要写文件 */
    }
    if (fileTarget) {
      try {
        const file = fileFor(fileTarget.dir);
        rotateIfNeeded(file);
        // 文件里不要颜色控制符，诊断页和 grep 都需要干净文本。
        const plain = color ? line.replace(/\u001b\[[0-9;]*m/g, '') : line;
        appendFileSync(file, plain, { encoding: 'utf8', mode: 0o600 });
      } catch {
        /* 磁盘问题不能拖垮主流程 */
      }
    }
  }

  return {
    debug: (m, f) => emit('debug', m, f),
    info: (m, f) => emit('info', m, f),
    warn: (m, f) => emit('warn', m, f),
    error: (m, f) => emit('error', m, f),
    child: (sub) => createLogger(`${scope}:${sub}`, { level, json, stream }),
  };
}

export const logger = createLogger('n0ts');
