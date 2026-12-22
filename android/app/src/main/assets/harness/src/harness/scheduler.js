/**
 * 定时任务：到点在本机创建一条普通任务，因此自动继承策略、审批、审计与超时。
 *
 * 多设备下最容易踩的坑是「同一条定时任务在每台设备上各跑一次」。
 * 这里的规则很简单：**只有 schedule.deviceId 指向的那台设备执行**。
 * 定时任务本身随 Harness 同步，所以你在任何设备上都能看到/修改它。
 */
import { nextRun, parseCron, describeCron } from '../core/cron.js';
import { badRequest, notFound } from '../core/errors.js';

export class ScheduleRunner {
  /**
   * @param {{ state: any, tasks: any, settings: any, logger?: any, audit?: any, events?: any, runProactive?: Function | null, runFlow?: Function | null }} options
   */
  constructor(options) {
    this.state = options.state;
    this.tasks = options.tasks;
    this.settings = options.settings;
    this.logger = options.logger;
    this.audit = options.audit;
    this.events = options.events;
    this.runProactive = options.runProactive || null;
    this.runFlow = options.runFlow || null;
    this.timer = null;
  }

  get deviceId() {
    return this.settings.device.id;
  }

  /**
   * cron 按用户时区解释，而不是进程所在机器的时区。
   * 服务器常跑在 UTC 的 VPS 上，否则「每天 09:00」会变成北京时间 17:00。
   */
  get timeZone() {
    try {
      return this.state?.identity?.()?.timezone || '';
    } catch {
      return '';
    }
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 15_000);
    this.timer.unref?.();
    this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  list() {
    return this.state.schedules().map((schedule) => {
      const base = schedule.once
        ? `一次 · ${new Date(schedule.nextRunAt || schedule.runAt).toLocaleString('zh-CN')}`
        : safeDescribe(schedule.cron);
      const random = schedule.randomEnabled
        ? `（随机 +${schedule.randomMinMin || 0}~${schedule.randomMaxMin || 0} 分钟）`
        : '';
      return {
        ...schedule,
        human: `${base}${random}`,
        owned: schedule.deviceId === this.deviceId,
      };
    });
  }

  get(id) {
    const schedule = this.state.schedule(id);
    if (!schedule) throw notFound(`定时任务不存在：${id}`);
    return schedule;
  }

  create(input, actor = 'local') {
    const executor = String(input.executor || 'shell');
    if (!['shell', 'agent', 'proactive', 'flow'].includes(executor)) throw badRequest(`定时任务不支持执行器：${executor}`);
    if (executor === 'shell' && !String(input.command || '').trim()) throw badRequest('shell 定时任务需要 command');
    if (executor === 'flow' && !String(input.flowId || '').trim()) throw badRequest('flow 定时任务需要 flowId');
    const once = Boolean(input.once);
    const cron = String(input.cron || '').trim();
    let parsed = null;
    if (once) {
      const at = Date.parse(String(input.runAt || ''));
      if (!Number.isFinite(at)) throw badRequest('一次性任务需要有效的执行时间');
    } else {
      if (!cron) throw badRequest('需要触发时间');
      parsed = parseCron(cron);
    }
    const randomEnabled = Boolean(input.randomEnabled);
    const randomMinMin = clampMinutes(input.randomMinMin, 0);
    const randomMaxMin = Math.max(randomMinMin, clampMinutes(input.randomMaxMin, randomMinMin));
    const briefKind = ['morning', 'daily', 'weekly'].includes(String(input.briefKind || ''))
      ? String(input.briefKind)
      : (executor === 'proactive' ? 'daily' : '');

    const schedule = {
      id: input.id || `sch_${Math.random().toString(36).slice(2, 10)}`,
      name: String(input.name || input.command || input.prompt || cron || '主动聊天').slice(0, 80),
      cron,
      executor,
      briefKind,
      command: String(input.command || ''),
      prompt: String(input.prompt || ''),
      deviceId: input.deviceId || this.deviceId,
      cwd: String(input.cwd || ''),
      timeoutSec: Number(input.timeoutSec) || 0,
      skill: String(input.skill || ''),
      flowId: String(input.flowId || '').trim().slice(0, 48),
      flowParams: input.flowParams && typeof input.flowParams === 'object' ? input.flowParams : {},
      enabled: input.enabled !== false,
      once,
      runAt: once ? new Date(String(input.runAt)).toISOString() : '',
      randomEnabled,
      randomMinMin,
      randomMaxMin,
      createdAt: new Date().toISOString(),
      createdBy: actor,
      lastRunAt: null,
      lastTaskId: null,
      lastStatus: null,
      runs: 0,
      failures: 0,
      nextRunAt: once
        ? new Date(String(input.runAt)).toISOString()
        : this.computeNext({ cron, randomEnabled, randomMinMin, randomMaxMin }, new Date()).toISOString(),
    };

    this.state.upsertSchedule(schedule);
    this.audit?.append({ actor, action: 'schedule.create', target: schedule.id, detail: { cron, executor, once, randomEnabled } });
    this.emit();
    return schedule;
  }

