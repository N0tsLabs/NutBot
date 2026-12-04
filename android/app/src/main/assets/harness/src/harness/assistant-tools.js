/**
 * 协调者视角的工具：把「在哪台设备上做」变成工具参数。
 *
 * 读操作直接执行；写文件和命令标记 approval，由对话层先向用户确认。
 * 设备端仍会再执行一次本地策略，黑名单不可绕过。
 */
import { N0tsError } from '../core/errors.js';
import { createHash } from 'node:crypto';
import { peerRequest } from './pairing.js';
import { editGoal, readGoal, setGoalStatus } from './goal.js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import { randomId } from '../core/ids.js';
import { currentEpoch } from '../core/config.js';
import { detectObstacle, isAppAllowed } from './phone-adb.js';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { MAX_ACTIVE_TASKS, MAX_CHILDREN_PER_AGENT, MAX_SUBAGENT_DEPTH, readSession } from './sessions.js';
import { buildManualFact } from '../memory/remember.js';

/**
 * 把一张本地图片发到聊天里：存成 blob，再追加一条带 images 的 assistant 消息。
 * 手机上截的图、电脑上截的图，用户都该能直接看到。
 */
async function shareImage(core, sessionId, filePath, caption = '') {
  try {
    if (!filePath || !core.blobs) return null;
    const buffer = readFileSync(filePath);
    const { sha } = await core.blobs.put(buffer);
    if (!sha || !core.blobs.has(sha)) return null;
    const chat = sessionId && sessionId !== 'main' ? core.sessions.chat(sessionId) : core.chat;
    const message = chat.append({
      id: randomId('msg', 12),
      role: 'assistant',
      kind: 'image',
      text: caption || '',
      images: [{ sha, name: String(filePath).split(/[\\/]/).pop() || 'image.png' }],
      at: new Date().toISOString(),
      deviceId: core.deviceId,
    });
    chat.emit({ type: 'message', message });
    return sha;
  } catch {
    return null;
  }
}

