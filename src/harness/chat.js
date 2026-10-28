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
import { chatCompletion, loadCatalog, mergeProviders } from './models.js';
import { createLocalTools, toolSchemas } from './tools.js';

const MAX_STEPS = 8;
const MAX_TOOL_CHARS = 6000;
const HISTORY_LIMIT = 12;

function clamp(text, max = MAX_TOOL_CHARS) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max)}\n…（已截断）` : value;
}

export class ChatService {
  /**
   * @param {{ core: any, chatFn?: Function }} options
   */
  constructor(options) {
    this.core = options.core;
    this.chatFn = options.chatFn || chatCompletion;
    this.tools = createLocalTools({ core: this.core });
    this.active = null;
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

  /* ------------------------------- 发送 ------------------------------- */

  async send(input) {
    if (this.active) throw conflict('上一条还在执行，等它完成或先停止');
    const text = String(input?.text || '').trim();
    if (!text) throw badRequest('说点什么');
    if (text.length > 8000) throw badRequest('一次说太多了，控制在 8000 字以内');

    const userMessage = this.append({
      id: randomId('msg', 12),
      role: 'user',
      kind: 'text',
      text,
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
    return true;
  }

  stopAll() {
    this.stop();
  }

  /* ------------------------------- 回合 ------------------------------- */

  async run(runId, text, signal) {
    const config = this.core.state.models();
    if (!config.default?.provider || !config.default?.model) {
      throw new N0tsError('还没有配置模型：打开「模型」页选择一个供应商并填入 API Key', { code: 'chat_no_model', status: 400 });
    }
    const providerId = config.default.provider;
    const conf = config.providers[providerId] || {};
    if (!conf.apiKey) {
      throw new N0tsError('默认供应商还没有 API Key：打开「模型」页补上', { code: 'chat_no_key', status: 400 });
    }

    const { catalog } = await loadCatalog({
      cacheFile: this.core.paths.catalog,
      logger: this.core.logger,
      allowRefresh: false,
    });
    const provider = mergeProviders(catalog, config).find((item) => item.id === providerId);
    if (!provider) throw new N0tsError('默认供应商不在目录里，请在「模型」页重新选择', { code: 'chat_no_provider', status: 400 });

    const identity = this.core.state.identity();
    const device = this.core.settings.device;
    const system = [
      this.core.state.personaPrompt(),
      '',
      `当前执行设备：${device.name}（${device.platform}），工作目录 ${process.cwd()}。`,
      identity.userName ? `用户昵称：${identity.userName}。` : '',
      '你可以调用工具查看本机文件。需要事实时先调用工具，不要编造文件内容。',
      '回答简洁、直接；涉及路径时使用你实际读到的路径。',
    ]
      .filter(Boolean)
      .join('\n');

    const history = this.messages(60)
      .filter((message) => message.role === 'user' || (message.role === 'assistant' && message.kind === 'text'))
      .slice(-HISTORY_LIMIT)
      .map((message) => ({ role: message.role, content: message.text || '' }));

    // 当前这条用户消息已经在 history 里；避免重复追加。
    if (!history.length || history[history.length - 1].content !== text) history.push({ role: 'user', content: text });

    const convo = history;
    const schemas = toolSchemas(this.tools);
    let calls = 0;

    for (let step = 0; step < MAX_STEPS; step += 1) {
      if (signal.aborted) throw new N0tsError('已停止', { code: 'chat_aborted' });
      const reply = await this.chatFn({
        provider,
        apiKey: conf.apiKey,
        baseURL: conf.baseURL,
        model: config.default.model,
        messages: convo,
        system,
        tools: schemas,
        maxTokens: 1200,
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
          try {
            if (!tool) throw new N0tsError(`不认识这个工具：${call.name}`, { code: 'tool_unknown' });
            result = await tool.run(args);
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
            text: ok
              ? call.name === 'list_dir'
                ? `列出 ${safeResult.entries?.length || 0} 项`
                : `读取 ${safeResult.bytes || 0} 字节`
              : safeResult.error,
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
      const assistantMessage = this.append({
        id: randomId('msg', 12),
        role: 'assistant',
        kind: 'text',
        text: finalText,
        at: new Date().toISOString(),
        runId,
        deviceId: this.core.deviceId,
        usage: reply.usage || null,
        model: reply.model || config.default.model,
      });
      this.emit({ type: 'message', message: assistantMessage });
      this.emit({ type: 'run.end', runId, ok: true });
      return;
    }

    throw new N0tsError('这个回合步骤太多，先停一下', { code: 'chat_step_limit' });
  }
}
