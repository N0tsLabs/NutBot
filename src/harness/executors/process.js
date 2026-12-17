/**
 * 子进程封装：统一处理「杀进程树」这件事。
 *
 * 在 Windows 上 `child.kill()` 只杀外壳 cmd.exe，真正的子进程会变成孤儿；
 * POSIX 上则要杀整个进程组。这是远程执行器最容易被忽略、也最容易留下
 * 「任务显示已取消但机器还在跑」的坑。
 */
import { spawn } from 'node:child_process';
import { createStreamDecoder } from './decode.js';

export function isWindows() {
  return process.platform === 'win32';
}

/** 终止整棵进程树。 */
export function killTree(child, signal = 'SIGTERM') {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const pid = child.pid;
  if (isWindows()) {
    try {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } catch {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }
    return;
  }
  // POSIX：先杀整个进程组（detached 启动时 pid 就是组长），再杀直接子进程兜底。
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      /* ignore */
    }
  }
  try {
    child.kill(signal);
  } catch {
    /* 已经退出 */
  }
}

/**
 * 启动进程并等待退出。
 * @param {{ command: string, args?: string[], shell?: boolean, cwd?: string, env?: Record<string,string>, onData?: (stream: 'stdout'|'stderr', text: string) => void, signal?: AbortSignal, timeoutMs?: number }} options
 * @returns {Promise<{ exitCode: number|null, signal: string|null, error?: string, spawnError?: NodeJS.ErrnoException }>}
 */
export function spawnCommand(options) {
  return new Promise((resolve) => {
    /** @type {import('node:child_process').ChildProcessWithoutNullStreams} */
    let child;
    const args = options.args || [];
    /** @type {import('node:child_process').SpawnOptions} */
    const spawnOptions = {
      cwd: options.cwd,
      env: { ...process.env, ...(options.env || {}) },
      shell: Boolean(options.shell),
      windowsHide: true,
      detached: !isWindows(),
      stdio: /** @type {any} */ (['ignore', 'pipe', 'pipe']),
    };

    try {
      child = options.shell ? spawn(options.command, { ...spawnOptions }) : spawn(options.command, args, spawnOptions);
    } catch (err) {
      resolve({ exitCode: null, signal: null, error: `启动失败：${err.message}`, spawnError: err });
      return;
    }

    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener?.('abort', onAbort);
      if (timer) clearTimeout(timer);
      // 冲掉解码器里可能残留的半个多字节字符
      for (const [stream, decoder] of decoders) {
        const tail = decoder.flush();
        if (tail) options.onData?.(stream, tail);
      }
      resolve(payload);
    };

    /** @type {Map<'stdout'|'stderr', ReturnType<typeof createStreamDecoder>>} */
    const decoders = new Map([
      ['stdout', createStreamDecoder()],
      ['stderr', createStreamDecoder()],
    ]);

    const onAbort = () => killTree(child);
    options.signal?.addEventListener?.('abort', onAbort, { once: true });

    let timer = null;
    if (options.timeoutMs && options.timeoutMs > 0) {
      timer = setTimeout(() => killTree(child), options.timeoutMs);
      timer.unref?.();
    }

    child.stdout.on('data', (chunk) => {
      const text = decoders.get('stdout').write(chunk);
      if (text) options.onData?.('stdout', text);
    });
    child.stderr.on('data', (chunk) => {
      const text = decoders.get('stderr').write(chunk);
      if (text) options.onData?.('stderr', text);
    });

    child.on('error', (err) => {
      const code = /** @type {NodeJS.ErrnoException} */ (err).code;
      finish({
        exitCode: null,
        signal: null,
        error:
          code === 'ENOENT'
            ? `找不到命令：${options.command}（请检查是否安装，或在 node.json 里改成绝对路径）`
            : `进程错误：${err.message}`,
        spawnError: err,
      });
    });

    child.on('close', (code, signal) => {
      finish({ exitCode: code, signal: signal || null });
    });
  });
}
