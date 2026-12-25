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

test('前端主题读写仍然接在软件数据上，支持浅色与深色两套新版主题', () => {
  const useTheme = readFileSync(new URL('../frontend/src/composables/useTheme.js', import.meta.url), 'utf8');
  const useAppStore = readFileSync(new URL('../frontend/src/composables/useAppStore.js', import.meta.url), 'utf8');
  const themesCss = readFileSync(new URL('../frontend/src/styles/themes.css', import.meta.url), 'utf8');
  const settingsVue = readFileSync(new URL('../frontend/src/apps/main/views/SettingsView.vue', import.meta.url), 'utf8');

  assert.match(useAppStore, /configRes\.ui\?\.theme/);
  assert.match(useTheme, /\/api\/config/);
  assert.match(useTheme, /ui:\s*\{\s*theme:\s*next\s*\}/);
  assert.match(useTheme, /n0ts\.theme/);

  for (const theme of ['light', 'dark']) {
    assert.match(useTheme, new RegExp(`id:\\s*'${theme}'`), `主题列表缺少 ${theme}`);
    assert.match(themesCss, new RegExp(`data-theme="${theme}"`), `themes.css 缺少 ${theme} 变量块`);
  }
  assert.match(settingsVue, /theme-card/, '设置抽屉要有主题选择卡片');
});

test('构建后的 index.html 不包含内联脚本（符合 CSP script-src self）', () => {
  const indexHtml = readFileSync(new URL('../src/web/index.html', import.meta.url), 'utf8');
  const inlineScripts = [...indexHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1].trim())
    .filter(Boolean);
  assert.deepEqual(inlineScripts, [], 'index.html 里不许有内联脚本（CSP 会拦）');
});

test('Web 端不直接使用 Node 全局（Android WebView 里 process 不存在）', () => {
  for (const file of [
    '../frontend/src/services/api.js',
    '../frontend/src/composables/useAppStore.js',
    '../frontend/src/composables/useTheme.js',
  ]) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bprocess\./, `${file} 里不能在浏览器环境直接用 process`);
  }
});
