/**
 * 执行引擎服务：检测、配置、启动、事件归一化。
 *
 * 它只负责「把任务交给外部 CLI」，不改变 NutBot 的主助理、任务验收、
 * 记忆和多设备模型。任务会话仍然由 SessionService 管理。
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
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

const CACHE_TTL_MS = 60_000;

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
      icon: def.icon,
      color: def.color,
      adapter: def.adapter,
      builtin: Boolean(def.builtin),
      description: def.description || '',
      experimental: Boolean(def.experimental),
      capabilities: def.capabilities || {},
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
    return {
      ...this.capsule(def.id),
      installed: Boolean(detected.installed),
      enabled,
      available,
      version: String(detected.version || ''),
      binary: String(detected.binary || ''),
      error: String(detected.error || ''),
      defaultModel: configDefaultModel(def.id)
        || (['gemini', 'qwen'].includes(def.id) && this.core.state?.models?.()?.default
          ? `${this.core.state.models().default.provider}/${this.core.state.models().default.model}`
          : ''),
      install: def.install || null,
      installHint: workerInstallHint(def.id),
      isDefault: config.default === def.id,
    };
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
