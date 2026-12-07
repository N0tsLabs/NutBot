/**
 * 传输安全边界：Android 的 network_security_config 只放行本机明文，
 * Node 内核自己发起的 HTTP 不受 Android 系统配置约束，所以这里再检查一次。
 *
 * 规则：
 * - 本机、局域网 / Tailscale 私有地址：允许 HTTP（家里自建主机最常见，密码加入 + 设备间 RPC 已 E2E 加密）。
 * - 公网地址：必须 HTTPS，避免把对话、令牌和记忆明文发到互联网。
 */
import { N0tsError } from './errors.js';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', '10.0.2.2']);

/** 私有 / 链路本地 / CGNAT 地址（Tailscale 用 100.64/10）。 */
function isPrivateHost(host) {
  if (LOCAL_HOSTS.has(host) || host.endsWith('.local')) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n > 255)) return false;
    if (a === 10 || a === 127) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (host.startsWith('[') && host.endsWith(']')) {
    const v6 = host.slice(1, -1).toLowerCase();
    if (v6 === '::1') return true;
    // fc00::/7 唯一本地地址、fe80::/10 链路本地地址。
    if (/^f[cd]/.test(v6)) return true;
    if (/^fe[89ab]/.test(v6)) return true;
  }
  return false;
}

export function isAndroidRuntime(env = process.env, platform = process.platform) {
  return platform === 'android' || env.N0TS_ANDROID === '1';
}

/** 非本机/非私有地址在 Android 上必须走 HTTPS。返回解析后的 URL。 */
export function assertAndroidTransport(urlText) {
  let url;
  try {
    url = new URL(String(urlText || ''));
  } catch {
    throw new N0tsError('地址格式不正确', { code: 'bad_endpoint', status: 400 });
  }
  if (!isAndroidRuntime()) return url;
  if (url.protocol !== 'http:') return url;
  const host = String(url.hostname || '').toLowerCase();
  if (isPrivateHost(host)) return url;
  throw new N0tsError(
    'Android 连接公网主机必须使用 HTTPS；局域网私有地址可以直接用 HTTP。',
    { code: 'android_cleartext_blocked', status: 400 },
  );
}
