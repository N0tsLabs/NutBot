/**
 * 定时与协作例程提示词：决策圆桌、早晚简报与周期复盘。
 */

export function roundtablePrompt(cfg = {}) {
  if (!cfg.enabled) return '';
  if (cfg.auto === 'off') {
    return '决策圆桌已开启，但只有用户明确说「讨论一下 / 你们讨论」时才调用 roundtable，不要自动开。';
  }
  if (cfg.auto === 'ask') {
    return '遇到高风险、信息不足或方案冲突的决策时，先问用户要不要开圆桌（说明大概多花多少 token），不要自动开。';
  }
  return '遇到高风险、信息不足或方案冲突的决策，先调用 roundtable 让不同模型独立讨论；结论仍需要用户拍板时再问用户。日常小事、事实查询、能用测试验证的代码问题不要开圆桌，避免浪费 token。';
}

/** 复盘/简报的 system prompt。比主对话短，并且有明确输出合同。 */
export function briefSystemPrompt({ kind = 'daily', persona = '', memory = '', label = '每日复盘' } = {}) {
  if (kind === 'morning') {
    return [
      persona,
      memory ? `长期记忆：\n${memory}` : '',
      '现在生成早晨简报。只提醒今天真正需要用户注意的事。',
      '只输出一行 JSON：{"speak":true,"text":"一句话"} 或 {"speak":false}。',
      '没有值得说的事就输出 {"speak":false}，不要为了有输出而凑内容。',
    ].filter(Boolean).join('\n');
  }
  const emptyLine = kind === 'weekly' ? '这一周没有需要复盘的事。' : '今天没有需要复盘的事。';
  return [
    persona,
    memory ? `长期记忆：\n${memory}` : '',
    `现在生成${label}。`,
    '输出要求：',
    '- 最多 3 段，正文不超过 180 字；',
    `- 没有完成任务、没有新长期记忆、没有待审批、没有卡住任务时，只输出一句：${emptyLine}`,
    '- 不写标题、日期，不列系统自己的简报/复盘定时任务，不要加“一句话总结”；',
    '- 只写：完成了什么、卡住了什么、记住了什么、明天真正需要提醒的事。',
    '直接输出正文，不要输出推理过程，不要用 Markdown 标题。',
  ].filter(Boolean).join('\n');
}

export function planModePrompt() {
  return [
    '你现在处于计划模式：先探索（读文件、看目录、查资料），不要直接修改任何东西。',
    '探索完调用 present_plan 提交计划：写清要做哪几步、改哪些文件、有什么风险。',
    '提交后等用户批准；被拒绝就按反馈继续规划，不要偷偷开始执行。',
  ].join('\n');
}
