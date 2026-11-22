/**
 * 日志落盘：桌面版没有控制台，日志文件是唯一的排障入口。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeFileLogging, createLogger, initFileLogging, logFilePath } from '../src/core/logger.js';

test('日志同时写进文件，并清理过期文件', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'n0ts-log-')), 'logs');
  mkdirSync(dir, { recursive: true });
  const stale = join(dir, 'n0ts-2020-01-01.log');
  writeFileSync(stale, 'old\n', 'utf8');
  utimesSync(stale, new Date(0), new Date(0));

  const file = initFileLogging(dir);
  assert.ok(file, '应该返回日志文件路径');
  assert.equal(existsSync(stale), false, '超过 7 天的日志应被清理');

  const logger = createLogger('unit', { level: 'info' });
  logger.info('写入测试', { key: 'value' });
  const content = readFileSync(file, 'utf8');
  assert.match(content, /写入测试/);
  assert.match(content, /\[unit\]/);
  assert.match(content, /"key":"value"/);

  closeFileLogging();
  assert.equal(logFilePath(), '');
});

test('N0TS_LOG_FILE=0 时不落盘', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'n0ts-log-off-')), 'logs');
  process.env.N0TS_LOG_FILE = '0';
  try {
    assert.equal(initFileLogging(dir), '');
    assert.equal(logFilePath(), '');
  } finally {
    delete process.env.N0TS_LOG_FILE;
    closeFileLogging();
  }
});
