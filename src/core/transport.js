/**
 * 传输安全边界：Android 的 network_security_config 只放行本机明文，
 * Node 内核自己发起的 HTTP 不受 Android 系统配置约束，所以这里再检查一次。
 */
import { N0tsError } from './errors.js';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', '10.0.2.2']);

export function isAndroidRuntime(env = process.env, platform = process.platform) {
  return platform === 'android' || env.N0TS_ANDROID === '1';
}

/** 非本机地址在 Android 上必须走 HTTPS。返回解析后的 URL。 */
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
  if (LOCAL_HOSTS.has(host)) return url;
  throw new N0tsError(
    'Android 只允许本机 127.0.0.1 使用 HTTP；连接局域网或公网主机请使用 HTTPS（或 Tailscale/反代提供的 HTTPS）',
    { code: 'android_cleartext_blocked', status: 400 },
  );
}
