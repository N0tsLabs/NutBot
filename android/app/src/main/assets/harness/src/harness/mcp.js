/**
 * MCP（Model Context Protocol）客户端。
 *
 * 之前只有「把配置导给外部 agent CLI」——模型自己根本调不到 MCP 工具。
 * 这里实现最小可用的客户端：stdio 与 http 两种传输，initialize → tools/list → tools/call。
 * 不引第三方库，协议是 JSON-RPC 2.0，按行/按 SSE data 解析。
 *
 * 安全约定：
 *   - 工具名统一加点前缀 `mcp_<server>_<tool>`，避免和内置工具撞名；
 *   - 第三方工具默认需要用户批准（MCP annotations.readOnlyHint=true 的只读工具免批）；
 *   - 单次调用有超时，结果按字符上限截断。
 */
import { spawn } from 'node:child_process';
import { N0tsError } from '../core/errors.js';

const PROTOCOL_VERSION = '2024-11-05';
const CALL_TIMEOUT_MS = 30_000;
/** Browse 里真正只读的工具；tabs/navigate/click/fill/execute 等都会改变页面或文件，必须审批。 */
const BROWSE_READ_ONLY = new Set([
  'status', 'snapshot', 'screenshot', 'screenshot_diff', 'console', 'network',
]);
const MAX_RESULT_CHARS = 8000;

function clampText(value, max = MAX_RESULT_CHARS) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  return text.length > max ? `${text.slice(0, max)}\n…（结果已截断）` : text;
}

function toolName(server, tool) {
  return `mcp_${String(server).replace(/[^A-Za-z0-9_]/g, '_')}_${String(tool).replace(/[^A-Za-z0-9_]/g, '_')}`;
}

/* ------------------------------ stdio 传输 ------------------------------ */

class StdioClient {
  constructor(server, options = {}) {
    this.name = server.name;
    this.server = server;
    this.timeoutMs = options.timeoutMs || CALL_TIMEOUT_MS;
    this.logger = options.logger;
    this.child = null;
    this.buffer = '';
    this.nextId = 1;
    this.pending = new Map();
    this.tools = [];
    this.closed = false;
  }

