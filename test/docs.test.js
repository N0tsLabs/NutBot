/**
 * 文档守卫：仓库里的 Markdown 曾经被错误编码写坏过一次。
 * 这里只做两个便宜但有效的检查：
 *  1. 不出现常见的 UTF-8/GBK 二次编码痕迹（「锛」「銆」「涓」这类异常字符）；
 *  2. 相对链接指向的文件真实存在。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function markdownFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...markdownFiles(full));
    else if (name.endsWith('.md')) out.push(full);
  }
  return out;
}

// 这些字在正常中文里几乎不连续出现，成对出现通常说明 UTF-8 文本被当成 GBK 又转回来。
const MOJIBAKE = /[锛銆涓鏄瀹闃绋璇鍔寮鏂浼璁鎴鍚鐢姝]/g;

test('文档没有二次编码乱码', () => {
  const files = [join(root, 'README.md'), ...markdownFiles(join(root, 'docs'))];
  const bad = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const hits = text.match(MOJIBAKE);
    if (hits?.length >= 2) bad.push(`${file.replace(root, '')}（${hits.length} 处）`);
  }
  assert.deepEqual(bad, []);
});

test('文档里的相对链接都能打开', () => {
  const files = [join(root, 'README.md'), ...markdownFiles(join(root, 'docs'))];
  const missing = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\[[^\]]*\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      const link = match[1];
      if (/^[a-z]+:/i.test(link)) continue;
      const target = resolve(dirname(file), link);
      if (!existsSync(target)) missing.push(`${file.replace(root, '')} -> ${link}`);
    }
  }
  assert.deepEqual(missing, []);
});
