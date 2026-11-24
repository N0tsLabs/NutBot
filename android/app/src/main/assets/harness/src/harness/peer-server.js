/**
 * 对端 HTTP 服务：只处理 `/peer/*`。
 *
 * 与 UI 的 `/api/*` 分开是刻意的：
 *   /peer/*  面向局域网里的其它设备，除配对与 hello 外都必须带 HMAC 签名；
 *   /api/*   面向本机界面，用 UI 令牌。
 * 这样即使把端口暴露在局域网，能做什么也由签名边界决定。
 */
import { createLogger } from '../core/logger.js';
import { N0tsError, badRequest, notFound } from '../core/errors.js';
import { VERSION, currentEpoch, keyForEpoch } from '../core/config.js';
import { acceptPair, normalizeDevice, verifySignature } from './pairing.js';
import { sendJson } from './http.js';
import { REKEY_PATH, applyPushedPackage } from './rekey.js';

const PAIR_WINDOW_MS = 10 * 60 * 1000;
const PAIR_MAX_ATTEMPTS = 20;

export class PeerServer {
  /**
   * @param {{ settings: any, state: any, memory: any, tasks: any, blobs?: any, codeStore: any, nonces: any, logger?: any, linkServer?: any, localFetch?: Function, onRekeyApplied?: (applied: any) => void, joinRequests?: any, onJoinRequest?: (request: any) => void }} options
   */
  constructor(options) {
    this.settings = options.settings;
    this.state = options.state;
    this.memory = options.memory;
    this.tasks = options.tasks;
    this.blobs = options.blobs;
    this.codeStore = options.codeStore;
    this.nonces = options.nonces;
    this.linkServer = options.linkServer || null;
    this.localFetch = options.localFetch || null;
    this.onRekeyApplied = options.onRekeyApplied || null;
    this.joinRequests = options.joinRequests || null;
    this.onJoinRequest = options.onJoinRequest || null;
    this.logger = options.logger || createLogger('peer');
    /** @type {Map<string, { count: number, resetAt: number }>} */
    this.pairAttempts = new Map();
    /** @type {Map<string, { count: number, resetAt: number }>} */
    this.joinRequestAttempts = new Map();
  }

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {URL} url
   * @param {Buffer} rawBody
   */
  async handle(req, res, url, rawBody) {
    const path = url.pathname;

    if (path === '/peer/hello' && req.method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        harnessId: this.settings.harnessId,
        deviceId: this.settings.device.id,
        name: this.settings.device.name,
        version: VERSION,
        time: new Date().toISOString(),
      });
      return true;
    }

    if (path === '/peer/pair' && req.method === 'POST') {
      this.guardPairRate(req);
      const body = parseJson(rawBody);
      const result = acceptPair({
        body,
        codeStore: this.codeStore,
        state: this.state,
        settings: this.settings,
        logger: this.logger,
      });
      sendJson(res, 200, result);
      return true;
    }

    if (path === '/peer/join-request' && req.method === 'POST') {
      this.guardJoinRequestRate(req);
      if (!this.joinRequests) throw notFound('加入请求未启用');
      if (this.settings.mode === 'server') {
        throw new N0tsError('这是服务器，请返回上一步选择「连接服务器」，用地址+密码加入', {
          code: 'server_join_requires_password',
          status: 400,
        });
      }
      if (this.settings.mode === 'client') throw badRequest('客户端不能接收加入请求，请在服务器或局域网主设备上操作');
      const body = parseJson(rawBody);
      const device = normalizeDevice(body?.device);
      if (!device?.publicKey) throw badRequest('请求缺少设备公钥，请升级另一台设备');
      if (!device.endpoint) throw badRequest('请求缺少设备地址');
      const request = this.joinRequests.create({ device, ip: requestIp(req) });
      this.onJoinRequest?.(request);
      sendJson(res, 200, {
        ok: true,
        requestId: request.id,
        expiresAt: request.expiresAt,
        server: {
          id: this.settings.device.id,
          name: this.settings.device.name,
          publicKey: this.settings.deviceKey?.publicKey || '',
        },
      });
      return true;
    }

    const joinMatch = /^\/peer\/join-request\/([A-Za-z0-9_-]{10,64})$/.exec(path);
    if (joinMatch && req.method === 'GET') {
      if (!this.joinRequests) throw notFound('加入请求未启用');
      sendJson(res, 200, this.joinRequests.poll(joinMatch[1], url.searchParams.get('deviceId')));
      return true;
    }

    if (!path.startsWith('/peer/')) return false;

    const deviceIds = new Set(this.state.devices().map((device) => device.id));
    const signedPath = `${url.pathname}${url.search}`;
    const isRekey = path === REKEY_PATH;
    const epoch = Number(req.headers['x-n0ts-epoch']) >= 1 ? Number(req.headers['x-n0ts-epoch']) : 1;
    const current = currentEpoch(this.settings);
    if (epoch > current) {
      // 对方已经换到更新的 epoch：本机还没同步到，等下一轮即可，不要反复重试。
      throw new N0tsError('对端密钥比本机新，稍后会自动追上', { code: 'peer_key_ahead', status: 409 });
    }
    if (!isRekey && epoch < current) {
      throw new N0tsError('本机已轮换共享密钥，请先更新密钥', { code: 'peer_rekey_required', status: 401 });
    }
    const key = isRekey ? keyForEpoch(this.settings, epoch) : this.settings.key;
    if (!key) {
      throw new N0tsError('这个 epoch 的密钥已过期，请重新配对', { code: 'peer_key_expired', status: 401 });
    }
    const { deviceId } = verifySignature({
      key,
      req,
      path: signedPath,
      rawBody,
      nonces: this.nonces,
      allowedDeviceIds: deviceIds,
    });

    // 对端可能换了 IP：顺手修正名册里的地址，避免 DHCP 之后永久失联。
    this.refreshEndpoint(deviceId, req);

    if (isRekey && req.method === 'POST') {
      const body = parseJson(rawBody);
      // 主动推送：发起方带着属于本机的密封包，收到就换钥。
      if (body?.package) {
        let applied = null;
        try {
          applied = applyPushedPackage({
            settings: this.settings,
            state: this.state,
            from: deviceId,
            packageEnvelope: body.package,
          });
        } catch (err) {
          // 重复推送不是错误：对方只是没收到上一次的确认。
          if (err.code !== 'rekey_stale_epoch') throw err;
        }
        if (applied) {
          if (body.packages && typeof body.packages === 'object') {
            this.settings.rekey = {
              epoch: applied.epoch,
              by: applied.by,
              at: new Date().toISOString(),
              packages: body.packages,
            };
          }
          this.onRekeyApplied?.(applied);
          this.logger?.info?.('已应用新的共享密钥', { epoch: applied.epoch, by: deviceId });
        }
        sendJson(res, 200, { ok: true, epoch: applied?.epoch || currentEpoch(this.settings), applied: Boolean(applied) });
        return true;
      }
      const pkg = this.settings.rekey?.packages?.[deviceId];
      if (!pkg) {
        throw new N0tsError('没有给这台设备准备新密钥，请重新配对', { code: 'rekey_no_package', status: 409 });
      }
      sendJson(res, 200, {
        ok: true,
        epoch: this.settings.rekey.epoch,
        by: this.settings.rekey.by,
        package: pkg,
        packages: this.settings.rekey.packages || null,
      });
      return true;
    }

    if (path === '/peer/sync' && req.method === 'POST') {
      const body = parseJson(rawBody);
      const since = Number(body?.since) || 0;
      const ops = Array.isArray(body?.ops) ? body.ops : [];
      const ingested = ops.length ? this.memory.ingest(ops) : { accepted: 0, rejected: 0 };
      const slice = this.memory.since(since, 300);
      const lastSeq = slice.ops.length ? slice.ops[slice.ops.length - 1].seq : Math.max(since, this.memory.oplog.baseSeq);
      sendJson(res, 200, {
        ok: true,
        version: VERSION,
        ops: slice.ops,
        lastSeq,
        latestSeq: this.memory.oplog.latestSeq,
        hasMore: Boolean(slice.hasMore),
        accepted: ingested.accepted,
      });
      return true;
    }

    if (path === '/peer/cluster' && req.method === 'GET') {
      if (this.linkServer) {
        sendJson(res, 200, this.linkServer.cluster());
      } else {
        sendJson(res, 200, { ok: true, devices: this.state.devices() });
      }
      return true;
    }

    if (path === '/peer/rpc' && req.method === 'POST') {
      const body = parseJson(rawBody);
      // 服务器模式：支持 target 路由；局域网直连：只在本机执行。
      if (this.linkServer) {
        if (!body?.target) throw badRequest('缺少 target');
        if (body.enc) {
          // 端到端加密：服务器只转发密文，既不解密也不判断内容。
          const result = await this.linkServer.rpc(body.target, 'POST', '/peer/rpc', undefined, {
            enc: body.enc,
            from: body.from,
          });
          sendJson(res, 200, result);
          return true;
        }
        if (!body.path) throw badRequest('缺少 path');
        const result = await this.linkServer.rpc(body.target, body.method || 'GET', body.path, body.body);
        sendJson(res, 200, result);
        return true;
      }
      if (!body?.path) throw badRequest('缺少 path');
      if (!this.localFetch) throw notFound('当前设备不支持中继');
      const result = await this.localFetch(body.path, body.method || 'GET', body.body);
      sendJson(res, 200, result);
      return true;
    }

    if (path === '/peer/tasks' && req.method === 'GET') {
      const limit = Number(url.searchParams.get('limit')) || 30;
      sendJson(res, 200, {
        ok: true,
        tasks: this.tasks.list({ limit }).map((task) => ({ ...task, deviceId: this.settings.device.id, deviceName: this.settings.device.name })),
        stats: this.tasks.stats(),
      });
      return true;
    }

    if (path === '/peer/tasks' && req.method === 'POST') {
      const body = parseJson(rawBody);
      const task = this.tasks.create({ ...body, deviceId: this.settings.device.id }, `peer:${deviceId}`);
      sendJson(res, 200, { ok: true, task: { ...task, deviceId: this.settings.device.id, deviceName: this.settings.device.name } });
      return true;
    }

    const taskMatch = /^\/peer\/tasks\/([^/]+)(?:\/(cancel|approve))?$/.exec(path);
    if (taskMatch) {
      const id = decodeURIComponent(taskMatch[1]);
      const action = taskMatch[2];
      if (!action && req.method === 'GET') {
        const task = this.tasks.publicView(this.tasks.get(id), 200);
        sendJson(res, 200, { ok: true, task: { ...task, deviceId: this.settings.device.id, deviceName: this.settings.device.name } });
        return true;
      }
      if (action === 'cancel' && req.method === 'POST') {
        sendJson(res, 200, { ok: true, task: this.tasks.cancel(id, `peer:${deviceId}`) });
        return true;
      }
      if (action === 'approve' && req.method === 'POST') {
        sendJson(res, 200, { ok: true, task: this.tasks.approve(id, `peer:${deviceId}`) });
        return true;
      }
    }

    if (path === '/peer/blob' && req.method === 'POST') {
      if (!this.blobs) throw notFound('附件功能未启用');
      const result = await this.blobs.put(rawBody);
      sendJson(res, 200, { ok: true, ...result });
      return true;
    }

    const blobMatch = /^\/peer\/blob\/([a-f0-9]{64})$/.exec(path);
    if (blobMatch && req.method === 'GET') {
      if (!this.blobs) throw notFound('附件功能未启用');
      const buffer = this.blobs.read(blobMatch[1]);
      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': buffer.length,
        'cache-control': 'public, max-age=31536000, immutable',
      });
      res.end(buffer);
      return true;
    }

    sendJson(res, 404, { ok: false, error: { code: 'peer_not_found', message: `未知对端接口 ${req.method} ${path}` } });
    return true;
  }

  guardJoinRequestRate(req) {
    const ip = req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const record = this.joinRequestAttempts.get(ip) || { count: 0, resetAt: now + PAIR_WINDOW_MS };
    if (record.resetAt < now) {
      record.count = 0;
      record.resetAt = now + PAIR_WINDOW_MS;
    }
    record.count += 1;
    this.joinRequestAttempts.set(ip, record);
    if (record.count > PAIR_MAX_ATTEMPTS) {
      throw Object.assign(new Error('加入请求过于频繁，请稍后再试'), { status: 429, code: 'rate_limited' });
    }
  }

  guardPairRate(req) {    const ip = req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const record = this.pairAttempts.get(ip) || { count: 0, resetAt: now + PAIR_WINDOW_MS };
    if (record.resetAt < now) {
      record.count = 0;
      record.resetAt = now + PAIR_WINDOW_MS;
    }
    record.count += 1;
    this.pairAttempts.set(ip, record);
    if (record.count > PAIR_MAX_ATTEMPTS) {
      throw Object.assign(new Error('配对请求过于频繁，请稍后再试'), { status: 429, code: 'rate_limited' });
    }
  }

  refreshEndpoint(deviceId, req) {
    const device = this.state.device(deviceId);
    if (!device) return;
    const remote = req.socket?.remoteAddress;
    if (!remote) return;
    if (device.endpoint && !/127\.0\.0\.1|0\.0\.0\.0|localhost/.test(device.endpoint)) return;
    const normalized = remote.replace(/^::ffff:/, '');
    if (!normalized) return;
    try {
      const port = device.endpoint ? new URL(device.endpoint).port : '';
      this.state.upsertDevice({ ...device, endpoint: `http://${normalized}:${port || this.settings.network.port}` });
    } catch {
      /* 地址不规范就忽略 */
    }
  }
}

function parseJson(raw) {
  if (!raw || !raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw badRequest('请求体不是合法 JSON');
  }
}

function requestIp(req) {
  return String(req?.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}
