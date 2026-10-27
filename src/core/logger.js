/**
 * 极简结构化日志。人类模式带颜色，`N0TS_LOG=json` 时输出 JSON Lines，
 * 方便接入 Loki / journald。
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const COLORS = { debug: '\x1b[90m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m' };
const RESET = '\x1b[0m';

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
    if (json) {
      stream.write(`${JSON.stringify({ time, level: levelName, scope, msg: message, ...fields })}\n`);
      return;
    }
    const tag = color ? `${COLORS[levelName]}${levelName.padEnd(5)}${RESET}` : levelName.padEnd(5);
    const extra = fields && Object.keys(fields).length ? ` ${JSON.stringify(fields)}` : '';
    stream.write(`${time} ${tag} ${scopeTag} ${message}${extra}\n`);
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
