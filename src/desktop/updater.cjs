/**
 * 桌面更新：GitHub Releases + electron-updater。
 *
 * - Windows 便携版：只检查并打开下载页，不原地替换正在运行的 exe；
 * - macOS dmg/zip：签名后交给 electron-updater 下载安装。
 * - 开发模式默认不检查；N0TS_UPDATE_CHECK_DEV=1 可手动测试。
 */
const { app, shell } = require('electron');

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

/** @param {{ send?: (state: any) => void }} [options] */
function createUpdater({ send } = {}) {
  const portable = isPortable();
  let autoUpdater = null;
  let state = {
    status: 'idle',
    mode: portable ? 'portable' : 'installer',
    currentVersion: app.getVersion(),
    latestVersion: '',
    releaseUrl: '',
    downloadUrl: '',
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
    if (portable || !autoUpdater) {
      if (state.releaseUrl) await shell.openExternal(state.releaseUrl);
      return { ...state, status: 'manual', message: '便携版请下载新 exe 替换旧文件' };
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
    if (!portable && autoUpdater && state.status === 'downloaded') {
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

module.exports = { createUpdater, compareVersions, cleanVersion, pickAsset, repoInfo };