  async connect() {
    const server = this.server;
    this.child = spawn(server.command, server.args || [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, ...(server.env || {}) },
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this.onData(chunk));
    this.child.stderr.on('data', (chunk) => this.logger?.debug?.('mcp stderr', { server: this.name, text: String(chunk).slice(0, 500) }));
    this.child.on('error', (err) => this.failAll(err));
    this.child.on('close', () => this.failAll(new Error('MCP 进程已退出')));

    await this.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'n0tsbot', version: '0.0.1' },
    });
    this.notify('notifications/initialized', {});
    const listed = await this.request('tools/list', {});
    this.tools = Array.isArray(listed?.tools) ? listed.tools : [];
    return this.tools;
  }

  onData(chunk) {
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() || '';
    for (const line of lines) {
      const text = line.trim();
      if (!text) continue;
      let message;
      try {
        message = JSON.parse(text);
      } catch {
        continue;
      }
      if (message.id && this.pending.has(message.id)) {
        const entry = this.pending.get(message.id);
        this.pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.error) entry.reject(new N0tsError(message.error.message || 'MCP 调用失败', { code: 'mcp_error', status: 502 }));
        else entry.resolve(message.result);
      }
      // 服务端通知（notifications/*）目前不需要处理
    }
  }

  request(method, params) {
    const id = this.nextId++;
    const line = `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new N0tsError(`MCP 超时：${method}`, { code: 'mcp_timeout', status: 504 }));
      }, this.timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.child.stdin.write(line);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  notify(method, params) {
    try {
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    } catch {
      /* 已退出 */
    }
  }

  async callTool(name, args) {
    const result = await this.request('tools/call', { name, arguments: args || {} });
    return result;
  }

  failAll(err) {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  close() {
    this.closed = true;
    try {
      this.child?.stdin?.end();
    } catch {
      /* ignore */
    }
    try {
      this.child?.kill();
    } catch {
      /* ignore */
    }
    this.failAll(new Error('MCP 连接已关闭'));
  }
}

/* ------------------------------ http 传输 ------------------------------ */

class HttpClient {
  constructor(server, options = {}) {
    this.name = server.name;
    this.server = server;
    this.timeoutMs = options.timeoutMs || CALL_TIMEOUT_MS;
    this.sessionId = '';
    this.nextId = 1;
    this.tools = [];
  }

  headers() {
    return {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(this.server.headers || {}),
      ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}),
    };
  }

  async post(payload) {
    const response = await fetch(this.server.url, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const session = response.headers.get('mcp-session-id');
    if (session) this.sessionId = session;
    if (!response.ok) throw new N0tsError(`MCP HTTP ${response.status}`, { code: 'mcp_http', status: 502 });

    const type = response.headers.get('content-type') || '';
    const text = await response.text();
    if (type.includes('text/event-stream')) {
      // 取最后一条 data:（SSE 流式响应里可能有多条事件）
      const payloads = text
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      const matched = payloads.find((item) => item.id === payload.id) || payloads.at(-1);
      if (!matched) throw new N0tsError('MCP 返回了空的 SSE', { code: 'mcp_bad_response', status: 502 });
      if (matched.error) throw new N0tsError(matched.error.message || 'MCP 调用失败', { code: 'mcp_error', status: 502 });
      return matched.result;
    }
    const data = text ? JSON.parse(text) : {};
    if (data.error) throw new N0tsError(data.error.message || 'MCP 调用失败', { code: 'mcp_error', status: 502 });
    return data.result;
  }

  async connect() {
    await this.post({
      jsonrpc: '2.0',
      id: this.nextId++,
      method: 'initialize',
      params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'n0tsbot', version: '0.0.1' } },
    });
    await this.post({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }).catch(() => {});
    const listed = await this.post({ jsonrpc: '2.0', id: this.nextId++, method: 'tools/list', params: {} });
    this.tools = Array.isArray(listed?.tools) ? listed.tools : [];
    return this.tools;
  }

  async callTool(name, args) {
    return this.post({ jsonrpc: '2.0', id: this.nextId++, method: 'tools/call', params: { name, arguments: args || {} } });
  }

  close() {
    this.sessionId = '';
  }
}

/* ------------------------------ 管理器 ------------------------------ */

export class McpManager {
  /**
   * @param {{ core?: any, logger?: any, timeoutMs?: number }} [options]
   */
  constructor(options = {}) {
    this.core = options.core;
    this.logger = options.logger;
    this.timeoutMs = options.timeoutMs || CALL_TIMEOUT_MS;
    /** @type {Map<string, StdioClient | HttpClient>} */
    this.clients = new Map();
    /** @type {Array<{ server: string, name: string, key: string, description: string, parameters: any, readOnly: boolean, autoApprove: boolean }>} */
    this.entries = [];
    this.lastError = '';
  }

  /**
   * 本机应该连的 MCP：没绑定设备的，或绑定到本机的。
   * 绑定到别的设备的服务由那台设备自己连，本机通过 `remoteMcpTools()` 远程调用。
   */
  servers() {
    const self = this.core?.deviceId || '';
    return (this.core?.state?.mcpServers?.() || [])
      .filter((server) => server.enabled !== false)
      .filter((server) => !server.deviceId || server.deviceId === self);
  }

  /** 所有服务（含绑定到其它设备的），给设置页/状态用。 */
  allServers() {
    return (this.core?.state?.mcpServers?.() || []).filter((server) => server.enabled !== false);
  }

  async reload() {
    this.close();
    const servers = this.servers();
    if (!servers.length) return [];
    await Promise.all(servers.map((server) => this.connectOne(server)));
    this.core?.invalidateMcpCache?.();
    return this.entries;
  }

  async connectOne(server) {
    // 浏览器导航/等待经常超过 30 秒，给 Browse 单独放宽；其它 MCP 保持默认。
    const clientTimeoutMs = server.name === 'browse' ? 90_000 : this.timeoutMs;
    const client = server.transport === 'stdio'
      ? new StdioClient(server, { timeoutMs: clientTimeoutMs, logger: this.logger })
      : new HttpClient(server, { timeoutMs: clientTimeoutMs });
    try {
      const tools = await client.connect();
      this.clients.set(server.name, client);
      for (const tool of tools) {
        if (!tool?.name) continue;
        this.entries.push({
          server: server.name,
          name: String(tool.name),
          key: toolName(server.name, tool.name),
          description: String(tool.description || `${server.name}/${tool.name}`).slice(0, 500),
          parameters: tool.inputSchema || { type: 'object', properties: {} },
          readOnly: Boolean(tool.annotations?.readOnlyHint),
          autoApprove: server.autoApprove === true,
        });
      }
      this.logger?.info?.('MCP 已连接', { server: server.name, tools: tools.length });
    } catch (err) {
      this.lastError = `${server.name}: ${err.message}`;
      this.logger?.warn?.('MCP 连接失败', { server: server.name, error: err.message });
      try {
        client.close();
      } catch {
        /* ignore */
      }
    }
  }

  /** 暴露给对话内核的工具表：{ [key]: { description, parameters, approval, run } } */
  asTools() {
    const tools = {};
    for (const entry of this.entries) {
      const client = this.clients.get(entry.server);
      if (!client) continue;
      const readOnly = entry.readOnly || (entry.server === 'browse' && BROWSE_READ_ONLY.has(entry.name));
      // Browse 的动作类工具始终要批准：真实浏览器里有登录态，不能因为 autoApprove 就跳过。
      const autoApprove = entry.server === 'browse' ? false : entry.autoApprove;
      tools[entry.key] = {
        description: `[MCP:${entry.server}] ${entry.description}`,
        // 第三方工具默认要批准；明确标注只读的、或用户信任的服务免批。
        approval: readOnly ? false : !autoApprove,
        parameters: entry.parameters,
        async run(args) {
          const result = await client.callTool(entry.name, args || {});
          return { server: entry.server, tool: entry.name, result: clampJson(result) };
        },
      };
    }
    return tools;
  }

  /** 供远程设备发现：本机连上的工具列表（可序列化）。 */
  entriesView() {
    return this.entries.map((entry) => ({
      server: entry.server,
      name: entry.name,
      description: entry.description,
      parameters: entry.parameters,
      readOnly: entry.readOnly,
      autoApprove: entry.autoApprove,
    }));
  }

  /** 远程调用：按「服务名 + 工具名」执行，返回截断后的结果。 */
  async call(serverName, tool, args) {
    const client = this.clients.get(String(serverName));
    if (!client) throw new N0tsError(`MCP 服务未连接：${serverName}`, { code: 'mcp_not_connected', status: 409 });
    const result = await client.callTool(String(tool), args || {});
    return clampJson(result);
  }

  status() {
    const servers = (this.core?.state?.mcpServers?.() || []).map((server) => ({
      name: server.name,
      transport: server.transport,
      deviceId: server.deviceId || '',
      local: !server.deviceId || server.deviceId === (this.core?.deviceId || ''),
      enabled: server.enabled !== false,
      connected: this.clients.has(server.name),
      tools: this.entries.filter((entry) => entry.server === server.name).length,
    }));
    return { servers, tools: this.entries.length, lastError: this.lastError };
  }

  close() {
    for (const client of this.clients.values()) {
      try {
        client.close();
      } catch {
        /* ignore */
      }
    }
    this.clients.clear();
    this.entries = [];
  }
}

function clampJson(value) {
  const text = clampText(value);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export { toolName };
