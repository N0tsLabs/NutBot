import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness, shouldBlockRemoteUi } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { createLocalTools, createPathGuard } from '../src/harness/tools.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';
import { PhoneBridge } from '../src/harness/phone.js';
import { MemoryService } from '../src/memory/service.js';
import { deriveSecretKeys, encryptBuffer, openWithKeys } from '../src/core/secrets.js';
import { assertAndroidTransport } from '../src/core/transport.js';

const silent = createLogger('test', { level: 'silent' });
const base = (port) => `http://127.0.0.1:${port}`;

test('初始化前：远程初始化接口被拒绝，bootstrap 不暴露数据目录', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-init-'));
  const server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });

  assert.equal(shouldBlockRemoteUi({
    mode: 'peer',
    address: '192.168.1.20',
    initialized: false,
    pathname: '/api/harness/init',
  }), true);
  assert.equal(shouldBlockRemoteUi({
    mode: 'peer',
    address: '127.0.0.1',
    initialized: false,
    pathname: '/api/harness/init',
  }), false);
  assert.equal(shouldBlockRemoteUi({
    mode: 'peer',
    address: '192.168.1.20',
    initialized: true,
    pathname: '/api/harness/init',
  }), false);

  const boot = await fetch(`${base(server.port)}/api/bootstrap`).then((res) => res.json());
  assert.equal(boot.initialized, false);
  assert.equal(boot.home, undefined);
  assert.equal(boot.harness, undefined);

  // 非 JSON 的跨站简单请求不能初始化实例（CSRF 防护）。
  const csrf = await fetch(`${base(server.port)}/api/harness/init`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ name: '攻击者' }),
  });
  assert.equal(csrf.status, 415);
  assert.equal(server.core.initialized, false);

  const created = await fetch(`${base(server.port)}/api/harness/init`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: '坚果', deviceName: '本机' }),
  }).then((res) => res.json());
  assert.equal(created.ok, true);
  assert.ok(created.uiToken);

  const noToken = await fetch(`${base(server.port)}/api/bootstrap`).then((res) => res.json());
  assert.equal(noToken.initialized, true);
  assert.equal(noToken.harness, undefined);
  assert.equal(noToken.devices, undefined);

  const withToken = await fetch(`${base(server.port)}/api/bootstrap`, {
    headers: { authorization: `Bearer ${created.uiToken}` },
  }).then((res) => res.json());
  assert.equal(withToken.harness?.name, '坚果');
  assert.ok(Array.isArray(withToken.devices));
});

test('Android Node 侧：局域网明文放行，公网明文拒绝', () => {
  const previous = process.env.N0TS_ANDROID;
  process.env.N0TS_ANDROID = '1';
  try {
    assert.doesNotThrow(() => assertAndroidTransport('http://127.0.0.1:17890'));
    assert.doesNotThrow(() => assertAndroidTransport('https://bot.example.com'));
    assert.doesNotThrow(() => assertAndroidTransport('http://192.168.1.5:17890'));
    assert.doesNotThrow(() => assertAndroidTransport('http://10.0.0.8:17890'));
    assert.doesNotThrow(() => assertAndroidTransport('http://100.101.102.103:17890'));
    assert.doesNotThrow(() => assertAndroidTransport('http://nas.local:17890'));
    assert.throws(
      () => assertAndroidTransport('http://bot.example.com'),
      /HTTPS/,
    );
    assert.throws(
      () => assertAndroidTransport('http://8.8.8.8:17890'),
      /HTTPS/,
    );
  } finally {
    if (previous === undefined) delete process.env.N0TS_ANDROID;
    else process.env.N0TS_ANDROID = previous;
  }
});

test('路径策略：快照/任务/审计不可读，聊天附件仍可读', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-path-'));
  const server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '本机' },
  });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });

  const guard = createPathGuard(server.core);
  const snapshot = join(home, 'data', 'memory.snapshot.json');
  assert.throws(() => guard.assertReadable(snapshot), /敏感/);
  assert.throws(() => guard.assertReadable(join(home, 'harness.json')), /敏感/);
  assert.throws(() => guard.assertReadable(join(home, 'data', 'tasks.jsonl')), /敏感/);
  assert.doesNotThrow(() => guard.assertReadable(join(home, 'data', 'uploads', 'photo.png')));
});

