#!/usr/bin/env node
/** 轻量语法检查：不引入 ESLint，先保证所有 JS/MJS 至少能被 Node 解析。 */
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const dirs = ['src', 'frontend/src', 'frontend/public', 'bin', 'scripts', 'test'];
const skip = new Set(['node_modules', 'release', 'release-backups', 'work', 'data', 'logs', '.git', 'android']);
const files = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const file = join(dir, name);
    let info;
    try {
      info = statSync(file);
    } catch {
      continue;
    }
    if (info.isDirectory()) walk(file);
    else if (/\.(js|mjs|cjs)$/.test(name)) files.push(file);
  }
}

for (const dir of dirs) {
  try {
    walk(join(root, dir));
  } catch {
    /* 目录不存在 */
  }
}

let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    failed += 1;
    console.error(`✗ ${relative(root, file)}`);
    console.error(String(err.stderr || err.message).split('\n').slice(0, 6).join('\n'));
  }
}
if (failed) {
  console.error(`语法检查失败：${failed} 个文件`);
  process.exit(1);
}
console.log(`语法检查通过：${files.length} 个文件`);
