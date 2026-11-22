/**
 * 打包前备份运行时数据（注意：这是给「自己开发/测试」用的保护，不是产品功能）。
 *
 * 之前重新打包时清理 release/win-unpacked 导致测试中的 Harness 被删；
 * 现在 dist 前先把 harness.json / data / agent 复制到 release-backups/<时间戳>/。
 *
 * 用法：node scripts/backup-before-build.mjs [home]
 */
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const home = resolve(process.argv[2] || 'release/win-unpacked');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = join('release-backups', stamp);
const targets = ['harness.json', 'data', 'agent', 'logs'];

const homes = [
  resolve(process.argv[2] || 'release/win-unpacked'),
  join(process.env.APPDATA || '', 'N0tsBot'),
].filter((home) => existsSync(home));

let backedUp = 0;
for (const home of homes) {
  const existing = targets.filter((name) => existsSync(join(home, name)));
  if (!existing.length) continue;
  const out = join('release-backups', `${stamp}-${homes.indexOf(home)}`);
  mkdirSync(out, { recursive: true });
  for (const name of existing) {
    cpSync(join(home, name), join(out, name), { recursive: true });
  }
  backedUp += 1;
  console.log(`[backup] ${existing.join(', ')} → ${out}`);
}
if (!backedUp) {
  console.log('[backup] 没有找到可备份的数据，跳过');
  process.exit(0);
}
const all = readdirSync('release-backups').sort();
console.log(`[backup] 现有备份 ${all.length} 份：${all.slice(-3).join(', ')}`);
