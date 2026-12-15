/**
 * 客户端模式：主动连到远程服务器。
 *
 * 只做出站连接：
 *   GET  /link/stream     接收服务器转发过来的 rpc 请求
 *   POST /link/heartbeat  心跳
 *   POST /link/rpc-result 把本地 API 的执行结果送回服务器
 *
 * 同步仍然走签名的 /peer/sync（客户端主动推+拉），因此服务器不需要能访问客户端。
 */
import { N0tsError } from '../core/errors.js';
import { sleep } from '../core/ids.js';
import { assertAndroidTransport } from '../core/transport.js';
import { checkPeerRpc } from './peer-rpc-policy.js';

/** 中继调用记在发起方名下；没有 from（服务器本机发起）就记成 peer。 */
function actorOf(from) {
  const value = String(from || '').trim().slice(0, 64);
  return value ? `peer:${value}` : 'peer';
}

export class ServerLink {
  /**
   * @param {{
   *   settings: any, logger?: any, localFetch: Function, onStatus?: Function,
   *   decrypt?: (from: string, envelope: any) => any,
   *   encrypt?: (to: string, payload: any) => any,
   *   onChatEvent?: (payload: any) => void,
 *   onRekey?: (payload: any) => void,
   * }} options
   */
  constructor(options) {
    this.settings = options.settings;
    this.logger = options.logger;
    this.localFetch = options.localFetch;
    this.onStatus = options.onStatus;
    this.onChatEvent = options.onChatEvent || null;
    this.onRekey = options.onRekey || null;
    this.decrypt = options.decrypt || null;
    this.encrypt = options.encrypt || null;
    this.stopped = true;
    this.controller = null;
    this.attempt = 0;
    this.connected = false;
    this.lastError = '';
    this.heartbeatTimer = null;
  }

  get serverUrl() {
    return String(this.settings.serverUrl || '').replace(/\/+$/, '');
  }

  start() {
    if (!this.serverUrl) return;
    this.stopped = false;
    void this.loop();
    this.heartbeatTimer = setInterval(() => void this.heartbeat(), 10_000);
    this.heartbeatTimer.unref?.();
  }

  stop() {
    this.stopped = true;
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
    try {
      this.controller?.abort();
    } catch {
      /* ignore */
    }
    this.setConnected(false);
  }

  setConnected(value, error = '') {
    if (this.connected === value && this.lastError === error) return;
    this.connected = value;
    this.lastError = error;
    this.onStatus?.(value, error);
  }

  async loop() {
    while (!this.stopped) {
      try {
        await this.connectOnce();
      } catch (err) {
        if (this.stopped) break;
        this.setConnected(false, err.message);
        if (err.fatal) {
          this.logger?.error?.('服务器拒绝连接，请重新加入', { error: err.message });
          break;
        }
        this.logger?.warn?.('与服务器的连接中断', { error: err.message });
      }
      if (this.stopped) break;
      this.attempt += 1;
      await sleep(Math.min(30_000, 1000 * 2 ** Math.min(this.attempt, 5)));
    }
  }

