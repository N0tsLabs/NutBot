/**
 * 执行策略引擎。
 *
 * 这是整个系统里最该「保守」的地方：一个能 SSH 到所有电脑的 LLM，
 * 等于把你的全部数字资产交给了一段概率模型。策略分三层：
 *   1. 执行器白名单（只允许 shell / agent / nutbot 等已知类型）；
 *   2. 黑名单硬拦截（不可绕过的危险模式，如 rm -rf /）；
 *   3. 默认动作（full 直接跑 / allowlist 命中即跑 / ask 等待人工批准）。
 *
 * 注意：黑名单永远无法穷举，真正的边界应该是「设备端的 OS 沙箱 + 最小权限账号」。
 * 这里做的是「防手滑」，不是「防定向攻击」。详见 docs/security.md。
 */
import { badRequest } from './errors.js';

/** @typedef {{ defaultMode?: string, onMiss?: string, allow?: string[], deny?: string[], allowedExecutors?: string[] }} Policy */

function compilePatterns(patterns, label) {
  if (!Array.isArray(patterns)) return [];
  return patterns.map((pattern) => {
    try {
      return { source: pattern, regex: new RegExp(pattern, 'i') };
    } catch (err) {
      throw badRequest(`${label} 中的正则非法：${pattern}（${err.message}）`, 'policy_invalid');
    }
  });
}

/**
 * 预编译策略，避免每次任务都重新构造 RegExp。
 * @param {Policy} policy
 */
export function compilePolicy(policy = {}) {
  return {
    defaultMode: policy.defaultMode || 'allowlist',
    onMiss: policy.onMiss || 'ask',
    allowedExecutors: new Set(policy.allowedExecutors || ['shell', 'agent', 'nutbot', 'noop']),
    allow: compilePatterns(policy.allow, 'allow'),
    deny: compilePatterns(policy.deny, 'deny'),
  };
}

/**
 * @param {ReturnType<typeof compilePolicy>} compiled
 * @param {{ executor?: string, command?: string }} input
 * @returns {{ decision: 'allow' | 'deny' | 'ask', reason: string, rule?: string }}
 */
export function evaluatePolicy(compiled, input = {}) {
  const executor = input.executor || 'shell';
  const command = input.command || '';

  if (!compiled.allowedExecutors.has(executor)) {
    return { decision: 'deny', reason: `执行器 ${executor} 未在 allowedExecutors 中启用`, rule: 'allowedExecutors' };
  }

  for (const rule of compiled.deny) {
    if (rule.regex.test(command)) {
      return { decision: 'deny', reason: `命中危险命令黑名单：${rule.source}`, rule: rule.source };
    }
  }

  if (compiled.defaultMode === 'full') {
    return { decision: 'allow', reason: '策略为 full，直接执行', rule: 'defaultMode' };
  }

  for (const rule of compiled.allow) {
    if (rule.regex.test(command)) {
      return { decision: 'allow', reason: `命中白名单：${rule.source}`, rule: rule.source };
    }
  }

  if (compiled.defaultMode === 'ask') {
    return { decision: 'ask', reason: '策略为 ask，需要人工批准', rule: 'defaultMode' };
  }

  if (compiled.onMiss === 'deny') {
    return { decision: 'deny', reason: '未命中白名单且 onMiss=deny', rule: 'onMiss' };
  }
  return { decision: 'ask', reason: '未命中白名单，转人工批准', rule: 'onMiss' };
}

/** 把任务请求的运行时长收敛到策略上限内。 */
export function clampTimeout(policy, requestedSec, fallbackSec = 900) {
  const max = Number(policy?.maxRuntimeSec) > 0 ? Number(policy.maxRuntimeSec) : 900;
  const wanted = Number(requestedSec) > 0 ? Number(requestedSec) : fallbackSec;
  return Math.max(1, Math.min(wanted, max));
}
