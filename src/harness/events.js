/**
 * 事件触发：把「发生了什么」和「要做什么」分开。
 *
 * 支持的事件（与 state.js 的 EVENT_TYPES 保持一致）：
 *   task.succeeded / task.failed / task.timeout / task.awaiting_approval
 *   approval.requested
 *   schedule.failed
 *   device.online / device.offline
 *   webhook.received
 *   file.changed
 *
 * 动作：
 *   notify  写一条主会话消息，并推送到主要 IM 渠道
 *   task    开一个任务（agent / shell）
 *   skill   用某个技能开任务
 *
 * 多设备只由大脑设备执行；peer 模式由 id 最小的在线设备执行，避免重复触发。
 */
import { randomId } from '../core/ids.js';
import { inQuietHours } from './proactive.js';

const EVENT_LABELS = {
  'task.succeeded': '任务完成',
  'task.failed': '任务失败',
  'task.timeout': '任务超时',
  'task.awaiting_approval': '任务等待批准',
  'approval.requested': '操作等待批准',
  'schedule.failed': '定时任务失败',
  'device.online': '设备上线',
  'device.offline': '设备离线',
  'webhook.received': '收到 Webhook',
  'file.changed': '文件变化',
};

export class EventAutomation {
  constructor(options) {
    this.core = options.core;
    this.logger = options.logger;
    this.listener = (payload) => this.onEvent(payload).catch?.(() => {});
    this.lastOnline = new Map();
    this.running = new Set();
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.core.events.on('task.updated', this.listener);
    this.core.events.on('chat.event', this.listener);
    this.core.events.on('device.updated', this.listener);
    this.core.events.on('file.changed', this.listener);
    this.core.events.on('webhook.received', this.listener);
    for (const device of this.core.peers?.peers?.() || []) {
      this.lastOnline.set(device.id, device.online !== false);
    }
  }

  stop() {
    if (!this.started) return;
    this.started = false;
    this.core.events.off('task.updated', this.listener);
    this.core.events.off('chat.event', this.listener);
    this.core.events.off('device.updated', this.listener);
    this.core.events.off('file.changed', this.listener);
    this.core.events.off('webhook.received', this.listener);
  }

  /** 是否由本机负责执行事件规则。 */
  async owns() {
    if (this.core.mode === 'client') return false;
    try {
      const cluster = await this.core.cluster();
      const online = (cluster.devices || []).filter((device) => device.online !== false);
      const selfIsServer = online.some((device) => device.id === this.core.deviceId && device.role === 'server');
      if (!selfIsServer && online.length > 1) {
        const owner = online.map((device) => device.id).sort()[0];
        return owner === this.core.deviceId;
      }
    } catch {
      /* 单机 */
    }
    return true;
  }

  async onEvent(payload) {
    if (!payload || typeof payload !== 'object') return;
    const event = this.eventOf(payload);
    if (!event) return;
    const rules = this.core.state.eventRules?.().filter((rule) => rule.enabled && rule.event === event) || [];
    if (!rules.length) return;
    if (!(await this.owns())) return;
    const context = this.contextOf(event, payload);
    for (const rule of rules) {
      if (this.running.has(rule.id)) continue;
      if (!this.canRun(rule)) continue;
      this.running.add(rule.id);
      try {
        await this.apply(rule, event, context);
        this.markRun(rule);
      } catch (err) {
        this.logger?.warn?.('事件规则执行失败', { id: rule.id, event, error: err.message });
      } finally {
        this.running.delete(rule.id);
      }
    }
  }

  eventOf(payload) {
    if (payload.type === 'chat.event') return this.eventOf(payload.payload || {});
    if (payload.type === 'approval') return 'approval.requested';
    if (payload.type === 'file.changed') return 'file.changed';
    if (payload.type === 'webhook.received') return 'webhook.received';
    if (payload.type === 'device.updated' || (payload.id && !payload.status && !payload.event && !payload.record)) {
      const id = String(payload.id || payload.payload?.id || '');
      if (!id) return '';
      const device = (this.core.peers?.peers?.() || []).find((item) => item.id === id);
      if (!device) return '';
      const was = this.lastOnline.get(id);
      const now = device.online !== false;
      this.lastOnline.set(id, now);
      if (was === undefined) return '';
      return was === now ? '' : now ? 'device.online' : 'device.offline';
    }
    if (payload.type === 'task.updated' || payload.task || (payload.id && payload.status)) {
      const task = payload.task || payload;
      if (!task?.status) return '';
      if (task.scheduleId && ['failed', 'timeout', 'rejected'].includes(task.status)) return 'schedule.failed';
      if (task.status === 'succeeded') return 'task.succeeded';
      if (task.status === 'timeout') return 'task.timeout';
      if (task.status === 'awaiting_approval') return 'task.awaiting_approval';
      if (['failed', 'rejected', 'canceled'].includes(task.status)) return 'task.failed';
    }
    return '';
  }

