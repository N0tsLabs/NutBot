/**
 * 手机操作的判断规则：界面障碍识别 + App 黑白名单。
 *
 * 这里只放纯函数，不碰设备通道；所有手机动作都由手机 App 的无障碍服务执行。
 */

/** 识别挡路的界面：登录墙、权限弹窗、验证码。 */
export function detectObstacle(nodes) {
  const texts = (nodes || []).map((node) => `${node.text || ''} ${node.desc || ''}`).join(' ');
  // 支付/下单界面绝不能让模型自己往下点：这类必须用户本人确认
  if (/确认支付|立即支付|去支付|收银台|输入支付密码|支付密码|免密支付|付款码|确认订单|提交订单|立即购买|花呗|信用卡还款/.test(texts)) {
    return { type: 'payment', hint: '这是支付/下单界面，必须由用户本人确认，我不能代付' };
  }
  if (/设置密码|修改密码|更改密码|重置密码|新密码|确认密码|输入密码|密码设置/.test(texts)) {
    return { type: 'password', hint: '这是密码设置/输入界面，必须由用户本人操作，我不能代填或修改密码' };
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
