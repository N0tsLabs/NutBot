/**
 * 对端 HTTP 服务：只处理 `/peer/*`。
 *
 * 与 UI 的 `/api/*` 分开是刻意的：
 *   /peer/*  面向局域网里的其它设备，除配对与 hello 外都必须带 HMAC 签名；
 *   /api/*   面向本机界面，用 UI 令牌。
 * 这样即使把端口暴露在局域网，能做什么也由签名边界决定。
 */
import { createLogger } from '../core/logger.js';
import { N0tsError, badRequest, forbidden, notFound } from '../core/errors.js';
import { VERSION, currentEpoch, keyForEpoch } from '../core/config.js';
import { verifySignature } from './pairing.js';
import { sendJson } from './http.js';
import { checkPeerRpc } from './peer-rpc-policy.js';
import { assertCan, rpcActionOf } from './device-roles.js';
import { REKEY_PATH, applyPushedPackage } from './rekey.js';

export class PeerServer {
  /**
   * @param {{ settings: any, state: any, core?: any, memory: any, tasks: any, blobs?: any, nonces: any, logger?: any, linkServer?: any, localFetch?: Function, audit?: any, onRekeyApplied?: (applied: any) => void }} options
   */
  constructor(options) {
    this.settings = options.settings;
    this.state = options.state;
    this.core = options.core || null;
    this.memory = options.memory;
    this.tasks = options.tasks;
    this.blobs = options.blobs;
    this.nonces = options.nonces;
    this.linkServer = options.linkServer || null;
    this.localFetch = options.localFetch || null;
    this.audit = options.audit || null;
    this.onRekeyApplied = options.onRekeyApplied || null;
    this.logger = options.logger || createLogger('peer');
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
      let accepted = 0;
      // 对端日志已经压缩、游标追不上时，会把物化快照推过来。
      if (body?.snapshot) accepted += this.memory.ingestSnapshot(body.snapshot).accepted;
      if (ops.length) accepted += this.memory.ingest(ops).accepted;
      const incomingCount = ops.length + (body?.snapshot ? 1 : 0);
      if (incomingCount || accepted) {
        this.logger?.info?.('同步接收', {
          from: deviceId,
          since,
          incomingOps: ops.length,
          snapshot: Boolean(body?.snapshot),
          accepted,
        });
      }
      const slice = this.memory.since(since, 300);
      if (slice.needSnapshot) {
        // 不能把 lastSeq 直接跳到 baseSeq 让对端“假装追上”；必须把快照一起带回去。
        const snapshot = this.memory.snapshot();
        this.logger?.info?.('同步下发快照', { to: deviceId, since, latestSeq: snapshot.latestSeq, accepted });
        sendJson(res, 200, {
          ok: true,
          version: VERSION,
          ops: [],
          snapshot,
          lastSeq: snapshot.latestSeq,
          latestSeq: snapshot.latestSeq,
          hasMore: false,
          accepted,
        });
        return true;
      }
      const lastSeq = slice.ops.length ? slice.ops[slice.ops.length - 1].seq : Math.max(since, this.memory.oplog.baseSeq);
      if (slice.ops.length || slice.hasMore) {
        this.logger?.info?.('同步下发', {
          to: deviceId,
          since,
          outgoingOps: slice.ops.length,
          lastSeq,
          latestSeq: this.memory.oplog.latestSeq,
          hasMore: Boolean(slice.hasMore),
        });
      }
      sendJson(res, 200, {
        ok: true,
        version: VERSION,
        ops: slice.ops,
        lastSeq,
        latestSeq: this.memory.oplog.latestSeq,
        hasMore: Boolean(slice.hasMore),
        accepted,
      });
      return true;
    }

