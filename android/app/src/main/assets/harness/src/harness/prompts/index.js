/**
 * 提示词模块化统一入口。
 */
export { WARMTH_PRESETS, buildPersonaPrompt } from './persona.js';
export {
  decisionRulesPrompt,
  mainChatStylePrompt,
  mainOrchestratorPrompt,
  mainSessionPrompt,
} from './assistant.js';
export { taskExecutionRulesPrompt, taskSessionPrompt } from './task.js';
export { browserPolicyPrompt, deviceAndSelfManagePrompt } from './tools-policy.js';
export { safetyRulesPrompt, safetyOverrideReminder } from './safety.js';
export { roundtablePrompt, briefSystemPrompt, planModePrompt } from './routines.js';
