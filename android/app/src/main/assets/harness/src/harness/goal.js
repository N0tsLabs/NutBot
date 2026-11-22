/**
 * 长期目标：一个会话同时只有一个进行中的目标，跨多轮继续做，直到完成或放弃。
 *
 * 参考 DSH 的 dsh-goal：create / edit / pause / resume / complete / blocked，
 * 每轮自动续行，轮数有上限（默认 40）。
 */
import { randomId } from '../core/ids.js';
import { N0tsError } from '../core/errors.js';

export const GOAL_KEY = 'chat/goal';
export const DEFAULT_MAX_ROUNDS = 40;

/** @returns {null | { id: string, objective: string, status: string, rounds: number, maxRounds: number, staleRounds: number, note: string, createdAt: string, updatedAt: string }} */
export function readGoal(core) {
  const value = core.state.get(GOAL_KEY, null);
  if (!value || typeof value !== 'object' || !value.objective) return null;
  return {
    id: String(value.id || ''),
    objective: String(value.objective),
    status: String(value.status || 'active'),
    rounds: Number(value.rounds) || 0,
    maxRounds: Number(value.maxRounds) || DEFAULT_MAX_ROUNDS,
    staleRounds: Number(value.staleRounds) || 0,
    note: String(value.note || ''),
    createdAt: value.createdAt || new Date().toISOString(),
    updatedAt: value.updatedAt || new Date().toISOString(),
  };
}

function save(core, goal) {
  core.state.set(GOAL_KEY, { ...goal, updatedAt: new Date().toISOString() });
  core.kick?.();
  return goal;
}

/** @param {{ objective?: string, maxRounds?: number }} options */
export function createGoal(core, options = {}) {
  const objective = options.objective;
  const maxRounds = options.maxRounds ?? DEFAULT_MAX_ROUNDS;
  const text = String(objective || '').trim();
  if (!text) throw badInput('目标不能为空');
  const current = readGoal(core);
  if (current && current.status === 'active') {
    throw badInput('已经有一个进行中的目标，先完成或放弃它');
  }
  const goal = {
    id: randomId('goal', 10),
    objective: text.slice(0, 600),
    status: 'active',
    rounds: 0,
    maxRounds: Math.min(200, Math.max(1, Number(maxRounds) || DEFAULT_MAX_ROUNDS)),
    staleRounds: 0,
    note: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  return save(core, goal);
}

export function setGoalStatus(core, status, note = '') {
  const goal = readGoal(core);
  if (!goal) throw badInput('现在没有目标');
  const allowed = new Set(['active', 'paused', 'complete', 'blocked']);
  if (!allowed.has(status)) throw badInput(`不支持的状态：${status}`);
  return save(core, { ...goal, status, note: String(note || '').slice(0, 400) });
}

export function editGoal(core, patch = {}) {
  const goal = readGoal(core);
  if (!goal) throw badInput('现在没有目标');
  const next = { ...goal };
  if (patch.objective !== undefined) {
    const text = String(patch.objective || '').trim();
    if (!text) throw badInput('目标不能为空');
    next.objective = text.slice(0, 600);
  }
  if (patch.maxRounds !== undefined) {
    next.maxRounds = Math.min(200, Math.max(1, Number(patch.maxRounds) || DEFAULT_MAX_ROUNDS));
  }
  return save(core, next);
}

export function clearGoal(core) {
  core.state.set(GOAL_KEY, null);
  core.kick?.();
  return null;
}

/** 一轮跑完后推进；返回是否应该继续。progressed=false 表示这轮没有工具/文件等实际推进。 */
export function advanceGoalRound(core, options = {}) {
  const goal = readGoal(core);
  if (!goal || goal.status !== 'active') return { goal, continue: false, reason: 'inactive' };
  const progressed = options.progressed !== false;
  const staleRounds = progressed ? 0 : (goal.staleRounds || 0) + 1;
  const next = { ...goal, rounds: goal.rounds + 1, staleRounds };
  if (staleRounds >= 3) {
    next.status = 'paused';
    next.note = '连续 3 轮没有实际进展，已暂停；确认卡点后说「继续目标」恢复';
    save(core, next);
    return { goal: next, continue: false, reason: 'stale' };
  }
  save(core, next);
  if (next.rounds >= next.maxRounds) return { goal: next, continue: false, reason: 'max' };
  return { goal: next, continue: true, reason: '' };
}

/** 给模型看的目标段落。 */
export function goalPrompt(goal) {
  if (!goal || goal.status !== 'active') return '';
  return [
    `当前长期目标（第 ${goal.rounds + 1}/${goal.maxRounds} 轮）：${goal.objective}`,
    goal.staleRounds ? `注意：已经连续 ${goal.staleRounds} 轮没有实际进展，先确认卡点，不要重复空转。` : '',
    '每轮先把这一轮要做的推进一点点，做完就停下来汇报进度，不要一次做完所有事。',
    '目标已经达成时调用 update_goal 传 status=complete；确实做不下去时传 status=blocked 并说明卡在哪。',
    '不要为了凑轮数而做无用功。',
  ].join('\n');
}

/** 续行时给模型的那句话（不进聊天记录，只在内部历史里）。 */
export function continuationPrompt(goal) {
  return `[目标续行] 继续推进这个目标：${goal.objective}。先看当前进展，做下一步，然后停下汇报。`;
}

function badInput(message) {
  return new N0tsError(message, { code: 'goal_bad_state', status: 400 });
}
