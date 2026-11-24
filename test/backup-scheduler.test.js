import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

test('定期备份：生成时间戳目录并按数量保留', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-backup-home-'));
  const backups = mkdtempSync(join(tmpdir(), 'n0ts-backup-dir-'));
  let instance = null;
  t.after(async () => {
    await instance?.close().catch(() => {});
    rmSync(home, { recursive: true, force: true });
    rmSync(backups, { recursive: true, force: true });
  });

  instance = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '备份测试' },
  });

  const settings = instance.core.backups.update({ dir: backups, maxBackups: 2, enabled: true });
  assert.equal(settings.maxBackups, 2);
  assert.equal(settings.dir, backups);

  for (let index = 0; index < 3; index += 1) {
    const result = await instance.core.backups.runNow('test');
    assert.ok(result?.path);
    assert.equal(existsSync(join(result.path, 'manifest.json')), true);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const items = instance.core.backups.list();
  assert.equal(items.length, 2);
  assert.equal(instance.core.backups.settings().maxBackups, 2);
});
