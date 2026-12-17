/**
 * 共享密钥轮换（key rotation）。
 *
 * 背景：`harness.json` 里的 `key` 是 Harness 的长期共享密钥。设备被移除、备份泄漏或
 * 密钥截图外流之后，只删名册并不能阻止持有旧密钥的人冒充名册里的设备。轮换是唯一
 * 能真正吊销旧密钥的办法。
 *
 * 做法：
 *   1. 发起设备生成新密钥和新 epoch；
 *   2. 用设备级 X25519 密钥把新密钥分别密封给名册里每台设备（中继看不到明文）；
 *   3. 旧密钥进入 `retiredKeys`，只允许用于 `/peer/rekey` 这一个端点；
 *   4. 其它设备下一次同步会收到 `peer_rekey_required`，用旧密钥调用 `/peer/rekey`
 *      取回属于自己的密封包，换钥后重试同步；
 *   5. 离线设备重新上线时走同一条恢复路径，不需要重新配对。
 *
 * 边界：
 *   - 没有 `publicKey` 的旧设备无法收到新密钥，只能重新配对；
 *   - 客户端模式不能在本地发起轮换，应在服务器上做；
 *   - 旧密钥历史有上限（默认 10 个 epoch），太久没上线的设备需要重新配对。
 */
import { N0tsError } from '../core/errors.js';
import { open as openEnvelope, seal as sealEnvelope, sharedKey } from '../core/e2e.js';
import { randomToken } from '../core/ids.js';
import { currentEpoch, keyForEpoch } from '../core/config.js';
import { peerRequest } from './pairing.js';
import { generateDeviceKeys } from '../core/e2e.js';

export const REKEY_PATH = '/peer/rekey';
export const MAX_RETIRED_KEYS = 10;
export const DEVICE_KEY_ROTATE_PATH = '/peer/rotate-device-key';

/**
 * 设备密钥轮换（设备独立轮换自己的那一对 X25519 密钥，不重新配对）：
 *   1. 本机生成新设备密钥对；旧私钥进 `retiredDeviceKeys`（只保留最近 3 把，用于解历史密封包）；
 *   2. 新公钥写进共享名册 `device/<id>.publicKey`（随 op log 同步 —— 这是对名册的预期更新）；
 *   3. 向名册里在线的设备推送 `/peer/rotate-device-key`：对方检查发送方签名、更新名册缓存。
 * 私钥永远不出本机；即使旧私钥泄漏，泄漏者也只能解旧 epoch 的密封包，不能冒充新身份。
 */
/**
 * @param {{ settings?: any, state?: any, devices?: any[], endpoints?: Record<string,string>, fetchImpl?: any }} [options]
 */
export function rotateDeviceKey(options = {}) {
  /** @type {any} */
  const opts = options;
  const { settings, state, devices = [], endpoints = {}, fetchImpl } = opts;
  const next = generateDeviceKeys();
  const previous = settings.deviceKey ? { ...settings.deviceKey } : null;
  const self = settings.device.id;
  settings.deviceKey = next;
  settings.deviceKeyEpoch = (Number(settings.deviceKeyEpoch) || 1) + 1;
  settings.deviceKeyRotatedAt = new Date().toISOString();
  const retired = Array.isArray(settings.retiredDeviceKeys) ? settings.retiredDeviceKeys.slice() : [];
  if (previous?.privateKey) retired.push({ publicKey: previous.publicKey, privateKey: previous.privateKey, at: new Date().toISOString() });
  settings.retiredDeviceKeys = retired.slice(-3);
  return { next, previous, self };
}

/** 是否是「需要换钥」类错误，调用方据此触发一次恢复。 */
export function isRekeyError(err) {
  return Boolean(err && ['peer_rekey_required', 'peer_key_expired'].includes(err.code));
}

/**
 * 计算要发给各设备的密封包。调用前 settings 还是旧密钥。
 * @param {{ settings: any, devices: any[], selfId: string, sealFor: (deviceId: string, payload: any) => any }} options
 */
export function buildRekey(options) {
  const { settings, devices, selfId, sealFor } = options;
  const oldEpoch = currentEpoch(settings);
  const epoch = oldEpoch + 1;
  const key = randomToken(32);
  const packages = {};
  const skipped = [];

  for (const device of devices) {
    if (!device?.id || device.id === selfId) continue;
    if (!device.publicKey) {
      skipped.push({ id: device.id, name: device.name || device.id, reason: 'no_public_key' });
      continue;
    }
    let envelope = null;
    try {
      envelope = sealFor(device.id, {
        type: 'n0ts-rekey',
        harnessId: settings.harnessId,
        epoch,
        by: selfId,
        key,
      });
    } catch {
      envelope = null;
    }
    if (!envelope) {
      skipped.push({ id: device.id, name: device.name || device.id, reason: 'seal_failed' });
      continue;
    }
    packages[device.id] = envelope;
  }

  return { oldEpoch, epoch, key, packages, skipped };
}

/**
 * 把新密钥装进本机 settings（就地修改，调用方负责落盘）。
 * @param {{ settings: any, state: any, by: string, packageEnvelope: any, expectedEpoch?: number }} options
 */