test('任务工作目录默认只能在 workspace 内；越界需要显式批准', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-workdir-'));
  const server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '本机' },
  });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const core = server.core;
  const root = join(core.appDir || process.cwd(), 'work');
  const outside = mkdtempSync(join(tmpdir(), 'n0ts-outside-workdir-'));

  assert.throws(
    () => core.sessions.createTask({ title: '越界', objective: 'x', workdir: outside, start: false }),
    /工作目录必须位于/,
  );
  assert.doesNotThrow(
    () => core.sessions.createTask({
      title: '已批准',
      objective: 'x',
      workdir: outside,
      allowOutsideWorkspace: true,
      start: false,
    }),
  );
  const tools = createAssistantTools({ core, sessionId: 'main', workspace: '' });
  assert.equal(tools.spawn_task.approval({ workdir: join(root, 'demo') }), false);
  assert.equal(tools.spawn_task.approval({ workdir: outside }), true);
  rmSync(outside, { recursive: true, force: true });
});

test('手机长期令牌只落本机文件，不进共享 op log', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-phone-'));
  const server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '本机' },
  });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const core = server.core;
  const { code } = core.phone.startPairing();
  assert.match(code, /^\d{6}$/);
  const paired = core.phone.pair({ code, name: '测试手机' });
  const shared = core.state.get(`phone/${paired.phoneId}`);
  assert.equal(shared.token, undefined, '共享状态里不能有手机令牌');
  assert.ok(existsSync(join(home, 'data', 'phone-secrets.json')));

  const raw = readFileSync(join(home, 'data', 'phone-secrets.json'), 'utf8');
  assert.doesNotMatch(raw, new RegExp(paired.token), '令牌不能以明文落盘');
  const secrets = openWithKeys(JSON.parse(raw), deriveSecretKeys(core.settings));
  assert.ok(secrets.phones[paired.phoneId]);

  const reloaded = new PhoneBridge({ core, logger: silent });
  assert.doesNotThrow(() => reloaded.assertPhone(paired.phoneId, paired.token));
});

test('记忆 op log 与快照默认加密；缺少/错误密钥时拒绝启动', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-vault-'));
  const paths = {
    oplog: join(home, 'data', 'memory.ops.jsonl'),
    snapshot: join(home, 'data', 'memory.snapshot.json'),
  };
  const settings = { key: 'shared-key-1234567890', harnessId: 'hs_vault_test', retiredKeys: [] };
  const keys = deriveSecretKeys(settings);
  t.after(() => rmSync(home, { recursive: true, force: true }));

  const service = new MemoryService({ paths, deviceId: 'dev_vault', keys, logger: silent }).open();
  service.write({ key: 'config/models', value: { providers: { x: { apiKey: 'sk-very-secret' } } } });
  service.write({ key: 'fact/private', value: { text: '这是一条私密记忆' } });
  service.oplog.compactIfNeeded(() => service.store.export(), 0);

  const rawLog = readFileSync(paths.oplog, 'utf8');
  const rawSnap = readFileSync(paths.snapshot, 'utf8');
  assert.doesNotMatch(rawLog + rawSnap, /sk-very-secret/);
  assert.doesNotMatch(rawLog + rawSnap, /私密记忆/);

  const reopened = new MemoryService({ paths, deviceId: 'dev_vault', keys, logger: silent }).open();
  assert.equal(reopened.get('config/models')?.value?.providers?.x?.apiKey, 'sk-very-secret');
  assert.equal(reopened.get('fact/private')?.value?.text, '这是一条私密记忆');

  assert.throws(
    () => new MemoryService({
      paths,
      deviceId: 'dev_vault',
      keys: deriveSecretKeys({ key: 'wrong-key', harnessId: 'hs_vault_test' }),
      logger: silent,
    }).open(),
    /解密密钥|记忆日志|记忆快照/,
  );
});

