/**
 * 内置浏览器设计模式：上下文拼装与页面脚本导出。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildDesignContext } from '../src/web/design-context.js';

const require = createRequire(import.meta.url);

test('设计上下文：包含选择器、关键样式、HTML 和截图提示', () => {
  const text = buildDesignContext({
    selector: '#hero > h1',
    tag: 'h1',
    classes: ['title', 'title--xl'],
    html: '<h1 class="title">你好</h1>',
    rect: { width: 320, height: 48 },
    styles: {
      display: 'block',
      fontFamily: 'Inter, sans-serif',
      fontSize: '32px',
      fontWeight: '700',
      color: 'rgb(17, 17, 19)',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      backgroundImage: 'none',
      boxShadow: 'none',
    },
    page: { title: '首页', url: 'https://example.com/' },
  });
  assert.match(text, /【设计上下文】/);
  assert.match(text, /#hero > h1/);
  assert.match(text, /font-size: 32px/);
  assert.match(text, /<h1 class="title">你好<\/h1>/);
  assert.match(text, /元素截图已附上/);
  assert.doesNotMatch(text, /background-image: none/);
});

test('设计上下文：缺字段时安全返回空字符串', () => {
  assert.equal(buildDesignContext(null), '');
  assert.equal(buildDesignContext({}), '');
});

test('设计模式页面脚本：导出点选与 inspect', () => {
  const pick = require('../src/desktop/builtin-pick.cjs');
  assert.equal(typeof pick.builtinPickInPage, 'function');
  assert.equal(typeof pick.builtinDescribeInPage, 'function');
  assert.match(pick.builtinPickInPage.toString(), /__n0tsPicker/);
  assert.match(pick.builtinDescribeInPage.toString(), /describeElement/);
});
