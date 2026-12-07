import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(join(root, relative), 'utf8');

test('Electron UI token 通过 IPC 交接，不进入进程 argv', () => {
  const main = read('src/desktop/main.cjs');
  const preload = read('src/desktop/preload.cjs');
  assert.doesNotMatch(main, /additionalArguments/);
  assert.doesNotMatch(main, /--n0ts-token=/);
  assert.doesNotMatch(preload, /--n0ts-token=/);
  assert.match(preload, /sendSync\(['"]n0ts:get-token['"]\)/);
  assert.match(main, /ipcMain\.on\(['"]n0ts:get-token['"]/);
});

test('Android 网络配置默认拒绝明文，只放行本机内核', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const config = read('android/app/src/main/res/xml/network_security_config.xml');
  assert.match(manifest, /android:networkSecurityConfig="@xml\/network_security_config"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(config, /<base-config cleartextTrafficPermitted="false">/);
  assert.match(config, /<domain includeSubdomains="false">127\.0\.0\.1<\/domain>/);
  assert.match(config, /<domain includeSubdomains="false">localhost<\/domain>/);
});