test('旧版本明文 op log 在启用加密后会自动迁移', () => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-migrate-'));
  const paths = {
    oplog: join(home, 'data', 'memory.ops.jsonl'),
    snapshot: join(home, 'data', 'memory.snapshot.json'),
  };
  try {
    const legacy = new MemoryService({ paths, deviceId: 'dev_old', logger: silent }).open();
    legacy.write({ key: 'fact/legacy', value: { text: '旧版明文记忆' } });
    assert.match(readFileSync(paths.oplog, 'utf8'), /旧版明文记忆/);

    const settings = { key: 'migration-key-123456', harnessId: 'hs_migrate', retiredKeys: [] };
    const upgraded = new MemoryService({ paths, deviceId: 'dev_old', settings, logger: silent }).open();
    assert.equal(upgraded.get('fact/legacy')?.value?.text, '旧版明文记忆');
    assert.doesNotMatch(readFileSync(paths.oplog, 'utf8'), /旧版明文记忆/);
    assert.doesNotMatch(readFileSync(paths.snapshot, 'utf8'), /旧版明文记忆/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('真实 Harness 的记忆和模型 Key 以密文落盘，重启后仍能读回', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-core-vault-'));
  let server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '本机' },
  });
  t.after(async () => {
    await server?.close().catch(() => {});
    rmSync(home, { recursive: true, force: true });
  });
  server.core.state.setModels({
    default: { provider: 'x', model: 'm' },
    providers: { x: { name: 'X', apiKey: 'sk-core-secret', models: [{ id: 'm', name: 'm' }] } },
  });
  server.core.memory.write({ key: 'fact/core-secret', value: { text: '核心私密记忆' } });
  server.core.memory.oplog.compactIfNeeded(() => server.core.memory.store.export(), 0);

  const log = readFileSync(join(home, 'data', 'memory.ops.jsonl'), 'utf8');
  const snap = readFileSync(join(home, 'data', 'memory.snapshot.json'), 'utf8');
  assert.doesNotMatch(log + snap, /sk-core-secret/);
  assert.doesNotMatch(log + snap, /核心私密记忆/);

  await server.close();
  server = await startHarness({ home, port: 0, host: '127.0.0.1', logger: silent });
  assert.equal(server.core.state.models().providers.x.apiKey, 'sk-core-secret');
  assert.equal(server.core.memory.get('fact/core-secret')?.value?.text, '核心私密记忆');
});

test('任务、审计、附件、上传文件都以密文落盘，并可通过工具读回', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-files-'));
  const server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '本机' },
  });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const core = server.core;

  core.tasks.create({ executor: 'noop', title: 'TASK-SECRET-MARK' }, 'test');
  core.audit.append({ actor: 'test', action: 'AUDIT-SECRET-MARK', target: 'x' });
  const blob = await core.blobs.put(Buffer.from('BLOB-SECRET-MARK'));

  const taskRaw = readFileSync(join(home, 'data', 'tasks.jsonl'), 'utf8');
  const auditRaw = readFileSync(join(home, 'data', 'audit.jsonl'), 'utf8');
  const blobRaw = readFileSync(core.blobs.pathFor(blob.sha));
  assert.doesNotMatch(taskRaw, /TASK-SECRET-MARK/);
  assert.doesNotMatch(auditRaw, /AUDIT-SECRET-MARK/);
  assert.doesNotMatch(blobRaw.toString('utf8'), /BLOB-SECRET-MARK/);
  assert.equal(core.blobs.read(blob.sha).toString(), 'BLOB-SECRET-MARK');
  assert.ok(core.audit.tail(10).some((entry) => entry.action === 'AUDIT-SECRET-MARK'));

  const keys = deriveSecretKeys(core.settings);
  const upload = join(core.paths.uploadsDir, 'encrypted-upload.txt');
  writeFileSync(upload, encryptBuffer(Buffer.from('UPLOAD-SECRET-MARK'), keys[0]), { mode: 0o600 });
  assert.doesNotMatch(readFileSync(upload, 'utf8'), /UPLOAD-SECRET-MARK/);
  const tools = createLocalTools({ core });
  const read = await tools.read_file.run({ path: upload });
  assert.match(read.text, /UPLOAD-SECRET-MARK/);
});

test('验收项 ok=na 能持久化，并且之后仍可验收通过', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-hardening-na-'));
  const server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '本机' },
  });
  t.after(async () => {
    await server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const core = server.core;
  const task = core.sessions.createTask({
    title: '验收不适用',
    objective: 'x',
    acceptance: '条件项',
    start: false,
  });
  core.sessions.submitForReview(task.id, '完成', [
    { item: '条件项', ok: 'na', evidence: '本次不适用' },
  ]);
  assert.equal(core.sessions.get(task.id).acceptanceChecks[0].ok, 'na');
  const reviewed = core.sessions.review(task.id, 'accept', '通过');
  assert.equal(reviewed.status, 'done');
});
