/**
 * Agent 身份的可读镜像。
 *
 * op log（data/memory.ops.jsonl）是机器格式：append-only、带 HLC、可合并，
 * 但它不适合「拷给别人 / 给另一个 AI 读」。所以这里把同一份状态渲染成人能读的
 * 纯文本，落在 <软件目录>/agent/ 下：
 *
 *   agent/README.md      这个目录是什么、从哪来
 *   agent/AGENTS.md      它是谁：名字、语气、边界、协作方式
 *   agent/profile.md     你是谁：称呼、偏好、习惯
 *   agent/memory.md      长期事实
 *   agent/journal/*.md   它做过什么（按月的对话纪要）
 *
 * 约定：
 *  - op log 是唯一真相，这里是**派生视图**，每次变化后重建；
 *  - 只写不删，且绝不写入密钥（harness.json 里的 key / uiToken 不进这个目录）；
 *  - 手改会被覆盖：要改身份请跟它说，或在设置页改。
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { normalizeFact } from '../memory/facts.js';

const PROFILE_LABELS = {
  work: '工作',
  interests: '兴趣',
  hobbies: '爱好',
  goals: '目标',
  city: '城市',
  preferences: '偏好',
  routines: '作息',
  important_people: '重要的人',
};

const JOURNAL_DAYS = 45;
const JOURNAL_PER_MONTH = 400;
const LINE_MAX = 200;

function oneLine(value, max = LINE_MAX) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function dayOf(value) {
  const ms = typeof value === 'number' ? value : Date.parse(String(value || ''));
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Date(ms).toISOString().slice(0, 10);
}

function monthOf(value) {
  const day = dayOf(value);
  return day ? day.slice(0, 7) : '';
}

function profileEntries(core) {
  return core.memory
    .list({ prefix: 'profile/', limit: 100 })
    .filter((entry) => entry.type === 'value' && !entry.deleted && entry.value !== '')
    .map((entry) => ({
      key: String(entry.key).replace(/^profile\//, ''),
      value: entry.value,
      day: dayOf(entry.updatedAt),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

function factEntries(core) {
  return core.memory
    .list({ prefix: 'fact/', limit: 500 })
    .filter((entry) => entry.type === 'value' && !entry.deleted)
    .map((entry) => ({ fact: normalizeFact(entry.value), day: dayOf(entry.updatedAt) }))
    .filter((item) => item.fact.text && !item.fact.validTo)
    .map((item) => ({ text: oneLine(item.fact.text, 300), day: item.day }))
    .sort((a, b) => String(b.day).localeCompare(String(a.day)));
}

function journalMessages(core) {
  const since = Date.now() - JOURNAL_DAYS * 24 * 3600 * 1000;
  return core.chat
    .rawMessages(600)
    .filter((message) => message && (message.role === 'user' || message.role === 'assistant' || message.role === 'tool'))
    .filter((message) => {
      const at = Date.parse(String(message.at || ''));
      return Number.isFinite(at) ? at >= since : true;
    })
    .filter((message) => ['text', 'tool', 'error'].includes(message.kind || 'text'));
}

function renderReadme(core, docs) {
  const name = core.state.displayName();
  return `# ${name} 的身份目录

这是「${name}」的**可读副本**，用来回答一个问题：如果哪天你想换一个 AI，
怎么让它立刻知道「你是谁、我是谁、我们怎么协作」。

- 源数据：\`data/memory.ops.jsonl\`（append-only 操作日志，跨设备同步）
- 本目录：每次状态变化后自动重建的纯文本镜像，**手改会被覆盖**
- 不含任何密钥：模型 API Key、配对密钥、设备令牌都在 \`harness.json\`，不会写到这里

## 给接手这个身份的 AI 读

1. 先读 \`AGENTS.md\`：它叫什么、什么语气、什么边界、怎么跟人协作；
2. 再读 \`profile.md\`：用户怎么称呼、有什么长期偏好；
3. \`memory.md\` 是沉淀下来的长期事实，\`journal/\` 是按月的过程记录；
4. 这些内容会持续增长，冲突时以日期较新的为准。

## 目录

| 文件 | 内容 |
|---|---|
| \`AGENTS.md\` | 身份与协作约定 |
| \`profile.md\` | 用户画像 |
| \`memory.md\` | 长期事实（${docs.factCount} 条） |
| \`journal/\` | 对话纪要（最近 ${JOURNAL_DAYS} 天） |

_最后生成：${new Date().toISOString()}_
`;
}

function renderAgents(core, docs) {
  const profile = core.state.profile();
  const persona = core.state.persona();
  const identity = core.state.identity();
  const devices = core.state.devices().filter((device) => device?.id);
  const name = core.state.displayName();
  const lines = [
    `# ${name}`,
    '',
    '> 这个文件描述「这个助手是谁」。任何 AI 读完都应该能扮演同一个它。',
    '',
    '## 身份',
    '',
    `- 名字：${name}`,
    `- 创建时间：${profile.createdAt || '未知'}`,
    `- 当前对话设备：${core.settings?.device?.name || '本机'}`,
    '',
    '## 语气',
    '',
    persona.tone || '（未设置）',
    '',
    '## 边界',
    '',
    persona.boundaries || '（未设置）',
    '',
  ];
  if (persona.systemPrompt) {
    lines.push('## 额外要求', '', persona.systemPrompt, '');
  }
  lines.push(
    '## 怎么跟用户协作',
    '',
    `- 用户的称呼：${identity.userName || '（还没告诉它）'}`,
    `- 默认一次回一句话，除非用户要方案；先回应，再给结论`,
    '- 需要事实时先查（文件/命令/记忆），不编造',
    '- 写文件、执行命令前要征得同意',
    '',
    '## 它能碰到哪些设备',
    '',
    ...(devices.length
      ? devices.map((device) => `- ${device.name || device.id}（${device.platform || '未知平台'}${device.role === 'server' ? '，服务器' : ''}）`)
      : ['- 只有本机']),
    '',
    '## 已知的长期事实',
    '',
    ...(docs.facts.length ? docs.facts.slice(0, 40).map((fact) => `- ${fact.text}`) : ['- （还没有）']),
    '',
    `_由 ${name} 自动生成于 ${new Date().toISOString()}_`,
    '',
  );
  return lines.join('\n');
}

function renderProfile(core, docs) {
  const identity = core.state.identity();
  const lines = [
    '# 用户画像',
    '',
    '## 称呼',
    '',
    `- 你叫他：${identity.userName || '（还没定）'}`,
  ];
  if (Array.isArray(identity.aliases) && identity.aliases.length) {
    lines.push(`- 别名：${identity.aliases.join('、')}`);
  }
  lines.push(
    `- 时区：${identity.timezone || '未知'}`,
    `- 语言：${identity.locale || 'zh-CN'}`,
    '',
  );

  const known = new Map(docs.profile.map((entry) => [entry.key, entry]));
  const sections = [];
  for (const [key, label] of Object.entries(PROFILE_LABELS)) {
    const entry = known.get(key);
    if (entry) sections.push(`### ${label}\n\n${oneLine(entry.value, 400)}\n`);
  }
  for (const entry of docs.profile) {
    if (PROFILE_LABELS[entry.key]) continue;
    sections.push(`### ${entry.key}\n\n${oneLine(entry.value, 400)}\n`);
  }
  if (!sections.length) sections.push('_还没有记录：多聊几次，它会自己总结。_\n');
  lines.push('## 已知', '', ...sections);
  lines.push(`_最后生成：${new Date().toISOString()}_`, '');
  return lines.join('\n');
}

function renderMemory(core, docs) {
  const lines = [
    '# 长期事实',
    '',
    `共 ${docs.facts.length} 条，来自每轮对话后的自动抽取（\`fact/*\`）。`,
    '',
  ];
  if (!docs.facts.length) {
    lines.push('_还没有事实。聊天时提到「长期有效」的信息，它会记在这里。_');
  } else {
    for (const fact of docs.facts) {
      lines.push(`- ${fact.day ? `${fact.day} · ` : ''}${fact.text}`);
    }
  }
  lines.push('', `_最后生成：${new Date().toISOString()}_`, '');
  return lines.join('\n');
}

function renderJournal(core) {
  const months = new Map();
  for (const message of journalMessages(core)) {
    const month = monthOf(message.at) || monthOf(Date.now());
    if (!month) continue;
    if (!months.has(month)) months.set(month, []);
    const bucket = months.get(month);
    if (bucket.length >= JOURNAL_PER_MONTH) continue;
    const day = dayOf(message.at);
    const time = (() => {
      const ms = Date.parse(String(message.at || ''));
      return Number.isFinite(ms) ? new Date(ms).toISOString().slice(11, 16) : '';
    })();
    const speaker = message.role === 'user' ? '你' : message.role === 'assistant' ? '它' : '工具';
    bucket.push(`- ${day} ${time} ${speaker}：${oneLine(message.text || '（无内容）', 160)}`);
  }

  const docs = {};
  for (const [month, lines] of months) {
    docs[`journal/${month}.md`] = [
      `# ${month} 纪要`,
      '',
      '> 这是对话与操作的按月记录，用来回答「它最近做过什么」。',
      '',
      ...lines.slice().reverse(),
      '',
      `_最后生成：${new Date().toISOString()}_`,
      '',
    ].join('\n');
  }
  return docs;
}

/**
 * 生成全部镜像文件：{ 相对路径: 内容 }。
 * @param {any} core
 */
