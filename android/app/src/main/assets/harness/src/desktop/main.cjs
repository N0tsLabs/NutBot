/**
 * 桌面外壳（Electron 主进程，CommonJS）。
 *
 * 架构：主进程只做窗口/托盘/通知；Harness 内核跑在独立的 utilityProcess 里
 * （见 core-service.cjs）。这样内核长跑、界面可随时关闭重开，互不拖累
 * —— 也避免 Chromium 主线程和同步/任务执行抢事件循环。
 */
const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, shell, utilityProcess } = require('electron');
const { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { createUpdater } = require('./updater.cjs');

const APP_ROOT = join(__dirname, '..', '..');
const ASSETS = join(APP_ROOT, 'assets');
const isDev = process.argv.includes('--dev');

/** 目录可写才把数据放在这里；只读的 /Applications、Program Files 不能直接写。 */
function canWrite(dir) {
  if (!dir) return false;
  try {
    mkdirSync(dir, { recursive: true });
    const probe = join(dir, `.n0ts-write-${process.pid}`);
    writeFileSync(probe, '1');
    rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * 本地版的数据跟着「软件所在目录」走，不放到 %APPDATA%。
 * - Windows 便携版 / 解压版：exe 所在目录
 * - macOS：.app 所在目录（例如 ~/Applications）
 * - Linux AppImage：AppImage 文件所在目录
 * - 开发模式：仓库根目录
 * 如果目录只读（例如 macOS /Applications、Windows Program Files），才回退到用户数据目录。
 */
function resolveAppHome() {
  if (process.env.N0TS_HOME) return resolve(process.env.N0TS_HOME);
  if (!app.isPackaged) return APP_ROOT;

  const candidates = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) candidates.push(resolve(process.env.PORTABLE_EXECUTABLE_DIR));
  if (process.env.PORTABLE_EXECUTABLE_FILE) candidates.push(dirname(resolve(process.env.PORTABLE_EXECUTABLE_FILE)));
  if (process.env.APPIMAGE) candidates.push(dirname(resolve(process.env.APPIMAGE)));
  if (process.platform === 'darwin') {
    // app.getAppPath() = .../NutBot.app/Contents/Resources/app，上三级就是 .app。
    const bundle = resolve(app.getAppPath(), '..', '..', '..');
    candidates.push(dirname(bundle));
  }
  candidates.push(dirname(process.execPath));

  for (const dir of candidates) {
    if (canWrite(dir)) return dir;
  }
  return join(app.getPath('appData'), 'N0tsBot');
}

const APP_HOME = resolveAppHome();
for (const dir of [APP_HOME, join(APP_HOME, 'electron'), join(APP_HOME, 'logs'), join(APP_HOME, 'crash')]) {
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    /* 目录不可写时由启动阶段的错误提示处理 */
  }
}

/**
 * 旧安装版把数据放在 %APPDATA%\N0tsBot；现在统一放到软件目录。
 * 第一次启动新版时把旧数据搬过来，避免「升级后助手失忆」。
 */
function migrateLegacyHome() {
  if (!app.isPackaged || process.env.N0TS_HOME) return;
  const legacy = join(app.getPath('appData'), 'N0tsBot');
  if (legacy === APP_HOME) return;
  if (existsSync(join(APP_HOME, 'harness.json'))) return;
  if (!existsSync(join(legacy, 'harness.json'))) return;
  try {
    for (const name of ['harness.json', 'data', 'agent']) {
      if (existsSync(join(legacy, name))) cpSync(join(legacy, name), join(APP_HOME, name), { recursive: true });
    }
  } catch {
    /* 迁移失败就按全新使用，不阻塞启动 */
  }
}
migrateLegacyHome();
// Chromium 的缓存、localStorage、Cookie 也放进软件目录，避免污染 %APPDATA%。
try {
  app.setPath('userData', join(APP_HOME, 'electron'));
  app.setPath('sessionData', join(APP_HOME, 'electron'));
  app.setPath('logs', join(APP_HOME, 'logs'));
  app.setPath('crashDumps', join(APP_HOME, 'crash'));
} catch {
  /* 旧版 Electron 可能不支持个别 key */
}

let mainWindow = null;
let tray = null;
let coreProcess = null;
let coreInfo = null;
/** @type {any} */
let logger = console;
let quitting = false;
let hideNotified = false;
let updater = null;

// 中文产品名统一为「坚果助手」，英文名 NutBot；N0ts 是作者/组织名。
app.setName('NutBot');
// 桌面应用不需要默认的 File/Edit/View/Window 菜单栏。
Menu.setApplicationMenu(null);
app.disableHardwareAcceleration();

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWindow();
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
  // 首次安装默认开启开机自启；用户手动关掉后不再强行打开。
  try {
    mkdirSync(join(APP_HOME, 'electron'), { recursive: true });
    const marker = join(APP_HOME, 'electron', 'auto-launch.initialized');
    if (!existsSync(marker)) {
      app.setLoginItemSettings({ openAtLogin: true });
      writeFileSync(marker, '1');
    }
  } catch {
    /* 权限受限时忽略，设置页仍可手动改 */
  }

  const { createLogger, initFileLogging } = await import('../core/logger.js');
  logger = createLogger('desktop');
  initFileLogging(join(APP_HOME, 'logs'));
  const home = APP_HOME;

  coreInfo = await startCore(home);
  createWindow();
  createTray();
  wireIpc();
  updater = createUpdater({
    send: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update-status', state);
    },
  });
  setTimeout(() => {
    updater?.check().catch(() => {});
  }, 8000).unref?.();
  setInterval(() => {
    updater?.check().catch(() => {});
  }, 6 * 60 * 60 * 1000).unref?.();

}

