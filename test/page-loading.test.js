import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * 页面加载不该卡在骨架屏。
 *
 * 踩过的坑：refreshFlows() 末尾会重绘流程页，而 render() 又会调用
 * views.flows() → refreshFlows()。两边互相调用，页面永远停在骨架屏，
 * 同时以每秒几百次的频率打接口（实测 5 秒 2039 次请求）。
 * 数据本来就来自本机核心，所以页面加载必须只依赖本地接口，不能自转。
 */
test('流程页不许自调用死循环：视图加载时不能整页重绘', () => {
  const app = readFileSync(new URL('../src/web/app.js', import.meta.url), 'utf8');

  assert.match(
    app,
    /if \(state\.route === 'flows' && !state\.flows\.loadingView\) render\(\{ silent: true \}\)/,
    'refreshFlows 重绘前要检查视图是否正在加载',
  );
  assert.match(app, /state\.flows\.loadingView = true;/, 'views.flows 要标记「正在加载」');
  assert.match(app, /state\.flows\.loadingView = false;/, 'views.flows 结束时要清掉标记');
});

test('各页面的数据都来自本机核心，不该在加载时依赖服务端', () => {
  const app = readFileSync(new URL('../src/web/app.js', import.meta.url), 'utf8');

  // 视图里的数据请求都走同源 /api/*（本机核心），不直接打主机地址。
  const viewsBlock = app.slice(app.indexOf('const views = {'), app.indexOf('const views = {') + 40_000);
  const remote = [...viewsBlock.matchAll(/api\((['"`])(https?:\/\/[^'"`]+)\1/g)].map((m) => m[2]);
  assert.deepEqual(remote, [], `视图里不该直接请求远端地址：${remote.join(', ')}`);

  // 本机接口的 GET 有超时兜底，慢的时候不至于把页面永远吊在骨架屏。
  assert.match(app, /timeoutMs\s*=\s*Number\(options\.timeoutMs\)\s*\|\|\s*\(method === 'GET' \? 8_000 : 30_000\)/,
    'GET 请求要有超时兜底');
});