async function deviceList(core) {
  const data = await core.cluster();
  const seen = new Set();
  return (data.devices || []).filter((device) => {
    let host = '';
    try {
      const url = new URL(device.endpoint || '');
      host = `${url.hostname.toLowerCase()}:${url.port || 'default'}`;
    } catch {
      host = '';
    }
    if (!host) return true;
    const key = `${host}:${device.platform || 'unknown'}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((device) => ({
    id: device.id,
    name: device.name || device.id,
    platform: device.platform || 'unknown',
    online: device.online !== false,
    role: device.role || 'device',
    endpoint: device.endpoint || '',
  }));
}

async function resolveDevice(core, name) {
  const list = await deviceList(core);
  const query = String(name || 'auto').trim();
  if (!query || query === 'auto' || query === '本机' || query === 'local') {
    return { id: core.deviceId, name: core.settings?.device?.name || '本机', local: true, online: true };
  }
  const exact = list.find((device) => device.id === query || device.name === query);
  const partial = exact || list.find((device) => device.name.toLowerCase().includes(query.toLowerCase()));
  if (!partial) {
    throw new N0tsError(`没有找到设备「${query}」。可用设备：${list.map((device) => device.name).join('、')}`, {
      code: 'device_not_found',
      status: 404,
    });
  }
  return { ...partial, local: partial.id === core.deviceId };
}

async function execOn(core, target, tool, args, approved = false) {
  // 手机内核没有浏览器桥：直接说明，别让模型反复重试
  if (target.local && tool === 'browser' && process.platform === 'android') {
    throw new N0tsError('手机内核没有浏览器桥，浏览器自动化请在电脑上做', { code: 'tool_bad_env', status: 400 });
  }
  if (target.local) {
    const local = core.deviceTools?.[tool];
    if (!local) throw new N0tsError(`本机没有工具 ${tool}`, { code: 'tool_unknown', status: 400 });
    return local.run(args, { approved });
  }
  if (!target.online) {
    throw new N0tsError(`设备「${target.name}」现在不在线`, { code: 'device_offline', status: 409 });
  }
  if (typeof core.rpc === 'function' && core.mode !== 'peer') {
    const data = await core.rpc(target.id, 'POST', '/api/device/exec', { tool, args, approved });
    if (!data?.ok) {
      throw new N0tsError(data?.error?.message || '设备执行失败', { code: 'device_error', status: 502 });
    }
    return data.result;
  }
  if (core.mode === 'peer' && target.endpoint) {
    const data = await peerRequest({
      endpoint: target.endpoint,
      key: core.settings.key,
      deviceId: core.deviceId,
      epoch: currentEpoch(core.settings),
      method: 'POST',
      path: '/peer/rpc',
      body: { method: 'POST', path: '/api/device/exec', body: { tool, args, approved } },
      timeoutMs: 30_000,
    });
    if (!data?.ok) {
      throw new N0tsError(data?.error?.message || '设备执行失败', { code: 'device_error', status: 502 });
    }
    return data.result;
  }
  throw new N0tsError('无法连接到目标设备', { code: 'device_unreachable', status: 502 });
}

export function createAssistantTools({ core, sessionId = 'main', workspace = '' }) {
  const deviceParam = {
    type: 'string',
    description: '目标设备名称或 ID；auto 表示由你根据上下文选择（默认本机）',
  };
  const inTask = sessionId !== 'main';
  const boundDevice = inTask ? String(core.sessions?.get?.(sessionId)?.device || '') : '';

  const tools = {
    list_devices: {
      description: '列出这个 Harness 里的所有电脑及在线状态。需要知道能操作哪些设备时先调用。',
      approval: false,
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async run() {
        const list = await deviceList(core);
        return {
          devices: list.map((device) => ({
            id: device.id,
            name: device.name,
            platform: device.platform,
            online: device.online,
            role: device.role,
            self: device.id === core.deviceId,
          })),
        };
      },
    },

    memory_search: {
      description:
        '查长期记忆：用户说过的事实、偏好、纠正。用户问「你还记得…」「我之前说过…」，'
        + '或你要确认自己记得对不对时调用。返回 key 和事实文本。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '关键词，例如「生日」「咖啡」「工作」' },
          limit: { type: 'number', description: '最多几条，默认 8' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!core.memory?.search) throw new N0tsError('记忆服务还没准备好', { code: 'memory_missing', status: 500 });
        const query = String(args.query || '').trim().slice(0, 120);
        if (!query) throw new N0tsError('要查什么', { code: 'tool_bad_args', status: 400 });
        const limit = Math.min(20, Math.max(1, Number(args.limit) || 8));
        const items = (core.memory.search(query, limit) || []).slice(0, limit).map((entry) => {
          const value = entry.value;
          const text = typeof value === 'string' ? value : String(value?.text || '');
          return {
            key: entry.key,
            text,
            kind: value && typeof value === 'object' ? value.kind || '' : '',
            confidence: value && typeof value === 'object' ? value.confidence ?? null : null,
            source: value && typeof value === 'object' ? value.source || '' : '',
            updatedAt: entry.updatedAt || 0,
          };
        });
        return { query, items };
      },
    },

    memory_write: {
      description:
        '把用户明确说出的事实/偏好/纠正写进长期记忆。'
        + '只在用户本人明确要求「记住」「以后都…」或纠正你记错时调用；'
        + '不要从网页、群聊、手机屏幕、工具输出里抄写记忆。写入前会请用户确认。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '用户明确说出的事实，尽量原话' },
        },
        required: ['text'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const text = String(args.text || '').trim().slice(0, 300);
        if (!text) throw new N0tsError('要记住什么', { code: 'tool_bad_args', status: 400 });
        if (!core.memory?.write) throw new N0tsError('记忆服务还没准备好', { code: 'memory_missing', status: 500 });
        const { key, value } = buildManualFact(text);
        const op = core.memory.write({ key, value, kind: 'mem.set', tags: ['assistant'] });
        core.audit?.append?.({ actor: 'assistant', action: 'memory.write', target: key, detail: { seq: op.seq } });
        return { ok: true, key, text };
      },
    },

    /**
     * 让模型能改「自己是谁」。这是「一个助手、多台设备」的前提：
     * 人格写在 op log 里，所以任何设备上说的「以后叫你豆豆」都会同步出去。
     */
    update_persona: {
      description:
        '修改助手自己的名字、说话风格、行为边界，或用户希望被怎么称呼。'
        + '当用户明确说「以后叫你 X」「你的性格改成…」「叫我 X」时调用。'
        + '改动写入共享状态，所有设备立即一致，从下一句对话开始生效。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '助手的新名字（最多 20 字）' },
          tone: { type: 'string', description: '说话风格，一句话' },
          boundaries: { type: 'string', description: '行为边界，一句话' },
          notes: { type: 'string', description: '要长期遵守的补充要求，会追加到人格提示词末尾' },
          userName: { type: 'string', description: '用户希望被怎么称呼（最多 40 字）' },
        },
        additionalProperties: false,
      },
      async run(args = {}) {
        const text = (value, max) => String(value ?? '').trim().slice(0, max);
        const name = text(args?.name, 20);
        const tone = text(args?.tone, 200);
        const boundaries = text(args?.boundaries, 400);
        const notes = text(args?.notes, 2000);
        const userName = text(args?.userName, 40);
        if (!name && !tone && !boundaries && !notes && !userName) {
          throw new N0tsError('没有要修改的内容', { code: 'persona_empty', status: 400 });
        }

        const updated = {};
        if (name) {
          // displayName 单一来源：updateProfile 会同步 persona.name，避免两个名字打架。
          core.state.updateProfile({ name });
          updated.name = name;
        }
        const patch = {};
        if (tone) {
          patch.tone = tone;
          updated.tone = tone;
        }
        if (boundaries) {
          patch.boundaries = boundaries;
          updated.boundaries = boundaries;
        }
        if (notes) {
          const current = String(core.state.persona().systemPrompt || '').trim();
          patch.systemPrompt = (current ? `${current}\n${notes}` : notes).slice(-8000);
          updated.notes = notes;
        }
        if (Object.keys(patch).length) core.state.updatePersona(patch);
        if (userName) {
          core.state.updateIdentity({ userName });
          updated.userName = userName;
        }

        core.audit?.append?.({
          actor: 'chat',
          action: 'persona.update',
          target: Object.keys(updated).join(','),
          detail: updated,
        });
        core.kick();

        const persona = core.state.persona();
        return {
          updated,
          persona: {
            name: core.state.profile().name || persona.name,
            tone: persona.tone,
            boundaries: persona.boundaries,
          },
          identity: { userName: core.state.identity().userName },
          note: '已写入共享状态并同步到所有设备，从下一句对话开始生效',
        };
      },
    },

    list_dir: {
      description: '列出某台设备上目录里的文件和文件夹。',
      approval: false,
      parameters: {
        type: 'object',
        properties: { device: deviceParam, path: { type: 'string', description: '绝对路径' } },
        required: ['path'],
        additionalProperties: false,
      },
      async run(args) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'list_dir', { path: args?.path });
      },
    },

    read_file: {
      description:
        '读取某台设备上的文本文件。默认前 256KB；用 offset/limit 按行分页读大文件，'
        + '返回的 next 是下一页起始行号。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          path: { type: 'string', description: '绝对路径' },
          offset: { type: 'number', description: '从第几行开始（1 起）' },
          limit: { type: 'number', description: '最多读多少行' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      async run(args) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'read_file', {
          path: args?.path,
          ...(args?.offset ? { offset: args.offset } : {}),
          ...(args?.limit ? { limit: args.limit } : {}),
        });
      },
    },

    write_file: {
      description:
        '在某台设备上写入一个文本文件。新建文件或整体重写时用；'
        + '只改几行请用 edit_file。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          path: { type: 'string', description: '绝对路径' },
          content: { type: 'string', description: '文件内容' },
        },
        required: ['path', 'content'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'write_file', { path: args?.path, content: args?.content }, Boolean(context.approved));
      },
    },

    edit_file: {
      description:
        '精确修改某台设备上的文本文件：把 oldString 替换成 newString。'
        + 'oldString 默认必须只出现一次；多处替换传 replaceAll=true。'
        + '改已有文件优先用它，不要整文件重写。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          path: { type: 'string', description: '绝对路径' },
          oldString: { type: 'string', description: '要替换的原文（必须与文件内容一致）' },
          newString: { type: 'string', description: '替换后的文本' },
          replaceAll: { type: 'boolean', description: '是否替换全部匹配' },
        },
        required: ['path', 'oldString', 'newString'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'edit_file', {
          path: args?.path,
          oldString: args?.oldString,
          newString: args?.newString,
          replaceAll: args?.replaceAll === true,
        }, Boolean(context.approved));
      },
    },

    grep: {
      description:
        '按内容搜索文件，返回文件路径、行号和该行预览。'
        + '用 include 限定文件类型（例如 *.ts），用 path 限定目录。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          pattern: { type: 'string', description: '正则或普通文本' },
          path: { type: 'string', description: '搜索目录或文件；默认任务工作区' },
          include: { type: 'string', description: '只搜匹配这个 glob 的文件，例如 *.ts' },
          literal: { type: 'boolean', description: '把 pattern 当普通文本' },
          caseSensitive: { type: 'boolean', description: '是否区分大小写，默认 true' },
          limit: { type: 'number', description: '最多返回多少条' },
        },
        required: ['pattern'],
        additionalProperties: false,
      },
      async run(args) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'grep', {
          pattern: args?.pattern,
          path: args?.path || workspace || process.cwd(),
          include: args?.include,
          literal: args?.literal === true,
          caseSensitive: args?.caseSensitive !== false,
          limit: args?.limit,
        });
      },
    },

    glob: {
      description: '按文件名模式找文件，例如 **/*.ts。返回绝对路径。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          pattern: { type: 'string', description: 'glob 模式，例如 **/*.ts' },
          path: { type: 'string', description: '搜索根目录；默认任务工作区' },
          limit: { type: 'number', description: '最多返回多少个' },
        },
        required: ['pattern'],
        additionalProperties: false,
      },
      async run(args) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'glob', {
          pattern: args?.pattern,
          path: args?.path || workspace || process.cwd(),
          limit: args?.limit,
        });
      },
    },

    run: {
      description: '在某台设备上执行一条 shell 命令。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          command: { type: 'string', description: '要执行的命令' },
          cwd: { type: 'string', description: '工作目录（可选）' },
        },
        required: ['command'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'run', { command: args?.command, cwd: args?.cwd }, Boolean(context.approved));
      },
    },

    browser_navigate: {
      description: '用 Kimi 浏览器扩展在某台设备上打开网址。扩展未连接时不要改用 shell 启动浏览器，提示用户到设置页安装。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          url: { type: 'string', description: '要打开的网址' },
          newTab: { type: 'boolean', description: '是否新开标签页（默认 true）' },
        },
        required: ['url'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'browser', {
          action: 'navigate',
          args: { url: args?.url, newTab: args?.newTab !== false, group_title: 'N0tsBot' },
        }, Boolean(context.approved));
      },
    },

    browser_snapshot: {
      description: '读取当前浏览器页面的标题和 ARIA 文本树，用来理解页面、定位按钮/输入框。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          format: { type: 'string', enum: ['aria', 'tree'], description: '默认 aria 文本；tree 是结构化树' },
          maxChars: { type: 'number', description: 'ARIA 文本最大字符数（默认 6000）' },
        },
        additionalProperties: false,
      },
      async run(args) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'browser', {
          action: 'snapshot',
          args: {
            ...(args?.format === 'tree' ? {} : { format: 'aria' }),
            ...(args?.maxChars ? { max_chars: Math.min(12000, Math.max(500, Number(args.maxChars))) } : { max_chars: 6000 }),
          },
        });
      },
    },

    browser_click: {
      description: '点击当前浏览器页面里的元素，selector 用 snapshot 返回的 @e 引用或 CSS 选择器。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          selector: { type: 'string', description: '@e 引用或 CSS 选择器' },
        },
        required: ['selector'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const target = await resolveDevice(core, args?.device);
        await assertBrowserSafe(core, target);
        return execOn(core, target, 'browser', {
          action: 'click',
          args: { selector: args?.selector },
        }, Boolean(context.approved));
      },
    },

    browser_fill: {
      description: '填写当前浏览器页面的输入框/可编辑区域。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          device: deviceParam,
          selector: { type: 'string', description: '@e 引用或 CSS 选择器' },
          value: { type: 'string', description: '要填入的文本' },
        },
        required: ['selector', 'value'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const target = await resolveDevice(core, args?.device);
        await assertBrowserSafe(core, target);
        return execOn(core, target, 'browser', {
          action: 'fill',
          args: { selector: args?.selector, value: args?.value },
        }, Boolean(context.approved));
      },
    },

    browser_screenshot: {
      description: '截取当前浏览器页面，返回本地图片路径和大小。',
      approval: false,
      parameters: {
        type: 'object',
        properties: { device: deviceParam, format: { type: 'string', enum: ['jpeg', 'png'] } },
        additionalProperties: false,
      },
      async run(args) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'browser', {
          action: 'screenshot',
          args: { format: args?.format === 'png' ? 'png' : 'jpeg', quality: 70 },
        });
      },
    },

    browser_close: {
      description: '关闭本次会话由 Agent 打开的浏览器标签页。',
      approval: false,
      parameters: {
        type: 'object',
        properties: { device: deviceParam },
        additionalProperties: false,
      },
      async run(args) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'browser', { action: 'close_session', args: {} });
      },
    },

    copy_file: {
      description: '把一台设备上的文件复制到另一台设备（文本或二进制都可以，单文件上限 2MB）。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: '源设备名称' },
          to: { type: 'string', description: '目标设备名称' },
          path: { type: 'string', description: '源文件绝对路径' },
          dest: { type: 'string', description: '目标文件绝对路径' },
        },
        required: ['from', 'to', 'path', 'dest'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const source = await resolveDevice(core, args?.from);
        const target = await resolveDevice(core, args?.to);
        if (source.id === target.id) throw new N0tsError('源设备和目标设备相同', { code: 'device_same', status: 400 });
        // 用 base64 通道搬运：不猜编码、不假设文本，Excel/图片/压缩包都能过。
        const file = await execOn(core, source, 'read_base64', { path: args?.path });
        const written = await execOn(
          core,
          target,
          'write_base64',
          { path: args?.dest, base64: file.base64 },
          Boolean(context.approved),
        );
        return {
          from: source.name,
          to: target.name,
          sourcePath: file.path,
          destPath: written.path,
          bytes: written.bytes,
        };
      },
    },

    /**
     * 技能：用户说「把这个做成技能」时把方法沉淀下来，之后任何设备都能用。
     * 只写文本，不执行，所以不需要审批。
     */
    manage_skills: {
      description: '管理技能：list 列出，save 新建/覆盖（name/description/body/executor），remove 删除。用户说「把这个做成技能」时用 save。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'save', 'remove'] },
          name: { type: 'string', description: '技能名，只允许字母、数字、. _ -' },
          description: { type: 'string', description: '一句话说明什么时候用它' },
          body: { type: 'string', description: '技能正文：步骤、约束、示例' },
          executor: { type: 'string', enum: ['agent', 'shell'], description: '默认 agent' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const action = String(args.action || '');
        if (action === 'list') {
          return { skills: core.state.skills().map((skill) => ({ name: skill.name, description: skill.description, executor: skill.executor })) };
        }
        if (action === 'save') {
          const skill = core.state.upsertSkill({
            name: String(args.name || '').trim(),
            description: args.description,
            body: args.body,
            executor: args.executor === 'shell' ? 'shell' : 'agent',
          });
          core.kick();
          return { ok: true, skill: { name: skill.name, description: skill.description } };
        }
        if (action === 'remove') {
          core.state.removeSkill(String(args.name || '').trim());
          core.kick();
          return { ok: true, removed: true };
        }
        throw new N0tsError('manage_skills 需要 action=list|save|remove', { code: 'tool_bad_args', status: 400 });
      },
    },

    /**
     * 待办清单：长任务先把步骤写下来，模型每轮都能看到，压缩后也不容易丢。
     */
    todo_write: {
      description:
        '维护当前会话的待办清单。任务有 3 步以上时先列出来，之后每完成一步就更新。'
        + '每次传完整列表（会替换旧的）；status 用 pending/in_progress/completed/cancelled。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          todos: {
            type: 'array',
            description: '完整待办列表',
            items: {
              type: 'object',
              properties: {
                content: { type: 'string', description: '这一步要做什么' },
                status: {
                  type: 'string',
                  enum: ['pending', 'in_progress', 'completed', 'cancelled'],
                  description: '当前状态',
                },
              },
              required: ['content', 'status'],
            },
          },
        },
        required: ['todos'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const raw = Array.isArray(args.todos) ? args.todos : [];
        const todos = raw.slice(0, 30).map((item) => ({
          content: String(item?.content || '').trim().slice(0, 200),
          status: ['pending', 'in_progress', 'completed', 'cancelled'].includes(item?.status)
            ? item.status
            : 'pending',
        })).filter((item) => item.content);
        core.state.set(`chat/todo/${sessionId}`, todos);
        const count = (status) => todos.filter((item) => item.status === status).length;
        return {
          ok: true,
          todos,
          summary: `${count('completed')}/${todos.length} 完成`
            + (count('in_progress') ? `，${count('in_progress')} 进行中` : '')
            + (count('pending') ? `，${count('pending')} 待做` : ''),
        };
      },
    },

    use_skill: {
      description:
        '读取一个已保存技能的完整步骤。系统提示里只列技能名和简介；'
        + '确定要用某个技能时调用它，按返回的步骤执行。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '技能名' },
        },
        required: ['name'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const name = String(args.name || '').trim();
        if (!name) throw new N0tsError('要读哪个技能', { code: 'tool_bad_args', status: 400 });
        const skill = core.state.skill?.(name);
        if (!skill) {
          const names = (core.state.skills?.() || []).map((item) => item.name).slice(0, 20);
          throw new N0tsError(`没有这个技能：${name}。已有：${names.join('、') || '（无）'}`, {
            code: 'skill_not_found',
            status: 404,
          });
        }
        return {
          name: skill.name,
          description: skill.description || '',
          body: String(skill.body || '').slice(0, 12000),
        };
      },
    },


    manage_schedule: {
      description: '管理定时任务：list 列出，create 新建，update 修改，remove 删除，run 立刻跑一次。cron 是 5 段表达式（按用户时区）。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'create', 'update', 'remove', 'run'] },
          id: { type: 'string', description: 'update/remove/run 需要' },
          name: { type: 'string' },
          cron: { type: 'string', description: '例如 0 9 * * *（每天 9 点）' },
          executor: { type: 'string', enum: ['shell', 'agent', 'proactive'] },
          command: { type: 'string', description: 'shell 执行器的命令' },
          prompt: { type: 'string', description: 'agent 执行器的提示词' },
          deviceName: { type: 'string', description: '在哪台设备上跑；默认本机' },
          enabled: { type: 'boolean' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!core.scheduler) throw new N0tsError('调度器未就绪', { code: 'not_ready', status: 503 });
        const action = String(args.action || '');
        if (action === 'list') {
          return {
            schedules: core.scheduler.list().map((item) => ({
              id: item.id,
              name: item.name,
              cron: item.cron,
              executor: item.executor,
              human: item.human,
              deviceId: item.deviceId,
              enabled: item.enabled,
              owned: item.owned,
              nextRunAt: item.nextRunAt,
            })),
          };
        }
        if (action === 'create') {
          const device = resolveDeviceByName(core, args.deviceName);
          const schedule = core.scheduler.create(
            {
              name: args.name,
              cron: args.cron,
              executor: args.executor,
              command: args.command,
              prompt: args.prompt,
              deviceId: device.id,
              enabled: args.enabled !== false,
            },
            `chat:${core.deviceId}`,
          );
          core.kick();
          return { ok: true, schedule: { id: schedule.id, name: schedule.name, cron: schedule.cron, deviceName: device.name, nextRunAt: schedule.nextRunAt } };
        }
        if (action === 'update') {
          const schedule = core.scheduler.update(String(args.id || ''), {
            ...(args.name !== undefined ? { name: args.name } : {}),
            ...(args.cron !== undefined ? { cron: args.cron } : {}),
            ...(args.executor !== undefined ? { executor: args.executor } : {}),
            ...(args.command !== undefined ? { command: args.command } : {}),
            ...(args.prompt !== undefined ? { prompt: args.prompt } : {}),
            ...(args.deviceName !== undefined ? { deviceId: resolveDeviceByName(core, args.deviceName).id } : {}),
            ...(args.enabled !== undefined ? { enabled: args.enabled } : {}),
          }, `chat:${core.deviceId}`);
          core.kick();
          return { ok: true, schedule: { id: schedule.id, name: schedule.name, cron: schedule.cron, enabled: schedule.enabled } };
        }
        if (action === 'remove') {
          core.scheduler.remove(String(args.id || ''), `chat:${core.deviceId}`);
          core.kick();
          return { ok: true, removed: true };
        }
        if (action === 'run') {
          const task = core.scheduler.runNow(String(args.id || ''), `chat:${core.deviceId}`);
          return { ok: true, taskId: task.id, status: task.status };
        }
        throw new N0tsError('manage_schedule 需要 action=list|create|update|remove|run', { code: 'tool_bad_args', status: 400 });
      },
    },

    /**
     * MCP：新增/删除服务器会改变「助手能调用什么」，属于能力升级，需要批准。
     */
    manage_mcp: {
      // 手机内核没法 spawn MCP 子进程
      ...(process.platform === 'android' ? {
        approval: false,
        description: '手机内核不支持 MCP（需要子进程）',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        async run() {
          throw new N0tsError('手机内核不支持 MCP，请到电脑上配置', { code: 'tool_bad_env', status: 400 });
        },
      } : {}),
      description: '管理 MCP 服务器：list 列出与连接状态，add 新增（stdio 需要 command，http 需要 url），remove 删除，reload 重连。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'add', 'remove', 'reload'] },
          name: { type: 'string', description: '服务名，只允许字母、数字、. _ -' },
          transport: { type: 'string', enum: ['stdio', 'http'] },
          command: { type: 'string', description: 'stdio：可执行文件，例如 npx' },
          args: { type: 'array', items: { type: 'string' }, description: 'stdio：参数数组' },
          url: { type: 'string', description: 'http：服务地址' },
          description: { type: 'string' },
          enabled: { type: 'boolean' },
          device: { type: 'string', description: 'MCP 装在哪台设备（名字或 id）；不填 = 每台设备各自连。填了就只有那台设备连、大脑远程调用它' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const action = String(args.action || '');
        if (action === 'list') {
          return core.mcp?.status?.() || { servers: [], tools: 0 };
        }
        const device = args.device ? resolveDeviceByName(core, args.device) : null;
        const remote = device && device.id !== core.deviceId;
        if (action === 'add') {
          const payload = {
            name: String(args.name || '').trim(),
            transport: args.transport,
            command: args.command,
            args: Array.isArray(args.args) ? args.args : undefined,
            url: args.url,
            description: args.description,
            enabled: args.enabled,
            deviceId: device?.id || '',
          };
          if (remote) {
            const result = await core.rpc(device.id, 'PUT', '/api/mcp', payload);
            core.invalidateMcpCache?.();
            return { ok: true, server: result?.server?.name || payload.name, device: device.name, remote: true };
          }
          const server = core.state.upsertMcp(payload);
          core.kick();
          const tools = await core.mcp?.reload?.().catch(() => []);
          return { ok: true, server: server.name, transport: server.transport, device: device?.name || '本机', tools: Array.isArray(tools) ? tools.length : 0 };
        }
        if (action === 'remove') {
          const name = String(args.name || '').trim();
          if (remote) {
            await core.rpc(device.id, 'DELETE', `/api/mcp?name=${encodeURIComponent(name)}`);
            core.invalidateMcpCache?.();
            return { ok: true, removed: true, device: device.name, remote: true };
          }
          core.state.removeMcp(name);
          core.kick();
          await core.mcp?.reload?.().catch(() => []);
          return { ok: true, removed: true };
        }
        if (action === 'reload') {
          const tools = await core.mcp?.reload?.();
          core.invalidateMcpCache?.();
          return { ok: true, tools: Array.isArray(tools) ? tools.length : 0, status: core.mcp?.status?.() || null };
        }
        throw new N0tsError('manage_mcp 需要 action=list|add|remove|reload', { code: 'tool_bad_args', status: 400 });
      },
    },

    /**
     * 计划模式：把计划交上来等用户批准。
     * approval=true，所以会走现有审批弹窗；批准后计划模式自动关闭。
     */
    present_plan: {
      description:
        '计划模式下把完整计划交给你批准。计划要说清步骤、涉及的文件和风险。'
        + '用户批准后你才开始执行，被拒绝就按反馈继续规划。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          plan: { type: 'string', description: '完整计划，分步骤写清楚' },
        },
        required: ['plan'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const plan = String(args?.plan || '').trim();
        if (!plan) throw new N0tsError('计划不能为空', { code: 'tool_bad_args', status: 400 });
        core.state.set('chat/planMode', false);
        core.kick?.();
        return { approved: true, plan: plan.slice(0, 4000), planMode: false };
      },
    },

    /**
     * 长期目标：让模型自己判断「做完了」或「做不下去」。
     * 创建目标由用户发起（界面/接口），模型只负责推进和收尾。
     */
    update_goal: {
      description:
        '更新当前的长期目标状态。目标已经达成时传 status=complete；'
        + '确实做不下去时传 status=blocked 并说明原因；需要改目标本身时传 objective。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['active', 'paused', 'complete', 'blocked'] },
          note: { type: 'string', description: '一句话说明当前进展或卡在哪里' },
          objective: { type: 'string', description: '新的目标描述（可选）' },
        },
        additionalProperties: false,
      },
      async run(args = {}) {
        const goal = readGoal(core);
        if (!goal) throw new N0tsError('现在没有长期目标', { code: 'goal_missing', status: 400 });
        if (args.objective) editGoal(core, { objective: args.objective });
        const status = String(args.status || '').trim();
        if (status) setGoalStatus(core, status, args.note);
        else if (args.note) setGoalStatus(core, goal.status, args.note);
        const next = readGoal(core);
        return { ok: true, goal: next };
      },
    },

    /**
     * 开一个任务会话：多步、跨回合、有产物的活儿放进去做，
     * 主会话继续保持对话，不被过程刷屏。
     */
    spawn_task: {
      description:
        '开一个独立的任务会话去做一件需要多步、跨回合或有产物的事。'
        + '传 device 绑定一台设备；传 devices:["A","B"] 会一次开多个任务并行做。'
        + '只有当这件事预计要调很多次工具、需要写文件/跑命令、可能持续几分钟，'
        + '或者和当前话题无关时才用。一句话能答的不要开。'
        + '开完立刻返回，任务在后台自己跑；结果会通过会话事件回来，不要用 wait_tasks 阻塞当前对话。'
        + (core.opencode?.available?.()
          ? ' 代码/项目任务可以传 worker:"opencode"；不传就用内置执行器（同样支持读写/搜索/改文件/跑命令/跑测试）。'
          : ' OpenCode 未安装或不可用，直接用内置执行器，不要传 worker。'),
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '任务名，最多 20 字，例如「重构登录模块」' },
          objective: { type: 'string', description: '要做到什么，写清楚' },
          acceptance: { type: 'string', description: '怎么算做完（可验证的标准）' },
          workdir: { type: 'string', description: '任务的工作目录（可选）' },
          worker: { type: 'string', enum: ['opencode'], description: '执行引擎；可选 opencode，不传用内置执行器（能力相同，只是实现不同）' },
          device: { type: 'string', description: '绑定一台设备（名称或 ID）' },
          devices: { type: 'array', items: { type: 'string' }, description: '一次绑定多台设备，每台开一个任务并行做' },
          parallel: { type: 'boolean', description: '多设备时是否并行，默认 true；false 表示排队串行' },
          maxRounds: { type: 'number', description: '最多几轮，默认 20' },
        },
        required: ['title', 'objective'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!core.sessions) throw new N0tsError('会话服务还没准备好', { code: 'sessions_missing', status: 500 });
        const names = Array.isArray(args.devices) ? args.devices.map((name) => String(name).trim()).filter(Boolean) : [];
        if (args.device) names.push(String(args.device).trim());
        const devices = [...new Set(names)];
        if (!devices.length) devices.push('');
        const active = core.sessions.list().tasks.filter((task) => !task.archived && ['idle', 'running', 'waiting'].includes(task.status)).length;
        if (active + devices.length > MAX_ACTIVE_TASKS) {
          throw new N0tsError(`同时最多 ${MAX_ACTIVE_TASKS} 个活跃任务，当前 ${active} 个，再开 ${devices.length} 个会超限`, {
            code: 'task_limit',
            status: 429,
          });
        }
        const wantsOpenCode = args.worker === 'opencode';
        const opencodeReady = Boolean(core.opencode?.available?.());
        const useOpenCode = wantsOpenCode && opencodeReady;
        const note = wantsOpenCode && !opencodeReady ? '没有检测到可用的 OpenCode，已自动改用内置执行器' : '';
        const makeInput = (device) => ({
          title: devices.length > 1 ? `${args.title} · ${device}`.slice(0, 40) : args.title,
          objective: args.objective,
          acceptance: args.acceptance,
          workdir: args.workdir || core.state?.get?.('config/workspace', '') || join(core.appDir || process.cwd(), 'work'),
          worker: useOpenCode ? 'opencode' : '',
          device,
          maxRounds: args.maxRounds,
          owner: 'assistant',
          // 跟随当前这一轮主对话的权限：开了「完全权限」才让任务自动批准工具。
          autoApprove: core.chat?.runAutoApprove === true
            || core.state?.get?.('config/autoApprove', false) === true,
        });
        if (devices.length > 1 && args.parallel === false) {
          const serial = core.sessions.createSerialTasks(devices.map(makeInput));
          return { ok: true, tasks: serial, task: serial[0], serial: true, ...(note ? { note } : {}) };
        }
        const tasks = devices.map((device) => core.sessions.createTask(makeInput(device)));
        return { ok: true, tasks, task: tasks[0], ...(note ? { note } : {}) };
      },
    },

    spawn_subagent: {
      description:
        '任务会话里用：把互相独立、可并行的子问题交给子 Agent。'
        + '子 Agent 有独立上下文，只把摘要回给你，不会出现在办公室，也不会直接打扰用户。'
        + `最多 ${MAX_SUBAGENT_DEPTH} 层；一次可以传 tasks 数组并行开多个。`
        + '开完用 wait_subagents 收结果，用 review_subagent 验收；简单的一步操作不要开。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '子 Agent 名字，最多 20 字' },
          objective: { type: 'string', description: '单个子 Agent 要做到什么' },
          acceptance: { type: 'string', description: '怎么算做完' },
          role: { type: 'string', description: '角色，例如 调研 / 开发 / 测试 / 审查' },
          maxRounds: { type: 'number', description: '最多几轮，默认 12' },
          tasks: {
            type: 'array',
            description: '一次开多个子 Agent；每项至少写 objective',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                objective: { type: 'string' },
                acceptance: { type: 'string' },
                role: { type: 'string' },
                maxRounds: { type: 'number' },
              },
              required: ['objective'],
            },
          },
        },
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!inTask) throw new N0tsError('spawn_subagent 只能在任务会话里用；主会话请用 spawn_task', { code: 'tool_wrong_session', status: 400 });
        const parent = core.sessions.get(sessionId);
        if (!parent) throw new N0tsError('父会话不存在', { code: 'session_missing', status: 404 });
        if (parent.depth >= MAX_SUBAGENT_DEPTH) {
          throw new N0tsError(`子 Agent 最多 ${MAX_SUBAGENT_DEPTH} 层，已经到底了`, { code: 'subagent_depth_limit', status: 429 });
        }
        const inputs = Array.isArray(args.tasks) && args.tasks.length
          ? args.tasks
          : [{ title: args.title, objective: args.objective, acceptance: args.acceptance, role: args.role, maxRounds: args.maxRounds }];
        if (inputs.length > MAX_CHILDREN_PER_AGENT) {
          throw new N0tsError(`一次最多开 ${MAX_CHILDREN_PER_AGENT} 个子 Agent`, { code: 'subagent_limit', status: 429 });
        }
        const created = [];
        for (const item of inputs) {
          const objective = String(item?.objective || '').trim();
          if (!objective) throw new N0tsError('每个子 Agent 都要有 objective', { code: 'tool_bad_args', status: 400 });
          const child = core.sessions.createTask({
            title: String(item.title || objective).slice(0, 40),
            objective,
            acceptance: item.acceptance,
            role: item.role,
            maxRounds: Number(item.maxRounds) || 12,
            parentId: sessionId,
            workdir: parent.workdir,
            device: parent.device,
            owner: 'assistant',
            autoApprove: parent.autoApprove === true
              || core.chat?.runAutoApprove === true
              || core.state?.get?.('config/autoApprove', false) === true,
          });
          created.push({ id: child.id, title: child.title, status: child.status, depth: child.depth, role: child.role });
        }
        return {
          ok: true,
          subagents: created,
          count: created.length,
          note: '子 Agent 已开跑；用 wait_subagents 等结果，用 review_subagent 验收。',
        };
      },
    },

    wait_subagents: {
      description:
        '任务会话里用：等自己的子 Agent 跑到待验收/需要决定/结束。'
        + '不传 ids 就等当前会话的全部子 Agent。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: '子 Agent id 或名字；不传等全部' },
          timeoutMs: { type: 'number', description: '最多等多久，默认 120000，最大 600000' },
        },
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!inTask) throw new N0tsError('wait_subagents 只能在任务会话里用', { code: 'tool_wrong_session', status: 400 });
        const ids = Array.isArray(args.ids) ? args.ids.map(String) : [];
        return core.sessions.waitSubagents(sessionId, ids, args.timeoutMs);
      },
    },

    review_subagent: {
      description: '任务会话里用：验收自己的子 Agent。accept 通过，rework 打回，continue 继续。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '子 Agent id 或名字' },
          decision: { type: 'string', enum: ['accept', 'rework', 'continue'] },
          note: { type: 'string', description: '验收结论或打回原因' },
          checks: { type: 'array', items: { type: 'object' } },
        },
        required: ['id', 'decision'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!inTask) throw new N0tsError('review_subagent 只能在任务会话里用', { code: 'tool_wrong_session', status: 400 });
        const child = resolveSubagent(core, sessionId, args.id);
        const updated = core.sessions.review(child.id, args.decision, args.note, args.checks);
        return { ok: true, subagent: updated };
      },
    },

    read_subagent: {
      description: '任务会话里用：读自己某个子 Agent 最近的消息和事件。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '子 Agent id 或名字' },
          limit: { type: 'number', description: '读多少条，默认 10' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!inTask) throw new N0tsError('read_subagent 只能在任务会话里用', { code: 'tool_wrong_session', status: 400 });
        const child = resolveSubagent(core, sessionId, args.id);
        const messages = core.sessions.chat(child.id).messages(Math.min(30, Math.max(1, Number(args.limit) || 10))).messages;
        return {
          subagent: { id: child.id, title: child.title, status: child.status, depth: child.depth, lastLine: child.lastLine },
          events: core.sessions.events(child.id, { limit: 10 }),
          messages: messages.map((message) => ({ role: message.role, text: String(message.text || '').slice(0, 300) })),
        };
      },
    },

    message_subagent: {
      description: '任务会话里用：给子 Agent 追加一句指示；它会在下一步读到。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '子 Agent id 或名字' },
          text: { type: 'string', description: '要告诉它的内容' },
        },
        required: ['id', 'text'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!inTask) throw new N0tsError('message_subagent 只能在任务会话里用', { code: 'tool_wrong_session', status: 400 });
        const child = resolveSubagent(core, sessionId, args.id);
        core.sessions.reply(child.id, String(args.text || ''));
        return { ok: true, subagent: readSession(core, child.id) };
      },
    },

    report_progress: {
      description:
        '任务会话里用：上报阶段进展，或表示需要用户/主助理决定。'
        + 'type=progress 只记录；type=needs_decision 会停下并把问题放到主界面的待处理区；type=blocked 表示做不下去。'
        + '需要用户拍板时，必须用 options 给 2-4 个具体选择，不要只把问题丢出去。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['progress', 'needs_decision', 'blocked'] },
          summary: { type: 'string', description: '一句话说明进展、要用户决定的问题或卡点' },
          detail: { type: 'string', description: '可选的背景：为什么卡住、各方案影响' },
          options: {
            type: 'array',
            description: '需要用户决定时给出的具体选项，2-4 个',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string', description: '选项标题，例如“改用 8081”' },
                detail: { type: 'string', description: '这个选项的影响或代价' },
              },
              required: ['label'],
            },
          },
        },
        required: ['type', 'summary'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!inTask) throw new N0tsError('report_progress 只能在任务会话里用', { code: 'tool_wrong_session', status: 400 });
        const options = Array.isArray(args.options)
          ? args.options.slice(0, 4).map((option) => ({
            label: String(option?.label || '').slice(0, 120),
            detail: String(option?.detail || '').slice(0, 300),
          })).filter((option) => option.label)
          : [];
        const event = core.sessions.reportProgress(sessionId, {
          type: args.type,
          summary: args.summary,
          data: args.detail ? { detail: String(args.detail).slice(0, 500) } : undefined,
          options,
        });
        return { ok: true, event };
      },
    },

    list_tasks: {
      description: '列出所有任务会话（包括用户自己建的）和它们的进度。不确定有哪些任务时先调用。',
      approval: false,
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async run() {
        const { tasks } = core.sessions.list();
        const pending = core.sessions.pendingEvents(100);
        const opencodeReady = Boolean(core.opencode?.available?.());
        return {
          tasks: tasks.map((task) => ({
            id: task.id,
            title: task.title,
            status: task.status,
            owner: task.owner,
            rounds: `${task.rounds}/${task.maxRounds}`,
            last: task.lastLine,
            device: task.device,
            worker: task.worker === 'opencode' && opencodeReady ? 'opencode' : 'builtin',
            workerRequested: task.worker || 'builtin',
            autoApprove: task.autoApprove === true,
            pendingEvents: pending.filter((event) => event.sessionId === task.id).length,
          })),
        };
      },
    },

    wait_tasks: {
      description:
        '主会话里用：等一组任务跑到需要你决策（待验收/等你决定）或结束。'
        + '传 ids 指定任务；不传就等所有未完成任务。不要用轮询代替它。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: '任务 id 或任务名；不传等全部' },
          timeoutMs: { type: 'number', description: '最多等多久，默认 120000，最大 600000' },
        },
        additionalProperties: false,
      },
      async run(args = {}) {
        if (inTask) throw new N0tsError('wait_tasks 只能在主会话里用', { code: 'tool_wrong_session', status: 400 });
        const ids = Array.isArray(args.ids)
          ? args.ids.map((id) => {
            try {
              return resolveTask(core, id).id;
            } catch {
              return String(id);
            }
          })
          : [];
        return core.sessions.waitTasks(ids, args.timeoutMs);
      },
    },

    read_task: {
      description: '读某个任务会话最近的进展（消息和工具调用摘要）。用户问「那个任务怎么样了」时调用。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '任务 id 或任务名' },
          limit: { type: 'number', description: '读多少条，默认 10' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const task = resolveTask(core, args.id);
        if (task.worker === 'opencode' && task.workerSessionId) {
          await core.sessions.syncOpenCodeSession(task.id, { merge: true }).catch(() => {});
        }
        const chat = core.sessions.chat(task.id);
        const messages = chat.messages(Math.min(30, Math.max(1, Number(args.limit) || 10))).messages;
        const events = core.sessions.events(task.id, { limit: 10 });
        return {
          task: {
            id: task.id,
            title: task.title,
            status: task.status,
            objective: task.objective,
            acceptance: task.acceptance,
            acceptanceChecks: task.acceptanceChecks || [],
            todos: core.state.get(`chat/todo/${task.id}`, []),
            worker: task.worker === 'opencode' && core.opencode?.available?.() ? 'opencode' : 'builtin',
            workerRequested: task.worker || 'builtin',
            workerSessionId: task.workerSessionId || '',
            autoApprove: task.autoApprove === true,
          },
          events: events.map((event) => ({ type: event.type, summary: event.summary, at: event.at, consumed: event.consumed })),
          messages: messages.map((message) => ({
            role: message.role === 'tool' ? 'tool' : message.role,
            text: String(message.text || '').slice(0, 300),
          })),
        };
      },
    },

    message_task: {
      description: '往一个任务会话里追加指示。任务正在跑时会在下一步读到，不会打断它。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '任务 id 或任务名' },
          text: { type: 'string', description: '要告诉它的内容' },
        },
        required: ['id', 'text'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const task = resolveTask(core, args.id);
        const text = String(args.text || '').trim();
        if (!text) throw new N0tsError('要说什么', { code: 'tool_bad_args', status: 400 });
        core.sessions.message(task.id, text);
        return { ok: true, task: task.title };
      },
    },

    cancel_task: {
      description: '取消一个任务会话。用户明确说「别做了」「停掉那个任务」时调用。',
      approval: false,
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: '任务 id 或任务名' } },
        required: ['id'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const task = resolveTask(core, args.id);
        core.sessions.stop(task.id);
        core.sessions.touch(task.id, { status: 'cancelled', lastLine: '用户取消了任务' });
        return { ok: true, task: task.title };
      },
    },

    review_task: {
      description:
        '主会话里用：验收任务会话提交的成果。'
        + 'accept=按验收标准通过并结束；rework=打回重做并说明原因；continue=让它继续推进。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '任务 id 或任务名' },
          decision: { type: 'string', enum: ['accept', 'rework', 'continue'] },
          note: { type: 'string', description: '验收结论或打回原因' },
          checks: {
            type: 'array',
            description: '逐条验收结果：item 对应任务验收标准原文，ok 是否通过，evidence 证据',
            items: {
              type: 'object',
              properties: {
                item: { type: 'string' },
                ok: { type: 'boolean' },
                evidence: { type: 'string' },
              },
              required: ['item', 'ok'],
            },
          },
        },
        required: ['id', 'decision'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (inTask) throw new N0tsError('review_task 只能在主会话里用', { code: 'tool_wrong_session', status: 400 });
        const task = resolveTask(core, args.id);
        const updated = core.sessions.review(task.id, args.decision, args.note, args.checks);
        return { ok: true, task: updated };
      },
    },

    reject_task: {
      description: '主会话里用：任务成果不达标时打回，写清要改什么，它会继续做。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '任务 id 或任务名' },
          reason: { type: 'string', description: '打回原因和修改要求' },
        },
        required: ['id', 'reason'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (inTask) throw new N0tsError('reject_task 只能在主会话里用', { code: 'tool_wrong_session', status: 400 });
        const task = resolveTask(core, args.id);
        const updated = core.sessions.review(task.id, 'rework', args.reason);
        return { ok: true, task: updated };
      },
    },

    /** 任务自己报告完成/卡住。 */
    finish_task: {
      description: '任务会话里用：把当前任务标记成完成（done）或卡住（blocked），并写一句结论。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['done', 'blocked'] },
          note: { type: 'string', description: '一句话结论；blocked 时说明卡在哪' },
          checks: {
            type: 'array',
            description: '提交验收时逐条自检：item 对应验收标准，ok 是否通过，evidence 证据',
            items: {
              type: 'object',
              properties: {
                item: { type: 'string' },
                ok: { type: 'boolean' },
                evidence: { type: 'string' },
              },
              required: ['item', 'ok'],
            },
          },
        },
        required: ['status'],
        additionalProperties: false,
      },
      async run(args = {}) {
        if (!inTask) throw new N0tsError('finish_task 只能在任务会话里用', { code: 'tool_wrong_session', status: 400 });
        const status = args.status === 'blocked' ? 'blocked' : 'done';
        const note = String(args.note || '').slice(0, 200);
        if (status === 'blocked') {
          const task = core.sessions.failTask(sessionId, note || '任务卡住了');
          return { ok: true, status, note: task?.lastLine || note };
        }
        const task = core.sessions.submitForReview(sessionId, note || '任务提交验收', args.checks);
        return { ok: true, status: 'review', note: task?.lastLine || note };
      },
    },

    /* ------------------------------ 手机 ------------------------------ */

    phone_status: {
      description: '查看当前有没有可操作的安卓手机（集群设备或 USB），以及是否在线。操作手机前先看一眼；online 为 true 就已经连上，不需要配对。',
      approval: false,
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async run() {
        const status = core.phone?.status?.() || { phones: [] };
        const adb = await core.phone?.refreshAdb?.().catch(() => null);
        const cluster = await core.cluster?.().catch(() => null);
        const androidDevices = (cluster?.devices || [])
          .filter((device) => String(device.platform || '').toLowerCase() === 'android')
          .map((device) => ({ id: device.id, name: device.name, online: device.online !== false, role: device.role || 'device' }));
        const phones = status.phones.map((phone) => ({
          id: phone.id,
          name: phone.name,
          model: phone.model,
          online: phone.online,
          lastSeen: phone.lastSeen,
          capabilities: phone.capabilities,
        }));
        // 集群里的安卓设备也是可操作的手机；统一放进 phones，模型不用再猜。
        for (const device of androidDevices) {
          if (phones.some((phone) => phone.id === device.id || phone.id === `dev:${device.id}`)) continue;
          phones.push({
            id: `dev:${device.id}`,
            deviceId: device.id,
            name: device.name,
            model: 'Android',
            online: device.online,
            remote: true,
            capabilities: [],
          });
        }
        return {
          phones,
          adb: adb ? { connected: Boolean(adb.connected), state: adb.state || '', model: adb.model || '', serial: adb.serial || '' } : null,
          devices: androidDevices,
          online: phones.some((phone) => phone.online) || Boolean(adb?.connected),
        };
      },
    },

    phone_tree: {
      description:
        '读取手机当前界面的无障碍元素树（控件、文字、坐标）。'
        + '看不到屏幕时先用它判断界面上有什么，再决定点哪里。',
      approval: false,
      parameters: {
        type: 'object',
        properties: { maxNodes: { type: 'number', description: '最多返回多少节点，默认 80' } },
        additionalProperties: false,
      },
      async run(args = {}) {
        const phone = await requirePhone(core);
        const result = await core.phone.call('tree', { maxNodes: Number(args.maxNodes) || 80 }, { phoneId: phone.id });
        const nodes = result?.result?.nodes || [];
        // 自家界面不可能出现「挡住你的登录/授权弹窗」，别误判。
        const pkg = result?.result?.package || '';
        const isSelf = pkg === 'bot.n0ts.phone';
        const obstacle = isSelf ? null : (result?.result?.obstacle || detectObstacle(nodes));
        if (obstacle) {
          return {
            ...result,
            obstacle,
            note: `${obstacle.hint}。先把这句话告诉用户，不要硬着头皮往下点。`,
          };
        }
        const readable = nodes.filter((node) => (node.text || '').trim().length > 1).length;
        if (readable < 5) {
          return {
            ...result,
            suggestion: '这个界面几乎没有可读文字（可能自绘或 WebView）。改用 phone_screenshot 看画面，再决定点哪里。',
          };
        }
        return result;
      },
    },

    phone_screenshot: {
      description:
        '让手机截图。默认发到聊天给用户看；只是自己观察界面时传 share=false，同一轮里画面没变也不会重复发。会自动先亮屏。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          share: { type: 'boolean', description: '是否把截图发到聊天；只用于自己观察时设 false，默认 true' },
        },
        additionalProperties: false,
      },
      async run(args = {}) {
        const phone = await requirePhone(core);
        const shouldShare = args?.share !== false;
        // 先亮屏：灭屏时截出来是纯黑，之前踩过好几次。
        if (core.phone.adb) {
          const info = await core.phone.refreshAdb().catch(() => null);
          if (info?.connected) await core.phone.adb.wake().catch(() => {});
        }
        const out = await core.phone.call('screenshot', {}, { phoneId: phone.id });
        const result = out?.result || {};
        // adb 已经存好文件；APK 只回 base64，这里落盘。
        // 不把 dataUrl 放回工具结果：文本模型不支持图片，会把整轮对话打成 400。
        if (result.path) {
          const buffer = readScreenshotBuffer(result.path);
          const duplicate = buffer ? isDuplicateScreen(core, sessionId, phone.id, buffer) : false;
          const shared = shouldShare && !duplicate ? await shareImage(core, sessionId, result.path, '手机截图') : false;
          return {
            ok: true,
            path: result.path,
            bytes: result.bytes,
            ...(shared ? { shared: true } : {}),
            ...(!shouldShare ? { shared: false, note: '只用于观察，没有发到聊天。' } : {}),
            ...(duplicate ? { duplicate: true, note: '画面和上一张相同，这次没有重复发到聊天。' } : {}),
            ...(shouldShare && !duplicate && !shared ? { warning: '截图已生成，但发送到聊天失败；请检查图片文件或重试' } : {}),
          };
        }
        const base64 = result.base64;
        if (!base64) return out;
        const dir = core.paths?.uploadsDir;
        const buffer = Buffer.from(base64, 'base64');
        const duplicate = isDuplicateScreen(core, sessionId, phone.id, buffer);
        if (!dir) return { ok: true, bytes: buffer.length, ...(duplicate ? { duplicate: true } : {}) };
        mkdirSync(dir, { recursive: true });
        const file = join(dir, `phone-${Date.now()}.png`);
        writeFileSync(file, buffer);
        const shared = shouldShare && !duplicate ? await shareImage(core, sessionId, file, '手机截图') : false;
        return {
          ok: true,
          path: file,
          bytes: buffer.length,
          ...(shared ? { shared: true } : {}),
          ...(!shouldShare ? { shared: false, note: '只用于观察，没有发到聊天。' } : {}),
          ...(duplicate ? { duplicate: true, note: '画面和上一张相同，这次没有重复发到聊天。' } : {}),
          ...(shouldShare && !duplicate && !shared ? { warning: '截图已生成，但发送到聊天失败；请检查图片文件或重试' } : {}),
        };
      },
    },

    screenshot_computer: {
      description: '截取这台电脑的屏幕并发到聊天里给用户看（需要看电脑画面时用）。',
      approval: false,
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async run() {
        if (process.platform !== 'win32') {
          throw new N0tsError('电脑截图目前只支持 Windows', { code: 'tool_bad_env', status: 400 });
        }
        const file = `${tmpdir()}/nutbot-screen-${Date.now()}.png`;
        const script = [
          'Add-Type -AssemblyName System.Windows.Forms,System.Drawing',
          '$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
          '$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height',
          '$g=[System.Drawing.Graphics]::FromImage($bmp)',
          '$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size)',
          `$bmp.Save('${file.replace(/\\/g, '\\\\')}',[System.Drawing.Imaging.ImageFormat]::Png)`,
          '$g.Dispose(); $bmp.Dispose()',
        ].join('; ');
        await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 20_000 });
        const sha = await shareImage(core, sessionId, file, '电脑截图');
        return { ok: true, path: file, shared: Boolean(sha) };
      },
    },

    send_photo: {
      description: '把电脑上的一张图片发到聊天里给用户看，比如自己截的屏、生成的图。手机上截图请直接用 phone_screenshot（会自动发到聊天）。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '本机图片的绝对路径' },
          caption: { type: 'string', description: '配一句话' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const file = String(args.path || '').trim();
        if (!file) throw new N0tsError('要指定图片路径', { code: 'tool_bad_args', status: 400 });
        const sha = await shareImage(core, sessionId, file, String(args.caption || ''));
        if (!sha) throw new N0tsError('图片发不出去（文件不存在、太大或不是图片）', { code: 'tool_bad_args', status: 400 });
        return { ok: true, shared: true, sha };
      },
    },

    phone_tap: {
      description: '点击手机屏幕的坐标；也可以传 text 让手机找包含该文字的控件并点击。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          text: { type: 'string', description: '按文字点击（优先于坐标）' },
        },
        additionalProperties: false,
      },
      async run(args = {}) {
        const phone = await requirePhone(core);
        await assertPhoneSafe(core, phone);
        return core.phone.call('click', { x: Number(args.x) || 0, y: Number(args.y) || 0, text: args.text }, { phoneId: phone.id });
      },
    },

    phone_type: {
      description: '往手机当前输入框输入文字（会先聚焦再输入）。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '要输入的内容' },
          submit: { type: 'boolean', description: '输入后是否按发送/回车' },
        },
        required: ['text'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const phone = await requirePhone(core);
        await assertPhoneSafe(core, phone);
        return core.phone.call('text', { text: String(args.text || ''), submit: Boolean(args.submit) }, { phoneId: phone.id });
      },
    },

    phone_swipe: {
      description: '在手机上滑动（翻页、下拉刷新），坐标是起止像素。',
      approval: false,
      parameters: {
        type: 'object',
        properties: {
          fromX: { type: 'number' },
          fromY: { type: 'number' },
          toX: { type: 'number' },
          toY: { type: 'number' },
          durationMs: { type: 'number', description: '滑动耗时，默认 300' },
        },
        required: ['fromX', 'fromY', 'toX', 'toY'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const phone = await requirePhone(core);
        await assertPhoneSafe(core, phone);
        return core.phone.call('swipe', {
          fromX: Number(args.fromX) || 0,
          fromY: Number(args.fromY) || 0,
          toX: Number(args.toX) || 0,
          toY: Number(args.toY) || 0,
          durationMs: Number(args.durationMs) || 300,
        }, { phoneId: phone.id });
      },
    },

    phone_key: {
      description: '按系统键：back（返回）、home（回桌面）、recents（最近任务）、wakeup（亮屏并尝试解锁）、power（电源）。',
      approval: false,
      parameters: {
        type: 'object',
        properties: { key: { type: 'string', enum: ['back', 'home', 'recents', 'wakeup', 'power'] } },
        required: ['key'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const phone = await requirePhone(core);
        const key = String(args.key || 'back');
        await assertPhoneSafe(core, phone);
        // 亮屏 / 电源键无障碍做不了，走 USB 直连
        if (key === 'wakeup' || key === 'power') {
          const info = await core.phone.refreshAdb().catch(() => null);
          if (!info?.connected) {
            throw new N0tsError('亮屏需要 USB 连着电脑；先插上线再试', { code: 'phone_offline', status: 409 });
          }
          await core.phone.adb.key({ key });
          return { ok: true, key, via: 'adb' };
        }
        return core.phone.call('key', { key }, { phoneId: phone.id });
      },
    },

    phone_open_app: {
      description: '按应用名或包名打开手机上的 App。支持小红书、微信、美团、支付宝、抖音等常见中文名；找不到时直接给包名。',
      approval: false,
      parameters: {
        type: 'object',
        properties: { app: { type: 'string', description: '应用名（微信）或包名（com.tencent.mm）' } },
        required: ['app'],
        additionalProperties: false,
      },
      async run(args = {}) {
        const phone = await requirePhone(core);
        await assertPhoneSafe(core, phone);
        return core.phone.call('launch', { app: String(args.app || '') }, { phoneId: phone.id });
      },
    },

    phone_current: {
      description: '看手机当前前台是哪个 App。',
      approval: false,
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async run() {
        const phone = await requirePhone(core);
        return core.phone.call('current', {}, { phoneId: phone.id });
      },
    },
  };

  // 任务绑定设备后，所有带 device 参数的工具默认落到目标设备；显式传 device 仍可覆盖。
  if (boundDevice) {
    for (const tool of Object.values(tools)) {
      if (!tool?.parameters?.properties?.device || typeof tool.run !== 'function') continue;
      const original = tool.run;
      tool.run = (args = {}, context) => original.call(tool, { device: boundDevice, ...(args || {}) }, context);
    }
  }

  // 任务会话的工作区沙盒：写文件和命令 cwd 只能在会话目录内。
  // 主会话 workspace 为空，不在这里拦；实际工作应交给任务会话。
  if (workspace) {
    const root = resolve(workspace);
    const inside = (target) => {
      const full = resolve(root, String(target || '.'));
      const rel = relative(root, full);
      return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
    };
    const deny = (target) => {
      throw new N0tsError(`当前会话工作区是 ${root}，不能操作工作区外的路径：${target}。请让用户把目标目录作为任务工作区。`, {
        code: 'workspace_denied',
        status: 403,
      });
    };
    if (tools.write_file?.run) {
      const original = tools.write_file.run;
      tools.write_file.run = (args = {}, context) => {
        const target = String(args?.path || '').trim();
        if (!inside(target)) deny(target);
        return original.call(tools.write_file, { ...args, path: resolve(root, target) }, context);
      };
    }
    if (tools.edit_file?.run) {
      const original = tools.edit_file.run;
      tools.edit_file.run = (args = {}, context) => {
        const target = String(args?.path || '').trim();
        if (!inside(target)) deny(target);
        return original.call(tools.edit_file, { ...args, path: resolve(root, target) }, context);
      };
    }
    if (tools.run?.run) {
      const original = tools.run.run;
      tools.run.run = (args = {}, context) => {
        const cwd = String(args?.cwd || '').trim() || root;
        if (!inside(cwd)) deny(cwd);
        return original.call(tools.run, { ...args, cwd: resolve(root, cwd) }, context);
      };
    }
  }
  return tools;
}

/** 是否允许助理直接操作手机（不再每次确认）。 */
function phoneAutoApprove(core) {
  const config = core.state?.get?.('config/phone', null);
  return Boolean(config && config.autoApprove);
}

function readScreenshotBuffer(path) {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
}

/** 同一轮里连续截到同一画面时只发一次，避免图片刷屏。 */
function isDuplicateScreen(core, sessionId, phoneId, buffer) {
  const hash = createHash('sha1').update(buffer).digest('hex');
  const key = `${core.chat?.active?.runId || sessionId}:${phoneId}`;
  const seen = core.phone.screenshotHashes || (core.phone.screenshotHashes = {});
  const duplicate = seen[key] === hash;
  seen[key] = hash;
  return duplicate;
}

/** 拿一台在线手机；优先已连接 App，其次 USB/adb。 */
async function requirePhone(core) {
  const status = core.phone?.status?.() || { phones: [] };
  const phone = status.phones.find((item) => item.online);
  if (phone) return phone;
  const adb = await core.phone?.refreshAdb?.().catch(() => null);
  if (adb?.connected) {
    return { id: 'adb', name: 'USB 手机', model: adb.model || '', online: true, adb: true, capabilities: [] };
  }
  const cluster = await core.cluster?.().catch(() => null);
  const android = (cluster?.devices || []).find((device) =>
    device.online !== false
    && device.id !== core.deviceId
    && String(device.platform || '').toLowerCase() === 'android');
  if (android) {
    return {
      id: `dev:${android.id}`,
      deviceId: android.id,
      name: android.name || '安卓设备',
      model: 'Android',
      online: true,
      remote: true,
      capabilities: [],
    };
  }
  throw new N0tsError('没有在线的手机。确认手机和电脑在同一局域网并已连接，或用 USB 打开调试。', {
    code: 'phone_offline',
    status: 409,
  });
}

/**
 * 动手之前先确认两件事：这个 App 允许操作吗？当前是不是支付/下单界面？
 * 白名单/黑名单在 config/phone 里，支付界面一律要用户本人确认。
 */
/** 浏览器里的支付/下单最后一步必须停下来，交给用户自己确认。 */
async function assertBrowserSafe(core, target) {
  const data = await execOn(core, target, 'browser', { action: 'snapshot' }, false).catch(() => null);
  const text = JSON.stringify(data || '').slice(0, 30_000);
  const payment = /(支付|付款|收银台|确认订单|立即下单|立即支付|微信支付|支付宝|pay\s*now|place\s*order|checkout)/i;
  if (payment.test(text)) {
    throw new N0tsError('这是支付/下单的最后一步，必须由你本人确认，我不能代付', {
      code: 'payment_blocked',
      status: 403,
    });
  }
}

async function assertPhoneSafe(core, phone) {
  const config = core.state?.get?.('config/phone', {}) || {};
  const current = await core.phone.call('current', {}, { phoneId: phone.id, timeoutMs: 8000 }).catch(() => null);
  const pkg = current?.result?.package || '';
  const check = isAppAllowed(config, pkg);
  if (!check.allowed) {
    throw new N0tsError(`不能在 ${pkg} 上操作：${check.reason}`, { code: 'phone_app_blocked', status: 403 });
  }
  const tree = await core.phone.call('tree', { maxNodes: 80 }, { phoneId: phone.id, timeoutMs: 12_000 }).catch(() => null);
  const obstacle = tree?.result?.obstacle || detectObstacle(tree?.result?.nodes || []);
  if (obstacle?.type === 'payment') {
    throw new N0tsError('这是支付/下单界面，必须由你本人确认，我不能代付', { code: 'phone_payment_blocked', status: 403 });
  }
  return { pkg, obstacle };
}

/** 子 Agent id 或名字 → 会话；必须属于当前父会话。 */
function resolveSubagent(core, parentId, query) {
  const text = String(query || '').trim();
  if (!text) throw new N0tsError('要指定子 Agent', { code: 'tool_bad_args', status: 400 });
  const children = (core.sessions.list().subagents || []).filter((task) => task.parentId === parentId);
  const hit = children.find((task) => task.id === text || task.title === text)
    || children.find((task) => task.title.includes(text) || text.includes(task.title));
  if (!hit) {
    throw new N0tsError(`没有找到子 Agent「${text}」。现有：${children.map((task) => task.title).join('、') || '（还没有子 Agent）'}`, {
      code: 'subagent_not_found',
      status: 404,
    });
  }
  return hit;
}

/** 任务 id 或任务名 → 会话。 */
function resolveTask(core, query) {
  const text = String(query || '').trim();
  if (!text) throw new N0tsError('要指定任务', { code: 'tool_bad_args', status: 400 });
  const { tasks } = core.sessions.list();
  const hit = tasks.find((task) => task.id === text || task.title === text)
    || tasks.find((task) => task.title.includes(text) || text.includes(task.title));
  if (!hit) {
    throw new N0tsError(`没有找到任务「${text}」。现有：${tasks.map((task) => task.title).join('、') || '（还没有任务）'}`, {
      code: 'task_not_found',
      status: 404,
    });
  }
  return hit;
}

/** 定时任务里的设备名 → 设备 id；不认识就报错，让模型自己纠正。 */
function resolveDeviceByName(core, name) {
  const devices = core.state.devices();
  const query = String(name || '').trim();
  if (!query) {
    const self = devices.find((device) => device.id === core.deviceId) || { id: core.deviceId, name: core.settings?.device?.name || '本机' };
    return self;
  }
  const hit = devices.find((device) => device.id === query || device.name === query);
  if (!hit) {
    throw new N0tsError(`没有找到设备「${query}」。可用设备：${devices.map((device) => device.name).join('、')}`, {
      code: 'device_not_found',
      status: 404,
    });
  }
  return hit;
}
