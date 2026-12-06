/**
 * 手写 HTTP 工具：不引框架，是为了让「安装包」真的只有 Electron + Node 两个前提。
 * 路由、鉴权、SSE、静态文件都在这一层收口。
 */
import { gzipSync } from 'node:zlib';
import { toHttpError } from '../core/errors.js';

const JSON_LIMIT = 8 * 1024 * 1024;

function acceptsGzip(res) {
  return /\bgzip\b/i.test(String(res?.req?.headers?.['accept-encoding'] || ''));
}

export function sendJson(res, status, body, headers = {}) {
  const raw = Buffer.from(JSON.stringify(body));
  // 模型目录这类 JSON 很大；本地回环也值得压，手机/远程更明显。
  const gzip = acceptsGzip(res) && raw.length > 1024;
  const payload = gzip ? gzipSync(raw) : raw;
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': payload.length,
    'cache-control': 'no-store',
    ...(gzip ? { 'content-encoding': 'gzip', vary: 'Accept-Encoding' } : {}),
    ...headers,
  });
  res.end(payload);
}

export function sendError(res, err) {
  const { status, code, message } = toHttpError(err);
  sendJson(res, status, { ok: false, error: { code, message } });
}

/** 读取请求体（带大小上限，防止内存打爆）。 */
export function readBody(req, limit = JSON_LIMIT) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error(`请求体超过 ${Math.round(limit / 1024)}KB`), { status: 413, code: 'payload_too_large' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function readJsonBody(req, limit = JSON_LIMIT) {
  const raw = await readBody(req, limit);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch (err) {
    throw Object.assign(new Error('请求体不是合法 JSON'), { status: 400, code: 'invalid_json', cause: err });
  }
}

export function initSse(res, extraHeaders = {}) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    ...extraHeaders,
  });
  res.write(': connected\n\n');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
}

export function writeSse(res, event, data, id) {
  if (res.writableEnded) return false;
  try {
    let frame = '';
    if (id !== undefined) frame += `id: ${id}\n`;
    frame += `event: ${event}\n`;
    frame += `data: ${JSON.stringify(data)}\n\n`;
    return res.write(frame);
  } catch {
    return false;
  }
}

/** 从 Header / Query 取令牌，SSE 场景允许 `?token=`。 */
export function extractToken(req, url) {
  const header = req.headers.authorization;
  if (header?.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  const custom = req.headers['x-n0ts-token'];
  if (typeof custom === 'string' && custom) return custom;
  if (url?.searchParams) {
    const query = url.searchParams.get('token');
    if (query) return query;
  }
  return '';
}

export function clientIp(req, trustProxy = false) {
  if (trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '';
}