  contextOf(event, payload) {
    const task = payload.task || (payload.id && payload.status ? payload : null);
    const approval = payload.type === 'approval' ? payload : null;
    const device = payload.device || (payload.type === 'device.updated' || (payload.id && !payload.status && !payload.event)
      ? (this.core.peers?.peers?.() || []).find((item) => item.id === (payload.id || payload.payload?.id))
      : null);
    return {
      event,
      label: EVENT_LABELS[event] || event,
      text: String(payload.text || payload.payload?.text || payload.message?.text || '').slice(0, 2000),
      task: task ? {
        id: task.id,
        title: task.title,
        status: task.status,
        error: task.error,
        executor: task.executor,
        deviceName: task.deviceName,
      } : null,
      approval: approval ? {
        id: approval.id,
        tool: approval.tool,
        sessionId: approval.sessionId,
        title: approval.title,
      } : null,
      device: device ? { id: device.id, name: device.name, platform: device.platform } : null,
      record: payload.record ? {
        path: payload.record.path,
        tool: payload.record.tool,
        at: payload.record.at,
        historyId: payload.record.id,
      } : null,
      at: new Date().toISOString(),
    };
  }

  canRun(rule) {
    const state = this.core.state.get(`event/state/${rule.id}`, {}) || {};
    if (!state.at) return true;
    const cooldown = Math.max(0, Number(rule.cooldownMin) || 0) * 60_000;
    return Date.now() - Date.parse(state.at) >= cooldown;
  }

  markRun(rule) {
    this.core.state.set(`event/state/${rule.id}`, { at: new Date().toISOString() });
  }

  async apply(rule, event, context) {
    if (rule.action === 'flow') {
      const flow = this.core.flows?.resolveFlow(rule.flowId);
      if (!flow) throw new Error(`流程不存在：${rule.flowId || ''}`);
      const run = await this.core.flows.start({
        flowId: flow.id,
        params: rule.flowParams || {},
        actor: `event:${event}`,
        source: 'event',
        sessionId: 'main',
      });
      this.core.events.emit('flow.event', { type: 'run.created', runId: run.id, run });
      return;
    }
    if (rule.action === 'task' || rule.action === 'skill') {
      const prompt = String(rule.prompt || '').trim()
        || `${context.label}：${this.describe(context)}。请根据当前情况处理，必要时通知我。`;
      this.core.tasks.create({
        title: rule.name || `${context.label} · ${context.task?.title || ''}`.slice(0, 80),
        executor: rule.action === 'skill' ? 'agent' : (rule.executor || 'agent'),
        prompt: rule.action === 'skill' ? prompt : prompt,
        command: rule.action === 'skill' ? '' : (rule.command || ''),
        skill: rule.action === 'skill' ? rule.skill : '',
        deviceId: rule.deviceId || this.core.deviceId,
      }, `event:${event}`);
      return;
    }
    // notify
    const text = String(rule.prompt || '').trim()
      ? `${context.label}：${this.describe(context)}\n${rule.prompt.trim()}`
      : `${context.label}：${this.describe(context)}`;
    const message = {
      id: randomId('msg', 12),
      role: 'assistant',
      kind: 'event',
      text,
      proactive: true,
      event,
      eventRuleId: rule.id,
      at: new Date().toISOString(),
      deviceId: this.core.deviceId,
    };
    this.core.chat?.append?.(message);
    this.core.events.emit('chat.event', { type: 'message', message });
    this.core.channels?.notifyPrimary?.(text, { source: 'event', event, rule: rule.id });
  }

  describe(context) {
    if (context.task) {
      const parts = [`《${context.task.title || context.task.id}》`];
      if (context.task.status) parts.push(context.task.status);
      if (context.task.error) parts.push(context.task.error);
      if (context.task.deviceName) parts.push(`设备 ${context.task.deviceName}`);
      return parts.join(' · ');
    }
    if (context.approval) {
      return `「${context.approval.tool}」需要批准${context.approval.title ? `（${context.approval.title}）` : ''}`;
    }
    if (context.device) return `${context.device.name}（${context.device.platform || '未知平台'}）`;
    if (context.record) return `${context.record.path}（${context.record.tool}）`;
    return context.text || '有新的情况';
  }
}

/** 静默时段只用于“主动闲聊”；事件通知默认不受影响，但可以在这里统一加开关。 */
export function eventAllowedNow(core, event) {
  if (['approval.requested', 'task.failed', 'schedule.failed', 'device.offline'].includes(event)) return true;
  try {
    const config = core.state.proactive();
    const zone = core.state.identity?.().timezone || '';
    return !inQuietHours(new Date(), config?.quietHours, zone);
  } catch {
    return true;
  }
}