export function renderAgentDocs(core) {
  const docs = {
    profile: profileEntries(core),
    facts: factEntries(core),
  };
  const out = {
    'README.md': renderReadme(core, docs),
    'AGENTS.md': renderAgents(core, docs),
    'profile.md': renderProfile(core, docs),
    'memory.md': renderMemory(core, docs),
    ...renderJournal(core),
  };
  return out;
}

function writeAtomic(file, content) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, file);
}

export class AgentMirror {
  /**
   * @param {{ core: any, dir: string, logger?: any, delayMs?: number }} options
   */
  constructor(options) {
    this.core = options.core;
    this.dir = options.dir;
    this.logger = options.logger;
    this.delayMs = options.delayMs ?? 1500;
    this.timer = null;
    this.dirty = false;
    this.lastError = null;
  }

  /** 状态变了：合并成一次写盘。 */
  schedule() {
    if (!this.dir) return;
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.delayMs);
    this.timer.unref?.();
  }

  /** 同步写盘；force 用于启动时与退出时。 */
  flush(force = false) {
    if (!this.dir) return false;
    if (!this.dirty && !force) return false;
    try {
      const docs = renderAgentDocs(this.core);
      for (const [relative, content] of Object.entries(docs)) {
        writeAtomic(join(this.dir, relative), content);
      }
      this.dirty = false;
      this.lastError = null;
      return true;
    } catch (err) {
      this.lastError = err.message;
      this.logger?.warn?.('身份镜像写入失败', { error: err.message });
      return false;
    }
  }

  close() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.flush(true);
  }
}
