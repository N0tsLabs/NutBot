/**
 * 桌面外壳（Electron 主进程，CommonJS）。
 *
 * 架构：主进程只做窗口/托盘/通知；Harness 内核跑在独立的 utilityProcess 里
 * （见 core-service.cjs）。这样内核长跑、界面可随时关闭重开，互不拖累
 * —— 也避免 Chromium 主线程和同步/任务执行抢事件循环。
 */
const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, shell, utilityProcess } = require('electron');
const { cpSync, existsSync, mkdirSync } = require('node:fs');
const { homedir } = require('node:os');
const { dirname, join, resolve } = require('node:path');

const APP_ROOT = join(__dirname, '..', '..');
const ASSETS = join(APP_ROOT, 'assets');
const isDev = process.argv.includes('--dev');

/**
 * 本地版的所有数据都必须跟着软件目录走，不能落到用户资料目录。
 * - 便携版：electron-builder 会把原始 exe 目录放在 PORTABLE_EXECUTABLE_DIR
 * - 解压版 / 安装版：exe 所在目录
 * - 开发模式：仓库根目录
 */
function resolveAppHome() {
  if (process.env.N0TS_HOME) return resolve(process.env.N0TS_HOME);
  if (process.env.PORTABLE_EXECUTABLE_DIR) return resolve(process.env.PORTABLE_EXECUTABLE_DIR);
  if (process.env.PORTABLE_EXECUTABLE_FILE) return dirname(resolve(process.env.PORTABLE_EXECUTABLE_FILE));
  return app.isPackaged ? dirname(process.execPath) : APP_ROOT;
}

const APP_HOME = resolveAppHome();
for (const dir of [APP_HOME, join(APP_HOME, 'electron'), join(APP_HOME, 'logs'), join(APP_HOME, 'crash')]) {
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    /* 目录不可写时由启动阶段的错误提示处理 */
  }
}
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
  await migrateLegacyData();

  const { createLogger } = await import('../core/logger.js');
  logger = createLogger('desktop');
  const home = APP_HOME;

  coreInfo = await startCore(home);
  createWindow();
  createTray();
  wireIpc();

  if (pairLink) deliverPairLink(pairLink);
}

async function migrateLegacyData() {
  if (process.env.N0TS_HOME || process.env.N0TS_NO_MIGRATE === '1') return;
  const legacy = join(homedir(), '.n0ts');
  if (existsSync(join(APP_HOME, 'harness.json')) || !existsSync(join(legacy, 'harness.json'))) return;
  try {
    const choice = dialog.showMessageBoxSync({
      type: 'question',
      buttons: ['迁移到软件目录', '跳过'],
      defaultId: 0,
      cancelId: 1,
      title: '发现旧版数据',
      message: '检测到旧版数据在用户资料目录',
      detail: `旧数据：${legacy}\n新位置：${APP_HOME}\n\n迁移后，整个软件目录可以直接复制到其它电脑。`,
    });
    if (choice !== 0) return;
    cpSync(legacy, APP_HOME, { recursive: true, force: false, errorOnExist: false });
  } catch (err) {
    logger.error('旧数据迁移失败', { error: err.message });
  }
}

function startCore(home) {  coreProcess = utilityProcess.fork(join(__dirname, 'core-service.cjs'), [], {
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
