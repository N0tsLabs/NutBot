/**
 * 本机服务：一个端口同时承载 UI API、SSE、静态页面和设备间 /peer 接口。
 *
 * 没有「服务器」概念：它只是这个桌面应用的内核，随应用启动、随应用退出。
 * 端口优先用 17890，被占用就往后找，找不到就用系统分配 —— 这样多开两个实例
 * （比如同一台机器上做测试）也不会互相打架。
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBody, sendJson } from './http.js';
import { HarnessCore } from './core.js';
import { createApi, serveStatic } from './api.js';
import { createLogger, initFileLogging } from '../core/logger.js';
import { N0tsError } from '../core/errors.js';
import { DEFAULT_PORT } from '../core/config.js';

const PEER_BODY_LIMIT = 32 * 1024 * 1024;
const API_BODY_LIMIT = 8 * 1024 * 1024;

/**
 * @param {{ home?: string, appDir?: string, port?: number, host?: string, logger?: any, init?: any, password?: string, resetPassword?: boolean, strictPort?: boolean, lock?: boolean }} [options]
 */
export async function startHarness(options = {}) {
  const logger = options.logger || createLogger('app');
  const core = new HarnessCore({ home: options.home, appDir: options.appDir, logger });
  // 同一个数据目录只允许一个进程写，避免 PM2 双开/重复启动写坏 oplog。
  const releaseLock = options.lock === false ? null : acquireLock(core.paths.home);
  // 桌面版没有控制台，日志必须落盘；CLI/服务器模式同样受益。
  initFileLogging(core.paths.logsDir);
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
  // port: 0 是合法的「让系统分配」，不能被 || 吞掉（测试并发时尤其重要）。
  const requestedPort = options.port ?? process.env.N0TS_PORT ?? core.port;
  const desiredPort = requestedPort === undefined || requestedPort === null || requestedPort === ''
    ? DEFAULT_PORT
    : Number(requestedPort);
  const { port } = await listenWithFallback(server, host, desiredPort, { strict: options.strictPort });
  core.updatePort(port);

  try {
    if (!core.initialized && options.init) {
      await core.initialize(options.init);
    } else {
      await core.boot();
    }

    if (core.initialized && options.password) {
      core.setServerPassword(options.password, { reset: Boolean(options.resetPassword) });
    }
    if (core.initialized && options.init?.publicUrl) {
      core.setPublicUrl(options.init.publicUrl);
    }
    if (core.initialized && core.mode === 'server' && !core.settings.joinSalt) {
      throw new N0tsError('主机模式还没有密码，请用 --password 设置（或 --reset-password 重置）', {
        code: 'server_password_unset',
        status: 400,
      });
    }

    // 即使还没创建 Harness，也先开启局域网发现，加入时才能看到附近设备。
    core.startDiscovery();
  } catch (err) {
    // 监听已经建立：初始化失败时必须释放端口，否则进程会挂着一个空服务器不退出。
    await new Promise((resolve) => server.close(resolve));
    releaseLock?.();
    throw err;
  }

  const url = core.endpoint(port);
  logger.info(`坚果助手已启动  ${url}`, { home: core.home, device: core.settings?.device?.name || '未初始化' });

  // 限流表按 IP 增长，长时间公网运行必须定期清理，否则内存会慢慢涨。
  const limiterCleanup = setInterval(() => {
    const limiters = [
      core.rateLimit?.login,
      core.rateLimit?.loginFail,
      core.rateLimit?.phonePair,
      core.joinService?.joinLimiter,
      core.joinService?.joinFailLimiter,
      core.linkServer?.joinLimiter,
      core.linkServer?.joinFailLimiter,
    ];
    for (const limiter of limiters) {
      try { limiter?.cleanup?.(); } catch { /* ignore */ }
    }
  }, 10 * 60 * 1000);
  limiterCleanup.unref?.();

  let closing = null;
  async function close() {
    if (closing) return closing;
    closing = (async () => {
      clearInterval(limiterCleanup);
      await core.close();
      server.closeIdleConnections?.();
      const force = setTimeout(() => server.closeAllConnections?.(), 400);
      force.unref?.();
      await new Promise((resolve) => server.close(resolve));
      clearTimeout(force);
      releaseLock?.();
    })();
    return closing;
  }

  return { core, server, port, url, close };
}

