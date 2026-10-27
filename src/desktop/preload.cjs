/**
 * 预加载脚本（沙箱环境必须是 CommonJS）。
 * 只暴露必要的桌面能力，渲染进程拿不到 Node。
 */
const { contextBridge, ipcRenderer } = require('electron');

const tokenArg = process.argv.find((arg) => arg.startsWith('--n0ts-token='));
const token = tokenArg ? tokenArg.slice('--n0ts-token='.length) : '';

contextBridge.exposeInMainWorld('n0tsDesktop', {
  isDesktop: true,
  token,
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome },
  openExternal: (url) => ipcRenderer.invoke('n0ts:open-external', url),
  selectFolder: () => ipcRenderer.invoke('n0ts:select-folder'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('n0ts:set-auto-launch', enabled),
  getAutoLaunch: () => ipcRenderer.invoke('n0ts:get-auto-launch'),
  openPath: (path) => ipcRenderer.invoke('n0ts:open-path', path),
  onPairLink: (callback) => {
    ipcRenderer.on('pair-link', (_event, link) => callback(link));
  },
});
