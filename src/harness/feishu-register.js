/**
 * 飞书「扫码创建应用」。
 *
 * 官方 SDK 的 registerApp 基于 OAuth 2.0 Device Authorization Grant：
 * 生成一个链接/二维码，用户在飞书里确认后，自动创建应用并返回 App ID / App Secret
 * （权限与事件订阅已预置）。这里只做会话管理，不自己拼协议。
 *
 * 文档：https://open.feishu.cn/document/mcp_open_tools/integrating-agents-with-feishu/scan-to-create-an-app-in-one-click-nodejs
 */
import { createRequire } from 'node:module';
import { randomId } from '../core/ids.js';

const require = createRequire(import.meta.url);
const TTL_MS = 11 * 60 * 1000;
/** @type {Map<string, any>} */
const sessions = new Map();

export function startFeishuRegister(options = {}) {
  const lark = options.lark || require('@larksuiteoapi/node-sdk');
  const QRCode = options.qrcode || require('qrcode');
  const id = randomId('freg', 8);
  const session = {
    id,
    status: 'pending',
    url: '',
    qr: '',
    expireIn: 0,
    appId: '',
    secret: '',
    error: '',
    createdAt: Date.now(),
  };
  sessions.set(id, session);
  const timer = setTimeout(() => {
    if (session.status === 'pending') session.status = 'expired';
  }, TTL_MS);
  timer.unref?.();

  Promise.resolve(lark.registerApp({
    onQRCodeReady(info = {}) {
      session.url = String(info.url || '');
      session.expireIn = Number(info.expire_in) || 0;
      if (session.url) {
        Promise.resolve(QRCode.toDataURL(session.url, { margin: 1, width: 260 }))
          .then((data) => { session.qr = data; })
          .catch(() => {});
      }
    },
    onStatusChange(info = {}) {
      session.lastStatus = String(info.status || '');
    },
  }))
    .then((result = {}) => {
      session.status = 'done';
      session.appId = String(result.client_id || result.appId || '');
      session.secret = String(result.client_secret || result.appSecret || '');
    })
    .catch((err) => {
      session.status = 'error';
      session.error = err?.message || String(err);
    });

  return session;
}

export function getFeishuRegister(id) {
  return sessions.get(String(id)) || null;
}

/** 等 SDK 把链接回传（通常 1~3 秒），避免接口先返回空 URL。 */
export async function waitFeishuReady(id, timeoutMs = 12_000) {
  const started = Date.now();
  const session = sessions.get(String(id));
  while (session && Date.now() - started < timeoutMs) {
    if ((session.url && session.qr) || session.status !== 'pending') break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return session || null;
}

/** 给接口用的安全视图：不带 secret。 */
export function publicFeishuSession(session) {
  if (!session) return null;
  return {
    id: session.id,
    status: session.status,
    url: session.url,
    qr: session.qr,
    expireIn: session.expireIn,
    appId: session.appId,
    error: session.error,
  };
}

export function resetFeishuRegister() {
  sessions.clear();
}
