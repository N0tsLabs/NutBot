/**
 * Windows 构建前修复目录完整性级别。
 *
 * 某些开发/沙箱环境会给工作区根目录加 Low Mandatory Integrity Label，
 * 新生成的 exe 会继承 Low。Windows Shell 启动 Low 完整性的可执行文件时，
 * 会弹出「打开文件 - 安全警告：无法验证发布者」，即使文件没有数字签名问题。
 *
 * 这个脚本只在 Windows 上运行；Linux/macOS CI 直接跳过。
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

if (process.platform === 'win32') {
  const targets = process.argv.slice(2).map((item) => resolve(item));
  if (!targets.length) targets.push(resolve(process.cwd()));
  for (const target of targets) {
    if (!existsSync(target)) continue;
    // 只改完整性级别，不改权限；新生成的文件会继承 Medium。
    const result = spawnSync('icacls', [target, '/setintegritylevel', 'Medium'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    if (result.status !== 0) {
      console.warn(`[integrity] 无法修复 ${target}（可忽略：可能没有权限或目录不存在）`);
    }
  }
}