async function handleRequest(req, res, url, core, api) {
  const isPeer = url.pathname.startsWith('/peer/');
  const isApi = url.pathname.startsWith('/api/');
  const isJoin = url.pathname.startsWith('/join/');
  const isLink = url.pathname.startsWith('/link/');

  // 单机/客户端设备只允许本机访问界面；远程网页入口只在服务器模式开放。
  if (!isPeer && !isJoin && !isLink && shouldBlockRemoteUi({
    mode: core.mode,
    address: req.socket?.remoteAddress,
    pathname: url.pathname,
    initialized: core.initialized,
  })) {
    if (isApi) {
      sendJson(res, 403, {
        ok: false,
        error: { code: 'remote_ui_disabled', message: '这台设备已连主机，请用主机的地址打开中控台' },
      });
    } else {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('这台设备已连主机，请用主机的地址打开中控台。');
    }
    return true;
  }

  if (!isPeer && !isApi && !isJoin && !isLink) {
    // 部署后的固定入口：老地址 /office、/console 直接进中控台（登录仍由软件处理）。
    if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/office' || url.pathname === '/console')) {
      res.writeHead(302, { location: '/command-deck.html' });
      res.end();
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url.pathname);
    sendJson(res, 405, { ok: false, error: { code: 'method_not_allowed', message: '不支持的请求方法' } });
    return true;
  }

  const hasBody = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  const raw = hasBody ? await readBody(req, isPeer || isLink ? PEER_BODY_LIMIT : API_BODY_LIMIT) : Buffer.alloc(0);

  if (isJoin || isLink) {
    const joinServer = core.linkServer || core.joinService;
    if (!core.activated || !joinServer) {
      sendJson(res, 404, { ok: false, error: { code: 'not_found', message: '这台设备没有开启密码加入' } });
      return true;
    }
    try {
      if (isJoin) return joinServer.handleJoin(req, res, url, raw);
      const token = extractBearer(req);
      return core.linkServer.handleLink(req, res, url, raw, token);
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, err.status || 500, {
          ok: false,
          error: { code: err.code || 'internal', message: err.message || '内部错误' },
        });
      }
      return true;
    }
  }

  if (isPeer) {
    if (!core.activated || !core.peerServer) {
      sendJson(res, 503, { ok: false, error: { code: 'not_ready', message: '这台设备还没有加入 Harness' } });
      return true;
    }
    // 设备间调用也要保留业务状态码（例如 404 批准已失效），不能一律 500。
    try {
      return await core.peerServer.handle(req, res, url, raw);
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, err.status || 500, {
          ok: false,
          error: { code: err.code || 'internal', message: err.message || '内部错误' },
        });
      } else {
        res.end();
      }
      return true;
    }
  }

  return api.handle(req, res, url, raw);
}

function extractBearer(req) {
  const header = req.headers.authorization;
  if (header?.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return '';
}

function listenWithFallback(server, host, preferred, options = {}) {
  if (options.strict) {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        if (err?.code === 'EADDRINUSE') {
          reject(new N0tsError(`端口 ${preferred} 已被占用；服务器模式请换端口或先停掉占用的进程`, {
            code: 'port_in_use',
            status: 409,
          }));
        } else {
          reject(err);
        }
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(preferred, host);
    }).then(() => {
      const address = server.address();
      return { port: typeof address === 'object' && address ? address.port : preferred };
    });
  }
  const candidates = [preferred, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((delta) => preferred + delta), 0];
  return tryListen(server, host, candidates, 0);
}

const activeHomes = new Set();

