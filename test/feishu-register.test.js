/**
 * 飞书「扫码创建应用」：注入假 SDK 验证链接/二维码/凭据与错误状态。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startFeishuRegister, getFeishuRegister, publicFeishuSession } from '../src/harness/feishu-register.js';

const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

test('扫码创建：拿到链接/二维码，确认后返回 App ID 与 Secret', async () => {
  const session = startFeishuRegister({
    qrcode: { toDataURL: async (url) => `data:image/png;base64,${Buffer.from(url).toString('base64')}` },
    lark: {
      registerApp: async (options) => {
        options.onQRCodeReady({ url: 'https://open.feishu.cn/page/launcher?user_code=ABCD', expire_in: 600 });
        options.onStatusChange({ status: 'polling' });
        await tick(10);
        return { client_id: 'cli_test', client_secret: 'sec_test' };
      },
    },
  });
  await tick(60);
  const status = getFeishuRegister(session.id);
  assert.equal(status.status, 'done');
  assert.equal(status.appId, 'cli_test');
  assert.equal(status.secret, 'sec_test');
  assert.match(status.url, /launcher/);
  assert.match(status.qr, /^data:image\/png/);
  assert.equal(publicFeishuSession(status).secret, undefined, '对外视图不能带 secret');
});

test('扫码创建：授权失败时记录错误状态', async () => {
  const session = startFeishuRegister({
    qrcode: { toDataURL: async () => '' },
    lark: {
      registerApp: async (options) => {
        options.onQRCodeReady({ url: 'https://open.feishu.cn/x', expire_in: 600 });
        throw new Error('user denied');
      },
    },
  });
  await tick(40);
  const status = getFeishuRegister(session.id);
  assert.equal(status.status, 'error');
  assert.match(status.error, /denied/);
});
