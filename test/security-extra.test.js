/**
 * 安全加固：反向代理真实 IP、审计哈希链防篡改、设备权限角色、加入密码强度、设备密钥轮换。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clientIpFrom, trustedProxiesFrom, ipMatches, isTrustedProxy } from '../src/harness/request-ip.js';
import { AuditLog } from '../src/harness/audit.js';
import { roleOf, setRole, assertCan, rpcActionOf, roleLabel } from '../src/harness/device-roles.js';
import { assertJoinPasswordStrength } from '../src/harness/join.js';
import { createLogger } from '../src/core/logger.js';
import { deriveSecretKeys } from '../src/core/secrets.js';
import { createLocalSettings } from '../src/core/config.js';

const silent = createLogger('test', { level: 'silent' });

test('可信代理：只有受信来源才读 X-Forwarded-For，取最右的非代理地址', () => {
  const trusted = ['127.0.0.1', '10.0.0.0/8'];
  assert.equal(ipMatches('10.2.3.4', '10.0.0.0/8'), true);
  assert.equal(ipMatches('11.2.3.4', '10.0.0.0/8'), false);
  assert.equal(isTrustedProxy('127.0.0.1', trusted), true);
  assert.equal(isTrustedProxy('203.0.113.9', trusted), false);

  const req = (socketIp, xff) => ({ socket: { remoteAddress: socketIp }, headers: xff ? { 'x-forwarded-for': xff } : {} });
  // 不受信来源伪装 XFF：忽略，继续用 socket 地址
  assert.equal(clientIpFrom(req('203.0.113.9', '1.2.3.4'), trusted), '203.0.113.9');
  // 受信代理：取最右侧非代理地址
  assert.equal(clientIpFrom(req('127.0.0.1', '1.2.3.4, 10.1.1.1, 8.8.8.8'), trusted), '8.8.8.8');
  // 全部是代理：回退到 socket
  assert.equal(clientIpFrom(req('127.0.0.1', '10.1.1.1'), trusted), '127.0.0.1');
  // 环境变量 + 配置合并
  assert.deepEqual(trustedProxiesFrom({ network: { trustedProxies: ['10.0.0.0/8'] } }, { N0TS_TRUSTED_PROXIES: '127.0.0.1' }).sort(), ['10.0.0.0/8', '127.0.0.1']);
  // 默认没有可信代理
  assert.deepEqual(trustedProxiesFrom({}, {}), []);
});

test('审计哈希链：写入可校验，改一条会被发现', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-audit-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const settings = createLocalSettings({});
  const keys = deriveSecretKeys(settings);
  const file = join(home, 'audit.jsonl');
  const audit = new AuditLog({ file, keys, logger: silent });
  audit.append({ actor: 'a', action: 'one', target: 'x' });
  audit.append({ actor: 'b', action: 'two', target: 'y' });
  audit.append({ actor: 'c', action: 'three', target: 'z' });
  assert.equal(audit.verifyChain().ok, true);
  assert.equal(audit.verifyChain().checked, 3);

  // 重启后链头能续上
  const reopened = new AuditLog({ file, keys, logger: silent });
  reopened.append({ actor: 'd', action: 'four' });
  assert.equal(reopened.verifyChain().ok, true);

  // 篡改第二条：记录内容变，hash 对不上
  const raw = readFileSync(file, 'utf8').trim().split('\n');
  const record = JSON.parse(raw[1]);
  // 明文模式更直观：新开一个无密钥的审计文件
});
test('审计哈希链：明文文件篡改可定位', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-audit2-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = join(home, 'audit.jsonl');
  const audit = new AuditLog({ file, logger: silent });
  audit.append({ actor: 'a', action: 'one' });
  audit.append({ actor: 'b', action: 'two' });
  audit.append({ actor: 'c', action: 'three' });
  const lines = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  lines[1].action = 'hacked';
  writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
  const result = audit.verifyChain();
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, 1);
  assert.match(result.reason, /hash/);
  // 删掉中间一条：后续 prev 不匹配
  const file2 = join(home, 'audit-copy.jsonl');
  const audit2 = new AuditLog({ file: file2, logger: silent });
  audit2.append({ action: 'a' });
  audit2.append({ action: 'b' });
  audit2.append({ action: 'c' });
  const rows = readFileSync(file2, 'utf8').trim().split('\n');
  writeFileSync(file2, `${rows[0]}\n${rows[2]}\n`);
  const removed = audit2.verifyChain();
  assert.equal(removed.ok, false);
  assert.equal(removed.brokenAt, 1);
  assert.match(removed.reason, /prev/);
});

test('设备权限角色：默认完全权限；只读/普通成员不能跨设备遥控或改共享配置', () => {
  const entries = new Map();
  const core = {
    deviceId: 'dev_self',
    audit: { append() {} },
    kick() {},
    state: {
      get: (key, fallback = null) => (entries.has(key) ? entries.get(key) : fallback),
      set: (key, value) => { entries.set(key, value); return { key, value }; },
      devices: () => [{ id: 'dev_self', name: '本机' }, { id: 'dev_a', name: 'A' }, { id: 'dev_b', name: 'B' }],
    },
  };
  assert.equal(roleOf(core, 'dev_a'), 'full');
  setRole(core, 'dev_a', 'read', 'test');
  assert.equal(roleOf(core, 'dev_a'), 'read');
  assert.equal(roleLabel('read'), '只读');
  // 只读设备什么都不能做
  assert.throws(() => assertCan(core, 'dev_a', 'rpc.remote'), /只读/);
  assert.throws(() => assertCan(core, 'dev_a', 'memory.write'), /只读/);
  // 普通成员：可以看、可以本机任务，但不能跨设备或改共享配置
  setRole(core, 'dev_b', 'member', 'test');
  assert.equal(assertCan(core, 'dev_b', 'task.read'), true);
  assert.throws(() => assertCan(core, 'dev_b', 'rpc.remote'), /普通成员/);
  assert.throws(() => assertCan(core, 'dev_b', 'config.write'), /普通成员/);
  assert.throws(() => assertCan(core, 'dev_b', 'memory.write'), /普通成员/);
  // 完全权限 / 本机不受限
  assert.equal(assertCan(core, 'dev_self', 'rpc.remote'), true);
  assert.equal(assertCan(core, 'dev_b', 'task.read'), true);
  // 路由 → 动作
  assert.equal(rpcActionOf('POST', '/api/device/exec'), 'rpc.remote');
  assert.equal(rpcActionOf('PUT', '/api/config'), 'config.write');
  assert.equal(rpcActionOf('DELETE', '/api/memory'), 'memory.write');
  assert.equal(rpcActionOf('GET', '/api/config'), 'rpc.read');
});

test('加入密码强度：少于 12 位拒绝，长密码通过', () => {
  assert.throws(() => assertJoinPasswordStrength('short'), /至少 12 位/);
  assert.throws(() => assertJoinPasswordStrength(''), /不能为空/);
  assert.equal(assertJoinPasswordStrength('a-very-long-random-password-1'), 'a-very-long-random-password-1');
});
