/**
 * 执行引擎服务：检测、配置、启动、事件归一化。
 *
 * 它只负责「把任务交给外部 CLI」，不改变 NutBot 的主助理、任务验收、
 * 记忆和多设备模型。任务会话仍然由 SessionService 管理。
 */
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { N0tsError } from '../../core/errors.js';
import {
  defaultWorkerConfig,
  normalizeWorkerConfig,
  workerDefinitions,
  workerDefinition,
  workerLabel,
  workerIcon,
  workerColor,
  workerInstallHint,
} from './registry.js';
import { commandVersion, createLineReader, resolveExecutable, spawnProcess } from './process.js';
import { createJsonlParser } from './adapters/jsonl.js';

const CACHE_TTL_MS = 10 * 60_000;

function replaceAll(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (match, key) => (
    vars[key] === undefined || vars[key] === null ? match : String(vars[key])
  ));
}

function replaceArgs(args, vars) {
  return (args || []).map((item) => replaceAll(item, vars));
}

function permissionMode(autoApprove) {
  return autoApprove === true ? 'auto' : 'ask';
}

/** Codex / Kimi 的 JSONL 不一定报告模型；优先读它们自己的配置当展示值。 */
function configDefaultModel(id) {
  const readModel = (file, pattern) => {
    try {
      if (!existsSync(file)) return '';
      const text = readFileSync(file, 'utf8');
      return String(text.match(pattern)?.[1] || '').trim();
    } catch {
      return '';
    }
  };
  if (id === 'codex') {
    return readModel(join(homedir(), '.codex', 'config.toml'), /^\s*model\s*=\s*"([^"]+)"/m);
  }
  if (id === 'kimi') {
    return readModel(join(homedir(), '.kimi-code', 'config.toml'), /^\s*default_model\s*=\s*"([^"]+)"/m);
  }
  if (id === 'deepseek') {
    const home = join(homedir(), '.dsh', 'profiles');
    for (const profile of ['headless', 'web', 'desktop']) {
      const file = join(home, profile, 'cordis.patch.yml');
      const model = readModel(file, /id:\s*agent-default-model[\s\S]*?^\s*model:\s*([^\s#]+)/m);
      if (model) return model;
    }
  }
  return '';
}

function stderrError(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\x1b\[[0-9;]*m/g, '').trim())
    .filter(Boolean);
  const meaningful = lines.find((line) => (
    !/^\s*at\s+/.test(line)
    && /(error|failed|not logged|auth|invalid|missing|denied|timeout|refused|EACCES|ENOENT)/i.test(line)
  ));
  return meaningful || lines.slice(-4).join('\n');
}

function parseFinalJson(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    /* 不是单个 JSON，尝试最后一行 */
  }
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      return JSON.parse(lines[index]);
    } catch {
      /* continue */
    }
  }
  return null;
}

export class WorkerService {
  constructor({ core, logger }) {
    this.core = core;
    this.logger = logger;
    /** @type {Map<string, { at: number, installed: boolean, version: string, binary: string, error: string, resolved: any }>} */
    this.cache = new Map();
  }

  definitions() {
    return workerDefinitions();
  }

  config() {
    return normalizeWorkerConfig(this.core.state?.get?.('config/workers', defaultWorkerConfig()) || {});
  }

  configValue() {
    return this.core.state?.get?.('config/workers', defaultWorkerConfig()) || defaultWorkerConfig();
  }

  setEnabled(id, enabled) {
    const def = workerDefinition(id);
    if (!def || def.builtin) return this.status('builtin', true);
    const current = this.config();
    const next = normalizeWorkerConfig({
      ...current,
      enabled: { ...current.enabled, [def.id]: enabled !== false },
      updatedAt: new Date().toISOString(),
    });
    this.core.state.set('config/workers', next);
    // 兼容旧的 OpenCode 开关和 API。
    if (def.id === 'opencode') this.core.state.set('config/opencode/enabled', enabled !== false);
    this.cache.delete(def.id);
    this.core.kick?.();
    return this.status(def.id, true);
  }

