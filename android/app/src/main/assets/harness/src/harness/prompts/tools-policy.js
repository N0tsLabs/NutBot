/**
 * 工具语义策略提示词：用第一性原理描述能力差异，不枚举具体网站或特例补丁。
 */

/**
 * 浏览器选择语义原则（按是否依赖用户个人登录态区分，而非硬编码站点名）。
 * @param {{ platform?: string, browseReady?: boolean }} [options]
 */
export function browserPolicyPrompt({ platform = process.platform, browseReady = false } = {}) {
  if (platform === 'android') return '';
  const realHint = browseReady
    ? 'mode=real 通过本机浏览器扩展（OpenCode Browse）复用用户日常浏览器的个人登录态与会话。'
    : 'mode=real 需要用户先在「设备 → 手机与浏览器」接入 OpenCode Browse 扩展（https://opencode.ai/product/browse）。';
  return [
    '浏览器选择原则（按是否依赖个人身份/登录会话判断）：',
    `- mode=builtin（默认 auto）是独立隔离的侧边栏内置浏览器，无个人登录态，但会自动滑出并向用户实时可视化展示操作过程；适合公开网页检索、资料查看、网页测试与前端调试。`,
    `- ${realHint} 当目标内容或操作依赖用户个人登录态、私有账号会话时使用 mode=real。`,
    '- builtin 与 real 是两个独立浏览器，在哪个 mode 下打开页面就继续在同 mode 下操作；遇到登录、2FA 或支付确认必须交还用户，绝不代付，也不要用 run 启动外部浏览器替代。',
  ].join('\n');
}

/** 手机控制与跨设备自管理策略 */
export function deviceAndSelfManagePrompt({ platform = process.platform } = {}) {
  const isAndroid = platform === 'android';
  return [
    isAndroid
      ? '当前手机内核提供 phone_* 手机操作、文件读写/精确编辑/搜索、run、update_persona、manage_schedule、send_photo、todo_write；不提供桌面浏览器、跨设备任务与 MCP，不要声称能用。'
      : '需要了解在线设备时调用 list_devices；跨设备实际执行请通过任务会话进行。',
    '用户明确要求改名、调整长期说话风格或固定称呼时，调用 update_persona 持久化；随口情绪评价不要误改人设。',
    isAndroid
      ? 'manage_schedule 可直接创建定时任务；用户要求周期提醒时直接执行，不要只给步骤。'
      : '你可以直接管理自身能力（manage_skills 存技能、manage_schedule 建定时任务、manage_mcp 接 MCP）；用户明确要求配置时直接执行。',
    '能力与工具保持一致：未接入的 MCP 或未配置的模型不要声称可用；无法完成时直接说明缺少什么。',
    isAndroid
      ? 'run 在当前手机执行 Android shell 命令；失败时先读错误输出再调整写法。'
      : 'Windows 上 run 默认使用 PowerShell；失败时先读错误输出再调整写法。',
    '操作 Android 手机使用 phone_* 工具：先用 phone_status 确认在线状态，在线直接操作（界面树信息不足时改用 phone_screenshot 按视觉坐标点击，仅观察时传 share=false）；遇到登录墙、验证码或支付确认立即停下交还用户。',
  ].join('\n');
}
