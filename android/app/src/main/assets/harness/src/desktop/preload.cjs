/**
 * 预加载脚本（沙箱环境必须是 CommonJS）。
 * 只暴露必要的桌面能力，渲染进程拿不到 Node。
 */
const { contextBridge, ipcRenderer } = require('electron');

// 同步 IPC 只发生在窗口首次加载时；token 不进入进程命令行。
let token = '';
try {
  token = String(ipcRenderer.sendSync('n0ts:get-token') || '');
} catch {
  token = '';
}

contextBridge.exposeInMainWorld('n0tsDesktop', {
  isDesktop: true,
  token,
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome },
  windowControl: (action) => ipcRenderer.invoke('n0ts:window-control', action),
  windowState: () => ipcRenderer.invoke('n0ts:window-state'),
  onWindowState: (callback) => {
    ipcRenderer.on('n0ts:window-state', (_event, state) => callback(state));
  },
  consoleWindowPresence: () => ipcRenderer.sendSync('n0ts:console-window-presence'),
  openExternal: (url) => ipcRenderer.invoke('n0ts:open-external', url),
  selectFolder: () => ipcRenderer.invoke('n0ts:select-folder'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('n0ts:set-auto-launch', enabled),
  getAutoLaunch: () => ipcRenderer.invoke('n0ts:get-auto-launch'),
  openPath: (path) => ipcRenderer.invoke('n0ts:open-path', path),
  getVersion: () => ipcRenderer.invoke('n0ts:version'),
  getUpdateStatus: () => ipcRenderer.invoke('n0ts:update-status'),
  checkUpdate: () => ipcRenderer.invoke('n0ts:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('n0ts:update-download'),
  installUpdate: () => ipcRenderer.invoke('n0ts:update-install'),
  notify: (payload) => ipcRenderer.invoke('n0ts:notify', payload),
  setThemeIcon: (theme, dataUrl) => ipcRenderer.invoke('n0ts:set-theme-icon', { theme, dataUrl }),
  getTrayState: () => ipcRenderer.invoke('n0ts:tray-state'),
  trayAction: (action, payload) => ipcRenderer.invoke('n0ts:tray-action', action, payload),
  onTrayRefresh: (callback) => {
    ipcRenderer.on('n0ts:tray-refresh', () => callback());
  },
  onUpdateStatus: (callback) => {
    ipcRenderer.on('update-status', (_event, status) => callback(status));
  },
  onOpenSession: (callback) => {
    ipcRenderer.on('n0ts:open-session', (_event, sid) => callback(sid));
  },
  onNavigate: (callback) => {
    ipcRenderer.on('n0ts:navigate', (_event, route) => callback(route));
  },
  onNotifyChanged: (callback) => {
    ipcRenderer.on('n0ts:notify-changed', (_event, enabled) => callback(enabled));
  },
  openConsole: () => ipcRenderer.invoke('n0ts:console-open'),
  closeConsole: () => ipcRenderer.invoke('n0ts:console-close'),
  consoleState: () => ipcRenderer.invoke('n0ts:console-state'),
  applyConsole: (patch) => ipcRenderer.invoke('n0ts:console-apply', patch),
  consoleBrowserFrame: () => ipcRenderer.invoke('n0ts:console-browser-frame'),
  focusConsoleBrowser: () => ipcRenderer.invoke('n0ts:console-focus-browser'),
  builtinBrowser: {
    show: (bounds) => ipcRenderer.invoke('n0ts:builtin-browser:show', bounds),
    hide: () => ipcRenderer.invoke('n0ts:builtin-browser:hide'),
    status: () => ipcRenderer.invoke('n0ts:builtin-browser:status'),
    action: (action, args) => ipcRenderer.invoke('n0ts:builtin-browser:action', action, args),
    setControlMode: (mode) => ipcRenderer.invoke('n0ts:builtin-browser:set-mode', mode),
    close: () => ipcRenderer.invoke('n0ts:builtin-browser:close'),
    onEvent: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('n0ts:builtin-browser', handler);
      return () => ipcRenderer.removeListener('n0ts:builtin-browser', handler);
    },
  },
  onBuiltinBrowser: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('n0ts:builtin-browser', handler);
    return () => ipcRenderer.removeListener('n0ts:builtin-browser', handler);
  },
});
