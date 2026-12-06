#!/usr/bin/env node
/**
 * 打后端发布包：只包含服务器运行需要的文件。
 *
 *   node scripts/package-backend.mjs
 *   node scripts/package-backend.mjs --with-deps   # 连同 node_modules 一起打包
 *
 * --with-deps 前请先执行 `npm ci --omit=dev`，这样包里是生产依赖，服务器不用再 npm install。
 * CI 在 ubuntu 上执行 --with-deps，产物是 Linux x64 可直接运行的 tar.gz。
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = String(pkg.version || '0.0.0');
const withDeps = process.argv.includes('--with-deps');
const platform = `${process.platform}-${process.arch}`;
const name = withDeps ? `NutBot-server-${version}-${platform}` : `NutBot-server-${version}`;
const releaseDir = join(root, 'release');
const stagingParent = mkdtempSync(join(tmpdir(), 'n0ts-server-package-'));
const staging = join(stagingParent, name);

const files = [
  'bin',
  'src',
  'assets',
  'deploy',
  'docs',
  'README.md',
  'LICENSE',
  'package.json',
  'package-lock.json',
];

try {
  mkdirSync(staging, { recursive: true });
  for (const entry of files) {
    const from = join(root, entry);
    if (!existsSync(from)) continue;
    cpSync(from, join(staging, entry), { recursive: true, force: true, dereference: false });
  }
  // Electron 主进程/预加载只在桌面端用，后端包不需要。
  rmSync(join(staging, 'src', 'desktop'), { recursive: true, force: true });

  if (withDeps) {
    const modules = join(root, 'node_modules');
    if (!existsSync(modules)) {
      throw new Error('找不到 node_modules；先执行 npm ci --omit=dev，再加 --with-deps');
    }
    cpSync(modules, join(staging, 'node_modules'), { recursive: true, force: true, dereference: false });
  }

  writeFileSync(join(staging, 'DEPLOY.txt'), [
    `NutBot server ${version}`,
    '',
    '1) 数据目录放仓库外，例如：',
    '   export N0TS_HOME=/var/lib/n0ts',
    '',
    '2) 首次初始化（只需一次）：',
    "   node bin/n0ts.js server --password '至少16位的长密码' \\",
    '     --public-url http://你的地址:17890 --host 0.0.0.0 --port 17890',
    '',
    '3) 之后启动：',
    '   node bin/n0ts.js server --host 0.0.0.0 --port 17890',
    '',
    '4) PM2 / systemd / 反代示例见 deploy/，完整说明见 docs/server.md。',
    '',
  ].join('\n'), 'utf8');

  mkdirSync(releaseDir, { recursive: true });
  const output = join(releaseDir, `${name}.tar.gz`);
  const tar = spawnSync('tar', ['-czf', output, '-C', stagingParent, name], { stdio: 'inherit' });
  if (tar.error) throw tar.error;
  if (tar.status !== 0) throw new Error(`tar 退出码 ${tar.status}`);
  console.log(`\n[backend] ${output}`);
} finally {
  rmSync(stagingParent, { recursive: true, force: true });
}
