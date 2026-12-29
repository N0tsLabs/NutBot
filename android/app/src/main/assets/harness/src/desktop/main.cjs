/**
 * 桌面外壳（Electron 主进程，CommonJS）。
 *
 * 架构：主进程只做窗口/托盘/通知；Harness 内核跑在独立的 utilityProcess 里
 * （见 core-service.cjs）。这样内核长跑、界面可随时关闭重开，互不拖累
 * —— 也避免 Chromium 主线程和同步/任务执行抢事件循环。
 */
const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, screen, shell, utilityProcess, WebContentsView } = require('electron');

// 语音回复由事件触发，不是直接点击播放；放开自动播放限制，避免 TTS 被 Chromium 静音。
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { dirname, join, resolve } = require('node:path');
const { createUpdater } = require('./updater.cjs');
const { runtimeSource: builtinPickRuntime } = require('./builtin-pick.cjs');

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
const CONSOLE_FILE = join(APP_HOME, 'electron', 'console.json');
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
/** @type {BrowserWindow | null} 中控台窗口（独立于主窗口，可全屏覆盖指定显示器） */
let consoleWindow = null;
/** 中控台是否处于「用户打开着」的状态；最小化/失焦仍为 true，只有显式隐藏/关闭才置 false。 */
let consoleShown = false;
/** 中控台在场心跳定时器：让内核知道这个窗口还活着。 */
let consolePresenceTimer = null;
let tray = null;
/** @type {BrowserWindow | null} 自定义托盘面板 */
let trayWindow = null;
const { BUILTIN_STAGE_BOOTSTRAP } = require('./builtin-browser-overlay.cjs');

/** @type {WebContentsView | null} 内置浏览器；只在桌面版存在。 */
let builtinView = null;
let builtinBounds = null;
let builtinAttached = false;
let builtinPicking = false;
/** 内置浏览器是否已贴合到右侧边栏（未贴合时不弹出右下角浮窗） */
let builtinDocked = false;
let builtinDockWaiters = [];
/** 'observe'（默认只读观察，悬停可接管）| 'takeover'（用户主动接管） */
let builtinControlMode = 'observe';
let builtinCursorPos = { x: 180, y: 140 };
let coreProcess = null;
let coreInfo = null;
/** @type {any} */
let logger = console;
let quitting = false;
let hideNotified = false;
let updater = null;

// preload 通过同步 IPC 取 UI token，不再把它塞进进程命令行（ps/任务管理器可见）。
ipcMain.on('n0ts:get-token', (event) => {
  event.returnValue = coreInfo?.token || '';
});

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

/** 开机自启只对打包版生效，并显式固定成当前 exe，避免把 electron.exe 写进注册表。 */
function applyAutoLaunch(enabled) {
  if (!app.isPackaged) return app.getLoginItemSettings().openAtLogin;
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled), path: process.execPath });
  return app.getLoginItemSettings().openAtLogin;
}

async function bootstrap() {
  ensureNotificationShortcut();
  // 开发模式（electron .）绝不能写注册表：否则开机启动的是没有 N0TS_HOME 的 electron.exe，
  // 数据目录变成仓库根目录，看起来就是「模型全空」。
  try {
    mkdirSync(join(APP_HOME, 'electron'), { recursive: true });
    const marker = join(APP_HOME, 'electron', 'auto-launch.initialized');
    if (app.isPackaged && !existsSync(marker)) {
      applyAutoLaunch(true);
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
  wireIpc();
  createTray();
  if (getConsoleSettings().openOnStart) {
    setTimeout(() => {
      if (!quitting) openConsoleWindow(false);
    }, 900).unref?.();
  }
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
    // 内核启动要连主握手、拉模型目录，慢的时候 20 秒都不够（原来 15 秒经常误报超时）。
    // 这里给到 90 秒：进程真挂了会立刻退出并报错，只是慢，不是死了。
    const timer = setTimeout(() => reject(new Error('内核启动超时（90 秒）')), 90_000);
    timer.unref?.();

    coreProcess.on('message', (message) => {
      if (message?.type === 'builtin-browser') {
        void handleBuiltinBrowserMessage(message);
        return;
      }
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
    // 外层主页面也去掉 Windows 原生标题栏，标题栏和最小化/最大化/关闭并入页面顶栏。
    // 保留系统缩放/投影与贴靠能力（thickFrame 默认开启），拖拽区用 CSS app-region 声明。
    frame: false,
    backgroundColor: '#0a0a0c',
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
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${coreInfo.port}/`).catch(() => {});
  // 本地内核启动可能比窗口慢（首次加载语音模型/记忆要十几秒）。
  // 加载失败时自动重试，避免主窗口停在 Chromium 的 Error 页。
  let mainLoadRetry = 0;
  mainWindow.webContents.on('did-fail-load', (_event, _code, _description, _url, isMainFrame) => {
    if (!isMainFrame || !mainWindow || mainWindow.isDestroyed()) return;
    if (mainLoadRetry >= 90) return;
    mainLoadRetry += 1;
    setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.loadURL(`http://127.0.0.1:${coreInfo.port}/`).catch(() => {});
    }, 800);
  });
  mainWindow.webContents.on('did-finish-load', () => { mainLoadRetry = 0; });
  mainWindow.on('maximize', () => sendMainWindowState());
  mainWindow.on('unmaximize', () => sendMainWindowState());
  mainWindow.on('restore', () => sendMainWindowState());
  mainWindow.on('enter-full-screen', () => sendMainWindowState());
  mainWindow.on('leave-full-screen', () => sendMainWindowState());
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
  // 主窗口只承载本机 UI。任何外站导航都交给系统浏览器，避免把 preload 注入的
  // uiToken 暴露给第三方页面。
  const localOrigin = `http://127.0.0.1:${coreInfo.port}`;
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (String(url).startsWith(`${localOrigin}/`)) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });
  if (isDev && process.env.N0TS_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
}

/* --------------------------- 内置浏览器（桌面版） --------------------------- */

