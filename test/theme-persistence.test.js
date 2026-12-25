import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

async function json(url, options = {}) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

test('主题偏好写入软件数据，重启/清缓存后仍然保留', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-theme-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '本机' },
  });
  let base = `http://127.0.0.1:${server.port}`;
  let headers = {
    authorization: `Bearer ${server.core.settings.uiToken}`,
    'content-type': 'application/json',
  };

  // 默认没有主题，交给前端用本地偏好或默认值。
  let config = await json(`${base}/api/config`, { headers });
  assert.equal(config.status, 200);
  assert.equal(config.body.ui.theme, '');

  // 写入琥珀显像管。
  const saved = await json(`${base}/api/config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ui: { theme: 'amber' } }),
  });
  assert.equal(saved.status, 200);
  config = await json(`${base}/api/config`, { headers });
  assert.equal(config.body.ui.theme, 'amber');

  // 非法主题不能写进去。
  const invalid = await json(`${base}/api/config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ui: { theme: 'blue' } }),
  });
  assert.equal(invalid.status, 400);
  config = await json(`${base}/api/config`, { headers });
  assert.equal(config.body.ui.theme, 'amber');

  // 模拟关闭软件再打开：同一个 home，不重新 init。
  await server.close();
  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
  base = `http://127.0.0.1:${server.port}`;
  headers = {
    authorization: `Bearer ${server.core.settings.uiToken}`,
    'content-type': 'application/json',
  };
  config = await json(`${base}/api/config`, { headers });
  assert.equal(config.body.ui.theme, 'amber', '重启后琥珀主题应该保留');

  // 改成冷雾，再重启一次，确认不是只记住第一次。
  await json(`${base}/api/config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ui: { theme: 'frost' } }),
  });
  await server.close();
  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
  base = `http://127.0.0.1:${server.port}`;
  headers = { authorization: `Bearer ${server.core.settings.uiToken}` };
  config = await json(`${base}/api/config`, { headers });
  assert.equal(config.body.ui.theme, 'frost', '重启后冷雾主题应该保留');
});

test('老主题 id 写进配置会被归一化成这两套新版主题', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-theme-legacy-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '本机' },
  });
  const base = `http://127.0.0.1:${server.port}`;
  const headers = {
    authorization: `Bearer ${server.core.settings.uiToken}`,
    'content-type': 'application/json',
  };

  for (const [legacy, expected] of [['dark', 'amber'], ['ether', 'amber'], ['light', 'frost']]) {
    const saved = await json(`${base}/api/config`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ui: { theme: legacy } }),
    });
    assert.equal(saved.status, 200, `${legacy} 应该被接受并归一化`);
    const config = await json(`${base}/api/config`, { headers });
    assert.equal(config.body.ui.theme, expected, `${legacy} 应该归一化成 ${expected}`);
  }
});

test('两套新版主题（琥珀显像管 / 北欧冷雾）能写进软件数据', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-theme-set-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '本机' },
  });
  const base = `http://127.0.0.1:${server.port}`;
  const headers = {
    authorization: `Bearer ${server.core.settings.uiToken}`,
    'content-type': 'application/json',
  };

  for (const theme of ['amber', 'frost']) {
    const saved = await json(`${base}/api/config`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ui: { theme } }),
    });
    assert.equal(saved.status, 200, `${theme} 应该能保存`);
    const config = await json(`${base}/api/config`, { headers });
    assert.equal(config.body.ui.theme, theme);
  }
});

