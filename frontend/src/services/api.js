import { desktop } from './desktop.js';

const TOKEN_KEY = 'n0ts.token';

export function getToken() {
  if (desktop?.token) return desktop.token;
  try {
    const urlToken = new URLSearchParams(location.search).get('token');
    if (urlToken) {
      localStorage.setItem(TOKEN_KEY, urlToken);
      history.replaceState(null, '', location.pathname + location.hash);
      return urlToken;
    }
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

async function request(path, options = {}, { withAuth = true } = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const timeoutMs = Number(options.timeoutMs) || (method === 'GET' ? 8_000 : 30_000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('请求超时')), timeoutMs);

  const headers = { ...(options.headers || {}) };
  if (withAuth) {
    const token = getToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }

  let body = options.body;
  if (body !== undefined && typeof body !== 'string' && !(body instanceof FormData)) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(body);
  }

  try {
    const response = await fetch(path, {
      ...options,
      method,
      headers,
      body,
      signal: options.signal || controller.signal,
    });
    const text = await response.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!response.ok) {
      const detail = data?.error;
      const msg =
        (detail && typeof detail === 'object' ? detail.message : detail) ||
        data?.message ||
        `请求失败（HTTP ${response.status}）`;
      const err = new Error(String(msg));
      err.status = response.status;
      err.code = detail?.code || '';
      throw err;
    }
    return data;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('请求超时，请检查本机服务是否正常');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function api(path, options = {}) {
  return request(path, options, { withAuth: true });
}

export function apiPublic(path, options = {}) {
  return request(path, options, { withAuth: false });
}
