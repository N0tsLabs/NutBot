/**
 * 身份镜像：把 op log 里的身份/偏好/记忆/对话渲染成人能读的文本。
 *
 * 验三件事：
 *   1. 内容真的写进去了（名字、语气、称呼、事实、对话纪要）；
 *   2. 目录可以整份拷走给别的 AI 读（有 README 说明怎么读）；
 *   3. 密钥永远不会写进这个目录。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHarness } from '../src/harness/server.js';
import { createLogger } from '../src/core/logger.js';

const silent = createLogger('test', { level: 'silent' });

function walk(dir, prefix = '') {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const relative = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) out.push(...walk(full, relative));
    else out.push([relative, readFileSync(full, 'utf8')]);
  }
  return out;
}

test('身份镜像：agent/ 可读、可带走、不含密钥', { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n0ts-mirror-'));
  let server = null;
  t.after(async () => {
    await server?.close();
    rmSync(home, { recursive: true, force: true });
  });

  server = await startHarness({
    home,
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    init: { name: '坚果', deviceName: '测试机' },
  });
  const core = server.core;

  core.state.updatePersona({ name: '豆豆', tone: '温柔、简短，一句话说完', boundaries: '不主动翻隐私文件' });
  core.state.updateIdentity({ userName: '阿泽' });
  core.state.set('profile/city', '北京');
  core.state.set('profile/preferences', '喜欢先看结论');
  core.state.set('fact/f_morning', '用户习惯早上处理积压的消息');
  core.chat.append({
    id: 'msg_mirror_1',
    role: 'user',
    kind: 'text',
    text: '以后叫你豆豆',
    at: new Date().toISOString(),
    deviceId: core.deviceId,
  });
  core.kick();

  // 防抖到期后自动写盘（不手动 flush）
  await new Promise((resolve) => setTimeout(resolve, 2500));
  core.mirror.flush(true);

  const dir = join(home, 'agent');
  const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8');
  assert.match(agents, /豆豆/);
  assert.match(agents, /温柔、简短/);
  assert.match(agents, /不主动翻隐私文件/);
  assert.match(agents, /阿泽/);
  assert.match(agents, /测试机/);

  const profile = readFileSync(join(dir, 'profile.md'), 'utf8');
  assert.match(profile, /阿泽/);
  assert.match(profile, /北京/);
  assert.match(profile, /喜欢先看结论/);

  const memory = readFileSync(join(dir, 'memory.md'), 'utf8');
  assert.match(memory, /早上处理积压的消息/);

  const journalFiles = readdirSync(join(dir, 'journal'));
  assert.ok(journalFiles.length >= 1, '应该至少有一个月度纪要');
  const journal = readFileSync(join(dir, 'journal', journalFiles[0]), 'utf8');
  assert.match(journal, /以后叫你豆豆/);

  const readme = readFileSync(join(dir, 'README.md'), 'utf8');
  assert.match(readme, /AGENTS\.md/);
  assert.match(readme, /memory\.ops\.jsonl/);

  // 密钥不能出现在这个目录的任何文件里
  const secrets = [core.settings.key, core.settings.uiToken].filter(Boolean);
  assert.ok(secrets.length >= 2);
  for (const [relative, content] of walk(dir)) {
    for (const secret of secrets) {
      assert.equal(content.includes(secret), false, `${relative} 泄露了密钥`);
    }
  }
});
