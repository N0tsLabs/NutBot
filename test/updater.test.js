import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { compareVersions, cleanVersion, pickAsset, repoInfo } = require('../src/desktop/updater.cjs');

test('版本比较与 v 前缀', () => {
  assert.equal(cleanVersion('v0.2.0'), '0.2.0');
  assert.equal(compareVersions('0.2.0', '0.2.0'), 0);
  assert.equal(compareVersions('0.3.0', '0.2.9'), 1);
  assert.equal(compareVersions('v0.1.9', '0.2.0'), -1);
});

test('更新资产优先便携版，其次安装版', () => {
  const assets = [
    { name: '坚果助手-0.3.0-setup.exe', browser_download_url: 'setup' },
    { name: '坚果助手-0.3.0-portable.exe', browser_download_url: 'portable' },
  ];
  assert.equal(pickAsset(assets).browser_download_url, 'portable');
  assert.equal(pickAsset([assets[0]]).browser_download_url, 'setup');
});

test('GitHub 仓库从 package.json 读取', () => {
  assert.equal(repoInfo(), 'N0tsLabs/N0tsBot');
});