function builtinSend(type, payload = {}) {
  try {
    mainWindow?.webContents.send('n0ts:builtin-browser', { type, ...payload });
  } catch {
    /* 窗口可能正在关闭 */
  }
}

function clampBuiltinBounds(bounds) {
  if (!mainWindow) return null;
  const [width, height] = mainWindow.getContentSize();
  const preferred = bounds || builtinBounds || {
    x: width - 492,
    y: height - 420,
    width: 480,
    height: 380,
  };
  const w = Math.max(240, Math.min(Number(preferred.width) || 480, Math.max(240, width - 24)));
  const h = Math.max(180, Math.min(Number(preferred.height) || 380, Math.max(180, height - 24)));
  const x = Math.max(0, Math.min(Number(preferred.x) || 0, Math.max(0, width - w)));
  const y = Math.max(0, Math.min(Number(preferred.y) || 0, Math.max(0, height - h)));
  return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
}

function ensureBuiltinView() {
  if (!mainWindow) return null;
  if (builtinView && !builtinView.webContents.isDestroyed()) return builtinView;
  builtinView = new WebContentsView({
    webPreferences: {
      // 和主 UI 隔离：内置浏览器默认没有用户的 Cookie，避免把登录态暴露给任意网页。
      partition: 'persist:n0ts-builtin-browser',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  builtinView.setBackgroundColor('#ffffff');
  const wc = builtinView.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) wc.loadURL(url).catch(() => {});
    return { action: 'deny' };
  });
  wc.on('page-title-updated', () => builtinSend('updated', { title: wc.getTitle(), url: wc.getURL() }));
  wc.on('did-navigate', (_event, url) => builtinSend('updated', { title: wc.getTitle(), url }));
  wc.on('did-start-loading', () => builtinSend('loading', { loading: true }));
  wc.on('did-stop-loading', () => {
    builtinSend('loading', { loading: false, title: wc.getTitle(), url: wc.getURL() });
    void syncBuiltinStage(wc);
  });
  wc.on('dom-ready', () => { void syncBuiltinStage(wc); });
  wc.on('did-navigate-in-page', () => { void syncBuiltinStage(wc); });
  wc.on('console-message', (_event, _level, message) => {
    const msg = String(message || '');
    if (msg === '__N0TS_BROWSER_CTRL__:takeover') void setBuiltinControlMode('takeover');
    else if (msg === '__N0TS_BROWSER_CTRL__:observe') void setBuiltinControlMode('observe');
  });
  wc.on('did-fail-load', (_event, code, description, validatedURL) => {
    if (code !== -3) builtinSend('error', { error: `${description || '加载失败'} (${code})`, url: validatedURL });
  });
  if (!builtinAttached) {
    mainWindow.contentView.addChildView(builtinView);
    builtinAttached = true;
  }
  builtinView.setVisible(false);
  return builtinView;
}

