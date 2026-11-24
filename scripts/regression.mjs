/**
 * 全功能回归矩阵：按功能分组跑测试，输出一张「功能 → 用例数 → 结果 → 耗时」的表。
 *
 *   node scripts/regression.mjs            # 跑并打印，同时写 docs/regression.md
 *   node scripts/regression.mjs --no-write # 只打印
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const GROUPS = [
  { feature: '初始化 / 配置', files: ['config.test.js', 'state.test.js'] },
  { feature: '配对 / 密码加入（局域网）', files: ['pairing.test.js', 'join-password.test.js', 'discovery.test.js'] },
  { feature: '服务器加入 / 中继', files: ['server.test.js', 'server-hardening.test.js', 'server-merge.test.js', 'brain-routing.test.js', 'rate-limit.test.js'] },
  { feature: '状态同步 / HLC', files: ['sync.test.js', 'sync-conflicts.test.js', 'hlc.test.js'] },
  { feature: '多设备 / 设备执行', files: ['multi-device.test.js', 'peer-device.test.js', 'persona-multidevice.test.js'] },
  { feature: '任务 / 离线队列 / 附件 / 策略', files: ['cloud-features.test.js', 'device-tools.test.js', 'policy.test.js', 'outbox.test.js'] },
  { feature: '端到端加密 / 密钥轮换', files: ['e2e.test.js', 'rekey.test.js'] },
  { feature: '记忆 / 召回 / 抽取', files: ['memory.test.js', 'facts.test.js', 'memory-eval.test.js', 'memory-extract.test.js', 'memory-remember.test.js', 'memory-tools.test.js'] },
  { feature: '对话 / 工具 / 线程', files: ['chat.test.js', 'chat-thread.test.js', 'chat-stream.test.js', 'chat-guards.test.js', 'compaction.test.js', 'context-budget.test.js', 'goal.test.js', 'goal-kick.test.js', 'chat-commands.test.js', 'sessions.test.js', 'session-loop.test.js', 'run-summary.test.js', 'session-archive.test.js', 'phone.test.js', 'phone-channel.test.js', 'phone-adb.test.js', 'phone-safety.test.js', 'phone-fallback.test.js', 'phone-vision.test.js', 'gateway-headers.test.js', 'thread-order.test.js', 'composer.test.js'] },
  { feature: 'MCP（本机 + 按设备）', files: ['mcp.test.js', 'mcp-remote.test.js'] },
  { feature: 'IM 渠道（webhook + Koishi）', files: ['channels.test.js', 'channels-primary.test.js', 'koishi.test.js', 'feishu-register.test.js', 'qq-register.test.js'] },
  { feature: '自我管理（技能/定时/MCP）', files: ['self-manage.test.js'] },
  { feature: '语音状态机', files: ['voice.test.js'] },
  { feature: '定时 / 主动 / 时区', files: ['cron.test.js', 'timezone.test.js', 'proactive.test.js'] },
  { feature: '备份 / 日志 / 镜像', files: ['backup.test.js', 'backup-scheduler.test.js', 'logger.test.js', 'mirror.test.js'] },
  { feature: '模型 / 浏览器 / 更新 / 其它', files: ['models.test.js', 'model-catalog.test.js', 'model-fallback.test.js', 'browser.test.js', 'updater.test.js', 'decode.test.js'] },
  { feature: '文档与链接守卫', files: ['docs.test.js'] },
];

function runGroup(group) {
  const started = Date.now();
  const result = spawnSync('node', ['--test', '--test-concurrency=1', ...group.files.map((file) => join('test', file))], {
    encoding: 'utf8',
    timeout: 600_000,
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const number = (label) => {
    const match = output.match(new RegExp(`# ${label} (\\d+)`));
    return match ? Number(match[1]) : 0;
  };
  if (result.error) return { ...group, pass: 0, fail: 1, error: result.error.message, ms: Date.now() - started };
  return {
    ...group,
    pass: number('pass'),
    fail: number('fail') + (result.status === 0 ? 0 : 1),
    skipped: number('skipped'),
    ms: Date.now() - started,
  };
}

const rows = GROUPS.map(runGroup);
const totalPass = rows.reduce((sum, row) => sum + row.pass, 0);
const totalFail = rows.reduce((sum, row) => sum + row.fail, 0);
const totalMs = rows.reduce((sum, row) => sum + row.ms, 0);

const lines = [];
lines.push('| 功能 | 用例 | 通过 | 失败 | 耗时 |');
lines.push('|---|---|---|---|---|');
for (const row of rows) {
  lines.push(`| ${row.feature} | ${row.files.length} 个文件 | ${row.pass} | ${row.fail} | ${(row.ms / 1000).toFixed(1)}s |`);
}
lines.push(`| **合计** | ${rows.length} 组 | **${totalPass}** | **${totalFail}** | **${(totalMs / 1000).toFixed(1)}s** |`);

console.log(lines.join('\n'));
if (!process.argv.includes('--no-write')) {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const doc = `# 全功能回归结果\n\n> 生成方式：\`node scripts/regression.mjs\`（${today}，Windows 11 / Node ${process.version}）\n\n${lines.join('\n')}\n\n失败项为 0 才算通过。\n`;
  writeFileSync(join('docs', 'regression.md'), doc, 'utf8');
  console.log('\n已写入 docs/regression.md');
}
process.exit(totalFail === 0 ? 0 : 1);
