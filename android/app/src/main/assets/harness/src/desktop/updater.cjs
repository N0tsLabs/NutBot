/**
 * 桌面更新：GitHub Releases + electron-updater。
 *
 * - Windows 便携版：只检查并打开下载页，不原地替换正在运行的 exe；
 * - macOS dmg/zip：签名后交给 electron-updater 下载安装。
 * - 开发模式默认不检查；N0TS_UPDATE_CHECK_DEV=1 可手动测试。
 */
const { app, shell } = require('electron');
const { createHash } = require('node:crypto');
const { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { spawn } = require('node:child_process');

const pkg = require('../../package.json');

function repoInfo() {
  if (process.env.N0TS_UPDATE_REPO) return process.env.N0TS_UPDATE_REPO;
  const url = String(pkg.repository?.url || '');
  const match = url.match(/github\.com[/:]([^/]+)\/([^/.]+)(?:\.git)?/i);
  return match ? `${match[1]}/${match[2]}` : 'N0tsLabs/NutBot';
}

function cleanVersion(value) {
  return String(value || '').trim().replace(/^v/i, '').split(/[+-]/)[0];
}

function versionParts(value) {
  return cleanVersion(value)
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0)
    .slice(0, 3);
}

function compareVersions(left, right) {
  const a = versionParts(left);
  const b = versionParts(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

function isPortable() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE);
}

function pickAsset(assets = []) {
  if (process.platform === 'darwin') {
    const dmg = assets.filter((asset) => /\.dmg$/i.test(asset.name || ''));
    const zip = assets.filter((asset) => /\.zip$/i.test(asset.name || ''));
    return dmg[0] || zip[0] || assets[0] || null;
  }
  const exe = assets.filter((asset) => /\.exe$/i.test(asset.name || ''));
  return exe.find((asset) => /portable/i.test(asset.name || ''))
    || exe.find((asset) => /setup/i.test(asset.name || ''))
    || exe[0]
    || null;
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/** 便携版替换脚本：等旧进程退出 → 覆盖 exe → 启动新版本 → 清掉临时文件。 */
function buildPortableInstallerScript(target, source, pid) {
  return [
    `$target = ${psQuote(target)}`,
    `$source = ${psQuote(source)}`,
    `$pidToWait = ${Number(pid) || 0}`,
    'while (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 800 }',
    'Start-Sleep -Seconds 2',
    'try { Copy-Item -LiteralPath $source -Destination $target -Force } catch { }',
    'Start-Process -FilePath $target',
    'Remove-Item -LiteralPath $source -Force -ErrorAction SilentlyContinue',
    'Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue',
  ].join('\r\n');
}

function normalizeDigest(value) {
  const text = String(value || '').trim().toLowerCase();
  const match = /^(?:sha256:)?([a-f0-9]{64})$/.exec(text);
  return match ? match[1] : '';
}

async function downloadFile(url, destination, onProgress, expectedDigest = '') {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'user-agent': 'N0tsBot-Updater' },
    signal: AbortSignal.timeout(30 * 60 * 1000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!response.body) throw new Error('下载响应为空');
  const expected = normalizeDigest(expectedDigest);
  if (!expected) throw new Error('更新包没有提供 SHA-256 校验摘要，已停止自动安装');
  const total = Number(response.headers.get('content-length')) || 0;
  mkdirSync(dirname(destination), { recursive: true });
  const temp = `${destination}.part`;
  let received = 0;
  const hash = createHash('sha256');
  const input = Readable.fromWeb(/** @type {any} */ (response.body));
  const tap = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      hash.update(chunk);
      if (total) onProgress?.(Math.min(99, Math.round((received / total) * 100)));
      callback(null, chunk);
    },
  });
  try {
    await pipeline(input, tap, createWriteStream(temp, { mode: 0o600 }));
    const actual = hash.digest('hex');
    if (actual !== expected) throw new Error(`更新包校验失败（期望 ${expected.slice(0, 12)}…，实际 ${actual.slice(0, 12)}…）`);
    rmSync(destination, { force: true });
    renameSync(temp, destination);
    onProgress?.(100);
  } catch (err) {
    rmSync(temp, { force: true });
    throw err;
  }
}

