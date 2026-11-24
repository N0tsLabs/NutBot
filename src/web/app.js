/* 坚果助手 · 桌面控制台（零框架，纯 DOM） */

const STATUS_LABEL = {
  queued: '排队中',
  awaiting_approval: '待批准',
  running: '执行中',
  succeeded: '成功',
  failed: '失败',
  canceled: '已取消',
  timeout: '超时',
  rejected: '已拦截',
};
const TERMINAL = ['succeeded', 'failed', 'canceled', 'timeout', 'rejected'];
const ROUTES = [
  ['assistant', '助手'],
  ['channels', '渠道'],
  ['devices', '设备'],
  ['tasks', '执行记录'],
  ['memory', '记忆'],
  ['models', '模型'],
  ['automation', '自动化'],
  ['settings', '设置'],
];

const PAGE_META = {
  assistant: ['助手', '和它说一句话，它自己决定做什么'],
  channels: ['渠道', '把助手接进 QQ、飞书、企业微信、Telegram'],
  devices: ['设备', '配对后，这些电脑共用同一个助手'],
  tasks: ['执行记录', '对话里产生的工具调用与任务'],
  memory: ['记忆', '它记住的关于你的事，所有设备同步'],
  models: ['模型', '选择供应商、填入 Key，或完全自定义'],
  automation: ['自动化', '定时任务、技能与 MCP 配置'],
  settings: ['设置', '人格、执行策略与 agent 模板'],
};

const PROFILE_QUESTIONS = {
  work: '你的工作是什么？',
  interests: '你的兴趣是什么？',
  hobbies: '你的爱好是什么？',
  goals: '你最近的目标是什么？',
  city: '你住在哪个城市？',
  preferences: '你希望我怎样回答、怎样做事？',
  routines: '你的作息是怎样的？',
  important_people: '有哪些重要的人？',
};

const PROFILE_PLACEHOLDERS = {
  work: '产品经理',
  interests: '写代码、骑行',
  hobbies: '摄影、做饭',
  goals: '今年把产品做上线',
  city: '北京',
  preferences: '回答简洁一点，先给结论',
  routines: '12 点睡、7 点起',
  important_people: '妈妈、阿杰',
};

const PROFILE_FIELDS = {
  work: '工作',
  interests: '兴趣',
  hobbies: '爱好',
  goals: '目标',
  city: '城市',
  preferences: '偏好',
  routines: '作息',
  important_people: '重要的人',
};

/** 工具的中文名：界面里不直接暴露内部工具名。 */
const TOOL_LABELS = {
  list_devices: '查看设备',
  update_persona: '更新人格',
  list_dir: '列出目录',
  read_file: '读取文件',
  write_file: '写入文件',
  run: '执行命令',
  copy_file: '跨设备复制',
  read_base64: '读取文件（二进制）',
  write_base64: '写入文件（二进制）',
  browser_navigate: '打开网页',
  browser_snapshot: '读取页面',
  browser_click: '点击元素',
  browser_fill: '填写表单',
  browser_screenshot: '页面截图',
  browser_close: '关闭浏览器',
  manage_skills: '管理技能',
  manage_schedule: '管理定时任务',
  manage_mcp: '管理 MCP',
  phone_status: '查看手机',
  phone_tree: '读取手机界面',
  phone_screenshot: '手机截图',
  phone_tap: '点击手机',
  phone_type: '手机输入',
  phone_swipe: '滑动手机',
  phone_key: '按手机按键',
  phone_open_app: '打开手机 App',
  phone_current: '看前台 App',
  send_photo: '发送图片',
  screenshot_computer: '电脑截图',
  spawn_task: '开新任务',
  list_tasks: '查看任务',
  read_task: '查看任务详情',
  message_task: '给任务发消息',
  cancel_task: '取消任务',
  finish_task: '结束任务',
  update_goal: '更新目标',
  present_plan: '给出计划',
};

const TOOL_ICONS = {
  list_devices: '🖥',
  update_persona: '🪪',
  list_dir: '📁',
  read_file: '📄',
  write_file: '💾',
  run: '⌘',
  copy_file: '📦',
  browser_navigate: '🌐',
  browser_snapshot: '📸',
  browser_click: '👆',
  browser_fill: '⌨️',
  browser_screenshot: '🖼',
  browser_close: '🚪',
  manage_skills: '🧩',
  manage_schedule: '⏰',
  manage_mcp: '🔌',
  phone_status: '📱',
  phone_tree: '📱',
  phone_screenshot: '📸',
  phone_tap: '👆',
  phone_type: '⌨️',
  phone_swipe: '👋',
  phone_key: '🔘',
  phone_open_app: '📲',
  phone_current: '📱',
  send_photo: '🖼',
  screenshot_computer: '🖥',
  spawn_task: '🧵',
  list_tasks: '🗂',
  read_task: '📄',
  message_task: '✉️',
  cancel_task: '⛔',
  finish_task: '✅',
  update_goal: '🎯',
  present_plan: '📋',
};

/** 当前正在做什么：只显示一句，不堆工具卡。 */
const TOOL_ACTIVITY = {
  browser_navigate: '正在打开网页',
  browser_snapshot: '正在查看网页',
  browser_click: '正在点击元素',
  browser_fill: '正在填写表单',
  browser_screenshot: '正在截图',
  browser_close: '正在关闭浏览器',
  read_file: '正在读取文件',
  write_file: '正在写入文件',
  list_dir: '正在查看目录',
  run: '正在执行命令',
  copy_file: '正在传输文件',
  list_devices: '正在查看设备',
  update_persona: '正在更新记忆',
  manage_schedule: '正在设置定时任务',
  manage_skills: '正在配置技能',
  manage_mcp: '正在配置 MCP',
  phone_status: '正在查看手机状态',
  phone_tree: '正在读取手机界面',
  phone_screenshot: '正在截图',
  phone_tap: '正在点击手机',
  phone_type: '正在输入',
  phone_swipe: '正在滑动手机',
  phone_key: '正在按手机按键',
  phone_open_app: '正在打开手机 App',
  phone_current: '正在看手机前台',
  send_photo: '正在发送图片',
  screenshot_computer: '正在截电脑屏幕',
};

function toolActivity(name) {
  if (!name) return '正在处理';
  if (TOOL_ACTIVITY[name]) return TOOL_ACTIVITY[name];
  if (name.startsWith('mcp_')) return '正在调用 MCP 工具';
  return '正在处理';
}

function toolLabel(name) {
  if (!name) return '工具';
  if (TOOL_LABELS[name]) return TOOL_LABELS[name];
  if (name.startsWith('mcp_')) return `MCP · ${name.replace(/^mcp_[^_]+_/, '').replace(/_/g, ' ')}`;
  return name;
}

/** 统一的下拉/展开箭头（用 SVG，避免字符基线导致的不居中）。 */
function chevronSvg(className) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M4 6.5l4 4 4-4');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.6');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function toolIcon(name) {
  if (TOOL_ICONS[name]) return TOOL_ICONS[name];
  if (name?.startsWith('mcp_')) return '🔌';
  return '🛠';
}

/** 摘要行：让没展开时也能看出这次工具做了什么。 */
function toolDigest(name, args) {
  if (!args || typeof args !== 'object') return '';
  // 手机相关：把坐标/文字/包名这类关键参数挑出来，别显示一整坨 JSON
  if (name === 'phone_tap') return args.text ? `点击「${String(args.text).slice(0, 24)}」` : `点击 (${args.x ?? 0}, ${args.y ?? 0})`;
  if (name === 'phone_type') return `输入「${String(args.text || '').slice(0, 30)}」${args.submit ? ' 并提交' : ''}`;
  if (name === 'phone_swipe') return `${args.fromX ?? 0},${args.fromY ?? 0} → ${args.toX ?? 0},${args.toY ?? 0}`;
  if (name === 'phone_key') return `按键 ${args.key || ''}`;
  if (name === 'phone_open_app') return `打开 ${String(args.app || '').slice(0, 30)}`;
  if (name === 'phone_tree') return args.maxNodes ? `最多 ${args.maxNodes} 个节点` : '';
  if (name === 'send_photo') return String(args.path || '').split(/[\\/]/).pop() || '';
  if (args.command) return String(args.command).replace(/\s+/g, ' ').slice(0, 90);
  if (args.path && args.dest) return `${args.path} → ${args.dest}`;
  if (args.path) return String(args.path).slice(0, 90);
  if (args.url) return String(args.url).slice(0, 90);
  if (args.query) return String(args.query).slice(0, 90);
  if (name === 'update_persona') {
    const changed = Object.entries(args)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => `${key}=${String(value).slice(0, 24)}`);
    return changed.join(' · ');
  }
  if (args.action) return `${args.action}${args.name ? ` · ${args.name}` : ''}`;
  if (args.name) return String(args.name).slice(0, 90);
  const text = JSON.stringify(args);
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}

/** 展开后的详细信息：参数 + 这次实际做了什么、结果是什么。 */
function toolDetailSections(message) {
  const args = message.args || {};
  const result = message.result || {};
  const sections = [{ label: '调用参数', content: JSON.stringify(args, null, 2) }];
  const clamp = (value, max = 2000) => {
    const text = String(value ?? '');
    return text.length > max ? `${text.slice(0, max)}\n…（已截断）` : text;
  };

  if (!message.ok) {
    sections.push({ label: '失败原因', content: clamp(result.error || '执行失败') });
    return sections;
  }

  switch (message.tool) {
    case 'run': {
      const lines = [`命令：${args.command || ''}`, `退出码：${result.code ?? '-'}`];
      if (result.stdout) lines.push('', '输出：', clamp(result.stdout));
      if (result.stderr) lines.push('', '错误输出：', clamp(result.stderr));
      sections.push({ label: '执行结果', content: lines.join('\n') });
      break;
    }
    case 'read_file':
      sections.push({ label: '读取结果', content: `路径：${args.path}\n大小：${fmtBytes(result.bytes)}\n\n${clamp(result.text)}` });
      break;
    case 'write_file':
      sections.push({ label: '写入结果', content: `路径：${args.path}\n写入：${fmtBytes(result.bytes)}` });
      break;
    case 'copy_file':
      sections.push({ label: '复制结果', content: `${result.from} → ${result.to}\n${args.path} → ${args.dest}\n大小：${fmtBytes(result.bytes)}` });
      break;
    case 'list_dir': {
      const entries = Array.isArray(result.entries) ? result.entries : [];
      sections.push({
        label: `目录内容（${entries.length} 项）`,
        content: entries.slice(0, 100).map((entry) => `${entry.type === 'dir' ? '📁' : '📄'} ${entry.name}${entry.type === 'dir' ? '/' : `  ${fmtBytes(entry.size)}`}`).join('\n') || '（空目录）',
      });
      break;
    }
    case 'list_devices': {
      const devices = Array.isArray(result.devices) ? result.devices : [];
      sections.push({ label: '设备列表', content: devices.map((d) => `${d.name}${d.self ? '（本机）' : ''}  ${d.online === false ? '离线' : '在线'}  ${d.endpoint || ''}`).join('\n') });
      break;
    }
    case 'update_persona': {
      const changed = Object.entries(args).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => `${key}：${String(value).slice(0, 120)}`);
      sections.push({ label: '更新内容', content: changed.join('\n') || '（没有字段变化）' });
      break;
    }
    default:
      if (result.text) sections.push({ label: '结果', content: clamp(result.text) });
      else sections.push({ label: '结果', content: clamp(JSON.stringify(result, null, 2)) });
  }
  return sections;
}

const state = {
  token: localStorage.getItem('n0ts.token') || '',
  route: 'assistant',
  bootstrap: null,
  devices: [],
  tasks: [],
  skills: [],
  joinRequests: [],
  tasksLoading: false,
  memoryQuery: '',
  modelQuery: '',
  automationTab: 'schedules',
  openTask: null,
  es: null,
  modal: null,
  chat: {
    messages: [],
    sessionId: 'main',
    sessions: { main: null, tasks: [] },
    pending: false,
    runId: null,
    loaded: false,
    approvals: [],
    activity: '',
    streaming: '',
    pendingImages: [],
    pendingFiles: [],
    approvalMode: localStorage.getItem('n0ts.approvalMode') || 'ask',
    planMode: false,
    goal: null,
    lastRun: null,
    quickModels: null,
    hasMore: false,
    outboxCount: 0,
  },
  voice: { ptt: false, hotkey: 'Ctrl+Shift+Space' },
  update: { status: 'idle' },
};

const $ = (selector, root = document) => root.querySelector(selector);
const view = () => $('#view');

/* --------------------------------- 主题 --------------------------------- */

const THEME_KEY = 'n0ts.theme';

function applyTheme(theme, persist = true) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'light' ? '#f5f5f7' : '#000000');
  const icon = $('#theme-icon');
  const label = $('#theme-label');
  if (icon) icon.textContent = next === 'light' ? '☀' : '☾';
  if (label) label.textContent = next === 'light' ? '浅色' : '深色';
  if (persist) localStorage.setItem(THEME_KEY, next);
}

function toggleTheme() {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
}

applyTheme(localStorage.getItem(THEME_KEY) || 'dark', false);
$('#theme-toggle')?.addEventListener('click', toggleTheme);

/* --------------------------------- DOM --------------------------------- */

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'value') node.value = value;
    else if (key === 'checked') node.checked = Boolean(value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value);
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === '') continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/**
 * 下拉选择器：不用原生 <select>，避免系统菜单和整体风格割裂。
 * 返回 { el, value, set, setOptions }，弹层向上展开（输入框在底部）。
 */
function menuSelect({ id = '', title = '', value = '', options = [], onChange = null, className = '', align = 'left' }) {
  const label = h('span', { class: 'menu-select-label' });
  const caret = h('span', { class: 'menu-select-caret', 'aria-hidden': 'true' });
  const button = h('button', { type: 'button', id, class: 'menu-select-button', title, 'aria-haspopup': 'listbox' }, label, caret);
  const popup = h('div', { class: 'menu-select-popup hidden', role: 'listbox' });
  const root = h('div', { class: `menu-select${align === 'right' ? ' align-right' : ''} ${className}` }, button, popup);
  let current = value;
  let items = options;
  let onDoc = null;

  const close = () => {
    popup.classList.add('hidden');
    root.classList.remove('open');
    if (onDoc) {
      document.removeEventListener('pointerdown', onDoc, true);
      onDoc = null;
    }
  };
  const render = () => {
    const found = items.find((item) => item.value === current);
    label.textContent = found?.label || items[0]?.label || '选择';
    button.disabled = !items.length;
    popup.replaceChildren(...items.map((item) => h('button', {
      type: 'button',
      role: 'option',
      class: `menu-item${item.value === current ? ' active' : ''}`,
      'aria-selected': String(item.value === current),
      onclick: () => {
        if (item.value !== current) {
          current = item.value;
          render();
          onChange?.(current);
        }
        close();
      },
    }, item.label)));
  };

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!popup.classList.contains('hidden')) return close();
    root.classList.add('open');
    popup.classList.remove('hidden');
    onDoc = (pointer) => {
      if (!root.contains(pointer.target)) close();
    };
    document.addEventListener('pointerdown', onDoc, true);
  });
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
  render();

  return {
    el: root,
    get value() {
      return current;
    },
    set(next) {
      current = next;
      render();
    },
    setOptions(next) {
      items = next;
      render();
    },
  };
}

/**
 * 输入框左边的「＋」：把附件、目标、计划、语音都收进来，输入框只留常用的。
 * items: [{ icon, label, hint, onSelect }]
 */
function actionMenu({ id = '', icon = '＋', title = '' } = {}, items = []) {
  const button = h('button', { type: 'button', id, class: 'action-plus', title, 'aria-haspopup': 'menu' }, icon);
  const popup = h('div', { class: 'action-menu hidden', role: 'menu' });
  const root = h('div', { class: 'action-menu-root' }, button, popup);
  let onDoc = null;
  const close = () => {
    popup.classList.add('hidden');
    root.classList.remove('open');
    if (onDoc) {
      document.removeEventListener('pointerdown', onDoc, true);
      onDoc = null;
    }
  };
  const open = () => {
    root.classList.add('open');
    popup.classList.remove('hidden');
    onDoc = (pointer) => {
      if (!root.contains(pointer.target)) close();
    };
    document.addEventListener('pointerdown', onDoc, true);
  };
  const build = (list) => {
    popup.replaceChildren(...list.map((item) => h('button', {
      type: 'button',
      class: 'action-item',
      role: 'menuitem',
      onclick: () => {
        close();
        item.onSelect?.();
      },
    },
    h('span', { class: 'action-icon' }, item.icon || ''),
    h('span', { class: 'action-label' }, item.label),
    item.hint ? h('span', { class: 'action-hint' }, item.hint) : null,
    )));
  };
  build(items);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (popup.classList.contains('hidden')) open();
    else close();
  });
  return {
    el: root,
    close,
    setItems(list) { build(list); },
  };
}

/**
 * 斜杠命令面板：输入 / 时弹出，上下键选择、回车执行。
 * commands: [{ name, hint, run }]
 */
function commandPalette(input, commands) {
  const popup = h('div', { class: 'slash-menu hidden' });
  const root = h('div', { class: 'slash-root' }, popup);
  let filtered = [];
  let index = 0;

  const render = () => {
    popup.replaceChildren(...filtered.map((command, i) => h('button', {
      type: 'button',
      class: `slash-item${i === index ? ' active' : ''}`,
      onmousedown: (event) => {
        event.preventDefault();
        execute(command);
      },
    },
    h('span', { class: 'slash-name' }, `/${command.name}`),
    h('span', { class: 'slash-hint' }, command.hint || ''),
    )));
    popup.classList.toggle('hidden', !filtered.length);
  };

  const sync = () => {
    const value = input.value;
    if (!value.startsWith('/')) {
      filtered = [];
      index = 0;
      render();
      return;
    }
    const query = value.slice(1).trim().toLowerCase();
    if (/\s/.test(query)) {
      filtered = [];
      render();
      return;
    }
    filtered = commands.filter((command) => command.name.toLowerCase().startsWith(query));
    index = Math.min(index, Math.max(0, filtered.length - 1));
    render();
  };

  const execute = (command) => {
    input.value = '';
    filtered = [];
    render();
    command.run();
  };

  input.addEventListener('input', sync);
  input.addEventListener('keydown', (event) => {
    if (!filtered.length) {
      if (event.key === 'Enter' && !event.shiftKey && input.value.startsWith('/')) {
        const name = input.value.slice(1).trim().toLowerCase();
        const hit = commands.find((command) => command.name === name);
        if (hit) {
          event.preventDefault();
          execute(hit);
        }
      }
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      index = (index + 1) % filtered.length;
      render();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      index = (index - 1 + filtered.length) % filtered.length;
      render();
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      execute(filtered[index]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      filtered = [];
      render();
    }
  });
  return { el: root, refresh: sync };
}

function badge(status) {
  return h('span', { class: `badge ${status}` }, STATUS_LABEL[status] || status);}

function fmtTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function fmtDuration(start, end) {
  const from = Date.parse(start);
  const to = end ? Date.parse(end) : Date.now();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return '—';
  const elapsed = to - from;
  if (elapsed < 1000) return '<1 秒';
  const total = Math.round(elapsed / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours} 小时 ${minutes} 分 ${seconds} 秒`;
  if (minutes > 0) return `${minutes} 分 ${seconds} 秒`;
  return `${seconds} 秒`;
}

function fmtClock(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('zh-CN', { hour12: false });
}

function truncate(text, max) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 记忆条目可能是旧格式字符串，也可能是结构化事实对象。 */
function memoryEntryText(value) {
  if (value && typeof value === 'object' && typeof value.text === 'string') {
    return value.validTo ? `${value.text}（已归档）` : value.text;
  }
  return stringify(value);
}

function toast(message, bad = false) {
  const node = $('#toast');
  node.textContent = message;
  node.className = `toast show${bad ? ' bad' : ''}`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { node.className = 'toast'; }, 2800);
}

/* --------------------------------- API --------------------------------- */

async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    headers: {
      ...(state.token ? { authorization: `Bearer ${state.token}` } : {}),
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (response.status === 401) {
    if (state.route !== 'login') showLogin();
    throw new Error('访问令牌无效');
  }
  if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
  return data;
}

async function apiPublic(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    headers: options.body ? { 'content-type': 'application/json' } : {},
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
  return data;
}

/* --------------------------------- 启动 --------------------------------- */

async function boot() {
  try {
    state.bootstrap = await apiPublic('/api/bootstrap');
  } catch (err) {
    $('#boot').innerHTML = `<p>无法连接本机内核：${String(err.message)}</p>`;
    return;
  }

  // 手机访问：桌面端给出 /#t=<token> 的链接，扫开就自动登录；用完把 token 从地址栏抹掉。
  const hashToken = new URLSearchParams(location.hash.replace(/^#/, '')).get('t');
  if (hashToken) {
    state.token = hashToken;
    if (!window.n0tsDesktop) localStorage.setItem('n0ts.token', hashToken);
    history.replaceState(null, '', `${location.pathname}${location.search}`);
  }

  if (!window.n0tsDesktop?.token && !state.token) {
    state.token = localStorage.getItem('n0ts.token') || '';
  }
  if (window.n0tsDesktop?.token) state.token = window.n0tsDesktop.token;

  if (!state.bootstrap.initialized) {
    showWizard();
    return;
  }
  if (!state.token) {
    showLogin();
    return;
  }
  try {
    await api('/api/login', { method: 'POST', body: { token: state.token } });
  } catch {
    showLogin();
    return;
  }
  showApp();
  await refreshAll();
  window.n0tsDesktop?.onUpdateStatus?.((status) => {
    state.update = status || state.update;
    if (status?.status === 'available' && !state.updateNotified) {
      state.updateNotified = true;
      toast(`发现新版本 v${status.latestVersion}`);
    }
    if (status?.status === 'downloaded') toast('更新已下载，重启后安装');
    renderUpdateBox();
  });
  api('/api/voice/status')
    .then((voice) => {
      if (voice?.hotkey) state.voice.hotkey = voice.hotkey;
    })
    .catch(() => {});
  connectEvents();
  navigate(location.hash.slice(1) || 'assistant');
}

function storeToken(token) {
  state.token = token;
  if (!window.n0tsDesktop) localStorage.setItem('n0ts.token', token);
}

function showWizard(mode = null) {
  $('#boot').classList.add('hidden');
  $('#login').classList.add('hidden');
  $('#app').classList.add('hidden');
  $('#wizard').classList.remove('hidden');
  if (!wizard.mode || mode) {
    wizard.mode = mode || null;
    wizard.step = 0;
  }
  renderWizard();
}

function showLogin() {
  $('#boot').classList.add('hidden');
  $('#wizard').classList.add('hidden');
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  setTimeout(() => $('#token-input')?.focus(), 40);
}

function showApp() {
  $('#boot').classList.add('hidden');
  $('#wizard').classList.add('hidden');
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
}

async function refreshAll() {
  await Promise.allSettled([refreshDevices(), refreshTasks(), refreshSkills(), refreshOnlineDevices(), refreshOutbox(), refreshJoinRequests()]);
  renderChrome();
  clearInterval(state.onlineTimer);
  state.onlineTimer = setInterval(refreshOnlineDevices, 20_000);
  clearInterval(state.outboxTimer);
  state.outboxTimer = setInterval(refreshOutbox, 15_000);
}

/** 附近设备发来的「请求加入」，等本机用户允许。 */
async function refreshJoinRequests() {
  try {
    const data = await api('/api/join-requests');
    state.joinRequests = data.requests || [];
  } catch {
    /* 旧版本/客户端模式没有这个接口 */
  }
}

/** 客户端模式下，服务器离线时排队的消息数。 */
async function refreshOutbox() {
  if (state.bootstrap?.mode !== 'client') return;
  try {
    const data = await api('/api/chat/outbox');
    state.chat.outboxCount = data.count || 0;
    updateChatChrome();
  } catch {
    /* 网络不好时保留上一次的数字 */
  }
}

async function refreshDevices() {
  try {
    const { devices } = await api('/api/devices');
    state.devices = devices;
  } catch (err) {
    /* 离线时保留旧数据 */
  }
}

async function refreshTasks() {
  if (state.tasksLoading) return;
  state.tasksLoading = true;
  try {
    const data = await api(`/api/tasks?limit=40${state.taskStatusFilter ? `&status=${state.taskStatusFilter}` : ''}`);
    state.tasks = data.tasks;
    if (data.devices) state.devices = data.devices;
  } catch {
    /* ignore */
  } finally {
    state.tasksLoading = false;
  }
}

async function refreshSkills() {
  try {
    const { skills } = await api('/api/skills');
    state.skills = skills;
  } catch {
    /* ignore */
  }
}

/** 左下角「在线设备」：本机 + 已配对电脑 + 已绑定手机。 */
function renderOnlineDevices() {
  const box = $('#online-list');
  if (!box) return;
  const self = state.bootstrap?.device;
  const peers = (state.devices || []).filter((device) => !device.self);
  const phones = state.phones || [];
  const items = [
    self ? { kind: 'self', name: self.name, online: true, meta: '本机' } : null,
    ...peers.map((device) => ({
      kind: 'peer',
      name: device.name,
      online: Boolean(device.online),
      meta: device.role === 'server' ? '服务器' : '电脑',
    })),
    ...phones.map((phone) => ({
      kind: 'phone',
      name: phone.name || '手机',
      online: Boolean(phone.online),
      meta: phone.model || '安卓',
    })),
  ].filter(Boolean);

  box.replaceChildren(...items.map((item) => h('div', { class: `online-item${item.online ? '' : ' off'}` },
    h('span', { class: `dot ${item.kind === 'self' ? 'self' : item.online ? 'on' : 'off'}` }),
    h('span', { class: 'online-name' }, item.name),
    h('span', { class: 'online-meta' }, item.meta),
  )));
}

/** 拉一次在线设备（电脑 + 手机），给左下角用。 */
async function refreshOnlineDevices() {
  try {
    const [devices, phones] = await Promise.all([
      api('/api/devices').catch(() => ({ devices: [] })),
      api('/api/phone/status').catch(() => ({ phones: [] })),
    ]);
    state.devices = devices.devices || state.devices;
    state.phones = phones.phones || [];
  } catch {
    /* 离线时保留上一次结果 */
  }
  renderOnlineDevices();
}

function renderChrome() {
  const harness = state.bootstrap?.harness;
  // 产品名固定「坚果助手」；助手自己的名字（人格）放在副标题里，避免混淆。
  // 左上角显示助理自己的名字（可自定义），产品名不进副标题。
  const assistantName = harness?.name || harness?.persona?.name || '坚果';
  $('#brand-name').textContent = assistantName;
  $('#brand-sub').textContent = state.bootstrap?.device?.name || '本机';
  document.title = `${assistantName} · NutBot`;
  // 左下角：只显示「在线设备」，本机也在其中，不再单独堆地址。
  renderOnlineDevices();
  const [title, subtitle] = PAGE_META[state.route] || PAGE_META.assistant;
  $('#page-title').textContent = title;
  $('#page-sub').textContent = subtitle;
  // 助手页不需要顶栏（左上角已经有软件信息），把空间还给对话。
  document.body.dataset.route = state.route;
  for (const button of document.querySelectorAll('#nav button')) {
    button.classList.toggle('active', button.dataset.route === state.route);
  }
  if (state.route !== 'assistant') document.getElementById('approval-layer')?.classList.add('hidden');
}

/* ------------------------------- 事件总线 ------------------------------- */

function connectEvents() {
  state.es?.close();
  const source = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
  state.es = source;
  source.addEventListener('hello', () => setConn(true, '实时同步'));
  source.addEventListener('task.updated', (event) => {
    const task = JSON.parse(event.data);
    if (state.openTask?.id === task.id) updateOpenTaskStatus(task);
    if (state.route === 'assistant') scheduleTaskRefresh();
  });
  source.addEventListener('task.output', (event) => {
    const payload = JSON.parse(event.data);
    if (state.openTask?.id === payload.taskId && !state.openTask.remote) appendOutput(payload.text);
  });
  source.addEventListener('device.updated', () => {
    refreshDevices().then(() => { if (['devices', 'assistant'].includes(state.route)) render({ silent: true }); renderChrome(); });
  });
  source.addEventListener('state.updated', () => {
    if (['memory', 'automation', 'settings'].includes(state.route)) render({ silent: true });
  });
  source.addEventListener('schedule.updated', () => {
    if (state.route === 'automation') render({ silent: true });
  });
  source.addEventListener('join.request', () => {
    refreshJoinRequests().then(() => {
      if (state.route === 'devices') render({ silent: true });
      toast('有设备请求加入，去「设备」页确认');
    }).catch(() => {});
  });
  source.addEventListener('chat.event', (event) => {
    const payload = JSON.parse(event.data);
    const sid = payload.sessionId || 'main';
    const current = state.chat.sessionId || 'main';
    // 会话列表任何时候都更新（别的会话完成要能看见）。
    if (['session.created', 'session.updated', 'run.end', 'message'].includes(payload.type)) {
      scheduleSessionRefresh();
    }
    if (sid !== current) return;
    if (payload.type === 'delta') {
      state.chat.streaming += payload.text || '';
      state.chat.pending = true;
      updateStreamingBubble();
      updateChatChrome();
      return;
    }
    if (payload.type === 'tool.start') {
      state.chat.activity = toolActivity(payload.name, payload.args);
      state.chat.pending = true;
      renderChatList();
      updateChatChrome();
      return;
    }
    if (payload.type === 'approval') {
      state.chat.activity = '';
      state.chat.approvals.push({ id: payload.id, tool: payload.tool, args: payload.args });
      renderChatList();
    }
    if (payload.type === 'approval.resolved') {
      state.chat.approvals = state.chat.approvals.filter((approval) => approval.id !== payload.id);
      renderChatList();
    }
    if (payload.type === 'message' && payload.message?.role === 'assistant') {
      state.chat.streaming = '';
      state.chat.activity = '';
      document.querySelector('.chat-bubble.streaming')?.closest('.chat-msg')?.remove();
      document.querySelector('.chat-bubble.typing')?.closest('.chat-msg')?.remove();
      // 只把新消息追加到列表尾部，不整屏重建（重建就是之前「闪屏」的来源）。
      const incoming = payload.message;
      const list = $('#chat-list');
      if (list && !incoming.internal && !state.chat.messages.some((item) => item.id === incoming.id)) {
        state.chat.messages.push(incoming);
        list.append(chatMessageNode(incoming));
        list.scrollTop = list.scrollHeight;
      }
      updateChatMeta();
    }
    if (payload.type === 'message.updated') {
      state.chat.streaming = '';
      state.chat.activity = '';
    }
    if (payload.type === 'run.end') {
      state.chat.pending = false;
      state.chat.runId = null;
      state.chat.approvals = [];
      state.chat.streaming = '';
      state.chat.activity = '';
      state.chat.lastRun = payload;
      updateChatChrome();
      updateChatMeta();
    }
    if (['message', 'message.updated', 'tool', 'run.end'].includes(payload.type)) scheduleChatRefresh();
  });
  source.onerror = () => setConn(false, '重连中');
}

let sessionRefreshTimer = null;
function scheduleSessionRefresh() {
  clearTimeout(sessionRefreshTimer);
  sessionRefreshTimer = setTimeout(() => { void refreshSessions(); }, 260);
}

let taskRefreshTimer = null;
function scheduleTaskRefresh() {
  clearTimeout(taskRefreshTimer);
  taskRefreshTimer = setTimeout(() => refreshTasks().then(() => render({ silent: true })), 300);
}

function setConn(online, text) {
  const node = $('#conn');
  node.className = `conn ${online ? 'on' : 'off'}`;
  node.querySelector('span').textContent = text;
}

/* --------------------------------- 路由 --------------------------------- */

function navigate(route, options = {}) {
  if (!ROUTES.some(([id]) => id === route)) route = 'assistant';
  state.route = route;
  if (options.push !== false) location.hash = route;
  renderChrome();
  render();
}

async function render(options = {}) {
  const container = view();
  container.classList.toggle('chat-view', state.route === 'assistant');
  const activeId = document.activeElement?.id || '';
  const selection = document.activeElement?.selectionStart ?? null;
  if (!options.silent) container.replaceChildren(h('div', { class: 'empty' }, '加载中…'));
  try {
    const node = await views[state.route]();
    const scroll = container.scrollTop;
    container.replaceChildren(node);
    if (options.silent) container.scrollTop = scroll;
    if (activeId) {
      const element = document.getElementById(activeId);
      if (element) {
        element.focus();
        if (selection !== null && typeof element.setSelectionRange === 'function') element.setSelectionRange(selection, selection);
      }
    }
  } catch (err) {
    container.replaceChildren(h('div', { class: 'empty' }, h('span', { class: 'big' }, '⚠️'), `加载失败：${err.message}`));
  }
}

/* --------------------------------- 视图 --------------------------------- */

/* -------------------------------- 对话 -------------------------------- */

let chatRefreshTimer = null;

function scheduleChatRefresh() {
  clearTimeout(chatRefreshTimer);
  chatRefreshTimer = setTimeout(() => {
    if (state.route === 'assistant') refreshChat().catch(() => {});
  }, 150);
}

function fmtBytes(bytes) {
  const size = Number(bytes) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function inlineText(text) {
  const fragment = document.createDocumentFragment();
  const pattern = /(\*\*[^*]+\*\*|`[^`\n]+`)/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(text))) {
    if (match.index > last) fragment.append(document.createTextNode(text.slice(last, match.index)));
    const token = match[0];
    if (token.startsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = token.slice(2, -2);
      fragment.append(strong);
    } else {
      const code = document.createElement('code');
      code.textContent = token.slice(1, -1);
      fragment.append(code);
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) fragment.append(document.createTextNode(text.slice(last)));
  return fragment;
}