/** Linux/Android 每次重启都会换 boot_id；用来识别「重启后 PID 被别的进程复用」的假锁。 */
function bootId() {
  try {
    return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  } catch {
    return '';
  }
}

/** /proc/<pid>/stat 的第 22 个字段（starttime），用于识别同一 boot 内的 PID 复用。 */
function processStart(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const end = stat.lastIndexOf(')');
    if (end < 0) return '';
    return String(stat.slice(end + 2).split(/\s+/)[19] || '');
  } catch {
    return '';
  }
}

/** 同一个数据目录只允许一个进程；崩溃/重启留下的 stale lock 会被接管。 */
function acquireLock(home) {
  if (activeHomes.has(home)) {
    throw new N0tsError(`这个数据目录已经有实例在跑：${home}`, { code: 'already_running', status: 409 });
  }
  const file = join(home, 'n0ts.lock');
  if (existsSync(file)) {
    let pid = 0;
    let lockBoot = '';
    let lockStart = '';
    try {
      const parts = readFileSync(file, 'utf8').trim().split(/\s+/);
      pid = Number(parts[0]) || 0;
      lockBoot = parts[1] || '';
      lockStart = parts[2] || '';
    } catch {
      /* 锁文件不可读就当作 stale */
    }
    const currentBoot = bootId();
    const rebooted = Boolean(lockBoot && currentBoot && lockBoot !== currentBoot);
    if (pid && pid !== process.pid && !rebooted) {
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch (err) {
        alive = err?.code === 'EPERM';
      }
      if (alive && lockStart) {
        const currentStart = processStart(pid);
        if (currentStart && currentStart !== lockStart) alive = false;
      }
      // 老版本锁文件只有 PID：重启后 PID 可能被任意 App 复用，用 cmdline 再确认一次。
      if (alive && !lockStart) {
        try {
          const cmdline = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
          if (cmdline && !/libnode|n0ts|node/i.test(cmdline)) alive = false;
        } catch {
          /* 非 Linux 或无权读取，保持保守 */
        }
      }
      if (alive) {
        throw new N0tsError(`这个数据目录已经有实例在跑（PID ${pid}）：${home}`, {
          code: 'already_running',
          status: 409,
        });
      }
    }
  }
  writeFileSync(file, `${process.pid} ${bootId()} ${processStart(process.pid)}`.trim());
  activeHomes.add(home);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeHomes.delete(home);
    try {
      unlinkSync(file);
    } catch {
      /* 已经没了 */
    }
  };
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

/** 判断一个 socket 地址是不是本机回环。 */
export function isLoopback(address = '') {
  const value = String(address || '').trim().replace(/^::ffff:/i, '');
  return value === '127.0.0.1' || value === '::1' || value === 'localhost';
}

/**
 * 是否拒绝远程访问界面/本机 API。
 * 规则：
 * - 服务器模式、单机模式对外提供网页入口（仍需 uiToken 登录）；
 * - 已连主机的客户端不再单独对外，避免两个大脑，远程请用主机地址；
 * - 手机端接口自带令牌校验，不受此限制。
 */
export function shouldBlockRemoteUi({ mode = 'peer', address = '', env = process.env, pathname = '', initialized = true } = {}) {
  // 首次创建/加入前，初始化类接口只允许本机访问。否则局域网内任何人都能
  // 抢先 POST /api/harness/init 拿走 uiToken，或把这台设备加入自己的 Harness。
  if (initialized === false && /^\/api\/(harness\/init|server\/join|join|join\/check|setup\/)/.test(pathname)) {
    return !isLoopback(address);
  }
  if (mode === 'server' || mode === 'peer' || mode === 'local') return false;
  if (env.N0TS_ALLOW_REMOTE_UI === '1') return false;
  // 已连主机的设备：手机端只走这几个接口（配对 / 长轮询 / 回结果 / 聊天），它们各自带令牌校验。
  if (/^\/api\/phone\/(pair|poll|result|inbound|panel|blob)$/.test(pathname)) return false;
  return !isLoopback(address);
}

export { HarnessCore };
