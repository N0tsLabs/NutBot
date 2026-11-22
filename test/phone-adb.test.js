/**
 * adb 驱动：元素树解析、按文字点击的选择逻辑（精确 > 前缀 > 包含，优先可点）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AdbPhone, detectObstacle, isAppAllowed, parseUiDump } from '../src/harness/phone-adb.js';

const XML = `<?xml version='1.0' encoding='UTF-8'?>
<hierarchy rotation="0">
  <node index="0" text="" class="android.widget.FrameLayout" package="com.android.settings" bounds="[0,0][720,1440]">
    <node index="0" text="要允许“NutBot”向您发送通知吗？" class="android.widget.TextView" clickable="false" bounds="[88,610][631,662]" />
    <node index="1" text="允许" class="android.widget.Button" clickable="true" bounds="[88,708][631,806]" />
    <node index="2" text="不允许" class="android.widget.Button" clickable="true" bounds="[88,814][631,912]" />
    <node index="3" text="密码" class="android.widget.EditText" password="true" bounds="[40,900][680,980]" />
  </node>
</hierarchy>`;

test('解析元素树：文字、坐标、可点击、密码框清空', () => {
  const nodes = parseUiDump(XML, 10);
  const allow = nodes.find((node) => node.text === '允许');
  assert.deepEqual(allow.bounds, [88, 708, 631, 806]);
  assert.equal(allow.clickable, true);

  const title = nodes.find((node) => node.text.startsWith('要允许'));
  assert.equal(title.clickable, false);

  const password = nodes.find((node) => node.class.includes('EditText'));
  assert.equal(password.text, '', '密码框文字不能读出来');
});

test('解析元素树：maxNodes 生效', () => {
  const nodes = parseUiDump(XML, 2);
  assert.equal(nodes.length, 2);
});

test('按文字点击：命中按钮而不是同名的标题', async () => {
  const phone = new AdbPhone({});
  const tapped = [];
  // 不碰真机：替换掉树和点击
  phone.ensure = async () => ({ connected: true });
  phone.tree = async () => ({ package: 'com.android.settings', nodes: parseUiDump(XML, 20) });
  phone.tapPoint = async (x, y, by) => { tapped.push({ x, y, by }); return { tapped: true, x, y, by }; };

  const result = await phone.click({ text: '允许' });
  assert.equal(result.tapped, true);
  // 「允许」按钮中心 (359, 757)，不能点到标题 (359, 636)
  assert.deepEqual([tapped[0].x, tapped[0].y], [360, 757]);
});

test('按文字点击：找不到就退回坐标', async () => {
  const phone = new AdbPhone({});
  const tapped = [];
  phone.ensure = async () => ({ connected: true });
  phone.tree = async () => ({ package: 'x', nodes: parseUiDump(XML, 20) });
  phone.tapPoint = async (x, y, by) => { tapped.push({ x, y, by }); return { tapped: true, x, y, by }; };
  await phone.click({ text: '不存在的按钮', x: 10, y: 20 });
  assert.deepEqual(tapped[0], { x: 10, y: 20, by: 'point' });
});

test('等界面稳定：连续两次指纹相同才算稳定', async () => {
  const phone = new AdbPhone({});
  let calls = 0;
  phone.tree = async () => {
    calls += 1;
    // 前两次是旧界面，之后稳定
    const text = calls <= 2 ? `loading-${calls}` : '已加载';
    return { package: 'x', nodes: [{ text, desc: '', bounds: [0, 0, 10, 10], clickable: false }] };
  };
  const result = await phone.waitStable({ timeoutMs: 2000, quietMs: 200, intervalMs: 50 });
  assert.equal(result.stable, true);
  assert.ok(calls >= 3);
});

test('等界面稳定：一直变化就超时返回 unstable', async () => {
  const phone = new AdbPhone({});
  let calls = 0;
  phone.tree = async () => {
    calls += 1;
    return { package: 'x', nodes: [{ text: `tick-${calls}`, desc: '', bounds: [0, 0, 10, 10], clickable: false }] };
  };
  const result = await phone.waitStable({ timeoutMs: 400, quietMs: 200, intervalMs: 50 });
  assert.equal(result.stable, false);
});
test('识别挡路的界面：登录墙 / 验证码 / 权限弹窗', () => {
  assert.equal(detectObstacle([{ text: '发送验证码' }, { text: '登录' }]).type, 'login');
  assert.equal(detectObstacle([{ text: '请拖动滑块完成验证' }]).type, 'captcha');
  assert.equal(detectObstacle([{ text: '想要使用您的地理位置。' }]).type, 'permission');
  assert.equal(detectObstacle([{ text: '权限、连接和助理设置' }]), null, '普通页面文字不算弹窗');
  assert.equal(detectObstacle([{ text: '允许助理直接操作手机' }]), null, '设置项不算弹窗');
  assert.equal(detectObstacle([{ text: '允许' }, { text: '拒绝' }]).type, 'permission');
  assert.equal(detectObstacle([{ text: '首页' }, { text: '搜索' }]), null);
});
test('手机操作策略：默认需要确认，打开开关后无需确认', async () => {
  const entries = new Map();
  const core = {
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
    },
    phone: { status: () => ({ phones: [{ id: 'p1', online: true }] }), call: async () => ({ ok: true, result: {} }) },
  };
  const { createAssistantTools } = await import('../src/harness/assistant-tools.js');
  const tools = createAssistantTools({ core, sessionId: 'main' });
  assert.equal(typeof tools.phone_tap.approval, 'function');
  assert.equal(tools.phone_tap.approval(), true, '默认要确认');
  core.state.set('config/phone', { autoApprove: true });
  assert.equal(tools.phone_tap.approval(), false, '开关打开后不再确认');
});
test('支付/下单界面必须拦截（优先于登录判断）', () => {
  assert.equal(detectObstacle([{ text: '确认支付' }]).type, 'payment');
  assert.equal(detectObstacle([{ text: '收银台' }, { text: '立即支付' }]).type, 'payment');
  assert.equal(detectObstacle([{ text: '提交订单' }]).type, 'payment');
  assert.equal(detectObstacle([{ text: '确认支付' }, { text: '请登录' }]).type, 'payment');
});

test('App 黑白名单：黑名单优先，白名单非空时只允许名单内', () => {
  assert.equal(isAppAllowed({ allow: [], deny: [] }, 'com.tencent.mm').allowed, true);
  assert.equal(isAppAllowed({ deny: ['com.tencent'] }, 'com.tencent.mm').allowed, false);
  assert.equal(isAppAllowed({ allow: ['com.sankuai'] }, 'com.tencent.mm').allowed, false);
  assert.equal(isAppAllowed({ allow: ['com.sankuai'] }, 'com.sankuai.meituan').allowed, true);
  assert.equal(isAppAllowed({ allow: ['com.sankuai'], deny: ['com.sankuai.meituan'] }, 'com.sankuai.meituan').allowed, false);
});