function richText(text) {
  const fragment = document.createDocumentFragment();
  const parts = String(text || '').split('```');
  parts.forEach((part, index) => {
    if (index % 2 === 1) {
      const pre = document.createElement('pre');
      pre.className = 'md-code';
      const code = document.createElement('code');
      code.textContent = part.replace(/^[a-zA-Z0-9_-]+\n/, '').replace(/\n$/, '');
      pre.append(code);
      fragment.append(pre);
      return;
    }
    for (const line of part.split('\n')) {
      if (!line.trim()) {
        fragment.append(document.createElement('br'));
        continue;
      }
      const bullet = line.match(/^\s*[-*]\s+(.*)$/);
      const row = document.createElement('div');
      if (bullet) {
        row.className = 'md-li';
        row.append(document.createTextNode('• '), inlineText(bullet[1]));
      } else {
        row.className = 'md-p';
        row.append(inlineText(line));
      }
      fragment.append(row);
    }
  });
  return fragment;
}

/**
 * 图片查看器：滚轮按光标缩放、拖动平移、双击放大、点遮罩关闭。
 * 变换用 translate3d + rAF 合并，避免每次 wheel 都重排导致卡顿。
 */
function openImageViewer(src, alt = '图片') {
  let scale = 1;
  let tx = 0;
  let ty = 0;
  let pending = false;

  const img = h('img', { class: 'image-viewer-img', src, alt, draggable: false });
  const stage = h('div', { class: 'image-viewer-stage' }, img);
  const overlay = h('div', { class: 'image-viewer' });

  let scaleLabel = null;
  const render = () => {
    pending = false;
    img.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
    stage.classList.toggle('zoomed', scale > 1.001);
    if (scaleLabel) scaleLabel.textContent = `${Math.round(scale * 100)}%`;
  };
  const apply = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(render);
  };
  const reset = () => { scale = 1; tx = 0; ty = 0; apply(); };

  /** 以 (cx, cy) 为焦点缩放：光标下的那一点保持不动。 */
  const zoomAt = (factor, cx, cy) => {
    const next = Math.min(8, Math.max(0.2, scale * factor));
    if (next === scale) return;
    const ratio = next / scale;
    tx = cx - (cx - tx) * ratio;
    ty = cy - (cy - ty) * ratio;
    scale = next;
    if (scale <= 1) { tx = 0; ty = 0; }
    apply();
  };
  const zoomCenter = (factor) => zoomAt(factor, 0, 0);

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (event) => {
    if (event.key === 'Escape') close();
    if (event.key === '+' || event.key === '=') zoomCenter(1.25);
    if (event.key === '-') zoomCenter(0.8);
    if (event.key === '0') reset();
  };

  stage.addEventListener('wheel', (event) => {
    event.preventDefault();
    const rect = stage.getBoundingClientRect();
    const cx = event.clientX - (rect.left + rect.width / 2);
    const cy = event.clientY - (rect.top + rect.height / 2);
    zoomAt(event.deltaY < 0 ? 1.12 : 0.89, cx, cy);
  }, { passive: false });

  stage.addEventListener('dblclick', (event) => {
    event.preventDefault();
    img.classList.add('animated');
    if (scale > 1.001) reset();
    else { scale = 2.5; tx = 0; ty = 0; apply(); }
    setTimeout(() => img.classList.remove('animated'), 220);
  });

  let dragging = false;
  let startX = 0;
  let startY = 0;
  let baseX = 0;
  let baseY = 0;
  let moved = false;
  stage.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragging = true;
    moved = false;
    startX = event.clientX;
    startY = event.clientY;
    baseX = tx;
    baseY = ty;
    stage.setPointerCapture?.(event.pointerId);
  });
  stage.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
    if (scale <= 1.001) return;
    tx = baseX + dx;
    ty = baseY + dy;
    apply();
  });
  const stopDrag = () => { dragging = false; };
  stage.addEventListener('pointerup', stopDrag);
  stage.addEventListener('pointercancel', stopDrag);

  // 点遮罩、点图片空白处都关闭；拖动过就不算点击
  const maybeClose = (event) => {
    if (moved) return;
    if (event.target.closest?.('.image-viewer-bar') || event.target.closest?.('.image-viewer-close')) return;
    close();
  };
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) maybeClose(event);
  });
  stage.addEventListener('click', (event) => {
    if (event.target === stage) maybeClose(event);
  });

  overlay.append(
    h('button', { class: 'image-viewer-close', title: '关闭（Esc）', onclick: close }, '×'),
    stage,
    h('div', { class: 'image-viewer-bar' },
      h('button', { class: 'image-viewer-btn', title: '缩小（-）', onclick: () => zoomCenter(0.8) }, '−'),
      h('span', { class: 'image-viewer-scale' }, '100%'),
      h('button', { class: 'image-viewer-btn', title: '放大（+）', onclick: () => zoomCenter(1.25) }, '＋'),
      h('button', { class: 'image-viewer-btn', title: '原始大小（0）', onclick: reset }, '1:1'),
      h('span', { class: 'image-viewer-hint' }, '滚轮缩放 · 拖动平移 · 双击放大 · 点空白或 Esc 关闭'),
    ),
  );
  scaleLabel = overlay.querySelector('.image-viewer-scale');
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  apply();
}


function chatMessageNode(message) {
  const mine = message.role === 'user';
  const error = message.kind === 'error';
  const images = (message.images || [])
    .map((item) => (typeof item === 'string' ? item : item?.sha))
    .filter(Boolean)
    .map((sha) => {
      const src = `/api/blobs/${sha}?token=${encodeURIComponent(state.token)}`;
      return h('img', {
        class: 'chat-image',
        src,
        alt: '图片',
        loading: 'lazy',
        title: '点击查看大图',
        onclick: () => openImageViewer(src, '图片'),
      });
    });
  const files = (message.files || []).map((file) =>
    h('div', { class: 'chat-file-item', title: file.path || file.name },
      h('span', { class: 'chat-file-icon' }, '📎'),
      h('span', { class: 'chat-file-name' }, file.name),
    ),
  );
  const textNode = h('div', { class: `chat-text${mine ? '' : ' rich'}` }, mine ? (message.text || '') : richText(message.text));
  const metaNode = message.compact ? null : h('div', { class: 'chat-meta' },
    fmtTime(message.at),
    message.model ? ` · ${message.model}` : '',
    message.usage?.input || message.usage?.output
      ? ` · ${Number(message.usage.input || 0) + Number(message.usage.output || 0)} tokens`
      : '',
    h('button', {
      class: 'chat-copy',
      title: '复制这段文字',
      onclick: async () => {
        const ok = await copy(message.text || '');
        toast(ok ? '已复制' : '复制失败', !ok);
      },
    }, '复制'),
  );
  const hasText = String(message.text || '').trim().length > 0 || Boolean(message.taskCard);

  // 图片消息：不用气泡，直接一张图；说明文字放图下面
  if (images.length && (message.kind === 'image' || !hasText)) {
    return h('div', { class: `chat-msg ${mine ? 'user' : 'assistant'} image-only` },
      h('div', { class: 'chat-image-block' }, images),
      (String(message.text || '').trim() || message.at)
        ? h('div', { class: 'chat-image-meta' },
          String(message.text || '').trim(),
          String(message.text || '').trim() ? ' · ' : '',
          fmtTime(message.at))
        : null,
    );
  }

  return h('div', { class: `chat-msg ${mine ? 'user' : 'assistant'}${images.length ? ' has-image' : ''}` },
    hasText
      ? h('div', { class: `chat-bubble${error ? ' error' : ''}` },
        textNode,
        message.taskCard ? taskCardNode(message.taskCard) : null,
        files.length ? h('div', { class: 'chat-files' }, files) : null,
        metaNode,
      )
      : null,
    images.length ? h('div', { class: 'chat-image-block' }, images) : null,
  );
}

/** 一轮结束的折叠摘要：用时 / 步数 / 工具数 / token，展开看工具流水。 */
function runSummaryNode(message, tools) {
  const parts = [];
  if (message.runMs != null) parts.push(`用时 ${fmtElapsed(message.runMs)}`);
  if (message.steps) parts.push(`${message.steps} 步`);
  if (message.toolCount) parts.push(`${message.toolCount} 次工具`);
  const tokens = Number(message.usage?.input || 0) + Number(message.usage?.output || 0);
  if (tokens) parts.push(`${(tokens / 1000).toFixed(1)}k tokens`);
  if (!parts.length && !tools.length) return null;

  const failed = message.kind === 'error';
  const head = h('span', { class: 'run-summary-text' },
    h('span', { class: `run-summary-dot${failed ? ' bad' : ''}` }),
    failed ? '出错' : '已完成',
    parts.length ? ` · ${parts.join(' · ')}` : '',
  );

  if (!tools.length) {
    return h('div', { class: 'run-summary static' }, head);
  }

  return h('details', { class: 'run-summary' },
    h('summary', {}, head, chevronSvg('run-summary-caret')),
    h('div', { class: 'run-steps' },
      ...tools.map((tool, index) => h('div', { class: `run-step${tool.ok ? '' : ' bad'}` },
        h('span', { class: 'run-step-no' }, String((tool.step ?? index) + 1)),
        h('span', { class: 'run-step-icon' }, toolIcon(tool.tool)),
        h('span', { class: 'run-step-name' }, toolLabel(tool.tool)),
        h('span', { class: 'run-step-arg' }, toolDigest(tool.tool, tool.args)),
        h('span', { class: 'run-step-ms' }, tool.ms != null ? fmtElapsed(tool.ms) : ''),
        h('span', { class: `run-step-state${tool.ok ? '' : ' bad'}` }, tool.ok ? '完成' : '失败'),
      )),
    ),
  );
}

