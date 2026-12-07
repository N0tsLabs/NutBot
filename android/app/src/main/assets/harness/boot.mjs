/**
 * 手机本地内核入口：在 App 进程里把 harness 起在 127.0.0.1，供 App 自己访问。
 * 由 Android 侧 NodeRuntime 以 LD_LIBRARY_PATH=nativeLibraryDir 启动。
 */
import { startHarness } from './src/harness/server.js';

const home = process.env.N0TS_HOME || process.env.HOME;
const port = Number(process.env.N0TS_PORT || 17890);
// 默认只听 127.0.0.1；用户在设置里显式开启局域网访问时才绑 0.0.0.0。
const host = process.env.N0TS_HOST || '127.0.0.1';

process.on('uncaughtException', (err) => {
  console.log('FATAL uncaught', err && err.stack ? err.stack : String(err));
});
process.on('unhandledRejection', (err) => {
  console.log('FATAL rejection', err && err.stack ? err.stack : String(err));
});

console.log('BOOT home=' + home + ' port=' + port);
const handle = await startHarness({ home, host, port, strictPort: true });
const settings = handle.core?.settings || {};
const token = settings.uiToken || handle.core?.state?.get?.('config/uiToken') || '';
console.log('READY ' + JSON.stringify({ port: handle.port, url: handle.url, token, deviceId: handle.core?.deviceId }));
console.log('PID ' + process.pid);
