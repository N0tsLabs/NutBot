/**
 * 设备本地工具：读写文件、执行命令。
 *
 * 这些函数只在「目标设备」上运行。协调者通过 /api/device/exec 调用，
 * 是否批准由协调者那边先问用户；设备这里仍然执行自己的策略（黑名单不可绕过）。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, resolve } from 'node:path';
import { N0tsError } from '../core/errors.js';
import { compilePolicy, evaluatePolicy } from '../core/policy.js';
import { createLocalTools, createPathGuard } from './tools.js';
import { killTree } from './executors/process.js';
import { deriveSecretKeys, openBufferWithKeys } from '../core/secrets.js';

const MAX_WRITE_BYTES = 256 * 1024;
const MAX_OUTPUT = 64 * 1024;
/** 跨设备复制单文件上限（base64 后约 2.7MB，仍在通道 body 限制内）。 */
const MAX_COPY_BYTES = 2 * 1024 * 1024;

function clamp(text) {
  return text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n…（输出已截断）` : text;
}

function runShell(command, options = {}) {
  const cwd = options.cwd
    ? (isAbsolute(options.cwd) ? options.cwd : resolve(options.cwd))
    : options.fallbackCwd || homedir();
  const timeoutMs = Math.min(900, Math.max(1, Number(options.timeoutSec) || 60)) * 1000;
  return new Promise((resolvePromise) => {
    const started = Date.now();
    // Windows 默认走 PowerShell：模型更常写 Move-Item / New-Item 这类命令，
    // cmd.exe 会直接报「不是内部或外部命令」。macOS/Linux 仍走系统 shell。
    const spawnOptions = {
      cwd,
      windowsHide: true,
      env: process.env,
      // POSIX 上必须自建进程组，killTree 才能把整棵进程树一起终止。
      detached: process.platform !== 'win32',
    };
    const child = process.platform === 'win32'
      ? spawn(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-Command',
            `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[Console]::OutputEncoding; ${command}`,
          ],
          spawnOptions,
        )
      : spawn(command, { ...spawnOptions, shell: true });
    let stdout = '';
    let stderr = '';
    let done = false;
    const finish = (code, timedOut = false, error = '') => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      options.signal?.removeEventListener?.('abort', onAbort);
      resolvePromise({
        code,
        timedOut,
        error: error || undefined,
        durationMs: Date.now() - started,
        stdout: clamp(stdout),
        stderr: clamp(stderr),
      });
    };
    const onAbort = () => {
      killTree(child, 'SIGKILL');
      finish(null, false, '任务已取消');
    };
    options.signal?.addEventListener?.('abort', onAbort, { once: true });
    if (options.signal?.aborted) onAbort();
    const timer = setTimeout(() => {
      killTree(child, 'SIGKILL');
      finish(null, true);
    }, timeoutMs);
    child.stdout?.on('data', (chunk) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      stderr += err.message;
      finish(null);
    });
    child.on('close', (code) => finish(code));
  });
}

export function createDeviceTools({ core }) {
  const local = createLocalTools({ core });
  const guard = createPathGuard(core);
  const secretKeys = deriveSecretKeys(core?.settings);

  return {
    list_dir: {
      ...local.list_dir,
      async run(args) {
        return local.list_dir.run(args);
      },
    },
    read_file: {
      ...local.read_file,
      async run(args) {
        return local.read_file.run(args);
      },
    },
    edit_file: {
      ...local.edit_file,
      async run(args, context = {}) {
        return local.edit_file.run(args, context);
      },
    },
    grep: {
      ...local.grep,
      async run(args) {
        return local.grep.run(args);
      },
    },
    glob: {
      ...local.glob,
      async run(args) {
        return local.glob.run(args);
      },
    },

    write_file: {
      description: '把一个文本文件写到本机。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '绝对路径' },
          content: { type: 'string', description: '文件内容' },
        },
        required: ['path', 'content'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const path = String(args?.path || '').trim();
        // 参数被截断/模型只给了 raw 时，不能把 cwd 当成文件路径去写。
        if (!path) throw new N0tsError('write_file 需要完整的 path', { code: 'tool_bad_args', status: 400 });
        const target = guard.assertWritable(path);
        const content = String(args?.content ?? '');
        if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
          throw new N0tsError('文件太大，P1 限制 256KB', { code: 'tool_too_large', status: 400 });
        }
        const before = await core?.fileHistory?.snapshot?.(target).catch(() => null);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content, 'utf8');
        const after = await core?.fileHistory?.snapshot?.(target).catch(() => null);
        const record = core?.fileHistory?.record?.({
          path: target,
          before,
          after,
          tool: 'write_file',
          mode: 'write',
          context,
        });
        core?.audit?.append?.({ actor: context?.actor || 'local', action: 'device.write_file', target, detail: { bytes: Buffer.byteLength(content), historyId: record?.id } });
        return { path: target, bytes: Buffer.byteLength(content), ...(record ? { historyId: record.id } : {}) };
      },
    },

    run: {
      description: '在本机执行一条命令（Windows 默认 PowerShell，macOS/Linux 默认 shell）。',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: '要执行的命令' },
          cwd: { type: 'string', description: '工作目录（可选）' },
          timeoutSec: { type: 'number', description: '超时秒数（默认 60，最大 900）' },
        },
        required: ['command'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const command = String(args?.command || '').trim();
        if (!command) throw new N0tsError('命令不能为空', { code: 'tool_bad_args', status: 400 });

        const policy = compilePolicy(core.state.policy());
        const decision = evaluatePolicy(policy, { executor: 'shell', command });
        if (decision.decision === 'deny') {
          throw new N0tsError(`被安全策略拦截：${decision.reason}`, { code: 'policy_denied', status: 403 });
        }
        // ask（未命中 allow 白名单 / 策略要求人工确认）必须真的阻塞：
        // 协调者已经问过用户的调用带 approved=true；否则在本机走同一套审批事件，
        // 由 /api/chat/approve 决定放行还是拒绝。
        if (decision.decision === 'ask' && context?.approved !== true && core.state?.get?.('config/autoApprove', false) !== true) {
          const approval = typeof core.chat?.requestApproval === 'function'
            ? await core.chat.requestApproval({
              tool: 'run',
              args: { command: command.slice(0, 500), cwd: args?.cwd || '', device: core.settings?.device?.name || '' },
            })
            : { approved: false };
          if (!approval?.approved) {
            throw new N0tsError(`命令需要人工批准：${decision.reason}`, { code: 'approval_required', status: 403 });
          }
        }

        const result = await runShell(command, {
          cwd: args?.cwd,
          timeoutSec: args?.timeoutSec,
          fallbackCwd: core?.paths?.home,
          signal: context?.signal,
        });
        core?.audit?.append?.({
          actor: context?.actor || 'local',
          action: 'device.run',
          target: command.slice(0, 120),
          ok: result.code === 0,
          detail: { code: result.code, durationMs: result.durationMs, cwd: args?.cwd || core?.paths?.home || homedir() },
        });
        return result;
      },
    },

    builtin_browser: {
      description: '操作本机内置浏览器（桌面版）。动作：navigate/snapshot/click/fill/inspect/screenshot/status/close。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['navigate', 'snapshot', 'click', 'fill', 'inspect', 'screenshot', 'status', 'close', 'back', 'forward', 'reload'] },
          url: { type: 'string' },
          ref: { type: 'string', description: 'snapshot 返回的元素 ref，例如 e1' },
          selector: { type: 'string', description: 'CSS 选择器（没有 ref 时用）' },
          value: { type: 'string', description: 'fill 的文本' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const bridge = core?.builtinBrowser;
        if (!bridge?.available) {
          throw new N0tsError('内置浏览器只在桌面版可用', { code: 'builtin_browser_unavailable', status: 503 });
        }
        const action = String(args.action || '').toLowerCase();
        if (action === 'navigate') return bridge.navigate(String(args.url || ''));
        if (action === 'snapshot') return bridge.snapshot();
        if (action === 'inspect') return bridge.inspect(String(args.selector || args.ref || ''));
        if (action === 'screenshot') return bridge.screenshot();
        if (action === 'status') return bridge.status();
        if (action === 'close') return bridge.close();
        if (action === 'click') return bridge.click(String(args.ref || args.selector || ''));
        if (action === 'fill') return bridge.fill(String(args.ref || args.selector || ''), String(args.value ?? ''));
        if (['back', 'forward', 'reload'].includes(action)) return bridge[action]();
        throw new N0tsError(`不支持的内置浏览器动作：${action}`, { code: 'tool_bad_args', status: 400 });
      },
    },

    browse: {
      description: '通过本机的 OpenCode Browse MCP 操作真实浏览器（navigate/snapshot/click/fill/screenshot/status/tabs）。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['navigate', 'snapshot', 'click', 'fill', 'screenshot', 'status', 'tabs'] },
          args: { type: 'object' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!core?.mcp?.call) throw new N0tsError('MCP 还没准备好', { code: 'mcp_missing', status: 503 });
        const action = String(args.action || '').trim();
        if (!['navigate', 'snapshot', 'click', 'fill', 'screenshot', 'status', 'tabs'].includes(action)) {
          throw new N0tsError(`不支持的 Browse 动作：${action}`, { code: 'tool_bad_args', status: 400 });
        }
        return core.mcp.call('browse', action, args.args || {});
      },
    },

    exists: {
      description: '检查本机某个路径是否存在。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
        additionalProperties: false,
      },
      async run(args) {
        return { path: String(args?.path || ''), exists: existsSync(String(args?.path || '')) };
      },
    },

    /**
     * 二进制安全的读取/写入：跨设备复制文件时用，不经过「文本」假设。
     * 只在本机执行，由协调者（本机或远端）调用。
     */
    read_base64: {
      description: '读取本机一个文件，以 base64 返回（用于跨设备复制二进制文件）。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: '绝对路径' } },
        required: ['path'],
        additionalProperties: false,
      },
      async run(args) {
        const target = guard.assertReadable(String(args?.path || ''));
        if (!existsSync(target)) throw new N0tsError(`文件不存在：${target}`, { code: 'tool_not_found', status: 404 });
        const info = statSync(target);
        if (info.isDirectory()) throw new N0tsError(`这是目录，不是文件：${target}`, { code: 'tool_is_dir', status: 400 });
        if (info.size > MAX_COPY_BYTES) {
          throw new N0tsError(
            `文件超过 ${Math.round(MAX_COPY_BYTES / 1024 / 1024)}MB，暂不支持跨设备复制`,
            { code: 'file_too_large', status: 400 },
          );
        }
        const raw = readFileSync(target);
        const plain = secretKeys.length ? openBufferWithKeys(raw, secretKeys) : raw;
        return { path: target, bytes: plain.length, base64: plain.toString('base64') };
      },
    },

    write_base64: {
      description: '把 base64 内容写成本机文件（用于接收其它电脑发来的文件）。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '绝对路径' },
          base64: { type: 'string', description: '文件内容的 base64' },
        },
        required: ['path', 'base64'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const target = guard.assertWritable(String(args?.path || ''));
        const buffer = Buffer.from(String(args?.base64 || ''), 'base64');
        if (buffer.length > MAX_COPY_BYTES) {
          throw new N0tsError(
            `文件超过 ${Math.round(MAX_COPY_BYTES / 1024 / 1024)}MB，暂不支持跨设备复制`,
            { code: 'file_too_large', status: 400 },
          );
        }
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, buffer);
        core?.audit?.append?.({
          actor: context?.actor || 'local',
          action: 'device.write_base64',
          target,
          detail: { bytes: buffer.length },
        });
        return { path: target, bytes: buffer.length };
      },
    },
  };
}
