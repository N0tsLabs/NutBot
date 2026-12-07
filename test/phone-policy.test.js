/**
 * 手机操作策略：界面障碍识别、App 黑白名单、审批开关。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { detectObstacle, isAppAllowed } from '../src/harness/phone-policy.js';

test('识别挡路的界面：登录墙 / 验证码 / 权限弹窗', () => {
  assert.equal(detectObstacle([{ text: '发送验证码' }, { text: '登录' }]).type, 'login');
  assert.equal(detectObstacle([{ text: '请拖动滑块完成验证' }]).type, 'captcha');
  assert.equal(detectObstacle([{ text: '想要使用您的地理位置。' }]).type, 'permission');
  assert.equal(detectObstacle([{ text: '权限、连接和助理设置' }]), null, '普通页面文字不算弹窗');
  assert.equal(detectObstacle([{ text: '允许助理直接操作手机' }]), null, '设置项不算弹窗');
  assert.equal(detectObstacle([{ text: '允许' }, { text: '拒绝' }]).type, 'permission');
  assert.equal(detectObstacle([{ text: '首页' }, { text: '搜索' }]), null);
});

test('支付/下单界面必须拦截（优先于登录判断）', () => {
  assert.equal(detectObstacle([{ text: '确认支付' }]).type, 'payment');
  assert.equal(detectObstacle([{ text: '收银台' }, { text: '立即支付' }]).type, 'payment');
  assert.equal(detectObstacle([{ text: '提交订单' }]).type, 'payment');
  assert.equal(detectObstacle([{ text: '确认支付' }, { text: '请登录' }]).type, 'payment');
});

test('密码设置/输入界面也要拦截', () => {
  assert.equal(detectObstacle([{ text: '设置密码' }]).type, 'password');
  assert.equal(detectObstacle([{ text: '修改密码' }]).type, 'password');
  assert.equal(detectObstacle([{ text: '新密码' }, { text: '确认密码' }]).type, 'password');
});

test('App 黑白名单：黑名单优先，白名单非空时只允许名单内', () => {
  assert.equal(isAppAllowed({ allow: [], deny: [] }, 'com.tencent.mm').allowed, true);
  assert.equal(isAppAllowed({ deny: ['com.tencent'] }, 'com.tencent.mm').allowed, false);
  assert.equal(isAppAllowed({ allow: ['com.sankuai'] }, 'com.tencent.mm').allowed, false);
  assert.equal(isAppAllowed({ allow: ['com.sankuai'] }, 'com.sankuai.meituan').allowed, true);
  assert.equal(isAppAllowed({ allow: ['com.sankuai'], deny: ['com.sankuai.meituan'] }, 'com.sankuai.meituan').allowed, false);
});

test('手机操作策略：默认需要确认，打开开关后无需确认', () => {
  const entries = new Map();
  const core = {
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
    },
    phone: { status: () => ({ phones: [{ id: 'p1', online: true }] }), call: async () => ({ ok: true, result: {} }) },
  };
  const tools = createAssistantTools({ core, sessionId: 'main' });
  assert.equal(tools.phone_tap.approval(), true, '默认需要确认');
  core.state.set('config/phone', { autoApprove: true });
  assert.equal(tools.phone_tap.approval(), false, '打开开关后无需确认');
});