export function applyRekeyPackage(options) {
  const { settings, state, by, packageEnvelope, expectedEpoch } = options;
  if (!settings?.deviceKey?.privateKey) {
    throw new N0tsError('本机没有设备密钥，无法接收新密钥', { code: 'rekey_no_device_key', status: 500 });
  }
  if (!by || typeof by !== 'string') throw new N0tsError('缺少换钥发起设备', { code: 'rekey_bad_sender' });
  const sender = state?.device?.(by);
  if (!sender?.publicKey) {
    throw new N0tsError('发起设备不在名册里或没有公钥，请重新配对', { code: 'rekey_bad_sender' });
  }
  const shared = sharedKey(settings.deviceKey.privateKey, sender.publicKey, settings.harnessId || '');
  const payload = openEnvelope(shared, packageEnvelope);
  if (payload?.type !== 'n0ts-rekey' || payload?.harnessId !== settings.harnessId) {
    throw new N0tsError('换钥包不属于这个 Harness', { code: 'rekey_wrong_harness' });
  }
  const epoch = Number(payload.epoch);
  if (!Number.isInteger(epoch) || epoch <= currentEpoch(settings)) {
    throw new N0tsError('换钥包 epoch 无效（可能已经应用过）', { code: 'rekey_stale_epoch' });
  }
  if (expectedEpoch && Number(expectedEpoch) !== epoch) {
    throw new N0tsError('换钥包 epoch 与响应不一致', { code: 'rekey_epoch_mismatch' });
  }
  if (payload.by && String(payload.by) !== String(by)) {
    throw new N0tsError('换钥包里的发起设备不一致', { code: 'rekey_sender_mismatch' });
  }
  if (!/^[A-Za-z0-9_-]{40,128}$/.test(String(payload.key || ''))) {
    throw new N0tsError('换钥包里的密钥格式非法', { code: 'rekey_bad_key' });
  }

  const retired = Array.isArray(settings.retiredKeys) ? settings.retiredKeys.slice() : [];
  retired.push({ epoch: currentEpoch(settings), key: settings.key });
  settings.retiredKeys = retired.slice(-MAX_RETIRED_KEYS);
  settings.key = payload.key;
  settings.keyEpoch = epoch;
  settings.rekey = { epoch, by, at: new Date().toISOString() };
  return { epoch, by, key: payload.key };
}

/**
 * 用旧密钥向对端要回自己的密封包，并换钥。
 * @param {{ settings: any, state: any, deviceId: string, endpoint: string, fetchImpl?: typeof fetch }} options
 */
export async function recoverKeyFrom(options) {
  const { settings, state, deviceId, endpoint, fetchImpl } = options;
  const response = await peerRequest({
    endpoint,
    key: settings.key,
    deviceId: settings.device.id,
    epoch: currentEpoch(settings),
    method: 'POST',
    path: REKEY_PATH,
    body: {},
    timeoutMs: 10_000,
    fetchImpl,
  });
  if (!response?.ok || !response.package) {
    throw new N0tsError('对端没有可用的新密钥包', { code: response?.error?.code || 'rekey_no_package', status: 409 });
  }
  const applied = applyRekeyPackage({
    settings,
    state,
    by: String(response.by || ''),
    packageEnvelope: response.package,
    expectedEpoch: response.epoch,
  });
  // 对端把整个 epoch 的密封包也带回来了：留着，方便给更旧的设备转发。
  if (response.packages && typeof response.packages === 'object') {
    settings.rekey = { epoch: applied.epoch, by: applied.by, at: new Date().toISOString(), packages: response.packages };
  }
  return applied;
}

/**
 * 主动把密封包推给在线 peer（失败不影响换钥，对方会在下次同步时自己恢复）。
 * @param {{ oldKey: string, oldEpoch: number, deviceId: string, packages: Record<string, any>, endpoints?: Record<string, string>, fetchImpl?: typeof fetch }} options
 */
export async function pushRekeyPackages(options) {
  const { oldKey, oldEpoch, deviceId, packages, endpoints = {}, fetchImpl } = options;
  const delivered = [];
  const failed = [];
  const offline = [];
  for (const [targetId, packageEnvelope] of Object.entries(packages)) {
    const endpoint = endpoints[targetId];
    if (!endpoint) {
      offline.push(targetId);
      continue;
    }
    try {
      await peerRequest({
        endpoint,
        key: oldKey,
        deviceId,
        epoch: oldEpoch,
        method: 'POST',
        path: REKEY_PATH,
        body: { package: packageEnvelope, packages, epoch: oldEpoch + 1, by: deviceId },
        timeoutMs: 8000,
        fetchImpl,
      });
      delivered.push(targetId);
    } catch (err) {
      failed.push({ id: targetId, error: err.message });
    }
  }
  return { delivered, failed, offline };
}

/** 服务器/peer 收到换钥包后直接应用；用于主动推送路径。 */
export function applyPushedPackage({ settings, state, from, packageEnvelope }) {
  if (!packageEnvelope) return null;
  return applyRekeyPackage({ settings, state, by: from, packageEnvelope });
}

export { currentEpoch, keyForEpoch };