async function execJsTimeout(wc, code, timeoutMs = 10_000) {
  if (!wc || wc.isDestroyed()) throw new Error('内置浏览器已关闭');
  let timer = null;
  try {
    return await Promise.race([
      wc.executeJavaScript(code, true),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('页面脚本执行超时')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function syncBuiltinStage(wc, opts = {}) {
  if (!wc || wc.isDestroyed()) return false;
  const url = String(wc.getURL() || '');
  if (!url || url === 'about:blank') return false;
  try {
    await execJsTimeout(wc, BUILTIN_STAGE_BOOTSTRAP, 4000);
    await execJsTimeout(wc, `(() => {
      const s = window.__n0tsAiStage;
      if (!s) return;
      s.setMode(${JSON.stringify(builtinControlMode)});
      s.setPosition(${Number(builtinCursorPos.x) || 180}, ${Number(builtinCursorPos.y) || 140});
      ${opts.label ? `s.setLabel(${JSON.stringify(String(opts.label))}); s.bumpActive(3500);` : ''}
    })()`, 3000);
    return true;
  } catch {
    return false;
  }
}

async function setBuiltinControlMode(mode) {
  builtinControlMode = mode === 'takeover' ? 'takeover' : 'observe';
  const wc = builtinView?.webContents;
  if (wc && !wc.isDestroyed()) {
    await syncBuiltinStage(wc);
  }
  builtinSend('mode', { mode: builtinControlMode });
  return { ok: true, controlMode: builtinControlMode };
}

function resolveBuiltinDockWaiters() {
  const waiters = builtinDockWaiters.splice(0);
  for (const fn of waiters) {
    try { fn(); } catch {}
  }
}

function waitForBuiltinDock(timeoutMs = 550) {
  if (builtinDocked) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => {
      builtinDockWaiters = builtinDockWaiters.filter((fn) => fn !== onDock);
      done(false);
    }, timeoutMs);
    const onDock = () => done(true);
    builtinDockWaiters.push(onDock);
  });
}

function builtinStatus() {
  const view = builtinView;
  if (!view || view.webContents.isDestroyed()) {
    return {
      ok: true,
      available: true,
      visible: false,
      url: '',
      title: '',
      canGoBack: false,
      canGoForward: false,
      controlMode: builtinControlMode,
    };
  }
  const wc = view.webContents;
  const history = wc.navigationHistory;
  return {
    ok: true,
    available: true,
    visible: Boolean(view.getVisible?.()),
    url: wc.getURL(),
    title: wc.getTitle(),
    loading: wc.isLoading(),
    canGoBack: Boolean(history?.canGoBack?.() ?? wc.canGoBack?.()),
    canGoForward: Boolean(history?.canGoForward?.() ?? wc.canGoForward?.()),
    controlMode: builtinControlMode,
  };
}

/** 取消正在等待用户点选的设计模式；页面脚本会 resolve 成 cancelled。 */
async function cancelBuiltinPick() {
  // 没有在点选时不要碰 executeJavaScript：空白 WebContentsView 上它可能永远不返回，
  // 会把后面的 navigate 一起卡死。
  if (!builtinPicking) return;
  const wc = builtinView?.webContents;
  if (!wc || wc.isDestroyed()) return;
  try {
    await Promise.race([
      wc.executeJavaScript(
        'window.__n0tsPicker && window.__n0tsPicker.cancel && window.__n0tsPicker.cancel()',
        true,
      ),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch {
    /* 页面已经跳走或销毁 */
  }
}

/** 按元素 rect 裁剪截图；CDP 比 capturePage 在隐藏/未合成窗口里更稳。 */
async function builtinClipScreenshot(rect, viewport) {
  const view = builtinView;
  if (!view || view.webContents.isDestroyed()) return '';
  const wc = view.webContents;
  const vw = Number(viewport?.width) || 0;
  const vh = Number(viewport?.height) || 0;
  let x = Math.max(0, Number(rect?.x) || 0);
  let y = Math.max(0, Number(rect?.y) || 0);
  let width = Math.max(1, Number(rect?.width) || 1);
  let height = Math.max(1, Number(rect?.height) || 1);
  if (vw > 0) {
    x = Math.min(x, vw - 1);
    width = Math.min(width, vw - x);
  }
  if (vh > 0) {
    y = Math.min(y, vh - 1);
    height = Math.min(height, vh - y);
  }
  const clip = { x, y, width, height, scale: 1 };
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
    const shot = await wc.debugger.sendCommand('Page.captureScreenshot', { format: 'png', clip });
    return String(shot?.data || '');
  } catch {
    try {
      const image = await wc.capturePage({ x, y, width, height });
      return image.toPNG().toString('base64');
    } catch {
      return '';
    }
  }
}

function showBuiltinView(bounds, notify = true) {
  if (!mainWindow) return builtinStatus();
  const view = ensureBuiltinView();
  if (!view) return builtinStatus();
  if (!notify && bounds) {
    // 渲染层侧边栏汇报的真实位置：贴合显示
    builtinBounds = clampBuiltinBounds(bounds);
    builtinDocked = true;
    view.setBounds(builtinBounds);
    view.setVisible(true);
    resolveBuiltinDockWaiters();
    return builtinStatus();
  }
  if (bounds) {
    builtinBounds = clampBuiltinBounds(bounds);
    view.setBounds(builtinBounds);
    view.setVisible(true);
  } else if (builtinDocked && builtinBounds) {
    view.setBounds(builtinBounds);
    view.setVisible(true);
  }
  // 通知渲染层自动滑出右侧浏览器边栏（未贴合前不强行在右下角弹浮窗）
  if (notify) builtinSend('open', { ...builtinStatus(), bounds: builtinBounds });
  return builtinStatus();
}

function hideBuiltinView() {
  void cancelBuiltinPick();
  builtinDocked = false;
  try {
    builtinView?.setVisible(false);
  } catch {
    /* ignore */
  }
  builtinSend('close', {});
  return builtinStatus();
}

function destroyBuiltinView() {
  void cancelBuiltinPick();
  builtinDocked = false;
  try {
    builtinView?.setVisible(false);
    if (builtinView && builtinAttached) mainWindow?.contentView.removeChildView(builtinView);
    builtinView?.webContents.close();
  } catch {
    /* ignore */
  }
  builtinView = null;
  builtinAttached = false;
  builtinBounds = null;
}

const BUILTIN_SNAPSHOT_SCRIPT = `(() => {
  const nodes = [...document.querySelectorAll('a,button,input,textarea,select,[role="button"],[contenteditable="true"]')].slice(0, 120);
  nodes.forEach((el, index) => el.setAttribute('data-n0ts-ref', 'e' + (index + 1)));
  return {
    title: document.title,
    url: location.href,
    text: (document.body?.innerText || '').slice(0, 6000),
    elements: nodes.slice(0, 80).map((el, index) => ({
      ref: 'e' + (index + 1),
      tag: el.tagName.toLowerCase(),
      text: String(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 120),
      type: el.getAttribute('type') || '',
      href: el.href || '',
    })),
  };
})()`;

async function builtinAction(action, args = {}) {
  const view = ensureBuiltinView();
  if (!view) throw new Error('内置浏览器只能在桌面版使用');
  const wc = view.webContents;
  const act = String(action || '').toLowerCase();

  if (act === 'status') return builtinStatus();
  if (act === 'close' || act === 'hide') return hideBuiltinView();
  if (act === 'pickcancel') {
    await cancelBuiltinPick();
    return { ok: true, cancelled: true };
  }

  showBuiltinView(args?.bounds, true);
  if (!args?.bounds && !builtinDocked) {
    // 等待右侧边栏自动滑出并贴合 bounds，避免闪现右下角浮窗
    await waitForBuiltinDock(520);
  }

  if (act === 'navigate') {
    await cancelBuiltinPick();
    const url = String(args?.url || '').trim();
    if (!/^(https?:|about:blank)/i.test(url)) throw new Error('只支持 http/https 网址');
    builtinSend('ai-action', { action: 'navigate', label: `正在打开 ${url}`, url });
    await Promise.race([
      wc.loadURL(url),
      new Promise((_, reject) => setTimeout(() => reject(new Error('页面加载超时')), 30_000)),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 250));
    await syncBuiltinStage(wc, { label: '页面已加载' });
    builtinSend('ai-action', { action: 'idle', label: '', url: wc.getURL() });
    return builtinStatus();
  }
  if (act === 'pick') {
    if (builtinPicking) return { ok: true, picking: true };
    builtinPicking = true;
    const prevMode = builtinControlMode;
    try {
      // 拾取元素时临时放行鼠标交互
      await wc.executeJavaScript('window.__n0tsAiStage && window.__n0tsAiStage.setMode("takeover")', true).catch(() => {});
      const picked = await wc.executeJavaScript(
        `(() => { const api = ${builtinPickRuntime}; return api.builtinPickInPage(); })()`,
        true,
      );
      if (!picked || picked.cancelled) return { ok: true, cancelled: true };
      const data = await builtinClipScreenshot(picked.element?.rect, picked.element?.page?.viewport);
      return {
        ok: true,
        element: picked.element,
        dataUrl: data ? `data:image/png;base64,${data}` : '',
      };
    } finally {
      builtinPicking = false;
      await wc.executeJavaScript(`window.__n0tsAiStage && window.__n0tsAiStage.setMode(${JSON.stringify(prevMode)})`, true).catch(() => {});
    }
  }
  if (act === 'inspect') {
    const selector = String(args?.selector || args?.ref || '').trim();
    if (!selector) throw new Error('inspect 需要 selector');
    const described = await wc.executeJavaScript(
      `(() => { const api = ${builtinPickRuntime}; return api.builtinDescribeInPage(${JSON.stringify(selector)}); })()`,
      true,
    );
    if (!described?.ok) throw new Error(described?.error || '找不到元素');
    const data = await builtinClipScreenshot(described.element?.rect, described.element?.page?.viewport);
    return {
      ok: true,
      element: described.element,
      dataUrl: data ? `data:image/png;base64,${data}` : '',
    };
  }
  if (act === 'snapshot') {
    const curUrl = String(wc.getURL() || '');
    if (!curUrl || curUrl === 'about:blank') {
      builtinSend('ai-action', { action: 'idle', label: '' });
      return {
        ok: false,
        title: '',
        url: '',
        text: '',
        elements: [],
        error: '内置浏览器当前为空白页，请先用 mode="builtin" 调用 navigate 打开目标网址。',
      };
    }
    builtinSend('ai-action', { action: 'snapshot', label: 'AI 正在阅读页面内容…' });
    try {
      await syncBuiltinStage(wc);
      await execJsTimeout(
        wc,
        'window.__n0tsAiStage && window.__n0tsAiStage.scanPage("AI 正在阅读页面…")',
        2500,
      ).catch(() => {});
      return await execJsTimeout(wc, BUILTIN_SNAPSHOT_SCRIPT, 10_000);
    } finally {
      builtinSend('ai-action', { action: 'idle', label: '' });
    }
  }
  if (act === 'screenshot') {
    const curUrl = String(wc.getURL() || '');
    if (!curUrl || curUrl === 'about:blank') {
      builtinSend('ai-action', { action: 'idle', label: '' });
      return {
        ...builtinStatus(),
        ok: false,
        dataUrl: '',
        error: '内置浏览器当前为空白页，请先用 mode="builtin" 调用 navigate 打开目标网址。',
      };
    }
    builtinSend('ai-action', { action: 'screenshot', label: 'AI 正在截取页面…' });
    try {
      await syncBuiltinStage(wc, { label: 'AI 正在截取页面…' });
      // WebContentsView 在窗口被遮挡/未合成时 capturePage 会报 display surface 不可用；
      // CDP 的 Page.captureScreenshot 更稳定，同时加 10 秒超时兜底防止卡死。
      let data = '';
      try {
        if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
        const shot = await Promise.race([
          wc.debugger.sendCommand('Page.captureScreenshot', { format: 'png' }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('截屏超时')), 10_000)),
        ]);
        data = String(shot?.data || '');
      } catch {
        const image = await Promise.race([
          wc.capturePage(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('截屏超时')), 8_000)),
        ]);
        data = image.toPNG().toString('base64');
      }
      return {
        ...builtinStatus(),
        dataUrl: data ? `data:image/png;base64,${data}` : '',
      };
    } finally {
      builtinSend('ai-action', { action: 'idle', label: '' });
    }
  }
  if (act === 'back') {
    const history = wc.navigationHistory;
    if (history?.canGoBack?.() ?? wc.canGoBack?.()) {
      if (history?.goBack) history.goBack(); else wc.goBack();
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return builtinStatus();
  }
  if (act === 'forward') {
    const history = wc.navigationHistory;
    if (history?.canGoForward?.() ?? wc.canGoForward?.()) {
      if (history?.goForward) history.goForward(); else wc.goForward();
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return builtinStatus();
  }
  if (act === 'reload') {
    wc.reload();
    await new Promise((resolve) => setTimeout(resolve, 500));
    return builtinStatus();
  }
  if (act === 'click' || act === 'fill') {
    const curUrl = String(wc.getURL() || '');
    if (!curUrl || curUrl === 'about:blank') {
      return { ok: false, error: '内置浏览器当前为空白页，请先调用 navigate 打开目标网址。', ...builtinStatus() };
    }
    const ref = String(args?.ref || '').replace(/["\\]/g, '');
    const selector = ref ? `[data-n0ts-ref="${ref}"]` : String(args?.selector || '');
    if (!selector) throw new Error('click/fill 需要 ref 或 selector');
    const value = String(args?.value ?? '');
    await syncBuiltinStage(wc);
    builtinSend('ai-action', {
      action: act,
      label: act === 'click' ? 'AI 正在点击元素…' : `AI 正在输入「${value.slice(0, 18)}」…`,
    });
    let result;
    try {
      result = await execJsTimeout(wc, `(async () => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return { ok: false, error: '找不到元素' };
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      await new Promise((r) => setTimeout(r, 240));
      const rect = el.getBoundingClientRect();
      const cx = rect.left + Math.max(4, Math.min(rect.width - 4, rect.width * 0.5));
      const cy = rect.top + Math.max(4, Math.min(rect.height - 4, rect.height * 0.5));
      const stage = window.__n0tsAiStage;
      const hintText = String(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.tagName).trim().slice(0, 16);
      if (stage) {
        stage.highlightRect(rect, 1100);
        await stage.moveTo(cx, cy, ${act === 'click'
          ? "`点击「${hintText || '元素'}」`"
          : "`输入「${String(value).slice(0, 14)}」`"}, 380);
        stage.clickRipple(cx, cy);
        await new Promise((r) => setTimeout(r, 160));
      }
      ${act === 'click'
        ? `el.click();
      return { ok: true, tag: el.tagName.toLowerCase(), text: String(el.innerText || el.value || '').slice(0, 120), cursor: { x: cx, y: cy } };`
        : `el.focus?.();
      const targetVal = ${JSON.stringify(value)};
      const setVal = (v) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter && el instanceof HTMLInputElement) setter.call(el, v);
        else if (setter && el instanceof HTMLTextAreaElement) setter.call(el, v);
        else if (el.isContentEditable) el.textContent = v;
        else el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const step = Math.max(1, Math.ceil(targetVal.length / 18));
      for (let i = step; i < targetVal.length; i += step) {
        setVal(targetVal.slice(0, i));
        await new Promise((r) => setTimeout(r, 26));
      }
      setVal(targetVal);
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, tag: el.tagName.toLowerCase(), value: String(el.value ?? el.textContent ?? '').slice(0, 120), cursor: { x: cx, y: cy } };`}
    })()`, 12_000);
    } finally {
      builtinSend('ai-action', { action: 'idle', label: '' });
    }
    if (result?.cursor) builtinCursorPos = result.cursor;
    return { ...result, ...builtinStatus() };
  }
  throw new Error(`不支持的浏览器动作：${action}`);
}

async function handleBuiltinBrowserMessage(message) {
  try {
    const result = await builtinAction(message.action, message.args || {});
    coreProcess?.postMessage({ type: 'builtin-browser-result', id: message.id, ok: true, result });
  } catch (error) {
    coreProcess?.postMessage({ type: 'builtin-browser-result', id: message.id, ok: false, error: error?.message || String(error) });
  }
}

ipcMain.handle('n0ts:builtin-browser:show', (_event, bounds) => showBuiltinView(bounds, false));
ipcMain.handle('n0ts:builtin-browser:hide', () => hideBuiltinView());
ipcMain.handle('n0ts:builtin-browser:status', () => builtinStatus());
ipcMain.handle('n0ts:builtin-browser:set-mode', (_event, mode) => setBuiltinControlMode(mode));
ipcMain.handle('n0ts:builtin-browser:action', async (_event, action, args) => builtinAction(action, args));
ipcMain.handle('n0ts:builtin-browser:close', () => {
  destroyBuiltinView();
  builtinSend('close', {});
  return { ok: true };
});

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
    const order = ['rolling', 'weekly', 'monthly'];
    const window = order
      .map((id) => (provider.windows || []).find((item) => item.id === id))
      .find(Boolean) || (provider.windows || [])[0];
    return window
      ? `${provider.name} · ${window.label || window.id} ${window.remainingPercent}%`
      : `${provider.name} · 查看后台`;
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

/** 托盘面板要用的轻量数据。 */
function trayStatePayload() {
  return {
    name: '坚果助手',
    deviceName: coreInfo?.deviceName || '',
    sessions: (trayData.sessions || []).map((session) => ({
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
      available: provider.available,
      balance: provider.balance,
      currency: provider.currency,
      modelCount: provider.modelCount,
      isDefault: provider.isDefault,
      windows: provider.windows,
    })),
    balanceLoading: trayData.balanceLoading,
    updatedAt: trayData.balance?.updatedAt || '',
  };
}

async function handleTrayAction(action, payload) {
  const act = String(action || '');
  if (act === 'open-main') {
    showWindow();
    trayWindow?.hide();
    return true;
  }
  if (act === 'open-console') {
    openConsoleWindow(true);
    trayWindow?.hide();
    return true;
  }
  if (act === 'open-models' || act === 'open-settings') {
    sendRoute(act.slice(5));
    trayWindow?.hide();
    return true;
  }
  if (act === 'close') {
    trayWindow?.hide();
    return true;
  }
  if (act === 'resize') {
    const height = Math.max(280, Math.min(620, Math.round(Number(payload?.height) || 0)));
    if (height && trayWindow && !trayWindow.isDestroyed()) {
      const [width, current] = trayWindow.getSize();
      if (Math.abs(current - height) > 2) {
        trayWindow.setSize(width, height, false);
        positionTrayWindow();
      }
    }
    return true;
  }
  if (act === 'refresh-balance') {
    await refreshTrayBalance(true).catch(() => {});
    return trayStatePayload();
  }
  if (act === 'toggle-notify') {
    const enabled = Boolean(payload?.enabled);
    try {
      await trayFetch('/api/config', { method: 'PUT', body: { ui: { notify: enabled } } });
      trayData.config = { ...(trayData.config || {}), ui: { ...(trayData.config?.ui || {}), notify: enabled } };
      mainWindow?.webContents.send('n0ts:notify-changed', enabled);
    } catch (err) {
      showNotification({ title: '通知设置保存失败', body: String(err?.message || err), tag: 'notify-toggle-error' });
    }
    return trayStatePayload();
  }
  if (act === 'quit') {
    quitting = true;
    app.quit();
    return true;
  }
  return false;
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
    { label: '打开中控台', click: () => openConsoleWindow(true) },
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
        applyAutoLaunch(item.checked);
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

function createTrayWindow() {
  if (trayWindow && !trayWindow.isDestroyed()) return trayWindow;
  if (!coreInfo?.port) return null;
  trayWindow = new BrowserWindow({
    width: 372,
    height: 520,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: true,
    resizable: true,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  trayWindow.loadURL(`http://127.0.0.1:${coreInfo.port}/tray.html?v=${Date.now()}`);
  trayWindow.on('blur', () => {
    if (!trayWindow?.webContents.isDevToolsOpened()) trayWindow?.hide();
  });
  trayWindow.on('closed', () => { trayWindow = null; });
  trayWindow.webContents.on('did-finish-load', () => {
    trayWindow?.webContents.send('n0ts:tray-refresh');
  });
  return trayWindow;
}

function positionTrayWindow() {
  if (!trayWindow || !tray) return;
  const bounds = tray.getBounds();
  const hasBounds = bounds.width > 0 && bounds.height > 0;
  const display = hasBounds
    ? screen.getDisplayNearestPoint({
      x: Math.round(bounds.x + bounds.width / 2),
      y: Math.round(bounds.y + bounds.height / 2),
    })
    : screen.getPrimaryDisplay();
  const area = display.workArea;
  const anchor = hasBounds
    ? bounds
    : { x: area.x + area.width - 24, y: area.y + area.height - 24, width: 0, height: 0 };
  const size = trayWindow.getBounds();
  const above = anchor.y > area.y + area.height / 2;
  let x = Math.round(anchor.x + anchor.width / 2 - size.width / 2);
  let y = above
    ? Math.round(anchor.y - size.height - 8)
    : Math.round(anchor.y + anchor.height + 8);
  x = Math.max(area.x + 8, Math.min(x, area.x + area.width - size.width - 8));
  y = Math.max(area.y + 8, Math.min(y, area.y + area.height - size.height - 8));
  trayWindow.setPosition(x, y, false);
}

function toggleTrayWindow() {
  const win = createTrayWindow();
  if (!win) return;
  if (win.isVisible()) {
    win.hide();
    return;
  }
  positionTrayWindow();
  win.show();
  win.focus();
  win.webContents.send('n0ts:tray-refresh');
  void refreshTrayData(true).catch(() => {});
  void refreshTrayBalance().catch(() => {});
}

function createTray() {
  const trayIcon = iconPath(32);
  tray = new Tray(trayIcon ? nativeImage.createFromPath(trayIcon) : nativeImage.createEmpty());
  tray.setToolTip('NutBot · 坚果助手');
  tray.on('click', () => showWindow());
  tray.on('right-click', () => {
    // 右键打开自定义 HTML 面板；先显示缓存，后台再刷新。
    toggleTrayWindow();
  });
  // 提前把面板加载好，第一次右键不用等页面启动。
  createTrayWindow();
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

/* ------------------------- 主窗口一体化标题栏控制 ------------------------- */

function mainWindowStateSnapshot() {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  return {
    maximized: Boolean(win?.isMaximized()),
    fullscreen: Boolean(win?.isFullScreen()),
    minimized: Boolean(win?.isMinimized()),
  };
}

function sendMainWindowState() {
  try {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('n0ts:window-state', mainWindowStateSnapshot());
    }
  } catch {
    /* 页面正在加载时等它主动查询即可 */
  }
}

function controlMainWindow(action) {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return mainWindowStateSnapshot();
  if (action === 'minimize') win.minimize();
  else if (action === 'maximize') win.maximize();
  else if (action === 'restore') win.unmaximize();
  else if (action === 'toggle-maximize') {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  } else if (action === 'close') win.close();
  sendMainWindowState();
  return mainWindowStateSnapshot();
}

/* --------------------------- 中控台（独立窗口） --------------------------- */

const CONSOLE_DEFAULTS = {
  displayId: '',
  fullscreen: true,
  alwaysOnTop: false,
  openOnStart: false,
  bounds: null,
};
let consoleSettings = null;
let consoleBoundsTimer = null;

function readConsoleSettings() {
  try {
    if (!existsSync(CONSOLE_FILE)) return { ...CONSOLE_DEFAULTS };
    const parsed = JSON.parse(readFileSync(CONSOLE_FILE, 'utf8'));
    return {
      ...CONSOLE_DEFAULTS,
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      displayId: String(parsed?.displayId || ''),
      fullscreen: parsed?.fullscreen !== false,
      alwaysOnTop: parsed?.alwaysOnTop === true,
      openOnStart: parsed?.openOnStart === true,
      bounds: parsed?.bounds && typeof parsed.bounds === 'object' ? parsed.bounds : null,
    };
  } catch {
    return { ...CONSOLE_DEFAULTS };
  }
}

function getConsoleSettings() {
  if (!consoleSettings) consoleSettings = readConsoleSettings();
  return consoleSettings;
}

function saveConsoleSettings() {
  try {
    mkdirSync(dirname(CONSOLE_FILE), { recursive: true });
    writeFileSync(CONSOLE_FILE, JSON.stringify(getConsoleSettings(), null, 2));
  } catch {
    /* 配置写不进去时仍允许本次使用 */
  }
}

function consoleDisplays() {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((display, index) => ({
    id: String(display.id),
    index: index + 1,
    label: display.label || `显示器 ${index + 1}`,
    primary: display.id === primaryId,
    width: display.bounds.width,
    height: display.bounds.height,
    scaleFactor: display.scaleFactor,
    bounds: display.bounds,
    workArea: display.workArea,
  }));
}

function consoleDisplayById(id) {
  const all = screen.getAllDisplays();
  return all.find((display) => String(display.id) === String(id || '')) || screen.getPrimaryDisplay();
}

function consoleTargetBounds(display, fullscreen) {
  if (fullscreen) return { ...display.bounds };
  const area = display.workArea;
  const width = Math.max(600, Math.min(1440, area.width - 64));
  const height = Math.max(480, Math.min(920, area.height - 64));
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
  };
}

function consoleState() {
  const settings = getConsoleSettings();
  const win = consoleWindow && !consoleWindow.isDestroyed() ? consoleWindow : null;
  return {
    ok: true,
    platform: process.platform,
    displays: consoleDisplays(),
    settings: {
      displayId: String(settings.displayId || ''),
      fullscreen: settings.fullscreen !== false,
      alwaysOnTop: settings.alwaysOnTop === true,
      openOnStart: settings.openOnStart === true,
      autostart: app.getLoginItemSettings().openAtLogin,
    },
    open: Boolean(win && win.isVisible()),
    fullscreen: win ? win.isFullScreen() : settings.fullscreen !== false,
    alwaysOnTop: win ? win.isAlwaysOnTop() : settings.alwaysOnTop === true,
    bounds: win ? win.getBounds() : null,
  };
}

function scheduleSaveConsoleBounds(win) {
  if (!win || win.isDestroyed() || win.isFullScreen()) return;
  clearTimeout(consoleBoundsTimer);
  consoleBoundsTimer = setTimeout(() => {
    consoleBoundsTimer = null;
    if (!win || win.isDestroyed() || win.isFullScreen()) return;
    getConsoleSettings().bounds = { ...win.getBounds() };
    saveConsoleSettings();
  }, 450);
  consoleBoundsTimer.unref?.();
}

function notifyConsolePresence(open, focused = false) {
  try {
    // 桌面主进程是中控台在场状态的唯一心跳源，走 utilityProcess 直连内核。
    // 注意定时器绝不能 unref，否则只在打开瞬间报一次在场，租约过期后内核会误释放麦克风。
    coreProcess?.postMessage({
      type: 'console-presence',
      open: Boolean(open),
      focused: Boolean(focused),
      clientId: 'desktop',
    });
  } catch {
    /* 内核可能还没起来；下一轮心跳会重试 */
  }
}

/**
 * 在场心跳：服务端靠心跳判断中控台是不是还在。
 * 窗口被关掉、崩溃、进程被杀时没有人会来「报我关了」，
 * 只能由服务端在心跳超时后自己判定离场、释放麦克风。
 */
function startConsolePresenceHeartbeat() {
  if (consolePresenceTimer) return;
  consolePresenceTimer = setInterval(() => {
    const win = consoleWindow;
    if (!win || win.isDestroyed() || !consoleShown) {
      notifyConsolePresence(false, false);
      return;
    }
    notifyConsolePresence(true, win.isFocused());
  }, 3000);
  // 不能 unref：Electron 主进程停在这个定时器上时也必须持续续租，
  // 否则只在 show/打开那一刻报一次在场，约 75 秒后内核就误判离场并重启语音。
}

function createConsoleWindow(focus = true) {
  if (consoleWindow && !consoleWindow.isDestroyed()) return consoleWindow;
  const settings = getConsoleSettings();
  const display = consoleDisplayById(settings.displayId);
  const target = settings.bounds && !settings.fullscreen
    ? { ...settings.bounds }
    : consoleTargetBounds(display, settings.fullscreen);
  const win = new BrowserWindow({
    x: target.x,
    y: target.y,
    width: target.width,
    height: target.height,
    frame: false,
    show: false,
    backgroundColor: '#0a0a0c',
    title: '坚果助手 · 中控台',
    icon: iconPath(),
    autoHideMenuBar: true,
    fullscreenable: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  consoleWindow = win;
  startConsolePresenceHeartbeat();
  win.setAlwaysOnTop(settings.alwaysOnTop === true);
  const localOrigin = `http://127.0.0.1:${coreInfo.port}`;
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (String(url).startsWith(`${localOrigin}/`)) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });
  win.loadURL(`${localOrigin}/command-deck.html`);
  win.once('ready-to-show', () => {
    const current = getConsoleSettings();
    const activeDisplay = consoleDisplayById(current.displayId);
    if (current.fullscreen) {
      win.setBounds({ ...activeDisplay.bounds });
      win.setFullScreen(true);
    } else {
      win.setBounds(consoleTargetBounds(activeDisplay, false));
    }
    if (focus) {
      win.show();
      win.focus();
    } else {
      win.showInactive();
    }
  });
  win.on('focus', () => { if (consoleShown) notifyConsolePresence(true, true); });
  win.on('blur', () => { if (consoleShown) notifyConsolePresence(true, false); });
  win.on('show', () => {
    consoleShown = true;
    notifyConsolePresence(true, win.isFocused());
  });
  win.on('hide', () => {
    consoleShown = false;
    notifyConsolePresence(false, false);
  });
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    consoleShown = false;
    win.hide();
    notifyConsolePresence(false, false);
  });
  win.on('closed', () => {
    if (consoleWindow === win) consoleWindow = null;
    consoleShown = false;
    if (consolePresenceTimer) {
      clearInterval(consolePresenceTimer);
      consolePresenceTimer = null;
    }
    notifyConsolePresence(false, false);
  });
  win.on('enter-full-screen', () => {
    getConsoleSettings().fullscreen = true;
    saveConsoleSettings();
  });
  win.on('leave-full-screen', () => {
    getConsoleSettings().fullscreen = false;
    saveConsoleSettings();
    scheduleSaveConsoleBounds(win);
  });
  win.on('moved', () => scheduleSaveConsoleBounds(win));
  win.on('resized', () => scheduleSaveConsoleBounds(win));
  if (isDev && process.env.N0TS_DEVTOOLS === '1') win.webContents.openDevTools({ mode: 'detach' });
  return win;
}

function openConsoleWindow(focus = true) {
  const settings = getConsoleSettings();
  const existing = consoleWindow && !consoleWindow.isDestroyed() ? consoleWindow : null;
  const win = existing || createConsoleWindow(focus);
  if (!win || win.isDestroyed()) return consoleState();
  // 新建窗口由 createConsoleWindow 的 ready-to-show 统一完成定位与首次显示；
  // 这里不能再提前 show，否则会在首帧加载前冒出白窗/重复开机动画。
  if (!existing) return consoleState();
  const display = consoleDisplayById(settings.displayId);
  win.setAlwaysOnTop(settings.alwaysOnTop === true);
  if (settings.fullscreen && !win.isFullScreen()) {
    win.setBounds({ ...display.bounds });
    win.setFullScreen(true);
  } else if (!settings.fullscreen && win.isFullScreen()) {
    win.setFullScreen(false);
    setTimeout(() => {
      if (win.isDestroyed()) return;
      win.setBounds(consoleTargetBounds(display, false));
    }, 180).unref?.();
  } else if (!settings.fullscreen) {
    win.setBounds(consoleTargetBounds(display, false));
  }
  if (win.isMinimized()) win.restore();
  // 隐藏后再次打开只复用已经加载好的渲染进程；绝不 reload，否则整个中控台会重播开机动画。
  // 前端资源和状态留在内存里，后台定时器也会继续更新数据。
  consoleShown = true;
  win.show();
  if (focus) win.focus();
  notifyConsolePresence(true, win.isFocused());
  return consoleState();
}

function closeConsoleWindow() {
  consoleShown = false;
  if (consoleWindow && !consoleWindow.isDestroyed()) consoleWindow.hide();
  notifyConsolePresence(false, false);
  return true;
}

function applyConsoleSettings(patch = {}) {
  const settings = getConsoleSettings();
  const beforeDisplay = String(settings.displayId || '');
  if (patch.displayId !== undefined) settings.displayId = String(patch.displayId || '');
  if (patch.fullscreen !== undefined) settings.fullscreen = Boolean(patch.fullscreen);
  if (patch.alwaysOnTop !== undefined) settings.alwaysOnTop = Boolean(patch.alwaysOnTop);
  if (patch.openOnStart !== undefined) settings.openOnStart = Boolean(patch.openOnStart);
  if (patch.autostart !== undefined) {
    try { applyAutoLaunch(Boolean(patch.autostart)); } catch { /* ignore */ }
  }
  saveConsoleSettings();

  const win = consoleWindow && !consoleWindow.isDestroyed() ? consoleWindow : null;
  if (win) {
    const display = consoleDisplayById(settings.displayId);
    win.setAlwaysOnTop(settings.alwaysOnTop === true);
    const displayChanged = String(settings.displayId || '') !== beforeDisplay;
    if (patch.fullscreen !== undefined || displayChanged) {
      const wantFullscreen = settings.fullscreen;
      if (win.isFullScreen()) {
        win.setFullScreen(false);
        setTimeout(() => {
          if (!win || win.isDestroyed()) return;
          win.setBounds(consoleTargetBounds(display, wantFullscreen));
          if (wantFullscreen) win.setFullScreen(true);
        }, 220).unref?.();
      } else {
        win.setBounds(consoleTargetBounds(display, wantFullscreen));
        if (wantFullscreen) win.setFullScreen(true);
      }
    } else if (!settings.fullscreen) {
      win.setBounds(consoleTargetBounds(display, false));
    }
  }
  return consoleState();
}

async function consoleBrowserFrame() {
  const view = builtinView;
  const status = builtinStatus();
  if (!view || view.webContents.isDestroyed()) return { ok: true, dataUrl: '', status };
  const wc = view.webContents;
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
    const shot = await wc.debugger.sendCommand('Page.captureScreenshot', { format: 'png' });
    if (shot?.data) return { ok: true, dataUrl: `data:image/png;base64,${shot.data}`, status };
  } catch {
    /* 未合成/隐藏窗口回退到 capturePage */
  }
  try {
    const image = await wc.capturePage();
    return { ok: true, dataUrl: image.toDataURL(), status };
  } catch {
    return { ok: true, dataUrl: '', status };
  }
}