  async connectOnce() {
    assertAndroidTransport(this.serverUrl);
    const controller = new AbortController();
    this.controller = controller;
    const response = await fetch(`${this.serverUrl}/link/stream`, {
      headers: {
        authorization: `Bearer ${this.settings.serverToken}`,
        accept: 'text/event-stream',
      },
      signal: controller.signal,
    });

    if (response.status === 401) {
      const error = new N0tsError('设备令牌失效，请重新加入服务器', { code: 'link_unauthorized', status: 401 });
      error.fatal = true;
      throw error;
    }
    if (!response.ok || !response.body) throw new Error(`服务器返回 ${response.status}`);

    this.attempt = 0;
    this.setConnected(true);
    this.logger?.info?.('已连接服务器', { server: this.serverUrl });

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const event = parseFrame(frame);
        if (!event) continue;
        if (event.event === 'rpc') void this.handleRpc(event.data);
        if (event.event === 'chat') {
          try {
            this.onChatEvent?.(event.data);
          } catch (err) {
            this.logger?.warn?.('转发对话事件失败', { error: err.message });
          }
        }
        if (event.event === 'rekey') {
          try {
            this.onRekey?.(event.data);
          } catch (err) {
            this.logger?.warn?.('应用服务器密钥轮换失败', { error: err.message });
          }
        }
        if (event.event === 'hello') this.logger?.debug?.('通道就绪', event.data);
      }
    }
    this.setConnected(false, '连接已关闭');
  }

  async handleRpc(message) {
    if (!message?.id) return;

    // 密文路径：只解密给「发起方」，响应再加密回去；服务器全程看不见内容。
    if (message.enc) {
      await this.handleEncryptedRpc(message);
      return;
    }

    let payload;
    try {
      // 服务器转发进来的调用也要过白名单：配对设备不是本机用户。
      const method = String(message.method || 'GET').toUpperCase();
      const allowed = checkPeerRpc(method, message.path);
      if (!allowed.ok) {
        this.logger?.warn?.('跨设备调用被拒绝', { from: message.from || '', method, path: String(message.path || '').slice(0, 200) });
        throw new N0tsError(allowed.message, { code: allowed.code, status: 403 });
      }
      const result = await this.localFetch(message.path, method, message.body, {
        actor: actorOf(message.from),
      });
      payload = { id: message.id, ok: true, status: 200, body: result };
    } catch (err) {
      payload = {
        id: message.id,
        ok: false,
        status: err.status || 500,
        error: { code: err.code || 'local_error', message: err.message },
      };
    }
    try {
      await this.post('/link/rpc-result', payload);
    } catch (err) {
      this.logger?.warn?.('回传 RPC 结果失败', { error: err.message });
    }
  }

  async handleEncryptedRpc(message) {
    const from = String(message.from || '');
    let request;
    try {
      request = this.decrypt?.(from, message.enc);
      if (!request) throw new Error('没有可用的解密器');
    } catch (err) {
      this.logger?.warn?.('无法解密中继请求', { from, error: err.message });
      try {
        await this.post('/link/rpc-result', {
          id: message.id,
          ok: false,
          status: 400,
          error: { code: 'e2e_open_failed', message: `无法解密来自「${from}」的请求：${err.message}` },
        });
      } catch {
        /* 连接断了由主循环重连 */
      }
      return;
    }

    let result;
    try {
      // 解密后才知道真实路径：白名单必须在这一层再校验一次，
      // 服务器看不到明文，也负不了这个责。
      const method = String(request?.method || 'GET').toUpperCase();
      const allowed = checkPeerRpc(method, request?.path);
      if (!allowed.ok) {
        this.logger?.warn?.('跨设备调用被拒绝', { from, method, path: String(request?.path || '').slice(0, 200) });
        throw new N0tsError(allowed.message, { code: allowed.code, status: 403 });
      }
      const body = await this.localFetch(request.path, method, request.body, { actor: actorOf(from) });
      result = { ok: true, status: 200, body };
    } catch (err) {
      result = {
        ok: false,
        status: err.status || 500,
        error: { code: err.code || 'local_error', message: err.message },
      };
    }

    const sealed = this.encrypt?.(from, result);
    if (!sealed) {
      this.logger?.warn?.('缺少对方公钥，无法加密响应', { from });
      return;
    }
    try {
      await this.post('/link/rpc-result', { id: message.id, enc: sealed });
    } catch (err) {
      this.logger?.warn?.('回传加密 RPC 结果失败', { error: err.message });
    }
  }

  async heartbeat() {
    if (!this.connected) return;
    try {
      await this.post('/link/heartbeat', { running: 0 });
    } catch {
      /* 断线由主循环处理 */
    }
  }

  async post(path, body) {
    assertAndroidTransport(this.serverUrl);
    const response = await fetch(`${this.serverUrl}${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.settings.serverToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) throw new N0tsError('设备令牌失效', { code: 'link_unauthorized', status: 401 });
    if (!response.ok) throw new N0tsError(`服务器返回 ${response.status}`, { code: 'link_error', status: response.status });
    return response.json().catch(() => ({}));
  }
}

function parseFrame(raw) {
  let event = 'message';
  const dataLines = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') dataLines.push(value);
  }
  if (!dataLines.length) return null;
  try {
    return { event, data: JSON.parse(dataLines.join('\n')) };
  } catch {
    return { event, data: dataLines.join('\n') };
  }
}
