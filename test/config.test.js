import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  DEFAULT_PORT,
  createLocalSettings,
  loadLocalSettings,
  n0tsPaths,
  readJson,
  resolveHomeDir,
  sanitizeDeviceName,
  saveLocalSettings,
  writeJsonAtomic,
} from '../src/core/config.js';

function tempHome() {
  return mkdtempSync(join(tmpdir(), 'n0ts-cfg-'));
}

test('目录布局稳定', () => {
  const home = join(tmpdir(), 'n0ts-layout');
  const paths = n0tsPaths(home);
  assert.equal(paths.harness, join(home, 'harness.json'));
  assert.equal(paths.oplog, join(home, 'data', 'memory.ops.jsonl'));
  assert.equal(paths.blobsDir, join(home, 'data', 'blobs'));
});

test('默认数据目录跟当前目录，不落到用户资料目录', () => {
  assert.equal(resolveHomeDir({}), resolve(process.cwd()));
  assert.equal(resolveHomeDir({ N0TS_HOME: 'relative-data' }), resolve('relative-data'));
});

test('readJson 容忍 UTF-8 BOM（Windows 编辑器常见）', () => {
  const home = tempHome();
  try {
    const file = join(home, 'bom.json');
    writeFileSync(file, `\uFEFF${JSON.stringify({ ok: true })}`, 'utf8');
    assert.deepEqual(readJson(file), { ok: true });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('writeJsonAtomic 内容可读且以换行结尾', () => {
  const home = tempHome();
  try {
    const file = join(home, 'nested', 'x.json');
    writeJsonAtomic(file, { a: 1 });
    assert.deepEqual(readJson(file), { a: 1 });
    assert.ok(readFileSync(file, 'utf8').endsWith('\n'));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('createLocalSettings 生成 Harness 身份与共享密钥', () => {
  const settings = createLocalSettings({ deviceName: '测试机' });
  assert.match(settings.harnessId, /^hs_/);
  assert.match(settings.device.id, /^dev_/);
  assert.ok(settings.key.length >= 32);
  assert.ok(settings.uiToken.length >= 20);
  assert.equal(settings.device.name, '测试机');
  assert.equal(settings.network.port, DEFAULT_PORT);
  assert.equal(settings.version, 2);
});

test('saveLocalSettings / loadLocalSettings 往返，缺失时返回 null', () => {
  const home = tempHome();
  try {
    assert.equal(loadLocalSettings({ home }).settings, null);
    const settings = createLocalSettings({ deviceName: 'A' });
    saveLocalSettings(settings, { home });
    const loaded = loadLocalSettings({ home }).settings;
    assert.equal(loaded.harnessId, settings.harnessId);
    assert.equal(loaded.device.name, 'A');
    assert.equal(loaded.key, settings.key);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('身份文件缺字段时报错而不是静默生成新身份', () => {
  const home = tempHome();
  try {
    writeFileSync(join(home, 'harness.json'), JSON.stringify({ version: 2, harnessId: 'hs_x' }), 'utf8');
    assert.throws(() => loadLocalSettings({ home }), /身份文件不完整/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('设备名过滤非法字符并兜底', () => {
  assert.equal(sanitizeDeviceName('我的 <script> 电脑'), '我的 script 电脑');
  assert.equal(sanitizeDeviceName(''), '未命名设备');
  assert.ok(sanitizeDeviceName('x'.repeat(200)).length <= 64);
});
