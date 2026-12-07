/**
 * 本机已有数据加入服务器：本地快照转 op 推给服务器，再写 client 配置。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'merge-password-123456';

test('手机本地数据合并进服务器，并写成 client 配置', { timeout: 60_000 }, async (t) => {
  const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-merge-server-'));
  const phoneHome = mkdtempSync(join(tmpdir(), 'n0ts-merge-phone-'));
  const server = await startHarness({
    home: serverHome,
    port: 0,
    host: '127.0.0.1',
    password: PASSWORD,
    logger: silent,
    init: { mode: 'server', password: PASSWORD, name: '服务器' },
  });
  let phone = await startHarness({
    home: phoneHome,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '手机', deviceName: '手机' },
  });
  const oldKey = phone.core.settings.key;
  t.after(async () => {
    await phone.close();
    await server.close();
    rmSync(serverHome, { recursive: true, force: true });
    rmSync(phoneHome, { recursive: true, force: true });
  });

  phone.core.memory.write({
    key: 'fact/merge-test',
    value: { text: '这台手机原来的记忆', kind: 'fact', confidence: 1, source: 'manual', validFrom: new Date().toISOString() },
    kind: 'mem.set',
    tags: ['merge-test'],
  });

  const result = await phone.core.mergeIntoServer({
    serverUrl: `http://127.0.0.1:${server.port}`,
    password: PASSWORD,
  });
  assert.equal(result.ok, true);
  assert.ok(result.pushedOps > 0);
  assert.ok(result.accepted > 0);
  assert.equal(result.restartRequired, true);

  const found = server.core.memory.search('原来的记忆');
  assert.ok(found.some((entry) => entry.key === 'fact/merge-test'), '服务器应该收到本地记忆');

  const settings = JSON.parse(readFileSync(join(phoneHome, 'harness.json'), 'utf8'));
  assert.equal(settings.mode, 'client');
  assert.equal(settings.serverUrl, `http://127.0.0.1:${server.port}`);
  assert.ok(settings.serverToken);
  assert.notEqual(settings.key, oldKey);
  assert.ok(
    settings.retiredKeys.some((item) => item.key === oldKey),
    '旧密钥要留在 retiredKeys，重启后本机旧快照才能解开',
  );

  // 真机上的坑：合并后直接重启，本地快照是旧钥加密的，如果旧钥丢了会启动失败。
  await phone.close();
  phone = await startHarness({ home: phoneHome, port: 0, host: '127.0.0.1', logger: silent });
  assert.equal(phone.core.settings.mode, 'client');
  assert.equal(phone.core.settings.serverUrl, `http://127.0.0.1:${server.port}`);
});
