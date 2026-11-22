/**
 * 真实进程的双设备任务演示：
 * A 是大脑（真实 HTTP + 真实 SessionService），B 是局域网 peer（真实 HTTP）。
 * 用脚本化模型让两个任务分别在 A/B 上执行 run，再 wait_tasks 汇总。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { HarnessCore } from '../src/harness/core.js';
import { SessionService } from '../src/harness/session-service.js';
import { ChatService } from '../src/harness/chat.js';
import { ensureMainSession } from '../src/harness/sessions.js';
import { createLogger } from '../src/core/logger.js';

const logger = createLogger('demo', { level: 'warn' });
const aHome = mkdtempSync(join(tmpdir(), 'n0ts-demo-a-'));
const bHome = mkdtempSync(join(tmpdir(), 'n0ts-demo-b-'));
let A = null;
let B = null;

const toolCall = (id, name, args) => ({
  text: '',
  toolCalls: [{ id, name, arguments: JSON.stringify(args) }],
  raw: { tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
});

try {
  A = await startHarness({
    home: aHome,
    port: 0,
    host: '127.0.0.1',
    password: 'demo-password-123456',
    logger,
    init: { mode: 'server', password: 'demo-password-123456', name: '设备A', deviceName: '设备A' },
  });

  const bInit = new HarnessCore({ home: bHome, port: 18091, logger });
  await bInit.joinServer({
    serverUrl: `http://127.0.0.1:${A.port}`,
    password: 'demo-password-123456',
    deviceName: '设备B',
  });
  await bInit.close();
  B = await startHarness({ home: bHome, port: 18091, host: '127.0.0.1', logger });
  await new Promise((resolve) => setTimeout(resolve, 1500));

  const cluster = await A.core.cluster();
  const devices = (cluster.devices || []).map((device) => device.name);
  if (!devices.includes('设备B')) throw new Error(`A 看不到 B：${devices.join(',')}`);

  A.core.state.setModels({
    default: { provider: 'fake', model: 'fake' },
    providers: { fake: { apiKey: 'demo', baseURL: 'http://127.0.0.1:1/v1', kind: 'openai', models: [] } },
  });

  // 用脚本化模型替换会话服务，任务仍然走真实工具/RPC/事件。
  const sessions = new SessionService({
    core: A.core,
    logger: A.core.logger.child('demo-session'),
    autoContinue: false,
    createChat: (sid) => {
      const steps = new Map();
      return new ChatService({
        core: A.core,
        sessionId: sid,
        logger,
        autoApprove: true,
        replyDelayMs: 0,
        chatFn: async () => {
          const task = sessions.get(sid);
          const round = (steps.get(sid) || 0) + 1;
          steps.set(sid, round);
          if (round === 1) {
            return toolCall(`run_${sid}`, 'run', {
              command: `echo hello-${task.device}`,
              ...(task.device ? { device: task.device } : {}),
            });
          }
          if (round === 2) {
            return toolCall(`finish_${sid}`, 'finish_task', {
              status: 'done',
              note: '双设备任务完成',
              checks: [{ item: task.acceptance || '任务完成', ok: true, evidence: 'run 已返回' }],
            });
          }
          return { text: '完成', toolCalls: [], raw: null };
        },
      });
    },
  });
  A.core.sessions = sessions;
  A.core.chat = sessions.main;
  ensureMainSession(A.core);
  A.core.events.on('chat.event', (payload) => {
    if (payload?.type === 'run.end' && payload.sessionId) sessions.handleRunEnd(payload.sessionId, payload);
  });

  const spawned = await sessions.main.tools.spawn_task.run({
    title: '双设备回声',
    objective: '在各自设备执行 echo 并提交验收',
    acceptance: '命令返回 hello',
    devices: ['设备A', '设备B'],
  });
  if (spawned.tasks.length !== 2) throw new Error('没有开出两个任务');

  const waited = await sessions.main.tools.wait_tasks.run({
    ids: spawned.tasks.map((task) => task.id),
    timeoutMs: 30_000,
  });
  if (waited.timedOut) throw new Error('wait_tasks 超时');

  const results = [];
  for (const task of waited.tasks) {
    const messages = sessions.chat(task.id).messages(30).messages;
    const tool = messages.find((message) => message.role === 'tool' && message.tool === 'run');
    const output = `${tool?.result?.stdout || ''}${tool?.result?.output || ''}`.trim();
    if (!output.includes(`hello-${task.device}`)) {
      console.error(JSON.stringify(messages.map((message) => ({
        role: message.role, kind: message.kind, tool: message.tool, text: message.text, result: message.result,
      })), null, 2));
      throw new Error(`任务 ${task.title} 没在 ${task.device} 上执行：${output} / ${JSON.stringify(tool?.result)}`);
    }
    results.push({ title: task.title, device: task.device, status: task.status, output });
  }

  // 汇总后主助理逐条验收，走真实的 review_task accept 链。
  const reviewed = [];
  for (const task of waited.tasks) {
    const result = await sessions.main.tools.review_task.run({
      id: task.id,
      decision: 'accept',
      note: '双设备演示验收通过',
      checks: [{ item: '命令返回 hello', ok: true, evidence: `输出 ${task.device}` }],
    });
    if (result.task.status !== 'done') throw new Error(`任务 ${task.title} 验收后不是 done`);
    reviewed.push({ id: task.id, title: task.title, status: result.task.status });
  }

  console.log(JSON.stringify({ ok: true, cluster: devices, waited: waited.tasks, results, reviewed }, null, 2));
} finally {
  await B?.close?.().catch(() => {});
  await A?.close?.().catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 300));
  for (const home of [aHome, bHome]) {
    try {
      rmSync(home, { recursive: true, force: true });
    } catch {
      // Windows 上日志句柄可能晚一点释放；演示结果已经输出，清理失败不算失败。
    }
  }
}
