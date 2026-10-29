/**
 * 协调者视角的工具：把「在哪台设备上做」变成工具参数。
 *
 * 读操作直接执行；写文件和命令标记 approval，由对话层先向用户确认。
 * 设备端仍会再执行一次本地策略，黑名单不可绕过。
 */
import { N0tsError } from '../core/errors.js';
import { peerRequest } from './pairing.js';

async function deviceList(core) {
  const data = await core.cluster();
  return (data.devices || []).map((device) => ({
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

export function createAssistantTools({ core }) {
  const deviceParam = {
    type: 'string',
    description: '目标设备名称或 ID；auto 表示由你根据上下文选择（默认本机）',
  };

  return {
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
      description: '读取某台设备上的文本文件。',
      approval: false,
      parameters: {
        type: 'object',
        properties: { device: deviceParam, path: { type: 'string', description: '绝对路径' } },
        required: ['path'],
        additionalProperties: false,
      },
      async run(args) {
        const target = await resolveDevice(core, args?.device);
        return execOn(core, target, 'read_file', { path: args?.path });
      },
    },

    write_file: {
      description: '在某台设备上写入一个文本文件。需要用户批准。',
      approval: true,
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

    run: {
      description: '在某台设备上执行一条 shell 命令。需要用户批准。',
      approval: true,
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
      description: '用 Kimi 浏览器扩展在某台设备上打开网址。需要用户批准；扩展未连接时不要改用 shell 启动浏览器，提示用户到设置页安装。',
      approval: true,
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
      description: '点击当前浏览器页面里的元素，selector 用 snapshot 返回的 @e 引用或 CSS 选择器。需要用户批准。',
      approval: true,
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
        return execOn(core, target, 'browser', {
          action: 'click',
          args: { selector: args?.selector },
        }, Boolean(context.approved));
      },
    },

    browser_fill: {
      description: '填写当前浏览器页面的输入框/可编辑区域。需要用户批准。',
      approval: true,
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
      description: '把一台设备上的文件复制到另一台设备。需要用户批准。',
      approval: true,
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
        const file = await execOn(core, source, 'read_file', { path: args?.path });
        if (file.truncated) throw new N0tsError('源文件超过 128KB，暂不支持复制', { code: 'file_too_large', status: 400 });
        const written = await execOn(
          core,
          target,
          'write_file',
          { path: args?.dest, content: file.text },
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
  };
}