test('前端主题读写仍然接在软件数据上，防止回归成只存 localStorage', () => {
  const app = readFileSync(new URL('../src/web/app.js', import.meta.url), 'utf8');
  const deck = readFileSync(new URL('../src/web/command-deck.js', import.meta.url), 'utf8');

  // 启动时从 /api/config 恢复，切换时写回 /api/config。
  assert.match(app, /data\?\.ui\?\.theme/);
  assert.match(app, /saveThemeToServer/);
  assert.match(app, /\/api\/config/);
  assert.match(app, /ui:\s*\{\s*theme\s*\}/);
  // 中控台自己也要把主题写回软件数据，两边保持一致。
  assert.match(deck, /n0ts:theme/);

  // 只剩两套新版主题，主窗口和中控台都要能选到。
  for (const theme of ['amber', 'frost']) {
    assert.match(app, new RegExp(`id: '${theme}'`), `主窗口缺少主题 ${theme}`);
    assert.match(deck, new RegExp(`id: '${theme}'`), `中控台缺少主题 ${theme}`);
  }
  // 老主题 id 不许再出现在可选列表里。
  for (const legacy of ['ether', 'light', 'dark']) {
    assert.doesNotMatch(app, new RegExp(`id: '${legacy}'`), `主窗口还留着老主题 ${legacy}`);
    assert.doesNotMatch(deck, new RegExp(`id: '${legacy}'`), `中控台还留着老主题 ${legacy}`);
  }
  assert.match(app, /LEGACY_THEME/, '主窗口要有老 id 到新主题的映射');
  assert.match(deck, /LEGACY_THEME/, '中控台要有老 id 到新主题的映射');
  assert.match(app, /themeCards\(\)/, '主窗口需要在设置里给出主题预览卡片');
  assert.match(deck, /renderThemePicker/, '中控台需要主题选择器');
});

