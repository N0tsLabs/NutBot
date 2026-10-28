import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessCore } from '../src/harness/core.js';
import { exportHarness, importHarness } from '../src/core/backup.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('导出后可以在新目录完整恢复身份与记忆', async (t) => {
  const source = mkdtempSync(join(tmpdir(), 'n0ts-bk-a-'));
  const bundle = mkdtempSync(join(tmpdir(), 'n0ts-bk-b-'));
  const target = mkdtempSync(join(tmpdir(), 'n0ts-bk-c-'));
  t.after(() => {
    rmSync(source, { recursive: true, force: true });
    rmSync(bundle, { recursive: true, force: true });
    rmSync(target, { recursive: true, force: true });
  });

  const core = new HarnessCore({ home: source, logger: silent });
  await core.initialize({ name: '坚果', deviceName: '工作站', userName: '测试用户' });
  core.state.set('fact/preference', { text: '喜欢简洁的回答' });
  const harnessId = core.settings.harnessId;
  const deviceId = core.settings.device.id;
  await core.close();

  const manifest = exportHarness({ home: source, out: bundle });
  assert.equal(manifest.harnessId, harnessId);
  assert.equal(manifest.harnessName, '坚果');
  assert.equal(manifest.deviceName, '工作站');
  assert.ok(manifest.files >= 2);
  assert.ok(existsSync(join(bundle, 'manifest.json')));
  assert.ok(existsSync(join(bundle, 'data', 'memory.ops.jsonl')));

  assert.throws(() => importHarness({ from: bundle, home: source }), /已经有 Harness 数据/);

  importHarness({ from: bundle, home: target });
  const restored = new HarnessCore({ home: target, logger: silent });
  await restored.boot();
  assert.equal(restored.settings.harnessId, harnessId);
  assert.equal(restored.settings.device.id, deviceId);
  assert.equal(restored.state.profile().name, '坚果');
  assert.deepEqual(restored.state.get('fact/preference'), { text: '喜欢简洁的回答' });
  await restored.close();
});

test('拒绝非备份目录', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-bk-x-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => importHarness({ from: dir, home: join(dir, 'home') }), /不是坚果助手的备份目录/);
});

test('备份清单是可读 JSON，且记录版本', (t) => {
  const source = mkdtempSync(join(tmpdir(), 'n0ts-bk-y-'));
  const bundle = mkdtempSync(join(tmpdir(), 'n0ts-bk-z-'));
  t.after(() => {
    rmSync(source, { recursive: true, force: true });
    rmSync(bundle, { recursive: true, force: true });
  });
  return (async () => {
    const core = new HarnessCore({ home: source, logger: silent });
    await core.initialize({ name: '坚果', deviceName: '笔记本' });
    await core.close();
    exportHarness({ home: source, out: bundle, force: true });
    const manifest = JSON.parse(readFileSync(join(bundle, 'manifest.json'), 'utf8'));
    assert.equal(manifest.app, '坚果助手');
    assert.equal(manifest.englishName, 'N0tsBot');
    assert.equal(manifest.bundleVersion, 1);
  })();
});