  update(id, patch = {}, actor = 'local') {
    const current = this.get(id);
    const next = { ...current };
    if (patch.cron !== undefined) {
      next.cron = String(patch.cron).trim();
      if (!next.once) next.nextRunAt = this.computeNext(next, new Date()).toISOString();
    }
    for (const key of ['name', 'command', 'prompt', 'cwd', 'skill', 'deviceId', 'flowId']) {
      if (patch[key] !== undefined) next[key] = String(patch[key]);
    }
    if (patch.flowParams !== undefined && patch.flowParams && typeof patch.flowParams === 'object') {
      next.flowParams = patch.flowParams;
    }
    if (patch.executor !== undefined) {
      if (!['shell', 'agent', 'proactive', 'flow'].includes(patch.executor)) throw badRequest(`不支持的执行器：${patch.executor}`);
      next.executor = patch.executor;
    }
    if (patch.briefKind !== undefined) {
      next.briefKind = ['morning', 'daily', 'weekly'].includes(String(patch.briefKind))
        ? String(patch.briefKind)
        : 'daily';
    }
    if (patch.once !== undefined) next.once = Boolean(patch.once);
    if (patch.runAt !== undefined) {
      const at = Date.parse(String(patch.runAt || ''));
      if (!Number.isFinite(at)) throw badRequest('执行时间无效');
      next.runAt = new Date(at).toISOString();
      next.nextRunAt = next.runAt;
    }
    if (patch.randomEnabled !== undefined) next.randomEnabled = Boolean(patch.randomEnabled);
    if (patch.randomMinMin !== undefined) next.randomMinMin = clampMinutes(patch.randomMinMin, 0);
    if (patch.randomMaxMin !== undefined) next.randomMaxMin = clampMinutes(patch.randomMaxMin, next.randomMinMin || 0);
    if ((next.randomMinMin || 0) > (next.randomMaxMin || 0)) next.randomMaxMin = next.randomMinMin;
    if (patch.timeoutSec !== undefined) next.timeoutSec = Number(patch.timeoutSec) || 0;
    if (patch.enabled !== undefined) {
      next.enabled = Boolean(patch.enabled);
      if (next.enabled) {
        if (next.once && next.runAt) next.nextRunAt = next.runAt;
        else next.nextRunAt = this.computeNext(next, new Date()).toISOString();
      }
    }
    this.state.upsertSchedule(next);
    this.audit?.append({ actor, action: 'schedule.update', target: id, detail: patch });
    this.emit();
    return next;
  }

  computeNext(schedule, now) {
    const parsed = parseCron(schedule.cron);
    const base = nextRun(parsed, now, this.timeZone);
    if (!schedule.randomEnabled) return base;
    const min = clampMinutes(schedule.randomMinMin, 0);
    const max = Math.max(min, clampMinutes(schedule.randomMaxMin, min));
    const offset = min + Math.floor(Math.random() * (max - min + 1));
    return new Date(base.getTime() + offset * 60_000);
  }

  remove(id, actor = 'local') {
    this.state.removeSchedule(id);
    this.audit?.append({ actor, action: 'schedule.delete', target: id });
    this.emit();
    return true;
  }