test('主题切换搬进设置页，主页左下角不再塞主题和内置浏览器入口', () => {
  const app = readFileSync(new URL('../src/web/app.js', import.meta.url), 'utf8');
  const indexHtml = readFileSync(new URL('../src/web/index.html', import.meta.url), 'utf8');

  // 侧栏左下角：主题切换和内置浏览器都不该再摆在那儿。
  assert.doesNotMatch(indexHtml, /id="theme-toggle"/, '主页左下角不该再塞主题切换按钮');
  assert.doesNotMatch(indexHtml, /id="builtin-browser-toggle"/, '内置浏览器入口应该搬进设置');
  assert.doesNotMatch(app, /#theme-toggle/, 'app.js 不该再绑主题按钮');
  assert.doesNotMatch(app, /#builtin-browser-toggle/, 'app.js 不该再绑内置浏览器按钮');
  // 换成设置页里的两个区块：主题预览卡片 + 内置浏览器入口。
  assert.match(app, /themeCards\(\)/, '设置页要有主题预览卡片');
  assert.match(app, /builtinBrowserCard\(\)/, '设置页要有内置浏览器入口');
  assert.match(app, /theme-card/, '主题卡片要有自己的样式类');
});

test('主题预览放的是真的界面截图，不是手画的小缩略图', () => {
  const app = readFileSync(new URL('../src/web/app.js', import.meta.url), 'utf8');
  // 卡片里放的是预览图文件。
  assert.match(app, /theme-preview-\$\{t\.id\}\.png/, '主题卡片要引用预览图');
  assert.doesNotMatch(app, /tpp-line|tpp-bar/, '不该再用手画的示意图');
  // 每套主题都要有对应的预览图（scripts/make-theme-previews.cjs 生成）。
  for (const theme of ['amber', 'frost']) {
    const file = new URL(`../src/web/theme-preview-${theme}.png`, import.meta.url);
    assert.ok(existsSync(file), `缺少 ${theme} 主题的预览图`);
    assert.ok(readFileSync(file).length > 5000, `${theme} 预览图太小，可能不是真实截图`);
  }
});

test('小球尺寸计算把间距和对话区算进去，不会把对话挤出屏幕', () => {
  const deckHtml = readFileSync(new URL('../src/web/command-deck.html', import.meta.url), 'utf8');
  const deckCss = readFileSync(new URL('../src/web/deck-themes.css', import.meta.url), 'utf8');
  const deck = readFileSync(new URL('../src/web/command-deck.js', import.meta.url), 'utf8');

  // .speech 用 margin-top:auto 把剩余空间顶到底部，浏览器只给出解析后的 px，
  // 读不出「是不是 auto」。所以统一用 --mt-top 标记，谁也不许再直接写 margin-top，
  // 否则 fitOrb 会把这块当成固定间距，对话区就会被裁掉。
  for (const [name, css] of [['command-deck.html', deckHtml], ['deck-themes.css', deckCss]]) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const blocks = plain.match(/\.speech[^{]*\{[^}]*\}/g) || [];
    for (const block of blocks) {
      for (const match of block.matchAll(/margin-top\s*:\s*([^;]+)/g)) {
        assert.equal(
          match[1].trim(),
          'var(--mt-top)',
          `${name} 里 .speech 的 margin-top 只能用 var(--mt-top)：${block.slice(0, 80)}`,
        );
      }
    }
  }
  assert.match(deckHtml, /--mt-top:auto/, '对话区要声明 --mt-top:auto');
  assert.match(deckCss, /--mt-top:\s*18px/, '北欧冷雾的对话区要声明固定间距');

  // fitOrb 算可用高度时必须把 flex 间距和子元素外边距一起算进去。
  assert.match(deck, /rowGap/, 'fitOrb 要量 flex 的间距');
  assert.match(deck, /flexMarginTop/, 'fitOrb 要区分 auto 外边距和固定外边距');
  assert.match(deck, /marginBottom/, 'fitOrb 要算子元素的下外边距');
});

test('新版对话页（琥珀 / 冷雾）随主题换版式，且首帧脚本不违反 CSP', () => {
  const indexHtml = readFileSync(new URL('../src/web/index.html', import.meta.url), 'utf8');
  const chatCss = readFileSync(new URL('../src/web/chat-themes.css', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/web/app.js', import.meta.url), 'utf8');

  // 两套新版对话页的样式层要挂上。
  assert.match(indexHtml, /chat-themes\.css/, '主窗口要引入对话页主题层');
  assert.match(indexHtml, /orbs\.css/, '主窗口要引入小球样式');
  assert.match(indexHtml, /orbs\.js/, '主窗口要引入小球脚本');
  assert.match(indexHtml, /theme-crt/, '琥珀主题要挂 CRT 扫描线覆盖层');

  // 首帧主题必须是外部脚本：harness 的 CSP 是 script-src 'self'，内联脚本会被直接拦掉。
  const inlineScripts = [...indexHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1].trim())
    .filter(Boolean);
  assert.deepEqual(inlineScripts, [], 'index.html 里不许再有内联脚本（CSP 会拦）');
  assert.match(indexHtml, /theme-boot\.js/, '首帧主题要用外部脚本');

  // 两套主题各自的版式要点。
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-msg\.user \.chat-bubble::before\s*\{\s*content:\s*"YOU >"/,
    '琥珀对话页要有 YOU > 前缀');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?content:\s*"NUT >"/, '琥珀对话页要有 NUT > 前缀');
  assert.match(chatCss, /html\[data-theme="frost"\][\s\S]*?\.chat-composer\s*\{[\s\S]*?border-radius:\s*999px/,
    '冷雾对话页输入区要圆角胶囊');
  assert.match(chatCss, /html\[data-theme="frost"\][\s\S]*?\.sidebar\s*\{[\s\S]*?border-radius:\s*28px/,
    '冷雾侧栏要是圆角白卡');

  // 终端化：一左一右，提示符各占固定一列、正文对齐；输入区要够大。
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-msg\.assistant \.chat-bubble\s*\{[\s\S]*?padding:\s*0 0 0 74px/,
    '琥珀对话页助手的提示符要占固定一列');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-msg\.user \.chat-bubble\s*\{[\s\S]*?padding:\s*0 0 0 74px/,
    '琥珀对话页用户的提示符也要占固定一列');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-msg\.user\s*\{[\s\S]*?justify-content:\s*flex-end/,
    '琥珀对话页用户消息要靠右');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-msg\.user \.chat-bubble::before\s*\{[\s\S]*?position:\s*absolute/,
    '琥珀对话页的提示符要绝对定位到那一列');
  // 颜色也要分开：助手是磷光绿，用户是冷色蓝，一眼看出谁在说话。
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-msg\.assistant \.chat-bubble::before\s*\{[\s\S]*?color:\s*var\(--accent\)/,
    '琥珀对话页助手的提示符要用磷光绿');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-msg\.user \.chat-bubble::before\s*\{[\s\S]*?color:\s*var\(--blue\)/,
    '琥珀对话页用户的提示符要用冷色蓝');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-topline::before\s*\{[\s\S]*?content:\s*"N0TS\/\/CHAT"/,
    '琥珀对话页顶栏要有终端标题');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-composer textarea\s*\{[\s\S]*?min-height:\s*4\dpx/,
    '琥珀对话页的输入区要够高');
  // 输入框和消息区左内边距一致 —— 输入文字的起点才和正文起点在同一条竖线上。
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-list\s*\{[\s\S]*?padding:\s*22px 26px/,
    '琥珀对话页消息区的左内边距要是 26px');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-composer\s*\{[\s\S]*?padding:\s*18px 26px 16px/,
    '琥珀对话页输入区的左内边距要和消息区一致');

  // 输入区光标只留一个：原生方块光标跟着文字走，
  // 不许再挂假光标（它不跟文字跑，输字时和原生光标打架、位置也飘）。
  assert.doesNotMatch(chatCss, /\.chat-prompt::after/, '终端主题不许再挂假光标');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-composer textarea\s*\{[\s\S]*?caret-shape:\s*block/,
    '琥珀对话页的输入框要用方块光标');
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-composer textarea\s*\{[\s\S]*?caret-color:\s*var\(--accent-strong\)/,
    '琥珀对话页的光标要用磷光色');
  assert.match(chatCss, /html\[data-theme="frost"\][\s\S]*?\.chat-composer textarea\s*\{[\s\S]*?caret-color:\s*var\(--accent\)/,
    '冷雾对话页的光标要用冷雾蓝');
  // 聚焦反馈也走终端语言：原版的圆角发光框换成顶线变亮。
  assert.match(chatCss, /html\[data-theme="amber"\][\s\S]*?\.chat-composer:focus-within\s*\{[\s\S]*?border-top-color:\s*var\(--accent\)/,
    '琥珀对话页聚焦时顶线要变亮');

  // 顶栏小球和助手名字的钩子。
  assert.match(app, /'data-orb-mini':\s*'06'/, '琥珀对话页顶栏要放 06 号小球');
  assert.match(app, /'data-orb-mini':\s*'07'/, '冷雾对话页顶栏要放 07 号小球');
  assert.match(app, /--chat-agent-label/, '冷雾消息上方要标助理名字');
});

test('办公室模式已经下线：页面删干净，主窗口里不再有入口和路由', () => {
  const indexHtml = readFileSync(new URL('../src/web/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/web/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/web/style.css', import.meta.url), 'utf8');

  // 办公室的三个页面文件都删了。
  for (const file of ['office.html', 'office.js', 'office-theme.js']) {
    assert.throws(
      () => readFileSync(new URL(`../src/web/${file}`, import.meta.url), 'utf8'),
      /ENOENT/,
      `${file} 应该已经删掉`,
    );
  }

  // 侧边栏没有办公室入口和角标。
  // 注意：id="console-toggle" 是办公室入口；class="console-toggle" 是中控台按钮共用的样式类，别搞混。
  assert.doesNotMatch(indexHtml, /id="console-toggle"/, '侧边栏不该再有办公室模式入口');
  assert.doesNotMatch(indexHtml, /nav-badge-office/, '侧边栏不该再有办公室角标');

  // 主窗口里没有办公室路由、iframe 和专属 IPC。
  assert.doesNotMatch(app, /office-frame/, '主窗口不该再挂办公室 iframe');
  assert.doesNotMatch(app, /navigate\('console'\)/, '主窗口不该再跳办公室路由');
  assert.doesNotMatch(app, /renderOfficeFooter/, '主窗口不该再有办公室底栏');
  assert.doesNotMatch(app, /n0ts:office-ready/, '主窗口不该再接办公室握手消息');
  assert.doesNotMatch(app, /n0ts:embed-session/, '主窗口不该再接办公室内嵌消息');

  // 样式里没有办公室专属规则。
  assert.doesNotMatch(css, /office-frame/, '样式里不该再有办公室 iframe 规则');
  assert.doesNotMatch(css, /data-mode="console"/, '样式里不该再有办公室模式规则');
});

test('Web 端不直接使用 Node 全局（Android WebView 里 process 不存在）', () => {
  for (const file of ['../src/web/app.js', '../src/web/ui-components.js', '../src/web/command-deck.js']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    const lines = source.split('\n');
    const bad = lines
      .map((line, index) => ({ line, index: index + 1 }))
      .filter(({ index }) => {
        const current = lines[index - 1] || '';
        if (!/\bprocess\./.test(current)) return false;
        const previous = lines[index - 2] || '';
        return !/typeof\s+process/.test(current) && !/typeof\s+process/.test(previous);
      });
    assert.deepEqual(bad.map(({ index }) => index), [], `${file} 里不能在浏览器环境直接用 process`);
  }
});
