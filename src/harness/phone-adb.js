/**
 * 用 adb 直接驱动一台真机（USB 调试），作为安卓 App 的零安装替代。
 *
 * 适合：临时接管一台手机、没有装 NutBot APK、或者调试时快速验证。
 * 能力对齐 APK 协议：tree / screenshot / click / text / swipe / key / launch / current。
 *
 * 已知差异：
 *   - `input text` 只支持 ASCII，中文需要 APK（走无障碍 ACTION_SET_TEXT）；
 *   - 截图走 screencap 落盘再 pull，比 APK 慢一点。
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX_BUFFER = 32 * 1024 * 1024;

/** 常见中文应用名 → 包名；adb 的包名列表里没有中文，模型不该为此卡住。 */
const APP_ALIASES = {
  小红书: 'com.xingin.xhs',
  美团: 'com.sankuai.meituan',
  微信: 'com.tencent.mm',
  QQ: 'com.tencent.mobileqq',
  支付宝: 'com.eg.android.AlipayGphone',
  抖音: 'com.ss.android.ugc.aweme',
  快手: 'com.smile.gifmaker',
  哔哩哔哩: 'tv.danmaku.bili',
  B站: 'tv.danmaku.bili',
  微博: 'com.sina.weibo',
  淘宝: 'com.taobao.taobao',
  京东: 'com.jingdong.app.mall',
  高德地图: 'com.autonavi.minimap',
  设置: 'com.android.settings',
};

/**
 * adb 候选：PATH 里的 adb 通常已经授权过；SDK adb 可能是新 server，反而要重新授权。
 * 启动时按顺序探测，谁先看到 state=device 就用谁。
 */
function defaultAdbCandidates() {
  const candidates = [];
  if (process.env.ADB_PATH) candidates.push(process.env.ADB_PATH);
  if (process.platform !== 'win32') {
    candidates.push('adb');
    return [...new Set(candidates)];
  }
  // 新版 SDK adb 优先；它不认设备时再退回 PATH 里的旧 adb。
  // 两边同时跑会互相 kill server，所以一旦选中就固定用同一个。
  const roots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : '',
    'C:\\Android\\sdk',
  ];
  for (const root of roots) {
    if (!root) continue;
    const file = join(root, 'platform-tools', 'adb.exe');
    if (existsSync(file)) candidates.push(file);
  }
  candidates.push('adb');
  return [...new Set(candidates)];
}

function run(adb, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(adb, args, { timeout: options.timeoutMs || 20_000, maxBuffer: MAX_BUFFER, encoding: 'buffer' }, (err, stdout, stderr) => {
      if (err) {
        const message = String(stderr || err.message || '').trim();
        reject(new Error(message || 'adb 执行失败'));
        return;
      }
      resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(String(stdout)));
    });
  });
}

function text(buffer) {
  return String(buffer || '').replace(/\r\n/g, '\n').trim();
}