  runNow(id, actor = 'local') {
    const schedule = this.get(id);
    return this.trigger(schedule, actor);
  }

  trigger(schedule, actor = 'schedule') {
    if (schedule.executor === 'flow') {
      const next = { ...schedule };
      next.lastRunAt = new Date().toISOString();
      next.lastTaskId = null;
      next.lastStatus = 'ran';
      next.runs = (next.runs || 0) + 1;
      if (next.once) next.enabled = false;
      this.state.upsertSchedule(next);
      this.emit();
      try {
        this.runFlow?.(schedule.flowId, schedule.flowParams || {}, {
          actor: `schedule:${schedule.id}`,
          source: 'schedule',
        })?.catch?.((err) => this.logger?.warn?.('流程启动失败', { error: err.message }));
      } catch (err) {
        this.logger?.warn?.('流程启动失败', { error: err.message });
      }
      return { flow: true, flowId: schedule.flowId };
    }
    if (schedule.executor === 'proactive') {
      const next = { ...schedule };
      next.lastRunAt = new Date().toISOString();
      next.lastTaskId = null;
      next.lastStatus = 'ran';
      next.runs = (next.runs || 0) + 1;
      if (next.once) next.enabled = false;
      this.state.upsertSchedule(next);
      this.emit();
      try {
        this.runProactive?.(schedule.briefKind || 'daily').catch?.((err) => this.logger?.warn?.('简报生成失败', { error: err.message }));
      } catch (err) {
        this.logger?.warn?.('简报生成失败', { error: err.message });
      }
      return { proactive: true, briefKind: schedule.briefKind || 'daily' };
    }

    const task = this.tasks.create(
      {
        title: schedule.name,
        executor: schedule.executor,
        command: schedule.command,
        prompt: schedule.prompt,
        cwd: schedule.cwd || undefined,
        timeoutSec: schedule.timeoutSec || undefined,
        skill: schedule.skill || undefined,
        deviceId: this.deviceId,
        scheduleId: schedule.id,
      },
      actor,
    );

    const next = { ...schedule };
    next.lastRunAt = new Date().toISOString();
    next.lastTaskId = task.id;
    next.lastStatus = task.status;
    next.runs = (next.runs || 0) + 1;
    if (next.once) next.enabled = false;
    if (['failed', 'rejected', 'timeout'].includes(task.status)) next.failures = (next.failures || 0) + 1;
    this.state.upsertSchedule(next);
    this.emit();
    return task;
  }

  tick(now = new Date()) {
    for (const schedule of this.state.schedules()) {
      if (!schedule.enabled) continue;
      if (schedule.deviceId !== this.deviceId) continue;
      if (!schedule.nextRunAt) {
        if (!schedule.once && schedule.cron) {
          this.state.upsertSchedule({ ...schedule, nextRunAt: this.computeNext(schedule, now).toISOString() });
        }
        continue;
      }
      if (Date.parse(schedule.nextRunAt) > now.getTime()) continue;

      let next = null;
      if (!schedule.once) {
        try {
          next = this.computeNext(schedule, now);
        } catch (err) {
          this.logger?.error?.('定时表达式失效，已停用', { id: schedule.id, error: err.message });
          this.state.upsertSchedule({ ...schedule, enabled: false, lastStatus: 'failed' });
          continue;
        }
      }

      try {
        this.trigger(schedule);
      } catch (err) {
        this.logger?.error?.('定时任务触发失败', { id: schedule.id, error: err.message });
      }
      const latest = this.state.schedule(schedule.id);
      if (latest) {
        this.state.upsertSchedule({
          ...latest,
          enabled: latest.once ? false : latest.enabled,
          nextRunAt: latest.once ? latest.nextRunAt : (next ? next.toISOString() : null),
        });
      }
    }
  }

  emit() {
    this.events?.emit('schedule.updated', { at: Date.now() });
  }
}

function safeDescribe(expression) {
  try {
    return describeCron(expression);
  } catch {
    return expression;
  }
}

function clampMinutes(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(24 * 60, Math.max(0, Math.floor(n)));
}
