#!/usr/bin/env node
/**
 * 同步桌面内核源码到 Android assets，避免手工复制造成两端不一致。
 *
 *   node scripts/sync-android-assets.mjs           # 复制并校验
 *   node scripts/sync-android-assets.mjs --check   # 只校验，不写文件（CI/提交前用）
 *
 * Gradle 的 preBuild 已挂这个脚本；构建 APK 前会自动同步。
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { transformSync } from 'esbuild';

/** 旧 Android WebView（Chrome 61）不认识 ?. / ?? 等语法，构建 APK 时转译。 */
const LEGACY_WEB = new Set(['web/app.js', 'web/office.js', 'web/ui-components.js', 'web/design-context.js']);

function expected(file, buffer) {
  if (!LEGACY_WEB.has(file)) return buffer;
  const result = transformSync(buffer.toString('utf8'), {
    loader: 'js',
    target: ['chrome61'],
    format: 'esm',
    charset: 'utf8',
    legalComments: 'none',
  });
  return Buffer.from(result.code);
}

const root = process.cwd();
const source = join(root, 'src');
const target = join(root, 'android', 'app', 'src', 'main', 'assets', 'harness', 'src');
const checkOnly = process.argv.includes('--check');
const quiet = process.argv.includes('--quiet');

function files(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.DS_Store') continue;
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) files(full, base, out);
    else out.push(relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

function hash(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

const sourceFiles = files(source);
const sourceSet = new Set(sourceFiles);
const differences = [];

if (existsSync(target)) {
  for (const file of files(target)) {
    if (!sourceSet.has(file)) differences.push({ type: 'extra', file });
  }
}

for (const file of sourceFiles) {
  const from = join(source, file);
  const to = join(target, file);
  if (!existsSync(to)) differences.push({ type: 'missing', file });
  else {
    const want = createHash('sha256').update(expected(file, readFileSync(from))).digest('hex');
    if (want !== hash(to)) differences.push({ type: 'changed', file });
  }
}

if (checkOnly) {
  if (differences.length) {
    console.error(`Android assets 与 src 不一致（${differences.length} 处）：`);
    for (const diff of differences.slice(0, 20)) console.error(`  ${diff.type}: ${diff.file}`);
    process.exit(1);
  }
  if (!quiet) console.log(`Android assets 已同步（${sourceFiles.length} 个文件）`);
  process.exit(0);
}

rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
for (const file of sourceFiles) {
  if (!LEGACY_WEB.has(file)) continue;
  const from = join(source, file);
  const to = join(target, file);
  writeFileSync(to, expected(file, readFileSync(from)), 'utf8');
}
if (!quiet) console.log(`已同步 ${sourceFiles.length} 个文件 → ${relative(root, target)}（Web JS 已转译到 Chrome 61）`);
