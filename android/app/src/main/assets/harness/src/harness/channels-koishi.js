/**
 * Koishi 渠道宿主：用现成适配器接 QQ / OneBot / 飞书 / 企业微信 / Telegram。
 *
 * 设计取舍：
 *   - koishi 与适配器都是**可选依赖**，按需动态 import；没装就报「未安装」而不是让整个内核起不来；
 *   - 适配器只负责「收消息 / 发消息」，大脑仍然是我们的 ChatService；
 *   - 每个平台对应一条 channel 配置（transport=koishi），凭据放在 options 里原样交给适配器。
 *
 * 注意：@koishijs/plugin-adapter-onebot 已被上游标记 deprecated（官方不再维护 OneBot），
 * 仍可用，但新部署建议 QQ 官方机器人 / Satori。
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** 平台 → npm 包名。找不到时按包名报错，方便用户自己装。 */
export const KOISHI_ADAPTERS = {
  qq: '@koishijs/plugin-adapter-qq',
  onebot: '@koishijs/plugin-adapter-onebot',
  // 飞书适配器已改名：lark 是官方维护的那个，feishu 保留为别名
  feishu: '@koishijs/plugin-adapter-lark',
  lark: '@koishijs/plugin-adapter-lark',
  wecom: '@koishijs/plugin-adapter-wecom',
  telegram: '@koishijs/plugin-adapter-telegram',
  discord: '@koishijs/plugin-adapter-discord',
  slack: '@koishijs/plugin-adapter-slack',
};

export class KoishiHost {
  /**
   * @param {{
   *   core?: any, channels?: any, logger?: any,
   *   adapters?: Record<string, any>,   // 测试注入：platform -> plugin 函数
   *   loadKoishi?: () => any,           // 测试注入：返回 Context 构造器
   *   loadHttp?: () => any,             // 测试注入：返回 HTTP 服务插件
   * }} [options]
   */
  constructor(options = {}) {
    this.core = options.core;
    this.channels = options.channels;
    this.logger = options.logger;
    this.adapterOverrides = options.adapters || null;
    this.loadKoishi = options.loadKoishi || (() => require('koishi'));
    this.loadHttp = options.loadHttp || null;
    this.ctx = null;
    this.bots = 0;
    this.lastError = '';
    this.started = false;
  }

  configs() {
    // 只加载绑定在本机的渠道：配置会同步，但 IM 账号只能有一台机器连。
    const local = this.channels?.localChannels?.();
    const all = Array.isArray(local) ? local : (this.core?.state?.channels?.() || []);
    return all.filter((channel) => channel.transport === 'koishi' && channel.enabled !== false);
  }

  status() {
    const bots = Array.isArray(this.ctx?.bots) ? this.ctx.bots : [];
    return {
      started: this.started,
      plugins: this.bots,
      bots: bots.length,
      online: bots.filter((bot) => bot.status === 1).length,
      botsDetail: bots.map((bot) => ({ platform: bot.platform, status: bot.status })),
      channels: this.configs().map((channel) => channel.name),
      lastError: this.lastError,
    };
  }

  adapterFor(platform) {
    if (this.adapterOverrides && this.adapterOverrides[platform]) return this.adapterOverrides[platform];
    const moduleName = KOISHI_ADAPTERS[platform];
    if (!moduleName) throw new Error(`不支持的 Koishi 平台：${platform}`);
    try {
      const loaded = require(moduleName);
      return loaded?.default || loaded;
    } catch (err) {
      throw new Error(`没有安装 ${moduleName}（${err.code || err.message}），请先 npm i ${moduleName}`);
    }
  }

  async start() {
    const configs = this.configs();
    if (!configs.length) return this.status();
    if (this.ctx) return this.status();

    const koishi = this.loadKoishi();
    const Context = koishi.Context || koishi.default?.Context;
    if (!Context) throw new Error('koishi 版本不兼容：找不到 Context');

    const ctx = new Context();
    this.ctx = ctx;

    // 适配器依赖 Koishi 的 HTTP 服务（QQ/飞书在缺服务时不会报错，只会静默不连接）。
    try {
      const httpPlugin = this.loadHttp ? this.loadHttp() : require('@koishijs/plugin-http');
      ctx.plugin(httpPlugin.default || httpPlugin);
    } catch (err) {
      this.lastError = `缺少 @koishijs/plugin-http：${err.message}`;
      this.logger?.warn?.('Koishi HTTP 服务加载失败', { error: err.message });
    }

    ctx.on('error', (err) => {
      this.lastError = err?.message || String(err);
      this.logger?.warn?.('Koishi 错误', { error: this.lastError });
    });

    // 消息 → 大脑 → 原路回复。
    ctx.on('message', async (session) => {
      try {
        const platform = session.platform || session.bot?.platform || '';
        const channel = this.configs().find((item) => item.platform === platform);
        if (!channel) return;
        if (!session.content) return;
        if (session.userId && session.bot?.selfId && session.userId === session.bot.selfId) return;

        const reply = await this.channels.dispatch({
          channel: channel.name,
          senderId: String(session.userId || ''),
          senderName: String(session.author?.name || session.username || ''),
          sessionId: String(session.channelId || session.userId || ''),
          text: String(session.content),
        });
        if (reply?.text) await session.send(reply.text);
      } catch (err) {
        this.lastError = err.message;
        this.logger?.warn?.('Koishi 消息处理失败', { error: err.message });
      }
    });

    for (const channel of configs) {
      try {
        const plugin = this.adapterFor(channel.platform);
        const options = { ...(channel.options || {}) };
        // QQ 官方机器人必须声明 intents，否则网关返回 invalid intents、一直重连。
        if (channel.platform === 'qq' && !options.intents) options.intents = 33554432;
        ctx.plugin(plugin, options);
        this.bots += 1;
        this.logger?.info?.('Koishi 渠道已加载', { channel: channel.name, platform: channel.platform });
      } catch (err) {
        this.lastError = `${channel.name}: ${err.message}`;
        this.logger?.warn?.('Koishi 渠道加载失败', { channel: channel.name, error: err.message });
      }
    }

    this.started = true;
    // 启动插件生命周期，适配器才会真正连网关。
    try {
      await ctx.start?.();
    } catch (err) {
      this.lastError = err?.message || String(err);
      this.logger?.warn?.('Koishi 启动失败', { error: this.lastError });
    }
    return this.status();
  }

  async send(channel, text, meta = {}) {
    const target = String(channel.target || channel.options?.target || '').trim();
    if (!target) throw new Error('Koishi 渠道没有配置 target（群号/频道）');
    const bots = Array.isArray(this.ctx?.bots) ? this.ctx.bots : [];
    const bot = bots.find((item) => item.platform === channel.platform && item.status === 1)
      || bots.find((item) => item.platform === channel.platform);
    if (!bot) throw new Error(`Koishi ${channel.platform} 没有在线 bot`);
    await bot.sendMessage(target, text);
    return { ok: true, channel: channel.name, platform: channel.platform, target, meta };
  }

  async stop() {
    if (!this.ctx) return;
    try {
      await this.ctx.stop?.();
    } catch {
      /* ignore */
    }
    this.ctx = null;
    this.started = false;
    this.bots = 0;
  }
}
