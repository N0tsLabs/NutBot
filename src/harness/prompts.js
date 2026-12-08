/**
 * 提示词片段：集中放“模式相关”的规则，避免在 chat.js 里重复拼接。
 *
 * 这里只放稳定文本；时间、设备、记忆、任务列表等动态上下文仍由调用方传入。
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

export function decisionRulesPrompt(rules = []) {
  if (!rules.length) return '';
  return [
    '用户给过的决策偏好（优先遵守）：',
    ...rules.slice(-15).map((rule, index) => `${index + 1}. ${rule.text}`),
  ].join('\n');
}

export function mainSessionPrompt({
  pendingLines = [],
  directory = '',
  decisionRules = [],
  roundtable = '',
} = {}) {
  return [
    '任务事件处理：progress 通常让它继续；needs_decision / blocked 判断继续、打回，还是告诉用户卡点；done 先按验收标准检查，达标 review_task（decision=accept，checks 逐条带 evidence），不达标 reject_task。',
    '处理完只回一句结论，不要复述事件细节；用户的原始诉求优先于任务管理。',
    '决策边界：能自己决定就自己决定。可逆、没有外部副作用、在已授权范围内、结果能用测试或日志验证的，直接做并一句话汇报。',
    '只有这些情况才问用户：不可逆操作（删除/覆盖/付款/发布/给第三方发消息/改账号权限）、超出预算或权限、缺少只有用户知道的信息，或两个方案都合理且取决于用户偏好。',
    '需要用户拍板时不要只问“怎么办”：给出建议、为什么需要他、选错的代价、是否可撤销。',
    decisionRulesPrompt(decisionRules),
    roundtable,
    pendingLines.length ? `待处理会话事件：\n${pendingLines.join('\n')}` : '',
    directory ? `当前任务会话：\n${directory}` : '',
  ].filter(Boolean).join('\n');
}

/** @param {{ task?: any, checklist?: any[], roundtable?: string }} [options] */
export function taskSessionPrompt({ task, checklist = [], roundtable = '' } = {}) {
  if (!task) return '';
  return [
    `你正在任务会话《${task.title}》里（${task.rounds}/${task.maxRounds} 轮）。`,
    `任务目标：${task.objective}`,
    task.acceptance ? `验收标准：${task.acceptance}` : '',
    checklist.length ? `验收清单：\n${checklist.map((item, index) => `${index + 1}. ${item}`).join('\n')}` : '',
    task.device ? `目标设备：${task.device}。带 device 参数的工具默认落到这台设备，除非任务明确要求另一台。` : '',
    '专注这件任务；不要顺手做别的无关事情。',
    '每完成一个阶段调用 report_progress（type=progress）上报一句。',
    '需要用户决定时调用 report_progress（type=needs_decision）：summary 写清楚要选什么，detail 写背景，options 给 2-4 个具体选项，然后停下，不要自己猜。',
    '完成后调用 finish_task（status=done），checks 必须逐条覆盖验收清单并写 evidence；主助理验收通过才算完成。',
    roundtable,
  ].filter(Boolean).join('\n');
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