/** 毫秒 → 「12 秒」「1 分 05 秒」。 */
function fmtElapsed(ms) {
  const value = Number(ms) || 0;
  if (value < 1000) return '<1 秒';
  const total = Math.round(value / 1000);
  if (total < 60) return `${total} 秒`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes < 60) return `${minutes} 分 ${String(seconds).padStart(2, '0')} 秒`;
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分`;
}

/** 主会话里的任务卡片：点一下就能进那个任务。 */
function taskCardNode(card) {
  const [, tone] = SESSION_STATUS[card.status] || ['', 'idle'];
  return h('div', { class: 'task-card' },
    h('div', { class: 'task-card-head' },
      h('span', { class: `dot ${tone}` }),
      h('strong', {}, card.title || '任务'),
      card.summary ? h('span', { class: 'muted small' }, card.summary) : null,
    ),
    h('div', { class: 'task-card-actions' },
      h('button', {
        class: 'ghost sm',
        onclick: () => switchSession(card.id),
      }, '查看任务'),
      h('button', {
        class: 'ghost sm',
        onclick: () => {
          switchSession(card.id).then(() => $('#chat-input')?.focus());
        },
      }, '插一句话'),
    ),
  );
}

function approvalNode(approval) {
  const args = approval.args || {};
  const detail =
    args.command ? `命令：${args.command}` :
    args.path && args.content !== undefined ? `写入：${args.path}` :
    args.path && args.dest ? `${args.path} → ${args.dest}` :
    args.path ? `路径：${args.path}` :
    JSON.stringify(args).slice(0, 160);
  const decide = async (approved, button, scope = 'once') => {
    button.disabled = true;
    try {
      await api('/api/chat/approve', { method: 'POST', body: { id: approval.id, approve: approved, scope } });
    } catch (err) {
      toast(err.message, true);
    }
  };
  return h('div', { class: 'approval-pop' },
    h('div', { class: 'approval-pop-head' },
      h('span', { class: 'approval-pop-icon' }, '🔐'),
      h('div', { class: 'approval-pop-text' },
        h('strong', {}, `${toolLabel(approval.tool)} 需要你的允许`),
        h('div', { class: 'approval-detail' }, detail),
      ),
    ),
    h('div', { class: 'approval-pop-actions' },
      h('button', { class: 'sm ghost', onclick: (event) => decide(false, event.target) }, '拒绝'),
      h('button', { class: 'sm ghost', onclick: (event) => decide(true, event.target, 'session') }, '本次都允许'),
      h('button', { class: 'sm primary', onclick: (event) => decide(true, event.target) }, '允许'),
    ),
  );
}

function chatNodes() {
  const nodes = [];
  if (state.chat.hasMore) {
    nodes.push(h('div', { class: 'chat-more' }, h('button', {
      class: 'ghost sm',
      onclick: async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await loadOlderChat();
        } catch (err) {
          toast(err.message, true);
        } finally {
          button.disabled = false;
        }
      },
    }, state.chat.loadingOlder ? '加载中…' : '加载更早的消息')));
  } else if (state.chat.messages.length) {
    nodes.push(h('div', { class: 'chat-more done' }, '没有更早的消息了'));
  }
  if (!state.chat.messages.length) {
    nodes.push(h('div', { class: 'chat-empty' },
      h('p', { class: 'chat-empty-title' }, '有什么可以帮你的？'),
    ));
    return nodes;
  }
  // 工具执行不占聊天记录，只留一条「正在做什么」的当前状态；
  // 每轮结束后在最后一条消息下面补一个可折叠的「已完成 · 用时 …」。
  const toolByRun = new Map();
  for (const message of state.chat.messages) {
    if (message.role !== 'tool') continue;
    const key = message.runId || 'none';
    if (!toolByRun.has(key)) toolByRun.set(key, []);
    toolByRun.get(key).push(message);
  }
  const visible = state.chat.messages.filter((message) => message.role !== 'tool' && !message.internal);
  visible.forEach((message, index) => {
    nodes.push(chatMessageNode(message));
    const isLastOfRun = message.role === 'assistant'
      && message.runMs != null
      && (index === visible.length - 1 || visible[index + 1].runId !== message.runId);
    if (isLastOfRun) {
      const summary = runSummaryNode(message, toolByRun.get(message.runId) || []);
      if (summary) nodes.push(summary);
    }
  });
  if (state.chat.activity) {
    nodes.push(h('div', { class: 'chat-activity' },
      h('span', { class: 'chat-activity-dot' }),
      h('span', { class: 'chat-activity-text' }, state.chat.activity),
    ));
  }
  if (state.chat.streaming) {
    nodes.push(h('div', { class: 'chat-msg assistant' },
      h('div', { class: 'chat-bubble streaming' }, state.chat.streaming),
    ));
  }
  if (state.chat.pending && !state.chat.streaming && !state.chat.activity && !state.chat.approvals.length) {
    nodes.push(h('div', { class: 'chat-msg assistant' },
      h('div', { class: 'chat-bubble typing', title: '正在回复' },
        h('span', { class: 'typing-dots' }, h('i'), h('i'), h('i')),
      ),
    ));
  }
  return nodes;
}

function renderChatList(options = {}) {
  const list = $('#chat-list');
  if (!list) return;
  let layer = document.getElementById('approval-layer');
  if (!layer) {
    layer = h('div', { id: 'approval-layer', class: 'approval-layer' });
    document.body.append(layer);
  }
  layer.replaceChildren(...state.chat.approvals.map(approvalNode));
  layer.classList.toggle('hidden', !state.chat.approvals.length);
  const previousHeight = list.scrollHeight;
  const previousTop = list.scrollTop;
  const nearBottom = previousHeight - previousTop - list.clientHeight < 120;
  list.replaceChildren(...chatNodes());
  if (options.keepPosition) {
    list.scrollTop = previousTop + (list.scrollHeight - previousHeight);
  } else if (nearBottom) {
    list.scrollTop = list.scrollHeight;
  }
}

/**
 * 流式输出只更新那一个气泡，不重建整个列表。
 * 之前每个 delta 都 replaceChildren，整屏闪一下，还会把滚动位置抖回来。
 */
function updateStreamingBubble() {
  const list = $('#chat-list');
  if (!list) return;
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
  let bubble = list.querySelector('.chat-bubble.streaming');
  if (!state.chat.streaming) {
    bubble?.closest('.chat-msg')?.remove();
    return;
  }
  list.querySelector('.chat-bubble.typing')?.closest('.chat-msg')?.remove();
  list.querySelector('.chat-activity')?.remove();
  if (!bubble) {
    bubble = h('div', { class: 'chat-bubble streaming' });
    list.append(h('div', { class: 'chat-msg assistant' }, bubble));
  }
  if (bubble.textContent !== state.chat.streaming) bubble.textContent = state.chat.streaming;
  if (nearBottom) list.scrollTop = list.scrollHeight;
}

function updateChatChrome() {
  const stop = $('#chat-stop');
  const send = $('#chat-send');
  const status = $('#chat-status');
  const clear = $('#chat-clear');
  if (stop) stop.classList.toggle('hidden', !state.chat.pending);
  if (send) send.disabled = state.chat.pending;
  if (clear) clear.disabled = state.chat.pending || !state.chat.messages.length;
  if (status) status.textContent = state.chat.pending
    ? '正在思考…'
    : state.chat.outboxCount
      ? `服务器暂时不可达，${state.chat.outboxCount} 条消息待发送`
      : '';
  updateGoalBar();
  updateChatMeta();
}

/** 目标条：有目标时贴在输入框下面，显示进度和操作。 */
function updateGoalBar() {
  const bar = $('#goal-bar');
  if (!bar) return;
  const goal = state.chat.goal;
  if (!goal) {
    bar.classList.add('hidden');
    bar.replaceChildren();
    return;
  }
  bar.classList.remove('hidden');
  const label = { active: '进行中', paused: '已暂停', complete: '已完成', blocked: '卡住了' }[goal.status] || goal.status;
  const running = state.chat.pending && goal.status === 'active';
  const act = async (body, message) => {
    try {
      const result = await api('/api/goal', { method: 'POST', body });
      state.chat.goal = result.goal;
      updateGoalBar();
      if (result.started) toast('目标已开始推进');
      if (message) toast(message);
    } catch (err) {
      toast(err.message, true);
    }
  };
  bar.replaceChildren(
    h('span', { class: `goal-dot ${running ? 'running' : goal.status}` }),
    h('button', {
      class: 'goal-text',
      title: '查看目标详情',
      onclick: () => openGoalDetail(),
    }, `目标 · ${label}${running ? ' · 正在执行' : ''} · ${goal.rounds}/${goal.maxRounds} · ${goal.objective}`),
    h('span', { class: 'spacer' }),
    goal.status === 'active'
      ? h('button', { class: 'ghost sm', onclick: () => act({ action: 'paused', note: '用户暂停' }, '已暂停') }, '暂停')
      : goal.status === 'paused'
        ? h('button', { class: 'ghost sm', onclick: () => act({ action: 'active' }, '继续') }, '继续')
        : null,
    goal.status !== 'complete'
      ? h('button', { class: 'ghost sm', onclick: () => act({ action: 'complete' }, '目标已完成') }, '完成')
      : null,
    h('button', { class: 'ghost sm', onclick: () => openGoalDetail() }, '详情'),
    h('button', { class: 'ghost sm', onclick: () => act({ action: 'clear' }, '已清掉目标') }, '移除'),
  );
}

/** 目标详情：看完整目标、进度、备注，也能改目标或调轮数。 */
function openGoalDetail() {
  const goal = state.chat.goal;
  if (!goal) return;
  const objective = h('textarea', { rows: '3', value: goal.objective });
  const rounds = h('input', { type: 'number', min: '1', max: '200', value: String(goal.maxRounds) });
  const statusText = { active: '进行中', paused: '已暂停', complete: '已完成', blocked: '卡住了' }[goal.status] || goal.status;
  const save = async () => {
    try {
      const result = await api('/api/goal', {
        method: 'POST',
        body: { action: 'edit', objective: objective.value, maxRounds: Number(rounds.value) || goal.maxRounds },
      });
      state.chat.goal = result.goal;
      updateGoalBar();
      closeModal();
      toast('目标已更新');
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '目标详情')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'goal-facts' },
        h('span', {}, `状态：${statusText}`),
        h('span', {}, `轮次：${goal.rounds} / ${goal.maxRounds}`),
        h('span', {}, `创建：${fmtTime(goal.createdAt)}`),
        goal.updatedAt ? h('span', {}, `更新：${fmtTime(goal.updatedAt)}`) : null,
      ),
      goal.note ? h('div', { class: 'goal-note' }, `最近备注：${goal.note}`) : null,
      h('div', { class: 'field' }, h('span', {}, '目标'), objective),
      h('div', { class: 'field' }, h('span', {}, '最多自动跑几轮'), rounds),
    ),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '关闭'),
      h('button', { class: 'primary', onclick: save }, '保存'),
    ),
  ));
}

/** 新建目标的小弹窗。 */
function openGoalDialog() {
  const input = h('textarea', { rows: '3', placeholder: '比如：把 docs/ 里过期的截图全部更新掉' });
  const rounds = h('input', { type: 'number', min: '1', max: '200', value: '40' });
  const submit = async () => {
    try {
      const result = await api('/api/goal', {
        method: 'POST',
        body: { action: 'create', objective: input.value, maxRounds: Number(rounds.value) || 40 },
      });
      state.chat.goal = result.goal;
      closeModal();
      updateGoalBar();
      toast('目标已设定，它会一轮一轮往下做');
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '设一个长期目标')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '要完成什么'), input),
      h('div', { class: 'field' }, h('span', {}, '最多自动跑几轮'), rounds),
    ),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '取消'),
      h('button', { class: 'primary', onclick: submit }, '开始'),
    ),
  ));
  input.focus();
}

/** 输入框下方的状态行：设备 · 模型 · 上一轮步数/工具/token。 */
function updateChatMeta() {
  // 状态信息放在窗口最底部，不挤在输入框里。
  const node = $('#app-status');
  if (!node) return;
  const device = state.bootstrap?.device?.name || '本机';
  const model = state.chat.quickModels?.default
    ? `${state.chat.quickModels.default.model}`
    : '未配置模型';
  const run = state.chat.lastRun;
  const parts = [device, model];
  if (run) {
    if (run.steps) parts.push(`${run.steps} 步`);
    if (run.tools) parts.push(`${run.tools} 次工具`);
    const usage = run.usage;
    if (usage?.input || usage?.output) parts.push(`${usage.input || 0} in / ${usage.output || 0} out`);
  }
  const goal = state.chat.goal;
  const left = h('span', { class: 'app-status-left' }, parts.join(' · '));
  const right = h('span', { class: 'app-status-right' },
    goal ? h('span', { class: `app-status-goal ${goal.status}` }, `目标 ${goal.rounds}/${goal.maxRounds}`) : null,
    state.chat.planMode ? h('span', { class: 'app-status-plan' }, '计划模式') : null,
    state.chat.approvalMode === 'auto' ? h('span', { class: 'app-status-plan' }, '完全权限') : null,
  );
  node.replaceChildren(left, right);
}

async function refreshChat(sid = state.chat.sessionId) {
  const data = await api(`/api/chat/messages?limit=60&sid=${encodeURIComponent(sid)}`);
  state.chat.messages = data.messages || [];
  state.chat.hasMore = Boolean(data.hasMore);
  state.chat.loaded = true;
  renderChatList();
  updateChatChrome();
}

/** 会话列表：主会话置顶，任务是助理开的。 */
async function refreshSessions() {
  const data = await api('/api/sessions').catch(() => null);
  if (!data) return;
  state.chat.sessions = { main: data.main, tasks: data.tasks || [] };
  renderSessionList();
  updateThreadHead();
  updateChatMeta();
}

function currentSession() {
  if (state.chat.sessionId === 'main') {
    return state.chat.sessions.main || { id: 'main', title: '主会话', kind: 'main', status: 'idle' };
  }
  return state.chat.sessions.tasks.find((task) => task.id === state.chat.sessionId) || null;
}

const SESSION_STATUS = {
  idle: ['排队', 'idle'],
  running: ['进行中', 'run'],
  waiting: ['等你决定', 'wait'],
  review: ['待验收', 'wait'],
  done: ['已完成', 'done'],
  blocked: ['卡住了', 'bad'],
  cancelled: ['已取消', 'bad'],
};

/**
 * 顶部会话标签：主会话固定在最左，任务在可横向滚动的一条里；
 * 点谁只高亮谁，不改变顺序（按创建时间排）。
 */
function renderSessionList() {
  const box = $('#session-tabs');
  if (!box) return;
  const main = state.chat.sessions.main;
  const tasks = state.chat.sessions.tasks.filter((task) => !task.archived);

  const tab = (session, { pin = false } = {}) => {
    const tone = pin ? 'pin' : (SESSION_STATUS[session.status] || ['', 'idle'])[1];
    return h('button', {
      class: `tab${state.chat.sessionId === session.id ? ' active' : ''}`,
      title: pin ? '主会话' : `${session.title} · ${(SESSION_STATUS[session.status] || ['', ''])[0]}`,
      onclick: () => switchSession(session.id),
    },
    h('span', { class: `dot ${tone}` }),
    h('span', { class: 'tab-title' }, session.title || '未命名任务'),
    session.unread ? h('span', { class: 'tab-unread' }, String(session.unread)) : null,
    );
  };

  const children = [];
  if (main) children.push(tab(main, { pin: true }));
  box.replaceChildren(...children);
  const strip = $('#session-strip');
  if (strip) strip.replaceChildren(...tasks.map((task) => tab(task)));
}

/** 会话管理弹窗：搜索、批量归档/删除、归档区还原。 */
function openSessionManager() {
  const tasks = state.chat.sessions.tasks;
  let query = '';
  let showArchived = false;
  const selected = new Set();
  const list = h('div', { class: 'session-manager-list' });
  const search = h('input', {
    class: 'session-manager-search',
    placeholder: '搜索会话…',
    oninput: (event) => { query = event.target.value.trim().toLowerCase(); renderList(); },
  });
  const footer = h('div', { class: 'session-manager-foot' });
  const confirmDelete = (count, onYes) => {
    void confirmDialog({
      title: '彻底删除会话',
      message: `要删除 ${count} 个会话吗？`,
      detail: '会话里的消息会一起消失，不能恢复。想保留的话请改用「归档」。',
      confirmText: '彻底删除',
      danger: true,
    }).then((ok) => { if (ok) onYes(); });
  };
  const act = async (action, ids, done) => {
    try {
      if (ids.length === 1) {
        await api('/api/sessions/update', { method: 'POST', body: { sid: ids[0], action } });
      } else {
        await api('/api/sessions/bulk', { method: 'POST', body: { action, ids } });
      }
      toast(done);
      await refreshSessions();
      renderAll();
    } catch (err) {
      toast(err.message, true);
    }
  };

  const filtered = () => tasks.filter((task) => {
    if (Boolean(task.archived) !== showArchived) return false;
    if (!query) return true;
    return `${task.title} ${task.lastLine} ${task.objective}`.toLowerCase().includes(query);
  });

  function renderList() {
    const items = filtered();
    if (!items.length) {
      list.replaceChildren(h('div', { class: 'session-manager-empty' }, showArchived ? '归档里是空的' : '还没有任务'));
    } else {
      list.replaceChildren(...items.map((task) => {
        const [label, tone] = SESSION_STATUS[task.status] || ['', 'idle'];
        return h('label', { class: 'session-manager-item' },
          h('input', {
            type: 'checkbox',
            checked: selected.has(task.id),
            onchange: (event) => {
              if (event.target.checked) selected.add(task.id);
              else selected.delete(task.id);
              renderFooter();
            },
          }),
          h('span', { class: `dot ${tone}` }),
          h('div', { class: 'session-manager-main' },
            h('div', { class: 'session-manager-title' }, task.title || '未命名任务'),
            h('div', { class: 'session-manager-meta' },
              `${label}${task.rounds ? ` · ${task.rounds}/${task.maxRounds} 轮` : ''}${task.createdAt ? ` · ${fmtTime(task.createdAt)}` : ''}${task.lastLine ? ` · ${task.lastLine}` : ''}`),
          ),
          h('div', { class: 'session-manager-actions' },
            h('button', {
              class: 'ghost sm',
              onclick: (event) => {
                event.preventDefault();
                closeModal();
                switchSession(task.id);
              },
            }, '打开'),
            task.archived
              ? h('button', {
                class: 'ghost sm',
                onclick: (event) => { event.preventDefault(); act('unarchive', [task.id], '已还原'); },
              }, '还原')
              : h('button', {
                class: 'ghost sm',
                onclick: (event) => { event.preventDefault(); act('archive', [task.id], '已归档'); },
              }, '归档'),
            h('button', {
              class: 'ghost sm danger',
              onclick: (event) => {
                event.preventDefault();
                confirmDelete(1, () => act('delete', [task.id], '已彻底删除'));
              },
            }, '删除'),
          ),
        );
      }));
    }
    renderFooter();
  }

  function renderFooter() {
    const items = filtered();
    const chosen = [...selected].filter((sid) => items.some((task) => task.id === sid));
    const parts = [
      h('button', {
        class: 'ghost sm',
        onclick: (event) => {
          event.preventDefault();
          if (chosen.length === items.length) items.forEach((task) => selected.delete(task.id));
          else items.forEach((task) => selected.add(task.id));
          renderList();
        },
      }, chosen.length === items.length && items.length ? '取消全选' : '全选'),
      h('span', { class: 'muted small' }, chosen.length ? `已选 ${chosen.length} 个` : `共 ${items.length} 个`),
      h('span', { class: 'spacer' }),
    ];
    if (chosen.length) {
      parts.push(h('button', {
        class: 'ghost sm',
        onclick: (event) => {
          event.preventDefault();
          act(showArchived ? 'unarchive' : 'archive', chosen, showArchived ? '已还原' : '已归档');
          selected.clear();
        },
      }, showArchived ? '批量还原' : '批量归档'));
      parts.push(h('button', {
        class: 'danger sm',
        onclick: (event) => {
          event.preventDefault();
          confirmDelete(chosen.length, () => {
            act('delete', chosen, '已彻底删除');
            selected.clear();
          });
        },
      }, '批量删除'));
    }
    footer.replaceChildren(...parts);
  }

  const tabsRow = h('div', { class: 'session-manager-tabs' },
    h('button', {
      class: 'session-manager-tab active',
      onclick: (event) => {
        showArchived = false;
        selected.clear();
        event.currentTarget.classList.add('active');
        event.currentTarget.nextSibling.classList.remove('active');
        renderList();
      },
    }, '任务'),
    h('button', {
      class: 'session-manager-tab',
      onclick: (event) => {
        showArchived = true;
        selected.clear();
        event.currentTarget.classList.add('active');
        event.currentTarget.previousSibling.classList.remove('active');
        renderList();
      },
    }, `已归档${tasks.some((task) => task.archived) ? ` ${tasks.filter((task) => task.archived).length}` : ''}`),
  );

  function renderAll() {
    // 数据刷新后重建列表（保留弹窗本身）
    const fresh = state.chat.sessions.tasks;
    tasks.length = 0;
    tasks.push(...fresh);
    renderList();
  }

  openModal(h('div', { class: 'session-manager' },
    h('div', { class: 'modal-head' }, h('h3', {}, '会话')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'session-manager-top' }, search),
      tabsRow,
      list,
    ),
    h('div', { class: 'modal-foot' },
      footer,
      h('button', { class: 'primary', onclick: closeModal }, '关闭'),
    ),
  ));
  renderList();
  search.focus();
}

/** 向上翻页：把更早的 60 条接在前面，并保持滚动位置。 */

async function switchSession(sid) {
  if (state.chat.sessionId === sid) return;
  state.chat.sessionId = sid;
  state.chat.messages = [];
  state.chat.streaming = '';
  state.chat.pending = false;
  state.chat.activity = '';
  state.chat.approvals = [];
  updateChatChrome();
  renderChatList();
  renderSessionList();
  updateThreadHead();
  try {
    await refreshChat(sid);
    await api('/api/sessions/update', { method: 'POST', body: { sid, action: 'read' } });
    await refreshSessions();
  } catch (err) {
    toast(err.message, true);
  }
}

/** 顶部标题：主会话显示「主会话」，任务显示标题 + 状态 + 操作。 */
function updateThreadHead() {
  const head = $('#thread-head');
  if (!head) return;
  const session = currentSession();
  if (!session || session.id === 'main') {
    // 主会话不重复显示标题（标签栏已经有了）。
    head.classList.add('hidden');
    head.replaceChildren();
    return;
  }
  head.classList.remove('hidden');
  const [label, tone] = SESSION_STATUS[session.status] || ['', 'idle'];
  head.replaceChildren(
    h('div', { class: 'thread-main' },
      h('button', { class: 'thread-back', onclick: () => switchSession('main') }, '← 主会话'),
      h('h2', { class: 'thread-title' }, session.title),
      h('span', { class: `chip ${tone}` }, label),
    ),
    h('div', { class: 'thread-actions' },
      session.status === 'running' ? h('button', { class: 'ghost sm', onclick: () => stopTask(session.id) }, '暂停') : null,
      session.status === 'waiting' || session.status === 'blocked' || session.status === 'cancelled'
        ? h('button', { class: 'ghost sm', onclick: () => resumeTask(session.id) }, '继续')
        : null,
      h('button', { class: 'ghost sm', onclick: () => cancelTask(session.id) }, '取消任务'),
    ),
    h('div', { class: 'thread-facts' },
      h('span', {}, '目标 ', h('b', {}, session.objective || '—')),
      session.acceptance ? h('span', {}, '验收 ', h('b', {}, session.acceptance)) : null,
      h('span', {}, '预算 ', h('b', {}, `${session.rounds}/${session.maxRounds} 轮`)),
      session.workdir ? h('span', {}, '目录 ', h('b', {}, session.workdir)) : null,
    ),
  );
}

async function stopTask(sid) {
  try {
    await api('/api/sessions/update', { method: 'POST', body: { sid, action: 'stop' } });
    toast('已暂停');
    await refreshSessions();
  } catch (err) {
    toast(err.message, true);
  }
}

async function resumeTask(sid) {
  try {
    await api('/api/sessions/update', { method: 'POST', body: { sid, action: 'start' } });
    toast('继续推进');
    await refreshSessions();
  } catch (err) {
    toast(err.message, true);
  }
}

async function cancelTask(sid) {
  const ok = await confirmDialog({
    title: '取消任务',
    message: '要取消这个任务吗？',
    detail: '已经做过的改动不会回滚。',
    confirmText: '取消任务',
    danger: true,
  });
  if (!ok) return;
  try {
    await api('/api/sessions/update', { method: 'POST', body: { sid, action: 'stop' } });
    await refreshSessions();
    toast('任务已取消');
  } catch (err) {
    toast(err.message, true);
  }
}

/** 手动开一个任务（也可以直接跟助理说，让它开）。 */
function openTaskDialog() {
  const title = h('input', { placeholder: '写发布说明' });
  const objective = h('textarea', { rows: '3', placeholder: '要做到什么，写清楚' });
  const acceptance = h('input', { placeholder: '怎么算做完（可选）' });
  const workdir = h('input', { placeholder: '工作目录（可选）' });
  const submit = async () => {
    try {
      const data = await api('/api/sessions', {
        method: 'POST',
        body: { title: title.value, objective: objective.value, acceptance: acceptance.value, workdir: workdir.value },
      });
      closeModal();
      await refreshSessions();
      await switchSession(data.session.id);
      toast('任务已开好，正在跑');
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '开一个任务')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '任务名'), title),
      h('div', { class: 'field' }, h('span', {}, '目标'), objective),
      h('div', { class: 'field' }, h('span', {}, '验收标准'), acceptance),
      h('div', { class: 'field' }, h('span', {}, '工作目录'), workdir),
    ),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '取消'),
      h('button', { class: 'primary', onclick: submit }, '开始'),
    ),
  ));
  title.focus();
}

/** 向上翻页：把更早的 60 条接在前面，并保持滚动位置。 */
async function loadOlderChat() {
  const oldest = state.chat.messages[0];
  if (!oldest?.at) return;
  const data = await api(`/api/chat/messages?limit=60&sid=${encodeURIComponent(state.chat.sessionId)}&before=${encodeURIComponent(oldest.at)}`);
  const older = data.messages || [];
  state.chat.hasMore = Boolean(data.hasMore);
  state.chat.messages = [...older, ...state.chat.messages];
  renderChatList({ keepPosition: true });
}

/** 清空对话：界面清空，记忆与 op log 保留。 */
async function clearChat() {
  const ok = await confirmDialog({
    title: '清空对话',
    message: '清空当前会话的聊天记录？',
    detail: '记忆和任务都不受影响，只是界面从这里重新开始。',
    confirmText: '清空',
    danger: true,
  });
  if (!ok) return;
  await api('/api/chat/clear', { method: 'POST', body: { sid: state.chat.sessionId } });
  state.chat.messages = [];
  state.chat.hasMore = false;
  renderChatList();
  updateChatChrome();
  toast('对话已清空');
}

async function uploadChatImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) throw new Error('图片处理失败');
  const response = await fetch('/api/blobs', {
    method: 'POST',
    headers: { authorization: `Bearer ${state.token}`, 'content-type': 'image/jpeg' },
    body: await blob.arrayBuffer(),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data?.error?.message || '图片上传失败');
  return { sha: data.sha, url: URL.createObjectURL(blob), name: file.name || 'image' };
}

function renderPendingImages() {
  const box = $('#chat-images');
  if (!box) return;
  const items = state.chat.pendingImages.length + state.chat.pendingFiles.length;
  box.classList.toggle('hidden', !items);
  box.replaceChildren(
    ...state.chat.pendingImages.map((image, index) =>
      h('div', { class: 'chat-image-item' },
        h('img', { src: image.url, alt: image.name }),
        h('button', {
          type: 'button',
          title: '移除',
          onclick: () => {
            URL.revokeObjectURL(image.url);
            state.chat.pendingImages.splice(index, 1);
            renderPendingImages();
          },
        }, '×'),
      ),
    ),
    ...state.chat.pendingFiles.map((file, index) =>
      h('div', { class: 'chat-file-item', title: file.name },
        h('span', { class: 'chat-file-icon' }, '📎'),
        h('span', { class: 'chat-file-name' }, file.name),
        h('button', {
          type: 'button',
          title: '移除',
          onclick: () => {
            state.chat.pendingFiles.splice(index, 1);
            renderPendingImages();
          },
        }, '×'),
      ),
    ),
  );
}

async function uploadChatFile(file) {
  const response = await fetch('/api/blobs', {
    method: 'POST',
    headers: { authorization: `Bearer ${state.token}`, 'content-type': file.type || 'application/octet-stream' },
    body: await file.arrayBuffer(),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data?.error?.message || '文件上传失败');
  return { sha: data.sha, name: file.name || 'file', size: file.size, type: file.type || '' };
}

async function addChatFile(file) {
  if (!file) return;
  if (file.type?.startsWith('image/')) return addChatImage(file);
  try {
    const uploaded = await uploadChatFile(file);
    if (state.chat.pendingFiles.some((item) => item.sha === uploaded.sha)) return;
    state.chat.pendingFiles.push(uploaded);
    renderPendingImages();
  } catch (err) {
    toast(err.message, true);
  }
}

async function addChatImage(file) {
  if (!file || !file.type.startsWith('image/')) return;
  try {
    const image = await uploadChatImage(file);
    if (state.chat.pendingImages.some((item) => item.sha === image.sha)) {
      URL.revokeObjectURL(image.url);
      return;
    }
    state.chat.pendingImages.push(image);
    renderPendingImages();
  } catch (err) {
    toast(err.message, true);
  }
}

function matchesHotkey(event, accelerator) {
  const parts = String(accelerator || '').split('+').map((part) => part.trim().toLowerCase()).filter(Boolean);
  if (!parts.length) return false;
  const key = parts.pop();
  const needCtrl = parts.includes('ctrl') || parts.includes('control');
  const needAlt = parts.includes('alt');
  const needShift = parts.includes('shift');
  const needMeta = parts.includes('meta') || parts.includes('cmd') || parts.includes('command');
  const eventKey = event.key === ' ' ? 'space' : String(event.key || '').toLowerCase();
  return eventKey === key
    && event.ctrlKey === needCtrl
    && event.altKey === needAlt
    && event.shiftKey === needShift
    && event.metaKey === needMeta;
}

function updatePttButton() {
  const button = $('#chat-mic');
  if (!button) return;
  button.textContent = state.voice.ptt ? '🎤 正在听…' : '🎤 按住说话';
  button.classList.toggle('recording', state.voice.ptt);
}

/** 语音状态变了就刷新一次「＋」菜单里的文案。 */

async function startPushToTalk() {
  if (state.voice.ptt) return;
  state.voice.ptt = true;
  updatePttButton();
  try {
    await api('/api/voice/ptt', { method: 'POST', body: { action: 'start' } });
  } catch (err) {
    state.voice.ptt = false;
    updatePttButton();
    toast(err.message, true);
  }
}

function stopPushToTalk() {
  if (!state.voice.ptt) return;
  state.voice.ptt = false;
  updatePttButton();
  // 给识别器一点时间把最后一句收尾，再停止。
  setTimeout(() => {
    api('/api/voice/ptt', { method: 'POST', body: { action: 'stop' } }).catch(() => {});
  }, 900);
}

async function sendChat() {
  const input = $('#chat-input');
  if (!input || state.chat.pending) return;
  const text = input.value.trim();
  const images = state.chat.pendingImages.map((image) => image.sha);
  const files = state.chat.pendingFiles.map((file) => ({ sha: file.sha, name: file.name }));
  if (!text && !images.length && !files.length) return toast('说点什么，或者发一张图片/文件', true);
  state.chat.streaming = '';
  state.chat.pending = true;
  state.chat.lastRun = null;
  input.value = '';
  updateChatChrome();
  renderChatList();
  try {
    const result = await api('/api/chat/messages', {
      method: 'POST',
      body: { sid: state.chat.sessionId, text, images, files, autoApprove: state.chat.approvalMode === 'auto' },
    });
    for (const image of state.chat.pendingImages) URL.revokeObjectURL(image.url);
    state.chat.pendingImages = [];
    state.chat.pendingFiles = [];
    renderPendingImages();
    if (result.queued) {
      state.chat.pending = false;
      state.chat.runId = null;
      state.chat.outboxCount = result.count || 1;
      updateChatChrome();
      renderChatList();
      toast('服务器暂时不可达，消息已排队，恢复后自动发送');
      return;
    }
    state.chat.runId = result.runId;
    await refreshChat();
  } catch (err) {
    state.chat.pending = false;
    state.chat.runId = null;
    updateChatChrome();
    renderChatList();
    toast(err.message, true);
  }
}

/** /compact：手动把较早的对话压成摘要。 */
async function compactChat() {
  try {
    const result = await api('/api/chat/compact', { method: 'POST' });
    if (result.compacted) toast(`已压缩 ${result.covered} 条较早的对话`);
    else toast(result.reason === 'too-few' ? '对话还短，不需要压缩' : '暂时不用压缩');
  } catch (err) {
    toast(err.message, true);
  }
}

/** /export：把当前对话导出成 Markdown 文件。 */
async function exportChat() {
  try {
    const data = await api('/api/chat/messages?limit=500');
    const lines = (data.messages || []).map((message) => {
      if (message.role === 'tool') return `- 🔧 ${message.tool}：${String(message.text || '').slice(0, 200)}`;
      const who = message.role === 'user' ? '我' : '坚果';
      return `**${who}**（${fmtTime(message.at)}）\n\n${message.text || ''}`;
    });
    const blob = new Blob([lines.join('\n\n---\n\n')], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: `坚果助手-对话-${new Date().toISOString().slice(0, 10)}.md` });
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast('已导出为 Markdown');
  } catch (err) {
    toast(err.message, true);
  }
}

async function stopChat() {
  try {
    await api('/api/chat/stop', { method: 'POST', body: { sid: state.chat.sessionId } });
  } catch (err) {
    toast(err.message, true);
  }
}

/* --------------------------------- 备份 --------------------------------- */

function backupCard() {
  return h('div', { class: 'card', style: 'display:grid;gap:10px' },
    h('div', { class: 'muted small' }, '把身份、密钥、记忆、任务、附件导出到软件目录旁边的一个文件夹，可以直接拷走或存网盘。'),
    h('div', { class: 'row' },
      h('button', {
        class: 'primary sm',
        onclick: async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          try {
            const result = await api('/api/backup', { method: 'POST' });
            state.lastBackup = result.path;
            toast('备份完成');
            render({ silent: true });
            if (window.n0tsDesktop?.openPath) window.n0tsDesktop.openPath(result.path);
          } catch (err) {
            toast(err.message, true);
          } finally {
            button.disabled = false;
          }
        },
      }, '导出备份'),
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted small' }, '备份等同于密码，别放公开网盘'),
    ),
    state.lastBackup ? h('div', { class: 'mono small', style: 'word-break:break-all' }, `最近一次：${state.lastBackup}`) : null,
  );
}

/* -------------------------------- 手机访问 -------------------------------- */

/** 手机控制：生成配对码、看已连接手机、解除配对。 */
function phoneControlCard() {
  const body = h('div', { class: 'phone-card-body' }, h('div', { class: 'muted small' }, '读取中…'));
  const codeBox = h('div', { class: 'phone-code hidden' });
  let connect = null;

  const refresh = async () => {
    try {
      const [status, info] = await Promise.all([
        api('/api/phone/status'),
        api('/api/phone/connect').catch(() => null),
      ]);
      connect = info;
      render(status);
    } catch (err) {
      body.replaceChildren(h('div', { class: 'muted small' }, err.message));
    }
  };

  function render(status) {
    const phones = status.phones || [];
    if (status.pairing) {
      codeBox.classList.remove('hidden');
      codeBox.replaceChildren(
        h('div', { class: 'phone-code-label' }, '在手机 App 里输入这 6 位配对码'),
        h('div', { class: 'phone-code-value' }, status.pairing.code),
        h('div', { class: 'muted small' }, `10 分钟内有效 · ${fmtTime(status.pairing.expiresAt)} 过期`),
      );
    } else {
      codeBox.classList.add('hidden');
      codeBox.replaceChildren();
    }

    const address = connect?.address || state.bootstrap?.endpoint || '';
    const modeLabel = connect?.mode === 'server' ? '服务器地址（手机在任何网络都能连）' : '局域网地址（手机和这台电脑同一网络）';
    const addressBox = h('div', { class: 'phone-address' },
      h('div', { class: 'phone-code-label' }, modeLabel),
      h('div', { class: 'phone-address-row' },
        h('code', { class: 'phone-address-value' }, address || '未知'),
        h('button', {
          class: 'ghost sm',
          onclick: async () => {
            const ok = await copy(address);
            toast(ok ? '地址已复制，粘贴到手机 App 里即可' : '复制失败', !ok);
          },
        }, '复制'),
      ),
      h('div', { class: 'muted small' }, '手机 App 里粘贴这个地址，再扫上面的二维码（或手填 6 位码）就能连上。'),
    );

    const list = phones.length
      ? h('div', { class: 'phone-list' }, ...phones.map((phone) => h('div', { class: 'phone-item' },
        h('span', { class: `dot ${phone.online ? 'on' : 'off'}` }),
        h('div', { class: 'phone-item-main' },
          h('div', { class: 'phone-item-name' }, phone.name || '手机'),
          h('div', { class: 'muted small' }, `${phone.model || '安卓'} · ${phone.online ? '在线' : `最后在线 ${fmtTime(phone.lastSeen)}`}`),
        ),
        h('button', {
          class: 'ghost sm danger',
          onclick: async () => {
            const ok = await confirmDialog({ title: '解除手机', message: `解除「${phone.name}」的配对？`, detail: '手机上需要重新配对才能继续使用。', confirmText: '解除', danger: true });
            if (!ok) return;
            try {
              await api(`/api/phone/${encodeURIComponent(phone.id)}`, { method: 'DELETE' });
              toast('已解除');
              await refresh();
            } catch (err) {
              toast(err.message, true);
            }
          },
        }, '解除'),
      )))
      : h('div', { class: 'muted small' }, '还没有配对手机。');

    body.replaceChildren(
      h('div', { class: 'row' },
        h('button', {
          class: 'primary sm',
          onclick: async (event) => {
            event.currentTarget.disabled = true;
            try {
              await api('/api/phone/pair/start', { method: 'POST' });
              await refresh();
            } catch (err) {
              toast(err.message, true);
            } finally {
              event.currentTarget.disabled = false;
            }
          },
        }, status.pairing ? '重新生成配对码' : '生成配对码'),
        h('span', { class: 'muted small' }, '手机端需要安装 NutBot 安卓版；配对后助理就能读屏、点击、输入。'),
      ),
      h('label', { class: 'row small phone-policy' },
        h('input', {
          type: 'checkbox',
          checked: Boolean(status.policy?.autoApprove),
          onchange: async (event) => {
            try {
              await api('/api/phone/policy', { method: 'POST', body: { autoApprove: event.target.checked } });
              toast(event.target.checked ? '已允许助理直接操作手机' : '改回每次都要确认');
            } catch (err) {
              toast(err.message, true);
              event.target.checked = !event.target.checked;
            }
          },
        }),
        h('span', {}, '允许助理直接操作手机（不再每次弹确认）'),
      ),
      h('div', { class: 'phone-app-filter' },
        h('div', { class: 'phone-code-label' }, 'App 白名单 / 黑名单（包名，逗号分隔；留空表示不限制）'),
        (() => {
          const allowInput = h('input', { placeholder: '白名单：com.tencent.mm, com.sankuai.meituan' });
          const denyInput = h('input', { placeholder: '黑名单：com.eg.android.AlipayGphone, com.tencent.mm' });
          allowInput.value = (status.policy?.allow || []).join(', ');
          denyInput.value = (status.policy?.deny || []).join(', ');
          const save = async (button) => {
            button.disabled = true;
            try {
              const split = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);
              await api('/api/phone/policy', {
                method: 'POST',
                body: {
                  autoApprove: Boolean(status.policy?.autoApprove),
                  allow: split(allowInput.value),
                  deny: split(denyInput.value),
                },
              });
              toast('已保存；黑名单里的 App 一律拒绝操作');
              await refresh();
            } catch (err) {
              toast(err.message, true);
            } finally {
              button.disabled = false;
            }
          };
          return h('div', { class: 'phone-app-filter-body' },
            allowInput,
            denyInput,
            h('button', { class: 'ghost sm', onclick: (event) => save(event.currentTarget) }, '保存名单'),
            h('div', { class: 'muted small' }, '黑名单优先；白名单非空时只能操作名单内的 App。支付/下单界面无论名单如何都会拦下。'),
          );
        })(),
      ),
      addressBox,
      codeBox,
      list,
    );
  }

  const el = h('div', { class: 'card phone-card' }, body);
  void refresh();
  return el;
}

/** 浏览器访问：地址和模式是否支持远端，都在这里说清楚，别等用户打开网页才看到 403。 */
function mobileCard() {
  const mode = state.bootstrap?.mode || 'local';
  const endpoint = (state.bootstrap?.endpoint || location.origin).replace(/\/+$/, '');

  // 单机模式：远端网页是关的，直接说清楚 + 给出路，不要给一个点不开的链接。
  if (mode !== 'server') {
    return h('div', { class: 'card', style: 'display:grid;gap:10px' },
      h('div', { class: 'row' },
        h('span', { class: 'chip' }, mode === 'client' ? '客户端模式' : '单机模式'),
        h('span', { class: 'muted small' }, '其他设备暂时打不开网页版'),
      ),
      h('div', { class: 'hint-box' },
        mode === 'client'
          ? '这台是客户端，网页版由服务器提供。请在另一台电脑上打开服务器的地址，或直接用手机 App。'
          : '单机模式只允许本机窗口访问界面。要让手机或另一台电脑打开网页版，需要把其中一台切成「服务器模式」。',
      ),
      h('div', { class: 'row' },
        h('button', { class: 'ghost sm', onclick: () => navigate('settings') }, '去设置看模式'),
        h('span', { class: 'muted small' }, '手机用 NutBot App 不需要服务器，直连本机即可。'),
      ),
    );
  }

  const link = state.token ? `${endpoint}/#t=${state.token}` : endpoint;
  return h('div', { class: 'card', style: 'display:grid;gap:10px' },
    h('div', { class: 'muted small' }, '服务器模式：在手机或另一台电脑上打开这个地址，打开即登录：'),
    h('div', { class: 'mono small', style: 'word-break:break-all;user-select:all' }, link),
    h('div', { class: 'row' },
      h('button', {
        class: 'primary sm',
        onclick: async () => {
          const ok = await copy(link);
          toast(ok ? '已复制，发到手机打开即可' : '复制失败，请手动选中', !ok);
        },
      }, '复制链接'),
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted small' }, '链接里含访问令牌，等于密码，别发群'),
    ),
    h('div', { class: 'hint-box' }, 'Electron 装不到手机上；手机走的是浏览器（可「添加到主屏幕」当 App 用）。'),
  );
}

