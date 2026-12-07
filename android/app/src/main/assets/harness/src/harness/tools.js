/**
 * P0 的本机工具：文件系统读写、精确编辑、搜索。
 *
 * 读操作直接执行；写文件和执行命令的审批由对话层负责。
 * 设备端仍会再执行一次本地策略，黑名单不可绕过。
 */
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { homedir } from 'node:os';
import { N0tsError } from '../core/errors.js';
import { deriveSecretKeys, openBufferWithKeys } from '../core/secrets.js';

const MAX_READ_BYTES = 256 * 1024;
const MAX_READ_LINES = 2000;
const MAX_WRITE_BYTES = 1024 * 1024;
const MAX_LIST_ENTRIES = 500;
const MAX_SEARCH_FILES = 8000;
const MAX_SEARCH_FILE_BYTES = 1024 * 1024;
const MAX_SEARCH_MATCHES = 200;
const MAX_SEARCH_DEPTH = 12;

/** 这些路径不允许模型读取或写入：身份、密钥、凭据目录。 */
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

/** 搜索时跳过的目录：这些目录要么是生成物，要么会拖慢整棵树。 */
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', 'release',
  'release-backups', '.next', '.nuxt', '.cache', 'coverage', 'target', 'vendor',
  '__pycache__', '.venv', 'venv', '.idea', '.gradle',
]);

const isDeniedName = (target) => DENY.some((pattern) => pattern.test(resolve(target)));

