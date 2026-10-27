/**
 * 本机服务：一个端口同时承载 UI API、SSE、静态页面和设备间 /peer 接口。
 *
 * 没有「服务器」概念：它只是这个桌面应用的内核，随应用启动、随应用退出。
 * 端口优先用 17890，被占用就往后找，找不到就用系统分配 —— 这样多开两个实例
 * （比如同一台机器上做测试）也不会互相打架。
 */
import { createServer } from 'node:http';
import { readBody, sendJson } from './http.js';
import { HarnessCore } from './core.js';
import { createApi, serveStatic } from './api.js';
import { createLogger } from '../core/logger.js';
import { N0tsError } from '../core/errors.js';
import { DEFAULT_PORT } from '../core/config.js';

const PEER_BODY_LIMIT = 32 * 1024 * 1024;
const API_BODY_LIMIT = 8 * 1024 * 1024;

/**
 * @param {{ home?: string, port?: number, host?: string, logger?: any }} [options]
 */
export async function startHarness(options = {}) {
  const logger = options.logger || createLogger('app');
  const core = new HarnessCore({ home: options.home, logger });
  const api = createApi(core);

  const server = createServer((req, res) => {
    const started = Date.now();
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    handleRequest(req, res, url, core, api)
      .catch((err) => {
        logger.error('请求失败', { path: url.pathname, error: err.message });
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: { code: 'internal', message: '内部错误' } });
        else res.end();
      })
      .finally(() => {
        if (process.env.N0TS_DEBUG_HTTP) {
          logger.debug('http', { method: req.method, path: url.pathname, ms: Date.now() - started });
        }
      });
  });

  server.requestTimeout = 0;
  server.timeout = 0;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 70_000;

  const host = options.host || core.settings?.network?.host || process.env.N0TS_HOST || '0.0.0.0';
  const desiredPort = Number(options.port ?? process.env.N0TS_PORT ?? core.port) || DEFAULT_PORT;
  const { port } = await listenWithFallback(server, host, desiredPort);
  core.updatePort(port);

  await core.boot();

  const url = core.endpoint(port);
  logger.info(`坚果助手已启动  ${url}`, { home: core.home, device: core.settings?.device?.name || '未初始化' });

  let closing = null;
  async function close() {
    if (closing) return closing;
    closing = (async () => {
      await core.close();
      server.closeIdleConnections?.();
      const force = setTimeout(() => server.closeAllConnections?.(), 400);
      force.unref?.();
      await new Promise((resolve) => server.close(resolve));
      clearTimeout(force);
    })();
    return closing;
  }

  return { core, server, port, url, close };
}

async function handleRequest(req, res, url, core, api) {
  const isPeer = url.pathname.startsWith('/peer/');
  const isApi = url.pathname.startsWith('/api/');

  if (!isPeer && !isApi) {
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url.pathname);
    sendJson(res, 405, { ok: false, error: { code: 'method_not_allowed', message: '不支持的请求方法' } });
    return true;
  }

  const hasBody = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  const raw = hasBody ? await readBody(req, isPeer ? PEER_BODY_LIMIT : API_BODY_LIMIT) : Buffer.alloc(0);

  if (isPeer) {
    if (!core.activated || !core.peerServer) {
      sendJson(res, 503, { ok: false, error: { code: 'not_ready', message: '这台设备还没有加入 Harness' } });
      return true;
    }
    return core.peerServer.handle(req, res, url, raw);
  }

  return api.handle(req, res, url, raw);
}

function listenWithFallback(server, host, preferred) {
  const candidates = [preferred, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((delta) => preferred + delta), 0];
  return tryListen(server, host, candidates, 0);
}

async function tryListen(server, host, candidates, index) {
  if (index >= candidates.length) {
    throw new N0tsError(`无法监听 ${host}`, { code: 'listen_failed' });
  }
  const port = candidates[index];
  try {
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
  } catch (err) {
    if (err.code === 'EADDRINUSE' || err.code === 'EACCES') {
      if (port === 0) throw new N0tsError(`端口被占用且无法自动分配：${err.message}`, { code: 'port_unavailable' });
      return tryListen(server, host, candidates, index + 1);
    }
    throw err;
  }
  const address = server.address();
  return { port: typeof address === 'object' && address ? address.port : port };
}

export { HarnessCore };