/* --------------------------------- 诊断 --------------------------------- */

function diagnoseCard() {
  const box = h('div', { id: 'diagnose-card', class: 'card', style: 'display:grid;gap:12px' });

  const renderInto = async () => {
    box.replaceChildren(h('div', { class: 'muted small' }, '正在检查…'));
    try {
      const data = await api('/api/diagnose');
      box.replaceChildren(
        h('div', { class: 'row' },
          h('div', {},
            h('div', { class: 'muted small' }, '运行状态'),
            h('div', { style: 'font-size:18px;font-weight:650' }, data.ok ? '一切正常' : '有项目未通过'),
          ),
          h('span', { class: 'spacer' }),
          h('button', { class: 'ghost sm', onclick: renderInto }, '重新检查'),
        ),
        h('div', { style: 'display:grid;gap:6px' }, ...data.checks.map((item) => {
          const mark = item.ok ? (item.warn ? '!' : '✓') : '✗';
          const color = item.ok ? (item.warn ? '#d19a66' : 'var(--green)') : 'var(--red)';
          return h('div', { class: 'row', style: 'gap:8px' },
            h('span', { style: `color:${color}` }, mark),
            h('span', {}, item.name),
            h('span', { class: 'spacer' }),
            h('span', { class: 'muted small mono' }, item.detail),
          );
        })),
        h('div', { class: 'muted small' },
          `v${data.info.version} · ${data.info.mode} · 端口 ${data.info.port} · ${data.info.platform} · node ${data.info.node}`),
        h('div', { class: 'row' },
          h('button', {
            class: 'ghost sm',
            onclick: async () => {
              const ok = await copy(JSON.stringify(data, null, 2));
              toast(ok ? '诊断信息已复制' : '复制失败', !ok);
            },
          }, '复制诊断信息'),
          h('button', {
            class: 'ghost sm',
            onclick: async () => {
              try {
                const log = await api('/api/diagnose/log?lines=200');
                box.append(h('pre', { class: 'update-notes' }, (log.lines || []).join('\n') || '还没有日志'));
              } catch (err) {
                toast(err.message, true);
              }
            },
          }, '查看最近日志'),
          h('button', {
            class: 'ghost sm',
            onclick: () => {
              if (!window.n0tsDesktop?.openPath) return toast('网页版请到数据目录的 logs/ 里查看', true);
              window.n0tsDesktop.openPath(data.info.logFile || data.info.home);
            },
          }, '打开日志'),
        ),
      );
    } catch (err) {
      box.replaceChildren(
        h('div', { class: 'muted small' }, `诊断失败：${err.message}`),
        h('button', { class: 'ghost sm', onclick: renderInto }, '重试'),
      );
    }
  };

  renderInto();
  return box;
}

/* -------------------------------- 软件更新 -------------------------------- */

function updateStatusText(update) {
  switch (update.status) {
    case 'checking': return '正在检查 GitHub Releases…';
    case 'up-to-date': return `已经是最新版本 v${update.currentVersion || state.bootstrap?.version || ''}`;
    case 'available': return `发现新版本 v${update.latestVersion}`;
    case 'downloading': return `正在下载更新 ${update.percent || 0}%`;
    case 'downloaded': return '更新已下载，重启后安装';
    case 'unavailable': return update.message || '仓库还没有 Release';
    case 'dev': return '开发模式不检查更新';
    case 'error': return update.message || '检查更新失败';
    case 'manual': return update.message || '请下载新版本';
    default: return '检查 GitHub Releases 是否有新版本';
  }
}

function updateCard() {
  const box = h('div', { id: 'update-card', class: 'card', style: 'display:grid;gap:12px' });
  renderUpdateBox(box);
  return box;
}

function renderUpdateBox(box = $('#update-card')) {
  if (!box) return;
  const update = state.update || {};
  const desktop = window.n0tsDesktop;
  const currentVersion = update.currentVersion || state.bootstrap?.version || '';
  const available = update.status === 'available' || update.status === 'downloaded';
  const portable = update.mode === 'portable';
  const actions = [];
  if (!desktop) {
    actions.push(h('span', { class: 'muted small' }, '浏览器访问不检查桌面更新'));
  } else if (update.status === 'downloaded') {
    actions.push(h('button', { class: 'primary', onclick: installUpdate }, '重启并安装'));
  } else if (available && portable) {
    actions.push(h('button', { class: 'primary', onclick: installUpdate }, '打开下载页'));
  } else if (available) {
    actions.push(h('button', { class: 'primary', onclick: downloadUpdate }, '下载更新'));
  } else {
    actions.push(h('button', {
      class: 'ghost',
      onclick: checkUpdate,
      disabled: update.status === 'checking' || update.status === 'downloading',
    }, update.status === 'checking' ? '检查中…' : '检查更新'));
  }
  if (update.releaseUrl) {
    actions.push(h('a', {
      class: 'ghost sm',
      href: update.releaseUrl,
      target: '_blank',
      rel: 'noreferrer',
      style: 'text-decoration:none',
    }, 'Release 页面'));
  }

  // replaceChildren 不像 append() 会过滤空值，null 会变成字面量「null」。
  const nodes = [
    h('div', { class: 'row' },
      h('div', {},
        h('div', { class: 'muted small' }, '当前版本'),
        h('div', { style: 'font-size:18px;font-weight:650;letter-spacing:-0.01em' }, `v${currentVersion}`),
      ),
      h('span', { class: 'spacer' }),
      ...actions,
    ),
    h('div', { class: `update-status ${available ? 'ok' : update.status === 'error' ? 'bad' : ''}` }, updateStatusText(update)),
    h('div', { class: 'muted small' }, portable
      ? '便携版不会原地替换正在运行的 exe：下载新包后替换整个软件目录，数据会保留。'
      : '安装版可自动下载，重启后安装；更新不会删除 data/ 和配置。'),
    available && update.notes
      ? h('pre', { class: 'update-notes' }, truncate(update.notes, 1800))
      : null,
    h('div', { class: 'hint-box' }, '更新来源：GitHub Releases。私有仓库需要在环境变量 N0TS_GITHUB_TOKEN 提供只读 token。'),
  ].filter((node) => node !== null && node !== undefined && node !== false);

  box.replaceChildren(...nodes);
}

async function checkUpdate() {
  const desktop = window.n0tsDesktop;
  if (!desktop?.checkUpdate) return toast('网页版不支持桌面更新', true);
  state.update = { ...state.update, status: 'checking' };
  renderUpdateBox();
  try {
    state.update = await desktop.checkUpdate();
  } catch (err) {
    state.update = { ...state.update, status: 'error', message: err.message };
  }
  renderUpdateBox();
}

async function downloadUpdate() {
  const desktop = window.n0tsDesktop;
  if (!desktop?.downloadUpdate) return;
  state.update = { ...state.update, status: 'downloading', percent: 0 };
  renderUpdateBox();
  try {
    const result = await desktop.downloadUpdate();
    if (result) state.update = result;
  } catch (err) {
    state.update = { ...state.update, status: 'error', message: err.message };
  }
  renderUpdateBox();
}

async function installUpdate() {
  const desktop = window.n0tsDesktop;
  if (!desktop?.installUpdate) return;
  try {
    const result = await desktop.installUpdate();
    if (result) state.update = result;
  } catch (err) {
    toast(err.message, true);
  }
  renderUpdateBox();
}

function browserCardView(browser, onRefresh, onStart) {
  return h('div', { class: 'card', style: 'display:grid;gap:12px' },
    h('div', { class: 'row' },
      h('span', { class: `browser-state ${browser.connected ? 'ok' : 'off'}` },
        h('span', { class: 'dot' }),
        browser.connected
          ? `已连接${browser.extensionVersion ? ` · 扩展 v${browser.extensionVersion}` : ''}`
          : browser.running
            ? '未连接：桥接已启动，但浏览器扩展还没连上'
            : browser.installed
              ? '未连接：桥接服务（daemon）没有运行'
              : '未连接：还没有安装 Kimi 扩展',
      ),
      h('span', { class: 'spacer' }),
      browser.installed && !browser.running
        ? h('button', {
          class: 'primary sm',
          title: '启动本机的 Kimi 桥接服务',
          onclick: (event) => onStart?.(event.currentTarget),
        }, '启动桥接')
        : null,
      h('button', {
        class: 'ghost sm',
        title: '只重新检测这一块，不刷新整页',
        onclick: (event) => onRefresh(event.currentTarget),
      }, '重新检测'),
    ),
    browser.connected
      ? h('div', { class: 'hint-box' }, 'Agent 可以通过 Kimi 浏览器扩展操作你当前登录的浏览器；点击、填表、打开页面会先弹审批。')
      : h('div', { class: 'hint-box', style: 'display:grid;gap:10px' },
          h('div', {}, browser.installed ? '桥接已经装好了，点上面的「启动桥接」即可；如果扩展还没连上：' : '按 Kimi 官方步骤安装并连接扩展：'),
          h('ol', { style: 'margin:0 0 0 18px;padding:0;display:grid;gap:4px' },
            h('li', {}, '安装 Kimi 浏览器扩展（Chrome / Edge），并固定到工具栏；'),
            h('li', {}, '打开扩展，按提示登录并允许连接本机；'),
            browser.installed ? null : h('li', {}, '如果本机还没有桥接，先运行下面的官方安装命令；'),
            h('li', {}, '回到这里点「重新检测」。'),
          ),
          h('div', { class: 'row' },
            h('a', {
              href: browser.installUrl || 'https://www.kimi.com/products/kimi-webbridge',
              target: '_blank',
              rel: 'noreferrer',
              class: 'primary',
              style: 'text-decoration:none',
            }, '打开 Kimi 安装页'),
            h('button', {
              class: 'ghost sm',
              onclick: async () => {
                try {
                  await navigator.clipboard.writeText(browser.installCommand || 'irm https://cdn.kimi.com/webbridge/install.ps1 | iex');
                  toast('安装命令已复制');
                } catch {
                  toast('复制失败', true);
                }
              },
            }, '复制安装命令'),
          ),
          browser.installed ? null : h('pre', { class: 'log', style: 'max-height:none;font-size:11px' },
            browser.installCommand || 'irm https://cdn.kimi.com/webbridge/install.ps1 | iex'),
        ),
  );
}

/** 通用扫码创建：飞书 / QQ 共用同一个弹窗。 */
/**
 * 渠道页内联扫码：默认路径。
 * 二维码过期会自动重新生成（最多 3 次），面板被切走就停止轮询。
 */
async function beginChannelScan(platform, box, attempt = 0) {
  const label = platform === 'qq' ? 'QQ 机器人' : '飞书应用';
  const showRetry = (message) => {
    box.replaceChildren(
      h('div', { class: 'muted small' }, message),
      h('button', { class: 'ghost sm', onclick: (event) => { event.currentTarget.disabled = true; beginChannelScan(platform, box, 0); } }, '重新生成二维码'),
    );
  };
  if (!box.isConnected) return;
  try {
    const started = await api(`/api/channels/${platform}/register`, { method: 'POST' });
    if (!box.isConnected) return;
    if (!started.ok || !started.url) {
      showRetry(started.error?.message || `${label}没有返回二维码`);
      return;
    }
    const qr = started.qr
      ? h('img', { src: started.qr, alt: `${label}扫码`, class: 'channel-scan-qr' })
      : h('div', { class: 'hint-box' }, '打开下面的链接完成创建');
    const link = h('a', { href: started.url, target: '_blank', rel: 'noreferrer' }, `在${platform === 'qq' ? ' QQ' : '飞书'}里打开创建链接`);
    const statusText = h('div', { class: 'muted small' }, '用手机扫码确认，确认后自动接入');
    box.replaceChildren(qr, link, statusText);
    const poll = setInterval(async () => {
      if (!box.isConnected) {
        clearInterval(poll);
        return;
      }
      let result = null;
      try {
        result = await api(`/api/channels/${platform}/register/${started.id}`);
      } catch {
        return;
      }
      if (result.status === 'done') {
        clearInterval(poll);
        box.replaceChildren(h('div', { class: 'muted small' }, result.saved ? '已创建并接入' : '已创建，正在接入…'));
        setTimeout(() => render({ silent: true }), 900);
      } else if (result.status === 'expired' || result.status === 'error') {
        clearInterval(poll);
        if (result.status === 'error' && result.error) {
          showRetry(result.error);
          return;
        }
        if (attempt >= 3) {
          showRetry('二维码多次过期，请手动重试');
          return;
        }
        statusText.textContent = '二维码已过期，正在自动刷新…';
        statusText.style.color = 'var(--text-dim)';
        setTimeout(() => { if (box.isConnected) beginChannelScan(platform, box, attempt + 1); }, 600);
      }
    }, 2000);
  } catch (err) {
    if (box.isConnected) showRetry(err.message);
  }
}

