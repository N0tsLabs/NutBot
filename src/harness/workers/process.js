/**
 * 外部 Agent CLI 的进程启动与解析。
 *
 * 这里踩过的坑：
 *   - Windows 上 npm 全局命令是 .cmd，不是 exe；直接 spawn 会 EINVAL。
 *     优先找到包里的 JS 入口，用 node 启动，避开 cmd 的引号/管道注入问题。
 *   - 找不到 JS 入口时才回退到 cmd.exe；prompt 尽量走 stdin。
 *   - 取消要杀整棵进程树，不然 CLI 会留下子进程继续改文件。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStreamDecoder } from '../executors/decode.js';
import { killTree } from '../executors/process.js';

const IS_WIN = process.platform === 'win32';
const WIN_HIDE_PRELOAD = IS_WIN
  ? join(dirname(fileURLToPath(import.meta.url)), 'win-hide-child.cjs')
  : '';
let npmRootCache = null;
let nodeBinaryCache = null;

/** 在 Electron 内跑 npm CLI 脚本时必须用真实 node.exe（避免把 electron.exe 当 node 传错 argv）。 */
function resolveNodeBinary() {
  if (!process.versions?.electron) return process.execPath;
  if (nodeBinaryCache !== null) return nodeBinaryCache;
  nodeBinaryCache = whichAll('node')[0] || process.execPath;
  return nodeBinaryCache;
}

