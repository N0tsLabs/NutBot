/**
 * QQ 官方「扫码创建机器人」。
 *
 * 用腾讯官方 @tencent-connect/qqbot-connector 的 startQrConnect：
 * 生成二维码 → 手机 QQ 扫码确认 → 返回 AppID / AppSecret（以及扫码人 openid）。
 * 不自己拼 q.qq.com 的绑定协议。
 */
import { createRequire } from 'node:module';
import { randomId } from '../core/ids.js';

const require = createRequire(import.meta.url);
const TTL_MS = 5 * 60 * 1000;
/** @type {Map<string, any>} */
const sessions = new Map();

export function startQqRegister(options = {}) {
  const QRCode = options.qrcode || require('qrcode');
  const id = randomId('qreg', 8);
  const session = {
    id,
    status: 'pending',
    url: '',
    qr: '',
    appId: '',
    secret: '',
    openid: '',
    error: '',
    createdAt: Date.now(),
  };
  sessions.set(id, session);

  const expire = () => {
    if (session.status === 'pending') session.status = 'expired';
    try {
      session.dispose?.();
    } catch {
      /* ignore */
    }
  };
  const timer = setTimeout(expire, TTL_MS);
  timer.unref?.();

  const load = options.loadConnector || (() => import('@tencent-connect/qqbot-connector'));
  Promise.resolve(load())
    .then((mod) => {
      const start = mod.startQrConnect || mod.default?.startQrConnect;
      if (typeof start !== 'function') throw new Error('QQ 连接器版本不兼容：缺少 startQrConnect');
      session.dispose = start({
        onQrDisplayed(url) {
          session.url = String(url || '');
          if (session.url) {
            Promise.resolve(QRCode.toDataURL(session.url, { margin: 1, width: 260 }))
              .then((data) => { session.qr = data; })
              .catch(() => {});
          }
        },
        onQrExpired() {
          session.status = 'expired';
        },
        onFailure(err) {
          if (session.status === 'pending') {
            session.status = 'error';
            session.error = err?.message || String(err);
          }
        },
        onSuccess(credentials) {
          const list = Array.isArray(credentials) ? credentials : [credentials];
          const first = list.find((item) => item?.appId && item?.appSecret);
          if (!first) {
            session.status = 'error';
            session.error = '扫码成功，但没有返回 AppID / AppSecret';
            return;
          }
          session.status = 'done';
          session.appId = String(first.appId);
          session.secret = String(first.appSecret);
          session.openid = String(first.userOpenid || '');
          clearTimeout(timer);
        },
      }, { displayQrCodeToConsole: false, source: 'n0tsbot' });
    })
    .catch((err) => {
      session.status = 'error';
      session.error = err?.message || String(err);
    });

  return session;
}

export function getQqRegister(id) {
  return sessions.get(String(id)) || null;
}

/** 等连接器把二维码 URL 回传（通常 1~3 秒）。 */
export async function waitQqReady(id, timeoutMs = 12_000) {
  const started = Date.now();
  const session = sessions.get(String(id));
  while (session && Date.now() - started < timeoutMs) {
    if ((session.url && session.qr) || session.status !== 'pending') break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return session || null;
}

export function publicQqSession(session) {
  if (!session) return null;
  return {
    id: session.id,
    status: session.status,
    url: session.url,
    qr: session.qr,
    appId: session.appId,
    error: session.error,
  };
}
