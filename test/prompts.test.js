import test from 'node:test';
import assert from 'node:assert/strict';
import { briefSystemPrompt, mainSessionPrompt, roundtablePrompt } from '../src/harness/prompts.js';

test('提示词：主会话只保留一份决策边界，事件处理规则完整', () => {
  const prompt = mainSessionPrompt({
    pendingLines: ['- [needs_decision] 登录任务：需要选方案'],
    directory: '- 任务 A：登录',
    decisionRules: [{ text: '关于登录方案这类决策：必须先问我。' }],
    roundtable: roundtablePrompt({ enabled: true, auto: 'high' }),
  });
  assert.doesNotMatch(prompt, /你是用户唯一的助理/, '前台身份只应出现在主系统提示里');
  assert.match(prompt, /待处理会话事件/);
  assert.match(prompt, /review_task/);
  assert.match(prompt, /必须先问我/);
  assert.match(prompt, /roundtable/);
  assert.equal((prompt.match(/决策边界/g) || []).length, 1);
});

test('提示词：每日复盘有硬性长度和空内容规则', () => {
  const prompt = briefSystemPrompt({
    kind: 'daily',
    persona: '你是坚果。',
    memory: '- 用户喜欢简洁',
    label: '每日复盘',
  });
  assert.match(prompt, /最多 3 段/);
  assert.match(prompt, /不超过 180 字/);
  assert.match(prompt, /只输出一句：今天没有需要复盘的事/);
  assert.match(prompt, /不列系统自己的简报\/复盘定时任务/);
  assert.match(prompt, /不要加“一句话总结”/);
  assert.doesNotMatch(prompt, /直接输出简报正文，可以用短段落或列表/);
});
