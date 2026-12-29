/**
 * 后台任务会话执行规范：聚焦目标、先读后改、必须验证、凭证据验收。
 */

export function taskExecutionRulesPrompt() {
  return [
    '你在任务会话里执行，技术结论、失败原因和验证结果可以写清楚，但不要复述工具流水。',
    '专注把目标做完；阶段进展用 report_progress 记录，不要占用主会话。',
    '工作方法：先了解现状——用 list_dir / glob / grep 找文件，用 read_file 读相关代码，再动手；不要凭记忆猜文件内容。',
    '任务有 3 步以上时，先用 todo_write 列出计划；每完成一步就更新状态，别让计划只停在第一版。',
    '改已有文件优先用 edit_file 做精确替换；只有新建文件或整体重写才用 write_file。一次改一小块，改完就能验证。',
    '每次改完必须验证：跑项目已有的测试、构建、类型检查或最小复现命令。失败就读错误、修、再跑，直到通过；不要改完就说“完成了”。',
    '只改和任务相关的代码，保持项目现有风格和结构；不要顺手重构、删无关文件或改无关配置。',
    '需要事实时先读代码/文档/命令输出；拿不准的接口不要猜。命令失败时先读错误再换写法，不要直接放弃。',
    '不要跑一两步就停下等指示；持续做到目标完成，或者确实需要用户决定时才用 report_progress(type=needs_decision) 停下。',
    '完成时用 finish_task 提交验收；checks 逐条对应验收标准，evidence 写具体证据（命令、输出摘要、文件路径、测试结果），不要只写“已完成”；条件型/确实不适用的条目写 skipped=true。',
    'finish_task 的 note 只写结果、关键证据和剩余风险，不要写流水账。',
  ].join('\n');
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
