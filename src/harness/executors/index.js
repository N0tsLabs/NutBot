/**
 * 执行器注册表。新增执行器 = 新建一个文件 + 在这里注册 + 策略里放行。
 *
 * 核心保持薄：桌面 GUI 自动化、浏览器操作这类能力应该作为独立工具/插件接入，
 * 而不是长在核心里。核心越小，越容易审计，也越容易替换实现。
 */
import { shellExecutor } from './shell.js';
import { agentExecutor } from './agent.js';
import { noopExecutor } from './noop.js';

export const executors = new Map([
  ['shell', shellExecutor],
  ['agent', agentExecutor],
  ['noop', noopExecutor],
]);

export function getExecutor(name) {
  const executor = executors.get(name);
  if (!executor) throw new Error(`本机不支持执行器：${name}`);
  return executor;
}

export function executorNames() {
  return [...executors.keys()];
}
