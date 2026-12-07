/**
 * 混合逻辑时钟（Hybrid Logical Clock, HLC）。
 *
 * 跨设备同步的核心问题不是带宽，而是「谁更新」。物理时钟会漂移，纯 Lamport
 * 时钟丢失人类可读的时间信息。HLC 用 `(物理毫秒, 逻辑计数, 设备ID)` 三元组
 * 同时满足：
 *   1. 因果一致：收到远端事件后，本地时钟一定大于该事件；
 *   2. 贴近墙钟：t 分量永远不小于本地物理时间；
 *   3. 全序：三元组可比较，用于 LWW（last-write-wins）合并。
 *
 * 编码格式固定宽度，字符串字典序 == 逻辑序，便于日志排序与断点续传。
 */

const T_WIDTH = 15;
const C_WIDTH = 6;

/**
 * @typedef {{ t: number, c: number, d: string }} Hlc
 */

/** @param {Hlc} hlc */
export function encodeHlc(hlc) {
  return `${String(hlc.t).padStart(T_WIDTH, '0')}:${String(hlc.c).padStart(C_WIDTH, '0')}:${hlc.d}`;
}

/** @param {string} value */
export function decodeHlc(value) {
  const first = value.indexOf(':');
  const second = value.indexOf(':', first + 1);
  if (first < 0 || second < 0) throw new Error(`非法的 HLC: ${value}`);
  return {
    t: Number(value.slice(0, first)),
    c: Number(value.slice(first + 1, second)),
    d: value.slice(second + 1),
  };
}

/**
 * 比较两个 HLC 字符串。返回 -1 / 0 / 1。
 * @param {string} a
 * @param {string} b
 */
export function compareHlc(a, b) {
  if (a === b) return 0;
  const left = decodeHlc(a);
  const right = decodeHlc(b);
  if (left.t !== right.t) return left.t < right.t ? -1 : 1;
  if (left.c !== right.c) return left.c < right.c ? -1 : 1;
  if (left.d === right.d) return 0;
  return left.d < right.d ? -1 : 1;
}

/**
 * 创建一个属于本设备的时钟。
 * @param {string} deviceId
 * @param {() => number} [now]
 */
export function createClock(deviceId, now = Date.now) {
  let lastT = 0;
  let lastC = 0;

  /**
   * 产生下一个事件时间戳。
   * @param {string} [remoteHlc] 最近一次观察到的远端事件
   */
  function tick(remoteHlc) {
    const wall = now();
    let nextT;
    let nextC;

    if (remoteHlc) {
      const remote = decodeHlc(remoteHlc);
      nextT = Math.max(wall, lastT, remote.t);
      if (nextT === lastT && nextT === remote.t) nextC = Math.max(lastC, remote.c) + 1;
      else if (nextT === lastT) nextC = lastC + 1;
      else if (nextT === remote.t) nextC = remote.c + 1;
      else nextC = 0;
    } else {
      nextT = Math.max(wall, lastT);
      nextC = nextT === lastT ? lastC + 1 : 0;
    }

    lastT = nextT;
    lastC = nextC;
    return encodeHlc({ t: nextT, c: nextC, d: deviceId });
  }

  /** 仅吸收远端时间信息，不产生新事件。 */
  function observe(remoteHlc) {
    const remote = decodeHlc(remoteHlc);
    if (remote.t > lastT) {
      lastT = remote.t;
      lastC = remote.c;
    } else if (remote.t === lastT && remote.c > lastC) {
      // 同一毫秒内的远端逻辑计数也必须吸收，否则下一次 tick 可能仍小于对端。
      lastC = remote.c;
    }
  }

  return {
    deviceId,
    tick,
    observe,
    get last() {
      return encodeHlc({ t: lastT, c: lastC, d: deviceId });
    },
  };
}
