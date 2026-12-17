/**
 * 设备密钥轮换：生成新密钥对，旧私钥进 retiredDeviceKeys（最多 3 把），新公钥写进名册。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { rotateDeviceKey, DEVICE_KEY_ROTATE_PATH } from '../src/harness/rekey.js';
import { createLocalSettings } from '../src/core/config.js';
import { keyFingerprint } from '../src/core/e2e.js';

test('设备密钥轮换：新公钥不同、epoch 递增、旧私钥保留最多 3 把', () => {
  const settings = createLocalSettings({ deviceName: '测试机' });
  const before = { ...settings.deviceKey };
  const first = rotateDeviceKey({ settings });
  assert.notEqual(first.next.publicKey, before.publicKey);
  assert.equal(settings.deviceKey.publicKey, first.next.publicKey);
  assert.equal(settings.deviceKeyEpoch, 2);
  assert.equal(settings.retiredDeviceKeys.length, 1);
  assert.equal(settings.retiredDeviceKeys[0].privateKey, before.privateKey);
  assert.match(keyFingerprint(settings.deviceKey.publicKey), /^[a-f0-9]{12}$/);

  rotateDeviceKey({ settings });
  rotateDeviceKey({ settings });
  rotateDeviceKey({ settings });
  assert.equal(settings.retiredDeviceKeys.length, 3, '只保留最近 3 把旧私钥');
  assert.equal(settings.deviceKeyEpoch, 5);
  assert.equal(DEVICE_KEY_ROTATE_PATH, '/peer/rotate-device-key');
  // 新密钥对能互相导出（结构完整）
  assert.match(settings.deviceKey.privateKey, /^[A-Za-z0-9+/=]+$/);
});
