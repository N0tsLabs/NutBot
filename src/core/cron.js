/**
 * 5 字段 cron 解析器（分钟 时 日 月 周），零依赖。
 *
 * 支持：
 *   - 通配 `*`
 *   - 步长 `* / n`（去掉空格即为标准写法）
 *   - 单值、范围、列表，例如 `9-11,18`、`0-30/5`
 *   - 宏：@hourly / @daily / @weekly / @monthly / @every 30s
 * 日与周同时受限时按 Vixie cron 语义取「或」。
 *
 * 已知取舍：DST 切换那一小时按本地时间顺延，不做「跳过/重复」的复杂处理。
 */
import { badRequest } from './errors.js';
import { isValidTimeZone, zoneParts, zonedTimeToUtc } from './timezone.js';

const MONTH_NAMES = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
const DOW_NAMES = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

const MACROS = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

function parseField(raw, min, max, names) {
  const values = new Set();
  for (const piece of String(raw).split(',')) {
    const part = piece.trim().toLowerCase();
    if (!part) throw badRequest(`cron 字段为空：${raw}`, 'cron_invalid');

    const [rangePart, stepPart] = part.split('/');
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) {
      throw badRequest(`cron 步长非法：${part}`, 'cron_invalid');
    }

    const resolveToken = (token) => {
      const lower = token.toLowerCase();
      if (names && Object.hasOwn(names, lower)) return names[lower];
      const num = Number(token);
      if (!Number.isInteger(num)) throw badRequest(`cron 数值非法：${token}`, 'cron_invalid');
      return num;
    };

    let start;
    let end;
    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-');
      start = resolveToken(a);
      end = resolveToken(b);
    } else {
      start = resolveToken(rangePart);
      end = stepPart === undefined ? start : max;
    }

    if (start < min || end > max || start > end) {
      throw badRequest(`cron 范围越界：${part}（允许 ${min}-${max}）`, 'cron_invalid');
    }
    for (let v = start; v <= end; v += step) values.add(v);
  }
  if (values.size === 0) throw badRequest(`cron 字段无有效值：${raw}`, 'cron_invalid');
  return values;
}

function parseEvery(raw) {
  const match = /^@every\s+(\d+)\s*(s|m|h|d)?$/i.exec(raw);
  if (!match) throw badRequest(`无法解析 @every 表达式：${raw}`, 'cron_invalid');
  const unit = (match[2] || 's').toLowerCase();
  const factor = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[unit];
  const ms = Number(match[1]) * factor;
  if (ms < 1000) throw badRequest('@every 最小间隔为 1 秒', 'cron_invalid');
  return ms;
}

/**
 * @param {string} expression
 * @returns {{ raw: string, every?: number, minutes?: number[], hours?: number[], daysOfMonth?: number[], months?: number[], daysOfWeek?: number[], domRestricted?: boolean, dowRestricted?: boolean }}
 */
export function parseCron(expression) {
  if (typeof expression !== 'string' || !expression.trim()) {
    throw badRequest('cron 表达式不能为空', 'cron_invalid');
  }
  const raw = expression.trim();

  if (/^@every\b/i.test(raw)) {
    return { raw, every: parseEvery(raw) };
  }

  const expanded = MACROS[raw.toLowerCase()] || raw;
  const parts = expanded.split(/\s+/);
  if (parts.length !== 5) {
    throw badRequest(`cron 需要 5 个字段，收到 ${parts.length} 个：${raw}`, 'cron_invalid');
  }

  const minutes = [...parseField(parts[0], 0, 59)].sort((a, b) => a - b);
  const hours = [...parseField(parts[1], 0, 23)].sort((a, b) => a - b);
  const daysOfMonth = [...parseField(parts[2], 1, 31)].sort((a, b) => a - b);
  const months = [...parseField(parts[3], 1, 12, MONTH_NAMES)].sort((a, b) => a - b);
  const rawDow = parseField(parts[4], 0, 7, DOW_NAMES);
  const daysOfWeek = [...new Set([...rawDow].map((d) => (d === 7 ? 0 : d)))].sort((a, b) => a - b);

  return {
    raw,
    minutes,
    hours,
    daysOfMonth,
    months,
    daysOfWeek,
    domRestricted: parts[2] !== '*',
    dowRestricted: parts[4] !== '*',
  };
}

