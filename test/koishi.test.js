/**
 * Koishi 渠道宿主：不装 koishi 也能跑（按需 require），注入假适配器验证消息路由。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { KoishiHost, KOISHI_ADAPTERS } from '../src/harness/channels-koishi.js';

class FakeContext {
  constructor() {
    this.messageHandler = null;
    this.plugins = [];
    this.stopped = false;
  }

  on(event, handler) {
    if (event === 'message') this.messageHandler = handler;
  }

  plugin(plugin, config) {
    this.plugins.push({ plugin, config });
    // 真实适配器是 class，测试里不实例化（需要网络/凭据）
    if (typeof plugin === 'function' && /^class/.test(Function.prototype.toString.call(plugin))) return;
    plugin(this, config);
  }

  async emitMessage(session) {
    if (!this.messageHandler) throw new Error('没有绑定 message 处理器');
    return this.messageHandler(session);
  }

  async stop() {
    this.stopped = true;
  }
}

function makeHost({ channels }) {
  const dispatched = [];
  const sent = [];
  const context = new FakeContext();
  const host = new KoishiHost({
    core: { state: { channels: () => channels } },
    channels: {
      dispatch: async (payload) => {
        dispatched.push(payload);
        return { ok: true, text: `回复：${payload.text}` };
      },
    },
    adapters: {
      qq: (ctx, config) => {
        ctx.loaded = config;
      },
    },
    loadKoishi: () => ({ Context: FakeContext }),
  });
  // 复用我们创建好的 context，方便测试里发消息
  host.loadKoishi = () => ({
    Context: function Context() {
      return context;
    },
  });
  return { host, context, dispatched, sent };
}

test('Koishi：消息进大脑、回复原路返回、忽略自己发的', async () => {
  const { host, context, dispatched } = makeHost({
    channels: [{ name: 'qq', transport: 'koishi', platform: 'qq', options: { id: '123', secret: 's' } }],
  });

  await host.start();
  assert.ok(context.plugins.some((entry) => entry.config && entry.config.id === '123'), '适配器应被加载');
  const adapterEntry = context.plugins.find((entry) => entry.config && entry.config.id === '123');
  assert.equal(adapterEntry?.config.id, '123');
  assert.equal(adapterEntry?.config.secret, 's');
  assert.equal(adapterEntry?.config.intents, 33554432, 'QQ 必须带 intents');
  assert.equal(host.status().plugins, 1);

  const sent = [];
  const session = {
    platform: 'qq',
    userId: 'u1',
    username: '我',
    content: '帮我看看电脑状态',
    bot: { selfId: 'bot-1' },
    send: async (text) => sent.push(text),
  };
  await context.emitMessage(session);
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0].channel, 'qq');
  assert.equal(dispatched[0].text, '帮我看看电脑状态');
  assert.deepEqual(sent, ['回复：帮我看看电脑状态']);

  // 自己发的消息不回
  await context.emitMessage({ ...session, userId: 'bot-1', content: '自己' });
  assert.equal(dispatched.length, 1);

  await host.stop();
  assert.equal(context.stopped, true);
  assert.equal(host.status().started, false);
});

test('Koishi：没装适配器时只记录错误，不拖垮其它渠道', async () => {
  const host = new KoishiHost({
    core: { state: { channels: () => [{ name: 'feishu', transport: 'koishi', platform: 'discord', options: {} }] } },
    channels: { dispatch: async () => ({ text: '' }) },
    adapters: {},
    loadKoishi: () => ({ Context: FakeContext }),
  });
  await host.start();
  assert.equal(host.status().plugins, 0);
  assert.match(host.status().lastError, /plugin-adapter-discord/);
  assert.ok(KOISHI_ADAPTERS.feishu.includes('lark'));
});

test('Koishi：真实 Context 能加载插件', async (t) => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  let Context;
  try {
    ({ Context } = require('koishi'));
  } catch {
    return t.skip('koishi 未安装');
  }

  const dispatched = [];
  const host = new KoishiHost({
    core: { state: { channels: () => [{ name: 'qq', transport: 'koishi', platform: 'qq', options: { id: '1', secret: 's' } }] } },
    channels: {
      dispatch: async (payload) => {
        dispatched.push(payload);
        return { text: '好' };
      },
    },
    adapters: { qq: () => {} },
    loadKoishi: () => ({ Context }),
  });

  await host.start();
  assert.equal(host.status().started, true);
  assert.equal(host.status().plugins, 1);
  assert.ok(typeof host.ctx.emit === 'function');

  // 真实 Koishi 的 message 事件需要完整 Session，这里只验证「插件被接受 + 能正常停止」；
  // 消息路由本身由上面的假 Context 覆盖。
  await host.stop();
  assert.equal(host.status().started, false);
});

test('Koishi：未知平台给出明确错误', async () => {
  const host = new KoishiHost({
    core: { state: { channels: () => [{ name: 'x', transport: 'koishi', platform: 'unknown', options: {} }] } },
    channels: { dispatch: async () => ({ text: '' }) },
    adapters: {},
    loadKoishi: () => ({ Context: FakeContext }),
  });
  await host.start();
  assert.match(host.status().lastError, /不支持的 Koishi 平台/);
});
