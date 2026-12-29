'use strict';
/**
 * Windows 防闪窗预加载脚本：
 * 某些 npm CLI 包装脚本（如 Codex 的 codex.js、Copilot 的 npm-loader.js）在派生原生
 * .exe 孙进程时未传 windowsHide: true，导致 Windows 11 反复闪出终端黑窗。
 * 通过 --require 注入此脚本，为所有子进程派生默认补齐 windowsHide: true。
 */
if (process.platform === 'win32') {
  const cp = /** @type {any} */ (require('node:child_process'));
  const wrap = (fn) => Object.assign(function patchedSpawn(command, args, options) {
    if (Array.isArray(args)) {
      const opts = options && typeof options === 'object' ? { windowsHide: true, ...options } : { windowsHide: true };
      return fn.call(this, command, args, opts);
    }
    if (args && typeof args === 'object') {
      return fn.call(this, command, { windowsHide: true, ...args });
    }
    return fn.call(this, command, [], { windowsHide: true });
  }, fn);
  cp.spawn = wrap(cp.spawn);
  cp.spawnSync = wrap(cp.spawnSync);
  cp.execFile = wrap(cp.execFile);
  cp.execFileSync = wrap(cp.execFileSync);
}
