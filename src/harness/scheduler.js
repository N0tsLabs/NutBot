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
   * @param {{ state: any, tasks: any, settings: any, logger?: any, audit?: any, events?: any }} options
   */
  constructor(options) {
    this.state = options.state;
    this.tasks = options.tasks;
    this.settings = options.settings;
    this.logger = options.logger;
    this.audit = options.audit;
    this.events = options.events;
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
    return this.state.schedules().map((schedule) => ({
      ...schedule,
      human: safeDescribe(schedule.cron),
      owned: schedule.deviceId === this.deviceId,
    }));
  }

  get(id) {
    const schedule = this.state.schedule(id);
    if (!schedule) throw notFound(`定时任务不存在：${id}`);
    return schedule;
  }

  create(input, actor = 'local') {
    const cron = String(input.cron || '').trim();
    if (!cron) throw badRequest('需要 cron 表达式');
    const parsed = parseCron(cron);
    const executor = String(input.executor || 'shell');
    if (!['shell', 'agent'].includes(executor)) throw badRequest(`定时任务不支持执行器：${executor}`);
    if (executor === 'shell' && !String(input.command || '').trim()) throw badRequest('shell 定时任务需要 command');

    const schedule = {
      id: input.id || `sch_${Math.random().toString(36).slice(2, 10)}`,
      name: String(input.name || input.command || input.prompt || cron).slice(0, 80),
      cron,
      executor,
      command: String(input.command || ''),
      prompt: String(input.prompt || ''),
      deviceId: input.deviceId || this.deviceId,
      cwd: String(input.cwd || ''),
      timeoutSec: Number(input.timeoutSec) || 0,
      skill: String(input.skill || ''),
      enabled: input.enabled !== false,
      createdAt: new Date().toISOString(),
      createdBy: actor,
      lastRunAt: null,
      lastTaskId: null,
      lastStatus: null,
      runs: 0,
      failures: 0,
      nextRunAt: nextRun(parsed, new Date(), this.timeZone).toISOString(),
    };

    this.state.upsertSchedule(schedule);
    this.audit?.append({ actor, action: 'schedule.create', target: schedule.id, detail: { cron, executor } });
    this.emit();
    return schedule;
  }

  update(id, patch = {}, actor = 'local') {
    const current = this.get(id);
    const next = { ...current };
    if (patch.cron !== undefined) {
      next.cron = String(patch.cron).trim();
      next.nextRunAt = nextRun(parseCron(next.cron), new Date(), this.timeZone).toISOString();
    }
    for (const key of ['name', 'command', 'prompt', 'cwd', 'skill', 'deviceId']) {
      if (patch[key] !== undefined) next[key] = String(patch[key]);
    }
    if (patch.executor !== undefined) {
      if (!['shell', 'agent'].includes(patch.executor)) throw badRequest(`不支持的执行器：${patch.executor}`);
      next.executor = patch.executor;
    }
    if (patch.timeoutSec !== undefined) next.timeoutSec = Number(patch.timeoutSec) || 0;
    if (patch.enabled !== undefined) {
      next.enabled = Boolean(patch.enabled);
      if (next.enabled) next.nextRunAt = nextRun(parseCron(next.cron), new Date(), this.timeZone).toISOString();
    }
    this.state.upsertSchedule(next);
    this.audit?.append({ actor, action: 'schedule.update', target: id, detail: patch });
    this.emit();
    return next;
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
        this.state.upsertSchedule({ ...schedule, nextRunAt: nextRun(parseCron(schedule.cron), now, this.timeZone).toISOString() });
        continue;
      }
      if (Date.parse(schedule.nextRunAt) > now.getTime()) continue;

      let next;
      try {
        next = nextRun(parseCron(schedule.cron), now, this.timeZone);
      } catch (err) {
        this.logger?.error?.('定时表达式失效，已停用', { id: schedule.id, error: err.message });
        this.state.upsertSchedule({ ...schedule, enabled: false, lastStatus: 'failed' });
        continue;
      }

      try {
        this.trigger(schedule);
      } catch (err) {
        this.logger?.error?.('定时任务触发失败', { id: schedule.id, error: err.message });
      }
      const latest = this.state.schedule(schedule.id);
      if (latest) {
        this.state.upsertSchedule({ ...latest, nextRunAt: next ? next.toISOString() : null });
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