function isInside(root, target) {
  if (!root) return false;
  const rel = relative(resolve(root), resolve(target));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * 路径策略：除了文件名黑名单，还要把整个 data/、logs/ 和 harness.json 设为禁区。
 * 只放行聊天附件目录（模型需要读取用户刚上传的文件）。
 */
export function createPathGuard(core) {
  const paths = core?.paths || {};
  const roots = [paths.harness, paths.dataDir, paths.logsDir].filter(Boolean);
  const uploads = paths.uploadsDir || '';

  const isDenied = (target) => {
    const absolute = resolve(target);
    if (uploads && isInside(uploads, absolute)) return false;
    if (isDeniedName(absolute)) return true;
    return roots.some((root) => isInside(root, absolute));
  };

  const assertReadable = (target) => {
    const absolute = resolve(String(target || ''));
    if (isDenied(absolute)) {
      throw new N0tsError('这个路径包含敏感信息，不允许读取', { code: 'tool_denied', status: 403 });
    }
    return absolute;
  };

  const assertWritable = (target) => {
    const absolute = resolve(String(target || ''));
    if (isDenied(absolute)) {
      throw new N0tsError('这个路径包含敏感信息，不允许写入', { code: 'tool_denied', status: 403 });
    }
    return absolute;
  };

  return { isDenied, assertReadable, assertWritable };
}

// 保留无 core 上下文的旧接口（测试/工具脚本使用）。
const defaultGuard = createPathGuard(null);
const assertReadable = defaultGuard.assertReadable;
const assertWritable = defaultGuard.assertWritable;

function displayPath(target) {
  const home = homedir();
  return target.startsWith(home) ? `~${target.slice(home.length)}` : target;
}

/** 只读文件头，避免为了读一页而把几个 GB 的文件整个塞进内存。 */
function readPrefix(target, limit = MAX_READ_BYTES) {
  const info = statSync(target);
  if (info.isDirectory()) throw new N0tsError(`这是目录，不是文件：${target}`, { code: 'tool_is_dir', status: 400 });
  const length = Math.min(info.size, limit);
  const buffer = Buffer.alloc(length);
  const fd = openSync(target, 'r');
  try {
    if (length > 0) readSync(fd, buffer, 0, length, 0);
  } finally {
    closeSync(fd);
  }
  return { info, buffer };
}

function assertText(buffer, target) {
  if (buffer.includes(0)) {
    throw new N0tsError(`这是二进制文件，不能按文本读取：${target}`, { code: 'tool_binary', status: 400 });
  }
}

/** 统计一个子串出现次数；不做正则解释。 */
function countOccurrences(text, search) {
  if (!search) return 0;
  let count = 0;
  let offset = 0;
  for (;;) {
    const index = text.indexOf(search, offset);
    if (index === -1) return count;
    count += 1;
    offset = index + search.length;
  }
}

/** glob 的 `{a,b}` 先展开，再逐字符翻译成正则。 */
function expandBraces(pattern) {
  const match = /\{([^{}]+)\}/.exec(pattern);
  if (!match) return [pattern];
  const parts = match[1].split(',');
  return parts.flatMap((part) => expandBraces(
    `${pattern.slice(0, match.index)}${part}${pattern.slice(match.index + match[0].length)}`,
  ));
}

function globToRegExp(pattern) {
  const glob = String(pattern || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const source = expandBraces(glob).map((item) => {
    let out = '';
    for (let index = 0; index < item.length; index += 1) {
      const char = item[index];
      if (char === '*') {
        if (item[index + 1] === '*') {
          if (item[index + 2] === '/') {
            out += '(?:.*/)?';
            index += 2;
          } else {
            out += '.*';
            index += 1;
          }
        } else {
          out += '[^/]*';
        }
      } else if (char === '?') {
        out += '[^/]';
      } else {
        out += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }
    }
    return out;
  });
  return new RegExp(`^(?:${source.join('|')})$`);
}

/** 递归遍历文件；跳过依赖/构建目录和符号链接，避免搜索卡死。 */
function* walkFiles(root, depth = 0) {
  if (depth > MAX_SEARCH_DEPTH) return;
  let entries = [];
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const child = join(root, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walkFiles(child, depth + 1);
    } else if (entry.isFile()) {
      yield child;
    }
  }
}

/** @param {{ core?: any }} [options] */
export function createLocalTools({ core } = {}) {
  const logger = core?.logger;
  const guard = createPathGuard(core);
  const secretKeys = deriveSecretKeys(core?.settings);
  // data/uploads 里的附件是加密的；read_file/grep 读的时候透明解密。
  const decodeFile = (buffer) => (secretKeys.length ? openBufferWithKeys(buffer, secretKeys) : buffer);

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
        const target = guard.assertReadable(String(args?.path || ''));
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
      description:
        '读取一个文本文件。默认返回前 256KB；用 offset/limit 按行分页读大文件。'
        + '返回里的 next 是下一页的起始行号，读完成为 null。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '绝对路径' },
          offset: { type: 'number', description: '从第几行开始（1 起，默认 1）' },
          limit: { type: 'number', description: `最多读多少行（默认 ${MAX_READ_LINES}，最大 ${MAX_READ_LINES}）` },
        },
        required: ['path'],
        additionalProperties: false,
      },
      async run(args) {
        const target = guard.assertReadable(String(args?.path || ''));
        if (!existsSync(target)) throw new N0tsError(`文件不存在：${target}`, { code: 'tool_not_found', status: 404 });
        const { info, buffer } = readPrefix(target);
        const plain = decodeFile(buffer);
        assertText(plain, target);
        const text = plain.toString('utf8');
        const lines = text.split('\n');
        const totalLines = lines.length;
        const offset = Math.min(Math.max(1, Number(args?.offset) || 1), totalLines || 1);
        const limit = Math.min(MAX_READ_LINES, Math.max(1, Number(args?.limit) || MAX_READ_LINES));
        const start = offset - 1;
        const end = Math.min(totalLines, start + limit);
        const page = lines.slice(start, end).join('\n');
        logger?.debug?.('tool.read_file', { path: target, bytes: buffer.length, offset, end });
        return {
          path: target,
          display: displayPath(target),
          bytes: plain.length,
          totalLines,
          offset,
          endLine: end,
          next: end < totalLines ? end + 1 : null,
          truncated: plain.length > MAX_READ_BYTES || end < totalLines,
          text: page,
        };
      },
    },

    write_file: {
      description:
        '写入一个文本文件（覆盖已有内容）。新建文件或整体重写时用；'
        + '只改几行请用 edit_file，避免把整个文件重新生成一遍。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '绝对路径' },
          content: { type: 'string', description: '文件内容' },
        },
        required: ['path', 'content'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const target = guard.assertWritable(String(args?.path || ''));
        if (!target) throw new N0tsError('write_file 需要 path', { code: 'tool_bad_args', status: 400 });
        const content = String(args?.content ?? '');
        if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
          throw new N0tsError(`文件超过 ${Math.round(MAX_WRITE_BYTES / 1024)}KB，请分段写`, {
            code: 'tool_too_large',
            status: 400,
          });
        }
        const before = await core?.fileHistory?.snapshot?.(target).catch(() => null);
        const { mkdirSync } = await import('node:fs');
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content, 'utf8');
        const after = await core?.fileHistory?.snapshot?.(target).catch(() => null);
        const record = core?.fileHistory?.record?.({ path: target, before, after, tool: 'write_file', mode: 'write', context });
        return {
          path: target,
          bytes: Buffer.byteLength(content, 'utf8'),
          ...(record ? { historyId: record.id } : {}),
        };
      },
    },

    edit_file: {
      description:
        '精确修改已有文本文件：把 oldString 替换成 newString。'
        + '默认 oldString 必须在文件里只出现一次；要改多处时传 replaceAll=true。'
        + 'newString 必须和 oldString 不同。找不到时不要猜，先重新 read_file。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '绝对路径' },
          oldString: { type: 'string', description: '要替换的原文（必须与文件内容一致）' },
          newString: { type: 'string', description: '替换后的文本（必须与 oldString 不同）' },
          replaceAll: { type: 'boolean', description: '是否替换全部匹配，默认 false' },
        },
        required: ['path', 'oldString', 'newString'],
        additionalProperties: false,
      },
      async run(args, context = {}) {
        const target = guard.assertWritable(String(args?.path || ''));
        if (!existsSync(target)) throw new N0tsError(`文件不存在：${target}`, { code: 'tool_not_found', status: 404 });
        const oldString = String(args?.oldString ?? '');
        const newString = String(args?.newString ?? '');
        if (!oldString) throw new N0tsError('oldString 不能为空', { code: 'tool_bad_args', status: 400 });
        if (oldString === newString) throw new N0tsError('oldString 和 newString 相同，没有可改的内容', { code: 'tool_bad_args', status: 400 });

        const info = statSync(target);
        if (info.size > MAX_WRITE_BYTES) {
          throw new N0tsError(`文件超过 ${Math.round(MAX_WRITE_BYTES / 1024)}KB，请分段修改`, {
            code: 'tool_too_large',
            status: 400,
          });
        }
        const original = readFileSync(target, 'utf8');
        if (original.includes('\0')) throw new N0tsError('这是二进制文件，不能按文本编辑', { code: 'tool_binary', status: 400 });

        let source = original;
        let search = oldString;
        let replacement = newString;
        let count = countOccurrences(source, search);
        let normalizedEnding = '';
        if (count === 0 && source.includes('\r\n')) {
          // 模型给的旧文本通常是 LF；在 LF 视图里再匹配一次，写回时恢复 CRLF。
          source = source.replace(/\r\n/g, '\n');
          search = oldString.replace(/\r\n/g, '\n');
          replacement = newString.replace(/\r\n/g, '\n');
          count = countOccurrences(source, search);
          if (count > 0) normalizedEnding = '\r\n';
        } else if (count === 0 && oldString.includes('\r\n')) {
          // 反过来：文件是 LF，模型给了 CRLF。
          search = oldString.replace(/\r\n/g, '\n');
          replacement = newString.replace(/\r\n/g, '\n');
          count = countOccurrences(source, search);
        }
        if (count === 0) {
          throw new N0tsError(
            '文件里找不到 oldString。请重新 read_file 确认原文（包括缩进和换行），不要凭记忆改。',
            { code: 'edit_not_found', status: 400 },
          );
        }
        if (count > 1 && args?.replaceAll !== true) {
          throw new N0tsError(
            `oldString 在文件里出现 ${count} 次，无法确定改哪一处。请带上更多上下文，或传 replaceAll=true。`,
            { code: 'edit_ambiguous', status: 400 },
          );
        }

        const updated = args?.replaceAll === true
          ? source.split(search).join(replacement)
          : source.replace(search, () => replacement);
        const content = normalizedEnding ? updated.replace(/\n/g, normalizedEnding) : updated;
        const before = await core?.fileHistory?.snapshot?.(target).catch(() => null);
        writeFileSync(target, content, 'utf8');
        const after = await core?.fileHistory?.snapshot?.(target).catch(() => null);
        const record = core?.fileHistory?.record?.({ path: target, before, after, tool: 'edit_file', mode: 'edit', context });
        logger?.debug?.('tool.edit_file', { path: target, replacements: count });
        return {
          path: target,
          replacements: count,
          bytes: Buffer.byteLength(content, 'utf8'),
          message: `已替换 ${count} 处`,
          ...(record ? { historyId: record.id } : {}),
        };
      },
    },

    grep: {
      description:
        '按内容搜索文件：正则或字面文本，返回文件、行号和该行预览。'
        + '用 include 限定文件类型（例如 *.ts），用 path 限定目录。',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: '要搜索的正则或文本' },
          path: { type: 'string', description: '搜索目录或文件，默认当前工作目录' },
          include: { type: 'string', description: '只搜匹配这个 glob 的文件，例如 *.ts 或 src/**/*.ts' },
          literal: { type: 'boolean', description: '把 pattern 当普通文本，默认 false' },
          caseSensitive: { type: 'boolean', description: '是否区分大小写，默认 true' },
          limit: { type: 'number', description: `最多返回多少条，默认 100，最大 ${MAX_SEARCH_MATCHES}` },
        },
        required: ['pattern'],
        additionalProperties: false,
      },
      async run(args) {
        const pattern = String(args?.pattern || '');
        if (!pattern) throw new N0tsError('pattern 不能为空', { code: 'tool_bad_args', status: 400 });
        const root = guard.assertReadable(String(args?.path || process.cwd()));
        if (!existsSync(root)) throw new N0tsError(`路径不存在：${root}`, { code: 'tool_not_found', status: 404 });
        const limit = Math.min(MAX_SEARCH_MATCHES, Math.max(1, Number(args?.limit) || 100));
        const source = args?.literal ? pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pattern;
        let regex;
        try {
          regex = new RegExp(source, args?.caseSensitive === false ? 'i' : '');
        } catch (err) {
          throw new N0tsError(`正则写错了：${err.message}`, { code: 'tool_bad_regex', status: 400 });
        }
        const include = args?.include ? globToRegExp(args.include) : null;
        const rootStat = statSync(root);
        const files = rootStat.isFile() ? [root] : walkFiles(root);
        const matches = [];
        let searched = 0;
        let truncated = false;
        for (const file of files) {
          if (searched >= MAX_SEARCH_FILES) { truncated = true; break; }
          if (guard.isDenied(file)) continue;
          let info;
          try {
            info = statSync(file);
          } catch {
            continue;
          }
          if (!info.isFile() || info.size > MAX_SEARCH_FILE_BYTES) continue;
          const rel = relative(rootStat.isFile() ? resolve(root, '..') : root, file).replace(/\\/g, '/');
          if (include && !include.test(rel) && !include.test(basename(file))) continue;
          searched += 1;
          let text = '';
          try {
            const plain = decodeFile(readFileSync(file));
            if (plain.subarray(0, 8192).includes(0)) continue;
            text = plain.toString('utf8');
          } catch {
            continue;
          }
          const lines = text.split('\n');
          for (let index = 0; index < lines.length; index += 1) {
            if (!regex.test(lines[index])) continue;
            matches.push({ path: file, line: index + 1, text: lines[index].trim().slice(0, 300) });
            if (matches.length >= limit) { truncated = true; break; }
          }
          if (matches.length >= limit) break;
        }
        logger?.debug?.('tool.grep', { root, searched, matches: matches.length });
        return { root, searched, matches, truncated: truncated || matches.length >= limit };
      },
    },

    glob: {
      description: '按文件名模式找文件，例如 **/*.ts 或 src/**/*.tsx。返回绝对路径。',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'glob 模式，例如 **/*.ts' },
          path: { type: 'string', description: '搜索根目录，默认当前工作目录' },
          limit: { type: 'number', description: '最多返回多少个，默认 200' },
        },
        required: ['pattern'],
        additionalProperties: false,
      },
      async run(args) {
        const pattern = String(args?.pattern || '').trim();
        if (!pattern) throw new N0tsError('pattern 不能为空', { code: 'tool_bad_args', status: 400 });
        const root = guard.assertReadable(String(args?.path || process.cwd()));
        if (!existsSync(root)) throw new N0tsError(`路径不存在：${root}`, { code: 'tool_not_found', status: 404 });
        if (!statSync(root).isDirectory()) throw new N0tsError(`不是目录：${root}`, { code: 'tool_not_dir', status: 400 });
        const limit = Math.min(500, Math.max(1, Number(args?.limit) || 200));
        const regex = globToRegExp(pattern);
        const matchName = !pattern.includes('/') && !pattern.includes('\\');
        const files = [];
        for (const file of walkFiles(root)) {
          if (guard.isDenied(file)) continue;
          const rel = relative(root, file).replace(/\\/g, '/');
          if (!regex.test(rel) && !(matchName && regex.test(basename(file)))) continue;
          files.push({ path: file, relative: rel });
          if (files.length >= limit) break;
        }
        logger?.debug?.('tool.glob', { root, pattern, files: files.length });
        return { root, files, truncated: files.length >= limit };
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

export { assertReadable, assertWritable, globToRegExp };
