/**
 * harness.json 落盘加密（可选）：设置了 N0TS_VAULT_PASSPHRASE 时写成密文，读写透明；口令错/缺报清晰错误。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalSettings, loadLocalSettings, saveLocalSettings } from '../src/core/config.js';

test('harness.json：设置口令后落盘是密文，读写透明', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-vault-'));
  const old = process.env.N0TS_VAULT_PASSPHRASE;
  t.after(() => {
    if (old === undefined) delete process.env.N0TS_VAULT_PASSPHRASE;
    else process.env.N0TS_VAULT_PASSPHRASE = old;
    rmSync(home, { recursive: true, force: true });
  });
  delete process.env.N0TS_VAULT_PASSPHRASE;
  const settings = createLocalSettings({ deviceName: '保险箱测试' });
  saveLocalSettings(settings, { home });
  const plain = readFileSync(join(home, 'harness.json'), 'utf8');
  assert.match(plain, /harnessId/);

  // 开口令后重写：磁盘是密文，不含 harnessId/key 明文
  process.env.N0TS_VAULT_PASSPHRASE = 'correct horse battery staple';
  saveLocalSettings(settings, { home });
  const encrypted = readFileSync(join(home, 'harness.json'), 'utf8');
  assert.match(encrypted, /n0ts-vault-v1/);
  assert.equal(encrypted.includes(settings.harnessId), false);
  assert.equal(encrypted.includes(settings.key), false);
  // 正确口令读回同一份身份
  const loaded = loadLocalSettings({ home });
  assert.equal(loaded.settings.harnessId, settings.harnessId);
  assert.equal(loaded.settings.key, settings.key);
  // 错误口令：明确报错，不静默
  process.env.N0TS_VAULT_PASSPHRASE = 'wrong passphrase';
  assert.throws(() => loadLocalSettings({ home }), (err) => err.code === 'vault_decrypt_failed');
  // 缺口令：明确报错
  delete process.env.N0TS_VAULT_PASSPHRASE;
  assert.throws(() => loadLocalSettings({ home }), (err) => err.code === 'vault_passphrase_missing');
});