const views = {
  async assistant() {
    await refreshChat().catch(() => {});
    const input = h('textarea', { id: 'chat-input', rows: '2', placeholder: '和坚果说点什么…' });
    const send = h('button', { id: 'chat-send', class: 'primary', title: '发送（Enter）', onclick: () => sendChat() }, '↑');
    const stop = h('button', { id: 'chat-stop', class: 'ghost sm hidden', onclick: () => stopChat() }, '停止');
    const mic = h('button', {
      id: 'chat-mic',
      class: 'ghost sm',
      title: '按住说话（默认快捷键 Ctrl+Shift+Space，可在设置里修改）',
      onpointerdown: (event) => {
        event.preventDefault();
        startPushToTalk();
      },
      onpointerup: (event) => {
        event.preventDefault();
        stopPushToTalk();
      },
      onpointerleave: () => stopPushToTalk(),
    }, '🎤 按住说话');
    const status = h('span', { id: 'chat-status', class: 'muted small' }, '');
    const fileInput = h('input', { id: 'chat-image-input', type: 'file', multiple: true, class: 'hidden' });
    const imagePreview = h('div', { id: 'chat-images', class: 'chat-images-preview hidden' });
    const attach = h('button', { class: 'ghost sm', title: '添加图片或文件（也可以直接粘贴/拖进来）', onclick: () => fileInput.click() }, '＋ 附件');
    fileInput.addEventListener('change', () => {
      for (const file of fileInput.files || []) addChatFile(file);
      fileInput.value = '';
    });

    // 权限：默认需要批准；「完全权限」只对这一轮生效。
    const approvalMenu = menuSelect({
      id: 'chat-approval',
      title: '工具权限',
      value: state.chat.approvalMode,
      options: [
        { value: 'ask', label: '需要批准' },
        { value: 'auto', label: '完全权限' },
      ],
      onChange: (value) => {
        state.chat.approvalMode = value;
        localStorage.setItem('n0ts.approvalMode', value);
        toast(value === 'auto' ? '本轮工具调用将自动批准' : '工具调用会先询问你');
      },
    });

    // 模型快切：只列已配置 Key 的供应商。
    const quick = await api('/api/models/quick').catch(() => null);
    const [goalData, planData] = await Promise.all([
      api('/api/goal').catch(() => ({ goal: null })),
      api('/api/plan').catch(() => ({ planMode: false })),
    ]);
    state.chat.goal = goalData.goal || null;
    state.chat.planMode = Boolean(planData.planMode);
    state.chat.quickModels = quick;
    const currentKey = quick?.default ? `${quick.default.provider}::${quick.default.model}` : '';
    const modelOptions = quick?.options?.length
      ? quick.options.map((item) => ({ value: `${item.provider}::${item.model}`, label: `${item.providerName} · ${item.name}` }))
      : [{ value: '', label: '未配置模型（去「模型」页添加）' }];
    const modelMenu = menuSelect({
      id: 'chat-model',
      align: 'right',
      title: '切换默认模型',
      value: currentKey,
      options: modelOptions,
      onChange: async (value) => {
        const [provider, model] = value.split('::');
        if (!provider || !model) return;
        try {
          await api('/api/models/default', { method: 'POST', body: { provider, model } });
          state.chat.quickModels = { ...(state.chat.quickModels || {}), default: { provider, model } };
          toast(`已切换到 ${model}`);
          updateChatMeta();
        } catch (err) {
          toast(err.message, true);
        }
      },
    });

    // 计划模式：打开后先出计划、等你批准再执行。
    const planToggle = h('button', {
      id: 'chat-plan',
      class: 'ghost sm',
      title: '计划模式：先出方案，你批准后再动手',
      onclick: async () => {
        try {
          const next = !state.chat.planMode;
          await api('/api/plan', { method: 'POST', body: { planMode: next } });
          state.chat.planMode = next;
          planToggle.classList.toggle('active', next);
          planToggle.textContent = next ? '计划模式：开' : '计划模式';
          toast(next ? '先出计划，批准后才动手' : '已退出计划模式');
        } catch (err) {
          toast(err.message, true);
        }
      },
    }, state.chat.planMode ? '计划模式：开' : '计划模式');
    planToggle.classList.toggle('active', Boolean(state.chat.planMode));

    const togglePlan = async () => {
      try {
        const next = !state.chat.planMode;
        await api('/api/plan', { method: 'POST', body: { planMode: next } });
        state.chat.planMode = next;
        planToggle.classList.toggle('active', next);
        planToggle.textContent = next ? '计划模式：开' : '计划模式';
        toast(next ? '先出计划，批准后才动手' : '已退出计划模式');
      } catch (err) {
        toast(err.message, true);
      }
    };

    // 输入框左边只有一个「＋」：附件、目标、计划、语音、清空都收进去。
    const plusMenu = actionMenu({ id: 'chat-plus', icon: '＋', title: '添加内容或打开功能' }, [
      { icon: '📎', label: '文件', hint: '图片、文档，也可以直接粘贴或拖进来', onSelect: () => fileInput.click() },
      { icon: '🎯', label: state.chat.goal ? '目标…' : '设置目标', hint: '让它一轮一轮往下做', onSelect: () => openGoalDialog() },
      { icon: '📋', label: state.chat.planMode ? '退出计划模式' : '计划模式', hint: '先出方案，批准后再执行', onSelect: () => togglePlan() },
      { icon: '🎤', label: state.voice.ptt ? '停止录音' : '语音输入', hint: 'Ctrl+Shift+Space 也可以', onSelect: () => (state.voice.ptt ? stopPushToTalk() : startPushToTalk()) },
      { icon: '🧹', label: '清空对话', hint: '记忆保留', onSelect: () => clearChat() },
    ]);

    // 斜杠命令：和 DSH 一样，输入 / 就能用。
    const cyclePermission = () => {
      const next = state.chat.approvalMode === 'auto' ? 'ask' : 'auto';
      state.chat.approvalMode = next;
      localStorage.setItem('n0ts.approvalMode', next);
      approvalMenu.set(next);
      toast(next === 'auto' ? '本轮工具调用将自动批准' : '工具调用会先询问你');
    };
    const slash = commandPalette(input, [
      { name: 'goal', hint: '设置或查看长期目标', run: () => openGoalDialog() },
      { name: 'plan', hint: '进入或退出计划模式', run: () => togglePlan() },
      { name: 'compact', hint: '压缩以上对话内容', run: () => compactChat() },
      { name: 'permission', hint: '切换工具权限', run: () => cyclePermission() },
      { name: 'model', hint: '切换本会话的模型', run: () => modelMenu.el.querySelector('button')?.click() },
      { name: 'export', hint: '导出当前对话', run: () => exportChat() },
      { name: 'clear', hint: '清空对话（记忆保留）', run: () => clearChat() },
      { name: 'stop', hint: '停止当前回合', run: () => stopChat() },
    ]);

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        // 斜杠面板展开时由它自己处理回车
        if (!document.querySelector('.slash-menu:not(.hidden)')) {
          event.preventDefault();
          sendChat();
        }
      }
    });
    input.addEventListener('paste', (event) => {
      const files = [...(event.clipboardData?.items || [])]
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter(Boolean);
      if (files.length) {
        event.preventDefault();
        for (const file of files) addChatFile(file);
      }
    });
    setTimeout(() => {
      input.focus();
      renderPendingImages();
      updatePttButton();
      updateGoalBar();
      updateChatMeta();
      renderSessionList();
      updateThreadHead();
      void refreshSessions();
      const list = $('#chat-list');
      if (list) list.scrollTop = list.scrollHeight;
    }, 40);

    return h('div', { class: 'chat-wrap' },
      h('div', { class: 'session-tabs-bar' },
        h('div', { id: 'session-tabs', class: 'session-tabs pinned' }),
        h('div', { id: 'session-strip', class: 'session-strip' }),
        h('button', { class: 'tab-icon', title: '查看全部会话', onclick: () => openSessionManager() }, '👁'),
        h('button', { class: 'tab-add', title: '开一个任务', onclick: () => openTaskDialog() }, '＋'),
      ),
      h('div', { id: 'thread-head', class: 'thread-head hidden' }),
      h('div', {
        id: 'chat-list',
        class: 'chat-list',
        // 往上滑到顶自动取更早的消息，不用再点按钮
        onscroll: (event) => {
          const list = event.currentTarget;
          if (list.scrollTop > 24 || !state.chat.hasMore || state.chat.loadingOlder) return;
          state.chat.loadingOlder = true;
          loadOlderChat()
            .catch((err) => toast(err.message, true))
            .finally(() => { state.chat.loadingOlder = false; });
        },
      }, chatNodes()),
      h('div', {
        class: 'chat-composer card',
        ondragover: (event) => event.preventDefault(),
        ondrop: (event) => {
          event.preventDefault();
          for (const file of event.dataTransfer?.files || []) addChatFile(file);
        },
      },
        fileInput,
        slash.el,
        imagePreview,
        input,
        h('div', { class: 'composer-row' },
          plusMenu.el,
          approvalMenu.el,
          h('span', { class: 'spacer' }),
          status,
          stop,
          modelMenu.el,
          send,
        ),
        h('div', { id: 'goal-bar', class: 'goal-bar hidden' }, ''),
      ),
    );
  },

  async channels() {
    const data = await api('/api/channels').catch(() => ({ channels: [], koishi: null }));
    const devices = await api('/api/devices').then((res) => res.devices || []).catch(() => []);
    const existing = data.channels || [];
    const catalog = [
      { id: 'qq', name: 'QQ 官方机器人', desc: '扫码创建，或填 AppID / Secret', scan: true },
      { id: 'feishu', name: '飞书', desc: '扫码自动创建应用，或手填凭据', scan: true },
      { id: 'wecom', name: '企业微信', desc: '自建应用：corpId / secret / agentId / token / aesKey' },
      { id: 'telegram', name: 'Telegram', desc: 'BotFather 的 token，出站长轮询' },
      { id: 'wechat-kf', name: '微信客服', desc: '官方客服号接入：需要企业微信 + 公网回调（规划中）', planned: true },
      { id: 'webhook', name: '通用 webhook', desc: '给 LangBot / n8n 等网关用，HMAC 签名' },
    ];
    let selected = state.channelPlatform || 'qq';
    const listBox = h('div', { class: 'channel-list' });
    const panelBox = h('div', { class: 'channel-panel' });
    const configOf = (id) => existing.find((item) => (item.platform || '') === id) || (id === 'webhook' ? existing.find((item) => item.transport === 'webhook') : null);

    const renderList = () => {
      listBox.replaceChildren(...catalog.map((item) => {
        const config = configOf(item.id);
        const status = item.planned ? '规划中' : config ? '已接入' : '未配置';
        return h('button', {
          class: `channel-item${selected === item.id ? ' active' : ''}`,
          onclick: () => { selected = item.id; state.channelPlatform = item.id; renderList(); renderPanel(); },
        },
        h('div', { class: 'channel-item-top' }, h('span', { class: 'channel-item-name' }, item.name),
          h('span', { class: `channel-item-status ${config && !item.planned ? 'ok' : ''}` }, status)),
        h('div', { class: 'channel-item-desc' }, item.desc),
        );
      }));
    };

    const field = (label, input) => h('div', { class: 'field' }, h('span', {}, label), input);

    const renderPanel = () => {
      const item = catalog.find((entry) => entry.id === selected) || catalog[0];
      const config = configOf(item.id);
      const options = config?.options || {};
      const head = h('div', { class: 'channel-panel-head' },
        h('div', {}, h('h3', {}, item.name), h('div', { class: 'muted small' }, item.desc)),
        h('span', { class: 'spacer' }),
        config ? h('button', {
          class: 'ghost sm',
          onclick: async () => {
            try {
              await api(`/api/channels?name=${encodeURIComponent(config.name)}`, { method: 'DELETE' });
              toast('已删除 ' + config.name);
              render({ silent: true });
            } catch (err) {
              toast(err.message, true);
            }
          },
        }, '删除') : null,
      );

      if (item.planned) {
        panelBox.replaceChildren(head, h('div', { class: 'hint-box' },
          '微信客服走官方 API：企业微信后台创建客服账号 → 配置回调 URL / Token / EncodingAESKey → 客户扫客服二维码进入会话。',
          h('div', { style: 'margin-top:8px' }, '需要一台公网可达的服务器；接入资格和回调配置完成后再启用。')));
        return;
      }

      // 手机渠道：扫码绑定，消息仍然在电脑上执行。
      if (item.phone) {
        const scanBox = h('div', { class: 'channel-scan' }, h('div', { class: 'muted small' }, '正在生成二维码…'));
        const boundBox = h('div', { class: 'phone-list' });
        const loadPhones = async () => {
          const status = await api('/api/phone/status').catch(() => ({ phones: [] }));
          const phones = status.phones || [];
          boundBox.replaceChildren(...(phones.length
            ? phones.map((phone) => h('div', { class: 'phone-item' },
              h('span', { class: `dot ${phone.online ? 'on' : 'off'}` }),
              h('div', { class: 'phone-item-main' },
                h('div', { class: 'phone-item-name' }, phone.name || '手机'),
                h('div', { class: 'muted small' }, `${phone.model || '安卓'} · ${phone.online ? '在线' : '离线'}`),
              ),
              h('button', {
                class: 'ghost sm danger',
                onclick: async () => {
                  const ok = await confirmDialog({ title: '解除手机', message: `解除「${phone.name}」？`, detail: '手机上需要重新扫码绑定。', confirmText: '解除', danger: true });
                  if (!ok) return;
                  await api(`/api/phone/${encodeURIComponent(phone.id)}`, { method: 'DELETE' });
                  toast('已解除');
                  await loadPhones();
                },
              }, '解除'),
            ))
            : [h('div', { class: 'muted small' }, '还没有绑定手机。')]));
        };
        const start = async () => {
          try {
            const data = await api('/api/phone/pair/start', { method: 'POST' });
            scanBox.replaceChildren(
              data.qr ? h('img', { class: 'channel-scan-qr', src: data.qr, alt: '手机配对二维码' }) : h('div', { class: 'hint-box' }, '二维码生成失败'),
              h('div', { class: 'muted small' }, `配对码 ${data.code} · 或用手机 App 扫上面的码`),
              h('div', { class: 'muted small' }, data.url || ''),
            );
          } catch (err) {
            scanBox.replaceChildren(h('div', { class: 'muted small' }, err.message));
          }
        };
        void start();
        void loadPhones();
        panelBox.replaceChildren(
          head,
          scanBox,
          h('div', { class: 'row' }, h('button', { class: 'ghost sm', onclick: () => { void start(); void loadPhones(); } }, '刷新二维码')),
          h('div', { class: 'section-title', style: 'padding:4px 0' }, h('h3', {}, '已绑定手机')),
          boundBox,
          h('div', { class: 'hint-box' }, '手机 App 只做「读屏 + 手势 + 聊天界面」，回复仍由这台电脑生成；本地测试直接用 127.0.0.1（adb reverse）即可，正式使用需要一台局域网或公网可达的 Harness。'),
        );
        return;
      }

      const inputs = {};
      const rows = [];
      if (item.id === 'qq') {
        inputs.id = h('input', { value: options.id || '', placeholder: 'AppID' });
        inputs.secret = h('input', { value: options.secret || '', placeholder: 'AppSecret' });
        rows.push(field('AppID', inputs.id), field('AppSecret', inputs.secret));
      } else if (item.id === 'feishu') {
        inputs.appId = h('input', { value: options.appId || '', placeholder: 'App ID' });
        inputs.appSecret = h('input', { value: options.appSecret || '', placeholder: 'App Secret' });
        rows.push(field('App ID', inputs.appId), field('App Secret', inputs.appSecret));
      } else if (item.id === 'wecom') {
        inputs.corpId = h('input', { value: options.corpId || '', placeholder: '企业 ID' });
        inputs.agentId = h('input', { value: options.agentId || '', placeholder: 'AgentId' });
        inputs.corpSecret = h('input', { value: options.corpSecret || '', placeholder: 'Secret' });
        inputs.token = h('input', { value: options.token || '', placeholder: '回调 Token' });
        inputs.aesKey = h('input', { value: options.aesKey || '', placeholder: 'EncodingAESKey' });
        rows.push(field('企业 ID', inputs.corpId), field('AgentId', inputs.agentId), field('Secret', inputs.corpSecret), field('Token', inputs.token), field('EncodingAESKey', inputs.aesKey));
      } else if (item.id === 'telegram') {
        inputs.token = h('input', { value: options.token || '', placeholder: 'Bot token' });
        rows.push(field('Bot token', inputs.token));
      } else if (item.id === 'webhook') {
        inputs.name = h('input', { value: config?.name || 'langbot', placeholder: '渠道名' });
        inputs.secret = h('input', { value: '', placeholder: config?.hasSecret ? '已保存，留空不修改' : '签名密钥' });
        inputs.allow = h('input', { value: (config?.allow || []).join(','), placeholder: '允许的发送者 id，逗号分隔' });
        rows.push(field('渠道名', inputs.name), field('签名密钥', inputs.secret), field('允许的发送者', inputs.allow));
      }

      const device = menuSelect({
        value: config?.deviceId || '',
        options: [{ value: '', label: '跟随大脑（默认）' }, ...devices.map((d) => ({ value: d.id, label: `${d.name}${d.self ? '（本机）' : ''}` }))],
      });

      const primaryEl = h('input', { type: 'checkbox', checked: config?.primary === true });
      const targetEl = h('input', {
        value: config?.target || '',
        placeholder: '群号/频道 ID；webhook 可填主动推送 URL',
      });
      rows.push(field('设为主要渠道', primaryEl), field('推送目标', targetEl));

      const save = async () => {
        try {
          const name = item.id === 'webhook' ? (inputs.name.value.trim() || 'langbot') : item.id;
          const body = {
            name,
            transport: item.id === 'webhook' ? 'webhook' : 'koishi',
            platform: item.id,
            deviceId: device.value,
            enabled: true,
            primary: primaryEl.checked,
            target: targetEl.value.trim(),
          };
          if (item.id === 'webhook') {
            const secret = inputs.secret.value.trim() || (config?.hasSecret ? undefined : '');
            if (!secret && !config?.hasSecret) throw new Error('webhook 需要签名密钥');
            body.secret = secret;
            body.allow = inputs.allow.value.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean);
          } else if (item.id === 'qq') {
            body.options = { id: inputs.id.value.trim(), secret: inputs.secret.value.trim(), type: 'private', protocol: 'websocket' };
          } else if (item.id === 'feishu') {
            body.options = { appId: inputs.appId.value.trim(), appSecret: inputs.appSecret.value.trim(), protocol: 'ws' };
          } else if (item.id === 'wecom') {
            body.options = { corpId: inputs.corpId.value.trim(), agentId: inputs.agentId.value.trim(), corpSecret: inputs.corpSecret.value.trim(), token: inputs.token.value.trim(), aesKey: inputs.aesKey.value.trim() };
          } else if (item.id === 'telegram') {
            body.options = { token: inputs.token.value.trim() };
          }
          await api('/api/channels', { method: 'PUT', body });
          toast('已保存 ' + name);
          render({ silent: true });
        } catch (err) {
          toast(err.message, true);
        }
      };

      const hint = item.scan ? null : h('div', { class: 'hint-box' },
        item.id === 'wecom'
          ? '企业微信自建应用：后台创建应用 → 接收消息里设置 Token / EncodingAESKey → 回调地址指向本机对外地址。'
          : item.id === 'telegram'
            ? '找 @BotFather 新建 bot 拿 token，不需要公网。'
            : '对方网关把消息签名后 POST 到 /api/channels/<name>/inbound。');

      if (item.scan) {
        // 扫码/一键创建是默认路径；手动凭据收进「高级」里，优先级最低。
        const manual = h('details', { class: 'channel-manual' },
          h('summary', {}, '手动填写凭据（已有机器人/应用时用）'),
          ...rows,
          field('绑定设备（IM 只由它连接）', device.el),
          h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: save }, '保存')),
        );
        if (config) {
          // 已接入：不再自动弹二维码，显示连接状态；需要换机器人时再手动重新扫码。
          const online = Number(data.koishi?.online || 0) > 0;
          const statusBox = h('div', { class: 'channel-status' },
            h('div', { class: 'row' },
              h('span', { class: `dot ${online ? 'ok' : 'off'}` }),
              h('strong', {}, online ? '已连接' : data.koishi?.started ? '连接中…' : '未启动'),
              h('span', { class: 'spacer' }),
              h('span', { class: 'muted small' }, config.description || '已保存凭据'),
            ),
            data.koishi?.lastError
              ? h('div', { class: 'muted small', style: 'color:var(--red)' }, data.koishi.lastError)
              : null,
          );
          const rescan = h('button', {
            class: 'ghost',
            onclick: () => {
              const scanBox = h('div', { class: 'channel-scan' });
              panelBox.replaceChildren(head, scanBox, manual, hint);
              beginChannelScan(item.id, scanBox);
            },
          }, '重新扫码（更换机器人）');
          panelBox.replaceChildren(head, statusBox, manual, h('div', { class: 'row' }, rescan), hint);
          return;
        }
        const scanBox = h('div', { class: 'channel-scan' });
        panelBox.replaceChildren(head, scanBox, manual, hint);
        // 等节点挂到 DOM 再发起（首次渲染时 panel 还是游离的）
        setTimeout(() => beginChannelScan(item.id, scanBox), 50);
        return;
      }

      panelBox.replaceChildren(
        head,
        ...rows,
        field('绑定设备（IM 只由它连接）', device.el),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: save }, '保存并启用')),
        hint,
      );
    };

    renderList();
    renderPanel();
    return h('div', { class: 'channels-layout' }, listBox, panelBox);
  },

  async tasks() {
    await refreshTasks();
    const queue = await api('/api/queue').then((data) => data.items || []).catch(() => []);
    return h('div', {},
      h('div', { class: 'toolbar' },
        h('span', { class: 'muted small' }, `共 ${state.tasks.length} 条执行记录`),
        h('span', { class: 'spacer' }),
        h('button', { class: 'ghost sm', onclick: () => render() }, '刷新'),
      ),
      queue.length
        ? h('div', { class: 'card' },
          h('div', { class: 'section-title', style: 'margin-top:0' }, h('h3', {}, `等待设备上线（${queue.length}）`)),
          h('div', { style: 'display:grid;gap:8px' }, ...queue.map((item) => h('div', { class: 'row', style: 'gap:10px' },
            h('span', { class: 'chip' }, '排队中'),
            h('span', {}, item.title || item.path),
            h('span', { class: 'muted small' }, item.targetName || item.target),
            h('span', { class: 'spacer' }),
            h('span', { class: 'muted small' }, fmtTime(item.createdAt)),
            h('button', {
              class: 'sm ghost',
              onclick: async () => {
                await api(`/api/queue/${item.id}`, { method: 'DELETE' });
                toast('已取消排队');
                render({ silent: true });
              },
            }, '取消'),
          ))),
          h('div', { class: 'hint-box' }, '目标设备重新上线后会自动下发；下发失败的会留在这里等下次。'),
        )
        : null,
      state.tasks.length
        ? h('div', { class: 'card pad-none' }, taskTable(state.tasks))
        : h('div', { class: 'card empty' }, h('span', { class: 'big' }, '◈'), '还没有执行记录。对话里调用过的任务会出现在这里。'),
    );
  },

  async devices() {
    await refreshDevices();
    const self = state.bootstrap?.device;
    return h(
      'div',
      {},
      h(
        'div',
        { class: 'toolbar' },
        h('button', { class: 'primary', onclick: openPair }, '＋ 配对一台新电脑'),
        h('span', { class: 'muted small' }, '配对后两台电脑共用同一个人格、配置和记忆。'),
      ),
      h(
        'div',
        { class: 'card', style: 'margin-bottom:14px' },
        h(
          'div',
          { class: 'row', style: 'justify-content:space-between;align-items:flex-start' },
          h(
            'div',
            {},
            h('strong', {}, '共享密钥'),
            h('div', { class: 'muted small', style: 'margin-top:4px' },
              `当前 epoch：${state.bootstrap?.harness?.keyEpoch || 1}。移除设备或怀疑密钥泄漏后轮换一次；在线设备会自动换钥，离线设备下次上线自动恢复。`),
          ),
          h('button', {
            class: 'sm danger',
            onclick: async () => {
              if (state.bootstrap?.mode === 'client') return toast('请在服务器上轮换共享密钥', true);
              const ok = await confirmDialog({
                title: '轮换共享密钥',
                message: '所有设备会切换到新的共享密钥。',
                detail: '旧密钥立即失效；还没有设备公钥的旧版本设备需要重新配对。',
                confirmText: '轮换',
                danger: true,
              });
              if (!ok) return;
              try {
                const result = await api('/api/security/rotate', { method: 'POST', body: {} });
                toast(`已轮换到 epoch ${result.epoch}；在线 ${result.delivered?.length || 0} 台`);
                await refreshDevices();
                render();
              } catch (err) {
                toast(err.message, true);
              }
            },
          }, '轮换密钥'),
        ),
      ),
      (state.joinRequests || []).some((request) => request.status === 'pending')
        ? h(
            'div',
            { class: 'card', style: 'margin-bottom:14px' },
            h('strong', {}, '请求加入的设备'),
            h('div', { class: 'muted small', style: 'margin:4px 0 10px' }, '同一局域网的新设备想加入这个 Harness。确认设备名后再允许；允许后它会拿到全部共享状态。'),
            ...(state.joinRequests || []).filter((request) => request.status === 'pending').map((request) =>
              h(
                'div',
                { class: 'row', style: 'justify-content:space-between;gap:10px;margin-top:8px;align-items:center' },
                h('div', {},
                  h('strong', {}, request.device?.name || request.device?.id || '未知设备'),
                  h('div', { class: 'muted small' }, `${request.device?.platform || 'unknown'} · ${request.ip || request.device?.endpoint || ''}`),
                ),
                h(
                  'div',
                  { class: 'row', style: 'gap:8px' },
                  h('button', {
                    class: 'sm primary',
                    onclick: async () => {
                      try {
                        await api(`/api/join-requests/${encodeURIComponent(request.id)}/approve`, { method: 'POST', body: {} });
                        toast(`已允许「${request.device?.name || '设备'}」加入`);
                        await refreshJoinRequests();
                        await refreshDevices();
                        render();
                      } catch (err) {
                        toast(err.message, true);
                      }
                    },
                  }, '允许'),
                  h('button', {
                    class: 'sm',
                    onclick: async () => {
                      try {
                        await api(`/api/join-requests/${encodeURIComponent(request.id)}/reject`, { method: 'POST', body: {} });
                        toast('已拒绝');
                        await refreshJoinRequests();
                        render();
                      } catch (err) {
                        toast(err.message, true);
                      }
                    },
                  }, '拒绝'),
                ),
              ),
            ),
          )
        : null,
      h(
        'div',
        { class: 'grid cards' },
        state.devices.map((device) =>
          h(
            'div',
            { class: 'card' },
            h('div', { class: 'row' }, h('span', { class: `dot ${device.self ? 'self' : device.online ? 'on' : 'off'}` }), h('strong', {}, device.name), device.self ? h('span', { class: 'chip' }, '本机') : null, device.role === 'server' ? h('span', { class: 'chip' }, '服务器') : null),
            h(
              'div',
              { class: 'muted small', style: 'margin-top:8px;display:grid;gap:2px' },
              h('span', {}, `${device.platform || 'unknown'} · ${device.online ? (device.self ? '运行中' : '在线') : '离线'}`),
              h('span', { class: 'mono' }, device.endpoint || '地址未知'),
              h('span', {}, device.self ? '这台设备' : `最后同步 ${fmtTime(device.lastSeen)}`),
              device.lastError ? h('span', { style: 'color:var(--red)' }, truncate(device.lastError, 48)) : null,
            ),
            device.self
              ? null
              : h(
                  'div',
                  { class: 'row', style: 'margin-top:12px' },
                  h('button', { class: 'sm', onclick: () => editDevice(device) }, '编辑地址'),
                  h('button', {
                    class: 'sm danger',
                    onclick: async () => {
                      const ok = await confirmDialog({
                        title: '移除设备',
                        message: `要从这个 Harness 里移除「${device.name}」吗？`,
                        detail: '它需要重新配对才能接入。',
                        confirmText: '移除',
                        danger: true,
                      });
                      if (!ok) return;
                      try {
                        await api(`/api/devices/${device.id}`, { method: 'DELETE' });
                        toast('已移除');
                        await refreshDevices();
                        render();
                      } catch (err) {
                        toast(err.message, true);
                      }
                    },
                  }, '移除'),
                ),
          ),
        ),
      ),
      h('div', { class: 'hint-box', style: 'margin-top:14px' }, `本机 ID：${self?.id || ''} · 地址：${state.bootstrap?.endpoint || ''}。如果设备换了 IP，点「编辑地址」改成新的局域网地址。`),

      h('div', { class: 'section-title' }, h('h2', {}, '手机')),
      h('p', { class: 'muted small', style: 'margin:-4px 0 10px' }, '手机端只负责「看屏幕、点按、聊天」；执行仍在这台设备上。'),
      phoneControlCard(),

      h('div', { class: 'section-title' }, h('h2', {}, '浏览器访问')),
      mobileCard(),
    );
  },

  async memory() {
    const query = new URLSearchParams({ limit: '100' });
    if (state.memoryQuery) query.set('q', state.memoryQuery);
    const [data, profileData, harnessData] = await Promise.all([
      api(`/api/memory?${query}`),
      api('/api/memory?prefix=profile%2F&limit=50'),
      api('/api/harness'),
    ]);
    const userName = harnessData.identity?.userName || '';
    const search = debounce(() => render({ silent: true }), 260);
    const knownProfile = Object.fromEntries(
      (profileData.items || [])
        .map((item) => [String(item.key || '').replace(/^profile\//, ''), item.value])
        .filter(([key]) => PROFILE_FIELDS[key]),
    );
    const rulesValue = (profileData.items || []).find((item) => item.key === 'profile/rules')?.value || '';
    const rulesBox = h('textarea', { rows: '4', placeholder: '比如：\n- 回答先给结论，别铺垫\n- 不要主动给我排日程，除非我说\n- 涉及删文件必须先问我' });
    rulesBox.value = typeof rulesValue === 'string' ? rulesValue : '';
    const saveRules = async (button) => {
      button.disabled = true;
      try {
        await api('/api/memory', { method: 'POST', body: { key: 'profile/rules', value: rulesBox.value.trim(), tags: ['rules'] } });
        toast('记住了，以后都按这个来');
      } catch (err) {
        toast(err.message, true);
      } finally {
        button.disabled = false;
      }
    };
    const missingCount = (userName ? 0 : 1) + Object.keys(PROFILE_FIELDS).filter((key) => !knownProfile[key]).length;
    const selfId = state.bootstrap?.device?.id || '';
    // 默认只展示用户能理解的记忆；identity/thread 等内部键不进列表。
    const visibleItems = data.items.filter((item) => state.memoryQuery || /^(profile|fact|journal)\//.test(item.key));
    const memoryLabel = (key) => key.startsWith('profile/') ? '关于你' : key.startsWith('fact/') ? '事实' : key.startsWith('journal/') ? '记录' : '记忆';
    const sourceLabel = (item) => (item.value && item.value.source === 'manual' ? '手动添加' : item.deviceId === selfId ? '本机对话' : '对话');

    return h(
      'div',
      {},
      h('div', { class: 'section-title' }, h('h2', {}, '关于你'), h('span', { class: 'spacer' }),
        h('span', { class: 'muted small' }, missingCount ? `还差 ${missingCount} 项` : '已经比较了解你')),
      h('div', { class: 'card' },
        h('div', { class: 'profile-grid' },
          h('div', { class: `profile-item${userName ? ' known' : ''}` },
            h('div', { class: 'profile-label' }, '称呼'),
            h('div', { class: 'profile-value' }, userName || '还不知道'),
            h('button', { class: 'ghost sm', onclick: () => openNameForm(userName) }, userName ? '修改' : '补充'),
          ),
          Object.entries(PROFILE_FIELDS).map(([key, label]) => {
            const value = knownProfile[key];
            return h('div', { class: `profile-item${value ? ' known' : ''}` },
              h('div', { class: 'profile-label' }, label),
              h('div', { class: 'profile-value' }, value ? truncate(stringify(value), 70) : '还不知道'),
              h('button', { class: 'ghost sm', onclick: () => openMemoryForm(`profile/${key}`, value ? stringify(value) : '') }, value ? '修改' : '补充'),
            );
          }),
        ),
        h('div', { class: 'hint-box', style: 'margin-top:14px' }, '点「补充」直接填，也可以等它聊天时问你。'),
      ),
      h('div', { class: 'section-title' }, h('h2', {}, '它要记住的规矩')),
      h('div', { class: 'card memory-rules' },
        h('div', { class: 'muted small' }, '这些要求会一直生效，每轮对话都会带上；和「关于你」的资料是两回事。'),
        rulesBox,
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: (event) => saveRules(event.currentTarget) }, '保存')),
      ),
      h('div', { class: 'section-title' }, h('h2', {}, '记忆与事实')),
      h('div', { class: 'card memory-remember' },
        h('div', { class: 'memory-remember-head' },
          h('strong', {}, '直接告诉它'),
          h('span', { class: 'muted small' }, '比如：我喜欢简洁的回答 / 我住在北京'),
        ),
        h('div', { class: 'row' },
          h('input', {
            id: 'memory-remember-input',
            placeholder: '说一句想让它记住的话…',
            onkeydown: (event) => { if (event.key === 'Enter') event.currentTarget.nextSibling.click(); },
          }),
          h('button', {
            class: 'primary',
            onclick: async (event) => {
              const input = document.getElementById('memory-remember-input');
              const text = String(input?.value || '').trim();
              if (!text) return;
              const button = event.currentTarget;
              button.disabled = true;
              try {
                await api('/api/memory/remember', { method: 'POST', body: { text } });
                input.value = '';
                toast('记住了');
                render({ silent: true });
              } catch (err) {
                toast(err.message, true);
              } finally {
                button.disabled = false;
              }
            },
          }, '记住'),
        ),
      ),
      h(
        'div',
        { class: 'toolbar' },
        h('input', { id: 'memory-search', placeholder: '搜索记忆…', value: state.memoryQuery, oninput: (event) => { state.memoryQuery = event.target.value; search(); } }),
        h('button', { class: 'ghost', onclick: async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          try {
            const result = await api('/api/memory/tidy', { method: 'POST' });
            const report = result.report || {};
            toast(report.archived ? `已归档 ${report.archived} 条重复/过期记忆` : '记忆已经是整洁的');
            render({ silent: true });
          } catch (err) {
            toast(err.message, true);
          } finally {
            button.disabled = false;
          }
        } }, '整理记忆'),
      ),
      h(
        'div',
        { class: 'card pad-none' },
        visibleItems.length
          ? h(
              'div',
              { class: 'table-wrap' },
              h(
                'table',
                {},
                h('thead', {}, h('tr', {}, h('th', {}, '类型'), h('th', {}, '内容'), h('th', {}, '来源'), h('th', {}, '更新'), h('th', {}, ''))),
                h(
                  'tbody',
                  {},
                  visibleItems.map((item) =>
                    h(
                      'tr',
                      {},
                      h('td', { title: item.key }, memoryLabel(item.key)),
                      h('td', {}, truncate(item.type === 'list' ? (item.items || []).map((entry) => entry.text).join(' | ') : memoryEntryText(item.value), 90)),
                      h('td', { class: 'muted small' }, sourceLabel(item)),
                      h('td', { class: 'muted small' }, fmtTime(item.updatedAt)),
                      h('td', {}, h('button', {
                        class: 'sm danger',
                        onclick: async () => {
                          const ok = await confirmDialog({
                            title: '忘记这条记忆',
                            message: '删掉这条记忆？',
                            detail: '所有设备都会同步删除。',
                            confirmText: '删除',
                            danger: true,
                          });
                          if (!ok) return;
                          await api(`/api/memory?key=${encodeURIComponent(item.key)}`, { method: 'DELETE' });
                          render({ silent: true });
                        },
                      }, '删除')),
                    ),
                  ),
                ),
              ),
            )
          : h('div', { class: 'empty' }, h('span', { class: 'big' }, '◍'), state.memoryQuery ? '没有匹配的记忆' : '还没有记忆。让助手记住点什么，它会在所有设备上生效。'),
      ),
      h('p', { class: 'muted small', style: 'margin-top:12px' }, `所有设备同步 · 共 ${data.stats.keys} 条 · 约 ${formatBytes(data.stats.approxBytes)}`),
    );
  },

  async models() {
    const data = await api('/api/models');
    const catalog = await api(`/api/models/catalog?q=${encodeURIComponent(state.modelQuery || '')}`);
    const defaultLabel = data.default
      ? `${data.defaultProvider?.name || data.default.provider} / ${data.default.model}`
      : '还没有选择模型';

    const search = debounce(() => render({ silent: true }), 280);
    const list = catalog.providers.slice(0, 40);

    return h(
      'div',
      {},
      h(
        'div',
        { class: 'card', style: 'display:flex;align-items:center;gap:14px;flex-wrap:wrap' },
        h('div', { style: 'flex:1' },
          h('div', { class: 'muted small' }, '默认模型'),
          h('div', { style: 'font-size:16px;font-weight:600;margin-top:4px' }, defaultLabel),
        ),
        h('button', { class: 'sm', onclick: () => testDefaultModel(data) }, '测试连接'),
        h('button', { class: 'sm ghost', onclick: () => openProviderPicker() }, '更换模型'),
      ),

      h(
        'div',
        { class: 'card', style: 'margin-top:14px;display:grid;gap:10px' },
        h('div', { class: 'muted small' }, '试一句（用默认模型，走服务器/本机网络）'),
        h('textarea', { id: 'model-prompt', rows: '3', placeholder: '你好，介绍一下你自己' }),
        h('div', { class: 'row' },
          h('button', {
            class: 'primary',
            onclick: async () => {
              const prompt = $('#model-prompt').value.trim();
              if (!prompt) return toast('先写点什么', true);
              const box = $('#model-reply');
              box.textContent = '思考中…';
              try {
                const result = await api('/api/models/chat', { method: 'POST', body: { prompt } });
                box.textContent = result.text || '(空回复)';
              } catch (err) {
                box.textContent = `调用失败：${err.message}`;
              }
            },
          }, '发送'),
          h('span', { class: 'muted small' }, data.default ? '使用默认模型与人格提示' : '先配置一个模型'),
        ),
        h('pre', { id: 'model-reply', class: 'log', style: 'min-height:60px;margin:0' }, ''),
      ),

      h(
        'div',
        { class: 'section-title' },
        h('h2', {}, '供应商'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'sm ghost', onclick: openCustomProvider }, '＋ 自定义供应商'),
      ),
      h(
        'div',
        { class: 'toolbar' },
        h('input', {
          id: 'models-search',
          placeholder: '搜索供应商或模型，例如 deepseek / gpt / claude',
          value: state.modelQuery,
          oninput: (event) => {
            state.modelQuery = event.target.value;
            search();
          },
        }),
        h('span', { class: 'muted small' }, `${catalog.total ?? list.length} 个供应商 · 目录 ${catalog.updatedAt ? catalog.updatedAt.slice(0, 10) : ''}`),
      ),
      h(
        'div',
        { class: 'card pad-none' },
        list.length
          ? list.map((provider) =>
              h(
                'div',
                { class: 'provider-row', onclick: () => openProviderDialog(provider.id) },
                h('div', { style: 'min-width:0' },
                  h('div', { style: 'font-weight:600' }, provider.name),
                  h('div', { class: 'muted small' }, `${provider.modelCount} 个模型${provider.custom ? ' · 自定义' : ''}`),
                ),
                h('div', { class: 'provider-meta' },
                  provider.configured ? h('span', { class: 'badge succeeded' }, '已配置') : null,
                  provider.hasKey ? h('span', { class: 'chip' }, provider.keyHint) : null,
                  h('span', { class: 'muted' }, '›'),
                ),
              ),
            )
          : h('div', { class: 'empty' }, '没有匹配的供应商'),
      ),
      h('p', { class: 'muted small', style: 'margin-top:12px' }, '供应商目录来自 models.dev，构建时内置一份，运行时自动刷新。API Key 只保存在你的 Harness 里，不会发到第三方。'),
    );
  },

  async automation() {
    const [schedules, mcp] = await Promise.all([api('/api/schedules'), api('/api/mcp')]);
    const tab = state.automationTab;
    const tabs = h(
      'div',
      { class: 'tabs' },
      [['schedules', '定时任务'], ['skills', '技能'], ['mcp', 'MCP']].map(([id, label]) =>
        h('button', { class: tab === id ? 'active' : '', onclick: () => { state.automationTab = id; render(); } }, label),
      ),
    );

    if (tab === 'schedules') {
      return h(
        'div',
        {},
        tabs,
        h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: openScheduleForm }, '＋ 新建定时任务'), h('span', { class: 'muted small' }, '只在目标设备上执行一次，不会每台机器都跑。')),
        schedules.schedules.length
          ? h('div', { class: 'card pad-none' }, h('div', { class: 'table-wrap' }, h('table', {},
              h('thead', {}, h('tr', {}, h('th', {}, '名称'), h('th', {}, '计划'), h('th', {}, '执行设备'), h('th', {}, '下次'), h('th', {}, '上次'), h('th', {}, ''))),
              h('tbody', {}, schedules.schedules.map((schedule) =>
                h('tr', {},
                  h('td', {}, h('div', {}, schedule.name), h('div', { class: 'muted small mono' }, schedule.cron)),
                  h('td', {}, schedule.human || schedule.cron),
                  h('td', { class: 'small' }, deviceName(schedule.deviceId)),
                  h('td', { class: 'muted small' }, fmtTime(schedule.nextRunAt)),
                  h('td', {}, schedule.lastStatus ? badge(schedule.lastStatus) : h('span', { class: 'muted small' }, '—')),
                  h('td', {}, h('div', { class: 'row' },
                    h('button', { class: 'sm', onclick: async () => { await api(`/api/schedules/${schedule.id}/run`, { method: 'POST' }); toast('已触发'); render({ silent: true }); } }, '运行'),
                    h('button', { class: 'sm ghost', onclick: async () => { await api(`/api/schedules/${schedule.id}`, { method: 'PATCH', body: { enabled: !schedule.enabled } }); render({ silent: true }); } }, schedule.enabled ? '停用' : '启用'),
                    h('button', { class: 'sm danger', onclick: async () => {
                  const ok = await confirmDialog({ title: '删除定时任务', message: `删除「${schedule.name}」？`, confirmText: '删除', danger: true });
                  if (!ok) return;
                  await api(`/api/schedules/${schedule.id}`, { method: 'DELETE' });
                  render({ silent: true });
                } }, '删除'),
                  )),
                ),
              )),
            )))
          : h('div', { class: 'card empty' }, h('span', { class: 'big' }, '⏱'), '还没有定时任务'),
      );
    }

    if (tab === 'skills') {
      await refreshSkills();
      return h(
        'div',
        {},
        tabs,
        h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: () => openSkillForm() }, '＋ 新建技能'), h('span', { class: 'muted small' }, '技能是注入 agent 的提示片段，随 Harness 同步。')),
        state.skills.length
          ? h('div', { class: 'grid cards' }, state.skills.map((skill) =>
              h('div', { class: 'card' },
                h('div', { class: 'row' }, h('strong', {}, skill.name), h('span', { class: 'chip' }, skill.executor || 'agent')),
                h('p', { class: 'muted small', style: 'margin:8px 0 0' }, skill.description || '（无描述）'),
                h('div', { class: 'row', style: 'margin-top:12px' },
                  h('button', { class: 'sm', onclick: () => openSkillForm(skill) }, '编辑'),
                  h('button', { class: 'sm danger', onclick: async () => {
                  const ok = await confirmDialog({ title: '删除技能', message: `删除技能「${skill.name}」？`, confirmText: '删除', danger: true });
                  if (!ok) return;
                  await api(`/api/skills?name=${encodeURIComponent(skill.name)}`, { method: 'DELETE' });
                  await refreshSkills();
                  render({ silent: true });
                } }, '删除'),
                ),
              ),
            ))
          : h('div', { class: 'card empty' }, h('span', { class: 'big' }, '✦'), '还没有技能'),
      );
    }

    return h(
      'div',
      {},
      tabs,
      h('div', { class: 'toolbar' },
        h('button', { class: 'primary', onclick: openMcpForm }, '＋ 添加 MCP 服务'),
        h('button', { class: 'ghost', onclick: async () => { const data = await api('/api/mcp/export'); await copy(JSON.stringify(data, null, 2)); toast('已复制 mcpServers JSON'); } }, '导出配置'),
      ),
      mcp.servers.length
        ? h('div', { class: 'card pad-none' }, h('div', { class: 'table-wrap' }, h('table', {},
            h('thead', {}, h('tr', {}, h('th', {}, '名称'), h('th', {}, '类型'), h('th', {}, '命令 / 地址'), h('th', {}, '状态'), h('th', {}, ''))),
            h('tbody', {}, mcp.servers.map((server) =>
              h('tr', {},
                h('td', {}, server.name),
                h('td', {}, server.transport),
                h('td', { class: 'mono small' }, truncate(server.transport === 'stdio' ? `${server.command} ${(server.args || []).join(' ')}` : server.url, 70)),
                h('td', {}, server.enabled ? h('span', { style: 'color:var(--green)' }, '启用') : h('span', { class: 'muted' }, '停用')),
                h('td', {}, h('button', { class: 'sm danger', onclick: async () => {
                    const ok = await confirmDialog({ title: '删除 MCP', message: `删除 MCP 服务「${server.name}」？`, confirmText: '删除', danger: true });
                    if (!ok) return;
                    await api(`/api/mcp?name=${encodeURIComponent(server.name)}`, { method: 'DELETE' });
                    render({ silent: true });
                  } }, '删除')),
              ),
            )),
          )))
        : h('div', { class: 'card empty' }, h('span', { class: 'big' }, '⌘'), '还没有 MCP 服务'),
      h('p', { class: 'muted small', style: 'margin-top:12px' }, 'MCP 配置只是注册表：具体服务在各台电脑上启动，因为要访问那台电脑的资源。'),
    );
  },

  async settings() {
    const [harness, config] = await Promise.all([api('/api/harness'), api('/api/config')]);
    const persona = harness.harness.persona;
    const identity = harness.identity || {};
    const proactive = harness.proactive || {};
    const name = h('input', { id: 'set-name', value: harness.harness.profile.name });
    const personaName = h('input', { id: 'set-persona-name', value: persona.name });
    const userName = h('input', { id: 'set-user-name', value: identity.userName || '', placeholder: '它该怎么称呼你' });
    const proactiveEnabled = h('input', { type: 'checkbox', checked: proactive.enabled !== false });
    const voiceStatus = await api('/api/voice/status').catch(() => ({ supported: false, enabled: false, wakeWord: '坚果', autoSpeak: true }));
    const browser = await api('/api/browser/status').catch(() => ({ connected: false, installed: false, running: false }));
    const voiceEnabled = h('input', { type: 'checkbox', checked: voiceStatus.enabled });
    const voiceWake = h('input', { value: voiceStatus.wakeWord || '坚果', placeholder: '唤醒词，例如 坚果、贾维斯' });
    const voiceLang = menuSelect({
      value: voiceStatus.culture || 'zh-CN',
      options: [
        { value: 'zh-CN', label: '中文（zh-CN）' },
        { value: 'en-US', label: 'English（en-US）' },
      ],
    });
    const voiceSpeak = h('input', { type: 'checkbox', checked: voiceStatus.autoSpeak !== false });
    const voiceHotkey = h('input', { value: voiceStatus.hotkey || 'Ctrl+Shift+Space', placeholder: '例如 Ctrl+Shift+Space' });
    const voiceStt = h('input', { value: voiceStatus.sttCommand || '', placeholder: '可选：外部识别命令（按行输出）' });
    const voiceTts = h('input', { value: voiceStatus.ttsCommand || '', placeholder: '可选：外部朗读命令（文本从 stdin 进）' });
    const voiceEngines = await api('/api/voice/engines').catch(() => ({ engines: [] }));
    const voiceFormat = menuSelect({
      value: voiceStatus.sttFormat || 'json',
      options: [
        { value: 'json', label: 'JSON 行（标准协议）' },
        { value: 'lines', label: '纯文本行（每行一句）' },
      ],
    });
    const detectedEngines = (voiceEngines.engines || []).filter((item) => item.found);
    // IM 渠道：webhook（任何网关）或 Koishi 适配器（QQ/飞书/企业微信/Telegram）。
    const channelData = await api('/api/channels').catch(() => ({ channels: [], koishi: null }));
    const deviceData = await api('/api/devices').catch(() => ({ devices: [] }));
    const deviceName = (id) => (deviceData.devices || []).find((device) => device.id === id)?.name || id;
    const channelName = h('input', { placeholder: '渠道名，例如 langbot、qq' });
    const channelTransport = menuSelect({
      value: 'webhook',
      options: [
        { value: 'webhook', label: '通用 webhook' },
        { value: 'koishi', label: 'Koishi 适配器' },
      ],
    });
    const channelPlatform = menuSelect({
      value: 'qq',
      options: [
        { value: 'qq', label: 'QQ 官方机器人' },
        { value: 'onebot', label: 'OneBot（NapCat/Lagrange）' },
        { value: 'feishu', label: '飞书（可扫码创建）' },
        { value: 'wecom', label: '企业微信' },
        { value: 'telegram', label: 'Telegram' },
      ],
      onChange: () => syncScanUi(),
    });
    const channelSecret = h('input', { placeholder: 'webhook 签名密钥（Koishi 不需要）' });
    const channelOptions = h('textarea', { placeholder: 'Koishi 配置 JSON，例如 {"id":"...","secret":"...","token":"..."}' }, '');
    const channelAllow = h('input', { placeholder: '允许的 IM 用户 id，逗号分隔（不填=谁都不能用）' });
    const channelDevice = menuSelect({
      value: '',
      options: [
        { value: '', label: '跟随大脑（默认）' },
        ...(deviceData.devices || []).map((device) => ({
          value: device.id,
          label: `${device.name || device.id}${device.self ? '（本机）' : ''}`,
        })),
      ],
    });
    const channelOpen = h('input', { type: 'checkbox' });

    // 飞书官方「扫码创建应用」：拿到链接/二维码，用户确认后自动拿到 App ID / Secret。
    const scanButton = h('button', {
      class: 'ghost sm hidden',
      id: 'channel-scan-register',
      onclick: async () => {
        const platform = channelPlatform.value;
        if (!['feishu', 'qq'].includes(platform)) return toast('这个平台暂不支持扫码创建', true);
        const label = platform === 'qq' ? 'QQ 机器人' : '飞书应用';
        try {
          const started = await api(`/api/channels/${platform}/register`, { method: 'POST' });
          if (!started.ok || !started.url) throw new Error(started.error?.message || `${label}没有返回二维码`);
          const qr = started.qr
            ? h('img', { src: started.qr, alt: `${label}扫码`, style: 'width:220px;height:220px;border-radius:14px;background:#fff;padding:8px' })
            : null;
          const link = h('a', { href: started.url, target: '_blank', rel: 'noreferrer' }, `在${platform === 'qq' ? ' QQ' : '飞书'}里打开创建链接`);
          const statusText = h('div', { class: 'muted small' }, '等待扫码确认…');
          openModal(h('div', {},
            h('div', { class: 'modal-head' }, h('div', {}, h('h3', {}, `扫码创建${label}`), h('div', { class: 'muted small' }, '扫码确认后自动写入凭据并接入'))),
            h('div', { class: 'modal-body', style: 'display:grid;gap:14px;justify-items:center' },
              qr || h('div', { class: 'hint-box' }, '打开下面的链接完成创建'),
              link,
              statusText,
            ),
            h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消')),
          ));
          const poll = setInterval(async () => {
            try {
              const result = await api(`/api/channels/${platform}/register/${started.id}`);
              if (result.status === 'done') {
                clearInterval(poll);
                statusText.textContent = result.saved ? '已创建并接入' : '已创建，正在接入…';
                const fresh = await api('/api/channels');
                renderChannels(fresh.channels || []);
                setTimeout(() => { closeModal(); toast(`${label}已创建并接入`); }, 900);
              } else if (result.status === 'expired' || result.status === 'error') {
                clearInterval(poll);
                statusText.textContent = result.error || '二维码已过期，请重新生成';
                statusText.style.color = 'var(--red)';
              }
            } catch (err) {
              clearInterval(poll);
              statusText.textContent = err.message;
            }
          }, 2000);
        } catch (err) {
          toast(err.message, true);
        }
      },
    }, '扫码创建');
    function syncScanUi() {
      const platform = channelPlatform.value;
      const supported = platform === 'feishu' || platform === 'qq';
      scanButton.classList.toggle('hidden', !supported);
      scanButton.textContent = platform === 'qq' ? '扫码创建 QQ 机器人' : '扫码创建飞书应用';
    }
    syncScanUi();
    const channelList = h('div', { style: 'display:grid;gap:8px' });
    const parseChannelOptions = (text) => {
      const raw = String(text || '').trim();
      if (!raw) return {};
      try {
        return JSON.parse(raw);
      } catch {
        throw new Error('Koishi 配置必须是合法 JSON');
      }
    };
    const renderChannels = (channels) => {
      channelList.replaceChildren(
        ...(channels.length
          ? channels.map((item) => h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
            h('strong', {}, item.name),
            h('span', { class: 'muted small' }, `${item.transport} · ${item.transport === 'koishi' ? item.platform : '签名回调'}`),
            h('span', { class: 'muted small' }, item.deviceId ? `绑定：${deviceName(item.deviceId)}` : '跟随大脑'),
            h('span', { class: 'muted small' }, item.enabled ? '' : '已停用'),
            h('span', { class: 'spacer' }),
            item.transport === 'webhook'
              ? h('button', {
                class: 'ghost sm',
                onclick: () => copy(`${location.origin}/api/channels/${item.name}/inbound`).then(() => toast('入站地址已复制')),
              }, '复制入站地址')
              : null,
            h('button', {
              class: 'ghost sm',
              onclick: async (event) => {
                const button = event.currentTarget;
                button.disabled = true;
                try {
                  const result = await api(`/api/channels/${encodeURIComponent(item.name)}/test`, {
                    method: 'POST',
                    body: { text: `NutBot 渠道测试：${item.name}` },
                  });
                  toast(result.ok ? '测试消息已发送' : `发送失败：${result.reason || '未知错误'}`, !result.ok);
                } catch (err) {
                  toast(err.message, true);
                } finally {
                  button.disabled = false;
                }
              },
            }, '发测试'),
            h('button', {
              class: 'ghost sm',
              onclick: async () => {
                try {
                  await api(`/api/channels?name=${encodeURIComponent(item.name)}`, { method: 'DELETE' });
                  const fresh = await api('/api/channels');
                  renderChannels(fresh.channels || []);
                  toast(`已删除 ${item.name}`);
                } catch (err) {
                  toast(err.message, true);
                }
              },
            }, '删除'),
          ))
          : [h('div', { class: 'muted small' }, '还没有渠道。填下面的表单接入一个。')]),
      );
    };
    renderChannels(channelData.channels || []);
    const capabilities = voiceStatus.capabilities || { wake: false, ptt: false, speak: false };
    const capText = `唤醒 ${capabilities.wake ? '✓' : '✗'} · 按键说话 ${capabilities.ptt ? '✓' : '✗'} · 朗读 ${capabilities.speak ? '✓' : '✗'}`;
    const voiceStateText = !voiceStatus.supported
      ? '当前系统没有可用的语音能力'
      : voiceStatus.lastError
        ? `不可用：${voiceStatus.lastError}`
        : voiceStatus.running
          ? '监听中'
          : capabilities.wake
            ? '已关闭'
            : '未开启常驻监听（可用朗读/按键说话）';
    const tone = h('input', { id: 'set-tone', value: persona.tone });
    const boundaries = h('textarea', { id: 'set-boundaries' }, persona.boundaries);
    const systemPrompt = h('textarea', { id: 'set-system', placeholder: '追加到 agent 提示词的自定义内容（可选）' }, persona.systemPrompt);
    const preview = h('div', { class: 'persona-preview' }, personaPreview(harness.harness.profile.name, persona));

    const saveHarness = async () => {
      try {
        await api('/api/harness', {
          method: 'PUT',
          body: {
            name: name.value,
            persona: { name: personaName.value, tone: tone.value, boundaries: boundaries.value, systemPrompt: systemPrompt.value },
            identity: { userName: userName.value },
            proactive: { enabled: proactiveEnabled.checked },
          },
        });
        toast('已保存，正在同步到其它设备');
        state.bootstrap = await apiPublic('/api/bootstrap');
        renderChrome();
        render({ silent: true });
      } catch (err) {
        toast(err.message, true);
      }
    };

    const mode = menuSelect({
      value: config.policy.defaultMode || 'ask',
      options: [
        { value: 'allowlist', label: '白名单（推荐）' },
        { value: 'ask', label: '每次询问' },
        { value: 'full', label: '完全放行' },
      ],
    });
    const onMiss = menuSelect({
      value: config.policy.onMiss || 'ask',
      options: [
        { value: 'ask', label: '转人工批准' },
        { value: 'deny', label: '直接拒绝' },
      ],
    });
    const maxRuntime = h('input', { type: 'number', value: config.policy.maxRuntimeSec });
    const allow = h('textarea', { rows: '5' }, (config.policy.allow || []).join('\n'));
    const deny = h('textarea', { rows: '4' }, (config.policy.deny || []).join('\n'));

    const savePolicy = async () => {
      try {
        await api('/api/config', {
          method: 'PUT',
          body: {
            policy: {
              defaultMode: mode.value,
              onMiss: onMiss.value,
              maxRuntimeSec: Number(maxRuntime.value) || 900,
              allow: allow.value.split('\n').map((line) => line.trim()).filter(Boolean),
              deny: deny.value.split('\n').map((line) => line.trim()).filter(Boolean),
            },
          },
        });
        toast('策略已保存');
      } catch (err) {
        toast(err.message, true);
      }
    };

    const profileName = menuSelect({
      value: config.agent.defaultProfile,
      options: Object.keys(config.agent.profiles).map((key) => ({ value: key, label: key })),
    });
    const profiles = h('textarea', { rows: '8' }, JSON.stringify(config.agent.profiles, null, 2));
    const saveAgent = async () => {
      try {
        const parsed = JSON.parse(profiles.value);
        await api('/api/config', { method: 'PUT', body: { agent: { defaultProfile: profileName.value, profiles: parsed } } });
        toast('agent 配置已保存');
      } catch (err) {
        toast(err.message, true);
      }
    };

    const desktop = window.n0tsDesktop;
    if (desktop) {
      const current = desktop.getUpdateStatus ? await desktop.getUpdateStatus().catch(() => null) : null;
      if (current && state.update.status === 'idle') state.update = current;
    }
    const autoLaunch = h('input', { type: 'checkbox' });
    if (desktop) {
      desktop.getAutoLaunch().then((enabled) => { autoLaunch.checked = Boolean(enabled); }).catch(() => {});
    }

    return h(
      'div',
      {},
      h('div', { class: 'section-title' }, h('h2', {}, '你的助理')),
      h(
        'div',
        { class: 'card', style: 'display:grid;gap:14px' },
        h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
          h('div', { class: 'field' }, h('span', {}, '助手名字'), personaName),
          h('div', { class: 'field' }, h('span', {}, '你希望它怎么叫你'), userName),
        ),
        h('div', { class: 'field' }, h('span', {}, '性格（怎么说话）'), tone),
        h('div', { class: 'field' }, h('span', {}, '边界（什么不做）'), boundaries),
        h('div', { class: 'field' }, h('span', {}, '额外要求（一直生效）'), systemPrompt),
        h('details', { class: 'harness-advanced' },
          h('summary', {}, '高级：内部标识与主动交互'),
          h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr', 'margin-top': '10px' },
            h('div', { class: 'field' }, h('span', {}, 'Harness 名称（内部用）'), name),
            h('div', { class: 'field' }, h('span', {}, '主动找你'),
              h('label', { class: 'row small', style: 'height:38px;gap:8px' },
                proactiveEnabled,
                h('span', {}, proactiveEnabled.checked ? '开启（可随时关闭）' : '已关闭'),
              ),
            ),
          ),
        ),
        h('div', { class: 'field' }, h('span', {}, '注入给 agent 的样子'), preview),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: saveHarness }, '保存并同步')),
      ),
      h('p', { class: 'muted small' }, '这些内容存在共享状态里：在任意一台设备修改，几秒内所有设备都会变成同一个助手。'),

      h('div', { class: 'section-title' }, h('h2', {}, '浏览器')),
      (() => {
        // 只换这一张卡片：不要因为检测浏览器把整页（包括正在填的表单）重渲染。
        const makeCard = (status) => browserCardView(
          status,
          async (button) => {
            button.disabled = true;
            button.textContent = '检测中…';
            try {
              const next = await api('/api/browser/status');
              button.closest('.card')?.replaceWith(makeCard(next));
              toast(next.connected ? '浏览器已连接' : '还是没连上，按提示再试一次');
            } catch (err) {
              button.disabled = false;
              button.textContent = '重新检测';
              toast(err.message, true);
            }
          },
          async (button) => {
            button.disabled = true;
            button.textContent = '启动中…';
            try {
              const next = await api('/api/browser/start', { method: 'POST' });
              button.closest('.card')?.replaceWith(makeCard(next));
              toast(next.connected ? '浏览器已连接' : '桥接已启动，去扩展里点一下连接');
            } catch (err) {
              button.disabled = false;
              button.textContent = '启动桥接';
              toast(err.message, true);
            }
          },
        );
        return makeCard(browser);
      })(),

      h('div', { class: 'section-title' }, h('h2', {}, '语音')),
      h('div', { class: 'card', style: 'display:grid;gap:12px' },
        h('div', { class: 'row', style: 'gap:10px' },
          voiceEnabled,
          h('span', {}, '启用语音（常驻监听唤醒词）'),
          h('span', { class: 'spacer' }),
          h('span', { class: 'muted small' }, voiceStateText),
        ),
        h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
          h('div', { class: 'field' }, h('span', {}, '唤醒词（多个用逗号分隔）'), voiceWake),
          h('div', { class: 'field' }, h('span', {}, '识别语言'), voiceLang.el),
        ),
        h('div', { class: 'field' }, h('span', {}, '按住说话快捷键'), voiceHotkey),
        h('div', { class: 'field' }, h('span', {}, '语音回复'),
          h('label', { class: 'row small', style: 'height:38px;gap:8px' }, voiceSpeak, h('span', {}, '朗读助手回复')),
        ),
        h('div', { class: 'field' }, h('span', {}, '外部识别命令（跨平台，可选）'), voiceStt),
        h('div', { class: 'field' }, h('span', {}, '识别输出格式'), voiceFormat.el),
        h('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px' },
          h('span', { class: 'muted small' }, detectedEngines.length ? '检测到：' : '没有检测到常见离线识别器'),
          ...detectedEngines.map((item) => h('button', {
            class: 'ghost sm',
            title: item.note,
            onclick: () => {
              voiceStt.value = item.template;
              voiceFormat.set(item.format);
              toast(`已填入 ${item.name} 模板，记得把模型路径换成你自己的`);
            },
          }, item.name)),
          h('span', { class: 'spacer' }),
          h('button', {
            class: 'ghost sm',
            onclick: async (event) => {
              const button = event.currentTarget;
              button.disabled = true;
              try {
                const result = await api('/api/voice/test', {
                  method: 'POST',
                  body: { command: voiceStt.value, format: voiceFormat.value, seconds: 5 },
                });
                const count = (result.events || []).filter((item) => item.type === 'text' && item.text).length;
                if (result.ok) toast(`识别到 ${count} 句`);
                else toast(result.reason === 'timeout' ? '5 秒内没有识别到内容' : `命令没有输出识别结果${result.error ? `：${result.error}` : ''}`, true);
              } catch (err) {
                toast(err.message, true);
              } finally {
                button.disabled = false;
              }
            },
          }, '测试命令'),
        ),
        h('div', { class: 'field' }, h('span', {}, '外部朗读命令（跨平台，可选）'), voiceTts),
        h('div', { class: 'muted small' }, `${voiceStatus.engine || 'none'} · ${capText}${voiceStatus.reason ? ` · ${voiceStatus.reason}` : ''}`),
        h('div', { class: 'hint-box' }, 'Windows 自带离线中文语音（唤醒 + 识别 + 朗读）。macOS 自带 `say` 朗读，唤醒/识别需要外部引擎：在「外部识别命令」里填 sherpa-onnx 或 whisper.cpp 的命令即可，输出按行 JSON：{"type":"text","text":"..."}。声纹未启用，任何人喊唤醒词都能唤醒。按住快捷键（默认 Ctrl+Shift+Space）或聊天页「按住说话」可直接说话，不需要开启常驻语音。'),
        h('div', { class: 'row' },
          h('button', {
            class: 'primary',
            onclick: async () => {
              try {
                const result = await api('/api/voice/config', {
                  method: 'PUT',
                  body: {
                    enabled: voiceEnabled.checked,
                    wakeWord: voiceWake.value,
                    culture: voiceLang.value,
                    autoSpeak: voiceSpeak.checked,
                    hotkey: voiceHotkey.value,
                    sttCommand: voiceStt.value,
                    sttFormat: voiceFormat.value,
                    ttsCommand: voiceTts.value,
                  },
                });
                state.voice.hotkey = voiceHotkey.value.trim() || 'Ctrl+Shift+Space';
                toast(result.running ? '语音已开启，正在监听' : '语音设置已保存');
              } catch (err) {
                toast(err.message, true);
              }
            },
          }, '保存语音设置'),
        ),
      ),

      h('div', { class: 'section-title' }, h('h2', {}, '执行策略')),
      h(
        'div',
        { class: 'card', style: 'display:grid;gap:14px' },
        h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr 1fr' },
          h('div', { class: 'field' }, h('span', {}, '默认模式'), mode.el),
          h('div', { class: 'field' }, h('span', {}, '白名单未命中'), onMiss.el),
          h('div', { class: 'field' }, h('span', {}, '最长执行（秒）'), maxRuntime),
        ),
        h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
          h('div', { class: 'field' }, h('span', {}, '白名单（每行一个正则）'), allow),
          h('div', { class: 'field' }, h('span', {}, '危险命令黑名单'), deny),
        ),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: savePolicy }, '保存策略')),
      ),
      h('div', { class: 'hint-box' }, '默认 allowlist：命中白名单直接执行，其余转人工批准，黑名单直接拦截。它不是防定向攻击的边界，公网使用请配合 Tailscale 等组网。'),

      h('div', { class: 'section-title' }, h('h2', {}, 'Agent 命令模板')),
      h(
        'div',
        { class: 'card', style: 'display:grid;gap:14px' },
        h('div', { class: 'field' }, h('span', {}, '默认 profile'), profileName.el),
        h('div', { class: 'field' }, h('span', {}, 'profiles（{prompt} / {cwd} / {skill}）'), profiles),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: saveAgent }, '保存模板')),
      ),

      h('div', { class: 'section-title' }, h('h2', {}, '本机')),
      h(
        'div',
        { class: 'card' },
        h(
          'dl',
          { class: 'kv' },
          h('dt', {}, '设备'), h('dd', {}, `${config.local.deviceName} · ${config.local.platform}`),
          h('dt', {}, '模式'), h('dd', {}, config.local.mode === 'server' ? '服务器' : config.local.mode === 'client' ? '客户端（已连接服务器）' : '局域网直连'),
          h('dt', {}, '本机地址'), h('dd', { class: 'mono' }, config.local.endpoint),
          ...(config.local.server
            ? [h('dt', {}, '服务器'), h('dd', { class: 'mono' }, config.local.server.url || `端口 ${config.local.server.port}`)]
            : []),
          h('dt', {}, '数据目录'), h('dd', { class: 'mono' }, config.local.home),
          h('dt', {}, '同步间隔'), h('dd', {}, `${config.sync.intervalSec} 秒`),
          h('dt', {}, '版本'), h('dd', {}, `v${state.bootstrap.version}`),
        ),
        h('div', { class: 'row', style: 'margin-top:14px' },
          desktop ? h('label', { class: 'row small' }, autoLaunch, '开机自动启动') : null,
          h('button', { class: 'sm ghost', onclick: () => desktop?.openPath(config.local.home) }, '打开数据目录'),
          config.local.mode !== 'client'
            ? h('button', { class: 'sm ghost', onclick: () => openPair() }, '生成配对信息')
            : h('span', { class: 'muted small' }, '客户端模式下由服务器统一配对/加入'),
        ),
      ),
      h('div', { class: 'hint-box' }, 'harness.json 里的共享密钥是这个 Harness 的钥匙，不要提交到 Git、不要发给别人。'),

      h('div', { class: 'section-title' }, h('h2', {}, '备份')),
      backupCard(),

      h('div', { class: 'section-title' }, h('h2', {}, '诊断')),
      diagnoseCard(),

      h('div', { class: 'section-title' }, h('h2', {}, '软件更新')),
      updateCard(),

      h('div', { class: 'section-title' }, h('h2', {}, '关于')),
      h('div', { class: 'card about-card' },
        h('div', { class: 'about-row' }, h('span', {}, '产品'), h('strong', {}, 'NutBot（坚果助手）')),
        h('div', { class: 'about-row' }, h('span', {}, '版本'), h('strong', {}, state.bootstrap?.version || '0.0.1')),
        h('div', { class: 'about-row' }, h('span', {}, '你的助理'), h('strong', {}, harness.harness.profile.name || '坚果')),
        h('div', { class: 'about-note' }, '开源项目，源码与问题反馈都在 GitHub。'),
        h('div', { class: 'row' },
          h('a', {
            class: 'ghost sm',
            href: 'https://github.com/N0tsLabs/N0tsBot',
            target: '_blank',
            rel: 'noreferrer',
          }, 'GitHub 仓库'),
          h('button', {
            class: 'ghost sm',
            onclick: async () => {
              const ok = await copy(`NutBot ${state.bootstrap?.version || ''}`);
              toast(ok ? '已复制版本信息' : '复制失败', !ok);
            },
          }, '复制版本信息'),
        ),
      ),
    );
  },
};