function launchPortableInstaller(target, source, pid) {
  if (process.platform !== 'win32') throw new Error('便携版自替换只支持 Windows');
  const dir = join(app.getPath('temp'), 'NutBot-update');
  mkdirSync(dir, { recursive: true });
  const script = join(dir, `apply-${Date.now()}.ps1`);
  writeFileSync(script, `\uFEFF${buildPortableInstallerScript(target, source, pid)}`, 'utf8');
  const child = spawn('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-WindowStyle',
    'Hidden',
    '-File',
    script,
  ], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

/** @param {{ send?: (state: any) => void }} [options] */
function createUpdater({ send } = {}) {
  const portable = isPortable();
  const portableTarget = String(process.env.PORTABLE_EXECUTABLE_FILE || '').trim();
  let downloadedFile = '';
  let autoUpdater = null;
  let state = {
    status: 'idle',
    mode: portable ? 'portable' : 'installer',
    currentVersion: app.getVersion(),
    latestVersion: '',
    releaseUrl: '',
    downloadUrl: '',
    assetDigest: '',
    notes: '',
    message: '',
    percent: 0,
  };

  const broadcast = (patch) => {
    state = { ...state, ...patch };
    try {
      send?.(state);
    } catch {
      /* ignore */
    }
    return state;
  };

  if (app.isPackaged && !portable) {
    try {
      autoUpdater = require('electron-updater').autoUpdater;
      autoUpdater.autoDownload = false;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on('download-progress', (progress) => {
        broadcast({ status: 'downloading', percent: Math.round(progress.percent || 0) });
      });
      autoUpdater.on('update-downloaded', () => {
        broadcast({ status: 'downloaded', message: '更新已下载，重启后安装' });
      });
      autoUpdater.on('error', (err) => {
        broadcast({ status: 'error', message: err?.message || '更新失败' });
      });
    } catch (err) {
      autoUpdater = null;
      state.message = `自动更新组件不可用：${err.message}`;
    }
  }

  async function check() {
    if (!app.isPackaged && process.env.N0TS_UPDATE_CHECK_DEV !== '1') {
      return broadcast({ status: 'dev', message: '开发模式不检查更新' });
    }
    broadcast({ status: 'checking', message: '' });
    let response;
    try {
      const headers = {
        accept: 'application/vnd.github+json',
        'user-agent': 'N0tsBot-Updater',
        'x-github-api-version': '2022-11-28',
      };
      if (process.env.N0TS_GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.N0TS_GITHUB_TOKEN}`;
      response = await fetch(`https://api.github.com/repos/${repoInfo()}/releases/latest`, {
        headers,
        signal: AbortSignal.timeout(12_000),
      });
    } catch (err) {
      return broadcast({ status: 'error', message: `无法连接 GitHub：${err.message}` });
    }
    if (response.status === 404) {
      return broadcast({ status: 'unavailable', message: '仓库还没有 Release，或仓库是私有的' });
    }
    if (!response.ok) {
      return broadcast({ status: 'error', message: `GitHub 返回 HTTP ${response.status}` });
    }
    const release = await response.json();
    const latestVersion = cleanVersion(release.tag_name || release.name || '');
    if (!latestVersion) return broadcast({ status: 'error', message: 'Release 没有版本号' });
    const asset = pickAsset(release.assets || []);
    const base = {
      latestVersion,
      releaseUrl: release.html_url || '',
      downloadUrl: asset?.browser_download_url || '',
      assetName: asset?.name || '',
      assetDigest: asset?.digest || '',
      notes: String(release.body || '').slice(0, 4000),
      checkedAt: Date.now(),
    };
    if (compareVersions(latestVersion, app.getVersion()) <= 0) {
      return broadcast({ ...base, status: 'up-to-date', message: '已经是最新版本' });
    }
    broadcast({ ...base, status: 'available', message: `发现新版本 v${latestVersion}` });
    // 可自动安装的平台（例如 macOS）让 electron-updater 也准备一次；失败时仍保留手动下载入口。
    if (autoUpdater) {
      try {
        await autoUpdater.checkForUpdates();
      } catch {
        /* 手动下载兜底 */
      }
    }
    return state;
  }

  async function download() {
    if (portable) {
      const portableAsset = !state.assetName || /portable/i.test(state.assetName);
      if (!state.downloadUrl || !portableAsset) {
        if (state.releaseUrl) await shell.openExternal(state.releaseUrl);
        return broadcast({ status: 'manual', message: '这个版本没有便携包，已打开下载页' });
      }
      if (!normalizeDigest(state.assetDigest)) {
        if (state.releaseUrl) await shell.openExternal(state.releaseUrl);
        return broadcast({ status: 'manual', message: 'Release 没有提供校验摘要，请手动下载安装' });
      }
      try {
        const version = cleanVersion(state.latestVersion) || 'latest';
        const destination = join(app.getPath('temp'), 'NutBot-update', `NutBot-Portable-${version}.exe`);
        broadcast({ status: 'downloading', percent: 0, message: '正在下载更新…' });
        await downloadFile(state.downloadUrl, destination, (percent) => {
          broadcast({ status: 'downloading', percent, message: `正在下载更新 ${percent}%` });
        }, state.assetDigest);
        downloadedFile = destination;
        return broadcast({ status: 'downloaded', percent: 100, message: '更新已下载，点击「重启并安装」' });
      } catch (err) {
        if (state.releaseUrl) await shell.openExternal(state.releaseUrl);
        return broadcast({ status: 'manual', message: `自动下载失败，已打开下载页：${err.message}` });
      }
    }
    if (!autoUpdater) {
      if (state.releaseUrl) await shell.openExternal(state.releaseUrl);
      return broadcast({ status: 'manual', message: '自动更新组件不可用，已打开下载页' });
    }
    try {
      broadcast({ status: 'downloading', percent: 0 });
      await autoUpdater.downloadUpdate();
      return state;
    } catch (err) {
      if (state.releaseUrl) await shell.openExternal(state.releaseUrl);
      return broadcast({ status: 'manual', message: `自动下载失败，已打开下载页：${err.message}` });
    }
  }

  async function install() {
    if (portable) {
      if (downloadedFile && existsSync(downloadedFile) && portableTarget) {
        try {
          launchPortableInstaller(portableTarget, downloadedFile, process.pid);
          broadcast({ status: 'installing', message: '正在替换并重启…' });
          setTimeout(() => app.quit(), 250);
          return state;
        } catch (err) {
          return broadcast({ status: 'manual', message: `启动更新失败：${err.message}` });
        }
      }
      if (state.releaseUrl) await shell.openExternal(state.releaseUrl);
      return broadcast({ status: 'manual', message: '请先下载更新，或手动打开下载页' });
    }
    if (autoUpdater && state.status === 'downloaded') {
      autoUpdater.quitAndInstall(false, true);
      return { ...state, status: 'installing' };
    }
    if (state.releaseUrl) await shell.openExternal(state.releaseUrl);
    return { ...state, status: 'manual' };
  }

  return {
    check,
    download,
    install,
    status: () => state,
    mode: portable ? 'portable' : 'installer',
  };
}

module.exports = {
  createUpdater,
  compareVersions,
  cleanVersion,
  pickAsset,
  repoInfo,
  buildPortableInstallerScript,
  downloadFile,
  normalizeDigest,
};
