/**
 * 真实客户端 IP。
 *
 * 默认只用 socket 地址（不能伪造）。只有明确信任的反向代理列表里的来源，
 * 才会读 X-Forwarded-For 的最右一个非代理地址 —— 这样公网部署在 Caddy/Nginx 后面时，
 * 限流才按真实客户端分桶，而不是所有客户端共用「代理 IP」这一个桶。
 *
 * 配置方式：
 *   N0TS_TRUSTED_PROXIES=127.0.0.1,::1,10.0.0.0/8
 *   harness.json → "network": { "trustedProxies": ["127.0.0.1"] }
 */

export function trustedProxiesFrom(settings, env = process.env) {
  const fromEnv = String(env.N0TS_TRUSTED_PROXIES || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const fromSettings = Array.isArray(settings?.network?.trustedProxies)
    ? settings.network.trustedProxies.map((item) => String(item || '').trim()).filter(Boolean)
    : [];
  return [...new Set([...fromSettings, ...fromEnv])];
}

export function normalizeIp(value) {
  let ip = String(value || '').trim();
  if (!ip) return '';
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  // 去掉端口（1.2.3.4:5678）和方括号（[::1]:80）
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 0) ip = ip.slice(1, end);
  } else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) {
    ip = ip.slice(0, ip.lastIndexOf(':'));
  }
  return ip;
}

function ipv4ToInt(ip) {
  const parts = String(ip).split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

/** 判断 ip 是否匹配一条规则（精确 IP 或 IPv4 CIDR）。 */
export function ipMatches(ip, rule) {
  const target = normalizeIp(ip);
  const pattern = String(rule || '').trim();
  if (!target || !pattern) return false;
  if (target === normalizeIp(pattern)) return true;
  if (!pattern.includes('/')) return false;
  const [network, bitsRaw] = pattern.split('/');
  const bits = Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const a = ipv4ToInt(target);
  const b = ipv4ToInt(network);
  if (a === null || b === null) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

export function isTrustedProxy(ip, trusted = []) {
  const source = normalizeIp(ip);
  if (!source) return false;
  if (!trusted.length) return false;
  return trusted.some((rule) => ipMatches(source, rule));
}

/** 进程级可信代理列表；每个 API/Join 实例启动时设置一次。 */
let trustedProxyList = [];

export function setTrustedProxies(list = []) {
  trustedProxyList = Array.isArray(list) ? list.filter(Boolean) : [];
  return trustedProxyList;
}

export function trustedProxyListNow() {
  return trustedProxyList;
}

/**
 * 取客户端 IP：socket 来源可信、且带了 X-Forwarded-For 时，
 * 从右往左取第一个不是受信代理的地址；否则使用 socket 地址。
 */
export function clientIpFrom(req, trusted = []) {
  const socketIp = normalizeIp(req?.socket?.remoteAddress || '') || 'unknown';
  const header = String(req?.headers?.['x-forwarded-for'] || '');
  if (!header || !isTrustedProxy(socketIp, trusted)) return socketIp;
  const chain = header.split(',').map((item) => normalizeIp(item)).filter(Boolean);
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    if (!isTrustedProxy(chain[index], trusted)) return chain[index];
  }
  return socketIp;
}
