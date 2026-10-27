/**
 * 子进程输出解码。
 *
 * Windows 上这是个真实存在的坑：同一台机器上，
 *  - `git` / `node` / `npm` 输出 UTF-8；
 *  - cmd 内建命令（echo/dir）在 GBK 代码页下输出 GBK；
 *  - 没有控制台的场景（服务、计划任务）里 `chcp 65001` 可能根本不生效。
 *
 * 所以不能假设编码。策略：
 *   1. 纯 ASCII 直接放行（两种编码下字节相同）；
 *   2. 非 ASCII 用严格的 UTF-8 扫描器判断：valid -> UTF-8，invalid -> GBK，
 *      incomplete（尾部多字节字符被切断）-> 先攒着，等下一个 chunk；
 *   3. 判定只做一次，之后用流式解码器继续。
 */

const UTF8 = 'utf-8';
const DEFAULT_FALLBACK = 'gbk';

/**
 * @param {Buffer} buffer
 * @returns {'valid' | 'incomplete' | 'invalid'}
 */
export function scanUtf8(buffer) {
  let index = 0;
  while (index < buffer.length) {
    const byte = buffer[index];
    if (byte < 0x80) {
      index += 1;
      continue;
    }
    let need;
    if (byte >= 0xc2 && byte <= 0xdf) need = 1;
    else if (byte >= 0xe0 && byte <= 0xef) need = 2;
    else if (byte >= 0xf0 && byte <= 0xf4) need = 3;
    else return 'invalid';

    if (index + need >= buffer.length) return 'incomplete';
    for (let offset = 1; offset <= need; offset++) {
      const continuation = buffer[index + offset];
      if (continuation < 0x80 || continuation > 0xbf) return 'invalid';
    }
    index += need + 1;
  }
  return 'valid';
}

export function createStreamDecoder(fallback = DEFAULT_FALLBACK) {
  let decoder = null;
  let decided = false;
  let pending = Buffer.alloc(0);

  function makeDecoder(label) {
    try {
      return new TextDecoder(label);
    } catch {
      return new TextDecoder(UTF8);
    }
  }

  function decide(label) {
    decoder = makeDecoder(label);
    decided = true;
  }

  return {
    write(chunk) {
      if (!Buffer.isBuffer(chunk)) chunk = Buffer.from(chunk);
      if (decided) return decoder.decode(chunk, { stream: true });

      pending = Buffer.concat([pending, chunk]);
      if (isAscii(pending)) {
        // 纯 ASCII 没有歧义；必须清空缓冲，否则 flush 会重复输出。
        const text = pending.toString('latin1');
        pending = Buffer.alloc(0);
        return text;
      }

      const status = scanUtf8(pending);
      if (status === 'incomplete') return '';
      decide(status === 'valid' ? UTF8 : fallback);

      const text = decoder.decode(pending, { stream: true });
      pending = Buffer.alloc(0);
      return text;
    },

    flush() {
      if (!decided) decide(scanUtf8(pending) === 'valid' ? UTF8 : fallback);
      const text = decoder.decode(pending, { stream: false });
      pending = Buffer.alloc(0);
      return text;
    },

    get encoding() {
      return decided ? decoder.encoding : null;
    },
  };
}

function isAscii(buffer) {
  for (const byte of buffer) {
    if (byte > 0x7f) return false;
  }
  return true;
}
