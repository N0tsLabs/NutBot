import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeviceTools } from '../src/harness/device-tools.js';
import { defaultPolicy } from '../src/harness/defaults.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function tools() {
  const core = {
    logger: silent,
    state: { policy: () => defaultPolicy() },
    audit: { append() {} },
  };
  return createDeviceTools({ core });
}

test('run：Windows 默认走 PowerShell，能执行 PowerShell 语法', { skip: process.platform !== 'win32' }, async () => {
  const result = await tools().run.run({ command: "Write-Output 'ps-ok'" }, { approved: true });
  assert.equal(result.code, 0);
  assert.match(result.stdout, /ps-ok/);
});

test('run：普通命令不再逐次批准，直接执行', { skip: process.platform !== 'win32' }, async () => {
  const result = await tools().run.run({ command: "Write-Output 'no-approval-ok'" }, { approved: false });
  assert.equal(result.code, 0);
  assert.match(result.stdout, /no-approval-ok/);
});

test('run：危险命令被策略拦截', async () => {
  await assert.rejects(
    () => tools().run.run({ command: 'format C:' }, { approved: true }),
    /拦截/,
  );
});

test('write_file：拒绝写入敏感路径', async () => {
  await assert.rejects(
    () => tools().write_file.run({ path: 'C:\\Users\\x\\.ssh\\id_rsa', content: 'x' }),
    /敏感/,
  );
});