function personaPreview(name, persona) {
  return `你是「${name}」，用户的跨设备个人助理。\n语气：${persona.tone}\n边界：${persona.boundaries}${persona.systemPrompt ? `\n补充要求：${persona.systemPrompt}` : ''}`;
}

function deviceName(id) {
  if (!id) return '自动';
  if (id === state.bootstrap?.device?.id) return `${state.bootstrap.device.name}（本机）`;
  const device = state.devices.find((item) => item.id === id);
  return device ? device.name : id;
}

function taskTable(tasks) {
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, h('th', {}, '状态'), h('th', {}, '任务'), h('th', {}, '设备'), h('th', {}, '时间'), h('th', {}, '耗时'))),
      h('tbody', {}, tasks.map((task) =>
        h('tr', { class: 'clickable', onclick: () => openTask(task.id, task.deviceId, Boolean(task.remote)) },
          h('td', {}, badge(task.status)),
          h('td', {}, h('div', { class: 'task-hit' }, h('span', { class: 'title' }, truncate(task.title, 60)), h('span', { class: 'id' }, task.id))),
          h('td', { class: 'muted small' }, deviceName(task.deviceId)),
          h('td', { class: 'muted small' }, fmtTime(task.createdAt)),
          h('td', { class: 'muted small', style: 'white-space:nowrap' }, fmtDuration(task.createdAt, task.finishedAt)),
        ),
      )),
    ),
  );
}

