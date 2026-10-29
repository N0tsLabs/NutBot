/**
 * Kimi 浏览器扩展桥。
 *
 * 官方扩展会在本机起一个 daemon（默认 127.0.0.1:10086），
 * 这里只做状态检测和 /command 转发；不安装扩展、不碰浏览器进程。
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { N0tsError } from '../core/errors.js';

const DEFAULT_PORT = 10086;
const INSTALL_URL = 'https://www.kimi.com/products/kimi-webbridge';

function binaryPath() {
  const name = process.platform === 'win32' ? 'kimi-webbridge.exe' : 'kimi-webbridge';
  return join(homedir(), '.kimi-webbridge', 'bin', name);
}

function installCommand() {
  return process.platform === 'win32'
    ? 'irm https://cdn.kimi.com/webbridge/install.ps1 | iex'
    : 'curl -fsSL https://cdn.kimi.com/webbridge/install.sh | sh';
}

export class KimiBrowser {
  constructor(options = {}) {
    this.port = Number(options.port) || DEFAULT_PORT;
    this.baseURL = options.baseURL || `http://127.0.0.1:${this.port}`;
    this.fetchImpl = options.fetchImpl || fetch;
    this.binary = options.binaryPath || binaryPath();
    this.timeoutMs = Number(options.timeoutMs) || 30_000;
  }

  async status() {
    const installed = existsSync(this.binary);
    let data = null;
    let error = null;
    try {
      const response = await this.fetchImpl(`${this.baseURL}/status`, {
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) data = await response.json();
      else error = `HTTP ${response.status}`;
    } catch (err) {
      error = err.name === 'TimeoutError' ? '连接超时' : err.message;
    }
    return {
      installed,
      running: Boolean(data?.running),
      connected: Boolean(data?.extension_connected),
      port: Number(data?.port) || this.port,
      daemonVersion: data?.version || '',
      extensionVersion: data?.extension_version || '',
      installUrl: INSTALL_URL,
      installCommand: installCommand(),
      error: data ? null : error,
    };
  }

  async command(action, args = {}, session = 'n0tsbot') {
    let response;
    try {
      response = await this.fetchImpl(`${this.baseURL}/command`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, args, session }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new N0tsError(
        err.name === 'TimeoutError'
          ? '浏览器操作超时：Kimi 扩展没有响应'
          : 'Kimi 浏览器扩展未连接：打开设置页按提示安装/连接扩展',
        { code: 'browser_unavailable', status: 503, cause: err },
      );
    }
    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }
    if (!response.ok || data?.ok === false) {
      throw new N0tsError(data?.error?.message || `浏览器操作失败（HTTP ${response.status}）`, {
        code: 'browser_error',
        status: 502,
      });
    }
    return data.data ?? data;
  }

  async close(session = 'n0tsbot') {
    return this.command('close_session', {}, session);
  }
}

export const browserInstall = { url: INSTALL_URL, command: installCommand() };