function clean(value) {
  return String(value || '').replace(/\x1b\[[0-9;]*m/g, '').trim();
}

/** `where` / `which` 的所有候选；Windows 优先 exe → cmd → bat → 无扩展名。 */
export function whichAll(command) {
  const name = String(command || '').trim();
  if (!name) return [];
  try {
    const result = spawnSync(IS_WIN ? 'where' : 'which', [name], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    const lines = String(result.stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .filter((line) => existsSync(line));
    if (!IS_WIN) return lines;
    const rank = (file) => {
      const lower = file.toLowerCase();
      if (lower.endsWith('.exe')) return 0;
      if (lower.endsWith('.cmd')) return 1;
      if (lower.endsWith('.bat')) return 2;
      if (lower.endsWith('.ps1')) return 4;
      return 3;
    };
    return lines.sort((left, right) => rank(left) - rank(right));
  } catch {
    return [];
  }
}

function npmRoot() {
  if (npmRootCache !== null) return npmRootCache;
  try {
    const result = spawnSync(IS_WIN ? 'npm.cmd' : 'npm', ['root', '-g'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000,
      shell: IS_WIN,
    });
    npmRootCache = clean(result.stdout).split(/\r?\n/).filter(Boolean)[0] || '';
  } catch {
    npmRootCache = '';
  }
  return npmRootCache;
}

/**
 * 对 npm 全局包，直接找到 package.json 里的 bin 文件和版本号。
 * 这样 Windows 不需要经过 .cmd，也不需要为了读版本号每分钟拉起包装脚本导致孙进程闪黑窗。
 */
function npmInfo(pkg, binName) {
  if (!pkg) return { entry: '', version: '' };
  const root = npmRoot();
  if (!root) return { entry: '', version: '' };
  const dir = join(root, ...pkg.split('/'));
  const manifest = join(dir, 'package.json');
  if (!existsSync(manifest)) return { entry: '', version: '' };
  try {
    const json = JSON.parse(readFileSync(manifest, 'utf8'));
    const bin = typeof json.bin === 'string' ? json.bin : json.bin?.[binName];
    const entry = bin ? join(dir, bin) : '';
    return {
      entry: entry && existsSync(entry) ? entry : '',
      version: String(json.version || '').trim(),
    };
  } catch {
    return { entry: '', version: '' };
  }
}

function nodeWrapperArgs(entry) {
  return IS_WIN && WIN_HIDE_PRELOAD && existsSync(WIN_HIDE_PRELOAD)
    ? ['--require', WIN_HIDE_PRELOAD, entry]
    : [entry];
}

/**
 * @param {any} def 注册表里的引擎定义
 * @returns {{ command: string, prefixArgs: string[], path: string, via: 'npm'|'native'|'cmd'|'', pkgVersion?: string }}
 */
export function resolveExecutable(def) {
  const candidates = [
    ...(Array.isArray(def?.binCandidates) ? def.binCandidates : []),
    def?.command || '',
  ].map((item) => String(item || '').trim()).filter(Boolean);

  // 1. 绝对路径 / 已存在文件。
  for (const candidate of candidates) {
    if (/[\\/]/.test(candidate) && existsSync(candidate)) {
      if (IS_WIN && /\.(cmd|bat)$/i.test(candidate)) {
        const { entry, version } = npmInfo(def?.install?.npm, def?.command);
        if (entry) {
          return /\.(js|mjs|cjs)$/i.test(entry)
            ? { command: resolveNodeBinary(), prefixArgs: nodeWrapperArgs(entry), path: candidate, via: 'npm', pkgVersion: version }
            : { command: entry, prefixArgs: [], path: candidate, via: 'npm', pkgVersion: version };
        }
        return { command: candidate, prefixArgs: [], path: candidate, via: 'cmd' };
      }
      return { command: candidate, prefixArgs: [], path: candidate, via: 'native' };
    }
  }

  // 2. npm 包入口（最稳，Windows 也适用，并直接携带 package.json 版本号）。
  const { entry, version } = npmInfo(def?.install?.npm, def?.command);
  if (entry) {
    const found = candidates.map((candidate) => whichAll(candidate)[0]).find(Boolean) || entry;
    // 有些包（例如 Claude Code 新版本）直接提供原生 exe，不能再交给 node。
    if (/\.(js|mjs|cjs)$/i.test(entry)) {
      return { command: resolveNodeBinary(), prefixArgs: nodeWrapperArgs(entry), path: found, via: 'npm', pkgVersion: version };
    }
    return { command: entry, prefixArgs: [], path: found, via: 'npm', pkgVersion: version };
  }

  // 3. PATH 查找。
  for (const candidate of candidates) {
    const found = whichAll(candidate)[0];
    if (!found) continue;
    if (IS_WIN && /\.(cmd|bat)$/i.test(found)) {
      return { command: found, prefixArgs: [], path: found, via: 'cmd' };
    }
    if (IS_WIN && /\.ps1$/i.test(found)) {
      // 有同名 cmd 就用 cmd；否则用 powershell。
      const cmd = found.replace(/\.ps1$/i, '.cmd');
      if (existsSync(cmd)) return { command: cmd, prefixArgs: [], path: cmd, via: 'cmd' };
      return { command: 'powershell.exe', prefixArgs: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', found], path: found, via: 'native' };
    }
    return { command: found, prefixArgs: [], path: found, via: 'native' };
  }

  return { command: '', prefixArgs: [], path: '', via: '' };
}

export function commandVersion(resolved, args = ['--version'], timeout = 5000) {
  if (!resolved?.command) return { value: '', error: 'not found' };
  // npm 全局包直接从 package.json 读版本号，零进程派生，彻底杜绝 Codex/Copilot 包装脚本闪黑窗
  if (resolved.pkgVersion) {
    return { value: resolved.pkgVersion, error: '' };
  }
  try {
    const result = spawnSync(resolved.command, [...(resolved.prefixArgs || []), ...args], {
      encoding: 'utf8',
      windowsHide: true,
      timeout,
    });
    const text = clean(result.stdout) || clean(result.stderr);
    return { value: text.split(/\r?\n/).filter(Boolean)[0] || '', error: String(result.error?.message || '') };
  } catch (err) {
    return { value: '', error: err.message };
  }
}

function quoteCmdArg(value) {
  const text = String(value ?? '');
  if (!text) return '""';
  if (!/[\s"&|<>^()]/.test(text)) return text;
  // cmd 里的双引号用两个双引号表示；换行会被当成命令分隔，尽量把 prompt 放 stdin。
  return `"${text.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
}

/**
 * @param {{ command: string, args?: string[], cwd?: string, env?: Record<string,string>, input?: string, signal?: AbortSignal, timeoutMs?: number, onStdout?: (text: string) => void, onStderr?: (text: string) => void }} options
 */
export function spawnProcess(options) {
  return new Promise((resolve) => {
    const args = (options.args || []).map(String);
    const stdoutDecoder = createStreamDecoder();
    const stderrDecoder = createStreamDecoder();
    let child;
    try {
      if (IS_WIN && /\.(cmd|bat)$/i.test(options.command)) {
        const line = [quoteCmdArg(options.command), ...args.map(quoteCmdArg)].join(' ');
        child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line], {
          cwd: options.cwd,
          env: { ...process.env, ...(options.env || {}) },
          windowsHide: true,
          windowsVerbatimArguments: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } else {
        child = spawn(options.command, args, {
          cwd: options.cwd,
          env: { ...process.env, ...(options.env || {}) },
          windowsHide: true,
          detached: !IS_WIN,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      }
    } catch (err) {
      resolve({ exitCode: null, signal: null, error: `启动失败：${err.message}`, stderr: '' });
      return;
    }

    let stderr = '';
    let settled = false;
    let timedOut = false;
    const timer = options.timeoutMs > 0
      ? setTimeout(() => {
        timedOut = true;
        killTree(child);
      }, options.timeoutMs)
      : null;
    timer?.unref?.();
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener?.('abort', onAbort);
      const tail = stdoutDecoder.flush();
      if (tail) options.onStdout?.(tail);
      const errTail = stderrDecoder.flush();
      if (errTail) {
        stderr += errTail;
        options.onStderr?.(errTail);
      }
      resolve({ ...payload, timedOut, stderr: stderr.slice(-20_000) });
    };

    const onAbort = () => killTree(child);
    options.signal?.addEventListener?.('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk) => {
      const text = stdoutDecoder.write(chunk);
      if (text) options.onStdout?.(text);
    });
    child.stderr.on('data', (chunk) => {
      const text = stderrDecoder.write(chunk);
      if (text) {
        stderr += text;
        if (stderr.length > 40_000) stderr = stderr.slice(-40_000);
        options.onStderr?.(text);
      }
    });

    child.on('error', (err) => {
      finish({
        exitCode: null,
        signal: null,
        error: /** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT'
          ? `找不到命令：${options.command}`
          : `进程错误：${err.message}`,
      });
    });
    child.on('close', (code, signal) => finish({ exitCode: code, signal: signal || null, error: '' }));

    if (options.input !== undefined && options.input !== null) {
      try {
        child.stdin.write(String(options.input));
        child.stdin.end();
      } catch {
        /* 进程可能已经退出，close 会给出真实原因 */
      }
    } else {
      try { child.stdin.end(); } catch { /* ignore */ }
    }
  });
}

/** 把一行行 stdout 交给 parser；保留最后一段不完整的行。 */
export function createLineReader(onLine) {
  let buffer = '';
  return {
    push(text) {
      buffer += text;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (line.trim()) onLine(line.trim());
      }
    },
    flush() {
      const tail = buffer.trim();
      buffer = '';
      if (tail) onLine(tail);
    },
  };
}
