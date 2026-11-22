/**
 * P0 的本机工具：只读的文件系统能力。
 *
 * 为什么先只做只读：聊天里的一句话就能让模型读文件，
 * 写文件/执行命令必须有审批，那是 P1 的事。先把「看得到、说得清」跑通。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { N0tsError } from '../core/errors.js';

const MAX_READ_BYTES = 128 * 1024;
const MAX_LIST_ENTRIES = 200;

/** 这些路径不允许模型读取：身份、密钥、凭据目录。 */
const DENY = [
  /(^|[\\/])\.ssh([\\/]|$)/i,
  /(^|[\\/])\.aws([\\/]|$)/i,
  /(^|[\\/])\.gnupg([\\/]|$)/i,
  /(^|[\\/])\.n0ts([\\/]|$)/i,
  /(^|[\\/])harness\.json$/i,
  /memory\.ops\.jsonl$/i,
  /(^|[\\/])\.env(\..*)?$/i,
  /id_rsa|id_ed25519|credentials/i,
];

function assertReadable(target) {
  const absolute = resolve(target);
  if (DENY.some((pattern) => pattern.test(absolute))) {
    throw new N0tsError('这个路径包含敏感信息，不允许读取', { code: 'tool_denied', status: 403 });
  }
  return absolute;
}

function displayPath(target) {
  const home = homedir();
  return target.startsWith(home) ? `~${target.slice(home.length)}` : target;
}

/** @param {{ core?: any }} [options] */
export function createLocalTools({ core } = {}) {
  const logger = core?.logger;

  return {
    list_dir: {
      description: '列出目录里的文件和文件夹。用于了解某个目录下有什么。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '绝对路径，例如 D:\\project' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      async run(args) {
        const target = assertReadable(String(args?.path || ''));
        if (!existsSync(target)) throw new N0tsError(`目录不存在：${target}`, { code: 'tool_not_found', status: 404 });
        if (!statSync(target).isDirectory()) throw new N0tsError(`不是目录：${target}`, { code: 'tool_not_dir', status: 400 });

        const entries = [];
        for (const entry of readdirSync(target, { withFileTypes: true })) {
          if (entries.length >= MAX_LIST_ENTRIES) break;
          const child = resolve(target, entry.name);
          let size = 0;
          let modified = null;
          try {
            const info = statSync(child);
            size = info.size;
            modified = info.mtime.toISOString();
          } catch {
            /* 权限不足时只给名字 */
          }
          entries.push({
            name: entry.name,
            type: entry.isDirectory() ? 'dir' : entry.isFile() ? 'file' : 'other',
            size,
            modified,
          });
        }
        logger?.debug?.('tool.list_dir', { path: target, entries: entries.length });
        return { path: target, display: displayPath(target), entries, truncated: entries.length >= MAX_LIST_ENTRIES };
      },
    },

    read_file: {
      description: '读取一个文本文件的内容。大文件只读前 128KB。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '绝对路径' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      async run(args) {
        const target = assertReadable(String(args?.path || ''));
        if (!existsSync(target)) throw new N0tsError(`文件不存在：${target}`, { code: 'tool_not_found', status: 404 });
        const info = statSync(target);
        if (info.isDirectory()) throw new N0tsError(`这是目录，不是文件：${target}`, { code: 'tool_is_dir', status: 400 });

        const buffer = readFileSync(target);
        const slice = buffer.subarray(0, MAX_READ_BYTES);
        if (slice.includes(0)) throw new N0tsError('这是二进制文件，不能按文本读取', { code: 'tool_binary', status: 400 });
        const text = slice.toString('utf8');
        logger?.debug?.('tool.read_file', { path: target, bytes: slice.length });
        return {
          path: target,
          display: displayPath(target),
          bytes: buffer.length,
          truncated: buffer.length > MAX_READ_BYTES,
          text,
        };
      },
    },
  };
}

/** 给模型看的工具 schema（OpenAI tools 格式）。 */
export function toolSchemas(tools) {
  return Object.entries(tools).map(([name, tool]) => ({
    name,
    description: tool.description,
    parameters: tool.parameters,
  }));
}

export { assertReadable };
