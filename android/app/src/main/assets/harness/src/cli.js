/**
 * 坚果助手命令行。
 *
 * 桌面应用才是主入口，CLI 面向三类场景：
 *   1. 在服务器/无界面机器上跑同一个 Harness（`n0ts serve`）；
 *   2. 装完应用后快速验证（`n0ts doctor`、`n0ts task`）；
 *   3. 自动化脚本调用（`--json`）。
 */
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  VERSION,
  loadLocalSettings,
  n0tsPaths,
  resolveHomeDir,
} from './core/config.js';
import { HarnessCore } from './harness/core.js';
import { startHarness } from './harness/server.js';
import { exportHarness, importHarness } from './core/backup.js';
import { MemoryService } from './memory/service.js';
import { createLogger } from './core/logger.js';
import { N0tsError } from './core/errors.js';

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IS_TTY = process.stdout.isTTY;
const paint = (code) => (text) => (IS_TTY ? `\x1b[${code}m${text}\x1b[0m` : String(text));
const c = { dim: paint(90), red: paint(31), green: paint(32), yellow: paint(33), cyan: paint(36), bold: paint(1) };

const STATUS_COLOR = {
  succeeded: c.green,
  failed: c.red,
  timeout: c.red,
  rejected: c.red,
  canceled: c.dim,
  running: c.cyan,
  queued: c.yellow,
  awaiting_approval: c.yellow,
};
const STATUS_LABEL = {
  queued: '排队中',
  awaiting_approval: '待批准',
  running: '执行中',
  succeeded: '成功',
  failed: '失败',
  canceled: '已取消',
  timeout: '超时',
  rejected: '已拦截',
};
const TERMINAL = new Set(['succeeded', 'failed', 'canceled', 'timeout', 'rejected']);

export async function main(argv) {
  const [command = 'help', ...rest] = argv;
  if (['help', '--help', '-h'].includes(command)) return printHelp();
  if (['version', '--version', '-v'].includes(command)) {
    console.log(`N0tsBot v${VERSION}  (node ${process.version}, ${process.platform})`);
    return;
  }
  const handler = commands[command];
  if (!handler) {
    console.error(`未知命令：${command}\n`);
    printHelp();
    process.exitCode = 1;
    return;
  }
  await handler(rest);
}

