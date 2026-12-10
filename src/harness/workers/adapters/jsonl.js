/**
 * JSONL 事件归一化。
 *
 * 每个 CLI 的 stream-json 都不完全一样，但大体逃不出三类：
 *   1. Claude / Cursor 的 assistant/user 消息 + content block；
 *   2. Codex / MiniMax 的 item.started / item.completed；
 *   3. Gemini / Qwen 的 init / message / tool_use / result。
 *
 * 这里把它们统一成 session-service 认识的事件：
 *   session / text / tool / usage / error / done
 */

function asText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join('\n');
  if (typeof value === 'object') {
    return asText(value.text ?? value.content ?? value.output ?? value.result ?? value.message ?? '');
  }
  return '';
}

function pickNumber(...values) {
  for (const value of values) {
    const number = Number(value);
    if (Number.isFinite(number) && number !== 0) return number;
  }
  return 0;
}

function usageFrom(value = {}) {
  const raw = value.usage || value.tokens || value.stats?.tokens || value;
  const input = pickNumber(
    raw.input,
    raw.input_tokens,
    raw.inputTokens,
    raw.prompt_tokens,
    raw.promptTokens,
    value.usage?.input_tokens,
    value.usage?.inputTokens,
    value.stats?.inputTokens,
    value.stats?.input_tokens,
  );
  const output = pickNumber(
    raw.output,
    raw.output_tokens,
    raw.outputTokens,
    raw.completion_tokens,
    raw.completionTokens,
    value.usage?.output_tokens,
    value.usage?.outputTokens,
    value.stats?.outputTokens,
    value.stats?.output_tokens,
  );
  const cost = pickNumber(
    value.cost,
    value.total_cost_usd,
    value.cost_usd,
    value.usage?.cost,
    value.stats?.cost,
  );
  return { input, output, cost };
}

function sessionOf(event = {}) {
  return String(
    event.session_id
    || event.sessionId
    || event.thread_id
    || event.threadId
    || event.conversation_id
    || event.conversationId
    || event.run?.sessionId
    || event.data?.sessionId
    || '',
  );
}

function modelOf(event = {}) {
  const value = event.model
    || event.message?.model
    || event.data?.model
    || event.item?.model
    || event.result?.model
    || '';
  if (value && typeof value === 'object') {
    const provider = String(value.providerId || value.provider || '').trim();
    const model = String(value.modelId || value.id || value.model || value.name || '').trim();
    if (provider && model) return `${provider}/${model}`;
    return model || provider || '';
  }
  return String(value || '');
}

