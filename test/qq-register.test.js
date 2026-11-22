/**
 * QQ 官方扫码创建：注入假连接器验证二维码、凭据与失败状态。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startQqRegister, getQqRegister, waitQqReady, publicQqSession } from '../src/harness/qq-register.js';

const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

test('扫码创建 QQ 机器人：二维码 + 凭据', async () => {
  const session = startQqRegister({
    qrcode: { toDataURL: async (url) => `data:image/png;base64,${Buffer.from(url).toString('base64')}` },
    loadConnector: async () => ({
      startQrConnect(callbacks) {
        callbacks.onQrDisplayed('https://q.qq.com/qr/test');
        setTimeout(() => callbacks.onSuccess([{ appId: 'app_1', appSecret: 'sec_1', userOpenid: 'openid_1' }]), 10);
        return () => {};
      },
    }),
  });
  const ready = await waitQqReady(session.id, 2000);
  assert.equal(ready.url, 'https://q.qq.com/qr/test');
  await tick(60);
  const status = getQqRegister(session.id);
  assert.equal(status.status, 'done');
  assert.equal(status.appId, 'app_1');
  assert.equal(status.secret, 'sec_1');
  assert.match(status.qr, /^data:image\/png/);
  assert.equal(publicQqSession(status).secret, undefined);
});

test('扫码创建 QQ 机器人：失败时记录错误', async () => {
  const session = startQqRegister({
    qrcode: { toDataURL: async () => '' },
    loadConnector: async () => ({
      startQrConnect(callbacks) {
        callbacks.onQrDisplayed('https://q.qq.com/qr/fail');
        setTimeout(() => callbacks.onFailure(new Error('scan denied')), 10);
        return () => {};
      },
    }),
  });
  await tick(80);
  const status = getQqRegister(session.id);
  assert.equal(status.status, 'error');
  assert.match(status.error, /denied/);
});
