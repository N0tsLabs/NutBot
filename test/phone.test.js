/**
 * 手机桥：配对、长轮询、命令往返、超时。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PhoneBridge } from '../src/harness/phone.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function stubCore() {
  const entries = new Map();
  const core = {
    paths: { catalog: join(tmpdir(), `n0ts-phone-${Date.now()}.json`) },
    logger: silent,
    events: new EventEmitter(),
    deviceId: 'dev_phone',
    settings: { device: { name: '测试机', platform: 'win32' }, key: 'k' },
    audit: { append() {} },
    kick() {},
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
      memory: {
        list: ({ prefix = '', limit = 1000 } = {}) => [...entries.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, value]) => ({ key, value }))
          .slice(0, limit),
      },
    },
    entries,
  };
  core.phone = new PhoneBridge({ core, logger: silent });
  return core;
}

test('配对：正确配对码换到令牌，错误/过期码被拒绝', () => {
  const core = stubCore();
  const { code } = core.phone.startPairing();
  assert.throws(() => core.phone.pair({ code: '000000', name: 'x' }), /配对码不对/);

  const paired = core.phone.pair({ code, name: '我的手机', model: 'Pixel', capabilities: ['tree', 'click'] });
  assert.ok(paired.phoneId.startsWith('phone_'));
  assert.ok(paired.token);
  assert.equal(core.phone.status().phones.length, 1);

  // 配对码是一次性的
  assert.throws(() => core.phone.pair({ code, name: '第二台' }), /过期|不对/);
});

test('命令往返：手机长轮询领到命令，回结果后 call 拿到', async () => {
  const core = stubCore();
  const { code } = core.phone.startPairing();
  const { phoneId, token } = core.phone.pair({ code, name: '手机' });

  const calling = core.phone.call('tree', { maxNodes: 20 }, { phoneId, timeoutMs: 5000 });
  const polled = await core.phone.poll(phoneId, token, 2000);
  assert.equal(polled.command.action, 'tree');
  assert.equal(polled.command.args.maxNodes, 20);

  core.phone.result(phoneId, token, polled.command.id, { ok: true, result: { nodes: [{ text: '设置' }] } });
  const result = await calling;
  assert.equal(result.ok, true);
  assert.equal(result.result.nodes[0].text, '设置');
});

test('长轮询：没命令时到点返回 null', async () => {
  const core = stubCore();
  const { code } = core.phone.startPairing();
  const { phoneId, token } = core.phone.pair({ code, name: '手机' });
  const started = Date.now();
  const polled = await core.phone.poll(phoneId, token, 120);
  assert.equal(polled.command, null);
  assert.ok(Date.now() - started >= 100);
});

test('令牌不对直接拒绝', async () => {
  const core = stubCore();
  const { code } = core.phone.startPairing();
  const { phoneId } = core.phone.pair({ code, name: '手机' });
  await assert.rejects(() => core.phone.poll(phoneId, 'bad-token', 10), /未配对|令牌/);
});

test('超时：手机不回结果会报错，不会一直挂着', async () => {
  const core = stubCore();
  const { code } = core.phone.startPairing();
  const { phoneId } = core.phone.pair({ code, name: '手机' });
  await assert.rejects(
    () => core.phone.call('click', { x: 1, y: 2 }, { phoneId, timeoutMs: 120 }),
    /没有回结果/,
  );
});

test('工具：没有在线手机时给出可操作的提示', async () => {
  const core = stubCore();
  const tools = createAssistantTools({ core, sessionId: 'main' });
  await assert.rejects(() => tools.phone_tree.run({}), /没有在线的手机/);
  const status = await tools.phone_status.run({});
  assert.equal(status.online, false);
});

test('工具：手机在线时可以读树、点击', async () => {
  const core = stubCore();
  const { code } = core.phone.startPairing();
  const { phoneId, token } = core.phone.pair({ code, name: '手机' });
  // 标成在线
  core.phone.touch(core.phone.phones.get(phoneId));

  const tools = createAssistantTools({ core, sessionId: 'main' });

  const treeCall = tools.phone_tree.run({});
  const poll1 = await core.phone.poll(phoneId, token, 2000);
  assert.equal(poll1.command.action, 'tree');
  core.phone.result(phoneId, token, poll1.command.id, { ok: true, result: { nodes: [] } });
  await treeCall;

  const tapCall = tools.phone_tap.run({ text: '设置' });
  // 点击前会先做安全检查（current / tree），逐条应答直到真正的 click
  let tapped = null;
  for (let step = 0; step < 6; step += 1) {
    const poll = await core.phone.poll(phoneId, token, 2000);
    assert.ok(poll.command, '应该收到命令');
    if (poll.command.action === 'click') {
      assert.equal(poll.command.args.text, '设置');
      core.phone.result(phoneId, token, poll.command.id, { ok: true, result: { tapped: true } });
      tapped = await tapCall;
      break;
    }
    const stub = poll.command.action === 'current'
      ? { ok: true, result: { package: 'com.android.settings' } }
      : { ok: true, result: { nodes: [{ text: '设置', clickable: true, bounds: [0, 0, 10, 10] }] } };
    core.phone.result(phoneId, token, poll.command.id, stub);
  }
  assert.ok(tapped, '应该收到 click 命令');
  assert.equal(tapped.result.tapped, true);
});