function focusConsoleBrowser() {
  showWindow();
  const status = builtinStatus();
  if (builtinView && !builtinView.getVisible?.()) showBuiltinView();
  return status;
}

function wireIpc() {
  // 中控台渲染进程的 HTTP 心跳是续租主力；这里只回答它原生窗口此刻是否仍处于打开态。
  ipcMain.on('n0ts:console-window-presence', (event) => {
    const win = consoleWindow && !consoleWindow.isDestroyed() ? consoleWindow : null;
    event.returnValue = win && event.sender === win.webContents
      ? { open: consoleShown, focused: win.isFocused() }
      : null;
  });
  // 外层无边框窗口只能由主窗口自己调用这三个系统窗口动作；中控台/托盘页无权操主窗口。
  ipcMain.handle('n0ts:window-control', (event, action) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return null;
    if (!['minimize', 'maximize', 'restore', 'toggle-maximize', 'close'].includes(String(action))) return null;
    return controlMainWindow(String(action));
  });
  ipcMain.handle('n0ts:window-state', (event) => (
    mainWindow && event.sender === mainWindow.webContents ? mainWindowStateSnapshot() : null
  ));
  ipcMain.handle('n0ts:open-external', (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) return shell.openExternal(url);
    return false;
  });
  ipcMain.handle('n0ts:select-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
    return result.canceled ? '' : result.filePaths[0] || '';
  });
  ipcMain.handle('n0ts:set-auto-launch', (_event, enabled) => {
    return applyAutoLaunch(Boolean(enabled));
  });
  ipcMain.handle('n0ts:get-auto-launch', () => app.getLoginItemSettings().openAtLogin);
  ipcMain.handle('n0ts:notify', (_event, payload) => showNotification(payload || {}));
  ipcMain.handle('n0ts:set-theme-icon', (_event, payload) => {
    const dataUrl = String(payload?.dataUrl || '');
    if (!dataUrl.startsWith('data:image/png;base64,')) return false;
    try {
      const img = nativeImage.createFromDataURL(dataUrl);
      if (img.isEmpty()) return false;
      const winIcon = img.resize({ width: 128, height: 128 });
      const trayImg = img.resize({ width: 32, height: 32 });
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setIcon(winIcon);
      if (consoleWindow && !consoleWindow.isDestroyed()) consoleWindow.setIcon(winIcon);
      if (tray && !tray.isDestroyed()) tray.setImage(trayImg);
      return true;
    } catch {
      return false;
    }
  });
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
    return { ...trayStatePayload(), items: menu.items.map(item) };
  });
  ipcMain.handle('n0ts:tray-action', (_event, action, payload) => handleTrayAction(action, payload));
  const consoleSender = (event) => Boolean(
    consoleWindow
    && !consoleWindow.isDestroyed()
    && event.sender === consoleWindow.webContents,
  );
  ipcMain.handle('n0ts:console-open', (event) => {
    if (event.sender !== mainWindow?.webContents && !consoleSender(event)) return consoleState();
    return openConsoleWindow(true);
  });
  ipcMain.handle('n0ts:console-close', (event) => (consoleSender(event) ? closeConsoleWindow() : false));
  ipcMain.handle('n0ts:console-state', (event) => (
    consoleSender(event) || event.sender === mainWindow?.webContents ? consoleState() : null
  ));
  ipcMain.handle('n0ts:console-apply', (event, patch) => (
    consoleSender(event) ? applyConsoleSettings(patch || {}) : null
  ));
  ipcMain.handle('n0ts:console-browser-frame', (event) => (
    consoleSender(event) ? consoleBrowserFrame() : { ok: false, dataUrl: '', status: builtinStatus() }
  ));
  ipcMain.handle('n0ts:console-focus-browser', (event) => (
    consoleSender(event) ? focusConsoleBrowser() : builtinStatus()
  ));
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
  destroyBuiltinView();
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
