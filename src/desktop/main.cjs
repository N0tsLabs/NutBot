/**
 * 桌面外壳（Electron 主进程，CommonJS）。
 *
 * 架构：主进程只做窗口/托盘/通知；Harness 内核跑在独立的 utilityProcess 里
 * （见 core-service.cjs）。这样内核长跑、界面可随时关闭重开，互不拖累
 * —— 也避免 Chromium 主线程和同步/任务执行抢事件循环。
 */
const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, shell, utilityProcess } = require('electron');
const { existsSync } = require('node:fs');
const { join } = require('node:path');

const APP_ROOT = join(__dirname, '..', '..');
const ASSETS = join(APP_ROOT, 'assets');
const isDev = process.argv.includes('--dev');

let mainWindow = null;
let tray = null;
let coreProcess = null;
let coreInfo = null;
let logger = console;
let quitting = false;
let pairLink = null;

// 中文产品名统一为「坚果助手」；N0tsBot 只保留在包名、仓库、appId 等英文标识里。
app.setName('坚果助手');
// 桌面应用不需要默认的 File/Edit/View/Window 菜单栏。
Menu.setApplicationMenu(null);
app.disableHardwareAcceleration();

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const link = argv.find((arg) => arg.startsWith('n0ts://'));
    if (link) deliverPairLink(link);
    showWindow();
  });

  app.setAsDefaultProtocolClient('n0ts');
  app.on('open-url', (event, url) => {
    event.preventDefault();
    deliverPairLink(url);
  });

  app
    .whenReady()
    .then(bootstrap)
    .catch((err) => {
      dialog.showErrorBox('坚果助手启动失败', err?.stack || String(err));
      quitting = true;
      app.exit(1);
    });
}

async function bootstrap() {
  app.setAppUserModelId('com.n0ts.bot');

  const { resolveHomeDir } = await import('../core/config.js');
  const { createLogger } = await import('../core/logger.js');
  logger = createLogger('desktop');
  const home = process.env.N0TS_HOME || resolveHomeDir();

  coreInfo = await startCore(home);
  createWindow();
  createTray();
  wireIpc();

  if (pairLink) deliverPairLink(pairLink);
}

function startCore(home) {
  coreProcess = utilityProcess.fork(join(__dirname, 'core-service.cjs'), [], {
    env: { ...process.env, N0TS_HOME: home },
    stdio: 'inherit',
    serviceName: 'N0tsBot Core',
  });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('内核启动超时（15 秒）')), 15_000);
    timer.unref?.();

    coreProcess.on('message', (message) => {
      if (message?.type === 'ready') {
        clearTimeout(timer);
        resolve(message);
        return;
      }
      if (message?.type === 'error') {
        clearTimeout(timer);
        reject(new Error(message.message));
        return;
      }
      if (message?.type === 'task') notifyTask(message.task);
    });

    coreProcess.once('exit', (code) => {
      clearTimeout(timer);
      coreProcess = null;
      if (quitting) return;
      logger.error('内核进程退出', { code });
      if (!mainWindow) return;
      dialog
        .showMessageBox(mainWindow, {
          type: 'error',
          title: '坚果助手已停止',
          message: `内核算进程退出（code ${code}）。`,
          buttons: ['重启', '退出'],
        })
        .then((result) => {
          if (result.response === 0) {
            app.relaunch();
          }
          quitting = true;
          app.quit();
        })
        .catch(() => {
          quitting = true;
          app.quit();
        });
    });
  });
}

function notifyTask(task) {
  if (!task) return;
  if (!Notification.isSupported()) return;
  // Windows 上未安装（没有开始菜单快捷方式）时 Toast 可能卡住主线程，开发版直接跳过。
  if (process.platform === 'win32' && !app.isPackaged) return;
  const title =
    task.status === 'awaiting_approval' ? '有一个任务等待你批准' : task.status === 'succeeded' ? '任务完成' : '任务失败';
  setImmediate(() => {
    try {
      new Notification({ title: `${title}：${task.title}`, body: `${task.deviceName || ''} · ${task.status}` }).show();
    } catch {
      /* 通知不是关键路径 */
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0b0d12',
    title: '坚果助手',
    icon: iconPath(),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [`--n0ts-token=${coreInfo.token}`],
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${coreInfo.port}/`);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow.hide();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
}

function createTray() {
  const trayIcon = iconPath(32);
  tray = new Tray(trayIcon ? nativeImage.createFromPath(trayIcon) : nativeImage.createEmpty());
  tray.setToolTip('坚果助手');
  refreshTrayMenu();
  tray.on('click', () => showWindow());
}

function refreshTrayMenu() {
  if (!tray) return;
  const autoLaunch = app.getLoginItemSettings().openAtLogin;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开坚果助手', click: () => showWindow() },
      { label: `设备：${coreInfo?.deviceName || '未初始化'}`, enabled: false },
      { type: 'separator' },
      { label: '在浏览器中打开', click: () => shell.openExternal(`http://127.0.0.1:${coreInfo?.port}/`) },
      { label: '打开数据目录', click: () => shell.openPath(app.getPath('home')) },
      {
        label: '开机自动启动',
        type: 'checkbox',
        checked: autoLaunch,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked });
          refreshTrayMenu();
        },
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function wireIpc() {
  ipcMain.handle('n0ts:open-external', (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) return shell.openExternal(url);
    return false;
  });
  ipcMain.handle('n0ts:select-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
    return result.canceled ? '' : result.filePaths[0] || '';
  });
  ipcMain.handle('n0ts:set-auto-launch', (_event, enabled) => {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    refreshTrayMenu();
    return app.getLoginItemSettings().openAtLogin;
  });
  ipcMain.handle('n0ts:get-auto-launch', () => app.getLoginItemSettings().openAtLogin);
  ipcMain.handle('n0ts:open-path', (_event, target) => shell.openPath(String(target || app.getPath('home'))));
  ipcMain.handle('n0ts:version', () => app.getVersion());
}

function deliverPairLink(link) {
  if (!mainWindow) {
    pairLink = link;
    return;
  }
  pairLink = null;
  mainWindow.webContents.send('pair-link', link);
  showWindow();
}

function iconPath(size) {
  const candidates = size === 32 ? [join(ASSETS, 'tray.png'), join(ASSETS, 'icon.png')] : [join(ASSETS, 'icon.png')];
  return candidates.find((file) => existsSync(file)) || '';
}

app.on('before-quit', async (event) => {
  if (!coreProcess) return;
  event.preventDefault();
  const processRef = coreProcess;
  coreProcess = null;
  try {
    processRef.postMessage({ type: 'shutdown' });
  } catch {
    /* ignore */
  }
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        processRef.kill();
      } catch {
        /* ignore */
      }
      resolve();
    }, 1500);
    processRef.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  app.exit(0);
});

// 托盘常驻：关窗不退出。
app.on('window-all-closed', () => {});

process.on('uncaughtException', (err) => {
  logger?.error?.('未捕获异常', { error: err.message });
});
