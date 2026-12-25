import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(join(root, relative), 'utf8');

test('Electron UI token 通过 IPC 交接，不进入进程 argv', () => {
  const main = read('src/desktop/main.cjs');
  const preload = read('src/desktop/preload.cjs');
  assert.doesNotMatch(main, /additionalArguments/);
  assert.doesNotMatch(main, /--n0ts-token=/);
  assert.doesNotMatch(preload, /--n0ts-token=/);
  assert.match(preload, /sendSync\(['"]n0ts:get-token['"]\)/);
  assert.match(main, /ipcMain\.on\(['"]n0ts:get-token['"]/);
});

test('Android 网络配置默认拒绝明文，只放行本机内核', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const config = read('android/app/src/main/res/xml/network_security_config.xml');
  assert.match(manifest, /android:networkSecurityConfig="@xml\/network_security_config"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(config, /<base-config cleartextTrafficPermitted="false">/);
  assert.match(config, /<domain includeSubdomains="false">127\.0\.0\.1<\/domain>/);
  assert.match(config, /<domain includeSubdomains="false">localhost<\/domain>/);
});

test('外层主窗口无边框一体化：自绘最小化/最大化/关闭，只允许主窗口自己调用', () => {
  const main = read('src/desktop/main.cjs');
  const preload = read('src/desktop/preload.cjs');
  const html = read('src/web/index.html');
  const css = read('src/web/style.css');
  const app = read('src/web/app.js');
  const boot = read('src/web/theme-boot.js');
  assert.match(main, /function createWindow\(\)[\s\S]*?new BrowserWindow\(\{[\s\S]*?minWidth:\s*960[\s\S]*?frame:\s*false,/);
  assert.match(preload, /windowControl:\s*\(action\) => ipcRenderer\.invoke\('n0ts:window-control', action\)/);
  assert.match(preload, /windowState:\s*\(\) => ipcRenderer\.invoke\('n0ts:window-state'\)/);
  assert.match(preload, /onWindowState:/);
  assert.match(main, /event\.sender !== mainWindow\.webContents/);
  assert.match(main, /action === 'minimize'\) win\.minimize\(\)[\s\S]*?action === 'toggle-maximize'[\s\S]*?win\.unmaximize\(\)[\s\S]*?win\.maximize\(\)/);
  assert.match(main, /action === 'close'\) win\.close\(\)/);
  assert.match(html, /id="windowBar"/);
  for (const id of ['window-min', 'window-max', 'window-close']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(css, /\.window-bar[\s\S]*?-webkit-app-region:\s*drag/);
  assert.match(css, /\.window-controls[\s\S]*?-webkit-app-region:\s*no-drag/);
  assert.match(css, /html\.desktop-shell \.shell\s*\{[^}]*height:\s*calc\(100vh - var\(--window-bar-h\)\)/);
  assert.match(app, /windowControl\('minimize'\)/);
  assert.match(app, /windowControl\('toggle-maximize'\)/);
  assert.match(app, /windowControl\('close'\)/);
  assert.match(boot, /n0tsDesktop\?\.isDesktop[\s\S]*?classList\.add\('desktop-shell'\)/);
});

test('中控台重开复用同一渲染进程且不 reload；开机动画只播一次，在场心跳不因最小化/失焦中断', () => {
  const main = read('src/desktop/main.cjs');
  const preload = read('src/desktop/preload.cjs');
  const deck = read('src/web/command-deck.js');
  const open = main.slice(main.indexOf('function openConsoleWindow'), main.indexOf('function closeConsoleWindow'));
  assert.doesNotMatch(open, /webContents\.reload\(/, '重开中控台绝不能再 reload 重播开机动画');
  assert.match(open, /consoleShown = true;[\s\S]*?win\.show\(\)/, '重开只恢复已有窗口');
  assert.match(main, /let consoleShown = false;/, '存在明确的用户打开状态');
  assert.match(main, /if \(!win \|\| win\.isDestroyed\(\) \|\| !consoleShown\)/, '心跳按显式存在状态，不因最小化 isVisible 误判离场');
  assert.doesNotMatch(main.slice(main.indexOf('function startConsolePresenceHeartbeat'), main.indexOf('function createConsoleWindow')), /consolePresenceTimer\.unref/, '在场心跳不能 unref，否则 Electron 主进程只报一次在场、75 秒后被误判离场');
  assert.match(main, /coreProcess\?\.postMessage\(\{\s*type: 'console-presence',\s*open: Boolean\(open\),\s*focused: Boolean\(focused\),\s*clientId: 'desktop'/, '主进程通过 utilityProcess 持续向内核续租');
  assert.match(preload, /consoleWindowPresence:\s*\(\) => ipcRenderer\.sendSync\('n0ts:console-window-presence'\)/);
  assert.match(main, /ipcMain\.on\('n0ts:console-window-presence'[\s\S]*?consoleShown, focused: win\.isFocused\(\)/);
  assert.match(main, /ipcMain\.on\('n0ts:console-window-presence'[\s\S]*?: null;/, '只向中控台自己的渲染进程回答原生窗口状态');
  assert.match(main, /win\.on\('hide',[\s\S]*?consoleShown = false;/, '只有真正隐藏才释放在场');
  assert.match(main, /if \(!existing\) return consoleState\(\);/, '新建窗口只由 ready-to-show 统一显示');
  assert.match(deck, /bootDismissed:\s*false/);
  assert.match(deck, /function showBoot\(text, tip\)\s*\{\s*if \(!bootEl \|\| state\.bootDismissed\) return;/);
  assert.match(deck, /state\.bootDismissed = true;/, '开机动画播放后记下，不再被语音重连重播');
  assert.match(deck, /var presenceOwner = true;/, '中控台页面每 3 秒主动 HTTP 续租');
  assert.match(deck, /desktop\.consoleWindowPresence\(\)[\s\S]*?native\.open === true[\s\S]*?native\.focused === true/, '桌面版心跳以主进程原生窗口状态为准');
});