  setDefault(id) {
    const def = workerDefinition(id);
    const current = this.config();
    const next = normalizeWorkerConfig({
      ...current,
      default: def && !def.builtin ? def.id : '',
      updatedAt: new Date().toISOString(),
    });
    this.core.state.set('config/workers', next);
    this.core.kick?.();
    return next.default;
  }

  label(id) {
    return workerLabel(id);
  }

  icon(id) {
    return workerIcon(id);
  }

  color(id) {
    return workerColor(id);
  }

  installHint(id) {
    return workerInstallHint(id);
  }

  capsule(id) {
    const def = workerDefinition(id) || workerDefinition('builtin');
    return {
      id: def.id,
      name: def.name,
      vendor: def.vendor,
      region: def.region || 'international',
      icon: def.icon,
      color: def.color,
      adapter: def.adapter,
      builtin: Boolean(def.builtin),
      description: def.description || '',
      experimental: Boolean(def.experimental),
      capabilities: def.capabilities || {},
    };
  }

  /** 检测本地登录/凭证状态：环境变量 → 本地凭证文件 → NutBot 本地网关。 */
  detectAuth(def, installed = false) {
    if (!def || def.builtin) {
      return { status: 'ready', label: '内置就绪', detail: '使用 NutBot 已配置模型', loginCommand: '', canLogin: false };
    }
    const spec = def.auth || {};
    const loginArgs = Array.isArray(spec.loginArgs) ? spec.loginArgs : [];
    const loginCommand = def.command
      ? [def.command, ...loginArgs].join(' ').trim()
      : '';
    const canLogin = Boolean(installed && def.command);

    if (!installed) {
      return { status: 'not_installed', label: '未安装', detail: '请先安装后再登录', loginCommand, canLogin: false };
    }

    // 1. 环境变量
    for (const key of spec.env || []) {
      if (process.env[key]) {
        return { status: 'api_key', label: '已配置 Key', detail: `环境变量 ${key}`, loginCommand, canLogin };
      }
    }

    // 2. 本地登录凭证 / 配置文件
    const home = homedir();
    for (const rel of spec.files || []) {
      const full = join(home, rel);
      try {
        if (existsSync(full)) {
          const st = statSync(full);
          if (st.isDirectory() || st.size > 2) {
            return { status: 'logged_in', label: '已登录/已配置', detail: `检测到 ~/${rel}`, loginCommand, canLogin };
          }
        }
      } catch {
        /* ignore */
      }
    }

    // 3. 本地模型网关兜底
    if (spec.gatewaySupported && this.core.state?.models?.()?.default) {
      return { status: 'gateway', label: '走本地网关', detail: '复用 NutBot 默认模型（:15722）', loginCommand, canLogin };
    }

    return {
      status: 'not_logged_in',
      label: '未检测到登录',
      detail: loginCommand ? `请运行 ${loginCommand} 完成登录` : '请按文档完成登录或配置 API Key',
      loginCommand,
      canLogin,
    };
  }