/* --------------------------------- 弹窗 --------------------------------- */

/**
 * 应用内的确认框，替代系统原生 confirm（原生弹窗在深色界面里很突兀，而且会阻塞渲染）。
 * 返回 Promise<boolean>。
 */
function confirmDialog({ title = '确认', message = '', detail = '', confirmText = '确定', cancelText = '取消', danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(value);
    };
    openModal(h('div', { class: 'confirm-box' },
      h('div', { class: 'confirm-head' }, h('h3', {}, title)),
      h('div', { class: 'confirm-body' },
        message ? h('p', { class: 'confirm-message' }, message) : null,
        detail ? h('p', { class: 'confirm-detail' }, detail) : null,
      ),
      h('div', { class: 'confirm-foot' },
        h('button', { class: 'ghost', onclick: () => finish(false) }, cancelText),
        h('button', { class: danger ? 'danger' : 'primary', onclick: () => finish(true) }, confirmText),
      ),
    ), { dismissable: true, className: 'confirm-host', onClose: () => finish(false) });
    setTimeout(() => document.querySelector('.confirm-foot button:last-child')?.focus(), 30);
  });
}

function openModal(content, options = {}) {
  closeModal();
  const root = $('#modal-root');
  root.classList.remove('hidden');
  const className = `modal${options.className ? ` ${options.className}` : ''}`;
  root.replaceChildren(h('div', { class: className, onclick: (event) => event.stopPropagation() }, content));
  root.onclick = () => (options.dismissable === false ? null : closeModal());
  state.modal = options;
  state.modalCleanup = options.onClose || null;
  return root;
}

function closeModal() {
  const root = $('#modal-root');
  if (root.classList.contains('hidden')) return;
  state.modalCleanup?.();
  state.modalCleanup = null;
  state.openTask = null;
  clearInterval(state.openTaskPoller);
  root.classList.add('hidden');
  root.replaceChildren();
}

async function openTask(id, deviceId, remote) {
  closeModal();
  const query = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
  let task;
  try {
    ({ task } = await api(`/api/tasks/${encodeURIComponent(id)}${query}`));
  } catch (err) {
    return toast(err.message, true);
  }

  const output = h('pre', { class: 'log' }, task.output || (TERMINAL.includes(task.status) ? '(无输出)' : '等待输出…'));
  const duration = fmtDuration(task.createdAt, task.finishedAt);
  const statusBox = h('div', {}, badge(task.status));
  const headBadge = h('div', {}, badge(task.status));
  state.openTask = { id: task.id, deviceId: task.deviceId, remote: Boolean(remote || task.remote), outputBox: output, statusBox, headBadge };

  const actions = h('div', { class: 'modal-foot' });
  if (task.status === 'awaiting_approval') {
    actions.append(h('button', { class: 'primary', onclick: async () => { await api(`/api/tasks/${task.id}/approve${query}`, { method: 'POST' }); toast('已批准'); refreshOpen(); } }, '批准执行'));
  }
  if (!TERMINAL.includes(task.status)) {
    actions.append(h('button', { class: 'danger', onclick: async () => { await api(`/api/tasks/${task.id}/cancel${query}`, { method: 'POST' }); toast('已取消'); refreshOpen(); } }, '取消'));
  }
  actions.append(h('button', {
    class: 'ghost',
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(task.output || '');
        toast('输出已复制');
      } catch {
        toast('复制失败', true);
      }
    },
  }, '复制输出'));
  actions.append(h('button', { class: 'ghost', onclick: closeModal }, '关闭'));

  const body = h(
    'div',
    { class: 'modal-body' },
    h(
      'dl',
      { class: 'kv' },
      h('dt', {}, '状态'), statusBox,
      h('dt', {}, '设备'), h('dd', {}, deviceName(task.deviceId) + (state.openTask.remote ? ' · 远程' : '')),
      h('dt', {}, '执行器'), h('dd', {}, task.executor),
      h('dt', {}, '创建'), h('dd', {}, fmtTime(task.createdAt)),
      ...(task.finishedAt ? [h('dt', {}, '结束'), h('dd', {}, `${fmtTime(task.finishedAt)} · exit ${task.exitCode ?? '-'}`)] : []),
      h('dt', {}, '耗时'), h('dd', { style: 'font-weight:600' }, duration),
      ...(task.error ? [h('dt', {}, '错误'), h('dd', { style: 'color:var(--red)' }, task.error)] : []),
      ...(task.policy ? [h('dt', {}, '策略'), h('dd', { class: 'muted small' }, `${task.policy} · ${task.policyReason || ''}`)] : []),
      ...(task.command ? [h('dt', {}, '命令'), h('dd', { class: 'mono small' }, task.command)] : []),
      ...(task.prompt ? [h('dt', {}, '提示'), h('dd', { class: 'muted small' }, truncate(task.prompt, 400))] : []),
    ),
    h('div', { class: 'field' }, h('span', {}, '输出'), output),
    ...(Array.isArray(task.blobs) && task.blobs.length
      ? [h('div', { class: 'field' },
          h('span', {}, `产物（${task.blobs.length}）`),
          h('div', { style: 'display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start' },
            ...task.blobs.map((blob) => {
              const safeName = String(blob.name || 'artifact');
              const src = `/api/blobs/${blob.sha}?token=${encodeURIComponent(state.token)}`;
              if (/\.(png|jpe?g|gif|webp)$/i.test(safeName)) {
                return h('div', {},
                  h('img', {
                    src,
                    alt: safeName,
                    loading: 'lazy',
                    title: '点击查看大图',
                    style: 'max-height:200px;max-width:280px;width:auto;border-radius:8px;cursor:zoom-in',
                    onclick: () => openImageViewer(src, safeName),
                  }),
                  h('div', { class: 'muted small', style: 'margin-top:4px' }, safeName),
                );
              }
              return h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' },
                h('a', {
                  class: 'chat-file-item',
                  href: src,
                  download: safeName,
                  title: `下载 ${safeName}`,
                },
                  h('span', { class: 'chat-file-icon' }, '📎'),
                  h('span', { class: 'chat-file-name' }, safeName),
                  h('span', { class: 'muted small' }, `${Math.max(1, Math.round((Number(blob.size) || 0) / 1024))} KB`),
                ),
                /\.(txt|md|json|jsonl|log|diff|patch|csv|xml|ya?ml|js|mjs|cjs|ts|tsx|py|html|css|sh|ps1)$/i.test(safeName)
                  ? h('button', {
                      class: 'sm ghost',
                      onclick: async () => {
                        try {
                          const text = await fetch(src).then((response) => response.text());
                          openModal(h('div', {},
                            h('div', { class: 'modal-head' }, h('h3', {}, safeName)),
                            h('div', { class: 'modal-body' }, h('pre', { class: 'log', style: 'max-height:65vh' }, text.slice(0, 200_000))),
                            h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '关闭')),
                          ));
                        } catch (err) {
                          toast(err.message, true);
                        }
                      },
                    }, '预览')
                  : null,
              );
            }),
          ),
        )]
      : []),
    h('div', { class: 'field' }, h('span', {}, '事件'), h('div', { class: 'task-events mono' },
      (task.events || []).slice(-20).map((event) => {
        const offset = Math.max(0, Math.round((Date.parse(event.at) - Date.parse(task.createdAt)) / 1000));
        return `${fmtClock(event.at)}  +${offset}s  ${event.type}`;
      }).join('\n'))),
  );

  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('div', { style: 'flex:1' }, h('h3', {}, task.title), h('div', { class: 'muted small mono' }, `${task.id} · 耗时 ${duration}`)), headBadge),
    body,
    actions,
  ));
  output.scrollTop = output.scrollHeight;

  if (state.openTask.remote && !TERMINAL.includes(task.status)) {
    state.openTaskPoller = setInterval(() => {
      if (state.openTask?.remote) refreshOpen();
    }, 1800);
  }

  async function refreshOpen() {
    if (!state.openTask) return;
    try {
      const { task: latest } = await api(`/api/tasks/${encodeURIComponent(id)}${query}`);
      updateOpenTaskStatus(latest);
      if (latest.output && state.openTask.outputBox) {
        const box = state.openTask.outputBox;
        const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
        box.textContent = latest.output;
        if (atBottom) box.scrollTop = box.scrollHeight;
      }
      if (latest.status === 'awaiting_approval' || !TERMINAL.includes(latest.status)) {
        /* 按钮状态变化留给下次打开，避免重建弹窗 */
      }
    } catch {
      /* ignore */
    }
  }
}

function updateOpenTaskStatus(task) {
  if (!state.openTask) return;
  state.openTask.statusBox.replaceChildren(badge(task.status), task.error ? h('div', { class: 'small', style: 'color:var(--red)' }, task.error) : '');
  state.openTask.headBadge.replaceChildren(badge(task.status));
}

function appendOutput(text) {
  const box = state.openTask?.outputBox;
  if (!box) return;
  if (box.textContent === '等待输出…') box.textContent = '';
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
  box.append(document.createTextNode(text));
  if (atBottom) box.scrollTop = box.scrollHeight;
}

/* -------------------------------- 各种表单 -------------------------------- */

function openProviderPicker() {
  state.modelQuery = '';
  render().then(() => setTimeout(() => $('#models-search')?.focus(), 60));
}

async function testDefaultModel(data) {
  if (!data.default) return toast('先选择一个模型', true);
  toast('正在测试…');
  try {
    const result = await api('/api/models/test', {
      method: 'POST',
      body: { providerId: data.default.provider, model: data.default.model },
    });
    toast(`连接正常 · ${result.latencyMs}ms`);
  } catch (err) {
    toast(err.message, true);
  }
}

async function openProviderDialog(providerId) {
  let provider;
  let summary;
  try {
    const [catalog, list] = await Promise.all([
      api(`/api/models/catalog?id=${encodeURIComponent(providerId)}`),
      api('/api/models'),
    ]);
    provider = catalog.providers.find((item) => item.id === providerId);
    summary = list.providers.find((item) => item.id === providerId);
    if (!provider) throw new Error('供应商不存在');
  } catch (err) {
    return toast(err.message, true);
  }

  const conf = summary || {};
  const key = h('input', {
    type: 'password',
    placeholder: conf.hasKey ? `已保存 ${conf.keyHint}，留空则不修改` : '粘贴 API Key',
  });
  const base = h('input', { value: provider.baseURL || provider.api || '' });
  const models = provider.models || [];
  const selected = (await api('/api/models')).default;
  // 自绘模型列表：原生的多行 select 在深色界面里非常突兀。
  let selectedModel = selected?.provider === providerId ? selected.model : models[0]?.id || '';
  const modelList = h('div', { class: 'model-options', role: 'listbox' },
    models.map((model) => h('button', {
      type: 'button',
      class: 'model-option',
      role: 'option',
      dataset: { id: model.id },
      onclick: () => {
        selectedModel = model.id;
        paintModels();
      },
    },
    h('span', { class: 'model-option-name' }, model.name),
    h('span', { class: 'model-option-id' }, model.id),
    )),
  );
  const paintModels = () => {
    for (const node of modelList.children) {
      const active = node.dataset.id === selectedModel;
      node.classList.toggle('active', active);
      node.setAttribute('aria-selected', String(active));
    }
  };
  paintModels();
  const status = h('span', { class: 'muted small' }, '');

  const test = async () => {
    status.textContent = '测试中…';
    try {
      const result = await api('/api/models/test', {
        method: 'POST',
        body: { providerId, apiKey: key.value || undefined, model: selectedModel },
      });
      status.textContent = `连接正常 · ${result.latencyMs}ms`;
      status.style.color = 'var(--green)';
    } catch (err) {
      status.textContent = err.message;
      status.style.color = 'var(--red)';
    }
  };

  const save = async () => {
    if (!key.value.trim() && !conf.hasKey) return toast('请先填写 API Key', true);
    try {
      await api('/api/models', {
        method: 'PUT',
        body: {
          provider: {
            id: providerId,
            name: provider.name,
            baseURL: base.value.trim(),
            custom: Boolean(provider.custom),
            ...(key.value.trim() ? { apiKey: key.value.trim() } : {}),
            ...(provider.custom && models.length ? { models } : {}),
          },
          makeDefault: { model: selectedModel },
        },
      });
      closeModal();
      toast('已保存并设为默认模型');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };

  openModal(h('div', {},
    h('div', { class: 'modal-head' },
      h('div', { style: 'flex:1' }, h('h3', {}, provider.name), h('div', { class: 'muted small' }, provider.id)),
      conf.configured ? h('span', { class: 'badge succeeded' }, '已配置') : null,
    ),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, 'API Key'), key),
      h('div', { class: 'field' }, h('span', {}, '接口地址'), base),
      h('div', { class: 'field' }, h('span', {}, '模型'), h('div', { class: 'model-picker' }, modelList)),
      h('div', { class: 'row' }, h('button', { class: 'sm', onclick: test }, '测试连接'), status),
      provider.doc ? h('div', { class: 'hint-box' }, '文档：', h('a', { href: provider.doc, target: '_blank', rel: 'noreferrer' }, provider.doc)) : null,
    ),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '取消'),
      h('button', { class: 'primary', onclick: save }, '保存并设为默认'),
    ),
  ));
}

function openCustomProvider() {
  const name = h('input', { placeholder: '比如：公司网关 / 本地 Ollama' });
  const base = h('input', { placeholder: 'https://api.example.com/v1' });
  const key = h('input', { type: 'password', placeholder: 'API Key（本地服务可留空）' });
  const modelId = h('input', { placeholder: '模型 ID，例如 llama3.1' });
  const kind = menuSelect({
    value: 'openai',
    options: [
      { value: 'openai', label: 'OpenAI 兼容（大多数）' },
      { value: 'anthropic', label: 'Anthropic 原生' },
      { value: 'google', label: 'Google Gemini' },
    ],
  });

  const submit = async () => {
    if (!name.value.trim()) return toast('给供应商起个名字', true);
    if (!base.value.trim()) return toast('填写接口地址', true);
    if (!modelId.value.trim()) return toast('填写模型 ID', true);
    try {
      await api('/api/models', {
        method: 'PUT',
        body: {
          provider: {
            id: `custom_${Date.now().toString(36)}`,
            name: name.value.trim(),
            baseURL: base.value.trim(),
            kind: kind.value,
            custom: true,
            ...(key.value.trim() ? { apiKey: key.value.trim() } : {}),
            models: [{ id: modelId.value.trim(), name: modelId.value.trim() }],
          },
          makeDefault: { model: modelId.value.trim() },
        },
      });
      closeModal();
      toast('自定义供应商已保存');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };

  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '自定义供应商')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '名称'), name),
      h('div', { class: 'field' }, h('span', {}, '接口地址'), base),
      h('div', { class: 'field' }, h('span', {}, 'API Key'), key),
      h('div', { class: 'field' }, h('span', {}, '模型 ID'), modelId),
      h('div', { class: 'field' }, h('span', {}, '协议'), kind.el),
      h('div', { class: 'hint-box' }, 'OpenAI 兼容：地址填到 /v1 或根路径均可，程序会自动尝试 /chat/completions。本地 Ollama 用 http://127.0.0.1:11434/v1。'),
    ),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '取消'),
      h('button', { class: 'primary', onclick: submit }, '保存'),
    ),
  ));
  name.focus();
}

function openPair() {
  const codeBox = h('div', { class: 'mono', style: 'font-size:24px;letter-spacing:0.16em;padding:8px 0' }, '生成中…');
  const payloadBox = h('div', { class: 'code-inline', style: 'display:block;padding:10px;word-break:break-all;white-space:pre-wrap' }, '…');
  const endpointBox = h('div', { class: 'muted small mono' }, '…');

  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '配对一台新电脑')),
    h('div', { class: 'modal-body' },
      h('p', { class: 'muted', style: 'margin:0' }, '在那台电脑上安装坚果助手，选择「加入已有 Harness」，粘贴下面的配对信息。10 分钟内有效，只能使用一次。'),
      codeBox,
      h('div', { class: 'field' }, h('span', {}, '配对信息（点按钮复制）'), payloadBox),
      h('div', { class: 'field' }, h('span', {}, '局域网地址'), endpointBox),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => copy(payloadBox.textContent).then(() => toast('已复制')) }, '复制配对信息')),
      h('div', { class: 'hint-box' }, '两台电脑需要在同一个局域网，或者通过 Tailscale 等组网互通。配对只交换加密后的 Harness 密钥，不经过任何第三方服务器。'),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '关闭')),
  ));

  api('/api/pair/start', { method: 'POST' })
    .then((data) => {
      codeBox.textContent = data.code;
      payloadBox.textContent = data.payload;
      endpointBox.textContent = data.endpoint;
    })
    .catch((err) => {
      codeBox.textContent = '生成失败';
      payloadBox.textContent = err.message;
    });
}

const PERSONA_PRESETS = {
  concise: {
    label: '简洁直接',
    tone: '简洁、直接，先给结论再给理由',
    boundaries: '不替用户做不可逆的决定；不确定时先问；执行有副作用的操作前说明影响',
  },
  warm: {
    label: '温和陪伴',
    tone: '温和、耐心，像熟悉的朋友一样说话',
    boundaries: '先理解再建议；不评判；不强行安慰',
  },
  professional: {
    label: '专业严谨',
    tone: '专业、严谨，给依据、边界和下一步',
    boundaries: '区分事实与推测；不确定就明确说不确定',
  },
  witty: {
    label: '幽默一点',
    tone: '轻松、有幽默感，但不过度',
    boundaries: '玩笑适可而止；正事不含糊',
  },
};

function editDevice(device) {
  const endpoint = h('input', { value: device.endpoint || '', placeholder: 'http://192.168.1.20:17890' });
  const name = h('input', { value: device.name });
  const submit = async () => {
    try {
      await api(`/api/devices/${device.id}`, { method: 'PATCH', body: { name: name.value, endpoint: endpoint.value } });
      toast('已保存');
      closeModal();
      await refreshDevices();
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '编辑设备')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '名称'), name),
      h('div', { class: 'field' }, h('span', {}, '地址'), endpoint),
      h('div', { class: 'hint-box' }, '设备换了 IP 或端口时改这里。地址必须是对方能访问到的局域网/Tailscale 地址。'),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消'), h('button', { class: 'primary', onclick: submit }, '保存')),
  ));
}

function openNameForm(current = '') {
  const input = h('input', { value: current, placeholder: '坚果' });
  const submit = async () => {
    const name = String(input.value || '').trim();
    if (!name) {
      toast('写一个称呼', true);
      return;
    }
    try {
      await api('/api/harness', { method: 'POST', body: { identity: { userName: name } } });
      closeModal();
      toast('记住了');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '我该怎么称呼你？')),
    h('div', { class: 'modal-body' }, h('div', { class: 'field' }, h('span', {}, '你的回答'), input)),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消'), h('button', { class: 'primary', onclick: submit }, '保存')),
  ));
  input.focus();
}

function openMemoryForm(prefillKey = '', current = '') {
  const isProfile = prefillKey.startsWith('profile/');
  const field = prefillKey.replace(/^profile\//, '');
  const question = isProfile ? PROFILE_QUESTIONS[field] || '想让它记住什么？' : '想让它记住什么？';
  const value = h('textarea', {
    rows: '3',
    value: current,
    placeholder: isProfile ? PROFILE_PLACEHOLDERS[field] || '' : '比如：下周三要交季度报告',
  });
  const submit = async () => {
    const text = String(value.value || '').trim();
    if (!text) {
      toast('写一句再保存', true);
      return;
    }
    try {
      if (isProfile) {
        await api('/api/memory', { method: 'POST', body: { key: prefillKey, value: text, tags: ['profile'] } });
      } else {
        await api('/api/memory/remember', { method: 'POST', body: { text } });
      }
      closeModal();
      toast('记住了，所有设备同步');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, question)),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '你的回答'), value),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消'), h('button', { class: 'primary', onclick: submit }, '保存')),
  ));
  value.focus();
}

