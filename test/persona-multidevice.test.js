/**
 * 「一个助手、多台设备」的核心承诺，用真实的两节点集群验证：
 *   1. 在客户端改人格/名字 → 服务器与其它设备一致（反向亦然）
 *   2. 聊天历史写进 op log → 换设备还能看到
 *   3. 在服务器上排给笔记本的定时任务 → 由笔记本执行（客户端调度器必须启动）
 *   4. A 电脑的数据直接搬到 B 电脑（二进制也要能过）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';
import { createAssistantTools } from '../src/harness/assistant-tools.js';

const silent = createLogger('test', { level: 'silent' });
const PASSWORD = 'correct-horse-battery-staple';

async function waitFor(fn, { timeout = 30_000, interval = 100 } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

test('一个助手多台设备：人格、历史、定时任务、跨设备复制', { timeout: 150_000 }, async (t) => {
  const previousAdvertise = process.env.N0TS_ADVERTISE_HOST;
  process.env.N0TS_ADVERTISE_HOST = '127.0.0.1';

  const serverHome = mkdtempSync(join(tmpdir(), 'n0ts-md-server-'));
  const clientHome = mkdtempSync(join(tmpdir(), 'n0ts-md-client-'));
  let server = null;
  let client = null;

  t.after(async () => {
    await client?.close();
    await server?.close();
    for (const home of [serverHome, clientHome]) rmSync(home, { recursive: true, force: true });
    if (previousAdvertise === undefined) delete process.env.N0TS_ADVERTISE_HOST;
    else process.env.N0TS_ADVERTISE_HOST = previousAdvertise;
  });

  server = await startHarness({
    home: serverHome,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: '坚果', deviceName: '服务器' },
  });
  const serverBase = `http://127.0.0.1:${server.port}`;

  client = await startHarness({ home: clientHome, port: 0, host: '127.0.0.1', logger: silent });
  const clientBase = `http://127.0.0.1:${client.port}`;
  const joined = await fetch(`${clientBase}/api/server/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serverUrl: serverBase, password: PASSWORD, deviceName: '笔记本' }),
  }).then((response) => response.json());
  assert.equal(joined.ok, true, JSON.stringify(joined));
  assert.equal(client.core.mode, 'client');

  await waitFor(() => client.core.serverLink.connected);
  await waitFor(() => server.core.linkServer.channels.size === 1);

  const serverDevice = server.core.state.device(server.core.deviceId);
  const clientDevice = client.core.state.device(client.core.deviceId);

  // 在客户端视角构造工具集：模拟「我在笔记本上跟它说话」。
  const tools = createAssistantTools({ core: client.core });

  /* ------------------- 1. 客户端改名字/性格，服务器跟着变 ------------------- */
  assert.equal(server.core.state.profile().name, '坚果');
  const updated = await tools.update_persona.run({
    name: '豆豆',
    tone: '温柔、简短，一句话说完',
    warmth: 'professional',
    notes: '少用感叹号',
    userName: '阿泽',
  });
  assert.equal(updated.persona.name, '豆豆');
  assert.equal(updated.persona.warmth, 'professional');
  assert.equal(updated.identity.userName, '阿泽');

  const onServer = await waitFor(() => {
    const profile = server.core.state.profile();
    const persona = server.core.state.persona();
    return profile.name === '豆豆' && persona.tone.includes('温柔') ? { profile, persona } : null;
  });
  assert.equal(onServer.persona.name, '豆豆');
  assert.equal(onServer.persona.warmth, 'professional');
  assert.match(onServer.persona.systemPrompt, /少用感叹号/);
  assert.equal(server.core.state.identity().userName, '阿泽');
  // 人格提示词真的用上了新名字（下一轮对话就会按这个说话）
  assert.match(server.core.state.personaPrompt(), /豆豆/);

  /* --------------------- 2. 反向：服务器改，客户端也变 --------------------- */
  server.core.state.updatePersona({ boundaries: '不主动翻用户的隐私文件' });
  server.core.kick();
  await waitFor(() => client.core.state.persona().boundaries.includes('隐私文件'));

  /* ------------------- 3. 聊天历史：写进 op log，换设备可见 ------------------- */
  const at = new Date().toISOString();
  client.core.chat.append({
    id: 'msg_sync_client_1',
    role: 'user',
    kind: 'text',
    text: '在笔记本上说的话',
    at,
    deviceId: client.core.deviceId,
  });
  await waitFor(() => server.core.chat.messages().messages.some((message) => message.id === 'msg_sync_client_1'));

  server.core.chat.append({
    id: 'msg_sync_server_1',
    role: 'assistant',
    kind: 'text',
    text: '服务器这边看到的历史',
    at: new Date(Date.now() + 1).toISOString(),
    deviceId: server.core.deviceId,
  });
  const history = await waitFor(() => {
    const messages = client.core.chat.messages().messages;
    return messages.some((message) => message.id === 'msg_sync_server_1') ? messages : null;
  });
  assert.deepEqual(
    history.map((message) => message.id).filter((id) => id.startsWith('msg_sync_')),
    ['msg_sync_client_1', 'msg_sync_server_1'],
  );

  /* --------------- 4. 服务器排给笔记本的定时任务，由笔记本执行 --------------- */
  assert.ok(client.core.scheduler.timer, '客户端也要启动调度器');

  const schedule = server.core.scheduler.create(
    {
      name: '笔记本定时任务',
      cron: '* * * * *',
      executor: 'shell',
      command: 'echo tick-from-schedule',
      deviceId: client.core.deviceId,
    },
    'test',
  );
  server.core.kick();

  const synced = await waitFor(() => {
    const local = client.core.state.schedule(schedule.id);
    return local && local.deviceId === client.core.deviceId ? local : null;
  });
  assert.equal(synced.executor, 'shell');

  // 把下次执行时间拨到过去，让它立刻触发（不必等真实的一分钟）。
  client.core.state.upsertSchedule({ ...synced, nextRunAt: new Date(Date.now() - 1000).toISOString() });
  client.core.scheduler.tick();

  const task = await waitFor(() => client.core.tasks.list({ limit: 10 }).find((item) => item.title?.includes('笔记本定时任务')));
  const finished = await waitFor(() => {
    const current = client.core.tasks.get(task.id);
    return ['succeeded', 'failed', 'timeout'].includes(current?.status) ? current : null;
  });
  assert.equal(finished.status, 'succeeded', JSON.stringify(finished));
  assert.match(finished.output, /tick-from-schedule/);
  // 任务只在执行它的设备上存在，服务器不该凭空多出一条。
  assert.equal(server.core.tasks.list({ limit: 20 }).some((item) => item.id === task.id), false);

  /* ------------------- 5. A 电脑的数据直接搬到 B 电脑（二进制） ------------------- */
  const binary = Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  const sourcePath = join(serverHome, 'payload.bin');
  const destPath = join(clientHome, 'incoming', 'payload.bin');
  writeFileSync(sourcePath, binary);

  const copied = await tools.copy_file.run(
    { from: serverDevice.name, to: clientDevice.name, path: sourcePath, dest: destPath },
    { approved: true },
  );
  assert.equal(copied.bytes, binary.length);
  assert.deepEqual(readFileSync(destPath), binary);

  // 反方向也走一遍：笔记本上的文本 → 服务器
  const backSource = join(clientHome, 'note.txt');
  const backDest = join(serverHome, 'incoming', 'note.txt');
  writeFileSync(backSource, '来自笔记本的数据');
  const back = await tools.copy_file.run(
    { from: clientDevice.name, to: serverDevice.name, path: backSource, dest: backDest },
    { approved: true },
  );
  assert.equal(back.bytes, Buffer.byteLength('来自笔记本的数据'));
  assert.equal(readFileSync(backDest, 'utf8'), '来自笔记本的数据');
});