  /** 本机检测；60 秒缓存，避免设置页/列表每刷一次都跑 where。 */
  detect(id, force = false) {
    const def = workerDefinition(id);
    if (!def) return null;
    if (def.builtin) {
      return { installed: true, enabled: true, available: true, version: '', binary: '', error: '', resolved: null };
    }
    const hit = this.cache.get(def.id);
    if (!force && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit;

    let installed = false;
    let version = '';
    let binary = '';
    let error = '';
    let resolved = null;

    if (def.id === 'opencode') {
      const status = this.core.opencode?.status?.() || { installed: false, version: '', binary: '', enabled: true };
      installed = Boolean(status.installed);
      version = String(status.version || '');
      binary = String(status.binary || '');
      error = installed ? '' : '没有找到 OpenCode CLI';
      if (!installed) {
        const next = { at: Date.now(), installed, version, binary, error, resolved: null };
        this.cache.set(def.id, next);
        return next;
      }
    } else {
      resolved = resolveExecutable(def);
      installed = Boolean(resolved.command);
      binary = resolved.path || resolved.command || '';
      if (installed) {
        const check = commandVersion(resolved, def.detectArgs || ['--version']);
        version = check.value;
        error = check.error;
      } else {
        error = `没有找到 ${def.command}`;
      }
    }

    const next = { at: Date.now(), installed, version, binary, error, resolved };
    this.cache.set(def.id, next);
    return next;
  }

  status(id, force = false) {
    const def = workerDefinition(id);
    if (!def) return null;
    const detected = /** @type {any} */ (this.detect(def.id, force) || {});
    const config = this.config();
    const enabled = def.builtin
      ? true
      : (config.enabled[def.id] !== false)
        && (def.id !== 'opencode' || this.core.state?.get?.('config/opencode/enabled', true) !== false);
    const available = def.builtin || (detected.installed && enabled);
    const auth = this.detectAuth(def, Boolean(detected.installed));
    return {
      ...this.capsule(def.id),
      installed: Boolean(detected.installed),
      enabled,
      available,
      version: String(detected.version || ''),
      binary: String(detected.binary || ''),
      error: String(detected.error || ''),
      auth,
      canInstall: Boolean(!detected.installed && (def.install?.npm || def.install?.pip || def.install?.script)),
      defaultModel: configDefaultModel(def.id)
        || (['gemini', 'qwen'].includes(def.id) && this.core.state?.models?.()?.default
          ? `${this.core.state.models().default.provider}/${this.core.state.models().default.model}`
          : ''),
      install: def.install || null,
      installHint: workerInstallHint(def.id),
      isDefault: config.default === def.id,
    };
  }

  /** 在本机执行 CLI 安装（npm / pip / script）。 */
  async install(id) {
    const def = workerDefinition(id);
    if (!def || def.builtin) throw new N0tsError('内置执行器无需安装', { code: 'bad_worker', status: 400 });
    const spec = def.install || {};
    const isWin = process.platform === 'win32';
    let command = '';
    let args = [];
    let shell = false;

    if (spec.npm) {
      command = isWin ? 'npm.cmd' : 'npm';
      args = ['install', '-g', spec.npm];
      shell = isWin;
    } else if (spec.pip) {
      command = isWin ? 'pip' : 'pip3';
      args = ['install', '-U', spec.pip];
      shell = isWin;
    } else if (spec.script) {
      if (isWin && /irm\s+/i.test(spec.script)) {
        command = 'powershell.exe';
        args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', spec.script];
      } else {
        command = isWin ? 'cmd.exe' : 'sh';
        args = isWin ? ['/c', spec.script] : ['-c', spec.script];
      }
    } else {
      throw new N0tsError(`${def.name} 暂不支持自动安装，请前往官网手动安装：${spec.url || ''}`, {
        code: 'install_unsupported',
        status: 400,
      });
    }

    const result = await new Promise((resolvePromise) => {
      let stdout = '';
      let stderr = '';
      const child = spawn(command, args, { windowsHide: true, shell });
      const timer = setTimeout(() => {
        try { child.kill(); } catch { /* ignore */ }
        resolvePromise({ ok: false, code: -1, stdout, stderr: `${stderr}\n安装超时（180s）`.trim() });
      }, 180_000);
      child.stdout?.on('data', (chunk) => { stdout += String(chunk); });
      child.stderr?.on('data', (chunk) => { stderr += String(chunk); });
      child.on('error', (err) => {
        clearTimeout(timer);
        resolvePromise({ ok: false, code: -1, stdout, stderr: err.message });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolvePromise({ ok: code === 0, code: code ?? -1, stdout, stderr });
      });
    });

    this.cache.delete(def.id);
    const worker = this.status(def.id, true);
    return {
      ok: Boolean(result.ok && worker?.installed),
      code: result.code,
      output: `${result.stdout}\n${result.stderr}`.trim().slice(-2000),
      worker,
    };
  }

  /** 拉起交互式终端窗口执行 CLI 登录流程，方便用户完成浏览器 OAuth。 */
  launchLogin(id) {
    const def = workerDefinition(id);
    if (!def || def.builtin) throw new N0tsError('内置执行器无需登录', { code: 'bad_worker', status: 400 });
    const status = this.status(def.id, true);
    if (!status?.installed) throw new N0tsError(`${def.name} 尚未安装，请先安装`, { code: 'worker_not_installed', status: 400 });

    const loginArgs = Array.isArray(def.auth?.loginArgs) ? def.auth.loginArgs : [];
    const cmdLine = [def.command, ...loginArgs].join(' ').trim();
    try {
      if (process.platform === 'win32') {
        const child = spawn('cmd.exe', ['/c', 'start', `"${def.name} 登录"`, 'cmd.exe', '/k', cmdLine], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        });
        child.unref();
      } else if (process.platform === 'darwin') {
        const child = spawn('osascript', ['-e', `tell application "Terminal" to do script "${cmdLine.replace(/"/g, '\\"')}"`], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
      } else {
        const child = spawn('x-terminal-emulator', ['-e', cmdLine], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
      }
      return { ok: true, launched: true, command: cmdLine, worker: status };
    } catch (err) {
      return { ok: false, launched: false, command: cmdLine, error: err.message, worker: status };
    }
  }

  list({ force = false } = {}) {
    return this.definitions()
      .map((def) => this.status(def.id, force))
      .filter(Boolean)
      .sort((left, right) => {
        if (left.id === 'builtin') return -1;
        if (right.id === 'builtin') return 1;
        return Number(right.available) - Number(left.available) || left.name.localeCompare(right.name, 'zh-CN');
      });
  }

  available(id) {
    if (!id) return false;
    if (id === 'builtin') return true;
    const status = this.status(id);
    return Boolean(status?.available);
  }

  /** 任务/员工没有明确引擎时的选择：显式 → 员工 → 设置默认 → 内置。 */
  resolve(preferred = '', { employee = null } = {}) {
    const explicit = workerDefinition(preferred);
    if (explicit && this.available(explicit.id)) return explicit.id;
    const employeeEngine = workerDefinition(employee?.engine);
    if (employeeEngine && employeeEngine.id !== 'builtin' && this.available(employeeEngine.id)) return employeeEngine.id;
    const config = this.config();
    if (config.default && this.available(config.default)) return config.default;
    return '';
  }

  models(id, { force = false } = {}) {
    const def = workerDefinition(id);
    if (!def) return [];
    if (def.id === 'opencode') return this.core.opencode?.models?.(force) || [];
    return [];
  }

  buildPromptContext(session, { note = '', continuation = false } = {}) {
    const persona = this.core.state?.personaPrompt?.() || '';
    const memory = this.core.state?.memory?.prompt?.(1200) || '';
    const employee = this.core.team?.get?.(session.employeeId);
    const employeePrompt = this.core.team?.prompt?.(employee) || '';
    const checklist = Array.isArray(session.acceptanceChecks) && session.acceptanceChecks.length
      ? session.acceptanceChecks.map((item, index) => `${index + 1}. ${item.item}`).join('\n')
      : '';
    return [
      persona ? `<n0ts_persona>\n${persona}\n</n0ts_persona>` : '',
      memory ? `<n0ts_memory>\n${memory}\n</n0ts_memory>` : '',
      employeePrompt ? `<n0ts_employee>\n${employeePrompt}\n</n0ts_employee>` : '',
      continuation ? `继续任务《${session.title}》。` : `任务：${session.title}`,
      `目标：${session.objective}`,
      session.acceptance ? `验收标准：\n${session.acceptance}` : '',
      checklist ? `验收清单：\n${checklist}` : '',
      session.workdir ? `工作目录：${session.workdir}` : '',
      session.device ? `目标设备：${session.device}` : '',
      session.lastLine ? `最近进展：${session.lastLine}` : '',
      note ? `主助理指示：${note}` : '',
      continuation
        ? '不要重复已经完成的工作；先看当前状态，再做下一步；改完必须验证。'
        : '直接动手，不要只给方案。先读项目，再改；改完运行测试/构建/类型检查，失败就修到通过。',
      '只改和任务相关的文件，不要修改工作目录外的文件。',
      '完成后用一段话总结：改了哪些文件、运行了什么命令、结果是什么、还有什么风险。',
    ].filter(Boolean).join('\n\n');
  }

  buildArgs(def, { sessionId, resume = false, continueSession = false, prompt, model, autoApprove, cwd }) {
    const vars = { sessionId: sessionId || '', prompt: prompt || '', model: model || '', cwd: cwd || '' };
    const useResume = Boolean(resume && sessionId);
    let args = replaceArgs(useResume && def.resumeArgs?.length ? def.resumeArgs : (def.runArgs || []), vars);

    if (useResume && def.resumeFlag && !(def.resumeArgs?.length)) {
      args.push(...replaceArgs(def.resumeFlag, vars));
    }
    if (!useResume && continueSession && def.continueFlag) {
      args.push(...replaceArgs(def.continueFlag, vars));
    }
    if (!useResume && def.sessionFlag && def.supportsNewSessionId && sessionId) {
      args.push(...replaceArgs(def.sessionFlag, vars));
    }
    if (model && def.modelFlag) {
      args.push(...replaceArgs(def.modelFlag, vars));
    }
    if (def.cwdFlag) {
      args.push(...replaceArgs(def.cwdFlag, vars));
    }
    const mode = permissionMode(autoApprove);
    args.push(...replaceArgs(def.permission?.[mode] || [], vars));
    if (def.gatewayArgs && this.core.gateway?.running) {
      args.push(...replaceArgs(def.gatewayArgs, {
        ...vars,
        gatewayUrl: this.core.gateway.url,
        gatewayKey: this.core.gateway.token || 'n0ts-gateway',
      }));
    }

    if (def.promptMode === 'positional') {
      args.push(prompt || '');
    } else if (def.promptMode === 'stdin' && def.stdinMarker) {
      args.push(def.stdinMarker);
    } else if (def.promptMode === 'prompt-flag') {
      args.push(def.promptFlag || '-p', prompt || '');
    }
    return args.filter((item) => item !== undefined && item !== null && item !== '');
  }

  envFor(def, autoApprove) {
    const env = { NO_COLOR: '1', FORCE_COLOR: '0', CI: '1' };
    if (def.envPermission) {
      env.DSH_PERMISSION_MODE = def.envPermission[permissionMode(autoApprove)] || 'workspace-write';
    }
    const gateway = this.core.gateway;
    if (gateway?.running) {
      const key = gateway.token || 'n0ts-gateway';
      if (def.id === 'gemini') {
        env.GOOGLE_GEMINI_BASE_URL = gateway.url;
        env.GEMINI_API_KEY = key;
        env.GOOGLE_GENAI_USE_VERTEXAI = 'false';
        env.GOOGLE_GENAI_USE_GCA = 'false';
        try {
          const dir = this.core.paths?.dataDir;
          if (dir) {
            const home = join(dir, 'gemini-home');
            const settingsDir = join(home, '.gemini');
            mkdirSync(settingsDir, { recursive: true });
            const settingsFile = join(settingsDir, 'settings.json');
            if (!existsSync(settingsFile)) {
              writeFileSync(settingsFile, JSON.stringify({
                security: { auth: { selectedType: 'gemini-api-key' } },
              }, null, 2) + '\n', 'utf8');
            }
            // 用独立的 HOME，避免把用户自己的 Gemini 登录态/配置改掉。
            env.USERPROFILE = home;
            env.HOME = home;
            env.HOMEDRIVE = home.slice(0, 2);
            env.HOMEPATH = home.slice(2);
          }
        } catch {
          /* 设置文件写失败时仍可依赖用户自己的 Gemini 配置 */
        }
      }
      if (def.id === 'qwen') {
        env.OPENAI_API_KEY = key;
        env.OPENAI_BASE_URL = `${gateway.url}/v1`;
      }
    }
    return env;
  }

  async run(id, input = {}) {
    const def = workerDefinition(id);
    if (!def) throw new N0tsError(`没有这个执行引擎：${id}`, { code: 'worker_unknown', status: 400 });
    if (def.adapter === 'builtin') {
      throw new N0tsError('内置执行器不需要走外部 Worker', { code: 'worker_builtin', status: 400 });
    }
    if (def.id === 'opencode') {
      return this.runOpenCode(def, input);
    }
    const status = this.status(def.id);
    if (!status?.available) {
      throw new N0tsError(`${def.name} 不可用：${status?.error || '未安装或已停用'}`, {
        code: 'worker_unavailable',
        status: 503,
      });
    }
    return def.adapter === 'plain'
      ? this.runPlain(def, input)
      : this.runJsonl(def, input);
  }

  async runOpenCode(def, input = {}) {
    // 兼容直接调用；SessionService 仍使用原有的 API/CLI 双模式分支。
    return this.core.opencode.run({
      taskId: input.taskId,
      workdir: input.workdir,
      sessionId: input.sessionId,
      title: input.title,
      prompt: input.prompt,
      files: input.files || [],
      model: input.model,
      auto: input.autoApprove === true,
      signal: input.signal,
      onEvent: input.onEvent,
    });
  }

  async runJsonl(def, input = {}) {
    const resolved = this.detect(def.id)?.resolved || resolveExecutable(def);
    if (!resolved.command) {
      throw new N0tsError(`没有找到 ${def.name} 的可执行文件`, { code: 'worker_missing', status: 503 });
    }

    let sessionId = String(input.sessionId || '');
    if (!sessionId && def.supportsNewSessionId && def.sessionFlag) sessionId = randomUUID();
    const args = this.buildArgs(def, {
      sessionId,
      resume: Boolean(input.sessionId),
      continueSession: Boolean(input.continueSession),
      prompt: input.prompt,
      model: input.model,
      autoApprove: input.autoApprove,
      cwd: input.workdir,
    });
    const parser = createJsonlParser(def.parser || 'generic');
    let rawStdout = '';
    let parserError = '';
    const emitted = [];
    const onEvent = (event) => {
      if (!event || event.type === 'done') return;
      if (event.type === 'error' && event.message) parserError = String(event.message);
      emitted.push(event);
      input.onEvent?.(event);
    };
    const reader = createLineReader((line) => {
      for (const event of parser.feed(line)) onEvent(event);
    });
    // 换一个带缓冲的 parser：仍然用同一个 parser，但把 raw 文本也留下兜底。
    const result = await spawnProcess({
      command: resolved.command,
      args: [...(resolved.prefixArgs || []), ...args],
      cwd: input.workdir,
      env: this.envFor(def, input.autoApprove),
      input: def.promptMode === 'stdin' ? String(input.prompt || '') : undefined,
      signal: input.signal,
      timeoutMs: Number(input.timeoutMs) || 30 * 60 * 1000,
      onStdout: (text) => {
        rawStdout += text;
        reader.push(text);
      },
      onStderr: (text) => {
        this.logger?.debug?.('worker stderr', { engine: def.id, text: String(text).slice(0, 500) });
      },
    });
    reader.flush();
    for (const event of parser.flush()) onEvent(event);

    const parsed = parser.result();
    const ok = result.exitCode === 0 && !result.timedOut && !input.signal?.aborted && (parsed.done ? parsed.done.ok : true);
    let lastText = parsed.lastText || '';
    if (!lastText && rawStdout.trim() && !/^[\[{]/.test(rawStdout.trim())) {
      lastText = rawStdout.trim();
      onEvent({ type: 'text', text: lastText });
    }
    const error = !ok
      ? (result.timedOut ? '执行超时，已终止' : '')
        || parserError
        || (parsed.done?.text && parsed.done.ok === false ? parsed.done.text : '')
        || result.error
        || stderrError(result.stderr)
        || `退出码 ${result.exitCode}`
      : '';
    if (!ok && error && !parserError) onEvent({ type: 'error', message: error });
    input.onEvent?.({ type: 'done', ok, text: lastText || error || '' });

    return {
      ok,
      stopped: Boolean(input.signal?.aborted),
      exitCode: result.exitCode,
      sessionId: parsed.sessionId || sessionId,
      model: (parsed.model && !/^(auto|default|unknown)$/i.test(parsed.model))
        ? parsed.model
        : (input.model || ''),
      lastText,
      usage: parsed.usage || { input: 0, output: 0, cost: 0 },
      error,
      engine: def.id,
    };
  }

  async runPlain(def, input = {}) {
    const resolved = this.detect(def.id)?.resolved || resolveExecutable(def);
    if (!resolved.command) {
      throw new N0tsError(`没有找到 ${def.name} 的可执行文件`, { code: 'worker_missing', status: 503 });
    }
    const args = this.buildArgs(def, {
      sessionId: '',
      resume: false,
      continueSession: Boolean(input.continueSession),
      prompt: input.prompt,
      model: input.model,
      autoApprove: input.autoApprove,
      cwd: input.workdir,
    });
    let stdout = '';
    const result = await spawnProcess({
      command: resolved.command,
      args: [...(resolved.prefixArgs || []), ...args],
      cwd: input.workdir,
      env: this.envFor(def, input.autoApprove),
      input: def.promptMode === 'stdin' ? String(input.prompt || '') : undefined,
      signal: input.signal,
      timeoutMs: Number(input.timeoutMs) || 30 * 60 * 1000,
      onStdout: (text) => { stdout += text; },
      onStderr: (text) => {
        this.logger?.debug?.('worker stderr', { engine: def.id, text: String(text).slice(0, 500) });
      },
    });
    const json = def.parser === 'json' ? parseFinalJson(stdout) : null;
    const text = String(
      json?.output
      ?? json?.result
      ?? json?.text
      ?? json?.message
      ?? stdout
      ?? '',
    ).trim();
    if (text) input.onEvent?.({ type: 'text', text });
    if (json?.usage) input.onEvent?.({ type: 'usage', ...json.usage });
    const ok = result.exitCode === 0 && !result.timedOut && !input.signal?.aborted && (!json?.status || !/fail|error/i.test(String(json.status)));
    const error = ok
      ? ''
      : (result.timedOut ? '执行超时，已终止' : '')
        || json?.error?.message || json?.error || result.error
        || stderrError(result.stderr)
        || `退出码 ${result.exitCode}`;
    if (!ok && error) input.onEvent?.({ type: 'error', message: String(error) });
    return {
      ok,
      stopped: Boolean(input.signal?.aborted),
      exitCode: result.exitCode,
      sessionId: '',
      model: json?.model?.modelId || json?.model || input.model || '',
      lastText: text,
      usage: json?.usage || { input: 0, output: 0, cost: 0 },
      error: String(error || ''),
      engine: def.id,
    };
  }

  /** 给 UI 用的引擎选择列表。 */
  options() {
    return this.list().map((item) => ({
      id: item.id,
      name: item.name,
      icon: item.icon,
      color: item.color,
      available: item.available,
      enabled: item.enabled,
      builtin: item.id === 'builtin',
      version: item.version,
    }));
  }

  /** 真实端到端连通性测试：检测安装、鉴权，并实际发一条极简探活指令验证 Harness 是否畅通。 */
  async testWorker(id) {
    const started = Date.now();
    const def = workerDefinition(id);
    if (!def) {
      return { ok: false, id, latencyMs: 0, error: `未知引擎：${id}` };
    }
    if (def.builtin) {
      const models = this.core.state?.models?.();
      const hasDefault = Boolean(models?.default?.provider && models?.default?.model);
      return {
        ok: hasDefault,
        id: 'builtin',
        latencyMs: Date.now() - started,
        detail: hasDefault ? `就绪 · ${models.default.model}` : '',
        error: hasDefault ? '' : '尚未配置默认对话模型',
      };
    }
    const st = this.status(def.id, true);
    if (!st?.installed) {
      return { ok: false, id: def.id, latencyMs: Date.now() - started, error: '本机未安装该 CLI' };
    }
    const authStatus = st.auth?.status || '';
    if (authStatus && !['logged_in', 'api_key', 'gateway', 'ready'].includes(authStatus)) {
      return {
        ok: false,
        id: def.id,
        latencyMs: Date.now() - started,
        error: st.auth?.detail || '尚未登录或配置鉴权',
      };
    }
    try {
      const res = await this.run(def.id, {
        prompt: 'Reply with OK only.',
        workdir: tmpdir(),
        autoApprove: false,
        timeoutMs: 45_000,
      });
      const latencyMs = Date.now() - started;
      if (res?.ok) {
        const modelTag = res.model ? ` · ${res.model}` : '';
        return {
          ok: true,
          id: def.id,
          latencyMs,
          detail: `通畅${modelTag}`,
          sample: String(res.lastText || '').slice(0, 80),
        };
      }
      return {
        ok: false,
        id: def.id,
        latencyMs,
        error: String(res?.error || '执行未返回有效结果').slice(0, 220),
      };
    } catch (err) {
      return {
        ok: false,
        id: def.id,
        latencyMs: Date.now() - started,
        error: String(err?.message || err).slice(0, 220),
      };
    }
  }

  /** 一键修复或重装异常 Harness（如 OpenCode 损坏数据库自动备份重建 + 重装），完成后自动复测。 */
  async repairWorker(id) {
    const def = workerDefinition(id);
    if (!def || def.builtin) {
      throw new N0tsError(`不支持修复该引擎：${id || '(空)'}`, { code: 'worker_repair_unsupported', status: 400 });
    }
    const actions = [];
    if (def.id === 'opencode') {
      const dbDir = join(homedir(), '.local', 'share', 'opencode');
      const dbFile = join(dbDir, 'opencode.db');
      if (existsSync(dbFile)) {
        const bak = join(dbDir, `opencode.db.bak-${Date.now()}`);
        try {
          renameSync(dbFile, bak);
          actions.push(`已备份损坏数据库至 ${bak}`);
        } catch {
          try { rmSync(dbFile, { force: true }); actions.push('已清理损坏数据库'); } catch { /* ignore */ }
        }
        for (const ext of ['-wal', '-shm']) {
          try { rmSync(`${dbFile}${ext}`, { force: true }); } catch { /* ignore */ }
        }
      }
    }
    // 如果未安装或不是单纯数据库问题，执行重装
    if (!this.status(def.id, true)?.installed || (def.id !== 'opencode' && def.install?.npm)) {
      const inst = await this.install(def.id);
      actions.push(inst?.ok ? '已重新安装 CLI' : `重装提示：${inst?.error || '未完成'}`);
    }
    this.detect(def.id, true);
    const test = await this.testWorker(def.id);
    return {
      ok: Boolean(test?.ok),
      id: def.id,
      actions,
      test,
      workers: this.list({ force: false }),
    };
  }

  /** 检测结果只在本机；用于诊断和“测试”按钮。 */
  diagnose(id) {
    const status = this.status(id, true);
    const def = workerDefinition(id);
    let resolved = null;
    if (def && !def.builtin && def.id !== 'opencode') resolved = this.detect(id, true)?.resolved || resolveExecutable(def);
    return {
      ...status,
      command: resolved?.command || '',
      argsPrefix: resolved?.prefixArgs || [],
      binaryExists: Boolean(status?.binary && existsSync(status.binary)),
    };
  }
}
