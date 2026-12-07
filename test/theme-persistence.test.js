import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

  // 写入深色。
  const saved = await json(`${base}/api/config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ui: { theme: 'dark' } }),
  });
  assert.equal(saved.status, 200);
  config = await json(`${base}/api/config`, { headers });
  assert.equal(config.body.ui.theme, 'dark');

  // 非法主题不能写进去。
  const invalid = await json(`${base}/api/config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ui: { theme: 'blue' } }),
  });
  assert.equal(invalid.status, 400);
  config = await json(`${base}/api/config`, { headers });
  assert.equal(config.body.ui.theme, 'dark');

  // 模拟关闭软件再打开：同一个 home，不重新 init。
  await server.close();
  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
  base = `http://127.0.0.1:${server.port}`;
  headers = {
    authorization: `Bearer ${server.core.settings.uiToken}`,
    'content-type': 'application/json',
  };
  config = await json(`${base}/api/config`, { headers });
  assert.equal(config.body.ui.theme, 'dark', '重启后深色主题应该保留');

  // 改成浅色，再重启一次，确认不是只记住第一次。
  await json(`${base}/api/config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ui: { theme: 'light' } }),
  });
  await server.close();
  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
  base = `http://127.0.0.1:${server.port}`;
  headers = { authorization: `Bearer ${server.core.settings.uiToken}` };
  config = await json(`${base}/api/config`, { headers });
  assert.equal(config.body.ui.theme, 'light', '重启后浅色主题应该保留');
});

test('前端主题读写仍然接在软件数据上，防止回归成只存 localStorage', () => {
  const app = readFileSync(new URL('../src/web/app.js', import.meta.url), 'utf8');
  const office = readFileSync(new URL('../src/web/office.js', import.meta.url), 'utf8');

  // 启动时从 /api/config 恢复，切换时写回 /api/config。
  assert.match(app, /data\?\.ui\?\.theme/);
  assert.match(app, /saveThemeToServer/);
  assert.match(app, /\/api\/config/);
  assert.match(app, /ui:\s*\{\s*theme\s*\}/);
  // 中控台的主题按钮需要把选择同步回父页面。
  assert.match(office, /n0ts:theme-change/);
});

test('Web 端不直接使用 Node 全局（Android WebView 里 process 不存在）', () => {
  for (const file of ['../src/web/app.js', '../src/web/ui-components.js', '../src/web/office.js']) {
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
