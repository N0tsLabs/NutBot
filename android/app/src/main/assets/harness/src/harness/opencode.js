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
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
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

/** OpenCode 后台服务注册文件；CLI 自己也是从这里拿到地址和密码。 */
function serviceFile() {
  const base = process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state');
  return join(base, 'opencode', 'service.json');
}

function appendQuery(params, key, value) {
  if (value === undefined) return;
  if (value === null) return params.append(key, 'null');
  if (Array.isArray(value)) {
    for (const item of value) appendQuery(params, key, item);
    return;
  }
  if (typeof value === 'object') {
    for (const [child, item] of Object.entries(value)) appendQuery(params, `${key}[${child}]`, item);
    return;
  }
  params.append(key, String(value));
}

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.pdf': 'application/pdf',
};

/** 模仿 OpenCode CLI 的 --file：文本内联，图片/PDF 走 data URL。 */
function promptFilePart(file) {
  const bytes = readFileSync(file);
  const name = basename(file);
  const mime = MIME_BY_EXT[extname(file).toLowerCase()] || '';
  if (mime && (mime.startsWith('image/') || mime === 'application/pdf')) {
    return { attachment: { uri: `data:${mime};base64,${bytes.toString('base64')}`, name } };
  }
  return { text: `<file name="${name}">\n${bytes.toString('utf8')}\n</file>` };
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
    this.apiCheckedAt = 0;
    this.apiReady = false;
    this.serviceCache = null;
    this.serviceCachedAt = 0;
  }

  /** 同步探测；找到后缓存，避免每轮都跑 where/版本命令。 */
  detect(force = false) {
    const disabled = this.core?.state?.get?.('config/opencode/enabled', true) === false;
    if (disabled) {
      this.binary = '';
      this.version = '';
      this.checkedAt = Date.now();
      return this;
    }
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
      enabled: this.core?.state?.get?.('config/opencode/enabled', true) !== false,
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

  /** 读取 OpenCode 后台服务的地址和 Basic Auth。 */
  service() {
    if (this.serviceCache && Date.now() - this.serviceCachedAt < 10_000) return this.serviceCache;
    try {
      const info = JSON.parse(readFileSync(serviceFile(), 'utf8'));
      if (!info?.url || !info?.password) throw new Error('missing url/password');
      this.serviceCache = {
        url: String(info.url).replace(/\/$/, ''),
        headers: {
          authorization: 'Basic ' + Buffer.from(`opencode:${info.password}`).toString('base64'),
        },
      };
    } catch {
      this.serviceCache = null;
    }
    this.serviceCachedAt = Date.now();
    return this.serviceCache;
  }

  /** 后台服务可用时优先走 HTTP API，这样才能看到并回复权限请求。 */
  async apiAvailable(force = false) {
    if (this.core?.state?.get?.('config/opencode/enabled', true) === false) return false;
    if (!force && this.apiCheckedAt && Date.now() - this.apiCheckedAt < 10_000) return this.apiReady;
    const service = this.service();
    this.apiCheckedAt = Date.now();
    if (!service) return (this.apiReady = false);
    try {
      const res = await fetch(`${service.url}/api/info`, {
        headers: service.headers,
        signal: AbortSignal.timeout(1500),
      });
      this.apiReady = res.ok;
    } catch {
      this.apiReady = false;
    }
    return this.apiReady;
  }

  /**
   * @param {string} pathname
   * @param {{ method?: string, query?: Record<string, any>, body?: any, timeout?: number }} [options]
   */
  async api(pathname, { method = 'GET', query, body, timeout = 20_000 } = {}) {
    const service = this.service();
    if (!service) throw new N0tsError('OpenCode 后台服务没在运行', { code: 'opencode_service_missing', status: 503 });
    const url = new URL(service.url + pathname);
    for (const [key, value] of Object.entries(query || {})) appendQuery(url.searchParams, key, value);
    const res = await fetch(url, {
      method,
      headers: {
        ...service.headers,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new N0tsError(`OpenCode API ${method} ${pathname} 失败（${res.status}）：${text.slice(0, 300)}`, {
        code: 'opencode_api_failed',
        status: 502,
      });
    }
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  async apiCreateSession({ workdir, title, model }) {
    let permissions = null;
    if (process.env.N0TS_OPENCODE_PERMISSIONS) {
      try {
        const parsed = JSON.parse(process.env.N0TS_OPENCODE_PERMISSIONS);
        if (Array.isArray(parsed)) permissions = parsed;
      } catch {
        /* 测试用环境变量写错就忽略 */
      }
    }
    const result = await this.api('/api/session', {
      method: 'POST',
      body: {
        ...(title ? { title: String(title).slice(0, 80) } : {}),
        location: { directory: workdir },
        ...(model ? { model } : {}),
        ...(permissions ? { permissions } : {}),
      },
    });
    return result?.data || null;
  }

  async apiSession(sessionId) {
    const result = await this.api(`/api/session/${encodeURIComponent(sessionId)}`, { timeout: 10_000 });
    return result?.data || null;
  }

  async apiPrompt(sessionId, { text, files = [] }) {
    const parts = files.filter(Boolean).map((file) => promptFilePart(file));
    const inline = parts.filter((part) => part.text).map((part) => part.text);
    const attachments = parts.filter((part) => part.attachment).map((part) => part.attachment);
    const body = {
      text: [String(text || ''), ...inline].filter(Boolean).join('\n\n'),
      ...(attachments.length ? { files: attachments } : {}),
    };
    const result = await this.api(`/api/session/${encodeURIComponent(sessionId)}/prompt`, {
      method: 'POST',
      body,
      timeout: 30_000,
    });
    return result?.data || null;
  }

  async apiMessages(sessionId, limit = 100) {
    const result = await this.api(`/api/session/${encodeURIComponent(sessionId)}/message`, {
      query: { limit, order: 'desc' },
      timeout: 15_000,
    });
    return Array.isArray(result?.data) ? result.data : [];
  }

  async apiPermissions(workdir) {
    const result = await this.api('/api/permission/request', {
      query: { location: { directory: workdir } },
      timeout: 10_000,
    });
    return Array.isArray(result?.data) ? result.data : [];
  }

  apiReplyPermission(sessionId, requestId, decision, message = '') {
    return this.api(
      `/api/session/${encodeURIComponent(sessionId)}/permission/${encodeURIComponent(requestId)}/reply`,
      {
        method: 'POST',
        body: { decision, ...(message ? { message } : {}) },
        timeout: 15_000,
      },
    );
  }

  apiInterrupt(sessionId) {
    return this.api(`/api/session/${encodeURIComponent(sessionId)}/interrupt`, {
      method: 'POST',
      timeout: 10_000,
    }).catch(() => null);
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
    let nonJsonOut = [];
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
          nonJsonOut.push(text.replace(/\x1b\[[0-9;]*m/g, ''));
          if (nonJsonOut.length > 20) nonJsonOut.shift();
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
          error: error || stderr.trim() || (code !== 0 ? nonJsonOut.join(' · ').slice(-400) : ''),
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
