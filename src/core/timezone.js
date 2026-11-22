/**
 * 时区工具（零依赖，基于 Intl）。
 *
 * 为什么需要它：定时任务和主动交互的静默时段必须按**用户的时区**算，
 * 而不是进程所在机器的时区。服务器常部署在 UTC 的 VPS 上，
 * 直接用 `getHours()` 会让「每天 09:00」变成北京时间 17:00。
 */

const FORMATTERS = new Map();

function formatterFor(timeZone) {
  let formatter = FORMATTERS.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    FORMATTERS.set(timeZone, formatter);
  }
  return formatter;
}

/** 时区字符串是否可用；空值或非法一律返回 false。 */
export function isValidTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/**
 * 某一时刻在指定时区的「墙钟」分量。
 * @returns {{ year:number, month:number, day:number, hour:number, minute:number, second:number }}
 */
export function zoneParts(date, timeZone) {
  const parts = formatterFor(timeZone).formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

/**
 * 把「某时区的墙钟时间」换算成真实时刻。
 * 用三次迭代逼近：先假设墙钟就是 UTC，再按当时的偏移修正，夏令时也能收敛。
 */
export function zonedTimeToUtc(parts, timeZone) {
  const guess = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour || 0, parts.minute || 0, parts.second || 0);
  if (!isValidTimeZone(timeZone)) return new Date(guess);
  let ts = guess;
  for (let index = 0; index < 3; index += 1) {
    const current = zoneParts(new Date(ts), timeZone);
    const asUtc = Date.UTC(current.year, current.month - 1, current.day, current.hour, current.minute, current.second);
    const next = ts - (asUtc - guess);
    if (next === ts) break;
    ts = next;
  }
  return new Date(ts);
}

/** 该时刻在指定时区是当天第几分钟（0-1439）。 */
export function zoneMinutesOfDay(date, timeZone) {
  const parts = zoneParts(date, timeZone);
  return parts.hour * 60 + parts.minute;
}

/** 该时刻在指定时区的日期键，例如 2026-11-11。 */
export function zoneDayKey(date, timeZone) {
  const parts = zoneParts(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/** 该时刻在指定时区的 HH:mm。 */
export function zoneClock(date, timeZone) {
  const parts = zoneParts(date, timeZone);
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}
