/**
 * 桌面外壳（Electron 主进程，CommonJS）。
 *
 * 架构：主进程只做窗口/托盘/通知；Harness 内核跑在独立的 utilityProcess 里
 * （见 core-service.cjs）。这样内核长跑、界面可随时关闭重开，互不拖累
 * —— 也避免 Chromium 主线程和同步/任务执行抢事件循环。
 */
const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, shell, utilityProcess } = require('electron');
const { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { dirname, join, resolve } = require('node:path');
const { createUpdater } = require('./updater.cjs');

const APP_ROOT = join(__dirname, '..', '..');
const ASSETS = join(APP_ROOT, 'assets');
const isDev = process.argv.includes('--dev');
/**
 * Windows 的 AUMID。不要再用 com.n0ts.bot：早期开发版用 Electron 进程注册过这个 ID，
 * 系统缓存把它显示成 “Electron”，换一个干净的 ID 才能让通知标题显示「坚果助手」。
 */
const APP_USER_MODEL_ID = 'com.n0ts.nutbot';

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
 * 便携版会解压到 %TEMP%，临时目录被系统清理后静态页面就会 404。
 * 启动时把当前版本的 web 资源复制到软件目录，内核优先从这里读。
 */
function resolveStableWebDir() {
  const source = join(app.getAppPath(), 'src', 'web');
  if (!app.isPackaged) return source;
  const target = join(APP_HOME, 'web');
  try {
    if (!existsSync(join(source, 'index.html'))) return source;
    mkdirSync(target, { recursive: true });
    cpSync(source, target, { recursive: true, force: true });
    return target;
  } catch {
    return source;
  }
}
const STABLE_WEB_DIR = resolveStableWebDir();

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
// AUMID 必须尽早设置：Windows 的 Toast 会用它去找开始菜单快捷方式和显示名称。
app.setName('坚果助手');
app.setAppUserModelId(APP_USER_MODEL_ID);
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

/**
 * Windows 的 Toast 通知需要一个带 AppUserModelID 的开始菜单快捷方式。
 * 便携版也要能弹通知，所以第一次运行/路径变化时补一个用户级快捷方式。
 */
function ensureNotificationShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const target = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  if (!target || !existsSync(target)) return;
  const programs = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const link = join(programs, '坚果助手.lnk');
  try {
    const options = {
      target,
      args: '',
      description: '坚果助手 · NutBot',
      appUserModelId: APP_USER_MODEL_ID,
      icon: target,
      iconIndex: 0,
    };
    try {
      shell.writeShortcutLink(link, existsSync(link) ? 'update' : 'create', options);
    } catch {
      shell.writeShortcutLink(link, 'replace', options);
    }
    // 早期版本创建过 NutBot.lnk，换掉避免开始菜单里出现两个入口。
    const legacy = join(programs, 'NutBot.lnk');
    if (existsSync(legacy)) {
      try { rmSync(legacy, { force: true }); } catch { /* 被占用时下次再删 */ }
    }
    // Windows 的 Toast 标题/图标优先读这个 AUMID 注册项，而不是进程名。
    const key = `HKCU\\Software\\Classes\\AppUserModelId\\${APP_USER_MODEL_ID}`;
    execFileSync('reg.exe', ['add', key, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', '坚果助手', '/f'], { windowsHide: true });
    execFileSync('reg.exe', ['add', key, '/v', 'IconUri', '/t', 'REG_SZ', '/d', iconPath() || target, '/f'], { windowsHide: true });
  } catch {
    /* 没有开始菜单/注册表写权限时忽略，不阻塞启动 */
  }
}

async function bootstrap() {
  ensureNotificationShortcut();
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
      N0TS_WEB_DIR: STABLE_WEB_DIR,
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

/** 系统通知去重：同一个会话同一个状态短时间内只弹一次。 */
const notifiedAt = new Map();
function showNotification(payload = {}) {
  if (!Notification.isSupported()) return false;
  const rawTitle = String(payload.title || '坚果助手').slice(0, 110);
  // 品牌兜底：即使 Windows 的通知缓存还残留旧名字，标题里也能看到「坚果助手」。
  const title = /坚果助手|NutBot/.test(rawTitle) ? rawTitle : `坚果助手 · ${rawTitle}`;
  const body = String(payload.body || '').slice(0, 400);
  const tag = String(payload.tag || `${title}|${body}`).slice(0, 200);
  const now = Date.now();
  if (now - (notifiedAt.get(tag) || 0) < 15_000) return false;
  notifiedAt.set(tag, now);
  if (notifiedAt.size > 200) {
    for (const [key, at] of notifiedAt) if (now - at > 60_000) notifiedAt.delete(key);
  }
  const notification = new Notification({ title, body, silent: false, icon: iconPath() || undefined });
  notification.on('click', () => {
    showWindow();
    if (payload.sid) {
      setTimeout(() => {
        try { mainWindow?.webContents.send('n0ts:open-session', String(payload.sid)); } catch { /* ignore */ }
      }, 120);
    }
  });
  notification.show();
  return true;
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
      // 窗口隐藏到托盘时仍要接收 SSE 并弹系统通知，不能被后台节流。
      backgroundThrottling: false,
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

/** 状态栏（托盘）用的轻量数据缓存：不阻塞菜单，后台刷新。 */
const trayData = { sessions: [], balance: null, config: null, at: 0, balanceAt: 0, balanceLoading: false };
let trayBalanceTimer = null;
let trayDataTimer = null;

async function trayFetch(path, options = {}) {
  if (!coreInfo?.port) throw new Error('内核未就绪');
  const response = await fetch(`http://127.0.0.1:${coreInfo.port}${path}`, {
    method: options.method || 'GET',
    headers: {
      authorization: `Bearer ${coreInfo.token}`,
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(options.timeout || 6000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function refreshTrayData(force = false) {
  if (!coreInfo || (!force && Date.now() - trayData.at < 8000)) return;
  const [sessions, config] = await Promise.all([
    trayFetch('/api/sessions').catch(() => null),
    trayFetch('/api/config').catch(() => null),
  ]);
  if (sessions) trayData.sessions = sessions.tasks || [];
  if (config) trayData.config = config;
  trayData.at = Date.now();
  const active = trayData.sessions.filter((session) => ['running', 'waiting'].includes(session.status)).length;
  const review = trayData.sessions.filter((session) => session.status === 'review').length;
  const parts = [coreInfo.deviceName || '坚果助手'];
  if (active) parts.push(`${active} 个在跑`);
  if (review) parts.push(`${review} 个待验收`);
  tray?.setToolTip(`NutBot · ${parts.join(' · ')}`);
}

async function refreshTrayBalance(force = false) {
  if (!coreInfo || trayData.balanceLoading) return;
  if (!force && trayData.balance && Date.now() - trayData.balanceAt < 5 * 60 * 1000) return;
  trayData.balanceLoading = true;
  try {
    trayData.balance = await trayFetch('/api/models/balance', { timeout: 12_000 });
    trayData.balanceAt = Date.now();
  } catch {
    /* 余额查不到时保留上一次结果 */
  } finally {
    trayData.balanceLoading = false;
  }
}

function trayStatusIcon(status) {
  if (status === 'running') return '▶';
  if (status === 'review') return '◆';
  if (status === 'blocked') return '!';
  if (status === 'waiting') return '?';
  if (status === 'done') return '✓';
  return '·';
}

function trayBalanceLabel(provider) {
  if (provider.kind === 'balance') {
    const symbol = provider.currency === 'CNY' ? '¥' : '$';
    const value = Number(provider.balance);
    return `${provider.name} · ${symbol}${Number.isFinite(value) ? value.toFixed(2) : '—'}`;
  }
  if (provider.kind === 'quota') {
    const monthly = (provider.windows || []).find((window) => window.id === 'monthly');
    return `${provider.name} · 月剩 ${monthly ? monthly.remainingPercent : '—'}%`;
  }
  if (provider.status === 'error') return `${provider.name} · 查询失败`;
  return `${provider.name} · 查看后台`;
}

function trayBalanceItems() {
  const providers = trayData.balance?.providers || [];
  if (!providers.length) {
    return [{ label: trayData.balanceLoading ? '读取中…' : '还没有配置服务商', enabled: false }];
  }
  return [
    ...providers.slice(0, 8).map((provider) => ({
      label: trayBalanceLabel(provider),
      click: () => sendRoute('models'),
    })),
    { type: 'separator' },
    {
      label: '刷新余额',
      click: () => {
        void refreshTrayBalance(true);
        sendRoute('models');
      },
    },
  ];
}

function openSession(sid) {
  showWindow();
  setTimeout(() => {
    try { mainWindow?.webContents.send('n0ts:open-session', String(sid || 'main')); } catch { /* ignore */ }
  }, 120);
}

function sendRoute(route) {
  showWindow();
  setTimeout(() => {
    try { mainWindow?.webContents.send('n0ts:navigate', String(route || 'assistant')); } catch { /* ignore */ }
  }, 120);
}

async function toggleTrayNotify(item) {
  const enabled = Boolean(item.checked);
  try {
    await trayFetch('/api/config', { method: 'PUT', body: { ui: { notify: enabled } } });
    trayData.config = { ...(trayData.config || {}), ui: { ...(trayData.config?.ui || {}), notify: enabled } };
    mainWindow?.webContents.send('n0ts:notify-changed', enabled);
  } catch (err) {
    showNotification({ title: '通知设置保存失败', body: String(err?.message || err), tag: 'notify-toggle-error' });
  }
}

function buildTrayMenu() {
  const sessions = trayData.sessions || [];
  const active = sessions.filter((session) => ['running', 'waiting'].includes(session.status)).length;
  const review = sessions.filter((session) => session.status === 'review').length;
  const priority = { running: 0, waiting: 1, review: 2, blocked: 3, done: 4 };
  const recent = [...sessions]
    .filter((session) => priority[session.status] !== undefined)
    .sort((left, right) => (priority[left.status] - priority[right.status])
      || String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
    .slice(0, 6);
  return Menu.buildFromTemplate([
    { label: '坚果助手', enabled: false },
    {
      label: active || review ? `${active} 个进行中 · ${review} 个待验收` : '空闲',
      enabled: false,
    },
    { type: 'separator' },
    { label: '打开主窗口', click: () => showWindow() },
    { label: '打开办公室', click: () => sendRoute('console') },
    ...(recent.length
      ? [{
        label: '最近任务',
        submenu: recent.map((session) => ({
          label: `${trayStatusIcon(session.status)} ${String(session.title || '未命名任务').slice(0, 28)}`,
          click: () => openSession(session.id),
        })),
      }]
      : []),
    { type: 'separator' },
    { label: '服务额度', submenu: trayBalanceItems() },
    {
      label: '系统通知',
      type: 'checkbox',
      checked: trayData.config?.ui?.notify !== false,
      click: (item) => { void toggleTrayNotify(item); },
    },
    {
      label: '开机自动启动',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked });
      },
    },
    { type: 'separator' },
    { label: '在浏览器中打开', click: () => shell.openExternal(`http://127.0.0.1:${coreInfo?.port}/`) },
    { label: '打开数据目录', click: () => shell.openPath(APP_HOME) },
    { label: '检查更新', click: () => { void updater?.check?.().catch(() => {}); } },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ]);
}

function createTray() {
  const trayIcon = iconPath(32);
  tray = new Tray(trayIcon ? nativeImage.createFromPath(trayIcon) : nativeImage.createEmpty());
  tray.setToolTip('NutBot · 坚果助手');
  tray.on('click', () => showWindow());
  tray.on('right-click', () => {
    // 先弹已经缓存的内容，避免网络慢时右键要等几秒；随后后台刷新，下次就是最新的。
    tray.popUpContextMenu(buildTrayMenu());
    void refreshTrayData(true).catch(() => {});
  });
  void refreshTrayData(true).catch(() => {});
  void refreshTrayBalance(true).catch(() => {});
  // 客户端刚启动时服务器可能还没连上；失败后每 30 秒重试，不要等用户手动右键。
  trayDataTimer = setInterval(() => {
    void refreshTrayData(true).catch(() => {});
    void refreshTrayBalance().catch(() => {});
  }, 30 * 1000);
  trayDataTimer.unref?.();
  trayBalanceTimer = setInterval(() => { void refreshTrayBalance().catch(() => {}); }, 5 * 60 * 1000);
  trayBalanceTimer.unref?.();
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
    return app.getLoginItemSettings().openAtLogin;
  });
  ipcMain.handle('n0ts:get-auto-launch', () => app.getLoginItemSettings().openAtLogin);
  ipcMain.handle('n0ts:notify', (_event, payload) => showNotification(payload || {}));
  // 托盘诊断：界面和自动化测试都能确认右键菜单里到底有什么。
  ipcMain.handle('n0ts:tray-state', async () => {
    if (Date.now() - trayData.at > 8000) await refreshTrayData(true).catch(() => {});
    if (!trayData.balance) await refreshTrayBalance(true).catch(() => {});
    const menu = buildTrayMenu();
    const item = (node) => ({
      label: node.label || '',
      type: node.type || 'normal',
      enabled: node.enabled !== false,
      checked: node.checked === true,
      submenu: node.submenu ? node.submenu.items.map(item) : null,
    });
    return {
      sessions: trayData.sessions.map((session) => ({
        id: session.id,
        title: session.title,
        status: session.status,
      })),
      config: trayData.config?.ui || {},
      balance: (trayData.balance?.providers || []).map((provider) => ({
        id: provider.id,
        name: provider.name,
        kind: provider.kind,
        status: provider.status,
        balance: provider.balance,
        currency: provider.currency,
        windows: provider.windows,
      })),
      items: menu.items.map(item),
    };
  });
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
  const candidates = size === 32
    ? [join(ASSETS, 'tray@2x.png'), join(ASSETS, 'tray.png'), join(ASSETS, 'icon.png')]
    : [join(ASSETS, 'icon.png')];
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