export function createJsonlParser(engineId = 'generic') {
  const events = [];
  const seenText = new Set();
  const tools = new Map();
  let sessionId = '';
  let model = '';
  let lastText = '';
  let emittedText = false;
  let usageInterim = { input: 0, output: 0, cost: 0 };
  let usageFinal = null;
  let done = null;
  let hadError = false;
  let deltaBuffer = '';

  const push = (event) => {
    if (!event) return;
    if (event.type === 'error') hadError = true;
    events.push(event);
  };

  const emitSession = (value, nextModel = '') => {
    const sid = String(value || '');
    const md = String(nextModel || '');
    if (sid && sid !== sessionId) {
      sessionId = sid;
      push({ type: 'session', sessionId: sid });
    }
    // Claude 在鉴权失败时会报 <synthetic>；Gemini 有时报 auto。都不要覆盖真实模型。
    if (md && !/^<.*>$/.test(md) && !/^(auto|default|unknown)$/i.test(md) && md !== model) {
      model = md;
      push({ type: 'model', model: md });
    }
  };

  const emitText = (text, key = '') => {
    const value = String(text || '').trim();
    if (!value) return;
    const dedupe = key ? `k:${key}` : `t:${value}`;
    if (seenText.has(dedupe)) return;
    // 同一段最终文本经常在 assistant + result 里各出现一次。
    if (!key && value === lastText) return;
    if (!key) {
      for (const item of seenText) {
        if (item === `t:${value}`) return;
      }
    }
    seenText.add(dedupe);
    seenText.add(`t:${value}`);
    lastText = value;
    emittedText = true;
    push({ type: 'text', text: value });
  };

  const flushDelta = () => {
    if (!deltaBuffer) return;
    const text = deltaBuffer;
    deltaBuffer = '';
    emitText(text);
  };

  const addUsage = (value, final = false) => {
    const usage = usageFrom(value || {});
    if (!usage.input && !usage.output && !usage.cost) return;
    if (final) {
      usageFinal = usageFinal
        ? {
          input: Math.max(usageFinal.input, usage.input),
          output: Math.max(usageFinal.output, usage.output),
          cost: Math.max(usageFinal.cost, usage.cost),
        }
        : usage;
    } else {
      usageInterim = {
        input: Math.max(usageInterim.input, usage.input),
        output: Math.max(usageInterim.output, usage.output),
        cost: Math.max(usageInterim.cost, usage.cost),
      };
    }
  };

  const startTool = (id, tool, args = {}) => {
    const key = String(id || `${tool}:${tools.size}`);
    if (!tools.has(key)) {
      tools.set(key, {
        tool: String(tool || 'tool'),
        args: args && typeof args === 'object' ? args : { input: String(args || '') },
        startedAt: Date.now(),
      });
    }
    return key;
  };

  const endTool = (id, { ok = true, result = '', text = '', tool = '', args = null } = {}) => {
    const key = String(id || '');
    const found = tools.get(key);
    if (found) {
      tools.delete(key);
      push({
        type: 'tool',
        tool: found.tool,
        args: found.args,
        ok: ok !== false,
        ms: Date.now() - found.startedAt,
        result: String(result || '').slice(0, 6000),
        text: String(text || result || found.tool).slice(0, 240),
      });
      return;
    }
    // 没有 start 的短工具也补一条，避免流水缺失。
    if (tool) {
      push({
        type: 'tool',
        tool: String(tool),
        args: args && typeof args === 'object' ? args : {},
        ok: ok !== false,
        ms: null,
        result: String(result || '').slice(0, 6000),
        text: String(text || result || tool).slice(0, 240),
      });
    }
  };

  const finish = (ok, text = '') => {
    if (done) return;
    flushDelta();
    for (const [id] of tools) endTool(id, { ok: false, text: '没有返回结果' });
    done = { ok: ok !== false, text: String(text || lastText || '') };
    push({ type: 'done', ...done });
  };

  const result = () => ({
    sessionId,
    model,
    lastText,
    usage: usageFinal || usageInterim,
    done,
  });

  /* ----------------------------- Claude / Cursor ----------------------------- */

  function handleClaude(event) {
    if (event.type === 'system' && (event.subtype === 'init' || event.subtype === 'start')) {
      emitSession(sessionOf(event), modelOf(event));
      return true;
    }
    if (event.type === 'assistant') {
      const message = event.message || event;
      emitSession(sessionOf(event), modelOf(event));
      addUsage(message, false);
      const content = message.content;
      if (typeof content === 'string') {
        emitText(content, message.id ? `${message.id}:text` : '');
      } else if (Array.isArray(content)) {
        content.forEach((part, index) => {
          if (!part || typeof part !== 'object') return;
          if (part.type === 'text' && part.text) {
            emitText(part.text, message.id ? `${message.id}:text:${index}` : '');
          } else if (part.type === 'tool_use') {
            startTool(part.id || `${message.id}:${index}`, part.name || 'tool', part.input || {});
          } else if (part.type === 'thinking' || part.type === 'redacted_thinking') {
            // 不导入隐藏推理。
          }
        });
      }
      return true;
    }
    if (event.type === 'user') {
      const message = event.message || event;
      const content = message.content;
      if (Array.isArray(content)) {
        content.forEach((part) => {
          if (part?.type !== 'tool_result') return;
          const output = asText(part.content ?? part.output ?? '');
          endTool(part.tool_use_id || part.toolUseId || '', {
            ok: part.is_error !== true,
            result: output,
            text: part.is_error ? String(output || '工具失败') : String(output || '工具完成'),
          });
        });
      }
      return true;
    }
    if (event.type === 'result') {
      emitSession(sessionOf(event), modelOf(event));
      addUsage(event, true);
      if (event.is_error === true || event.subtype === 'error') {
        push({ type: 'error', message: asText(event.result || event.error || '执行失败') });
        finish(false, asText(event.result || ''));
        return true;
      }
      if (!emittedText && event.result) emitText(asText(event.result), 'result');
      finish(true, asText(event.result || lastText));
      return true;
    }
    if (event.type === 'stream_event') {
      const inner = event.event || {};
      if (inner.type === 'content_block_delta' && inner.delta?.text) {
        deltaBuffer += inner.delta.text;
        if (deltaBuffer.length > 800) flushDelta();
      }
      return true;
    }
    if (event.type === 'error') {
      push({ type: 'error', message: asText(event.error?.message || event.message || '执行失败') });
      return true;
    }
    return false;
  }

  /* ----------------------------- Codex / MiniMax ----------------------------- */

  function handleItem(event, { finalEvent = false } = {}) {
    const item = event.item || event.data?.item || event.data || event;
    const type = String(item.type || item.item_type || item.kind || '').toLowerCase();
    const id = String(item.id || item.call_id || item.callId || item.tool_call_id || '');
    const text = asText(item.text ?? item.content ?? item.message ?? item.output ?? item.result ?? '');

    if (/reasoning|thinking|plan/.test(type) && !/message/.test(type)) return;

    if (/agent_message|assistant_message|message/.test(type) && !/tool/.test(type)) {
      if (text) emitText(text, id ? `${id}:${type}` : '');
      return;
    }
    if (/tool_result|tool_output/.test(type)) {
      endTool(id || item.tool_call_id || item.toolCallId || '', {
        ok: item.ok !== false && item.is_error !== true,
        result: text,
        text: text || '工具完成',
      });
      return;
    }
    if (/command|shell|exec|terminal/.test(type)) {
      const command = item.command || item.cmd || item.input?.command || '';
      if (!item.status || /started|running|in_progress/.test(item.status)) {
        startTool(id, item.tool || 'shell', { command });
      } else {
        endTool(id, {
          ok: item.exit_code === undefined ? item.ok !== false : Number(item.exit_code) === 0,
          result: text || item.aggregated_output || item.output || '',
          text: text || (Number(item.exit_code) === 0 ? '命令完成' : `命令退出码 ${item.exit_code}`),
        });
      }
      return;
    }
    if (/file|patch|edit|write/.test(type)) {
      if (!item.status || /started|running|in_progress/.test(item.status)) {
        startTool(id, item.tool || 'edit', item.changes || item.input || {});
      } else {
        endTool(id, {
          ok: item.ok !== false,
          result: text,
          text: text || '文件已修改',
        });
      }
      return;
    }
    if (/mcp|tool_call|tool/.test(type)) {
      const name = item.name || item.tool || item.tool_name || item.function?.name || 'tool';
      const args = item.arguments || item.input || item.args || item.function?.arguments || {};
      if (/started|running|in_progress/.test(item.status || '')) {
        startTool(id, name, args);
      } else if (/completed|success|failed|error/.test(item.status || '') || finalEvent) {
        endTool(id, {
          ok: !/failed|error/.test(item.status || ''),
          result: text,
          text: text || `${name} 完成`,
        });
      } else if (!item.status) {
        startTool(id, name, args);
      }
      return;
    }
    // 没识别出的 item：有文本就当消息，避免整段丢失。
    if (text && !/user/.test(type)) emitText(text, id ? `${id}:generic` : '');
  }

  function handleCodex(event) {
    if (event.type === 'thread.started') {
      emitSession(event.thread_id || event.threadId, event.model || '');
      return true;
    }
    if (event.type === 'item.started' || event.type === 'item.updated' || event.type === 'item.completed') {
      handleItem(event, { finalEvent: event.type === 'item.completed' });
      return true;
    }
    if (event.type === 'turn.completed') {
      addUsage(event, true);
      emitSession(sessionOf(event), modelOf(event));
      return true;
    }
    if (event.type === 'turn.failed') {
      const message = asText(event.error?.message || event.error || event.message || '执行失败');
      push({ type: 'error', message });
      finish(false, message);
      return true;
    }
    if (event.type === 'error') {
      push({ type: 'error', message: asText(event.message || event.error || '执行失败') });
      return true;
    }
    if (event.type === 'thread.completed' || event.type === 'exec.completed') {
      if (event.type === 'exec.completed') addUsage(event, true);
      const ok = event.status
        ? !/failed|error|cancelled|timeout|limit_exceeded/i.test(String(event.status))
        : event.ok !== false;
      finish(ok, asText(event.output || event.result || event.message || lastText));
      return true;
    }
    return false;
  }

  /* ----------------------------- Gemini / Qwen ----------------------------- */

  function handleGemini(event) {
    if (event.type === 'init') {
      emitSession(sessionOf(event), modelOf(event));
      return true;
    }
    if (event.type === 'message') {
      const role = String(event.role || event.message?.role || 'assistant');
      if (role === 'user' || role === 'tool') return true;
      const text = asText(event.content ?? event.text ?? event.message?.content ?? event.message?.text ?? '');
      if (!text) return true;
      if (event.delta === true || event.partial === true) {
        deltaBuffer += text;
        if (deltaBuffer.length > 800) flushDelta();
      } else {
        emitText(text, event.message_id || event.messageId || '');
      }
      addUsage(event, false);
      return true;
    }
    if (event.type === 'tool_use' || event.type === 'tool_call') {
      const id = event.tool_id || event.toolId || event.id || event.call_id || '';
      const name = event.tool_name || event.toolName || event.name || event.tool || 'tool';
      const args = event.parameters || event.args || event.input || event.arguments || {};
      startTool(id, name, args);
      return true;
    }
    if (event.type === 'tool_result') {
      const id = event.tool_id || event.toolId || event.id || event.call_id || '';
      const output = asText(event.output ?? event.result ?? event.content ?? '');
      endTool(id, {
        ok: event.status ? !/error|fail/i.test(String(event.status)) : event.is_error !== true,
        result: output,
        text: output || '工具完成',
        tool: event.tool_name || event.name || '',
      });
      return true;
    }
    if (event.type === 'result') {
      emitSession(sessionOf(event), modelOf(event));
      addUsage(event, true);
      const status = String(event.status || event.subtype || '').toLowerCase();
      const ok = !/error|fail|cancel|timeout/.test(status) && event.is_error !== true;
      const text = asText(event.result ?? event.output ?? event.response ?? lastText);
      if (text && !emittedText) emitText(text, 'result');
      if (!ok) push({ type: 'error', message: asText(event.error?.message || event.error || text || '执行失败') });
      finish(ok, text);
      return true;
    }
    if (event.type === 'error') {
      push({ type: 'error', message: asText(event.error?.message || event.message || '执行失败') });
      return true;
    }
    return false;
  }

  /* ----------------------------- Kimi ----------------------------- */

  function handleKimi(event) {
    // 兼容 OpenAI Message 格式：{ role, content, tool_calls }
    const role = String(event.role || event.message?.role || '');
    const type = String(event.type || '');
    if (role === 'meta' || type.startsWith('system.') || type.startsWith('session.')) {
      emitSession(sessionOf(event), modelOf(event));
      return true;
    }
    if (role === 'assistant') {
      const payload = event.message || event;
      const content = payload.content;
      if (typeof content === 'string') emitText(content, payload.id || '');
      else if (Array.isArray(content)) {
        content.forEach((part, index) => {
          if (part?.type === 'text' && part.text) emitText(part.text, payload.id ? `${payload.id}:${index}` : '');
          else if (part?.type === 'tool_use' || part?.type === 'tool_call') {
            startTool(part.id || part.tool_call_id || `${payload.id}:${index}`, part.name || part.function?.name || 'tool', part.input || part.arguments || part.function?.arguments || {});
          }
        });
      }
      for (const [index, call] of (payload.tool_calls || []).entries()) {
        startTool(call.id || `${payload.id}:call:${index}`, call.function?.name || call.name || 'tool', call.function?.arguments || call.arguments || {});
      }
      addUsage(payload, false);
      emitSession(sessionOf(event), modelOf(event));
      return true;
    }
    if (role === 'tool') {
      const id = event.tool_call_id || event.toolCallId || event.id || '';
      const output = asText(event.content ?? event.output ?? '');
      endTool(id, { ok: event.is_error !== true, result: output, text: output || '工具完成' });
      return true;
    }
    if (handleGemini(event)) return true;
    if (handleClaude(event)) return true;
    if (event.type === 'done' || event.type === 'finish' || event.type === 'result') {
      finish(event.ok !== false, asText(event.text || event.result || lastText));
      return true;
    }
    return false;
  }

  /* ----------------------------- GitHub Copilot ----------------------------- */

  function handleCopilot(event) {
    const data = event.data && typeof event.data === 'object' ? event.data : event;
    const type = String(event.type || '');
    if (type === 'session.start') {
      emitSession(data.sessionId || sessionOf(event), data.model || '');
      return true;
    }
    if (type === 'session.model_change') {
      if (data.newModel && data.newModel !== 'auto') emitSession('', data.newModel);
      return true;
    }
    if (type === 'session.auto_mode_resolved') {
      if (data.chosenModel) emitSession('', data.chosenModel);
      return true;
    }
    if (type === 'assistant.message') {
      const text = asText(data.content ?? data.text ?? '');
      if (text) emitText(text, data.messageId || data.id || '');
      const tokens = Number(data.outputTokens) || 0;
      if (tokens) addUsage({ output: tokens }, true);
      const calls = Array.isArray(data.toolRequests) ? data.toolRequests : [];
      calls.forEach((call, index) => {
        startTool(call.id || call.toolCallId || `${data.messageId}:${index}`, call.name || call.tool || 'tool', call.arguments || call.input || {});
      });
      return true;
    }
    if (type === 'assistant.message_delta') {
      // 最终 assistant.message 会带完整文本，这里只消费不重复。
      return true;
    }
    if (type === 'assistant.turn_end' || type === 'assistant.idle') {
      finish(true, lastText);
      return true;
    }
    if (type.includes('error') || type === 'session.error') {
      push({ type: 'error', message: asText(data.message || data.error?.message || data.error || '执行失败') });
      finish(false, lastText);
      return true;
    }
    return false;
  }

  /* ----------------------------- 通用兜底 ----------------------------- */

  function genericWalk(value, depth = 0) {
    if (!value || depth > 3) return;
    if (typeof value === 'string') {
      const text = value.trim();
      if (text.length > 1) emitText(text);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) genericWalk(item, depth + 1);
      return;
    }
    if (typeof value !== 'object') return;
    emitSession(sessionOf(value), modelOf(value));
    if (value.type === 'tool_use' || value.type === 'tool_call') {
      startTool(value.id || value.tool_id || '', value.name || value.tool_name || value.tool || 'tool', value.input || value.arguments || value.parameters || {});
    } else if (value.type === 'tool_result') {
      const output = asText(value.output ?? value.result ?? value.content ?? '');
      endTool(value.tool_id || value.toolId || value.id || '', { ok: value.is_error !== true, result: output, text: output || '工具完成' });
    } else if (value.type === 'error' || value.error) {
      push({ type: 'error', message: asText(value.error?.message || value.error || value.message || '执行失败') });
    } else if (value.text) {
      emitText(value.text, value.id || '');
    } else {
      for (const [key, child] of Object.entries(value)) {
        if (['error', 'usage', 'tokens', 'stats', 'input', 'args', 'parameters'].includes(key)) continue;
        if (key === 'content' || key === 'message' || key === 'result' || key === 'output') genericWalk(child, depth + 1);
      }
    }
    addUsage(value, false);
  }

  function handleGeneric(event) {
    genericWalk(event);
    if (event.type === 'error') {
      push({ type: 'error', message: asText(event.error?.message || event.message || '执行失败') });
    }
    if (/^(done|finish|completed|turn\.completed|exec\.completed|result)$/.test(String(event.type || ''))) {
      finish(event.ok !== false && !/fail|error/i.test(String(event.status || '')), asText(event.text || event.result || event.output || lastText));
    }
    return true;
  }

  /* ----------------------------- 入口 ----------------------------- */

  function dispatch(event) {
    if (!event || typeof event !== 'object') return;
    if (event.type === 'stream_event') {
      handleClaude(event);
      return;
    }
    if (event.type === 'item.started' || event.type === 'item.updated' || event.type === 'item.completed') {
      handleCodex(event);
      return;
    }
    if (event.type === 'thread.started' || event.type === 'turn.completed' || event.type === 'turn.failed') {
      handleCodex(event);
      return;
    }
    if (event.type === 'exec.started' || event.type === 'exec.completed' || event.type === 'exec.result'
      || event.type === 'session.started' || event.type === 'session.resumed'
      || event.type === 'turn.started' || event.type === 'item.completed') {
      if (handleCodex(event)) return;
    }
    if (engineId === 'gemini' || engineId === 'qwen') {
      if (handleGemini(event)) return;
      if (handleClaude(event)) return;
    }
    if (engineId === 'kimi') {
      if (handleKimi(event)) return;
    }
    if (engineId === 'copilot') {
      if (handleCopilot(event)) return;
    }
    if (engineId === 'minimax') {
      if (handleCodex(event)) return;
      if (handleGemini(event)) return;
    }
    if (engineId === 'claude' || engineId === 'cursor') {
      if (handleClaude(event)) return;
    }
    if (engineId === 'codex') {
      if (handleCodex(event)) return;
    }
    if (handleClaude(event)) return;
    if (handleGemini(event)) return;
    if (handleCodex(event)) return;
    handleGeneric(event);
  }

  return {
    feed(line) {
      let text = String(line || '').trim();
      if (!text) return [];
      if (text.startsWith('data:')) text = text.slice(5).trim();
      if (!text || text === '[DONE]') {
        if (text === '[DONE]') finish(true, lastText);
        return events.splice(0);
      }
      let event;
      try {
        event = JSON.parse(text);
      } catch {
        // 不是 JSON 的日志行：只在看起来像最终文本时收下，避免把调试日志当回答。
        if (!/^[\[{]/.test(text) && text.length > 2 && !/^[A-Z]+\s/.test(text)) {
          emitText(text);
        }
        return events.splice(0);
      }
      dispatch(event);
      return events.splice(0);
    },
    flush() {
      flushDelta();
      if (!done) finish(!hadError, lastText);
      const usage = usageFinal || usageInterim;
      if (usage.input || usage.output || usage.cost) push({ type: 'usage', ...usage });
      return events.splice(0);
    },
    result,
  };
}
