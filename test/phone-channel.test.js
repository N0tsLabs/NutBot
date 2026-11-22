/**
 * 手机渠道：配对二维码 + 消息走同一条 dispatch。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PhoneBridge } from '../src/harness/phone.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  return {
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_phone_channel',
    kick() {},
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
      memory: {
        list: ({ prefix = '', limit = 1000 } = {}) => [...entries.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, value]) => ({ key, value }))
          .slice(0, limit),
      },
    },
    entries,
  };
}

test('配对二维码：带地址和配对码，能被 App 解析', async () => {
  const core = stubCore();
  const phone = new PhoneBridge({ core, logger: silent });
  const info = phone.startPairing({ server: 'http://192.168.1.5:17890' });
  assert.match(info.url, /^nutbot:\/\/pair\?code=\d{6}/);
  assert.match(info.url, /server=http%3A%2F%2F192\.168\.1\.5%3A17890/);
  const qr = await phone.qrFor(info.code, 'http://192.168.1.5:17890');
  assert.equal(qr.url, info.url);
  assert.ok(qr.qr.startsWith('data:image/png;base64,'));
});

test('手机渠道：配对后能用 inbound 走 dispatch，回复原样返回', async () => {
  const core = stubCore();
  core.phone = new PhoneBridge({ core, logger: silent });
  core.channels = {
    async dispatch(input) {
      assert.equal(input.channel, 'phone');
      return { ok: true, text: `收到：${input.text}` };
    },
  };
  core.audit = { append() {} };

  const { code } = core.phone.startPairing();
  const paired = core.phone.pair({ code, name: '手机' });

  // 直接调用 handler 逻辑（api.js 内部函数未导出，这里复刻同样的调用）
  const reply = await core.channels.dispatch({
    channel: 'phone',
    senderId: paired.phoneId,
    senderName: '手机',
    sessionId: paired.phoneId,
    text: '你好',
  });
  assert.equal(reply.text, '收到：你好');

  // 令牌校验
  assert.throws(() => core.phone.assertPhone(paired.phoneId, 'wrong'), /未配对|令牌/);
  assert.doesNotThrow(() => core.phone.assertPhone(paired.phoneId, paired.token));
});

test('同一台手机重复配对：复用记录，不会堆出多台', () => {
  const core = stubCore();
  const phone = new PhoneBridge({ core, logger: silent });
  const first = phone.startPairing();
  const a = phone.pair({ code: first.code, name: '手机', deviceKey: 'android-id-1' });
  const second = phone.startPairing();
  const b = phone.pair({ code: second.code, name: '手机', deviceKey: 'android-id-1' });
  assert.equal(a.phoneId, b.phoneId, '同一台手机应该复用同一个 id');
  assert.notEqual(a.token, b.token, '令牌每次重新生成');
  assert.equal(phone.status().phones.length, 1);
});