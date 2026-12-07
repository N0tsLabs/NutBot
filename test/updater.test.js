import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  compareVersions,
  cleanVersion,
  pickAsset,
  repoInfo,
  buildPortableInstallerScript,
  downloadFile,
  normalizeDigest,
} = require('../src/desktop/updater.cjs');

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
  assert.equal(repoInfo(), 'N0tsLabs/NutBot');
});

test('便携版更新脚本：等旧进程退出、覆盖再启动', () => {
  const script = buildPortableInstallerScript('C:\\Apps\\NutBot-Portable.exe', 'C:\\Temp\\NutBot-new.exe', 4321);
  assert.match(script, /Get-Process -Id \$pidToWait/);
  assert.match(script, /Copy-Item -LiteralPath \$source -Destination \$target/);
  assert.match(script, /Start-Process -FilePath \$target/);
  assert.match(script, /4321/);
  assert.match(script, /C:\\Apps\\NutBot-Portable\.exe/);
});

test('更新包必须校验 SHA-256，摘要不匹配时拒绝落盘', async (t) => {
  const payload = Buffer.from('n0ts-update-payload');
  const digest = createHash('sha256').update(payload).digest('hex');
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': payload.length });
    res.end(payload);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const dir = mkdtempSync(join(tmpdir(), 'n0ts-update-download-'));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });

  assert.equal(normalizeDigest(`sha256:${digest}`), digest);
  const good = join(dir, 'good.exe');
  await downloadFile(`http://127.0.0.1:${port}/file`, good, null, `sha256:${digest}`);
  assert.equal(statSync(good).size, payload.length);

  const bad = join(dir, 'bad.exe');
  await assert.rejects(
    () => downloadFile(`http://127.0.0.1:${port}/file`, bad, null, `sha256:${'0'.repeat(64)}`),
    /校验失败/,
  );
  assert.throws(() => statSync(bad), /ENOENT/);
});