    if (path === '/peer/rotate-device-key' && req.method === 'POST') {
      // 设备轮换自己的 X25519 公钥：只有当对方的新公钥确实和记录里的旧公钥不同时才更新名册。
      const body = parseJson(rawBody);
      const device = this.state.device(deviceId);
      const publicKey = String(body?.publicKey || '');
      if (!device) throw notFound('设备不在名册里');
      if (!/^[A-Za-z0-9+/=]{40,200}$/.test(publicKey)) throw badRequest('公钥格式非法');
      if (device.publicKey !== publicKey) {
        this.state.upsertDevice({ ...device, publicKey, keyRotatedAt: new Date().toISOString() });
        this.audit?.append?.({
          actor: `peer:${deviceId}`,
          action: 'peer.device_key_rotated',
          target: deviceId,
          detail: { previousPublicKey: device.publicKey || '', publicKey },
        });
      }
      sendJson(res, 200, { ok: true, publicKey });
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
      const method = String(body?.method || 'GET').toUpperCase();
      // 服务器模式：支持 target 路由；局域网直连：只在本机执行。
      if (this.linkServer) {
        if (!body?.target) throw badRequest('缺少 target');
        if (body.enc) {
          // 端到端加密：服务器只转发密文，既不解密也不判断内容。
          // 内容白名单由目标设备解密后再校验（见 link-client.handleEncryptedRpc）。
          const result = await this.linkServer.rpc(body.target, 'POST', '/peer/rpc', undefined, {
            enc: body.enc,
            from: body.from,
          });
          sendJson(res, 200, result);
          return true;
        }
        if (!body.path) throw badRequest('缺少 path');
        this.assertRpcAllowed(method, body.path, deviceId);
        this.assertRoleAllowed(method, body.path, deviceId);
        const result = await this.linkServer.rpc(body.target, method, body.path, body.body, { from: deviceId });
        sendJson(res, 200, result);
        return true;
      }
      if (!body?.path) throw badRequest('缺少 path');
      this.assertRpcAllowed(method, body.path, deviceId);
      this.assertRoleAllowed(method, body.path, deviceId);
      if (!this.localFetch) throw notFound('当前设备不支持中继');
      // 让本机 API 的审计知道这是远端设备发起的，别记成 actor: local。
      const result = await this.localFetch(body.path, method, body.body, { actor: `peer:${deviceId}` });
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
      this.assertRoleAllowed('POST', '/api/tasks', deviceId);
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

  /**
   * 中继白名单：配对设备不是本机用户，只能调用跨设备明确需要的接口。
   * @param {string} method
   * @param {string} path
   * @param {string} from 发起方设备 ID（审计用）
   */
  assertRpcAllowed(method, path, from) {
    const allowed = checkPeerRpc(method, path);
    if (allowed.ok) return;
    this.logger?.warn?.('跨设备调用被拒绝', { from, method, path: String(path).slice(0, 200), code: allowed.code });
    // 越权尝试必须留痕：否则「谁试过调管理接口」在审计里完全看不见。
    this.audit?.append?.({
      actor: `peer:${from}`,
      action: 'peer.rpc.denied',
      target: String(path).slice(0, 200),
      ok: false,
      detail: { method, code: allowed.code, message: allowed.message },
    });
    throw forbidden(allowed.message, allowed.code);
  }

  /** 设备权限角色（full/member/read）：只读/普通成员不能跨设备遥控或改共享配置。 */
  assertRoleAllowed(method, path, from) {
    try {
      assertCan(this.core || this.state, from, rpcActionOf(method, path), this.settings?.device?.id || '');
    } catch (err) {
      if (err?.code !== 'device_readonly' && err?.code !== 'device_forbidden') throw err;
      this.logger?.warn?.('设备权限角色拒绝跨设备调用', { from, method, path: String(path).slice(0, 120), code: err.code });
      this.audit?.append?.({
        actor: `peer:${from}`,
        action: 'peer.rpc.role_denied',
        target: String(path).slice(0, 200),
        ok: false,
        detail: { method, code: err.code, message: err.message },
      });
      throw err;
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
