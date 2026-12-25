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
  const windowBar = read('frontend/src/components/WindowBar.vue');
  const desktopJs = read('frontend/src/services/desktop.js');
  const baseCss = read('frontend/src/styles/base.css');
  assert.match(main, /function createWindow\(\)[\s\S]*?new BrowserWindow\(\{[\s\S]*?minWidth:\s*960[\s\S]*?frame:\s*false,/);
  assert.match(preload, /windowControl:\s*\(action\) => ipcRenderer\.invoke\('n0ts:window-control', action\)/);
  assert.match(preload, /windowState:\s*\(\) => ipcRenderer\.invoke\('n0ts:window-state'\)/);
  assert.match(preload, /onWindowState:/);
  assert.match(main, /event\.sender !== mainWindow\.webContents/);
  assert.match(main, /action === 'minimize'\) win\.minimize\(\)[\s\S]*?action === 'toggle-maximize'[\s\S]*?win\.unmaximize\(\)[\s\S]*?win\.maximize\(\)/);
  assert.match(main, /action === 'close'\) win\.close\(\)/);
  assert.match(windowBar, /class="window-bar"/);
  assert.match(windowBar, /window-controls/);
  assert.match(windowBar, /windowControl\?\.\('minimize'\)/);
  assert.match(windowBar, /windowControl\?\.\('toggle-maximize'\)/);
  assert.match(windowBar, /windowControl\?\.\('close'\)/);
  assert.match(windowBar, /-webkit-app-region:\s*drag/);
  assert.match(windowBar, /-webkit-app-region:\s*no-drag/);
  assert.match(baseCss, /html\.desktop-shell \.desktop-shell-offset/);
  assert.match(desktopJs, /classList\.add\('desktop-shell'\)/);
});

test('中控台重开复用同一渲染进程且不 reload；在场心跳持续续租', () => {
  const main = read('src/desktop/main.cjs');
  const preload = read('src/desktop/preload.cjs');
  const deck = read('frontend/src/apps/deck/App.vue');
  const open = main.slice(main.indexOf('function openConsoleWindow'), main.indexOf('function closeConsoleWindow'));
  assert.doesNotMatch(open, /webContents\.reload\(/, '重开中控台绝不能再 reload');
  assert.match(open, /consoleShown = true;[\s\S]*?win\.show\(\)/, '重开只恢复已有窗口');
  assert.match(main, /let consoleShown = false;/);
  assert.match(main, /if \(!win \|\| win\.isDestroyed\(\) \|\| !consoleShown\)/);
  assert.doesNotMatch(main.slice(main.indexOf('function startConsolePresenceHeartbeat'), main.indexOf('function createConsoleWindow')), /consolePresenceTimer\.unref/);
  assert.match(main, /coreProcess\?\.postMessage\(\{\s*type: 'console-presence',\s*open: Boolean\(open\),\s*focused: Boolean\(focused\),\s*clientId: 'desktop'/);
  assert.match(preload, /consoleWindowPresence:\s*\(\) => ipcRenderer\.sendSync\('n0ts:console-window-presence'\)/);
  assert.match(main, /ipcMain\.on\('n0ts:console-window-presence'[\s\S]*?consoleShown, focused: win\.isFocused\(\)/);
  assert.match(main, /ipcMain\.on\('n0ts:console-window-presence'[\s\S]*?: null;/);
  assert.match(main, /win\.on\('hide',[\s\S]*?consoleShown = false;/);
  assert.match(main, /if \(!existing\) return consoleState\(\);/);
  assert.match(deck, /pingConsoleLease/);
  assert.match(deck, /\/api\/voice\/console/);
});