function openScheduleForm() {
  const name = h('input', { placeholder: '每日构建检查' });
  const cron = h('input', { value: '0 9 * * *' });
  const command = h('textarea', { rows: '3', placeholder: 'git pull && npm run build' });
  const device = h('select', {}, h('option', { value: state.bootstrap?.device?.id }, `${state.bootstrap?.device?.name || '本机'}（本机）`), state.devices.filter((d) => !d.self).map((d) => h('option', { value: d.id }, d.name)));
  const submit = async () => {
    try {
      await api('/api/schedules', { method: 'POST', body: { name: name.value, cron: cron.value, executor: 'shell', command: command.value, deviceId: device.value } });
      closeModal();
      toast('已创建');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '新建定时任务')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '名称'), name),
      h('div', { class: 'field' }, h('span', {}, 'Cron（分 时 日 月 周）'), cron),
      h('div', { class: 'field' }, h('span', {}, '命令'), command),
      h('div', { class: 'field' }, h('span', {}, '在哪台设备执行'), device),
      h('div', { class: 'hint-box' }, '只会在选中的设备上执行一次。设备离线时不会自动改到别的机器上跑。'),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消'), h('button', { class: 'primary', onclick: submit }, '创建')),
  ));
}

function openSkillForm(skill = null) {
  const name = h('input', { value: skill?.name || '', placeholder: 'release-check', disabled: Boolean(skill) });
  const description = h('input', { value: skill?.description || '', placeholder: '一句话说明这个技能' });
  const executor = h('select', {}, ['agent', 'shell'].map((value) => h('option', { value, selected: (skill?.executor || 'agent') === value }, value)));
  const body = h('textarea', { rows: '9', placeholder: '给 agent 的提示内容…' }, skill?.body || '');
  const submit = async () => {
    try {
      await api('/api/skills', { method: 'PUT', body: { name: name.value.trim(), description: description.value, executor: executor.value, body: body.value } });
      closeModal();
      await refreshSkills();
      toast('已保存');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, skill ? '编辑技能' : '新建技能')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '名称'), name),
      h('div', { class: 'field' }, h('span', {}, '说明'), description),
      h('div', { class: 'field' }, h('span', {}, '执行器'), executor),
      h('div', { class: 'field' }, h('span', {}, '内容'), body),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消'), h('button', { class: 'primary', onclick: submit }, '保存')),
  ));
}

function openMcpForm() {
  const name = h('input', { placeholder: 'filesystem' });
  const transport = h('select', {}, ['stdio', 'http'].map((value) => h('option', { value }, value)));
  const command = h('input', { placeholder: 'npx' });
  const args = h('input', { placeholder: '-y,@modelcontextprotocol/server-filesystem,/path' });
  const url = h('input', { placeholder: 'https://example.com/mcp（http 类型）' });
  const submit = async () => {
    try {
      await api('/api/mcp', {
        method: 'PUT',
        body: {
          name: name.value.trim(),
          transport: transport.value,
          command: transport.value === 'stdio' ? command.value : '',
          args: transport.value === 'stdio' ? args.value.split(',').map((item) => item.trim()).filter(Boolean) : [],
          url: transport.value === 'http' ? url.value : '',
        },
      });
      closeModal();
      toast('已保存');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '添加 MCP 服务')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '名称'), name),
      h('div', { class: 'field' }, h('span', {}, '类型'), transport),
      h('div', { class: 'field' }, h('span', {}, '命令'), command),
      h('div', { class: 'field' }, h('span', {}, '参数（逗号分隔）'), args),
      h('div', { class: 'field' }, h('span', {}, 'URL'), url),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消'), h('button', { class: 'primary', onclick: submit }, '保存')),
  ));
}

/* -------------------------------- 工具函数 -------------------------------- */

function debounce(fn, wait) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function stringify(value) {
  if (value === null || value === undefined) return '—';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = h('textarea', { style: 'position:fixed;opacity:0' }, text);
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    return true;
  }
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeModal();
});

/**
 * 复制统一走 Clipboard API。
 * 原生 Ctrl+C 在 Windows 上会同时写 CF_TEXT/CF_UNICODETEXT，某些接收方
 * 会按 ANSI 读取从而出现乱码；这里直接用 writeText 写 UTF-16。
 */
document.addEventListener('copy', (event) => {
  const text = String(window.getSelection?.() || '');
  if (!text) return;
  event.preventDefault();
  void navigator.clipboard.writeText(text).catch(() => {
    const area = h('textarea', { style: 'position:fixed;opacity:0' });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  });
});

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const token = $('#token-input').value.trim();
  const error = $('#login-error');
  error.textContent = '';
  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || '令牌无效');
    storeToken(token);
    showApp();
    await refreshAll();
    connectEvents();
    navigate('assistant');
  } catch (err) {
    error.textContent = err.message;
  }
});

/* ------------------------------- 首次引导 ------------------------------- */

const wizard = {
  mode: null,
  step: 0,
  busy: false,
  timer: null,
  providers: null,
  providerQuery: '',
  providerModels: [],
  selectedProvider: null,
  customMode: false,
  data: {
    name: '坚果',
    userName: '',
    persona: 'concise',
    proactive: true,
    deviceName: '',
    model: { providerId: '', providerName: '', apiKey: '', model: '', baseURL: '', kind: 'openai', custom: false },
    join: { endpoint: '', code: '', pairing: '' },
    server: { url: '', password: '' },
  },
};

const WIZARD_STEPS = {
  create: [
    ['name', '先给它起个名字', '以后它会用这个名字介绍自己。'],
    ['nickname', '它该怎么称呼你？', '这个昵称会随 Harness 同步到所有设备。'],
    ['persona', '你希望它是什么性格？', '之后可以随时在设置里修改。'],
    ['proactive', '要不要让它主动找你？', '默认开启，会遵守静默时段和每日上限。'],
    ['model', '接入一个模型', '选供应商、填 API Key；也可以先跳过。'],
    ['confirm', '准备就绪', '确认一下，马上开始。'],
  ],
  join: [
    ['discover', '找到另一台电脑', '同一局域网会自动发现；也可以手动填地址。'],
    ['code', '输入配对码', '在另一台电脑的「设备 → 配对一台新电脑」里生成。'],
    ['confirm', '准备加入', '确认后拉取人格、记忆与配置。'],
  ],
  server: [
    ['address', '服务器地址', '例如 http://1.2.3.4:17890 或 https://bot.example.com'],
    ['password', '服务器密码', '服务器第一次启动时设置的那个。'],
    ['confirm', '准备连接', '确认后从服务器拉取整个 Harness。'],
  ],
};

function renderWizard() {
  const card = $('#wizard-card');
  if (!card) return;
  clearInterval(wizard.timer);
  wizard.timer = null;

  if (!wizard.mode) {
    card.replaceChildren(modeStep());
    return;
  }

  const steps = WIZARD_STEPS[wizard.mode];
  const current = steps[wizard.step];
  const progress = h('div', { class: 'wizard-progress' },
    steps.map((_, index) => h('i', { class: index < wizard.step ? 'done' : index === wizard.step ? 'active' : '' })),
  );
  const body = wizardBody(current[0]);

  const back = h('button', {
    class: 'ghost',
    onclick: () => {
      if (wizard.step === 0) {
        wizard.mode = null;
        wizard.step = 0;
      } else {
        wizard.step -= 1;
      }
      renderWizard();
    },
  }, wizard.step === 0 ? '返回' : '上一步');

  const isLast = wizard.step === steps.length - 1;
  const next = h('button', {
    class: 'primary',
    disabled: wizard.busy,
    onclick: () => wizardNext(false),
  }, isLast ? '完成' : '下一步');

  const actions = h('div', { class: 'wizard-actions' }, back, h('span', { class: 'spacer' }));
  if (current[0] === 'model') {
    actions.append(h('button', { class: 'ghost', onclick: () => { wizard.data.model.apiKey = ''; wizardNext(true); } }, '稍后配置'));
  }
  actions.append(next);

  card.replaceChildren(progress, h('h1', { class: 'wizard-title' }, current[1]), h('p', { class: 'wizard-sub' }, current[2]), h('div', { class: 'wizard-body' }, body), actions);

  if (current[0] === 'model') {
    ensureProviders().catch((err) => toast(err.message, true));
  }
  if (current[0] === 'discover') startDiscoverPolling();
}

function modeStep() {
  const choice = (icon, title, desc, mode) =>
    h('button', { type: 'button', onclick: () => { wizard.mode = mode; wizard.step = 0; renderWizard(); } },
      h('span', { class: 'choice-icon' }, icon),
      h('strong', {}, title),
      h('span', {}, desc),
    );

  return h('div', { class: 'wizard-body' },
    h('div', { class: 'row', style: 'gap:12px;margin-bottom:4px' },
      h('span', { style: 'font-size:34px' }, '🥜'),
      h('div', {},
        h('h1', { class: 'wizard-title', style: 'font-size:24px' }, '坚果助手'),
        h('p', { class: 'wizard-sub', style: 'margin-top:4px' }, '一个 Harness，所有电脑。先决定这台设备怎么开始。'),
      ),
    ),
    h('div', { class: 'wizard-choice' },
      choice('✦', '创建新 Harness', '第一次使用，设置名字、性格和模型。', 'create'),
      choice('⇄', '配对加入', '另一台电脑已在用，自动发现并配对。', 'join'),
      choice('☁', '连接服务器', '填地址和密码，接入设备集群。', 'server'),
    ),
    h('p', { class: 'muted small' }, '加入之后，人格、配置、记忆、技能、定时任务在每台电脑上都是同一份。'),
  );
}

function wizardBody(id) {
  if (id === 'name') {
    const input = h('input', { value: wizard.data.name, placeholder: '比如：坚果、小助手、Jarvis', oninput: (event) => { wizard.data.name = event.target.value; } });
    setTimeout(() => input.focus(), 30);
    return [h('div', { class: 'field' }, h('span', {}, '助手名字'), input)];
  }

  if (id === 'nickname') {
    const input = h('input', { value: wizard.data.userName, placeholder: '它该怎么称呼你', oninput: (event) => { wizard.data.userName = event.target.value; } });
    setTimeout(() => input.focus(), 30);
    return [h('div', { class: 'field' }, h('span', {}, '你的昵称'), input), h('div', { class: 'hint-box' }, '之后可以在设置里改；所有设备看到的是同一个称呼。')];
  }

  if (id === 'persona') {
    const cards = Object.entries(PERSONA_PRESETS).map(([key, value]) =>
      h('button', {
        type: 'button',
        class: `radio-card${wizard.data.persona === key ? ' active' : ''}`,
        onclick: () => { wizard.data.persona = key; renderWizard(); },
      }, h('strong', {}, value.label), h('span', {}, value.tone)),
    );
    return [h('div', { class: 'radio-cards' }, cards)];
  }

  if (id === 'proactive') {
    const checked = wizard.data.proactive !== false;
    const toggle = h('input', { type: 'checkbox', checked, onchange: (event) => { wizard.data.proactive = event.target.checked; } });
    return [
      h('label', { class: 'row', style: 'gap:10px;font-size:15px' }, toggle, h('span', {}, '允许它主动找我（默认开启）')),
      h('div', { class: 'hint-box' }, '主动消息会遵守静默时段（23:00–08:00）与每日上限；随时可以在设置里关闭。'),
    ];
  }

  if (id === 'model') return modelStep();

  if (id === 'discover') {
    const endpoint = h('input', { id: 'wizard-endpoint', value: wizard.data.join.endpoint, placeholder: 'http://192.168.1.5:17890', oninput: (event) => { wizard.data.join.endpoint = event.target.value; } });
    return [
      h('div', { class: 'field' },
        h('span', {}, '附近的设备（自动发现）'),
        h('div', { id: 'wizard-nearby', class: 'nearby-list' }, h('div', { class: 'muted small' }, '正在搜索同一局域网的设备…')),
      ),
      h('div', { class: 'field' },
        h('span', {}, '或者手动填写地址'),
        h('div', { class: 'row', style: 'gap:8px' }, endpoint,
          h('button', { class: 'ghost', title: '仅局域网主设备支持；服务器请用「连接服务器」+密码', onclick: () => requestNearbyJoin(wizard.data.join.endpoint) }, '请求加入'),
        ),
      ),
      h('div', { class: 'hint-box' }, '局域网主设备可以直接「请求加入」，对方会在「设备」页点允许；服务器没有交互界面，请返回上一步选「连接服务器」，用地址 + 密码加入。'),
    ];
  }

  if (id === 'code') {
    const code = h('input', { value: wizard.data.join.code, placeholder: '例如 K7M2-9QXA', oninput: (event) => { wizard.data.join.code = event.target.value; } });
    const device = h('input', { value: wizard.data.deviceName, placeholder: '这台电脑的名字（可选）', oninput: (event) => { wizard.data.deviceName = event.target.value; } });
    const pairing = h('textarea', { rows: '2', placeholder: '（可选）粘贴完整配对信息，会自动覆盖地址和配对码', oninput: (event) => { wizard.data.join.pairing = event.target.value; } });
    setTimeout(() => code.focus(), 30);
    return [
      h('div', { class: 'field' }, h('span', {}, `目标设备：${wizard.data.join.endpoint || '未选择'}`), code),
      h('div', { class: 'field' }, h('span', {}, '这台电脑的名字'), device),
      h('div', { class: 'field' }, h('span', {}, '或者粘贴配对信息'), pairing),
    ];
  }

  if (id === 'address') {
    const input = h('input', { value: wizard.data.server.url, placeholder: 'http://1.2.3.4:17890', oninput: (event) => { wizard.data.server.url = event.target.value; } });
    setTimeout(() => input.focus(), 30);
    return [h('div', { class: 'field' }, h('span', {}, '服务器地址'), input)];
  }

  if (id === 'password') {
    const input = h('input', { type: 'password', value: wizard.data.server.password, placeholder: '服务器密码', oninput: (event) => { wizard.data.server.password = event.target.value; } });
    setTimeout(() => input.focus(), 30);
    return [h('div', { class: 'field' }, h('span', {}, '密码'), input), h('div', { class: 'hint-box' }, '密码只用于加入握手，不会明文保存或传输。')];
  }

  return [confirmStep()];
}

async function ensureProviders() {
  if (wizard.providers) return;
  if (wizard.loadingProviders) return wizard.loadingProviders;
  wizard.loadingProviders = (async () => {
    const data = await apiPublic('/api/setup/catalog?limit=300');
    wizard.providers = data.providers || [];
    if (!wizard.selectedProvider && !wizard.customMode) {
      await selectProvider('deepseek').catch(() => {});
      if (!wizard.selectedProvider && !wizard.customMode) renderWizard();
    }
  })();
  try {
    await wizard.loadingProviders;
  } finally {
    wizard.loadingProviders = null;
  }
}

async function selectProvider(id) {
  const data = await apiPublic(`/api/setup/catalog?provider=${encodeURIComponent(id)}`);
  const provider = data.provider;
  wizard.selectedProvider = provider;
  wizard.customMode = false;
  wizard.providerModels = provider.models || [];
  const keepModel = wizard.data.model.providerId === provider.id ? wizard.data.model.model : '';
  wizard.data.model = {
    ...wizard.data.model,
    providerId: provider.id,
    providerName: provider.name,
    baseURL: '',
    kind: provider.kind || 'openai',
    custom: false,
    model: keepModel || provider.models?.[0]?.id || '',
  };
  renderWizard();
}

function modelStep() {
  const search = h('input', { class: 'wizard-provider-search', placeholder: '搜索供应商，例如 deepseek / openai / claude', value: wizard.providerQuery });

  const list = h('div', { class: 'wizard-providers' });
  const renderList = () => {
    if (!wizard.providers) {
      list.replaceChildren(h('div', { class: 'muted small', style: 'padding:8px' }, '加载供应商目录…'));
      return;
    }
    const query = wizard.providerQuery.trim().toLowerCase();
    const items = wizard.providers
      .filter((provider) => !query || provider.name.toLowerCase().includes(query) || provider.id.includes(query))
      .slice(0, 12);
    list.replaceChildren(
      ...items.map((provider) =>
        h('div', {
          class: `wizard-provider${wizard.selectedProvider?.id === provider.id ? ' active' : ''}`,
          onclick: () => { selectProvider(provider.id).catch((err) => toast(err.message, true)); },
        },
          h('span', {}, provider.name),
          h('span', { class: 'meta' }, `${provider.modelCount} 个模型`),
        ),
      ),
    );
  };
  search.addEventListener('input', () => { wizard.providerQuery = search.value; renderList(); });
  if (!wizard.providers) ensureProviders().then(renderList).catch(() => renderList());
  else renderList();

  const parts = [h('div', { class: 'field' }, h('span', {}, '供应商'), search, list)];

  if (wizard.customMode) {
    const name = h('input', { value: wizard.data.model.providerName || '', placeholder: '供应商名称，例如公司网关', oninput: (event) => { wizard.data.model.providerName = event.target.value; } });
    const base = h('input', { value: wizard.data.model.baseURL || '', placeholder: 'https://api.example.com/v1', oninput: (event) => { wizard.data.model.baseURL = event.target.value; } });
    const modelId = h('input', { value: wizard.data.model.model || '', placeholder: '模型 ID，例如 llama3.1', oninput: (event) => { wizard.data.model.model = event.target.value; } });
    parts.push(
      h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
        h('div', { class: 'field' }, h('span', {}, '名称'), name),
        h('div', { class: 'field' }, h('span', {}, '接口地址'), base),
      ),
      h('div', { class: 'field' }, h('span', {}, '模型 ID'), modelId),
    );
  } else if (wizard.selectedProvider) {
    const models = wizard.providerModels;
    const select = h('select', {
      onchange: (event) => { wizard.data.model.model = event.target.value; },
    }, models.map((model) => h('option', { value: model.id, selected: model.id === wizard.data.model.model }, `${model.name} · ${model.id}`)));
    parts.push(h('div', { class: 'field' }, h('span', {}, '模型'), select));
  }

  const key = h('input', { type: 'password', value: wizard.data.model.apiKey || '', placeholder: '粘贴 API Key', oninput: (event) => { wizard.data.model.apiKey = event.target.value; } });
  const status = h('span', { class: 'muted small' }, '');
  const test = h('button', {
    class: 'sm',
    onclick: async () => {
      if (!wizard.data.model.apiKey) return toast('先填 API Key', true);
      status.textContent = '测试中…';
      status.style.color = 'var(--text-dim)';
      try {
        const m = wizard.data.model;
        const result = await apiPublic('/api/setup/test', {
          method: 'POST',
          body: { providerId: m.providerId, apiKey: m.apiKey, model: m.model, baseURL: m.baseURL, providerName: m.providerName, kind: m.kind, custom: m.custom },
        });
        status.textContent = `连接正常 · ${result.latencyMs}ms`;
        status.style.color = 'var(--green)';
      } catch (err) {
        status.textContent = err.message;
        status.style.color = 'var(--red)';
      }
    },
  }, '测试连接');

  parts.push(
    h('div', { class: 'field' }, h('span', {}, 'API Key'), key),
    h('div', { class: 'row' }, test, status,
      h('span', { class: 'spacer' }),
      h('button', { class: 'ghost sm', onclick: () => {
        wizard.customMode = !wizard.customMode;
        if (wizard.customMode) {
          wizard.selectedProvider = null;
          wizard.data.model = { ...wizard.data.model, providerId: `custom_${Date.now().toString(36)}`, providerName: '自定义', baseURL: '', custom: true, kind: 'openai', model: '' };
        }
        renderWizard();
      } }, wizard.customMode ? '选择内置供应商' : '自定义地址'),
    ),
    h('div', { class: 'hint-box' }, 'Key 只会保存在你的 Harness 里；API 只返回掩码。可以先跳过，之后在「模型」页配置。'),
  );

  return parts;
}

function confirmStep() {
  const preset = PERSONA_PRESETS[wizard.data.persona] || PERSONA_PRESETS.concise;
  const model = wizard.data.model;
  const rows = [['方式', wizard.mode === 'create' ? '创建新 Harness' : wizard.mode === 'join' ? '配对加入' : '连接服务器']];
  if (wizard.mode === 'create') {
    rows.push(['助手', wizard.data.name || '坚果'], ['称呼', wizard.data.userName || '未填写'], ['性格', preset.label], ['主动交互', wizard.data.proactive === false ? '关闭' : '开启']);
    rows.push(['模型', model.apiKey && model.model ? `${model.providerName || model.providerId} / ${model.model}` : '稍后配置']);
  } else if (wizard.mode === 'join') {
    rows.push(['设备', wizard.data.join.endpoint || '未选择'], ['配对码', wizard.data.join.code ? '已填写' : '使用配对信息']);
  } else {
    rows.push(['服务器', wizard.data.server.url]);
  }
  return h('div', { class: 'wizard-summary' }, rows.map(([label, value]) => h('div', {}, h('span', {}, label), h('span', {}, value))));
}

/** 附近设备免配对码加入：发出请求后等对方点允许。 */
async function requestNearbyJoin(endpoint) {
  const target = String(endpoint || '').trim();
  if (!/^https?:\/\//i.test(target)) return toast('先选择附近的设备，或填写地址', true);
  toast('已发出请求，请在另一台电脑的「设备」页点允许');
  try {
    const result = await apiPublic('/api/pair/nearby', {
      method: 'POST',
      body: { endpoint: target, deviceName: wizard.data.deviceName.trim() },
    });
    clearInterval(wizard.timer);
    storeToken(result.uiToken);
    toast('已加入');
    await boot();
  } catch (err) {
    toast(err.message, true);
  }
}

async function startDiscoverPolling() {
  const box = () => $('#wizard-nearby');
  const refresh = async () => {
    const target = box();
    if (!target) return;
    try {
      const data = await apiPublic('/api/bootstrap');
      const list = (data.nearby || []).filter((device) => device.mode !== 'client');
      if (!list.length) {
        target.replaceChildren(h('div', { class: 'muted small' }, '没有发现设备。确认另一台已打开、在同一局域网，并允许了防火墙。'));
        return;
      }
      target.replaceChildren(
        ...list.map((device) => {
          const isServer = device.mode === 'server';
          const actions = isServer
            ? [h('button', {
                class: 'sm primary',
                onclick: () => {
                  wizard.mode = 'server';
                  wizard.step = 0;
                  wizard.data.server.url = device.endpoint;
                  renderWizard();
                },
              }, '连接服务器')]
            : [
                h('button', {
                  class: 'sm',
                  onclick: () => {
                    wizard.data.join.endpoint = device.endpoint;
                    wizard.step += 1;
                    renderWizard();
                  },
                }, '选择'),
                h('button', {
                  class: 'sm primary',
                  onclick: () => requestNearbyJoin(device.endpoint),
                }, '请求加入'),
              ];
          return h('div', { class: 'nearby-item' },
            h('div', { style: 'flex:1;min-width:0' },
              h('strong', {}, device.name),
              h('div', { class: 'muted small' }, `${device.platform} · ${device.endpoint}${isServer ? ' · 服务器' : ''}`),
            ),
            ...actions,
          );
        }),
      );
    } catch {
      /* 忽略轮询错误 */
    }
  };
  await refresh();
  wizard.timer = setInterval(refresh, 3000);
}

function wizardNext(skip = false) {
  if (wizard.busy) return;
  const steps = WIZARD_STEPS[wizard.mode];
  const current = steps[wizard.step][0];
  const error = skip ? '' : validateWizardStep(current);
  if (error) return toast(error, true);

  if (wizard.step < steps.length - 1) {
    wizard.step += 1;
    renderWizard();
    return;
  }
  void finishWizard();
}

function validateWizardStep(id) {
  if (id === 'name' && !wizard.data.name.trim()) return '给助手起个名字';
  if (id === 'discover' && !wizard.data.join.endpoint.trim() && !wizard.data.join.pairing.trim()) return '选择附近的设备，或填写地址';
  if (id === 'code' && !wizard.data.join.code.trim() && !wizard.data.join.pairing.trim()) return '填写配对码或配对信息';
  if (id === 'address' && !/^https?:\/\//i.test(wizard.data.server.url.trim())) return '地址需要以 http:// 或 https:// 开头';
  if (id === 'password' && !wizard.data.server.password) return '填写服务器密码';
  if (id === 'model' && wizard.data.model.apiKey && !wizard.data.model.model) return '选择一个模型，或清空 Key 跳过';
  if (id === 'model' && !wizard.customMode && !wizard.selectedProvider) return '先选择一个供应商，或点「稍后配置」';
  return '';
}

async function finishWizard() {
  if (wizard.busy) return;
  wizard.busy = true;
  const preset = PERSONA_PRESETS[wizard.data.persona] || PERSONA_PRESETS.concise;
  const model = wizard.data.model;
  try {
    let result;
    if (wizard.mode === 'create') {
      result = await apiPublic('/api/harness/init', {
        method: 'POST',
        body: {
          name: wizard.data.name.trim() || '坚果',
          userName: wizard.data.userName.trim(),
          deviceName: wizard.data.deviceName.trim(),
          persona: { tone: preset.tone, boundaries: preset.boundaries },
          proactive: { enabled: wizard.data.proactive !== false },
          model: model.apiKey && model.model
            ? {
                providerId: model.providerId,
                providerName: model.providerName,
                apiKey: model.apiKey,
                model: model.model,
                baseURL: model.baseURL,
                kind: model.kind,
                custom: model.custom,
                models: wizard.providerModels,
              }
            : undefined,
        },
      });
    } else if (wizard.mode === 'join') {
      result = await apiPublic('/api/pair/join', {
        method: 'POST',
        body: {
          pairing: wizard.data.join.pairing.trim(),
          endpoint: wizard.data.join.endpoint.trim(),
          code: wizard.data.join.code.trim(),
          deviceName: wizard.data.deviceName.trim(),
        },
      });
    } else {
      result = await apiPublic('/api/server/join', {
        method: 'POST',
        body: { serverUrl: wizard.data.server.url.trim(), password: wizard.data.server.password, deviceName: wizard.data.deviceName.trim() },
      });
    }
    clearInterval(wizard.timer);
    storeToken(result.uiToken);
    toast('配置完成');
    wizard.busy = false;
    await boot();
  } catch (err) {
    wizard.busy = false;
    toast(err.message, true);
    renderWizard();
  }
}

window.addEventListener('hashchange', () => {
  const route = location.hash.slice(1) || 'assistant';
  if (route !== state.route) navigate(route, { push: false });
});

// 左下角「设备 ›」：只绑一次，跳到设备页
document.getElementById('online-more')?.addEventListener('click', () => { location.hash = '#devices'; });

window.addEventListener('keydown', (event) => {
  if (state.route !== 'assistant' || event.repeat) return;
  if (!matchesHotkey(event, state.voice.hotkey)) return;
  event.preventDefault();
  startPushToTalk();
});

window.addEventListener('keyup', (event) => {
  if (state.route !== 'assistant') return;
  if (!matchesHotkey(event, state.voice.hotkey)) return;
  event.preventDefault();
  stopPushToTalk();
});

window.addEventListener('blur', () => stopPushToTalk());

$('#nav').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-route]');
  if (button) navigate(button.dataset.route);
});

window.n0tsDesktop?.onPairLink?.((link) => {
  try {
    const url = new URL(link);
    if (state.bootstrap?.initialized) return;
    wizard.data.join.endpoint = url.searchParams.get('endpoint') || '';
    wizard.data.join.code = url.searchParams.get('code') || '';
    wizard.data.join.pairing = '';
    showWizard('join');
    wizard.step = 1;
    renderWizard();
  } catch {
    /* ignore */
  }
});

boot();
