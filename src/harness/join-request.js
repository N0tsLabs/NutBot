/**
 * 附近设备「请求加入」（免手输配对码）。
 *
 * 流程：
 *   B 在局域网发现 A → POST /peer/join-request（带自己的设备公钥）
 *   A 把请求挂起，等本机用户点「允许」→ 用 A 的私钥 + B 的公钥 ECDH 密封 Harness 凭据
 *   B 用 requestId 轮询 /peer/join-request/:id，拿到密文后解密、落盘、拉全量。
 *
 * 只适用于有交互界面的局域网主设备；服务器模式请用地址 + 密码加入。
 *
 * 安全边界：
 *   - requestId 是 18 字节随机串，且只对创建它的 deviceId 返回；
 *   - 密钥只以密文返回，局域网抓包看不到；主动 MITM 仍需要用户在 A 上确认设备名；
 *   - 请求 5 分钟过期，最多 20 条，按 IP 限流（PeerServer 负责）。
 */
import { N0tsError, badRequest, unauthorized } from '../core/errors.js';
import { randomToken } from '../core/ids.js';
import { currentEpoch } from '../core/config.js';
import { open, seal, sharedKey } from '../core/e2e.js';

const TTL_MS = 5 * 60 * 1000;
const MAX_REQUESTS = 20;
export const JOIN_REQUEST_SALT = 'n0ts-join-request-v1';

export class JoinRequestStore {
  constructor(options = {}) {
    this.ttlMs = options.ttlMs || TTL_MS;
    this.max = options.max || MAX_REQUESTS;
    /** @type {Map<string, any>} */
    this.items = new Map();
  }

  cleanup() {
    const now = Date.now();
    for (const [id, item] of this.items) {
      if (item.expiresAt < now) this.items.delete(id);
    }
    if (this.items.size > this.max) {
      for (const id of [...this.items.keys()].slice(0, this.items.size - this.max)) this.items.delete(id);
    }
  }

  create(input) {
    this.cleanup();
    const id = randomToken(18);
    const item = {
      id,
      device: input.device,
      ip: input.ip || '',
      status: 'pending',
      payload: null,
      createdAt: new Date().toISOString(),
      expiresAt: Date.now() + this.ttlMs,
    };
    this.items.set(id, item);
    return this.view(item);
  }

  get(id) {
    this.cleanup();
    return this.items.get(String(id || '')) || null;
  }

  view(item) {
    return {
      id: item.id,
      device: {
        id: item.device.id,
        name: item.device.name,
        platform: item.device.platform,
        endpoint: item.device.endpoint,
        publicKey: item.device.publicKey,
      },
      ip: item.ip,
      status: item.status,
      createdAt: item.createdAt,
      expiresAt: new Date(item.expiresAt).toISOString(),
    };
  }

  list() {
    this.cleanup();
    return [...this.items.values()].map((item) => this.view(item));
  }

  approve(id, { settings, state }) {
    const item = this.get(id);
    if (!item) throw new N0tsError('加入请求不存在或已过期', { code: 'join_request_missing', status: 404 });
    if (item.status === 'rejected') throw badRequest('这条请求已被拒绝', 'join_request_rejected');
    const device = item.device;
    if (!device?.publicKey) throw badRequest('设备没有公钥，无法安全下发密钥', 'join_request_no_key');
    const key = sharedKey(settings.deviceKey.privateKey, device.publicKey, JOIN_REQUEST_SALT);
    const payload = seal(key, {
      harnessId: settings.harnessId,
      key: settings.key,
      keyEpoch: currentEpoch(settings),
      name: state.profile().name,
      createdAt: settings.createdAt,
    });
    item.status = 'approved';
    item.payload = payload;
    state.upsertDevice({ ...device, role: 'device' });
    return this.view(item);
  }

  reject(id) {
    const item = this.get(id);
    if (!item) throw new N0tsError('加入请求不存在或已过期', { code: 'join_request_missing', status: 404 });
    item.status = 'rejected';
    item.payload = null;
    return this.view(item);
  }

  /**
   * B 侧轮询。只有创建请求的那台设备能取到密文。
   * @param {string} id
   * @param {string} deviceId
   */
  poll(id, deviceId) {
    const item = this.get(id);
    if (!item) throw new N0tsError('加入请求不存在或已过期', { code: 'join_request_missing', status: 404 });
    if (String(deviceId || '') !== item.device.id) throw unauthorized('这条请求不属于这台设备', 'join_request_wrong_device');
    return {
      ok: true,
      status: item.status,
      ...(item.status === 'approved' ? { payload: item.payload } : {}),
      expiresAt: new Date(item.expiresAt).toISOString(),
    };
  }

  /** B 侧：解密 A 下发的凭据。 */
  static openPayload({ payload, privateKey, serverPublicKey, harnessName }) {
    const key = sharedKey(privateKey, serverPublicKey, JOIN_REQUEST_SALT);
    const data = open(key, payload);
    if (!data?.harnessId || !data?.key) throw new N0tsError('加入响应缺少 Harness 凭据', { code: 'join_request_bad_payload' });
    return { ...data, serverName: harnessName || '' };
  }
}
