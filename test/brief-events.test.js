import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { EventAutomation } from '../src/harness/events.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore(rules = []) {
  const store = {};
  const events = new EventEmitter();
  const messages = [];
  const tasks = [];
  const core = {
    mode: 'server',
    deviceId: 'dev_1',
    events,
    logger: silent,
    chat: {
      append(message) {
        messages.push(message);
        store[`thread/msg/${message.id}`] = message;
      },
    },
    channels: { notifyPrimary: () => {} },
    tasks: {
      create(input) {
        tasks.push(input);
        return { id: `task_${tasks.length}`, ...input };
      },
    },
    state: {
      eventRules: () => rules,
      get: (key, fallback) => (key in store ? store[key] : fallback),
      set: (key, value) => { store[key] = value; },
    },
    peers: { peers: () => [] },
    async cluster() {
      return { ok: true, devices: [{ id: 'dev_1', online: true }] };
    },
  };
  return { core, events, messages, tasks };
}

test('事件触发：任务失败后按规则通知', async () => {
  const { core, events, messages } = stubCore([
    { id: 'rule_fail', name: '失败提醒', event: 'task.failed', enabled: true, action: 'notify', cooldownMin: 0 },
  ]);
  const automation = new EventAutomation({ core, logger: silent });
  automation.start();
  events.emit('task.updated', { id: 'task_1', title: '构建', status: 'failed', error: 'exit 1' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(messages.length, 1);
  assert.match(messages[0].text, /任务失败/);
  assert.match(messages[0].text, /构建/);
  automation.stop();
});

test('事件触发：冷却时间内不重复通知', async () => {
  const { core, events, messages } = stubCore([
    { id: 'rule_cd', name: '冷却', event: 'task.failed', enabled: true, action: 'notify', cooldownMin: 30 },
  ]);
  const automation = new EventAutomation({ core, logger: silent });
  automation.start();
  events.emit('task.updated', { id: 'task_1', title: '构建', status: 'failed' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  events.emit('task.updated', { id: 'task_2', title: '构建2', status: 'failed' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(messages.length, 1);
  automation.stop();
});

test('事件触发：任务规则会开任务', async () => {
  const { core, events, tasks } = stubCore([
    { id: 'rule_task', name: '自动修复', event: 'task.failed', enabled: true, action: 'task', prompt: '检查并修复', executor: 'agent', cooldownMin: 0 },
  ]);
  const automation = new EventAutomation({ core, logger: silent });
  automation.start();
  events.emit('task.updated', { id: 'task_1', title: '构建', status: 'failed' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].prompt, '检查并修复');
  automation.stop();
});

test('事件触发：设备上线/下线只触发一次状态变化', async () => {
  const { core, events, messages } = stubCore([
    { id: 'rule_dev', name: '设备离线', event: 'device.offline', enabled: true, action: 'notify', cooldownMin: 0 },
  ]);
  core.peers.peers = () => [{ id: 'dev_2', name: '笔记本', online: false }];
  const automation = new EventAutomation({ core, logger: silent });
  automation.start();
  automation.lastOnline.set('dev_2', true);
  events.emit('device.updated', { id: 'dev_2' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(messages.length, 1);
  automation.stop();
});