/**
 * 计算下一次触发时间（严格大于 from）。
 *
 * 传入 timeZone 时按「该时区的墙钟」匹配：cron 里的 09:00 就是用户当地 09:00，
 * 与服务器所在时区无关（VPS 常年是 UTC）。
 *
 * @param {string | ReturnType<typeof parseCron>} expression
 * @param {Date} [from]
 * @param {string} [timeZone] IANA 时区，例如 Asia/Shanghai
 * @returns {Date | null}
 */
export function nextRun(expression, from = new Date(), timeZone = '') {
  const cron = typeof expression === 'string' ? parseCron(expression) : expression;
  if (cron.every) return new Date(from.getTime() + cron.every);
  if (!isValidTimeZone(timeZone)) return nextRunLocal(cron, from);

  const wall = zoneParts(from, timeZone);
  const wallFrom = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, 0);
  const candidate = nextRunWall(cron, wallFrom);
  if (!candidate) return null;
  return zonedTimeToUtc(candidate, timeZone);
}

/** 本机时区版本（保持原有行为）。 */
function nextRunLocal(cron, from) {
  const start = new Date(from.getTime());
  start.setSeconds(0, 0);

  for (let offset = 0; offset <= 366 * 5; offset++) {
    const day = new Date(start.getTime());
    day.setDate(start.getDate() + offset);
    day.setHours(0, 0, 0, 0);

    if (!cron.months.includes(day.getMonth() + 1)) continue;

    const domHit = cron.daysOfMonth.includes(day.getDate());
    const dowHit = cron.daysOfWeek.includes(day.getDay());
    const dayHit = cron.domRestricted && cron.dowRestricted ? domHit || dowHit : domHit && dowHit;
    if (!dayHit) continue;

    for (const hour of cron.hours) {
      for (const minute of cron.minutes) {
        const candidate = new Date(day.getTime());
        candidate.setHours(hour, minute, 0, 0);
        if (candidate.getTime() > from.getTime()) return candidate;
      }
    }
  }
  return null;
}

/**
 * 纯墙钟计算：把「墙钟」当成 UTC 来算，最后再由调用方换算成真实时刻。
 * 这样不需要在循环里反复调用 Intl，速度与本机版本相当。
 */
function nextRunWall(cron, wallFromMs) {
  const start = new Date(wallFromMs);
  for (let offset = 0; offset <= 366 * 5; offset++) {
    const day = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + offset));

    if (!cron.months.includes(day.getUTCMonth() + 1)) continue;

    const domHit = cron.daysOfMonth.includes(day.getUTCDate());
    const dowHit = cron.daysOfWeek.includes(day.getUTCDay());
    const dayHit = cron.domRestricted && cron.dowRestricted ? domHit || dowHit : domHit && dowHit;
    if (!dayHit) continue;

    for (const hour of cron.hours) {
      for (const minute of cron.minutes) {
        const candidate = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour, minute, 0);
        if (candidate > wallFromMs) {
          return {
            year: day.getUTCFullYear(),
            month: day.getUTCMonth() + 1,
            day: day.getUTCDate(),
            hour,
            minute,
            second: 0,
          };
        }
      }
    }
  }
  return null;
}

/** 供 UI 展示的人话描述。 */
export function describeCron(expression) {
  const cron = parseCron(expression);
  if (cron.every) {
    const seconds = cron.every / 1000;
    if (seconds % 3600 === 0) return `每 ${seconds / 3600} 小时`;
    if (seconds % 60 === 0) return `每 ${seconds / 60} 分钟`;
    return `每 ${seconds} 秒`;
  }
  const full = (values, max) => values.length === max;
  if (full(cron.minutes, 60) && full(cron.hours, 24)) return '每分钟';

  const step = arithmeticStep(cron.minutes);
  if (full(cron.hours, 24) && step > 1) return `每 ${step} 分钟`;
  if (full(cron.hours, 24) && cron.minutes.length === 1) return `每小时第 ${cron.minutes[0]} 分`;

  const hourStep = arithmeticStep(cron.hours);
  if (hourStep > 1 && cron.minutes.length === 1 && cron.minutes[0] === 0) return `每 ${hourStep} 小时`;

  if (cron.minutes.length === 1 && cron.hours.length === 1) {
    return `每天 ${String(cron.hours[0]).padStart(2, '0')}:${String(cron.minutes[0]).padStart(2, '0')}`;
  }
  return cron.raw;
}

function arithmeticStep(values) {
  if (values.length < 2) return 0;
  const delta = values[1] - values[0];
  for (let i = 2; i < values.length; i++) {
    if (values[i] - values[i - 1] !== delta) return 0;
  }
  return delta;
}