function startCore(home) {
  coreProcess = utilityProcess.fork(join(__dirname, 'core-service.cjs'), [], {
    // 工作目录必须是用户可写的：macOS 的 .app 在 /Applications 下通常不可写。
    env: {
      ...process.env,
      N0TS_HOME: home,
      N0TS_APP_DIR: isDev ? APP_ROOT : process.platform === 'win32' ? dirname(process.execPath) : home,
    },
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
    title: 'NutBot · 坚果助手',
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
    // 关窗口只是隐藏到托盘；说清楚，避免用户以为已经退出、设备却还显示在线。
    if (!hideNotified && Notification.isSupported()) {
      hideNotified = true;
      new Notification({
        title: 'NutBot 仍在后台运行',
        body: '关闭窗口只是隐藏到托盘。要完全退出，请右键托盘图标选择「退出」。',
      }).show();
    }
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
  tray.setToolTip('NutBot · 坚果助手');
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
      { label: '打开数据目录', click: () => shell.openPath(APP_HOME) },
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
  ipcMain.handle('n0ts:open-path', (_event, target) => shell.openPath(String(target || APP_HOME)));
  ipcMain.handle('n0ts:version', () => app.getVersion());
  ipcMain.handle('n0ts:update-status', () => updater?.status() || {
    status: 'idle',
    currentVersion: app.getVersion(),
    mode: process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'installer',
  });
  ipcMain.handle('n0ts:update-check', () => updater?.check());
  ipcMain.handle('n0ts:update-download', () => updater?.download());
  ipcMain.handle('n0ts:update-install', () => updater?.install());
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
  const error = /** @type {any} */ (err);
  logger?.error?.('未捕获异常', { error: error?.message, stack: error?.stack?.split('\n').slice(0, 5).join(' | ') });
});

process.on('unhandledRejection', (err) => {
  const error = /** @type {any} */ (err);
  logger?.error?.('未处理的 Promise 拒绝', { error: error?.message || String(err), stack: error?.stack?.split('\n').slice(0, 5).join(' | ') });
});