/** 解析 uiautomator 的 XML：只取需要的属性，避免引入 XML 依赖。 */
export function parseUiDump(xml, maxNodes = 80) {
  const nodes = [];
  const pattern = /<node\b([^>]*)\/?>/g;
  let match;
  while ((match = pattern.exec(String(xml || ''))) && nodes.length < maxNodes) {
    const attrs = match[1];
    const attr = (name) => {
      const hit = attrs.match(new RegExp(`${name}="([^"]*)"`));
      return hit ? hit[1] : '';
    };
    const boundsRaw = attr('bounds');
    const bounds = boundsRaw.match(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
    const node = {
      text: attr('text'),
      desc: attr('content-desc'),
      class: attr('class'),
      clickable: attr('clickable') === 'true',
      longClickable: attr('long-clickable') === 'true',
      editable: (attr('class') || '').includes('EditText'),
      scrollable: attr('scrollable') === 'true',
      password: attr('password') === 'true',
      bounds: bounds ? [Number(bounds[1]), Number(bounds[2]), Number(bounds[3]), Number(bounds[4])] : [0, 0, 0, 0],
    };
    if (node.password) {
      node.text = '';
      node.desc = '';
    }
    if (node.text || node.desc || node.clickable || node.editable || node.scrollable) nodes.push(node);
  }
  return nodes;
}

/** 识别挡路的界面：登录墙、权限弹窗、验证码。 */
export function detectObstacle(nodes) {
  const texts = (nodes || []).map((node) => `${node.text || ''} ${node.desc || ''}`).join(' ');
  // 支付/下单界面绝不能让模型自己往下点：这类必须用户本人确认
  if (/确认支付|立即支付|去支付|收银台|输入支付密码|支付密码|免密支付|付款码|确认订单|提交订单|立即购买|花呗|信用卡还款/.test(texts)) {
    return { type: 'payment', hint: '这是支付/下单界面，必须由用户本人确认，我不能代付' };
  }
  if (/滑动验证|拖动滑块|图形验证码|安全验证|人机验证/.test(texts)) {
    return { type: 'captcha', hint: '遇到人机验证，需要你在手机上手动滑一下' };
  }
  if (/短信验证码|发送验证码|账号登录|密码登录|请登录/.test(texts)) {
    return { type: 'login', hint: '需要登录：请先在手机上完成登录，然后告诉我继续' };
  }
  // 只认真正的系统权限弹窗：必须同时出现「允许」和「拒绝/不允许」，或明确的定位文案。
  // 否则页面里随便一句「权限」「允许助理…」都会被误判成弹窗。
  const looksLikeDialog = /想要使用您的地理位置|要允许.+?(发送通知|访问|拍摄|录制)/.test(texts)
    || (/允许/.test(texts) && /(拒绝|不允许)/.test(texts));
  if (looksLikeDialog) {
    return { type: 'permission', hint: '有系统权限弹窗，可以帮你点「允许」，或你自己点' };
  }
  return null;
}

/** 手机操作的 App 白名单/黑名单：黑名单优先；白名单非空时只允许名单内。 */
export function isAppAllowed(policy, pkg) {
  if (!pkg) return { allowed: true };
  const deny = (policy?.deny || []).map(String);
  const allow = (policy?.allow || []).map(String);
  const match = (item) => pkg === item || pkg.startsWith(`${item}.`);
  if (deny.some(match)) return { allowed: false, reason: `${pkg} 在黑名单里` };
  if (allow.length && !allow.some(match)) return { allowed: false, reason: `${pkg} 不在白名单里` };
  return { allowed: true };
}

export class AdbPhone {
  constructor(options = {}) {
    this.adbCandidates = options.adbPath ? [options.adbPath] : defaultAdbCandidates();
    this.adb = this.adbCandidates[0] || 'adb';
    this.core = options.core;
    this.logger = options.logger || null;
    this.serial = options.serial || '';
    this.cache = { at: 0, info: null };
    this.verifiedAt = 0;
    this.propsAt = 0;
    this.lastTree = null;
  }

  /** 检测设备状态：connected / unauthorized / offline / none。 */
  async detect() {
    if (Date.now() - this.cache.at < 3000 && this.cache.info) return this.cache.info;
    const previous = this.cache.info;
    let unauthorized = null;
    let last = null;
    const candidates = this.adb
      ? [this.adb, ...this.adbCandidates.filter((adb) => adb !== this.adb)]
      : this.adbCandidates;

    for (const adb of candidates) {
      let out = '';
      try {
        out = text(await run(adb, ['devices', '-l']));
      } catch (err) {
        last = { connected: false, state: 'no-adb', error: err.message };
        continue;
      }
      // 有些 adb 版本会先输出 "adb server is out of date. killing..." / "* daemon ..."，
      // 这些不是设备行；按状态列过滤，避免把 "adb server" 当成序列号 + 状态。
      const lines = out
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line
          && !line.startsWith('List of devices')
          && !line.startsWith('*')
          && !/^adb server/i.test(line))
        .filter((line) => /^\S+\s+(device|offline|unauthorized|no permissions|recovery|sideload|bootloader)\b/.test(line));
      const target = this.serial
        ? lines.find((line) => line.startsWith(this.serial))
        : lines[0];
      if (!target) {
        last = { connected: false, state: 'none' };
        continue;
      }
      const parts = target.split(/\s+/);
      const serial = parts[0];
      const state = parts[1] || 'unknown';
      const info = {
        connected: state === 'device',
        state,
        serial,
        model: (target.match(/model:(\S+)/) || [])[1] || '',
      };
      if (!info.connected) {
        if (state === 'unauthorized') unauthorized = info;
        last = info;
        continue;
      }
      this.adb = adb;
      this.serial = serial;
      // 型号/系统版本几分钟内不会变；不要每个动作都跑两次 getprop。
      if (previous?.connected && previous.serial === serial && previous.model && Date.now() - this.propsAt < 5 * 60_000) {
        info.model = previous.model;
        info.android = previous.android;
      } else {
        try {
          info.android = text(await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.build.version.release'], { timeoutMs: 8000 }));
          info.model = text(await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.product.model'], { timeoutMs: 8000 })) || info.model;
          this.propsAt = Date.now();
        } catch {
          /* 取不到型号不影响使用 */
        }
      }
      this.cache = { at: Date.now(), info };
      return info;
    }

    this.cache = { at: Date.now(), info: unauthorized || last || { connected: false, state: 'none' } };
    return this.cache.info;
  }

  async ensure() {
    // 动作之间不要每次都重新枚举设备：20 秒内复用上次连接结果。
    if (this.serial && this.cache.info?.connected && Date.now() - this.verifiedAt < 20_000) {
      return this.cache.info;
    }
    const info = await this.detect();
    if (!info.connected) {
      const reason = info.state === 'unauthorized'
        ? '手机还没授权 USB 调试：请在手机上点「允许」'
        : '没有通过 USB 连接的安卓手机';
      throw new Error(reason);
    }
    this.verifiedAt = Date.now();
    return info;
  }

  commands(args, timeoutMs) {
    return run(this.adb, ['-s', this.serial, ...args], { timeoutMs }).catch((err) => {
      if (/device (offline|not found)|no devices|unauthorized/i.test(err.message)) {
        this.cache = { at: 0, info: null };
        this.verifiedAt = 0;
      }
      throw err;
    });
  }

  async tree(maxNodes = 80, options = {}) {
    await this.ensure();
    if (options.cacheMs && this.lastTree && Date.now() - this.lastTree.at < options.cacheMs) {
      return this.lastTree.data;
    }
    // 一次 adb 调用里完成 dump + cat，比两次往返快一倍。
    const xml = text(await this.commands([
      'shell',
      'uiautomator dump /sdcard/nutbot-ui.xml >/dev/null 2>&1; cat /sdcard/nutbot-ui.xml',
    ], 25_000));
    if (!xml.includes('<hierarchy')) throw new Error('读取界面失败：uiautomator 没有返回内容');
    const pkg = (xml.match(/package="([^"]+)"/) || [])[1] || '';
    const nodes = parseUiDump(xml, maxNodes);
    const obstacle = detectObstacle(nodes);
    const data = { package: pkg, nodes, ...(obstacle ? { obstacle } : {}) };
    this.lastTree = { at: Date.now(), data };
    return data;
  }

  async screenshot() {
    const info = await this.ensure();
    const dir = this.core?.paths?.uploadsDir || join(process.cwd(), 'release');
    mkdirSync(dir, { recursive: true });
    const local = join(dir, `phone-${Date.now()}.png`);
    let buffer;
    if (process.platform === 'win32') {
      // Windows 的 adb exec-out 二进制会被管道做 CRLF 转换，PNG 会坏。
      // 落盘到 /sdcard 再 pull，文件传输是二进制安全的。
      const remote = `/sdcard/nutbot-${Date.now()}.png`;
      try {
        await this.commands(['shell', 'screencap', '-p', remote], 25_000);
        await this.commands(['pull', remote, local], 25_000);
        buffer = readFileSync(local);
      } finally {
        await this.commands(['shell', 'rm', '-f', remote], 10_000).catch(() => {});
      }
    } else {
      // exec-out 直接拿二进制，省掉 screencap 写盘 + pull + rm 三次 adb 往返。
      buffer = await this.commands(['exec-out', 'screencap', '-p'], 25_000);
      writeFileSync(local, buffer);
    }
    if (!buffer?.length) throw new Error('截图失败');
    // 防止把被 CRLF 污染的数据当成图片发出去；PNG 的 IHDR 必须从 offset 12 开始。
    if (buffer.slice(0, 8).toString('hex') !== '89504e470d0a1a0a' || buffer.slice(12, 16).toString('ascii') !== 'IHDR') {
      throw new Error('截图数据不是有效 PNG');
    }
    // 图太大就只给路径，避免把几十 MB 的 base64 塞进模型上下文。
    const dataUrl = buffer.length <= 1_500_000 ? `data:image/png;base64,${buffer.toString('base64')}` : '';
    return { path: local, bytes: buffer.length, model: info.model || '', dataUrl };
  }

  async click(args = {}) {
    const textValue = String(args.text || '').trim();
    if (textValue) {
      // 刚读过的树直接复用，避免「读树 → 点文字」连续两次 dump。
      const cached = this.lastTree && Date.now() - this.lastTree.at < 2000 ? this.lastTree.data : null;
      const tree = cached || await this.tree(200);
      const nodes = tree.nodes || [];
      // 精确 > 前缀 > 包含；同样匹配时优先可点击的节点。
      // （否则「允许」会先命中「要允许 NutBot …」这种标题，点了没反应。）
      const score = (node) => {
        const value = (node.text || '').trim();
        const desc = (node.desc || '').trim();
        const exact = value === textValue || desc === textValue;
        const prefix = value.startsWith(textValue) || desc.startsWith(textValue);
        const contains = value.includes(textValue) || desc.includes(textValue);
        if (!exact && !prefix && !contains) return -1;
        return (exact ? 100 : prefix ? 60 : 20) + (node.clickable ? 30 : 0);
      };
      const hit = nodes
        .map((node) => ({ node, score: score(node) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)[0]?.node;
      if (hit) {
        const [x1, y1, x2, y2] = hit.bounds;
        return this.tapPoint(Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2), 'text');
      }
      // 显式给了坐标才退回坐标；否则不要点 (0,0)，那会误触状态栏/返回区。
      const x = Number(args.x);
      const y = Number(args.y);
      if (Number.isFinite(x) && Number.isFinite(y) && (x !== 0 || y !== 0)) {
        return this.tapPoint(x, y, 'point');
      }
      throw new Error(`界面上没找到「${textValue}」，先读一次树确认文字或改用坐标`);
    }
    return this.tapPoint(Number(args.x) || 0, Number(args.y) || 0, 'point');
  }

  /** 屏幕指纹：节点文字 + 坐标，用来判断「界面变了没有」。 */
  signature(nodes) {
    return (nodes || []).map((node) => `${node.text || node.desc || ''}@${node.bounds.join(',')}`).join('|');
  }

  /**
   * 等界面稳定：连续 quietMs 内指纹不变就返回。
   * 点击/滑动后立刻读树，经常读到旧界面（动画还没结束），这是最容易踩的坑。
   */
  async waitStable(options = {}) {
    const timeoutMs = Math.min(20_000, Math.max(500, Number(options.timeoutMs) || 6000));
    const quietMs = Math.min(5000, Math.max(150, Number(options.quietMs) || 500));
    const intervalMs = Math.min(1000, Math.max(120, Number(options.intervalMs) || 250));
    const started = Date.now();
    let last = '';
    let since = Date.now();
    let stable = false;
    while (Date.now() - started < timeoutMs) {
      let signature = '';
      try {
        const tree = await this.tree(120);
        signature = this.signature(tree.nodes);
      } catch {
        signature = last;
      }
      if (signature === last) {
        if (Date.now() - since >= quietMs) {
          stable = true;
          break;
        }
      } else {
        last = signature;
        since = Date.now();
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    return { stable, waitedMs: Date.now() - started };
  }

  async tapPoint(x, y, by) {
    await this.commands(['shell', 'input', 'tap', String(x), String(y)]);
    this.lastTree = null;
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { tapped: true, x, y, by, stable: true, waitedMs: 300 };
  }

  async type(input = {}) {
    await this.ensure();
    const value = String(input.text || '');
    // adb input text 不支持中文和空格，空格要写成 %s
    const encoded = value.replace(/ /g, '%s');
    await this.commands(['shell', 'input', 'text', encoded]);
    if (input.submit) await this.commands(['shell', 'input', 'keyevent', '66']);
    this.lastTree = null;
    return { typed: true, asciiOnly: /^[\x20-\x7E]*$/.test(value) };
  }

  async swipe(args = {}) {
    await this.ensure();
    await this.commands(['shell', 'input', 'swipe',
      String(Number(args.fromX) || 0), String(Number(args.fromY) || 0),
      String(Number(args.toX) || 0), String(Number(args.toY) || 0),
      String(Number(args.durationMs) || 300)]);
    this.lastTree = null;
    await new Promise((resolve) => setTimeout(resolve, 400));
    return { swiped: true, stable: true, waitedMs: 400 };
  }

  /** 亮屏 + 解锁（截图前用，否则截出来是全黑的）。 */
  async wake() {
    await this.ensure();
    try {
      await this.commands(['shell', 'input', 'keyevent', '224']);
      await this.commands(['shell', 'wm', 'dismiss-keyguard']);
      await this.commands(['shell', 'input', 'keyevent', '82']);
    } catch {
      /* 亮屏失败不影响后续截图尝试 */
    }
    return { ok: true };
  }

  async key(args = {}) {
    await this.ensure();
    // 亮屏顺手尝试解锁：只发 224 很多机器还是停在锁屏，模型会误以为没法继续。
    if (args.key === 'wakeup') {
      await this.wake();
      this.lastTree = null;
      return { ok: true, key: 'wakeup', stable: true, waitedMs: 300 };
    }
    const map = { back: '4', home: '3', recents: '187', power: '26', sleep: '223' };
    const code = map[args.key] || '4';
    await this.commands(['shell', 'input', 'keyevent', code]);
    this.lastTree = null;
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { ok: true, key: args.key || 'back', stable: true, waitedMs: 300 };
  }

  async launch(args = {}) {
    await this.ensure();
    // 先亮屏，避免 App 被 launch 到锁屏后面，模型看到黑屏/锁屏又停下来。
    await this.wake().catch(() => {});
    let query = String(args.app || '').trim();
    if (!query) throw new Error('要指定应用名或包名');
    const aliasName = Object.keys(APP_ALIASES).find((name) => query === name || query.includes(name) || name.includes(query));
    if (aliasName) query = APP_ALIASES[aliasName];
    if (query.includes('.')) {
      await this.commands(['shell', 'monkey', '-p', query, '-c', 'android.intent.category.LAUNCHER', '1'], 15_000);
      this.lastTree = null;
      await new Promise((resolve) => setTimeout(resolve, 800));
      return { package: query };
    }
    const out = text(await this.commands(['shell', 'pm', 'list', 'packages', '3']));
    const packages = out.split('\n').map((line) => line.replace('package:', '').trim()).filter(Boolean);
    const guess = packages.find((pkg) => pkg.toLowerCase().includes(query.toLowerCase()));
    if (!guess) throw new Error(`没找到包名包含「${query}」的应用；可以直接给包名，例如 小红书=com.xingin.xhs、美团=com.sankuai.meituan`);
    await this.commands(['shell', 'monkey', '-p', guess, '-c', 'android.intent.category.LAUNCHER', '1'], 15_000);
    this.lastTree = null;
    await new Promise((resolve) => setTimeout(resolve, 800));
    return { package: guess };
  }

  async current() {
    await this.ensure();
    const out = text(await this.commands(['shell', 'dumpsys', 'window']));
    const match = out.match(/mCurrentFocus=Window\{[^}]*\s([\w.]+)\/[\w.$]+/);
    return { package: match ? match[1] : '' };
  }

  /** 统一入口，和 APK 协议同名。 */
  async call(action, args = {}) {
    switch (action) {
      case 'tree': return this.tree(Number(args.maxNodes) || 80);
      case 'screenshot': return this.screenshot();
      case 'click': return this.click(args);
      case 'text': return this.type(args);
      case 'swipe': return this.swipe(args);
      case 'key': return this.key(args);
      case 'launch': return this.launch(args);
      case 'current': return this.current();
      default: throw new Error(`adb 不支持这个动作：${action}`);
    }
  }
}
