/**
 * 设备权限角色（最小版本，v0.4 计划的起点）。
 *
 * 默认所有设备权限相同（'admin'）。设备名册里的 `role` 字段是**控制面角色**（server/device）；
 * 这里新增的是**权限角色**：`permissions.<deviceId>`（存在共享状态，随 op log 同步）：
 *   full   —— 完全权限：可以指挥别的设备执行、修改配置、处理审批
 *   member —— 普通成员（默认）：可以对话、查看、修改记忆和自己的工作区，不能跨设备遥控
 *   read   —— 只读：只能对话和查看，不能修改配置/记忆/跨设备操作
 *
 * 判定在「大脑」侧进行：发起 RPC 的设备（/peer/rpc 的 from）权限不足时直接 403。
 * 这是最小版本：没有管理员界面上的完整角色管理，但可以在设备页设置、并随同步生效。
 */
import { forbidden, notFound } from '../core/errors.js';

export const DEVICE_ROLES = ['full', 'member', 'read'];
export const DEFAULT_DEVICE_ROLE = 'full';

export function normalizeRole(value) {
  const role = String(value || '').toLowerCase();
  return DEVICE_ROLES.includes(role) ? role : DEFAULT_DEVICE_ROLE;
}

/** 读某台设备的权限角色；没设置过默认 full（保持旧行为不破坏现有设备）。 */
export function roleOf(core, deviceId) {
  const id = String(deviceId || '');
  if (!id) return DEFAULT_DEVICE_ROLE;
  try {
    const value = core.state?.get?.(`permissions/role/${id}`, null);
    return normalizeRole(value?.role);
  } catch {
    return DEFAULT_DEVICE_ROLE;
  }
}

export function roleLabel(role) {
  return { full: '完全权限', member: '普通成员', read: '只读' }[normalizeRole(role)] || '完全权限';
}

export function setRole(core, deviceId, role, actor = 'local') {
  const id = String(deviceId || '').trim();
  if (!id) throw notFound('缺少设备 id');
  const next = normalizeRole(role);
  core.state.set(`permissions/role/${id}`, { role: next, at: new Date().toISOString(), by: actor });
  core.audit?.append?.({ actor, action: 'device.role', target: id, detail: { role: next } });
  core.kick?.();
  return next;
}

export function listRoles(core) {
  return (core.state?.devices?.() || []).map((device) => ({
    id: device.id,
    name: device.name || device.id,
    role: roleOf(core, device.id),
    roleLabel: roleLabel(roleOf(core, device.id)),
  }));
}

/**
 * 发起设备做某件事时的权限检查。
 * 目前只拦截「跨设备遥控、读取其它设备的敏感数据」这类高危动作；
 * 自己设备/本机默认不受限（保持本地优先）。
 */
export function assertCan(core, fromDeviceId, action, targetDeviceId = '') {
  const from = String(fromDeviceId || '');
  if (!from) return true; // 本机 UI / 系统触发
  if (from === core.deviceId) return true;
  const role = roleOf(core, from);
  if (role === 'full') return true;
  if (role === 'read') {
    // 只读设备仍然可以发起只读的跨设备查询（例如 /api/health）。
    if (action === 'rpc.read') return true;
    throw forbidden('这台设备是只读权限，不能执行这个操作', 'device_readonly');
  }
  // member：允许对话、查看、操作自己的工作区；不允许操作别的设备或修改共享配置。
  if (action === 'rpc.remote' || action === 'config.write' || action === 'memory.write' || action === 'task.create.remote') {
    throw forbidden('这台设备是普通成员，不能跨设备操作或修改共享配置', 'device_forbidden');
  }
  return true;
}

/** 解析 /peer/rpc 的目标与动作，决定要检查什么。 */
export function rpcActionOf(method, path) {
  const target = String(path || '');
  const verb = String(method || 'GET').toUpperCase();
  if (/^\/api\/device\/exec/.test(target)) return 'rpc.remote';
  if (/^\/api\/tasks/.test(target) && verb !== 'GET') return 'rpc.remote';
  if (/^\/api\/config/.test(target) && verb !== 'GET') return 'config.write';
  if (/^\/api\/memory/.test(target) && verb !== 'GET') return 'memory.write';
  if (/^\/api\/sessions/.test(target) && verb === 'POST') return 'rpc.remote';
  if (verb === 'GET') return 'rpc.read';
  return 'rpc.remote';
}
