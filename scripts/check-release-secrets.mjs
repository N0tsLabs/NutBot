#!/usr/bin/env node
/**
 * 发布前检查：release/ 里可能残留运行过的 harness.json / data。
 * 这些文件等同密码，不能被压缩进发布包或上传 artifact。
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const release = join(root, 'release');
const suspects = [];
const names = new Set(['harness.json', 'memory.ops.jsonl', 'memory.snapshot.json', 'tasks.jsonl', 'audit.jsonl', 'phone-secrets.json']);

function walk(dir, depth = 0) {
  if (!existsSync(dir) || depth > 5) return;
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    let info;
    try {
      info = statSync(file);
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      walk(file, depth + 1);
      continue;
    }
    if (names.has(name) || /\.(jks|keystore)$/i.test(name)) suspects.push(relative(root, file));
  }
}

walk(release);
if (!suspects.length) {
  console.log('发布检查：release/ 里没有发现 harness.json / 数据 / 签名文件');
  process.exit(0);
}
console.warn('发布检查：release/ 里发现可能包含密钥或用户数据的文件：');
for (const file of suspects.slice(0, 40)) console.warn(`  - ${file}`);
console.warn('打包/上传前请清理；这些文件不应进入发布包。');
if (process.env.N0TS_STRICT_RELEASE === '1') process.exit(1);
