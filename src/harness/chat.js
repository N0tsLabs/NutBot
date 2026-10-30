/**
 * 对话服务：把「一句话」变成一次有工具的模型回合。
 *
 * 流程：
 *   用户消息 → 组装人格/身份/最近对话 → 模型（带工具）
 *   → 有 tool_call 就执行、写回工具结果 → 模型继续
 *   → 最终文本写回 thread/main，整个过程通过 chat.event 推给界面。
 *
 * P0 只做本机只读工具；多设备工具、审批、流式 token 是下一步。
 */
import { randomId } from '../core/ids.js';
import { badRequest, conflict, N0tsError } from '../core/errors.js';
import { chatCompletion, resolveDefaultModel } from './models.js';
import { createAssistantTools } from './assistant-tools.js';
import { MemoryExtractor } from './memory-extract.js';
import { toolSchemas } from './tools.js';

const MAX_STEPS = 8;
const MAX_TOOL_CHARS = 6000;
const HISTORY_LIMIT = 12;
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

function clamp(text, max = MAX_TOOL_CHARS) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max)}\n…（已截断）` : value;
}

/** 把一段回复切成「一句一个气泡」；代码块整体保留，不拆行。 */
export function splitChatText(text, maxChars = 140) {
  const input = String(text || '').trim();
  if (!input) return [];
  const codeBlocks = [];
  const protectedText = input.replace(/```[\s\S]*?```/g, (block) => {
    codeBlocks.push(block);
    return `\u0000${codeBlocks.length - 1}\u0000`;
  });
  const segments = [];
  const push = (value) => {
    const item = String(value || '').trim();
    if (item) segments.push(item);
  };
  const splitLong = (value) => {
    let rest = String(value);
    while (rest.length > maxChars) {
      let cut = rest.lastIndexOf('，', maxChars);
      if (cut < maxChars * 0.45) cut = rest.lastIndexOf(',', maxChars);
      if (cut < maxChars * 0.45) cut = rest.lastIndexOf(' ', maxChars);
      if (cut < maxChars * 0.3) cut = maxChars;
      push(rest.slice(0, cut + 1));
      rest = rest.slice(cut + 1);
    }
    push(rest);
  };

  for (const paragraph of protectedText.split(/\n{2,}/)) {
    if (!paragraph.trim()) continue;
    for (const line of paragraph.split(/\n+/)) {
      const code = line.match(/^\u0000(\d+)\u0000$/);
      if (code) {
        push(codeBlocks[Number(code[1])]);
        continue;
      }
      const sentences = line
        .split(/(?<=[。！？!?；;])\s*|(?<=[.!?])\s+/)
        .map((sentence) => sentence.trim())
        .filter(Boolean);
      for (const sentence of sentences.length ? sentences : [line]) {
        if (sentence.length > maxChars) splitLong(sentence);
        else push(sentence);
      }
    }
  }
  return segments;
}

function delay(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

function summarizeTool(name, result) {
  if (!result || typeof result !== 'object') return '完成';
  if (result.needsApproval) return '等待批准';
  if (name === 'list_dir') return `列出 ${result.entries?.length || 0} 项`;
  if (name === 'read_file') return `读取 ${result.bytes || 0} 字节`;
  if (name === 'write_file') return `写入 ${result.bytes || 0} 字节`;
  if (name === 'run') return result.timedOut ? '执行超时' : `命令退出码 ${result.code ?? '-'}`;
  if (name === 'copy_file') return `复制 ${result.bytes || 0} 字节（${result.from} → ${result.to}）`;
  if (name === 'list_devices') return `${result.devices?.length || 0} 台设备`;
  return '完成';
}

export class ChatService {
  /**
   * @param {{ core: any, chatFn?: Function }} options
   */
  constructor(options) {
    this.core = options.core;
    this.chatFn = options.chatFn || chatCompletion;
    this.tools = createAssistantTools({ core: this.core });
    this.memory = new MemoryExtractor({ core: this.core, chatFn: this.chatFn });
    this.active = null;
    this.pendingApprovals = new Map();
    this.autoApprove = options.autoApprove ?? process.env.N0TS_CHAT_AUTO_APPROVE === '1';
    this.replyDelayMs = options.replyDelayMs ?? 420;
    this.failed = false;
  }

  /* ------------------------------- 线程 ------------------------------- */

  messages(limit = 80) {
    const entries = this.core.state.memory.list({ prefix: 'thread/msg/', limit: 1000, includeDeleted: false });
    return entries
      .map((entry) => entry.value)
      .filter(Boolean)
      .sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')))
      .slice(-limit);
  }

  append(message) {
    this.core.state.set(`thread/msg/${message.id}`, message);
    this.core.kick();
    return message;
  }

  emit(event) {
    this.core.events.emit('chat.event', { at: Date.now(), ...event });
  }

  profileContext() {
    const entries = this.core.memory?.list?.({ prefix: 'profile/', limit: 50 }) || [];
    const known = {};
    for (const entry of entries) {
      const name = String(entry.key || '').replace(/^profile\//, '');
      if (PROFILE_LABELS[name] && entry.value !== undefined && entry.value !== '') known[name] = entry.value;
    }
    const missing = Object.keys(PROFILE_LABELS).filter((name) => !known[name]);
    return { known, missing };
  }

  /** 把带图片的消息转成模型能吃的 content；没有图片时保持纯字符串。 */
  toModelContent(message, imageBudget = 0) {
    const images = (message.images || []).slice(0, Math.max(0, Math.min(3, imageBudget)));
    if (!images.length) return message.text || '';
    const parts = [{ type: 'text', text: message.text || '（用户发来一张图片）' }];
    for (const sha of images) {
      try {
        const buffer = this.core.blobs.read(sha);
        const mime = buffer[0] === 0x89 && buffer[1] === 0x50 ? 'image/png' : 'image/jpeg';
        parts.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${buffer.toString('base64')}` } });
      } catch {
        /* 图片被清理时忽略 */
      }
    }
    return parts;
  }

  /* ------------------------------- 发送 ------------------------------- */

  async send(input) {
    if (this.active) throw conflict('上一条还在执行，等它完成或先停止');
    const text = String(input?.text || '').trim();
    const images = (Array.isArray(input?.images) ? input.images : [])
      .map((sha) => String(sha))
      .filter((sha) => /^[a-f0-9]{64}$/.test(sha) && this.core.blobs?.has(sha))
      .slice(0, 4);
    if (!text && !images.length) throw badRequest('说点什么，或者发一张图片');
    if (text.length > 8000) throw badRequest('一次说太多了，控制在 8000 字以内');

    const userMessage = this.append({
      id: randomId('msg', 12),
      role: 'user',
      kind: 'text',
      text,
      ...(images.length ? { images } : {}),
      at: new Date().toISOString(),
      deviceId: this.core.deviceId,
    });
    this.emit({ type: 'message', message: userMessage });

    const runId = randomId('run', 10);
    const abort = new AbortController();
    this.active = { runId, abort };
    this.failed = false;
    this.emit({ type: 'run.start', runId });

    void this.run(runId, text, abort.signal)
      .catch((err) => {
        const stopped = abort.signal.aborted;
        const message = this.append({
          id: randomId('msg', 12),
          role: 'assistant',
          kind: stopped ? 'text' : 'error',
          text: stopped ? '已停止。' : `出错了：${err.message}`,
          at: new Date().toISOString(),
          runId,
          deviceId: this.core.deviceId,
        });
        this.emit({ type: 'message', message });
        this.emit({ type: 'run.end', runId, ok: false, stopped, error: stopped ? null : err.message });
      })
      .finally(() => {
        if (this.active?.runId === runId) this.active = null;
      });

    return { runId, userMessage };
  }

  stop() {
    if (!this.active) return false;
    this.active.abort.abort();
    for (const resolve of [...this.pendingApprovals.values()]) resolve(false);
    this.pendingApprovals.clear();
    return true;
  }

  /** 用户对一次需要批准的工具调用做出决定。 */
  approve(id, approved) {
    const resolve = this.pendingApprovals.get(String(id));
    if (!resolve) throw new N0tsError('这个批准已经失效', { code: 'approval_expired', status: 404 });
    resolve(Boolean(approved));
    return true;
  }

  requestApproval({ tool, args }) {
    const id = randomId('apr', 10);
    this.emit({ type: 'approval', id, tool, args });
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingApprovals.delete(id);
        this.emit({ type: 'approval.resolved', id, approved: false, reason: 'timeout' });
        resolve(false);
      }, 5 * 60 * 1000);
      this.pendingApprovals.set(id, (approved) => {
        clearTimeout(timer);
        this.pendingApprovals.delete(id);
        this.emit({ type: 'approval.resolved', id, approved });
        resolve(approved);
      });
    });
  }

  stopAll() {
    this.stop();
  }

  /* ------------------------------- 回合 ------------------------------- */

  async run(runId, text, signal) {
    const { provider, conf, model } = await resolveDefaultModel(this.core);

    const identity = this.core.state.identity();
    const device = this.core.settings.device;
    let deviceLine = '';
    try {
      const cluster = await this.core.cluster();
      const online = (cluster.devices || []).filter((item) => item.online !== false);
      if (online.length) {
        deviceLine = `可用设备：${online
          .map((item) => `${item.name}${item.id === this.core.deviceId ? '（本机）' : ''}`)
          .join('、')}。`;
      }
    } catch {
      /* 集群信息拿不到时不影响对话 */
    }
    const memoryText = this.core.memory?.prompt?.(1500) || '';
    const profile = this.profileContext();
    const knownProfile = Object.entries(profile.known)
      .map(([name, value]) => `${PROFILE_LABELS[name]}=${String(value).slice(0, 80)}`)
      .join('；');
    const missingProfile = profile.missing.map((name) => PROFILE_LABELS[name]).join('、');
    const system = [
      this.core.state.personaPrompt(),
      '',
      `当前执行设备：${device.name}（${device.platform}），工作目录 ${process.cwd()}。`,
      deviceLine,
      identity.userName ? `用户昵称：${identity.userName}。` : '',
      memoryText ? `长期记忆（来自之前的对话）：\n${memoryText}` : '',
      knownProfile ? `你已经知道的用户资料：${knownProfile}。` : '',
      missingProfile
        ? `你还不了解用户的：${missingProfile}。不必每轮都问；如果这轮聊天自然，最多问一个，且一条回复最多一个问号；不要连续追问或像填表，用户不想说就跳过。`
        : '你对用户已经了解得比较完整，不要为了收集资料而提问。',
      '你在用聊天软件和用户说话：默认一句话一个气泡，一次回复 1-3 句，尽量不超过 80 字。',
      '不要写报告、标题、表格或大段列表；先回应对方，再补一句结论；需要澄清时只问一个问题。',
      '只有用户明确要求详细方案、代码或步骤时才展开，其余时候像朋友聊天一样短。',
      '你可以调用工具查看和操作设备。需要事实时先调用工具，不要编造文件内容或命令输出。',
      '需要操作其它电脑时，把工具的 device 参数设成对应设备名；不确定有哪些设备就先调用 list_devices。',
      '需要写文件或执行命令时直接调用工具，不要只给方案、也不要先问“要不要我做”；审批由客户端自动处理，用户拒绝时你会收到错误。',
      'Windows 上 run 默认用 PowerShell；命令失败时先读错误再换写法重试，不要直接放弃。',
      '浏览器操作优先用 browser_* 工具（Kimi 浏览器扩展）；如果返回未连接，提示用户到设置页安装/连接 Kimi 扩展，不要改用 run 启动浏览器代替。',
      '回答简洁、直接；涉及路径时使用你实际读到的路径。',
    ]
      .filter(Boolean)
      .join('\n');

    let imageBudget = 6;
    const history = this.messages(60)
      .filter((message) => message.role === 'user' || (message.role === 'assistant' && message.kind === 'text'))
      .slice(-HISTORY_LIMIT)
      .map((message) => {
        const content = this.toModelContent(message, imageBudget);
        imageBudget -= Math.min(3, message.images?.length || 0);
        return { role: message.role, content };
      });

    const convo = history;
    const schemas = toolSchemas(this.tools);
    let calls = 0;

    for (let step = 0; step < MAX_STEPS; step += 1) {
      if (signal.aborted) throw new N0tsError('已停止', { code: 'chat_aborted' });
      const reply = await this.chatFn({
        provider,
        apiKey: conf.apiKey,
        baseURL: conf.baseURL,
        model,
        messages: convo,
        system,
        tools: schemas,
        maxTokens: 1200,
        stream: false,
        signal,
      });

      if (reply.toolCalls?.length) {
        const rawCalls = reply.raw?.tool_calls || reply.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        }));
        convo.push({ role: 'assistant', content: reply.text || '', tool_calls: rawCalls });

        for (const call of reply.toolCalls) {
          if (signal.aborted) throw new N0tsError('已停止', { code: 'chat_aborted' });
          if (calls >= 12) throw new N0tsError('工具调用次数过多，先停一下', { code: 'chat_tool_limit' });
          calls += 1;

          let args = {};
          try {
            args = JSON.parse(call.arguments || '{}');
          } catch {
            args = { raw: call.arguments };
          }
          const tool = this.tools[call.name];
          let result;
          let ok = true;
          let approved = false;
          try {
            if (!tool) throw new N0tsError(`不认识这个工具：${call.name}`, { code: 'tool_unknown' });
            if (tool.approval) {
              approved = this.autoApprove ? true : await this.requestApproval({ tool: call.name, args });
              if (!approved) throw new N0tsError('用户拒绝了这次操作', { code: 'approval_denied', status: 403 });
            }
            result = await tool.run(args, { approved });
          } catch (err) {
            ok = false;
            result = { error: err.message };
          }
          const safeResult = result && typeof result === 'object' ? { ...result } : { value: result };
          if (typeof safeResult.text === 'string') safeResult.text = clamp(safeResult.text);

          const toolMessage = this.append({
            id: randomId('msg', 12),
            role: 'tool',
            kind: 'tool',
            tool: call.name,
            args,
            ok,
            result: safeResult,
            text: ok ? summarizeTool(call.name, safeResult) : safeResult.error,
            at: new Date().toISOString(),
            runId,
            deviceId: this.core.deviceId,
          });
          this.emit({ type: 'message', message: toolMessage });
          this.emit({ type: 'tool', runId, ok, name: call.name, args, result: safeResult });

          convo.push({
            role: 'tool',
            tool_call_id: call.id,
            content: clamp(JSON.stringify(safeResult), MAX_TOOL_CHARS),
          });
        }
        continue;
      }

      const finalText = String(reply.text || '').trim() || '（模型没有返回内容）';
      const parts = splitChatText(finalText);
      for (let index = 0; index < parts.length; index += 1) {
        if (signal.aborted) {
          this.emit({ type: 'run.end', runId, ok: false, stopped: true });
          return;
        }
        const assistantMessage = this.append({
          id: randomId('msg', 12),
          role: 'assistant',
          kind: 'text',
          text: parts[index],
          at: new Date(Date.now() + index).toISOString(),
          runId,
          deviceId: this.core.deviceId,
          ...(index === parts.length - 1 ? { usage: reply.usage || null } : {}),
          model: reply.model || model,
          ...(parts.length > 1
            ? {
                ...(index < parts.length - 1 ? { compact: true } : {}),
                partIndex: index,
                partCount: parts.length,
              }
            : {}),
        });
        this.emit({ type: 'message', message: assistantMessage });
        if (index < parts.length - 1) await delay(this.replyDelayMs, signal);
      }
      this.emit({ type: 'run.end', runId, ok: true });
      void this.memory
        .extract({ userText: text, assistantText: finalText, runId })
        .catch(() => {});
      return;
    }

    throw new N0tsError('这个回合步骤太多，先停一下', { code: 'chat_step_limit' });
  }
}