const commands = {
  async init(args) {
    const { values } = parse(args, { home: { type: 'string' }, name: { type: 'string' }, device: { type: 'string' } });
    const home = resolveHomeDir(values.home ? { N0TS_HOME: values.home } : process.env);
    const core = new HarnessCore({ home, logger: createLogger('init', { level: 'warn' }) });
    if (core.initialized) throw new N0tsError('这台设备已经属于一个 Harness，如需重来请先备份并删除 harness.json');
    const snapshot = await core.initialize({ name: values.name || '坚果', deviceName: values.device });
    await core.close();
    console.log(`\n  ${c.green('✓')} 已创建 Harness「${snapshot.harness.name}」`);
    console.log(`  ${c.dim('设备：')}${snapshot.device.name}  ${c.dim(snapshot.device.id)}`);
    console.log(`  ${c.dim('数据：')}${snapshot.home}\n`);
    console.log(`  下一步：${c.cyan('n0ts app')} 打开桌面应用，或 ${c.cyan('n0ts serve')} 无界面运行\n`);
  },

  async serve(args) {
    const { values } = parse(args, { home: { type: 'string' }, port: { type: 'string' }, host: { type: 'string' } });
    const run = await startHarness({
      home: values.home ? resolveHomeDir({ N0TS_HOME: values.home }) : undefined,
      port: values.port ? Number(values.port) : undefined,
      host: values.host,
    });
    const token = run.core.settings?.uiToken || '';
    console.log(`\n  ${c.green('●')} 坚果助手运行中  ${c.cyan(run.url)}`);
    if (token) console.log(`  ${c.dim('访问令牌：' + token)}`);
    console.log(`  ${c.dim('按 Ctrl+C 停止')}\n`);
    const shutdown = async () => {
      await run.close();
      process.exit(0);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    await new Promise(() => {});
  },

  async server(args) {
    const { values } = parse(args, {
      home: { type: 'string' },
      port: { type: 'string' },
      host: { type: 'string' },
      password: { type: 'string' },
      'reset-password': { type: 'boolean' },
      'public-url': { type: 'string' },
      name: { type: 'string' },
      device: { type: 'string' },
    });
    if (!values.password && process.env.N0TS_SERVER_PASSWORD) values.password = process.env.N0TS_SERVER_PASSWORD;
    if (!values['public-url'] && process.env.N0TS_PUBLIC_URL) values['public-url'] = process.env.N0TS_PUBLIC_URL;
    if (process.env.N0TS_RESET_PASSWORD === '1') values['reset-password'] = true;

    const home = values.home ? resolveHomeDir({ N0TS_HOME: values.home }) : resolveHomeDir();
    const existing = loadLocalSettings({ home }).settings;

    // 首次启动必须给密码；已经初始化过就可以直接启动（PM2/系统服务不需要存密码）。
    if (!values.password) {
      if (!existing) {
        throw new N0tsError('首次启动必须设置密码：n0ts server --password <你的密码>', { code: 'missing_password' });
      }
      if (existing.mode !== 'server') {
        throw new N0tsError('这个数据目录已经是局域网直连模式，不能当服务器启动', { code: 'mode_conflict' });
      }
      if (!existing.joinSalt) {
        throw new N0tsError('服务器还没有密码：n0ts server --password <你的密码>', { code: 'missing_password' });
      }
    }

    const run = await startHarness({
      home,
      port: values.port ? Number(values.port) : undefined,
      host: values.host || '0.0.0.0',
      password: values.password,
      resetPassword: Boolean(values['reset-password']),
      strictPort: true,
      init: {
        mode: 'server',
        password: values.password,
        name: values.name || '坚果',
        deviceName: values.device || '服务器',
        publicUrl: values['public-url'] || '',
      },
    });

    console.log(`\n  ${c.green('●')} 服务器已启动  ${c.cyan(run.url)}`);
    console.log(`  ${c.dim('Harness：')}${run.core.state.profile().name}  ${c.dim(run.core.settings.harnessId)}`);
    console.log(`  ${c.dim('数据目录：')}${run.core.home}`);
    console.log(`\n  在其它电脑上打开坚果助手 →「连接服务器」：`);
    console.log(`    地址：${c.bold(run.url)}`);
    console.log(`    密码：${c.dim('（首次启动时设置的那个）')}\n`);
    if (!run.core.settings.publicUrl) {
      console.log(`  ${c.yellow('提示')}：建议加 --public-url http://你的公网IP:17890（或 https 域名），`);
      console.log(`  否则客户端拿到的是局域网地址，跨网可能连不上。\n`);
    }

    const shutdown = async () => {
      await run.close();
      process.exit(0);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    await new Promise(() => {});
  },

  async app(args) {
    const { values } = parse(args, { home: { type: 'string' }, dev: { type: 'boolean' } });
    const electron = electronBinary();
    if (!electron) {
      throw new N0tsError('未找到 Electron。请先在项目目录执行 `npm install`，或用 `n0ts serve` 无界面运行。', {
        code: 'electron_missing',
      });
    }
    const child = spawn(electron, ['.', ...(values.dev ? ['--dev'] : [])], {
      cwd: APP_ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        ...(values.home ? { N0TS_HOME: resolveHomeDir({ N0TS_HOME: values.home }) } : {}),
        // 有些环境（CI/容器/终端集成）会设置它，导致 Electron 退化成纯 Node。
        ELECTRON_RUN_AS_NODE: undefined,
      },
    });
    await new Promise((resolve) => child.on('close', resolve));
  },

  async join(args) {
    const { values } = parse(args, {
      home: { type: 'string' },
      pairing: { type: 'string' },
      endpoint: { type: 'string' },
      code: { type: 'string' },
      server: { type: 'string' },
      password: { type: 'string' },
      device: { type: 'string' },
    });
    const home = resolveHomeDir(values.home ? { N0TS_HOME: values.home } : process.env);
    const core = new HarnessCore({ home, logger: createLogger('join', { level: 'warn' }) });
    if (core.initialized) throw new N0tsError('这台设备已经属于一个 Harness');

    if (values.server || values.password) {
      if (!values.server || !values.password) throw new N0tsError('连接服务器需要同时提供 --server 和 --password');
      const snapshot = await core.joinServer({ serverUrl: values.server, password: values.password, deviceName: values.device });
      await core.close();
      console.log(`\n  ${c.green('✓')} 已加入服务器「${snapshot.server?.name || snapshot.harness.name}」`);
      console.log(`  ${c.dim('服务器：')}${snapshot.server?.url}`);
      console.log(`  ${c.dim('本机：')}${snapshot.device.name}   ${c.dim('模式：')}client\n`);
      return;
    }

    const parsed = parsePairing(values.pairing);
    const endpoint = values.endpoint || parsed?.endpoint;
    const code = values.code || parsed?.code;
    if (!endpoint || !code) {
      throw new N0tsError('用法：n0ts join --server http://ip:17890 --password <密码>，或 --pairing "<配对信息>"');
    }

    const snapshot = await core.join({ endpoint, code, deviceName: values.device });
    await core.close();
    console.log(`\n  ${c.green('✓')} 已加入 Harness「${snapshot.harness.name}」`);
    console.log(`  ${c.dim('本机：')}${snapshot.device.name}   ${c.dim('同步自：')}${endpoint}`);
    console.log(`  ${c.dim('记忆：')}${snapshot.counts?.memory?.keys ?? 0} 条\n`);
  },

  async pair(args) {
    const { values } = parse(args, { home: { type: 'string' }, json: { type: 'boolean' } });
    const client = await localClient(values);
    const data = await client.call('/api/pair/start', { method: 'POST' });
    if (values.json) return printJson(data);
    console.log(`\n  ${c.green('✓')} 配对码（10 分钟内有效）：${c.bold(c.cyan(data.code))}`);
    console.log(`  ${c.dim('地址：')}${data.endpoint}\n`);
    console.log('  在另一台电脑上打开坚果助手，选择「加入已有 Harness」，粘贴：');
    console.log(`  ${c.bold(data.payload)}\n`);
    console.log(`  ${c.dim('或手动填写地址 + 配对码。')}\n`);
  },

  async devices(args) {
    const { values, positionals } = parse(
      args,
      { ...adminArgs(), json: { type: 'boolean' }, rotate: { type: 'boolean' } },
      { allowPositionals: true },
    );
    const client = await localClient(values);
    const [sub, id] = positionals;
    if (sub === 'rm' || sub === 'remove' || sub === 'del') {
      if (!id) throw new N0tsError('用法：n0ts devices rm <设备ID> [--rotate]');
      await client.call(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
      let rotated = null;
      if (values.rotate) {
        rotated = await client.call('/api/security/rotate', { method: 'POST', body: {} });
      }
      if (values.json) return printJson({ ok: true, removed: id, rotated });
      console.log(`\n  ${c.green('✓')} 已移除设备 ${id}`);
      if (rotated) console.log(`  ${c.green('✓')} 已轮换共享密钥，新 epoch：${rotated.epoch}\n`);
      else console.log(`  ${c.yellow('提示')}：如果怀疑密钥泄漏，建议加 --rotate 轮换共享密钥。\n`);
      return;
    }
    const { devices } = await client.call('/api/devices');
    if (values.json) return printJson(devices);
    if (!devices.length) return console.log(`\n  ${c.dim('还没有设备')}\n`);
    console.log('');
    table(
      devices.map((device) => ({ ...device, status: device.self ? '本机' : device.role === 'server' ? '服务器' : device.online ? '在线' : '离线' })),
      [
        { key: 'status', label: '状态', width: 6, format: (v) => (v === '在线' ? c.green('●') : v === '本机' ? c.cyan('◆') : v === '服务器' ? c.cyan('☁') : c.dim('○')) },
        { key: 'name', label: '名称', width: 20 },
        { key: 'platform', label: '平台', width: 8 },
        { key: 'endpoint', label: '地址', width: 32, format: (v) => v || '-' },
        { key: 'lastError', label: '最近错误', width: 24, format: (v) => (v ? c.red(truncate(v, 24)) : '-') },
      ],
    );
    console.log('');
  },

  async task(args) {
    const { values, positionals } = parse(
      args,
      {
        ...adminArgs(),
        executor: { type: 'string', short: 'e' },
        prompt: { type: 'string', short: 'p' },
        device: { type: 'string' },
        cwd: { type: 'string' },
        timeout: { type: 'string' },
        wait: { type: 'boolean', short: 'w' },
        json: { type: 'boolean' },
      },
      { allowPositionals: true },
    );
    const command = positionals.join(' ').trim();
    const executor = values.executor || (values.prompt ? 'agent' : 'shell');
    if (!command && !values.prompt) throw new N0tsError('用法：n0ts task "命令" 或 n0ts task --prompt "要做的事"');

    const client = await localClient(values);
    const deviceId = values.device || '';
    const created = await client.call('/api/tasks', {
      method: 'POST',
      body: {
        executor,
        command: executor === 'shell' ? command : command || undefined,
        prompt: values.prompt || (executor === 'agent' ? command : undefined),
        cwd: values.cwd,
        timeoutSec: values.timeout ? Number(values.timeout) : undefined,
        deviceId: deviceId || undefined,
      },
    });
    const task = created.task;
    if (values.json && !values.wait) return printJson(task);
    console.log(`\n  ${statusBadge(task.status)} ${c.bold(task.id)}  ${c.dim(task.deviceName || '')}`);
    if (task.status === 'awaiting_approval') console.log(`  ${c.yellow('需要批准')}：n0ts approve ${task.id}`);
    if (task.status === 'rejected') console.log(`  ${c.red('被策略拦截')}：${task.error}`);
    if (!values.wait) return;
    await follow(client, task.id, task.deviceId, values.json);
  },

  async tasks(args) {
    const { values } = parse(args, { ...adminArgs(), limit: { type: 'string' }, json: { type: 'boolean' } });
    const client = await localClient(values);
    const result = await client.call(`/api/tasks?limit=${values.limit || 20}`);
    if (values.json) return printJson(result);
    if (!result.tasks.length) return console.log(`\n  ${c.dim('还没有任务')}\n`);
    console.log('');
    table(result.tasks, [
      { key: 'status', label: '状态', width: 10, format: (v) => (STATUS_COLOR[v] || String)(STATUS_LABEL[v] || v) },
      { key: 'title', label: '任务', width: 44, format: (v) => truncate(v, 42) },
      { key: 'deviceName', label: '设备', width: 16 },
      { key: 'createdAt', label: '时间', width: 17, format: (v) => formatLocal(v) },
    ]);
    console.log('');
  },

  async show(args) {
    const { values, positionals } = parse(args, { ...adminArgs(), device: { type: 'string' }, json: { type: 'boolean' } }, { allowPositionals: true });
    if (!positionals[0]) throw new N0tsError('用法：n0ts show <taskId> [--device <deviceId>]');
    const client = await localClient(values);
    const query = values.device ? `?deviceId=${encodeURIComponent(values.device)}` : '';
    const { task } = await client.call(`/api/tasks/${encodeURIComponent(positionals[0])}${query}`);
    if (values.json) return printJson(task);
    console.log(`\n  ${c.bold(task.title)}`);
    console.log(`  ${c.dim('状态')}   ${statusBadge(task.status)}${task.exitCode !== null ? c.dim(` (exit ${task.exitCode})`) : ''}`);
    console.log(`  ${c.dim('设备')}   ${task.deviceName || task.deviceId}`);
    console.log(`  ${c.dim('时间')}   ${formatLocal(task.createdAt)}`);
    if (task.error) console.log(`  ${c.red('错误')}   ${task.error}`);
    if (task.command) console.log(`  ${c.dim('命令')}   ${task.command}`);
    if (task.prompt) console.log(`  ${c.dim('提示')}   ${truncate(task.prompt, 200)}`);
    console.log(`\n  ${c.dim('── 输出 ──')}\n${indent(task.output?.trim() || '(无输出)')}\n`);
  },

  async approve(args) {
    const { values, positionals } = parse(args, { ...adminArgs(), device: { type: 'string' } }, { allowPositionals: true });
    if (!positionals[0]) throw new N0tsError('用法：n0ts approve <taskId>');
    const client = await localClient(values);
    const query = values.device ? `?deviceId=${encodeURIComponent(values.device)}` : '';
    const result = await client.call(`/api/tasks/${positionals[0]}/approve${query}`, { method: 'POST' });
    console.log(`\n  ${c.green('✓')} 已批准 ${result.task.id} → ${STATUS_LABEL[result.task.status] || result.task.status}\n`);
  },

  async memory(args) {
    const [sub = 'ls', ...rest] = args;
    const { values, positionals } = parse(
      rest,
      { ...adminArgs(), prefix: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' }, tag: { type: 'string' } },
      { allowPositionals: true },
    );
    const client = await localClient(values);

    if (sub === 'ls' || sub === 'list') {
      const query = new URLSearchParams({ limit: values.limit || '50' });
      if (values.prefix) query.set('prefix', values.prefix);
      const result = await client.call(`/api/memory?${query}`);
      if (values.json) return printJson(result);
      if (!result.items.length) return console.log(`\n  ${c.dim('没有记忆')}\n`);
      console.log('');
      table(result.items, [
        { key: 'key', label: 'KEY', width: 32 },
        { key: 'value', label: '内容', width: 52, format: (v, row) => truncate(row.type === 'list' ? (row.items || []).map((i) => i.text).join(' | ') : stringify(v), 52) },
        { key: 'updatedAt', label: '更新', width: 17, format: (v) => formatLocal(v) },
      ]);
      console.log(`\n  ${c.dim(`${result.items.length} 条 · seq ${result.stats.latestSeq}`)}\n`);
      return;
    }

    if (sub === 'set') {
      const [key, ...restValue] = positionals;
      if (!key || !restValue.length) throw new N0tsError('用法：n0ts memory set <key> <value>');
      let value = restValue.join(' ');
      try {
        value = JSON.parse(value);
      } catch {
        /* 当纯文本 */
      }
      const result = await client.call('/api/memory', { method: 'POST', body: { key, value, tags: values.tag ? [values.tag] : undefined } });
      if (values.json) return printJson(result);
      console.log(`\n  ${c.green('✓')} 已写入 ${c.bold(key)} ${c.dim('seq ' + result.op.seq)}\n`);
      return;
    }

    if (sub === 'get') {
      const key = positionals[0];
      if (!key) throw new N0tsError('用法：n0ts memory get <key>');
      const result = await client.call(`/api/memory?key=${encodeURIComponent(key)}`);
      if (values.json) return printJson(result);
      console.log(result.entry ? JSON.stringify(result.entry.value ?? result.entry.items, null, 2) : c.dim('不存在'));
      return;
    }

    if (sub === 'search') {
      const q = positionals.join(' ');
      const result = await client.call(`/api/memory?q=${encodeURIComponent(q)}`);
      if (values.json) return printJson(result);
      for (const item of result.items) console.log(`  ${c.cyan(item.key)}  ${c.dim(truncate(stringify(item.value ?? item.items), 90))}`);
      if (!result.items.length) console.log(`  ${c.dim('无匹配')}`);
      return;
    }

    if (sub === 'rm' || sub === 'del') {
      if (!positionals[0]) throw new N0tsError('用法：n0ts memory rm <key>');
      await client.call(`/api/memory?key=${encodeURIComponent(positionals[0])}`, { method: 'DELETE' });
      console.log(`\n  ${c.green('✓')} 已删除 ${positionals[0]}\n`);
      return;
    }

    throw new N0tsError(`未知子命令：memory ${sub}`);
  },

  async schedule(args) {
    const [sub = 'ls', ...rest] = args;
    const { values, positionals } = parse(
      rest,
      { ...adminArgs(), name: { type: 'string' }, device: { type: 'string' }, json: { type: 'boolean' } },
      { allowPositionals: true },
    );
    const client = await localClient(values);

    if (sub === 'ls' || sub === 'list') {
      const { schedules } = await client.call('/api/schedules');
      if (values.json) return printJson(schedules);
      if (!schedules.length) return console.log(`\n  ${c.dim('没有定时任务')}\n`);
      console.log('');
      table(schedules, [
        { key: 'enabled', label: '启用', width: 4, format: (v) => (v ? c.green('✓') : c.dim('✗')) },
        { key: 'name', label: '名称', width: 24 },
        { key: 'cron', label: 'CRON', width: 16 },
        { key: 'human', label: '说明', width: 14 },
        { key: 'nextRunAt', label: '下次', width: 17, format: (v) => formatLocal(v) },
        { key: 'owned', label: '本机执行', width: 8, format: (v) => (v ? c.green('是') : c.dim('否')) },
      ]);
      console.log('');
      return;
    }

    if (sub === 'add') {
      const [cron, ...cmd] = positionals;
      if (!cron) throw new N0tsError('用法：n0ts schedule add "<cron>" "<命令>" [--name 名称]');
      const result = await client.call('/api/schedules', {
        method: 'POST',
        body: { cron, command: cmd.join(' '), name: values.name, deviceId: values.device },
      });
      console.log(`\n  ${c.green('✓')} 已创建「${result.schedule.name}」  ${c.dim(result.schedule.human || '')}\n`);
      return;
    }

    if (sub === 'rm' || sub === 'del') {
      if (!positionals[0]) throw new N0tsError('用法：n0ts schedule rm <id>');
      await client.call(`/api/schedules/${positionals[0]}`, { method: 'DELETE' });
      console.log(`\n  ${c.green('✓')} 已删除\n`);
      return;
    }

    if (sub === 'run') {
      if (!positionals[0]) throw new N0tsError('用法：n0ts schedule run <id>');
      const result = await client.call(`/api/schedules/${positionals[0]}/run`, { method: 'POST' });
      console.log(`\n  ${c.green('✓')} 已触发 ${result.task.id}\n`);
      return;
    }

    throw new N0tsError(`未知子命令：schedule ${sub}`);
  },

  async export(args) {
    const { values } = parse(args, { out: { type: 'string' }, home: { type: 'string' }, force: { type: 'boolean' } });
    if (!values.out) throw new N0tsError('请用 --out 指定导出目录，例如 --out D:\\backup\\n0ts');
    const home = resolveHomeDir(values.home ? { N0TS_HOME: values.home } : process.env);
    const manifest = exportHarness({ home, out: values.out, force: Boolean(values.force) });
    console.log(`\n  ${c.green('✓')} 已导出到 ${values.out}`);
    console.log(`  Harness：${manifest.harnessName || '-'}  设备：${manifest.deviceName || '-'}  模式：${manifest.mode}`);
    console.log(`  文件：${manifest.files} 个，约 ${(manifest.bytes / 1024 / 1024).toFixed(1)} MB`);
    console.log(`  ${c.yellow('注意')}：备份包含身份密钥和模型 API Key，请像密码一样保管。`);
  },

  async import(args) {
    const { values } = parse(args, { from: { type: 'string' }, home: { type: 'string' }, force: { type: 'boolean' } });
    if (!values.from) throw new N0tsError('请用 --from 指定备份目录');
    const home = resolveHomeDir(values.home ? { N0TS_HOME: values.home } : process.env);
    const manifest = importHarness({ from: values.from, home, force: Boolean(values.force) });
    console.log(`\n  ${c.green('✓')} 已导入到 ${home}`);
    console.log(`  Harness：${manifest.harnessName || '-'}  设备：${manifest.deviceName || '-'}`);
    console.log(`  原设备 ID 会一起恢复；同一 Harness 里不要同时运行两份相同设备 ID。`);
  },

  /** 无界面模式（n0ts serve）也能处理附近设备的请求加入。 */
  async requests(args) {
    const [sub = 'ls', ...rest] = args;
    const { values, positionals } = parse(
      rest,
      { ...adminArgs(), json: { type: 'boolean' } },
      { allowPositionals: true },
    );
    const client = await localClient(values);
    if (sub === 'ls' || sub === 'list') {
      const data = await client.call('/api/join-requests');
      const items = (data.requests || []).filter((item) => item.status === 'pending');
      if (values.json) return printJson(items);
      if (!items.length) return console.log(`\n  ${c.dim('没有待确认的加入请求')}\n`);
      console.log('');
      table(items, [
        { key: 'device', label: '设备', width: 20, format: (v) => v?.name || '-' },
        { key: 'platform', label: '平台', width: 10, format: (_, row) => row.device?.platform || '-' },
        { key: 'ip', label: '来源 IP', width: 16 },
        { key: 'id', label: '请求 ID', width: 26 },
      ]);
      console.log(`\n  允许：${c.cyan('n0ts requests approve <请求 ID>')}   拒绝：n0ts requests reject <请求 ID>\n`);
      return;
    }
    if (sub === 'approve' || sub === 'reject') {
      const id = positionals[0];
      if (!id) throw new N0tsError(`用法：n0ts requests ${sub} <请求 ID>`);
      const result = await client.call(`/api/join-requests/${encodeURIComponent(id)}/${sub}`, { method: 'POST', body: {} });
      console.log(`\n  ${c.green('✓')} 已${sub === 'approve' ? '允许' : '拒绝'}「${result.request?.device?.name || id}」加入\n`);
      return;
    }
    throw new N0tsError(`未知子命令：requests ${sub}（可用 ls / approve / reject）`);
  },

  async rotate(args) {    const { values } = parse(args, {
      ...adminArgs(),
      json: { type: 'boolean' },
      'skip-push': { type: 'boolean' },
    });
    const client = await localClient(values);
    const result = await client.call('/api/security/rotate', {
      method: 'POST',
      body: { skipPush: Boolean(values['skip-push']) },
    });
    if (values.json) return printJson(result);
    console.log(`\n  ${c.green('✓')} 已轮换共享密钥，新 epoch：${result.epoch}`);
    console.log(`  ${c.dim('已通知在线设备：')}${result.delivered?.length || 0}  ${c.dim('失败：')}${result.failed?.length || 0}  ${c.dim('离线：')}${result.offline?.length || 0}`);
    if (result.skipped?.length) {
      console.log(`  ${c.yellow('注意')}：${result.skipped.length} 台设备没有设备公钥，需要重新配对：${result.skipped.map((item) => item.name).join('、')}`);
    }
    if (result.failed?.length || result.offline?.length) {
      console.log(`  ${c.yellow('提示')}：离线/失败的设备下次上线会自动换钥；如果它们版本过旧，请重新配对。\n`);
    } else {
      console.log('');
    }
  },

  async doctor(args) {    const { values } = parse(args, { home: { type: 'string' }, json: { type: 'boolean' } });
    const home = resolveHomeDir(values.home ? { N0TS_HOME: values.home } : process.env);
    const paths = n0tsPaths(home);
    const checks = [];
    const check = (name, ok, detail = '') => checks.push({ name, ok, detail });

    check('Node 版本', Number(process.versions.node.split('.')[0]) >= 20, process.version);
    check('数据目录', existsSync(home), home);
    check('Harness 身份', existsSync(paths.harness), existsSync(paths.harness) ? '已创建' : '未创建');

    const { settings } = loadLocalSettings({ home });
    if (settings) {
      const memory = new MemoryService({
        paths,
        deviceId: settings.device.id,
        logger: createLogger('doctor', { level: 'silent' }),
      }).open();
      check('记忆链完整', memory.oplog.chainOk, `${memory.store.stats().keys} keys · seq ${memory.oplog.latestSeq}`);
      check('设备名', true, settings.device.name);
      try {
        const client = { base: `http://127.0.0.1:${settings.network.port}`, token: settings.uiToken };
        const response = await fetch(`${client.base}/api/health`, { signal: AbortSignal.timeout(1500) });
        const health = await response.json();
        check('应用运行', health.ok, `${client.base} v${health.version}`);
        const devices = await fetch(`${client.base}/api/devices`, {
          headers: { authorization: `Bearer ${client.token}` },
          signal: AbortSignal.timeout(2000),
        }).then((res) => res.json());
        check('设备在线', true, `${(devices.devices || []).filter((d) => d.online).length}/${(devices.devices || []).length}`);
      } catch {
        check('应用运行', false, '未启动（桌面应用或 n0ts serve）');
      }
    }

    if (values.json) return printJson({ ok: checks.every((item) => item.ok), checks });
    console.log('');
    for (const item of checks) console.log(`  ${item.ok ? c.green('✓') : c.red('✗')} ${item.name.padEnd(12)} ${c.dim(item.detail)}`);
    console.log(`\n  ${checks.every((item) => item.ok) ? c.green('一切正常') : c.yellow('有检查项未通过')}\n`);
  },
};

/* -------------------------------- helpers -------------------------------- */

function adminArgs() {
  return { home: { type: 'string' }, port: { type: 'string' } };
}

function parse(args, options, config = {}) {
  try {
    return parseArgs({ args, options, allowPositionals: config.allowPositionals ?? false, strict: true });
  } catch (err) {
    throw new N0tsError(`参数错误：${err.message}`, { code: 'bad_args' });
  }
}

async function localClient(values = {}) {
  const home = resolveHomeDir(values.home ? { N0TS_HOME: values.home } : process.env);
  const { settings } = loadLocalSettings({ home });
  if (!settings) throw new N0tsError('这台设备还没有 Harness，请先运行 n0ts init 或打开桌面应用', { code: 'not_initialized' });
  const port = values.port ? Number(values.port) : settings.network.port;
  const base = `http://127.0.0.1:${port}`;
  const token = settings.uiToken;
  return {
    base,
    token,
    async call(path, options = {}) {
      const response = await fetch(`${base}${path}`, {
        method: options.method || 'GET',
        headers: {
          authorization: `Bearer ${token}`,
          ...(options.body ? { 'content-type': 'application/json' } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
      const text = await response.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text };
      }
      if (!response.ok) {
        throw new N0tsError(data?.error?.message || `HTTP ${response.status}`, {
          code: data?.error?.code || 'api_error',
          status: response.status,
        });
      }
      return data;
    },
  };
}

async function follow(client, taskId, deviceId, json) {
  let printed = 0;
  for (;;) {
    const query = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
    const { task } = await client.call(`/api/tasks/${encodeURIComponent(taskId)}${query}`);
    if (!json) {
      const output = task.output || '';
      if (output.length > printed) {
        process.stdout.write(output.slice(printed));
        printed = output.length;
      }
    }
    if (TERMINAL.has(task.status)) {
      if (json) return printJson(task);
      console.log(`\n\n  ${statusBadge(task.status)} ${task.exitCode !== null ? c.dim('exit ' + task.exitCode) : ''}\n`);
      return task;
    }
    if (task.status === 'awaiting_approval') {
      console.log(`\n  ${c.yellow('等待批准')}：n0ts approve ${taskId}\n`);
      return task;
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
}

function parsePairing(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  try {
    if (text.startsWith('n0ts://')) {
      const url = new URL(text);
      return { endpoint: url.searchParams.get('endpoint'), code: url.searchParams.get('code') };
    }
    if (text.startsWith('{')) return JSON.parse(text);
    return JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function electronBinary() {
  const candidates =
    process.platform === 'win32'
      ? [join(APP_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')]
      : process.platform === 'darwin'
        ? [join(APP_ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')]
        : [join(APP_ROOT, 'node_modules', 'electron', 'dist', 'electron')];
  return candidates.find((file) => existsSync(file)) || '';
}

function statusBadge(status) {
  const color = STATUS_COLOR[status] || c.dim;
  return color((STATUS_LABEL[status] || status).padEnd(6));
}

function table(rows, columns) {
  const widths = columns.map((column) => column.width || column.label.length);
  const header = columns.map((column, i) => c.dim(pad(column.label, widths[i]))).join('  ');
  console.log(`  ${header}`);
  for (const row of rows) {
    const cells = columns.map((column, i) => {
      const raw = row[column.key];
      const text = column.format ? column.format(raw, row) : raw === undefined || raw === null ? '-' : String(raw);
      return pad(text, widths[i]);
    });
    console.log(`  ${cells.join('  ')}`);
  }
}

function pad(text, width) {
  const value = String(text);
  const display = displayWidth(value);
  return display >= width ? value : value + ' '.repeat(width - display);
}

function displayWidth(text) {
  const plain = String(text).replace(/\x1b\[[0-9;]*m/g, '');
  let width = 0;
  for (const char of plain) {
    const code = char.codePointAt(0);
    width +=
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0x1f300 && code <= 0x1f9ff)
        ? 2
        : 1;
  }
  return width;
}

function truncate(text, max) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function stringify(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function formatLocal(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const pad2 = (number) => String(number).padStart(2, '0');
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function indent(text) {
  return String(text)
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n');
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}

function printHelp() {
  console.log(`
  ${c.bold('坚果助手 N0tsBot')} v${VERSION}  ${c.dim('一个 Harness，所有电脑')}

  ${c.bold('用法')}  n0ts <命令> [参数]

  ${c.cyan('开始')}
    app                        打开桌面应用（Electron）
    server --password <密码>    作为中心服务器运行（客户端填地址+密码加入）
    serve                      无界面运行（局域网直连模式）
    init [--name 名字]          创建新的 Harness
    join --server <地址> --password <密码>   加入服务器
    join --pairing "<配对信息>"  加入局域网内的 Harness
    pair                       生成配对信息（需要应用正在运行）

  ${c.cyan('日常')}
    task "<命令>"               在本机执行
    task --prompt "..."         交给本机 agent CLI
    task "..." --device <id>    在另一台设备上执行
    tasks / show <id>           查看任务
    approve <id>                批准等待确认的任务
    devices                     设备列表
    devices rm <id> [--rotate]  移除设备（可同时轮换共享密钥）
    requests [ls|approve|reject] 处理附近设备的加入请求（无界面模式用）
    rotate                      轮换共享密钥（移除设备/怀疑泄漏后使用）
    export --out <目录>         备份整个 Harness（含密钥，可迁移）
    import --from <目录>        从备份恢复/迁移

  ${c.cyan('状态')}
    memory ls|set|get|search|rm 同步记忆
    schedule ls|add|rm|run      定时任务
    doctor                      自检

  ${c.dim('--home <目录>  默认：桌面=软件目录，CLI/服务器=当前目录')}
  ${c.dim('--json  --port <端口>')}
`);
}
