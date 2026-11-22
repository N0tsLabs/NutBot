/**
 * 内核服务进程（Electron utilityProcess）。
 *
 * 为什么把 Harness 从 Electron 主进程里拆出来：
 *   1. 主进程是 Chromium 的 browser 进程，任何一次卡顿都会让窗口假死；
 *   2. 内核需要稳定长跑（同步、定时、任务），不应该被界面生命周期影响；
 *   3. 崩了可以单独重启，不影响托盘与窗口。
 *
 * 这个文件运行在纯 Node 环境里，通过 parentPort 与主进程通信。
 */
const { parentPort } = process;

let handle = null;

async function main() {
  const { startHarness } = await import('../harness/server.js');
  const { createLogger, initFileLogging } = await import('../core/logger.js');
  const { join } = await import('node:path');

  const logger = createLogger('core', { level: process.env.N0TS_LOG_LEVEL || 'info' });
  initFileLogging(join(process.env.N0TS_HOME || process.cwd(), 'logs'));
  handle = await startHarness({ home: process.env.N0TS_HOME, logger });

  // 内核里的异步错误也要落盘，否则用户只会看到「它不动了」。
  process.on('unhandledRejection', (err) => {
    const error = /** @type {any} */ (err);
    logger.error('未处理的 Promise 拒绝', { error: error?.message || String(err), stack: error?.stack?.split('\n').slice(0, 4).join(' | ') });
  });

  const send = (message) => {
    try {
      parentPort?.postMessage(message);
    } catch {
      /* 主进程可能已退出 */
    }
  };

  send({
    type: 'ready',
    port: handle.port,
    url: handle.url,
    token: handle.core.settings?.uiToken || '',
    initialized: handle.core.initialized,
    deviceName: handle.core.settings?.device?.name || '',
  });

  // 任务状态转给主进程，用于系统通知（utility 进程没有 Notification API）。
  handle.core.events.on('task.updated', (task) => {
    if (!['succeeded', 'failed', 'timeout', 'awaiting_approval'].includes(task.status)) return;
    send({ type: 'task', task: { id: task.id, title: task.title, status: task.status, deviceName: task.deviceName } });
  });

  parentPort?.on('message', async (event) => {
    const data = event?.data;
    if (data?.type === 'shutdown') {
      await handle?.close().catch(() => {});
      process.exit(0);
    }
    if (data?.type === 'ping') send({ type: 'pong' });
  });
}

main().catch((err) => {
  try {
    parentPort?.postMessage({ type: 'error', message: err?.message || String(err) });
  } catch {
    /* ignore */
  }
  console.error(err);
  process.exit(1);
});
