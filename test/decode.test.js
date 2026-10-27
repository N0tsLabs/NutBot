import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreamDecoder } from '../src/harness/executors/decode.js';

test('ASCII 分块输出，flush 不会重复', () => {
  const decoder = createStreamDecoder();
  let out = decoder.write(Buffer.from('hello '));
  out += decoder.write(Buffer.from('world\r\n'));
  out += decoder.flush();
  assert.equal(out, 'hello world\r\n');
});

test('UTF-8 多字节字符被切断后能正确拼回', () => {
  const bytes = Buffer.from('坚果助手', 'utf8');
  const decoder = createStreamDecoder();
  let out = '';
  for (const byte of bytes) out += decoder.write(Buffer.from([byte]));
  out += decoder.flush();
  assert.equal(out, '坚果助手');
});

test('GBK 输出自动识别（中文 0xD6D0 0xCEC4）', () => {
  const decoder = createStreamDecoder();
  let out = decoder.write(Buffer.from([0xd6, 0xd0, 0xce, 0xc4]));
  out += decoder.flush();
  assert.equal(out, '中文');
});

test('混合 ASCII 前缀 + GBK 正文', () => {
  const decoder = createStreamDecoder();
  let out = decoder.write(Buffer.from('log: '));
  out += decoder.write(Buffer.from([0xd6, 0xd0, 0xce, 0xc4]));
  out += decoder.flush();
  assert.equal(out, 'log: 中文');
});
