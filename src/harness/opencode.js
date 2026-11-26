/**
 * OpenCode 执行引擎适配器。
 *
 * 只负责启动 `opencode run`，把它的 JSON 事件流交给任务会话保存；
 * 不改变 NutBot 的主助理、任务验收、记忆和多设备模型。
 *
 * 会话默认写在 OpenCode 自己的数据目录里，所以在对应项目下用
 * OpenCode TUI/CLI 也能看到同一个 session。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { N0tsError } from '../core/errors.js';

function desktopBinaries() {
  if (process.platform !== 'win32') return [];
  const base = process.env.APPDATA ? join(process.env.APPDATA, 'ai.opencode.desktop', 'cli') : '';
  if (!base || !existsSync(base)) return [];
  try {
    return readdirSync(base, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((name) => join(base, name, 'opencode-cli.exe'))
      .filter((file) => existsSync(file));
  } catch {
    return [];
  }
}

function pathBinary() {
  const command = process.platform === 'win32' ? 'where' : 'which';
  try {
    const result = spawnSync(command, ['opencode'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const line = String(result.stdout || '').split(/\r?\n/).map((item) => item.trim()).find(Boolean);
    return line || '';
  } catch {
    return '';
  }
}

export function findOpenCodeBinary(core) {
  const configured = String(core?.state?.get?.('config/opencode/binary', '') || '').trim();
  if (configured && existsSync(configured)) return configured;
  if (process.env.N0TS_OPENCODE_BIN && existsSync(process.env.N0TS_OPENCODE_BIN)) return process.env.N0TS_OPENCODE_BIN;
  // 桌面版自带的 CLI 通常和数据目录版本一致，优先于 PATH 里可能较旧的 opencode。
  const desktop = desktopBinaries();
  if (desktop.length) return desktop[0];
  const path = pathBinary();
  if (path) return path;
  const fallback = join(homedir(), '.local', 'bin', process.platform === 'win32' ? 'opencode.exe' : 'opencode');
  return existsSync(fallback) ? fallback : '';
}

export class OpenCodeWorker {
  constructor(options = {}) {
    this.core = options.core;
    this.logger = options.logger;
    this.binary = '';
    this.version = '';
    this.active = new Map();
    this.checkedAt = 0;
    this.modelList = [];
    this.modelsCheckedAt = 0;
  }

  /** 同步探测；找到后缓存，避免每轮都跑 where/版本命令。 */
  detect(force = false) {
    if (!force && this.binary && Date.now() - this.checkedAt < 60_000) return this;
    this.binary = findOpenCodeBinary(this.core);
    this.version = '';
    if (this.binary) {
      try {
        const result = spawnSync(this.binary, ['--version'], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 5000,
        });
        this.version = String(result.stdout || '').trim().split(/\r?\n/)[0] || '';
      } catch {
        this.version = '';
      }
    }
    this.checkedAt = Date.now();
    return this;
  }

  available() {
    this.detect();
    return Boolean(this.binary);
  }

  status() {
    this.detect();
    return {
      installed: Boolean(this.binary),
      binary: this.binary,
      version: this.version,
      active: this.active.size,
    };
  }

  /** OpenCode 可用的 `provider/model` 列表；用于避免把 NutBot 的模型 ID 硬塞给 OpenCode。 */
  models(force = false) {
    this.detect();
    if (!this.binary) return [];
    if (!force && this.modelList.length && Date.now() - this.modelsCheckedAt < 5 * 60_000) return this.modelList;
    try {
      const result = spawnSync(this.binary, ['models'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 20_000,
      });
      this.modelList = String(result.stdout || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^[^\s]+\/[^\s]+$/.test(line));
    } catch {
      this.modelList = [];
    }
    this.modelsCheckedAt = Date.now();
    return this.modelList;
  }

  /** 只有 OpenCode 明确列出该模型时才传 `--model`，否则用它自己的默认模型。 */
  supportsModel(id) {
    const value = String(id || '').trim();
    if (!value) return false;
    return this.models().includes(value);
  }

  /**
   * 跑一轮 OpenCode。事件只回传原始 JSON，由 SessionService 负责翻译成 NutBot 消息。
   * @param {{ taskId?: string, workdir: string, sessionId?: string, title?: string, prompt: string, files?: string[], model?: string, auto?: boolean, signal?: AbortSignal, onEvent?: (event: any) => void }} input
   */
  run(input) {
    this.detect();
    if (!this.binary) {
      return Promise.reject(new N0tsError('没有找到 OpenCode CLI', { code: 'opencode_missing', status: 503 }));
    }
    const workdir = String(input.workdir || '').trim() || process.cwd();
    const args = ['run', '--format', 'json'];
    if (input.sessionId) args.push('--session', String(input.sessionId));
    else if (input.title) args.push('--title', String(input.title).slice(0, 80));
    if (input.model) args.push('--model', String(input.model));
    if (input.auto !== false) args.push('--auto');
    for (const file of input.files || []) {
      if (file) args.push('--file', String(file));
    }
    args.push(String(input.prompt || ''));

    const child = spawn(this.binary, args, {
      cwd: workdir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });
    if (input.taskId) this.active.set(String(input.taskId), child);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    let buffer = '';
    let stderr = '';
    let stderrBuffer = '';
    let sessionId = String(input.sessionId || '');
    let lastText = '';
    let usage = { input: 0, output: 0, cost: 0 };

    const handle = (event) => {
      if (!event || typeof event !== 'object') return;
      if (event.sessionID) sessionId = String(event.sessionID);
      const part = event.part || {};
      if (event.type === 'text' && typeof part.text === 'string') {
        lastText = part.text;
      }
      if (event.type === 'step_finish' && part.tokens) {
        usage.input += Number(part.tokens.input) || 0;
        usage.output += Number(part.tokens.output) || 0;
        usage.cost += Number(part.cost) || 0;
      }
      try {
        input.onEvent?.(event);
      } catch (err) {
        this.logger?.warn?.('OpenCode 事件处理失败', { error: err.message });
      }
    };

    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const text = line.trim();
        if (!text) continue;
        try {
          handle(JSON.parse(text));
        } catch {
          // 极少数日志行不是 JSON，忽略。
        }
      }
    });
    const scanStderr = (line) => {
      const clean = String(line || '').replace(/\x1b\[[0-9;]*m/g, '').trim();
      const match = clean.match(/permission requested:\s*([^\s(]+)\s*\(([^)]*)\);\s*auto-rejecting/i);
      if (!match) return;
      try {
        input.onEvent?.({ type: 'permission_rejected', action: match[1], resources: match[2] });
      } catch (err) {
        this.logger?.warn?.('OpenCode 权限事件处理失败', { error: err.message });
      }
    };

    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000);
      stderrBuffer += chunk;
      const lines = stderrBuffer.split(/\r?\n/);
      stderrBuffer = lines.pop() || '';
      for (const line of lines) scanStderr(line);
    });

    const abort = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
    };
    if (input.signal) {
      if (input.signal.aborted) abort();
      else input.signal.addEventListener('abort', abort, { once: true });
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (code, error = '') => {
        if (settled) return;
        settled = true;
        if (buffer.trim()) {
          try {
            handle(JSON.parse(buffer.trim()));
          } catch {
            /* ignore */
          }
        }
        if (stderrBuffer.trim()) scanStderr(stderrBuffer);
        if (input.taskId) this.active.delete(String(input.taskId));
        input.signal?.removeEventListener?.('abort', abort);
        resolve({
          ok: code === 0 && !input.signal?.aborted,
          stopped: Boolean(input.signal?.aborted),
          code,
          sessionId,
          lastText,
          usage,
          error: error || stderr.trim(),
        });
      };
      child.on('error', (err) => finish(null, err.message));
      child.on('close', (code) => finish(code));
    });
  }

  abort(taskId) {
    const child = this.active.get(String(taskId));
    if (!child) return false;
    try {
      child.kill('SIGTERM');
    } catch {
      return false;
    }
    return true;
  }

  /** 导出 OpenCode 的完整会话；用于补齐外部直接操作产生的消息。 */
  exportSession(sessionId, workdir) {
    this.detect();
    if (!this.binary) return Promise.reject(new N0tsError('没有找到 OpenCode CLI', { code: 'opencode_missing', status: 503 }));
    return new Promise((resolve, reject) => {
      const child = spawn(this.binary, ['session', 'export', String(sessionId)], {
        cwd: workdir || process.cwd(),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code !== 0) {
          reject(new N0tsError(stderr.trim() || `OpenCode 导出失败（${code}）`, { code: 'opencode_export_failed', status: 502 }));
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch (err) {
          reject(new N0tsError(`OpenCode 导出不是合法 JSON：${err.message}`, { code: 'opencode_export_invalid', status: 502 }));
        }
      });
    });
  }
}
