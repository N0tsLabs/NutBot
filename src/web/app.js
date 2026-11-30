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
const MODE_LABELS = {
  server: '主机模式',
  client: '客户端模式',
  peer: '单机模式',
  local: '单机模式',
};
function modeLabel(mode) {
  return MODE_LABELS[String(mode || '')] || '单机模式';
}
const PLATFORM_LABELS = {
  win32: 'Windows',
  darwin: 'macOS',
  android: 'Android',
  linux: 'Linux',
};
function platformLabel(platform) {
  return PLATFORM_LABELS[String(platform || '').toLowerCase()] || String(platform || '未知');
}
const SCHEDULE_STATUS = {
  ran: '已触发',
  queued: '已排队',
  running: '执行中',
  succeeded: '成功',
  failed: '失败',
  timeout: '超时',
  rejected: '已拦截',
  canceled: '已取消',
};
const ROUTES = [
  ['assistant', '对话'],
  ['automation', '自动化'],
  ['memory', '记忆'],
  ['connect', '连接'],
  ['settings', '设置'],
];

const PAGE_META = {
  assistant: ['对话', '和它说一句话，它自己决定做什么'],
  connect: ['连接', '设备与渠道：把手机、电脑和 IM 接进来'],
  memory: ['记忆', '它记住的关于你的事，所有设备同步'],
  automation: ['自动化', '定时任务、技能与 MCP 配置'],
  settings: ['设置', '助理、安全、备份与关于'],
  devices: ['设备', '当前接入的设备与在线状态'],
  channels: ['渠道', '把助手接进 QQ、飞书、企业微信、Telegram'],
  models: ['模型', '选择供应商、填入 Key，或完全自定义'],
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
  opencode: 'OpenCode',
  permission: 'OpenCode 授权',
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
  tasksLoading: false,
  memoryQuery: '',
  memoryTab: 'you',
  modelQuery: '',
  connectTab: 'devices',
  settingsTab: 'common',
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
    pendingOpenId: '',
    pendingPick: {},
    pendingDraft: {},
    pendingCollapsed: false,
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

const SIDEBAR_KEY = 'n0ts.sidebarCollapsed';
function applySidebarCollapsed(collapsed, persist = true) {
  const app = $('#app');
  if (!app) return;
  app.classList.toggle('sidebar-collapsed', Boolean(collapsed));
  const button = $('#sidebar-collapse');
  if (button) {
    button.textContent = collapsed ? '»' : '«';
    button.title = collapsed ? '展开侧边栏' : '折叠侧边栏';
  }
  if (persist) localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
}
function toggleSidebar() {
  applySidebarCollapsed(!$('#app')?.classList.contains('sidebar-collapsed'));
}
$('#sidebar-collapse')?.addEventListener('click', toggleSidebar);
applySidebarCollapsed(localStorage.getItem(SIDEBAR_KEY) === '1', false);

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

/** 设置里的开关统一用滑块，避免原生复选框在暗色界面里显得突兀。 */
function switchInput(attrs = {}) {
  return h('input', { ...attrs, type: 'checkbox', class: `switch ${attrs.class || ''}`.trim() });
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
  await Promise.allSettled([
    refreshDevices(),
    refreshSkills(),
    refreshOnlineDevices(),
    refreshOutbox(),
    api('/api/config').then((data) => { state.workspace = data.workspace || data.workspaceDefault || ''; }).catch(() => {}),
  ]);
  renderChrome();
  clearInterval(state.onlineTimer);
  state.onlineTimer = setInterval(refreshOnlineDevices, 10_000);
  clearInterval(state.outboxTimer);
  state.outboxTimer = setInterval(refreshOutbox, 15_000);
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

/** IP + 端口 + 平台相同，基本就是同一台机器（重装/重新加入留下的重复记录）。 */
function endpointKey(device) {
  try {
    const url = new URL(String(device?.endpoint || ''));
    return `${url.hostname.toLowerCase()}:${url.port || 'default'}`;
  } catch {
    return '';
  }
}

/** 同一台机器只保留一条；有本机/在线/服务器优先。 */
function dedupeDevices(devices = []) {
  const grouped = new Map();
  for (const device of devices) {
    // 没有地址的旧记录既不能连也不能同步，直接不显示。
    if (!device.endpoint && !device.self) continue;
    // 只合并「同一个地址 + 同一平台」的重复记录；同机的 server/client 是不同端口，保留。
    const endpoint = endpointKey(device);
    const key = endpoint ? `host:${endpoint}:${device.platform || 'unknown'}` : `id:${device.id}`;
    const previous = grouped.get(key);
    if (!previous) {
      grouped.set(key, device);
      continue;
    }
    const rank = (item) => (item.self ? 4 : 0) + (item.online ? 2 : 0) + (item.role === 'server' ? 1 : 0);
    if (rank(device) > rank(previous)) grouped.set(key, device);
  }
  return [...grouped.values()];
}

async function refreshDevices() {
  try {
    const { devices } = await api('/api/devices');
    state.devices = dedupeDevices(devices);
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
    if (data.devices) state.devices = dedupeDevices(data.devices);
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

/** 输入框上方：后台还在跑的任务，点一下直接切过去。 */
function renderRunningTasks() {
  const box = $('#running-tasks');
  if (!box) return;
  const current = state.chat.sessionId || 'main';
  const tasks = (state.chat.sessions?.tasks || [])
    .filter((task) => task.status === 'running' && !task.archived && task.id !== current);
  if (!tasks.length) {
    box.classList.add('hidden');
    box.replaceChildren();
    return;
  }
  const shown = tasks.slice(0, 8);
  const extra = tasks.length - shown.length;
  box.classList.remove('hidden');
  box.replaceChildren(...[
    h('span', { class: 'running-label' }, '后台运行'),
    ...shown.map((task) => h('button', {
      class: 'running-chip',
      title: task.title,
      onclick: () => switchSession(task.id),
    },
      h('span', { class: 'running-dot' }),
      h('span', { class: 'running-name' }, task.title),
    )),
    extra > 0
      ? h('span', { class: 'running-more', title: tasks.slice(8).map((task) => task.title).join('\n') }, `+${extra}`)
      : null,
  ].filter(Boolean));
}

/** 左下角设备摘要：只显示数量，点击进入设备页。 */
function renderOnlineDevices() {
  const text = $('#device-summary-text');
  const dot = $('#device-summary-dot');
  const button = $('#device-summary');
  if (!text || !dot) return;
  if (state.conn?.online === false) {
    text.textContent = '连接断开';
    dot.className = 'dot off';
    if (button) button.title = '和大脑的连接已断开，点击查看设备';
    return;
  }
  const devices = state.devices || [];
  const online = devices.filter((device) => device.online !== false);
  const total = devices.length;
  if (!total) {
    text.textContent = '设备检测中…';
    dot.className = 'dot off';
    if (button) button.title = '正在读取设备列表';
    return;
  }
  text.textContent = online.length === total
    ? `${online.length} 台设备在线`
    : `${online.length}/${total} 台在线`;
  dot.className = `dot ${online.length ? 'on' : 'off'}`;
  if (button) {
    button.title = online.length
      ? `在线：${online.map((device) => device.name).join('、')}`
      : '没有在线设备，点击查看';
  }
}

/** 拉一次在线设备（电脑），给左下角用。 */
async function refreshOnlineDevices() {
  try {
    const devices = await api('/api/devices').catch(() => null);
    if (!devices) throw new Error('devices_unavailable');
    state.devices = dedupeDevices(devices.devices || state.devices);
  } catch {
    // 拉不到设备列表（例如客户端连不上大脑）时，不要把旧结果继续当在线。
    state.devices = (state.devices || []).map((device) => (
      device.self ? device : { ...device, online: false }
    ));
  }
  renderOnlineDevices();
}

/** 侧边栏角标：只显示需要用户处理的会话。 */
function renderNavBadges() {
  const badge = $('#nav-badge-chat');
  if (!badge) return;
  const tasks = state.chat.sessions?.tasks || [];
  const count = tasks.filter((task) => !task.archived && ['waiting', 'blocked', 'review'].includes(task.status)).length;
  badge.textContent = count ? String(count) : '';
  badge.classList.toggle('hidden', !count);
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
  const navActive = ['devices', 'channels'].includes(state.route)
    ? 'connect'
    : state.route === 'models'
      ? 'settings'
      : state.route;
  for (const button of document.querySelectorAll('#nav button')) {
    button.classList.toggle('active', button.dataset.route === navActive);
  }
  renderNavBadges();
  if (state.route !== 'assistant') document.getElementById('approval-layer')?.classList.add('hidden');
}

/* ------------------------------- 事件总线 ------------------------------- */

function connectEvents() {
  state.es?.close();
  const source = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
  state.es = source;
  source.addEventListener('hello', () => setConn(true, '已连接'));
  source.addEventListener('task.updated', (event) => {
    const task = JSON.parse(event.data);
    if (state.openTask?.id === task.id) updateOpenTaskStatus(task);
  });
  source.addEventListener('task.output', (event) => {
    const payload = JSON.parse(event.data);
    if (state.openTask?.id === payload.taskId && !state.openTask.remote) appendOutput(payload.text);
  });
  source.addEventListener('device.updated', () => {
    // 设备心跳很频繁；只更新设备页/侧栏，绝不重绘整个对话页。
    refreshDevices().then(() => {
      if (state.route === 'devices') render({ silent: true });
      renderChrome();
    });
  });
  source.addEventListener('state.updated', () => {
    if (['memory', 'automation', 'settings'].includes(state.route)) render({ silent: true });
  });
  source.addEventListener('schedule.updated', () => {
    if (state.route === 'automation') render({ silent: true });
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
    if (payload.type === 'run.start') {
      // 别的设备发起的一轮对话也要在本机显示「正在回复」，否则只有发起设备能看到动画。
      state.chat.pending = true;
      state.chat.runId = payload.runId || state.chat.runId;
      if (!state.chat.activity) state.chat.activity = '正在思考…';
      updateChatChrome();
      scheduleChatRender({ scroll: true });
      return;
    }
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
      updateChatChrome();
      scheduleChatRender();
      return;
    }
    if (payload.type === 'approval') {
      state.chat.activity = '';
      state.chat.approvals.push({ id: payload.id, tool: payload.tool, args: payload.args });
      scheduleChatRender();
    }
    if (payload.type === 'approval.resolved') {
      state.chat.approvals = state.chat.approvals.filter((approval) => approval.id !== payload.id);
      scheduleChatRender();
    }
    if (payload.type === 'message' && payload.message) {
      // 直接把消息合并进本地数组，再让 keyed 列表做增量更新；不再“先 append 再整表刷新”。
      upsertChatMessage(payload.message);
      if (payload.message.role === 'assistant') {
        state.chat.streaming = '';
        state.chat.activity = '';
      }
      scheduleChatRender({ scroll: true });
      updateChatMeta();
      return;
    }
    if (payload.type === 'message.updated' && payload.message) {
      upsertChatMessage(payload.message);
      state.chat.streaming = '';
      state.chat.activity = '';
      scheduleChatRender();
      return;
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
      // 只在回合结束时从服务端对齐一次，避免每条消息都拉全量。
      if (state.route === 'assistant') refreshChat().catch(() => {});
      return;
    }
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
  taskRefreshTimer = setTimeout(async () => {
    await refreshTasks();
  }, 300);
}

function setConn(online, text) {
  state.conn = { online: Boolean(online), text: String(text || '') };
  renderOnlineDevices();
}

/* --------------------------------- 路由 --------------------------------- */

function openMobileSidebar() {
  $('#sidebar')?.classList.add('open');
  $('#sidebar-backdrop')?.classList.remove('hidden');
}

function closeMobileSidebar() {
  $('#sidebar')?.classList.remove('open');
  $('#sidebar-backdrop')?.classList.add('hidden');
}

function normalizeRoute(route) {
  if (route === 'devices' || route === 'channels') {
    state.connectTab = route === 'channels' ? 'channels' : 'devices';
    return 'connect';
  }
  if (route === 'models') return 'models';
  return ROUTES.some(([id]) => id === route) ? route : 'assistant';
}

function navigate(route, options = {}) {
  route = normalizeRoute(route);
  state.route = route;
  if (options.push !== false) location.hash = route;
  closeMobileSidebar();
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

let chatRenderFrame = null;
let chatRenderScroll = false;

/** 同一帧内多次事件只渲染一次，避免高频事件把列表抖来抖去。 */
function scheduleChatRender({ scroll = false } = {}) {
  chatRenderScroll = chatRenderScroll || scroll;
  if (chatRenderFrame) return;
  chatRenderFrame = requestAnimationFrame(() => {
    chatRenderFrame = null;
    const shouldScroll = chatRenderScroll;
    chatRenderScroll = false;
    if (state.route !== 'assistant') return;
    renderChatList({ autoScroll: shouldScroll });
  });
}

/** 消息按 id 去重；重复 id 只保留最后一次，避免 DOM 里出现两个同 key 节点。 */
function normalizeChatMessages(messages = []) {
  const byId = new Map();
  for (const message of messages) {
    if (!message?.id) continue;
    byId.set(message.id, message);
  }
  return [...byId.values()];
}

/** 历史里被拆出来的短碎片（例如单独的 "done" / ")"）并回上一条，避免出现一排空气泡。 */
function collapseAssistantFragments(messages = []) {
  const list = [...messages];
  const out = [];
  let sealed = false;
  let sealedMessage = null;
  const flushSealed = () => {
    if (!sealedMessage) return;
    out.push(sealedMessage);
    sealedMessage = null;
  };
  for (let index = 0; index < list.length; index += 1) {
    const message = list[index];
    if (message?.role === 'user') {
      flushSealed();
      sealed = false;
    }
    if (message?.role === 'tool' && message.tool === 'finish_task') {
      flushSealed();
      sealed = true;
      out.push({ ...message });
      continue;
    }
    // finish_task 之后模型偶尔还会补几句话：合成一个气泡，既保留内容又不要一串碎片。
    if (sealed && message?.role === 'assistant') {
      const text = String(message.text || '').trim();
      if (!sealedMessage) {
        sealedMessage = { ...message, text };
      } else {
        sealedMessage.text = `${sealedMessage.text}\n${text}`.trim();
        for (const key of ['runMs', 'steps', 'toolCount', 'usage', 'model']) {
          if (message[key] != null) sealedMessage[key] = message[key];
        }
      }
      continue;
    }
    if (sealed) {
      flushSealed();
      sealed = false;
    }
    const text = String(message?.text || '').trim();
    const visible = text.replace(/[\s\p{P}\p{S}]/gu, '');
    const fragment = message?.role === 'assistant'
      && message.kind !== 'error'
      && !text.startsWith('```')
      && visible.length === 0;
    const previous = out[out.length - 1];
    if (fragment && previous?.role === 'assistant' && previous.kind !== 'error' && !String(previous.text || '').startsWith('```')) {
      previous.text = `${previous.text}\n${text}`.trim();
      for (const key of ['runMs', 'steps', 'toolCount', 'usage', 'model']) {
        if (message[key] != null) previous[key] = message[key];
      }
      continue;
    }
    // 碎片前面是工具消息时，并到紧跟其后的 assistant 上，别让它单独占一行。
    const next = list[index + 1];
    if (fragment && next?.role === 'assistant' && next.kind !== 'error' && !String(next.text || '').startsWith('```')) {
      list[index + 1] = { ...next, text: `${text}\n${next.text || ''}`.trim() };
      continue;
    }
    out.push({ ...message });
  }
  flushSealed();
  return out;
}

function upsertChatMessage(message) {
  if (!message?.id) return;
  const index = state.chat.messages.findIndex((item) => item.id === message.id);
  if (index >= 0) state.chat.messages[index] = message;
  else state.chat.messages.push(message);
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
      const img = h('img', {
        class: 'chat-image',
        src,
        alt: '图片',
        loading: 'eager',
        decoding: 'async',
        title: '点击查看大图',
        onclick: () => openImageViewer(src, '图片'),
      });
      const markLoaded = () => img.classList.add('loaded');
      img.addEventListener('load', markLoaded, { once: true });
      img.addEventListener('error', markLoaded, { once: true });
      // 缓存命中时 load 可能在监听器挂上之前就结束了。
      if (img.complete) queueMicrotask(markLoaded);
      return h('div', { class: 'chat-image-frame' }, img);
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
  // 默认不展示“用时/步数/工具数”这些过程指标；用户想看时再展开详情。
  const head = h('span', { class: 'run-summary-text' },
    h('span', { class: `run-summary-dot${failed ? ' bad' : ''}` }),
    failed ? '出错' : '详情',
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
    h('div', { class: 'approval-hint' }, approval.tool === 'opencode'
      ? '仅这次：只放行这一个动作；本对话都允许：让 OpenCode 记住这类操作，之后不再询问。'
      : '仅这次：只放行这一次；本对话都允许：这个对话里同一工具不再询问。'),
    h('div', { class: 'approval-pop-actions' },
      h('button', { class: 'sm ghost', onclick: (event) => decide(false, event.target) }, '拒绝'),
      h('button', { class: 'sm ghost', onclick: (event) => decide(true, event.target, 'session') }, '本对话都允许'),
      h('button', { class: 'sm primary', onclick: (event) => decide(true, event.target) }, '仅这次'),
    ),
  );
}

function chatNodes() {
  const nodes = [];
  const keyed = (node, key, signature) => {
    if (node) {
      node.dataset.key = key;
      node.dataset.sig = signature;
    }
    return node;
  };
  if (state.chat.hasMore) {
    nodes.push(keyed(h('div', { class: 'chat-more' }, h('button', {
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
    }, state.chat.loadingOlder ? '加载中…' : '加载更早的消息'))), 'state:more', String(state.chat.loadingOlder));
  } else if (state.chat.messages.length) {
    nodes.push(keyed(h('div', { class: 'chat-more done' }, '没有更早的消息了'), 'state:more', 'done'));
  }
  if (!state.chat.messages.length) {
    nodes.push(keyed(h('div', { class: 'chat-empty' },
      h('p', { class: 'chat-empty-title' }, '有什么可以帮你的？'),
    ), 'state:empty', 'empty'));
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
    const node = chatMessageNode(message);
    nodes.push(keyed(node, `msg:${message.id}`, messageSignature(message)));
    const isLastOfRun = message.role === 'assistant'
      && message.runMs != null
      && (index === visible.length - 1 || visible[index + 1].runId !== message.runId);
    if (isLastOfRun) {
      const summary = runSummaryNode(message, toolByRun.get(message.runId) || []);
      if (summary) {
        const tools = toolByRun.get(message.runId) || [];
        nodes.push(keyed(summary, `summary:${message.runId}`, `${message.runMs}|${tools.length}|${tools.filter((item) => item.ok).length}`));
      }
    }
  });
  if (state.chat.activity) {
    nodes.push(keyed(h('div', { class: 'chat-activity' },
      h('span', { class: 'chat-activity-dot' }),
      h('span', { class: 'chat-activity-text' }, state.chat.activity),
    ), 'state:activity', state.chat.activity));
  }
  if (state.chat.streaming) {
    nodes.push(keyed(h('div', { class: 'chat-msg assistant' },
      h('div', { class: 'chat-bubble streaming' }, state.chat.streaming),
    ), 'state:streaming', 'streaming'));
  }
  if (chatBusy() && !state.chat.streaming && !state.chat.activity && !state.chat.approvals.length) {
    nodes.push(keyed(h('div', { class: 'chat-msg assistant' },
      h('div', { class: 'chat-bubble typing', title: '正在回复' },
        h('span', { class: 'typing-dots' }, h('i'), h('i'), h('i')),
      ),
    ), 'state:typing', 'typing'));
  }
  return nodes;
}

function messageSignature(message) {
  return JSON.stringify([
    message.id,
    message.role,
    message.kind,
    String(message.text || '').length,
    // runMs / steps / toolCount 只影响“已完成”摘要，不影响气泡本身；
    // 放进签名会让每条流式消息在收尾时被重建，图片也会跟着重新加载。
    message.model || '',
    message.compact ? 1 : 0,
    (message.images || []).map((item) => (typeof item === 'string' ? item : item?.sha)).join(','),
    (message.files || []).map((file) => file.name).join(','),
    message.taskCard?.status || '',
  ]);
}

function renderChatList(options = {}) {
  const list = $('#chat-list');
  if (!list) return;
  let layer = document.getElementById('approval-layer');
  const host = document.querySelector('.chat-wrap');
  if (!layer) {
    layer = h('div', { id: 'approval-layer', class: 'approval-layer' });
  }
  if (host) {
    const composer = host.querySelector('.chat-composer');
    if (layer.parentElement !== host || (composer && layer.nextSibling !== composer)) {
      host.insertBefore(layer, composer || null);
    }
  }
  layer.replaceChildren(...state.chat.approvals.map(approvalNode));
  layer.classList.toggle('hidden', !state.chat.approvals.length);

  // 后端/事件可能给到重复 id；先按 id 去重，绝不让两个节点用同一个 key。
  state.chat.messages = normalizeChatMessages(state.chat.messages);
  const desired = [];
  const desiredKeys = new Set();
  for (const node of chatNodes()) {
    const key = node?.dataset?.key;
    if (!key || desiredKeys.has(key)) continue;
    desiredKeys.add(key);
    desired.push(node);
  }

  const cache = state.chat.nodeCache || (state.chat.nodeCache = new Map());
  const nextCache = new Map();

  const previousHeight = list.scrollHeight;
  const previousTop = list.scrollTop;
  const nearBottom = previousHeight - previousTop - list.clientHeight < 160;

  // 聊天列表里只应该有元素；历史 bug 可能留下 “state:xxxundefined” 之类的裸文本节点。
  for (const node of [...list.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) node.remove();
  }
  // 先清掉不再需要的，以及同 key 的重复节点（历史 bug 留下的重复也能自愈）。
  const seenKeys = new Set();
  for (const child of [...list.children]) {
    const key = child.dataset.key;
    if (!key || !desiredKeys.has(key) || seenKeys.has(key)) {
      child.remove();
      continue;
    }
    seenKeys.add(key);
  }
  // 当前 DOM 本身就是最可靠的缓存：即使 nodeCache 丢了/跨了一次整页重绘，
  // 只要 key 和签名没变就直接复用，绝不把已有气泡重新插一遍。
  const existingByKey = new Map();
  for (const child of list.children) {
    if (child.dataset.key && !existingByKey.has(child.dataset.key)) existingByKey.set(child.dataset.key, child);
  }

  desired.forEach((candidate, index) => {
    const key = candidate.dataset.key;
    const signature = candidate.dataset.sig;
    const cached = cache.get(key);
    const existing = existingByKey.get(key);
    let node = candidate;
    if (cached?.node?.isConnected && cached.sig === signature) {
      node = cached.node;
    } else if (existing && existing.dataset.sig === signature) {
      node = existing;
    } else if ((cached?.node || existing) && key === 'state:streaming') {
      node = cached?.node?.isConnected ? cached.node : existing;
      const bubble = node?.querySelector('.chat-bubble');
      if (bubble) bubble.textContent = state.chat.streaming;
    } else if ((cached?.node || existing) && key === 'state:activity') {
      node = cached?.node?.isConnected ? cached.node : existing;
      const text = node?.querySelector('.chat-activity-text');
      if (text) text.textContent = state.chat.activity;
    } else {
      if (cached?.node?.isConnected) cached.node.remove();
      if (existing && existing !== cached?.node) existing.remove();
      // 只有真正的新消息做入场动画；状态节点（加载中/思考中）不闪。
      if (!cache.has(key) && !existing && !key.startsWith('state:')) node.classList.add('enter');
    }
    nextCache.set(key, { node, sig: signature });
    const current = list.children[index];
    if (current !== node) list.insertBefore(node, current || null);
  });

  if (options.keepPosition) {
    list.scrollTop = previousTop + (list.scrollHeight - previousHeight);
  } else if (nearBottom || options.autoScroll === true) {
    list.scrollTop = list.scrollHeight;
  }
  state.chat.nodeCache = nextCache;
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
  const busy = chatBusy();
  if (stop) stop.classList.toggle('hidden', !busy);
  // 回复中也可以发送：发送会打断当前回合，基于上下文开下一轮。
  if (send) {
    send.disabled = false;
    send.title = busy ? '发送并打断当前回复（Enter）' : '发送（Enter）';
  }
  if (clear) clear.disabled = busy || !state.chat.messages.length;
  // 不在输入框旁堆提示文字；停止按钮本身已经表达状态。
  if (status) status.textContent = state.chat.outboxCount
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
  const workspace = currentSession()?.workdir || state.workspace || '';
  const parts = [device, model, workspace ? `工作区 ${truncate(workspace, 52)}` : ''];
  if (run) {
    if (run.steps) parts.push(`${run.steps} 步`);
    if (run.tools) parts.push(`${run.tools} 次工具`);
    const usage = run.usage;
    if (usage?.input || usage?.output) parts.push(`${usage.input || 0} in / ${usage.output || 0} out`);
  }
  const goal = state.chat.goal;
  const left = h('span', { class: 'app-status-left' }, parts.filter(Boolean).join(' · '));
  const right = h('span', { class: 'app-status-right' },
    goal ? h('span', { class: `app-status-goal ${goal.status}` }, `目标 ${goal.rounds}/${goal.maxRounds}`) : null,
    state.chat.planMode ? h('span', { class: 'app-status-plan' }, '计划模式') : null,
    state.chat.approvalMode === 'auto' ? h('span', { class: 'app-status-plan' }, '完全权限') : null,
  );
  node.replaceChildren(left, right);
}

let chatLoadSeq = 0;

async function refreshChat(sid = state.chat.sessionId) {
  if (state.chat.cacheSid !== sid) {
    state.chat.nodeCache = new Map();
    state.chat.cacheSid = sid;
  }
  const seq = ++chatLoadSeq;
  const [data, pending] = await Promise.all([
    api(`/api/chat/messages?limit=60&sid=${encodeURIComponent(sid)}`),
    api('/api/approvals').catch(() => null),
  ]);
  // 慢请求回来时如果已经切了会话/有更新的请求，丢掉旧结果。
  if (seq !== chatLoadSeq || sid !== state.chat.sessionId) return;
  state.chat.messages = collapseAssistantFragments(normalizeChatMessages(data.messages || []));
  state.chat.hasMore = Boolean(data.hasMore);
  state.chat.loaded = true;
  const known = new Set(state.chat.approvals.map((item) => item.id));
  for (const item of pending?.approvals || []) {
    if ((item.sessionId || 'main') !== sid || known.has(item.id)) continue;
    state.chat.approvals.push({ id: item.id, tool: item.tool, args: item.args });
  }
  renderChatList({ autoScroll: true });
  updateChatChrome();
}

/** 会话列表：主会话置顶，任务是助理开的。 */
async function refreshSessions() {
  const data = await api('/api/sessions').catch(() => null);
  if (!data) return;
  state.chat.sessions = { main: data.main, tasks: data.tasks || [] };
  // 刷新页面/换设备时，从会话状态恢复“正在回复”的停止按钮。
  if (state.chat.sessionId === 'main') {
    if (data.main?.status === 'running') {
      state.chat.pending = true;
      updateChatChrome();
    } else if (!state.chat.runId) {
      state.chat.pending = false;
      updateChatChrome();
    }
  } else {
    const task = (data.tasks || []).find((item) => item.id === state.chat.sessionId);
    state.chat.pending = task?.status === 'running';
    if (!state.chat.pending) {
      state.chat.activity = '';
      state.chat.streaming = '';
    }
    updateChatChrome();
  }
  renderSessionList();
  renderRunningTasks();
  renderNavBadges();
  updateThreadHead();
  updateChatMeta();
}

function currentSession() {
  if (state.chat.sessionId === 'main') {
    return state.chat.sessions.main || { id: 'main', title: '主会话', kind: 'main', status: 'idle' };
  }
  return state.chat.sessions.tasks.find((task) => task.id === state.chat.sessionId) || null;
}

/** 是否还在干活：事件可能断一拍，会话状态 running 也要算，避免动画闪没。 */
function chatBusy() {
  if (state.chat.pending) return true;
  return currentSession()?.status === 'running';
}

const SESSION_STATUS = {
  idle: ['排队', 'idle'],
  running: ['进行中', 'run'],
  waiting: ['待决策', 'wait'],
  review: ['待验收', 'wait'],
  done: ['已完成', 'done'],
  blocked: ['错误', 'bad'],
  cancelled: ['已取消', 'bad'],
};

/**
 * 顶部会话条：一个图标 + 当前会话名；所有会话放到弹框里，不再横向铺开。
 */
function renderSessionList() {
  const session = currentSession() || state.chat.sessions.main;
  const name = $('#current-session-name');
  if (name) name.textContent = session?.title || '主会话';
  const tag = $('#current-session-tag');
  if (tag) {
    if (!session || session.id === 'main') {
      tag.classList.add('hidden');
      tag.textContent = '';
    } else {
      const [label] = SESSION_STATUS[session.status] || ['进行中', 'run'];
      const cls = session.status === 'blocked' ? 'error'
        : session.status === 'waiting' ? 'wait'
          : session.status === 'review' ? 'review'
            : session.status === 'done' ? 'done'
              : 'running';
      tag.className = `task-tag ${cls}`;
      tag.textContent = label;
      tag.classList.remove('hidden');
    }
  }
  renderPendingActions();
}

/** 输入框上方只放现在需要用户处理的事：待决策 / 错误。 */
function pendingTasks() {
  return (state.chat.sessions.tasks || [])
    .filter((task) => !task.archived && ['waiting', 'blocked'].includes(task.status))
    .sort((a, b) => {
      const rank = (task) => (task.status === 'waiting' ? 0 : 1);
      return rank(a) - rank(b) || String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
    });
}

function renderPendingActions(force = false) {
  const box = $('#pending-actions');
  if (!box) return;
  const tasks = pendingTasks();
  if (!tasks.length) {
    box.classList.add('hidden');
    box.replaceChildren();
    box.dataset.sig = '';
    if (state.chat.pendingOpenId) state.chat.pendingOpenId = '';
    return;
  }
  if (!tasks.some((task) => task.id === state.chat.pendingOpenId)) {
    state.chat.pendingOpenId = '';
  }
  const signature = [
    ...tasks.map((task) => `${task.id}:${task.status}:${JSON.stringify(task.decision || {})}:${task.lastLine || ''}`),
    state.chat.pendingOpenId,
    state.chat.pendingCollapsed,
    JSON.stringify(state.chat.pendingPick),
  ].join('~');
  if (!force && box.dataset.sig === signature) return;
  box.dataset.sig = signature;
  box.classList.remove('hidden');
  box.classList.toggle('collapsed', Boolean(state.chat.pendingCollapsed));
  box.replaceChildren(
    h('div', { class: 'pending-actions-head' },
      h('span', { class: 'pending-actions-title' }, '需要你处理'),
      h('span', { class: 'pending-actions-count' }, String(tasks.length)),
      h('span', { class: 'pending-actions-hint' }, '只显示需要你现在决定的事'),
      h('button', {
        class: 'pending-actions-toggle',
        onclick: () => {
          state.chat.pendingCollapsed = !state.chat.pendingCollapsed;
          renderPendingActions(true);
        },
      }, state.chat.pendingCollapsed ? '展开' : '收起'),
    ),
    h('div', { class: 'pending-actions-list' }, ...tasks.map((task) => pendingActionNode(task))),
  );
}

function pendingActionNode(task) {
  const isError = task.status === 'blocked';
  const open = state.chat.pendingOpenId === task.id;
  const kindLabel = isError ? '错误' : '待决策';
  const decision = task.decision || {};
  const question = String(decision.question || task.lastLine || (isError ? '任务卡住了' : '需要你决定')).slice(0, 300);
  const detail = String(decision.detail || task.lastLine || '').slice(0, 1000);
  const options = (Array.isArray(decision.options) ? decision.options : []).slice(0, 6).map((option) => {
    if (typeof option === 'string') return { label: option, detail: '' };
    return {
      label: String(option?.label || option?.title || '').slice(0, 120),
      detail: String(option?.detail || option?.desc || '').slice(0, 300),
    };
  }).filter((option) => option.label);
  const picked = Math.min(Math.max(Number(state.chat.pendingPick[task.id]) || 0, 0), Math.max(0, options.length - 1));

  const row = h('button', {
    class: 'pending-action-row',
    onclick: () => {
      state.chat.pendingOpenId = open ? '' : task.id;
      renderPendingActions(true);
    },
  },
  h('span', { class: `task-tag ${isError ? 'error' : 'wait'}` }, kindLabel),
  h('span', { class: 'pending-action-title' }, task.title || '未命名任务'),
  h('span', { class: 'pending-action-question' }, question),
  h('span', { class: 'pending-action-chev' }, '⌄'),
  );

  const children = [row];
  if (open) {
    const optionNodes = options.map((option, index) => h('button', {
      class: `pending-option${index === picked ? ' selected' : ''}`,
      onclick: () => {
        state.chat.pendingPick[task.id] = index;
        renderPendingActions(true);
      },
    },
    h('span', { class: 'radio' }),
    h('span', { class: 'copy' },
      h('span', { class: 'name' }, option.label),
      option.detail ? h('span', { class: 'desc' }, option.detail) : null,
    ),
    ));
    const note = h('textarea', {
      placeholder: options.length ? '补充说明（可选）' : '直接说怎么处理（可选）',
      value: state.chat.pendingDraft[task.id] || '',
      oninput: (event) => { state.chat.pendingDraft[task.id] = event.target.value; },
    });
    const confirm = h('button', {
      class: 'primary sm',
      onclick: async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        const parts = [];
        if (options.length) parts.push(`选择：${options[picked]?.label || options[0].label}`);
        const text = String(note.value || '').trim();
        if (text) parts.push(`补充：${text}`);
        if (!parts.length) parts.push(isError ? '请继续处理这个错误' : '按你的建议继续');
        try {
          await api('/api/sessions/update', {
            method: 'POST',
            body: {
              sid: task.id,
              action: 'reply',
              text: parts.join('\n'),
              autoApprove: state.chat.approvalMode === 'auto',
            },
          });
          delete state.chat.pendingDraft[task.id];
          delete state.chat.pendingPick[task.id];
          state.chat.pendingOpenId = '';
          toast(`已让《${task.title || '任务'}》继续`);
          await refreshSessions();
          if (state.chat.sessionId === task.id) await refreshChat(task.id).catch(() => {});
        } catch (err) {
          toast(err.message, true);
          button.disabled = false;
        }
      },
    }, isError ? '按这个处理' : '确认并继续');

    children.push(h('div', { class: 'pending-action-detail' },
      detail ? h('p', { class: 'pending-action-text' }, detail) : null,
      optionNodes.length ? h('div', { class: 'pending-options' }, ...optionNodes) : null,
      note,
      h('div', { class: 'pending-action-foot' },
        h('button', {
          class: 'ghost sm',
          onclick: async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            try {
              await api('/api/sessions/update', { method: 'POST', body: { sid: task.id, action: 'ignore' } });
              state.chat.pendingOpenId = '';
              toast(`已忽略《${task.title || '任务'}》的这条待决策`);
              await refreshSessions();
            } catch (err) {
              toast(err.message, true);
              button.disabled = false;
            }
          },
        }, '忽略'),
        h('button', {
          class: 'ghost sm',
          onclick: () => {
            state.chat.pendingOpenId = '';
            renderPendingActions(true);
          },
        }, '先放着'),
        confirm,
      ),
    ));
  }
  return h('div', { class: `pending-action${open ? ' open' : ''}` }, ...children);
}

/** 所有会话弹框：搜索、分组、点击进入。 */
function openSessionPicker() {
  void openSessionPickerAsync();
}

async function openSessionPickerAsync() {
  if (!state.chat.loaded || !state.chat.sessions.tasks.length) {
    await refreshSessions().catch(() => {});
  }
  const all = [state.chat.sessions.main, ...(state.chat.sessions.tasks || []).filter((task) => !task.archived)].filter(Boolean);
  const currentId = state.chat.sessionId;
  let query = '';
  const list = h('div', { class: 'session-picker-list' });
  const search = h('input', {
    placeholder: '搜索会话…',
    oninput: (event) => { query = event.target.value.trim().toLowerCase(); renderList(); },
  });
  const tags = (session) => {
    if (session.archived) return ['已归档', 'archived'];
    if (session.id === currentId) return ['当前', 'running'];
    if (session.id === 'main') return ['主会话', 'running'];
    if (session.status === 'waiting') return ['待决策', 'wait'];
    if (session.status === 'blocked') return ['错误', 'error'];
    if (session.status === 'review') return ['待验收', 'review'];
    if (session.status === 'done') return ['已完成', 'done'];
    if (session.status === 'cancelled') return ['已取消', 'archived'];
    if (session.status === 'running') return ['进行中', 'running'];
    return ['排队', 'running'];
  };

  function renderList() {
    const matched = all.filter((session) => {
      if (!query) return true;
      return `${session.title || ''} ${session.lastLine || ''} ${session.objective || ''}`.toLowerCase().includes(query);
    });
    const groups = [
      ['当前', (session) => session.id === currentId],
      ['主会话', (session) => session.id === 'main' && session.id !== currentId],
      ['需要处理', (session) => session.id !== currentId && session.id !== 'main' && !session.archived && ['waiting', 'blocked'].includes(session.status)],
      ['进行中', (session) => session.id !== currentId && session.id !== 'main' && !session.archived && ['running', 'idle'].includes(session.status)],
      ['待验收', (session) => session.id !== currentId && session.id !== 'main' && !session.archived && session.status === 'review'],
      ['已结束', (session) => session.id !== currentId && session.id !== 'main' && !session.archived && ['done', 'cancelled'].includes(session.status)],
      ['已归档', (session) => session.archived],
    ];
    const nodes = [];
    for (const [label, filter] of groups) {
      const items = matched.filter(filter);
      if (!items.length) continue;
      nodes.push(h('div', { class: 'session-picker-group' }, label));
      items.forEach((session) => {
        const [tagLabel, tone] = tags(session);
        nodes.push(h('button', {
          class: `session-picker-row${session.id === currentId ? ' current' : ''}`,
          onclick: () => {
            closeModal();
            if (session.id !== currentId) void switchSession(session.id);
          },
        },
        h('span', { class: `task-tag ${tone}` }, tagLabel),
        h('span', { class: 'copy' },
          h('span', { class: 'name' }, session.title || '未命名任务'),
          h('span', { class: 'last' }, session.lastLine || session.objective || '没有更多信息'),
        ),
        h('span', { class: 'time' }, session.updatedAt || session.createdAt ? fmtTime(session.updatedAt || session.createdAt).split(' ').pop().slice(0, 5) : ''),
        ));
      });
    }
    list.replaceChildren(...(nodes.length ? nodes : [h('div', { class: 'session-picker-empty' }, '没有找到匹配的会话')]));
  }

  openModal(h('div', { class: 'session-picker' },
    h('div', { class: 'session-picker-head' },
      h('h3', {}, '所有会话'),
      h('span', { class: 'muted' }, `${all.length} 个`),
      h('span', { class: 'spacer' }),
      h('button', { class: 'ghost sm', onclick: () => { closeModal(); openSessionManager(); } }, '管理'),
      h('button', { class: 'ghost sm', onclick: closeModal }, '关闭'),
    ),
    h('div', { class: 'session-picker-search' },
      h('span', { class: 'glyph' }, '⌕'),
      search,
    ),
    list,
  ), { className: 'session-picker-modal' });
  renderList();
  setTimeout(() => search.focus(), 30);
}

/** 全局搜索：会话 + 记忆。 */
function openGlobalSearch() {
  let query = '';
  const results = h('div', { class: 'global-search-results' });
  const input = h('input', { placeholder: '搜索会话、任务、记忆…' });
  const run = debounce(async () => {
    const term = query.trim();
    if (!term) {
      results.replaceChildren(h('div', { class: 'muted small' }, '输入关键词开始搜索'));
      return;
    }
    const needle = term.toLowerCase();
    const sessions = [state.chat.sessions.main, ...(state.chat.sessions.tasks || [])]
      .filter(Boolean)
      .filter((session) => !session.archived)
      .filter((session) => `${session.title || ''} ${session.lastLine || ''} ${session.objective || ''}`.toLowerCase().includes(needle))
      .slice(0, 8);
    const memory = await api(`/api/memory?q=${encodeURIComponent(term)}&limit=8`)
      .then((data) => data.items || [])
      .catch(() => []);
    const nodes = [];
    if (sessions.length) {
      nodes.push(h('div', { class: 'global-search-group' }, '会话'));
      const rows = sessions.map((session) => h('button', {
        class: 'global-search-item',
        onclick: () => { closeModal(); void switchSession(session.id); },
      },
      h('span', { class: `dot ${(SESSION_STATUS[session.status] || ['', 'idle'])[1]}` }),
      h('span', { class: 'global-search-name' }, session.title || '未命名任务'),
      h('span', { class: 'global-search-meta' }, session.lastLine || session.objective || '')));
      nodes.push(...rows);
    }
    if (memory.length) {
      nodes.push(h('div', { class: 'global-search-group' }, '记忆'));
      const rows = memory.map((item) => h('button', {
        class: 'global-search-item',
        onclick: () => {
          closeModal();
          state.memoryQuery = term;
          location.hash = '#memory';
        },
      },
      h('span', { class: 'global-search-name' }, item.key),
      h('span', { class: 'global-search-meta' }, String(item.value?.text || item.value || '').slice(0, 80))));
      nodes.push(...rows);
    }
    results.replaceChildren(...(nodes.length ? nodes : [h('div', { class: 'muted small' }, '没有找到匹配内容')]));
  }, 260);
  input.addEventListener('input', () => { query = input.value; run(); });
  run();
  openModal(h('div', { class: 'global-search' },
    h('div', { class: 'modal-head' }, h('h3', {}, '搜索'), h('span', { class: 'spacer' }), h('button', { class: 'ghost sm', onclick: closeModal }, '关闭')),
    h('div', { class: 'modal-body' }, input, results),
  ), { className: 'global-search-modal' });
  setTimeout(() => input.focus(), 30);
}

/** 会话管理弹窗：搜索、批量归档/删除、归档区还原。 */
function openSessionManager() {
  const tasks = state.chat.sessions.tasks;
  let query = '';
  let showArchived = false;
  let statusFilter = 'all';
  const selected = new Set();
  const list = h('div', { class: 'session-manager-list' });
  const search = h('input', {
    class: 'session-manager-search',
    placeholder: '搜索会话…',
    oninput: (event) => { query = event.target.value.trim().toLowerCase(); renderList(); },
  });
  const footer = h('div', { class: 'session-manager-foot' });
  const statusFilters = [
    ['all', '全部', () => true],
    ['running', '进行中', (task) => ['running', 'idle'].includes(task.status)],
    ['pending', '待处理', (task) => ['waiting', 'blocked'].includes(task.status)],
    ['review', '待验收', (task) => task.status === 'review'],
    ['done', '已结束', (task) => ['done', 'cancelled'].includes(task.status)],
  ];
  const filterBar = h('div', { class: 'session-manager-filters' });
  const renderFilters = () => {
    filterBar.replaceChildren(...statusFilters.map(([value, label, match]) => h('button', {
      class: `chip-filter${statusFilter === value ? ' active' : ''}`,
      onclick: () => { statusFilter = value; renderFilters(); renderList(); },
    }, label, h('span', { class: 'chip-filter-count' }, String(tasks.filter((task) => !task.archived && match(task)).length)))));
  };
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
    const match = statusFilters.find(([value]) => value === statusFilter)?.[2] || (() => true);
    if (!match(task)) return false;
    if (!query) return true;
    return `${task.title} ${task.lastLine} ${task.objective}`.toLowerCase().includes(query);
  });

  function renderList() {
    renderFilters();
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
    if (!showArchived) {
      const finished = tasks.filter((task) => !task.archived && ['done', 'cancelled'].includes(task.status));
      if (finished.length) {
        parts.push(h('button', {
          class: 'ghost sm',
          onclick: (event) => {
            event.preventDefault();
            act('archive', finished.map((task) => task.id), `已归档 ${finished.length} 个已结束任务`);
            selected.clear();
          },
        }, `归档已结束 ${finished.length}`));
      }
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
      filterBar,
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
  renderRunningTasks();
  updateThreadHead();
  try {
    await refreshChat(sid);
    const session = currentSession();
    if (session?.worker === 'opencode' && session.workerSessionId) {
      await api('/api/opencode/sync', { method: 'POST', body: { sid } }).catch(() => null);
      await refreshChat(sid);
    }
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
  const [label] = SESSION_STATUS[session.status] || ['', 'idle'];
  const ended = ['done', 'cancelled'].includes(session.status);
  const engine = session.engine || (session.worker === 'opencode' && session.workerReady !== false ? 'opencode' : 'builtin');
  const engineLabel = engine === 'opencode'
    ? 'OpenCode'
    : session.worker === 'opencode'
      ? '内置（OpenCode 不可用）'
      : '内置';
  const showDetails = state.chat.threadDetail === true;
  const facts = [
    h('span', {}, '状态 ', h('b', {}, label)),
    engine === 'opencode' || session.worker === 'opencode'
      ? h('span', {}, '执行 ', h('b', {}, engineLabel))
      : null,
    h('span', {
      class: 'fact-goal',
      title: session.objective || '',
    }, '目标 ', h('b', {}, session.objective || '—')),
  ];
  if (session.acceptance && (showDetails || ['review', 'waiting', 'blocked'].includes(session.status))) {
    facts.push(h('span', {
      class: 'fact-goal',
      title: session.acceptance,
    }, '验收 ', h('b', {}, session.acceptance)));
  }
  if (showDetails) {
    if (session.workdir) facts.push(h('span', {}, '目录 ', h('b', {}, session.workdir)));
    facts.push(h('span', {}, '预算 ', h('b', {}, `${session.rounds}/${session.maxRounds} 轮`)));
    if (engine === 'opencode' && session.workerModel) {
      facts.push(h('span', {}, '模型 ', h('b', { class: 'mono' }, session.workerModel)));
    }
    if (engine === 'opencode' && session.workerSessionId) {
      facts.push(h('span', {}, 'OpenCode 会话 ', h('b', { class: 'mono' }, session.workerSessionId)));
    }
    if (engine === 'opencode') {
      facts.push(h('span', {}, 'OpenCode 权限 ', h('b', {}, session.autoApprove ? '完全权限' : '需批准')));
    }
  }
  head.replaceChildren(
    h('div', { class: 'thread-main' },
      h('button', { class: 'thread-back', onclick: () => switchSession('main') }, '← 主会话'),
    ),
    h('div', { class: 'thread-actions' },
      h('button', {
        class: 'ghost sm',
        onclick: () => {
          state.chat.threadDetail = !showDetails;
          updateThreadHead();
        },
      }, showDetails ? '收起' : '详情'),
      session.status === 'running' ? h('button', { class: 'ghost sm', onclick: () => stopTask(session.id) }, '暂停') : null,
      session.status === 'waiting' || session.status === 'blocked' || session.status === 'cancelled'
        ? h('button', { class: 'ghost sm', onclick: () => resumeTask(session.id) }, '继续')
        : null,
      ended ? null : h('button', { class: 'ghost sm', onclick: () => cancelTask(session.id) }, '取消任务'),
    ),
    h('div', { class: 'thread-facts' }, ...facts),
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
    await api('/api/sessions/update', {
      method: 'POST',
      body: { sid, action: 'start', autoApprove: state.chat.approvalMode === 'auto' },
    });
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

/** 目录选择：只列文件夹，避免用户手打路径。 */
function openDirPicker(startPath, onPick) {
  // 桌面版直接调系统目录选择框，不覆盖当前任务弹窗。
  if (window.n0tsDesktop?.selectFolder) {
    Promise.resolve(window.n0tsDesktop.selectFolder(startPath || ''))
      .then((picked) => { if (picked) onPick(picked); })
      .catch((err) => toast(err.message, true));
    return;
  }
  let current = String(startPath || '').trim();
  const pathLabel = h('div', { class: 'mono small dir-picker-path' }, current || '默认工作区');
  const list = h('div', { class: 'dir-picker-list' });
  const load = async (path) => {
    try {
      const data = await api(`/api/fs/dirs?path=${encodeURIComponent(path || '')}`);
      current = data.path;
      pathLabel.textContent = current;
      const nodes = [];
      if (data.parent) {
        nodes.push(h('button', { class: 'dir-picker-row', onclick: () => load(data.parent) }, '⬆ 上一级'));
      }
      nodes.push(...(data.dirs || []).map((dir) => h('button', {
        class: 'dir-picker-row',
        onclick: () => load(dir.path),
      }, `📁 ${dir.name}`)));
      if (!data.dirs?.length) nodes.push(h('div', { class: 'muted small', style: 'padding:8px' }, '这个目录下没有子文件夹'));
      list.replaceChildren(...nodes);
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', { class: 'dir-picker' },
    h('div', { class: 'modal-head' }, h('h3', {}, '选择工作目录')),
    h('div', { class: 'modal-body' },
      pathLabel,
      list,
    ),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '取消'),
      h('button', { class: 'primary', onclick: () => { onPick(current); closeModal(); } }, '选择这个目录'),
    ),
  ), { className: 'dir-picker-modal' });
  void load(current);
}

/** 手动开一个任务（也可以直接跟助理说，让它开）。 */
function openTaskDialog(prefill = {}) {
  const title = h('input', { placeholder: '写发布说明' });
  const objective = h('textarea', { rows: '3', placeholder: '要做到什么，写清楚' });
  const acceptance = h('input', { placeholder: '怎么算做完（可选）' });
  const workdir = h('input', { placeholder: '工作目录（可选）' });
  title.value = prefill.title || '';
  objective.value = prefill.objective || '';
  acceptance.value = prefill.acceptance || '';
  workdir.value = prefill.workdir || '';
  const engine = h('select', {},
    h('option', { value: '' }, '自动选择（推荐）'),
    h('option', { value: 'builtin' }, '内置执行器'),
    h('option', { value: 'opencode' }, 'OpenCode（未安装时自动回退）'),
  );
  engine.value = prefill.engine || '';
  const templates = [
    { label: '修 bug', title: '修复 bug', objective: '定位并修复这个 bug，先复现，再做最小修改，改完运行相关测试。', acceptance: '1) 问题能复现并已修复；2) 相关测试通过；3) 只改必要文件。' },
    { label: '写功能', title: '实现功能', objective: '实现这个功能，保持现有代码风格，补上必要的测试和错误处理。', acceptance: '1) 功能可用；2) 测试通过；3) 没有无关改动。' },
    { label: '做调研', title: '调研', objective: '调研这个主题，给出结论、依据和可执行建议，不确定的地方要标明。', acceptance: '1) 结论明确；2) 有来源/证据；3) 给出下一步建议。' },
    { label: '整理文件', title: '整理文件', objective: '整理指定目录下的文件，归类、去重、命名规范，不动无关内容。', acceptance: '1) 目录结构清晰；2) 无文件丢失；3) 给出整理前后的变化。' },
  ];
  const templateRow = h('div', { class: 'task-templates' },
    h('span', { class: 'muted small' }, '模板'),
    ...templates.map((item) => h('button', {
      class: 'chip-filter',
      onclick: () => {
        title.value = item.title;
        objective.value = item.objective;
        acceptance.value = item.acceptance;
      },
    }, item.label)),
  );
  const submit = async () => {
    try {
      const data = await api('/api/sessions', {
        method: 'POST',
        body: {
          title: title.value,
          objective: objective.value,
          acceptance: acceptance.value,
          workdir: workdir.value,
          worker: engine.value === 'opencode' ? 'opencode' : '',
          autoApprove: state.chat.approvalMode === 'auto',
        },
      });
      closeModal();
      await refreshSessions();
      await switchSession(data.session.id);
      toast(engine.value === 'opencode' ? '任务已开好，交给 OpenCode' : '任务已开好，正在跑');
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '开一个任务')),
    h('div', { class: 'modal-body' },
      templateRow,
      h('div', { class: 'field' }, h('span', {}, '任务名'), title),
      h('div', { class: 'field' }, h('span', {}, '目标'), objective),
      h('div', { class: 'field' }, h('span', {}, '验收标准'), acceptance),
      h('div', { class: 'field' }, h('span', {}, '执行引擎'), engine),
      h('div', { class: 'field' }, h('span', {}, '工作目录'),
        h('div', { class: 'row' },
          workdir,
          h('button', { class: 'ghost sm', onclick: () => openDirPicker(workdir.value, (picked) => {
            const fromPicker = Boolean(document.querySelector('.dir-picker'));
            if (fromPicker) {
              closeModal();
              openTaskDialog({ title: title.value, objective: objective.value, acceptance: acceptance.value, workdir: picked, engine: engine.value });
            } else {
              workdir.value = picked;
            }
          }) }, '浏览…'),
        ),
      ),
      h('div', { class: 'hint-box' }, '留空会用默认工作区。任务在后台执行，完成后回到主会话验收。'),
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

function nativeVoiceBridge() {
  return window.NutBotNative && typeof window.NutBotNative.startVoice === 'function'
    ? window.NutBotNative
    : null;
}

async function startPushToTalk() {
  if (state.voice.ptt) return;
  state.voice.ptt = true;
  updatePttButton();
  const native = nativeVoiceBridge();
  if (native) {
    // 安卓端用系统语音识别，识别结果由 window.NutBotVoice 送回页面。
    native.startVoice();
    return;
  }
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
  const native = nativeVoiceBridge();
  if (native) {
    native.stopVoice();
    return;
  }
  // 给识别器一点时间把最后一句收尾，再停止。
  setTimeout(() => {
    api('/api/voice/ptt', { method: 'POST', body: { action: 'stop' } }).catch(() => {});
  }, 900);
}

async function sendChat() {
  const input = $('#chat-input');
  if (!input) return;
  const text = input.value.trim();
  const images = state.chat.pendingImages.map((image) => image.sha);
  const files = state.chat.pendingFiles.map((file) => ({ sha: file.sha, name: file.name }));
  if (!text && !images.length && !files.length) return toast('说点什么，或者发一张图片/文件', true);
  const interrupt = state.chat.pending;
  state.chat.streaming = '';
  state.chat.pending = true;
  state.chat.lastRun = null;
  input.value = '';
  updateChatChrome();
  scheduleChatRender({ scroll: true });
  try {
    const result = await api('/api/chat/messages', {
      method: 'POST',
      body: {
        sid: state.chat.sessionId,
        text,
        images,
        files,
        interrupt,
        autoApprove: state.chat.approvalMode === 'auto',
      },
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
    if (state.chat.sessionId !== 'main') {
      state.chat.pending = false;
      state.chat.runId = null;
      updateChatChrome();
    }
    await refreshChat();
  } catch (err) {
    state.chat.pending = false;
    state.chat.runId = null;
    updateChatChrome();
    renderChatList();
    toast(err.message, true);
  }
}

// 安卓原生语音识别的结果从这里回到网页：填进输入框并直接发送。
window.NutBotVoice = (text) => {
  state.voice.ptt = false;
  updatePttButton();
  const input = $('#chat-input');
  if (!input) return;
  input.value = String(text || '').trim();
  if (input.value) void sendChat();
};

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
  const sid = state.chat.sessionId || 'main';
  // 先给界面反馈，不要等后台把卡住的工具收完。
  state.chat.activity = '正在停止…';
  updateChatChrome();
  scheduleChatRender();
  try {
    const result = await api('/api/chat/stop', { method: 'POST', body: { sid } });
    state.chat.pending = false;
    state.chat.streaming = '';
    state.chat.activity = '';
    updateChatChrome();
    scheduleChatRender();
    toast(result?.stopped ? '已停止' : '当前没有在跑的任务');
    await refreshSessions().catch(() => {});
    if (state.route === 'assistant') await refreshChat().catch(() => {});
  } catch (err) {
    state.chat.activity = '';
    updateChatChrome();
    scheduleChatRender();
    toast(err.message, true);
  }
}

/* --------------------------------- 备份 --------------------------------- */

function backupCard() {
  const body = h('div', { class: 'muted small' }, '读取中…');
  const refresh = async () => {
    try {
      const data = await api('/api/backup/settings');
      render(data);
    } catch (err) {
      body.replaceChildren(h('div', { class: 'muted small' }, err.message));
    }
  };

  function render(data) {
    const settings = data.settings || {};
    const backups = data.backups || [];
    const enabled = switchInput({
      checked: settings.enabled !== false,
      onchange: () => save({ enabled: enabled.checked }),
    });
    const interval = h('select', {},
      [[6, '每 6 小时'], [12, '每 12 小时'], [24, '每天'], [72, '每 3 天'], [168, '每周']]
        .map(([hours, label]) => h('option', { value: String(hours), selected: Number(settings.intervalHours) === hours }, label)),
    );
    const max = h('input', { type: 'number', min: '1', max: '50', value: String(settings.maxBackups || 5) });
    const dir = h('input', { value: settings.dir || '', placeholder: '默认保存在数据目录旁边' });
    const save = async (patch = {}) => {
      try {
        const next = await api('/api/backup/settings', {
          method: 'PUT',
          body: {
            enabled: enabled.checked,
            intervalHours: Number(interval.value),
            maxBackups: Number(max.value),
            dir: dir.value,
            ...patch,
          },
        });
        toast('备份设置已保存');
        render(next);
      } catch (err) {
        toast(err.message, true);
      }
    };
    body.replaceChildren(
      h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' },
        h('label', { class: 'row small', style: 'gap:8px' }, enabled, h('span', {}, '自动备份')),
        h('span', { class: 'muted small' }, '频率'), interval,
        h('span', { class: 'muted small' }, '最多保留'), max,
        h('span', { class: 'muted small' }, '份'),
        h('span', { class: 'spacer' }),
        h('button', {
          class: 'primary sm',
          onclick: async (event) => {
            event.currentTarget.disabled = true;
            try {
              const result = await api('/api/backup', { method: 'POST', body: {} });
              state.lastBackup = result.path;
              toast('备份完成');
              await refresh();
              if (window.n0tsDesktop?.openPath && result.path) window.n0tsDesktop.openPath(result.path);
            } catch (err) {
              toast(err.message, true);
            } finally {
              event.currentTarget.disabled = false;
            }
          },
        }, '立即备份'),
      ),
      h('div', { class: 'field' }, h('span', {}, '备份目录'), dir),
      h('div', { class: 'row', style: 'gap:8px' },
        h('button', { class: 'sm', onclick: () => save() }, '保存设置'),
        h('span', { class: 'muted small' }, settings.lastBackupAt ? `上次：${fmtTime(settings.lastBackupAt)}` : '还没有自动备份'),
      ),
      backups.length
        ? h('div', { class: 'muted small', style: 'display:grid;gap:4px' },
            ...backups.slice(0, 10).map((item) => h('div', { class: 'row', style: 'gap:8px;align-items:center' },
              h('span', { class: 'mono small', style: 'word-break:break-all;flex:1 1 auto' }, `${fmtTime(item.at)} · ${item.name}`),
              h('button', {
                class: 'ghost sm',
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: '从这个备份恢复',
                    message: `恢复 ${fmtTime(item.at)} 的备份？`,
                    detail: '当前数据会先改名为 .bak 保留，恢复后需要重启 NutBot 才会生效。',
                    confirmText: '恢复并重启',
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    const result = await api('/api/backup/restore', { method: 'POST', body: { path: item.path } });
                    toast(result.note || '恢复完成，请重启 NutBot');
                  } catch (err) {
                    toast(err.message, true);
                  }
                },
              }, '恢复'),
            )),
          )
        : h('div', { class: 'muted small' }, '还没有备份。'),
      h('div', { class: 'hint-box' }, '备份包含身份密钥、记忆、任务、审计和附件，等同于密码，别放公开网盘。自动备份只在服务器或 peer 集群里一台指定设备上执行。恢复会覆盖当前数据，重启后生效。'),
    );
  }

  void refresh();
  return h('div', { class: 'card', style: 'display:grid;gap:10px' }, body);
}

/** 浏览器访问：地址和模式是否支持远端，都在这里说清楚，别等用户打开网页才看到 403。 */
function mobileCard() {
  const mode = state.bootstrap?.mode || 'local';
  const endpoint = (state.bootstrap?.server?.url || state.bootstrap?.endpoint || location.origin).replace(/\/+$/, '');
  // 客户端用服务器地址；本机/服务器用当前地址 + 本机令牌，打开即登录。
  const link = mode === 'client' ? endpoint : (state.token ? `${endpoint}/#t=${state.token}` : endpoint);
  return h('div', { class: 'card', style: 'display:grid;gap:10px' },
    h('div', { class: 'row' },
      h('span', { class: 'chip' }, modeLabel(mode)),
      h('span', { class: 'muted small' }, '网页版地址'),
    ),
    h('div', { class: 'mono small', style: 'word-break:break-all;user-select:all' }, endpoint),
    h('div', { class: 'row' },
      h('button', {
        class: 'primary sm',
        onclick: async () => {
          const ok = await copy(link);
          toast(ok ? '已复制，发到手机打开即可' : '复制失败，请手动选中', !ok);
        },
      }, '复制链接'),
      h('a', { class: 'ghost sm', href: endpoint, target: '_blank', rel: 'noreferrer', style: 'text-decoration:none' }, '打开网页'),
    ),
    h('div', { class: 'hint-box' }, mode === 'client'
      ? '这是你连接的主机地址，网页版由它提供。'
      : '同一网络可直接打开；链接含登录令牌，请勿外发。'),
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

/* --------------------------------- 手机 --------------------------------- */

function phoneCard() {
  const box = h('div', { class: 'card', style: 'display:grid;gap:10px' }, h('div', { class: 'muted small' }, '正在读取手机状态…'));
  const render = async () => {
    try {
      const data = await api('/api/phone/status');
      const adb = data.adb || {};
      const phones = data.phones || [];
      const onlinePhones = phones.filter((phone) => phone.online);
      const transport = adb.connected
        ? `USB 调试 · ${String(adb.model || '').split('\n').pop() || adb.serial || '已连接'}`
        : onlinePhones.length
          ? `手机 App · ${onlinePhones.map((phone) => phone.name).join('、')}`
          : '未连接';
      box.replaceChildren(
        h('div', { class: 'row' },
          h('span', { class: `dot ${adb.connected || onlinePhones.length ? 'ok' : 'off'}` }),
          h('strong', {}, transport),
          h('span', { class: 'spacer' }),
          h('button', { class: 'ghost sm', onclick: render }, '重新检测'),
        ),
        h('div', { class: 'muted small' },
          adb.connected
            ? '当前走 ADB：不需要装 App，但读界面比无障碍慢；手机 App 配对后会走无障碍，通常快一个量级。'
            : onlinePhones.length
              ? '当前走手机 App 的无障碍通道，速度通常比 ADB 快。'
              : '插 USB 并打开调试，或在手机上用 NutBot App 配对。'),
        adb.connected && onlinePhones.length
          ? h('div', { class: 'muted small' }, `同时检测到 App：${onlinePhones.map((phone) => phone.name).join('、')}；实际会优先走已配对通道。`)
          : null,
      );
    } catch (err) {
      box.replaceChildren(h('div', { class: 'muted small' }, `读取失败：${err.message}`));
    }
  };
  void render();
  return box;
}

/* -------------------------------- 审计 --------------------------------- */

function auditCard() {
  const box = h('div', { style: 'display:grid;gap:8px' }, h('div', { class: 'muted small' }, '正在读取…'));
  const render = async () => {
    try {
      const data = await api('/api/audit?limit=50');
      const entries = data.entries || [];
      box.replaceChildren(
        h('div', { class: 'row' },
          h('span', { class: 'muted small' }, `最近 ${entries.length} 条操作`),
          h('span', { class: 'spacer' }),
          h('button', { class: 'ghost sm', onclick: render }, '刷新'),
        ),
        entries.length
          ? h('div', { class: 'table-wrap' },
              h('table', {},
                h('thead', {}, h('tr', {}, h('th', {}, '时间'), h('th', {}, '动作'), h('th', {}, '对象'))),
                h('tbody', {}, ...entries.map((entry) => h('tr', {},
                  h('td', { class: 'muted small' }, fmtTime(entry.at || entry.time || '')),
                  h('td', {}, entry.action || entry.type || ''),
                  h('td', { class: 'muted small mono' }, String(entry.target || entry.detail?.target || '').slice(0, 80)),
                ))),
              ),
            )
          : h('div', { class: 'muted small' }, '还没有审计记录。'),
      );
    } catch (err) {
      box.replaceChildren(h('div', { class: 'muted small' }, `读取失败：${err.message}`));
    }
  };
  void render();
  return h('details', { class: 'card', style: 'display:grid;gap:10px' },
    h('summary', { style: 'cursor:pointer;font-weight:600' }, '审计日志（最近 50 条）'),
    box,
  );
}

/* -------------------------------- 用量 --------------------------------- */

function usageCard() {
  const box = h('div', { class: 'card', style: 'display:grid;gap:10px' }, h('div', { class: 'muted small' }, '正在汇总…'));
  const render = async () => {
    try {
      const data = await api('/api/usage');
      const total = Number(data.input || 0) + Number(data.output || 0);
      box.replaceChildren(
        h('div', { class: 'row' },
          h('div', {},
            h('div', { class: 'muted small' }, '本机累计 tokens'),
            h('div', { style: 'font-size:18px;font-weight:650' }, total.toLocaleString('zh-CN')),
          ),
          h('span', { class: 'spacer' }),
          h('button', { class: 'ghost sm', onclick: render }, '刷新'),
        ),
        h('div', { class: 'muted small' }, `输入 ${Number(data.input || 0).toLocaleString('zh-CN')} · 输出 ${Number(data.output || 0).toLocaleString('zh-CN')} · ${data.messages || 0} 条带用量消息`),
        data.models?.length
          ? h('div', { class: 'muted small', style: 'display:grid;gap:3px' },
              ...data.models.map((item) => h('div', { class: 'row' },
                h('span', { class: 'mono small' }, item.model),
                h('span', { class: 'spacer' }),
                h('span', { class: 'muted small' }, `${(Number(item.input || 0) + Number(item.output || 0)).toLocaleString('zh-CN')} tokens`),
              )),
            )
          : null,
        h('div', { class: 'muted small' }, '只统计 NutBot 保存的消息用量，不包含供应商后台的隐藏费用。'),
      );
    } catch (err) {
      box.replaceChildren(h('div', { class: 'muted small' }, `读取失败：${err.message}`));
    }
  };
  void render();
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

function browseCardView(browse, onRefresh, onConnect) {
  const connected = Boolean(browse.connected);
  const configured = Boolean(browse.configured);
  const browserName = browse.browser?.name || '';
  const statusText = connected
    ? `已连接${browserName ? ` · ${browserName}` : ''}`
    : !browse.installed
      ? '还没有安装 Browse CLI'
      : !configured
        ? '已安装，尚未接入'
        : browse.error
          ? `未连接：${browse.error}`
          : '已接入，等待浏览器扩展连接';

  return h('div', { class: 'card', style: 'display:grid;gap:12px' },
    h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' },
      h('span', { class: `browser-state ${connected ? 'ok' : 'off'}` },
        h('span', { class: 'dot' }),
        statusText,
      ),
      h('span', { class: 'spacer' }),
      !configured && browse.installed
        ? h('button', {
          class: 'primary sm',
          title: '把 OpenCode Browse 接入为 MCP 工具',
          onclick: (event) => onConnect?.(event.currentTarget),
        }, '接入 Browse')
        : null,
      h('button', {
        class: 'ghost sm',
        title: '只重新检测这一块，不刷新整页',
        onclick: (event) => onRefresh(event.currentTarget),
      }, '重新检测'),
    ),
    connected
      ? h('div', { class: 'hint-box' },
          `Agent 通过 OpenCode Browse 操作你日常登录的浏览器${browse.browser?.tabs ? `，当前 ${browse.browser.tabs} 个标签页` : ''}。它不内置 AI，只暴露浏览器操作；登录、2FA、支付会交还给你。`)
      : h('div', { class: 'hint-box', style: 'display:grid;gap:10px' },
          h('div', {}, !browse.installed
            ? '先安装 OpenCode Browse CLI，然后在 Chrome / Edge 里安装它的扩展。'
            : !configured
              ? '已检测到 Browse CLI 和扩展。点「接入 Browse」后，助理就能通过 MCP 使用你日常浏览器的登录态。'
              : 'Browse 已接入，但浏览器扩展还没连上。打开扩展完成配对后再点「重新检测」。'),
          !configured
            ? h('div', { class: 'row', style: 'flex-wrap:wrap' },
                h('a', {
                  href: browse.installUrl || 'https://opencode.ai/zh/product/browse',
                  target: '_blank',
                  rel: 'noreferrer',
                  class: 'primary',
                  style: 'text-decoration:none',
                }, '打开 Browse 安装页'),
                h('a', {
                  href: browse.sourceUrl || 'https://github.com/anomalyco/browse',
                  target: '_blank',
                  rel: 'noreferrer',
                  class: 'ghost sm',
                  style: 'text-decoration:none',
                }, '开源源码'),
              )
            : null,
          !browse.installed
            ? h('pre', { class: 'log', style: 'max-height:none;font-size:11px' },
                process.platform === 'darwin'
                  ? 'curl -fsSL https://opencode.ai/browse/install | bash'
                  : 'irm https://opencode.ai/browse/install.ps1 | iex')
            : null,
        ),
  );
}

/** 通用扫码创建：飞书 / QQ 共用同一个弹窗。 */
/**
 * 渠道页内联扫码：默认路径。
 * 二维码过期会自动重新生成（最多 3 次），面板被切走就停止轮询。
 */
function qrLoadingNode() {
  return h('div', { class: 'qr-loading' },
    h('div', { class: 'qr-skeleton' }),
    h('div', { class: 'muted small' }, '正在生成二维码…'),
  );
}

async function beginChannelScan(platform, box, attempt = 0) {
  const label = platform === 'qq' ? 'QQ 机器人' : '飞书应用';
  if (box.isConnected) box.replaceChildren(qrLoadingNode());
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

/** Android WebView 里的原生权限入口；桌面浏览器不显示。 */
function androidSettingsCard() {
  const native = window.NutBotNative;
  if (!native || typeof native.permissions !== 'function') return null;
  let status = {};
  try {
    status = JSON.parse(native.permissions());
  } catch {
    status = {};
  }
  const row = (label, ok, kind, hint = '') => h('div', {
    class: 'row',
    style: 'justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--line-soft)',
  },
    h('div', {},
      h('div', {}, label),
      h('div', { class: 'muted small' }, hint || (ok ? '已开启' : '未开启')),
    ),
    h('button', { class: 'sm', onclick: () => native.openSystem(kind) }, ok ? '设置' : '去开启'),
  );
  return h('div', { class: 'card', style: 'display:grid;gap:2px' },
    h('div', { class: 'row', style: 'justify-content:space-between;align-items:center' },
      h('strong', {}, '手机权限'),
      h('button', { class: 'sm', onclick: () => native.openSettings() }, '原生设置'),
    ),
    row('无障碍服务', status.accessibility, 'accessibility', '读屏、点击、输入'),
    row('通知', status.notifications, 'notification', '前台服务保活'),
    row('电池优化', status.battery, 'battery', '避免后台被冻结'),
    row('悬浮提示', status.overlay, 'overlay', 'AI 操作时显示动作'),
    h('div', { class: 'muted small', style: 'padding-top:8px' }, '手机和桌面是同一套页面；这里只保留 Android 独有的权限入口。'),
  );
}

/** 客户端切换为局域网匹配（不再连服务器）。 */
/** 三种运行方式的简短说明，点开才显示，不占页面。 */
function openModeHelp() {
  const rows = [
    ['主机模式', '这台电脑保存共享数据，其他设备连接它。适合固定一台电脑长期开着。'],
    ['客户端模式', '这台电脑只连接已有主机，不保存共享数据。适合笔记本、手机等临时设备。'],
    ['单机模式', '不连接其他主机，只在本机使用；同一网络里也可以和其它设备互相同步。'],
  ];
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '三种运行方式')),
    h('div', { class: 'modal-body', style: 'display:grid;gap:10px' },
      ...rows.map(([name, desc]) => h('div', { class: 'card', style: 'display:grid;gap:4px' },
        h('strong', {}, name),
        h('div', { class: 'muted small' }, desc),
      )),
      h('div', { class: 'muted small' }, '界面统一使用「主机模式 / 客户端模式 / 单机模式」；旧文案里的「服务器模式」就是现在的主机模式。'),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'primary', onclick: closeModal }, '知道了')),
  ));
}

function openDetachDialog() {
  const password = h('input', { type: 'password', placeholder: '可选：只有公网部署才需要' });
  const submit = async () => {
    try {
      const result = await api('/api/server/detach', { method: 'POST', body: { password: password.value.trim() } });
      closeModal();
      toast(`已保存。重启应用后按局域网匹配运行：${result.endpoint || ''}`);
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '切换为单机模式')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'hint-box' }, '本机会保留现有记忆、会话和配置。重启后不再连服务器；同一局域网的设备会自动发现并直接连接，不需要密码。'),
      h('div', { class: 'field' }, h('span', {}, '加入密码（可选）'), password),
      h('div', { class: 'muted small' }, '留空 = 同一内网免密码匹配；填了密码则加入时必须输入，适合公网/不可信网络。'),
    ),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '取消'),
      h('button', { class: 'primary', onclick: submit }, '保存'),
    ),
  ));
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
        { value: 'ask', label: '批准' },
        { value: 'auto', label: '完全权限' },      ],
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
      h('div', { class: 'chat-topline' },
        h('button', {
          class: 'session-picker-btn',
          title: '所有会话',
          onclick: () => openSessionPicker(),
        },
        h('span', { class: 'glyph' }, '☰'),
        h('span', { id: 'current-session-name', class: 'name' }, (currentSession() || state.chat.sessions.main)?.title || '主会话'),
        ),
        h('span', { id: 'current-session-tag', class: 'task-tag hidden' }),
        h('span', { class: 'spacer' }),
        h('button', { class: 'tab-add', title: '全局搜索', onclick: () => openGlobalSearch() }, '⌕'),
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
      h('div', { id: 'pending-actions', class: 'pending-actions hidden' }),
      h('div', { id: 'running-tasks', class: 'running-tasks hidden' }),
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

  async connect() {
    const tab = state.connectTab || 'devices';
    const tabs = h('div', { class: 'tabs' },
      [['devices', '设备'], ['channels', '渠道']].map(([id, label]) => h('button', {
        class: tab === id ? 'active' : '',
        onclick: () => { state.connectTab = id; render().then(() => { const box = document.getElementById('view'); if (box) box.scrollTop = 0; }); },
      }, label)),
    );
    const body = tab === 'channels' ? await views.channels() : await views.devices();
    return h('div', { class: 'connect-view' }, tabs, body);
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
      { id: 'webhook', name: '通用 webhook', desc: '给 LangBot / n8n 等网关用，HMAC 签名' },
    ];
    let selected = state.channelPlatform || 'qq';
    const listBox = h('div', { class: 'channel-list' });
    const panelBox = h('div', { class: 'channel-panel' });
    const setPanel = (...nodes) => panelBox.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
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

      const primaryEl = switchInput({ checked: config?.primary === true });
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
              setPanel(head, scanBox, manual, hint);
              beginChannelScan(item.id, scanBox);
            },
          }, '重新扫码（更换机器人）');
          setPanel(head, statusBox, manual, h('div', { class: 'row' }, rescan), hint);
          return;
        }
        const scanBox = h('div', { class: 'channel-scan' });
        const prep = h('div', { class: 'hint-box' },
          item.id === 'qq'
            ? '扫码前准备：用有机器人管理权限的 QQ 扫码；确认后会自动拿到 AppID / Secret 并接入。'
            : '扫码前准备：用飞书管理员账号扫码；确认后会自动创建应用并拿到 App ID / Secret。');
        const refreshQr = h('div', { class: 'row' },
          h('button', {
            class: 'ghost sm',
            onclick: () => {
              scanBox.replaceChildren();
              beginChannelScan(item.id, scanBox);
            },
          }, '刷新二维码'),
        );
        setPanel(head, prep, scanBox, refreshQr, manual, hint);
        // 等节点挂到 DOM 再发起（首次渲染时 panel 还是游离的）
        setTimeout(() => beginChannelScan(item.id, scanBox), 50);
        return;
      }

      setPanel(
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
    const isServer = state.bootstrap?.mode === 'server';
    const self = state.bootstrap?.device;
    const deviceCard = (device) => h(
      'div',
      { class: 'card' },
      h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
        h('span', { class: `dot ${device.self ? 'self' : device.online ? 'on' : 'off'}` }),
        h('strong', {}, device.name),
        device.self ? h('span', { class: 'chip' }, '本机') : null,
        device.role === 'server' ? h('span', { class: 'chip' }, '主机') : null,
        h('span', { class: `chip ${device.online ? 'done' : 'bad'}` }, device.self ? '在线' : device.online ? '在线' : '离线'),
      ),
      h(
        'div',
        { class: 'muted small', style: 'margin-top:8px;display:grid;gap:3px' },
        h('span', {}, platformLabel(device.platform)),
        h('span', { class: 'mono' }, device.endpoint || '地址未知'),
        h('span', {}, device.self ? '本机' : `最后同步 ${fmtTime(device.lastSeen)}`),
        device.lastError ? h('span', { style: 'color:var(--red)' }, truncate(device.lastError, 48)) : null,
      ),
      device.self || device.role === 'server'
        ? h('div', { class: 'row', style: 'margin-top:12px' },
            h('button', { class: 'sm', onclick: () => editDevice(device) }, '重命名'),
          )
        : h(
            'div',
            { class: 'row', style: 'margin-top:12px' },
            h('button', { class: 'sm', onclick: () => editDevice(device) }, '重命名'),
            h('button', {
              class: 'sm danger',
              onclick: async () => {
                const ok = await confirmDialog({
                  title: '移除设备',
                  message: `要从这个 Harness 里移除「${device.name}」吗？`,
                  detail: '它需要重新输入地址和加入密码才能接入。',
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
    );

    if (isServer) {
      return h('div', {},
        h('div', { class: 'section-title' }, h('h2', {}, '运行方式'), h('span', { class: 'spacer' }),
          h('button', { class: 'ghost sm', onclick: openModeHelp }, '模式说明'),
          h('span', { class: 'chip done' }, '主机模式')),
        h('div', { class: 'card', style: 'display:grid;gap:10px' },
          h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
            h('span', { class: 'dot on' }),
            h('strong', {}, '这台电脑是主机'),
            h('span', { class: 'spacer' }),
            h('button', {
              class: 'ghost sm',
              onclick: () => copy(state.bootstrap?.endpoint || '').then((ok) => toast(ok ? '地址已复制' : '复制失败', !ok)),
            }, '复制地址'),
          ),
          h('div', { class: 'muted small' }, '其他电脑和手机连接到这里，共用同一个助理。'),
          h('div', { class: 'mono small' }, state.bootstrap?.endpoint || ''),
          h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
            h('button', { class: 'sm ghost', onclick: openJoinPassword }, '设置加入密码'),
            h('button', {
              class: 'sm ghost',
              onclick: () => window.open((state.bootstrap?.endpoint || '').replace(/\/+$/, ''), '_blank'),
            }, '打开网页版'),
          ),
        ),
        h('div', { class: 'muted small', style: 'margin:0 0 10px' },
          '添加设备：在其他电脑或手机上打开 NutBot，选择「连接到已有主机」，填上面的地址和加入密码。'),
        h('div', { class: 'section-title' }, h('h2', {}, `设备列表（${state.devices.length}）`),
          h('span', { class: 'spacer' }),
          h('span', { class: 'muted small' }, '地址自动更新')),
        state.devices.length
          ? h('div', { class: 'grid cards' }, ...state.devices.map(deviceCard))
          : h('div', { class: 'card empty' }, '还没有设备接入'),
        h('div', { class: 'section-title' }, h('h2', {}, '浏览器访问')),
        mobileCard(),
        h('details', { class: 'harness-advanced', style: 'margin-top:16px' },
          h('summary', {}, '高级：切换为单机模式'),
          h('div', { class: 'card', style: 'display:grid;gap:10px;margin-top:10px' },
            h('div', { class: 'muted small' },
              '切换后本机不再作为主机，现有设备会断开；重启后生效。'),
            h('button', {
              class: 'sm danger',
              onclick: async () => {
                const ok = await confirmDialog({
                  title: '切换为单机模式',
                  message: '这台电脑将不再作为主机。',
                  detail: '现有客户端会断开，需要重新用地址 + 加入密码接入。切换后重启应用生效。',
                  confirmText: '切换',
                  danger: true,
                });
                if (!ok) return;
                try {
                  await api('/api/server/detach', { method: 'POST', body: {} });
                  toast('已切换为单机模式，重启应用后生效');
                } catch (err) {
                  toast(err.message, true);
                }
              },
            }, '切换为单机模式'),
          ),
        ),
      );
    }
    return h(
      'div',
      {},
      h('div', { class: 'section-title' }, h('h2', {}, '运行方式'), h('span', { class: 'spacer' }),
        h('span', { class: 'chip' }, modeLabel(state.bootstrap?.mode))),
      h('div', { class: 'hint-box', style: 'margin:0 0 12px' }, state.bootstrap?.mode === 'client'
        ? '已连接到主机，共用同一个助理。'
        : '各设备各自保存，仅在同一网络内互相同步。'),
      h(
        'div',
        { class: 'toolbar' },
        h('button', { class: 'primary', onclick: openJoinPassword }, '＋ 设置加入密码'),
        h('span', { class: 'muted small' }, '同一局域网会直接匹配，无需密码；公网/服务器才需要设置加入密码。'),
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
                detail: '旧密钥立即失效；还没有设备公钥的旧版本设备需要重新用地址和密码加入。',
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
      h(
        'div',
        { class: 'card', style: 'margin-bottom:14px' },
        h(
          'div',
          { class: 'row', style: 'justify-content:space-between;align-items:flex-start' },
          h(
            'div',
            {},
            h('strong', {}, '集群加入密码'),
            h('div', { class: 'muted small', style: 'margin-top:4px' },
              state.bootstrap?.harness?.joinEnabled
                ? '已设置密码。加入时必须输入密码；同一局域网也要。'
                : '未设置密码。同一局域网的设备会自动匹配、直接连接；公网/服务器部署请设置密码。'),
          ),
          h('button', {
            class: 'sm',
            onclick: openJoinPassword,
          }, state.bootstrap?.harness?.joinEnabled ? '修改密码' : '设置密码'),
        ),
      ),
      state.bootstrap?.mode === 'client'
        ? h('div', { class: 'card', style: 'margin-bottom:14px' },
            h('div', { class: 'row', style: 'justify-content:space-between;align-items:flex-start;gap:12px' },
              h('div', {},
                h('strong', {}, '局域网匹配'),
                h('div', { class: 'muted small', style: 'margin-top:4px' },
                  '不需要服务器：切换后保留本机数据，同一局域网的设备会自动发现并直接连接，不需要密码。'),
              ),
              h('button', { class: 'sm', onclick: openDetachDialog }, '切换为单机模式'),
            ),
          )
        : null,
      h('div', { class: 'section-title' }, h('h2', {}, `设备列表（${state.devices.length}）`),
        h('span', { class: 'spacer' }),
        h('span', { class: 'muted small' }, '地址由设备心跳自动更新')),
      state.devices.length
        ? h('div', { class: 'grid cards' }, ...state.devices.map(deviceCard))
        : h('div', { class: 'card empty' }, '还没有设备接入'),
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
    const profile = harnessData.harness?.profile || {};
    const persona = harnessData.harness?.persona || {};
    const assistantName = h('input', { value: profile.name || persona.name || '坚果', placeholder: '助理的名字' });
    const assistantTone = h('textarea', { rows: '2', placeholder: '说话语气，例如：简洁、直接，先说结论' });
    assistantTone.value = persona.tone || '';
    const assistantBoundaries = h('textarea', { rows: '2', placeholder: '边界，例如：不替我做不可逆决定' });
    assistantBoundaries.value = persona.boundaries || '';
    const assistantPrompt = h('textarea', { rows: '3', placeholder: '补充设定：只属于这个助理的角色、习惯或说话方式' });
    assistantPrompt.value = persona.systemPrompt || '';
    const saveIdentity = async (button) => {
      button.disabled = true;
      try {
        await api('/api/harness', {
          method: 'PUT',
          body: {
            name: assistantName.value.trim() || '坚果',
            persona: {
              name: assistantName.value.trim() || '坚果',
              tone: assistantTone.value.trim(),
              boundaries: assistantBoundaries.value.trim(),
              systemPrompt: assistantPrompt.value.trim(),
            },
          },
        });
        state.bootstrap = await apiPublic('/api/bootstrap');
        renderChrome();
        toast('助理身份已保存，所有设备同步');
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
    const editItem = (item) => {
      const text = h('textarea', { rows: '4' });
      text.value = memoryEntryText(item.value);
      const save = async (button) => {
        button.disabled = true;
        try {
          await api('/api/memory', { method: 'POST', body: { key: item.key, value: text.value.trim(), tags: ['manual-edit'] } });
          closeModal();
          toast('记忆已更新');
          render({ silent: true });
        } catch (err) {
          toast(err.message, true);
          button.disabled = false;
        }
      };
      openModal(h('div', {},
        h('div', { class: 'modal-head' }, h('h3', {}, '编辑记忆'), h('span', { class: 'muted small mono' }, item.key)),
        h('div', { class: 'modal-body' }, h('div', { class: 'field' }, h('span', {}, '内容'), text)),
        h('div', { class: 'modal-foot' },
          h('button', { class: 'ghost', onclick: closeModal }, '取消'),
          h('button', { class: 'primary', onclick: (event) => save(event.currentTarget) }, '保存'),
        ),
      ));
      text.focus();
    };

    const memoryTab = state.memoryTab || 'you';
    const onlyMem = (name, value) => (memoryTab === name ? value : null);
    const memoryTabs = h('div', { class: 'tabs' },
      [['you', '关于你'], ['assistant', '助理'], ['rules', '规矩'], ['facts', '事实与记录']].map(([id, label]) => h('button', {
        class: memoryTab === id ? 'active' : '',
        onclick: () => {
        state.memoryTab = id;
        render({ silent: true }).then(() => { const box = document.getElementById('view'); if (box) box.scrollTop = 0; });
      },
      }, label)),
    );

    return h(
      'div',
      {},
      memoryTabs,
      onlyMem('assistant', [
      h('div', { class: 'section-title' }, h('h2', {}, '关于助理'), h('span', { class: 'spacer' }),
        h('span', { class: 'muted small' }, '名字、语气和边界都随记忆同步到所有设备')),
      h('div', { class: 'card identity-card' },
        h('div', { class: 'identity-grid' },
          h('div', { class: 'field' }, h('span', {}, '助理名字'), assistantName),
          h('div', { class: 'field' }, h('span', {}, '说话语气'), assistantTone),
          h('div', { class: 'field' }, h('span', {}, '边界（不做什么）'), assistantBoundaries),
          h('div', { class: 'field field-wide' }, h('span', {}, '补充设定'), assistantPrompt),
        ),
        h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' },
          h('button', { class: 'primary', onclick: (event) => saveIdentity(event.currentTarget) }, '保存身份'),
        ),
      ),
      ]),
      onlyMem('you', [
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
        h('div', { class: 'hint-box', style: 'margin-top:14px' }, '会在对话中自动更新：你说过的偏好、工作、城市等会被提取到这里；也可以点「补充」手动填。'),
      ),
      ]),
      onlyMem('rules', [
      h('div', { class: 'section-title' }, h('h2', {}, '它要记住的规矩')),
      h('div', { class: 'card memory-rules' },
        h('div', { class: 'muted small' }, '这些要求会一直生效，每轮对话都会带上；和「关于你」的资料是两回事。'),
        rulesBox,
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: (event) => saveRules(event.currentTarget) }, '保存')),
      ),
      ]),
      onlyMem('facts', [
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
                      h('td', {},
                        item.type === 'list' ? null : h('button', {
                          class: 'sm ghost',
                          onclick: () => editItem(item),
                        }, '编辑'),
                        h('button', {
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
                        }, '删除'),
                      ),
                    ),
                  ),
                ),
              ),
            )
          : h('div', { class: 'empty' }, h('span', { class: 'big' }, '◍'), state.memoryQuery ? '没有匹配的记忆' : '还没有记忆。让助手记住点什么，它会在所有设备上生效。'),
      ),
      h('p', { class: 'muted small', style: 'margin-top:12px' }, `所有设备同步 · 记忆事实 ${visibleItems.length} 条 · 内部状态 ${data.stats.keys} 个 · 约 ${formatBytes(data.stats.approxBytes)}`),
      ]),
    );
  },

  async models() {
    const data = await api('/api/models');
    const catalog = await api(`/api/models/catalog?q=${encodeURIComponent(state.modelQuery || '')}`);
    const defaultLabel = data.default
      ? `${data.defaultProvider?.name || data.default.provider} / ${data.default.model}`
      : '还没有选择模型';

    const search = debounce(() => render({ silent: true }), 280);
    const favorites = (() => {
      try {
        const saved = JSON.parse(localStorage.getItem('n0ts.modelFavorites') || '[]');
        return Array.isArray(saved) ? saved.map(String) : [];
      } catch {
        return [];
      }
    })();
    const onlyConfigured = localStorage.getItem('n0ts.modelConfiguredOnly') === '1';
    const providers = catalog.providers
      .filter((provider) => !onlyConfigured || provider.configured)
      .sort((left, right) => Number(favorites.includes(right.id)) - Number(favorites.includes(left.id)));
    const list = providers.slice(0, 60);
    const toggleFavorite = (id) => {
      const index = favorites.indexOf(id);
      if (index >= 0) favorites.splice(index, 1);
      else favorites.unshift(id);
      localStorage.setItem('n0ts.modelFavorites', JSON.stringify(favorites.slice(0, 50)));
      render({ silent: true });
    };
    const toggleConfigured = () => {
      const next = localStorage.getItem('n0ts.modelConfiguredOnly') !== '1';
      localStorage.setItem('n0ts.modelConfiguredOnly', next ? '1' : '0');
      render({ silent: true });
    };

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
        h('button', {
          class: `ghost sm${onlyConfigured ? ' active' : ''}`,
          onclick: toggleConfigured,
        }, onlyConfigured ? '只看已配置' : '显示全部'),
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
                  h('button', {
                    class: `ghost sm${favorites.includes(provider.id) ? ' active' : ''}`,
                    title: favorites.includes(provider.id) ? '取消收藏' : '收藏',
                    onclick: (event) => {
                      event.stopPropagation();
                      toggleFavorite(provider.id);
                    },
                  }, favorites.includes(provider.id) ? '★' : '☆'),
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
                  h('td', { title: schedule.lastTaskId ? `任务 ${schedule.lastTaskId}` : '' }, schedule.lastStatus ? badge(SCHEDULE_STATUS[schedule.lastStatus] || schedule.lastStatus) : h('span', { class: 'muted small' }, '—')),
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
    const name = h('input', { id: 'set-name', value: harness.harness.profile.name });
    const personaName = h('input', { id: 'set-persona-name', value: persona.name });
    const userName = h('input', { id: 'set-user-name', value: identity.userName || '', placeholder: '它该怎么称呼你' });
    const voiceStatus = await api('/api/voice/status').catch(() => ({ supported: false, enabled: false, wakeWord: '坚果', autoSpeak: true }));
    const browser = await api('/api/browse/status').catch(() => ({ connected: false, installed: false, configured: false }));
    const voiceEnabled = switchInput({ checked: voiceStatus.enabled });
    const voiceWake = h('input', { value: voiceStatus.wakeWord || '坚果', placeholder: '唤醒词，例如 坚果、贾维斯' });
    const voiceLang = menuSelect({
      value: voiceStatus.culture || 'zh-CN',
      options: [
        { value: 'zh-CN', label: '中文（zh-CN）' },
        { value: 'en-US', label: 'English（en-US）' },
      ],
    });
    const voiceSpeak = switchInput({ checked: voiceStatus.autoSpeak !== false });
    const voiceHotkey = h('input', { value: voiceStatus.hotkey || 'Ctrl+Shift+Space', placeholder: '例如 Ctrl+Shift+Space' });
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
    const channelOpen = switchInput({});

    // 飞书官方「扫码创建应用」：拿到链接/二维码，用户确认后自动拿到 App ID / Secret。
    const scanButton = h('button', {
      class: 'ghost sm hidden',
      id: 'channel-scan-register',
      onclick: async () => {
        const platform = channelPlatform.value;
        if (!['feishu', 'qq'].includes(platform)) return toast('这个平台暂不支持扫码创建', true);
        const label = platform === 'qq' ? 'QQ 机器人' : '飞书应用';
        const bodyBox = h('div', { class: 'modal-body', style: 'display:grid;gap:14px;justify-items:center' }, qrLoadingNode());
        openModal(h('div', {},
          h('div', { class: 'modal-head' }, h('div', {}, h('h3', {}, `扫码创建${label}`), h('div', { class: 'muted small' }, '扫码确认后自动写入凭据并接入'))),
          bodyBox,
          h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消')),
        ));
        try {
          const started = await api(`/api/channels/${platform}/register`, { method: 'POST' });
          if (!started.ok || !started.url) throw new Error(started.error?.message || `${label}没有返回二维码`);
          const qr = started.qr
            ? h('img', { src: started.qr, alt: `${label}扫码`, style: 'width:220px;height:220px;border-radius:14px;background:#fff;padding:8px' })
            : null;
          const link = h('a', { href: started.url, target: '_blank', rel: 'noreferrer' }, `在${platform === 'qq' ? ' QQ' : '飞书'}里打开创建链接`);
          const statusText = h('div', { class: 'muted small' }, '等待扫码确认…');
          bodyBox.replaceChildren(
            qr || h('div', { class: 'hint-box' }, '打开下面的链接完成创建'),
            link,
            statusText,
          );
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
          bodyBox.replaceChildren(h('div', { class: 'hint-box' }, err.message));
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
    const voiceStateText = !voiceStatus.supported
      ? '当前设备不支持语音'
      : voiceStatus.running
        ? '监听中'
        : voiceEnabled.checked
          ? '已开启'
          : '已关闭';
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
    const workspaceInput = h('input', { value: config.workspace || '', placeholder: `留空默认：${config.workspaceDefault || '软件目录下的 work'}` });
    const globalAutoApprove = switchInput({ checked: config.autoApprove === true });
    const saveSafety = async (button) => {
      button.disabled = true;
      try {
        const next = await api('/api/config', {
          method: 'PUT',
          body: { workspace: workspaceInput.value.trim(), autoApprove: globalAutoApprove.checked },
        });
        config.workspace = next.workspace || '';
        config.workspaceDefault = next.workspaceDefault || config.workspaceDefault;
        config.autoApprove = next.autoApprove === true;
        toast('安全与工作区设置已保存，所有设备同步');
      } catch (err) {
        toast(err.message, true);
      } finally {
        button.disabled = false;
      }
    };
    const autoLaunch = switchInput({
      onchange: () => desktop?.setAutoLaunch?.(autoLaunch.checked).catch?.(() => {}),
    });
    if (desktop) {
      const initialized = localStorage.getItem('n0ts.autoLaunchInitialized') === '1';
      desktop.getAutoLaunch().then((enabled) => {
        if (!initialized) {
          autoLaunch.checked = true;
          desktop.setAutoLaunch?.(true);
          localStorage.setItem('n0ts.autoLaunchInitialized', '1');
        } else {
          autoLaunch.checked = Boolean(enabled);
        }
      }).catch(() => {});
    }

    const settingsTab = state.settingsTab || 'common';
    const only = (name, value) => (settingsTab === name ? value : null);
    const settingsTabs = [
      ['common', '常用'],
      ['assistant', '助理'],
      ['connect', '连接与引擎'],
      ['voice', '语音'],
      ['security', '安全'],
      ['backup', '备份与诊断'],
      ['about', '关于'],
    ];
    const settingsTabBar = h('div', { class: 'tabs settings-tabs' },
      ...settingsTabs.map(([id, label]) => h('button', {
        class: settingsTab === id ? 'active' : '',
        onclick: () => {
        state.settingsTab = id;
        render({ silent: true }).then(() => { const box = document.getElementById('view'); if (box) box.scrollTop = 0; });
      },
      }, label)),
    );

    return h(
      'div',
      {},
      settingsTabBar,
      only('common', desktop
        ? h('div', { class: 'section-title' }, h('h2', {}, '启动'))
        : null),
      only('common', desktop
        ? h('div', { class: 'card', style: 'display:grid;gap:10px' },
            h('label', { class: 'row', style: 'gap:10px' },
              autoLaunch,
              h('div', {},
                h('div', {}, '开机自动启动'),
                h('div', { class: 'muted small' }, '登录系统后在托盘运行，同步与定时任务不用手动打开应用。'),
              ),
            ),
          )
        : null),
      only('common', androidSettingsCard()),
      only('common', h('div', { class: 'section-title' }, h('h2', {}, '安全与工作区'))),
      only('common', h('div', { class: 'card', style: 'display:grid;gap:12px' },
        h('div', { class: 'field' }, h('span', {}, '默认工作区'), workspaceInput,
          h('div', { class: 'muted small' }, `留空就用 ${config.workspaceDefault || '软件目录下的 work'}；软件产生的文件优先放软件目录。`)),
        h('label', { class: 'row', style: 'gap:10px' },
          globalAutoApprove,
          h('div', {},
            h('div', {}, '完全权限（所有设备的默认）'),
            h('div', { class: 'muted small' }, '聊天输入框里的「完全权限」只对当前一轮生效；这里是所有设备、所有任务的默认值。删除、git reset 等危险命令仍会被策略拦截。'),
          ),
        ),
        h('div', { class: 'row', style: 'justify-content:flex-end' },
          h('button', { class: 'primary', onclick: (event) => saveSafety(event.currentTarget) }, '保存'),
        ),
      )),
      only('assistant', [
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
          h('summary', {}, '高级'),
          h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr', 'margin-top': '10px' },
            h('div', { class: 'field' }, h('span', {}, 'Harness 名称（内部用）'), name),
          ),
          h('div', { class: 'field', style: 'margin-top:10px' }, h('span', {}, '注入给 agent 的样子'), preview),
        ),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: saveHarness }, '保存并同步')),
      ),
      h('p', { class: 'muted small' }, '这些内容存在共享状态里：在任意一台设备修改，几秒内所有设备都会变成同一个助手。'),
      ]),

      only('connect', [
      h('div', { class: 'section-title' }, h('h2', {}, '模型')),
      h('div', { class: 'card', style: 'display:flex;align-items:center;gap:12px;flex-wrap:wrap' },
        h('div', { style: 'flex:1;min-width:200px' },
          h('div', { style: 'font-weight:600' }, '模型与供应商'),
          h('div', { class: 'muted small' }, '配置 API Key、默认模型、收藏供应商。聊天输入框里也可以直接快切。'),
        ),
        h('button', { class: 'primary sm', onclick: () => navigate('models') }, '管理模型'),
      ),
      ]),

      only('connect', [
      h('div', { class: 'section-title' }, h('h2', {}, '浏览器')),
      (() => {
        // 只换这一张卡片：不要因为检测浏览器把整页（包括正在填的表单）重渲染。
        const makeCard = (status) => browseCardView(
          status,
          async (button) => {
            button.disabled = true;
            button.textContent = '检测中…';
            try {
              const next = await api('/api/browse/status');
              button.closest('.card')?.replaceWith(makeCard(next));
              toast(next.connected ? `浏览器已连接${next.browser?.name ? `：${next.browser.name}` : ''}` : '还没有连上，按提示检查扩展');
            } catch (err) {
              button.disabled = false;
              button.textContent = '重新检测';
              toast(err.message, true);
            }
          },
          async (button) => {
            button.disabled = true;
            button.textContent = '接入中…';
            try {
              const next = await api('/api/browse/connect', { method: 'POST' });
              button.closest('.card')?.replaceWith(makeCard(next));
              toast(next.connected ? 'Browse 已接入，浏览器已连接' : 'Browse 已接入，去扩展里完成配对');
            } catch (err) {
              button.disabled = false;
              button.textContent = '接入 Browse';
              toast(err.message, true);
            }
          },
        );
        return makeCard(browser);
      })(),
      ]),

      only('connect', [
      h('div', { class: 'section-title' }, h('h2', {}, '执行引擎')),
      (() => {
        const makeCard = (status) => {
          const enabled = status.enabled !== false;
          const ready = enabled && status.installed;
          return h('div', { class: 'card', style: 'display:grid;gap:10px' },
          h('label', { class: 'row', style: 'gap:8px' },
            h('input', {
              type: 'checkbox',
              checked: enabled,
              onchange: async (event) => {
                const input = event.target;
                input.disabled = true;
                try {
                  const next = await api('/api/opencode/enable', {
                    method: 'POST',
                    body: { enabled: input.checked },
                  });
                  input.closest('.card')?.replaceWith(makeCard(next));
                  toast(input.checked ? '代码任务可以交给 OpenCode' : '已切回内置执行器');
                } catch (err) {
                  input.disabled = false;
                  input.checked = !input.checked;
                  toast(err.message, true);
                }
              },
            }),
            h('span', {}, '启用 OpenCode（可选）'),
          ),
          h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' },
            h('span', { class: 'browser-state ' + (ready ? 'ok' : 'off') },
              h('span', { class: 'dot' }),
              !enabled
                ? '已关闭，使用内置执行器'
                : status.installed
                  ? `OpenCode${status.version ? ` ${status.version}` : ''} 可用`
                  : '可选，未检测到（使用内置执行器）',
            ),
            h('span', { class: 'spacer' }),
            h('button', {
              class: 'ghost sm',
              onclick: async (event) => {
                const button = event.currentTarget;
                button.disabled = true;
                button.textContent = '检测中…';
                try {
                  const next = await api('/api/opencode/status');
                  button.closest('.card')?.replaceWith(makeCard(next));
                } catch (err) {
                  button.disabled = false;
                  button.textContent = '重新检测';
                  toast(err.message, true);
                }
              },
            }, '重新检测'),
          ),
          h('div', { class: 'hint-box' }, !enabled
            ? '已关闭。代码/项目任务用内置执行器，内置已具备读写文件、搜索、精确改文件、执行命令和跑测试的能力。'
            : status.installed
              ? '可选增强。代码/项目类任务可以交给 OpenCode；消息、工具调用、待决策和验收仍保存在 NutBot。OpenCode 不可用时会自动改用内置执行器。'
              : '可选，不装也能用。内置执行器已经带有读写文件、搜索、精确改文件、执行命令和跑测试的能力；装好 OpenCode 后可以让它接管代码任务。'),
          );
        };
        return makeCard(config.opencode || {});
      })(),
      ]),

      only('assistant', [
      h('div', { class: 'section-title' }, h('h2', {}, '主动聊天')),
      (() => {
        const proactive = config.proactive || {};
        const enabled = switchInput({ checked: proactive.enabled !== false });
        const start = h('input', { type: 'time', value: proactive.quietHours?.start || '23:00' });
        const end = h('input', { type: 'time', value: proactive.quietHours?.end || '08:00' });
        const maxPerDay = h('input', { type: 'number', min: '1', max: '24', value: String(proactive.maxPerDay || 4) });
        const interval = h('input', { type: 'number', min: '15', max: '1440', value: String(proactive.minIntervalMin || 90) });
        const save = async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          try {
            await api('/api/config', {
              method: 'PUT',
              body: {
                proactive: {
                  enabled: enabled.checked,
                  quietHours: { start: start.value, end: end.value },
                  maxPerDay: Number(maxPerDay.value),
                  minIntervalMin: Number(interval.value),
                },
              },
            });
            toast('主动聊天设置已保存');
          } catch (err) {
            toast(err.message, true);
          } finally {
            button.disabled = false;
          }
        };
        return h('div', { class: 'card', style: 'display:grid;gap:10px' },
          h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' },
            h('label', { class: 'row small', style: 'gap:8px' }, enabled, h('span', {}, '允许主动找你')),
            h('span', { class: 'muted small' }, '免打扰'),
            start,
            h('span', { class: 'muted small' }, '到'),
            end,
          ),
          h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' },
            h('span', { class: 'muted small' }, '每天最多'), maxPerDay,
            h('span', { class: 'muted small' }, '次 · 最小间隔'), interval,
            h('span', { class: 'muted small' }, '分钟'),
            h('span', { class: 'spacer' }),
            h('button', { class: 'primary sm', onclick: save }, '保存'),
          ),
          h('div', { class: 'hint-box' }, '免打扰时段里即使定时任务触发也不会发消息；只在服务器或集群里一台设备上执行。'),
        );
      })(),
      ]),

      only('voice', [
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
        h('div', { class: 'muted small' }, '按住快捷键可以直接说话，不需要开启常驻监听。'),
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
      ]),

      only('security', [
      h('details', { class: 'harness-advanced', style: 'margin-top:14px' },
        h('summary', {}, '高级：执行策略'),
        h(
          'div',
          { class: 'card', style: 'display:grid;gap:14px;margin-top:10px' },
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
      ),

      h('details', { class: 'harness-advanced', style: 'margin-top:14px' },
        h('summary', {}, '高级：Agent 命令模板'),
        h(
          'div',
          { class: 'card', style: 'display:grid;gap:14px;margin-top:10px' },
          h('div', { class: 'field' }, h('span', {}, '默认 profile'), profileName.el),
          h('div', { class: 'field' }, h('span', {}, 'profiles（{prompt} / {cwd} / {skill}）'), profiles),
          h('div', { class: 'row' }, h('button', { class: 'primary', onclick: saveAgent }, '保存模板')),
        ),
      ),
      ]),

      only('common', [
      h('div', { class: 'section-title' }, h('h2', {}, '本机')),
      h(
        'div',
        { class: 'card' },
        h(
          'dl',
          { class: 'kv' },
          h('dt', {}, '设备'), h('dd', {}, `${config.local.deviceName} · ${config.local.platform}`),
          h('dt', {}, '模式'), h('dd', {}, modeLabel(config.local.mode)),
          h('dt', {}, '本机地址'), h('dd', { class: 'mono' }, config.local.endpoint),
          ...(config.local.server
            ? [h('dt', {}, '服务器'), h('dd', { class: 'mono' }, config.local.server.url || `端口 ${config.local.server.port}`)]
            : []),
          h('dt', {}, '版本'), h('dd', {}, `v${state.bootstrap.version}`),
        ),
        h('div', { class: 'row', style: 'margin-top:14px' },
          h('button', { class: 'sm ghost', onclick: () => desktop?.openPath(config.local.home) }, '打开数据目录'),
          config.local.mode !== 'client'
            ? h('button', { class: 'sm ghost', onclick: () => openJoinPassword() }, '设置加入密码')
            : h('span', { class: 'muted small' }, '客户端模式下由服务器管理加入密码'),
        ),
      ),
      h('div', { class: 'hint-box' }, 'harness.json 里的共享密钥是这个 Harness 的钥匙，不要提交到 Git、不要发给别人。'),
      ]),

      only('backup', [
      h('div', { class: 'section-title' }, h('h2', {}, '备份')),
      backupCard(),
      ]),

      only('backup', [
      h('div', { class: 'section-title' }, h('h2', {}, '诊断')),
      diagnoseCard(),
      ]),

      only('connect', [
      h('div', { class: 'section-title' }, h('h2', {}, '手机连接')),
      phoneCard(),
      ]),

      only('security', [
      h('div', { class: 'section-title' }, h('h2', {}, '安全审计')),
      auditCard(),
      ]),

      only('backup', [
      h('div', { class: 'section-title' }, h('h2', {}, '用量')),
      usageCard(),
      ]),

      only('backup', [
      h('div', { class: 'section-title' }, h('h2', {}, '软件更新')),
      updateCard(),
      ]),

      only('about', [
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
      ]),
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

function openJoinPassword() {
  const enabled = Boolean(state.bootstrap?.harness?.joinEnabled);
  const input = h('input', { type: 'password', placeholder: enabled ? '新的加入密码' : '设置加入密码', autocomplete: 'new-password' });
  const submit = async () => {
    const password = input.value;
    if (!password) return toast('密码不能为空', true);
    try {
      await api('/api/security/join-password', { method: 'POST', body: { password, reset: enabled } });
      if (state.bootstrap?.harness) state.bootstrap.harness.joinEnabled = true;
      closeModal();
      toast(enabled ? '加入密码已修改' : '加入密码已设置');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') submit();
  });
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, enabled ? '修改加入密码' : '设置加入密码')),
    h('div', { class: 'modal-body' },
      h('p', { class: 'muted', style: 'margin:0' },
        enabled
          ? '修改后，之后加入的设备需要使用新密码；已经加入的设备不受影响。'
          : '设置后，同一局域网的新设备会自动发现这台电脑；选择后输入这个密码即可加入同一个 Harness。'),
      h('div', { class: 'field' }, h('span', {}, '加入密码'), input),
      h('div', { class: 'hint-box' }, '密码只保存 scrypt 派生值，不保存明文。主机模式也可以直接用 `--password` 设置。'),
    ),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '取消'),
      h('button', { class: 'primary', onclick: submit }, enabled ? '保存新密码' : '设置密码'),
    ),
  ));
  setTimeout(() => input.focus(), 30);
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
  const isSelf = Boolean(device.self);
  const name = h('input', { value: device.name });
  const submit = async () => {
    try {
      await api(`/api/devices/${device.id}`, {
        method: 'PATCH',
        body: { name: name.value },
      });
      if (isSelf && state.bootstrap?.device) state.bootstrap.device.name = name.value;
      toast('已保存');
      closeModal();
      await refreshDevices();
      renderChrome();
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '重命名设备')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '名称'), name),
      h('div', { class: 'hint-box' }, '名字会同步到所有设备；地址由设备自动上报，不需要手动改。'),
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
  const executor = h('select', {},
    h('option', { value: 'shell' }, '执行命令'),
    h('option', { value: 'agent' }, '让助手执行一段提示'),
    h('option', { value: 'proactive' }, '主动聊天'),
  );
  const command = h('textarea', { rows: '3', placeholder: 'git pull && npm run build' });
  const prompt = h('textarea', { rows: '3', placeholder: '检查今天的日程并总结…' });
  const trigger = h('select', {},
    h('option', { value: 'daily' }, '每天'),
    h('option', { value: 'weekly' }, '每周'),
    h('option', { value: 'every' }, '每隔一段时间'),
    h('option', { value: 'once' }, '只执行一次'),
    h('option', { value: 'custom' }, '自定义 cron（高级）'),
  );
  const time = h('input', { type: 'time', value: '09:00' });
  const date = h('input', { type: 'date' });
  const weekday = h('select', {}, ['周日', '周一', '周二', '周三', '周四', '周五', '周六'].map((label, index) => h('option', { value: String(index), selected: index === 1 }, label)));
  const interval = h('input', { type: 'number', min: '1', value: '2' });
  const unit = h('select', {}, h('option', { value: 'hours' }, '小时'), h('option', { value: 'minutes' }, '分钟'));
  const cron = h('input', { value: '0 9 * * *', placeholder: '分 时 日 月 周' });
  const randomEnabled = switchInput({});
  const randomMin = h('input', { type: 'number', min: '0', max: '1440', value: '10' });
  const randomMax = h('input', { type: 'number', min: '0', max: '1440', value: '30' });
  const device = h('select', {}, h('option', { value: state.bootstrap?.device?.id }, `${state.bootstrap?.device?.name || '本机'}（本机）`), state.devices.filter((d) => !d.self && d.role !== 'server').map((d) => h('option', { value: d.id }, d.name)));

  const triggerFields = h('div', { style: 'display:grid;gap:10px' });
  const executorFields = h('div', { style: 'display:grid;gap:10px' });
  const randomFields = h('div', { class: 'row hidden', style: 'gap:8px;align-items:center' },
    h('span', { class: 'muted small' }, '延迟'),
    randomMin,
    h('span', { class: 'muted small' }, '到'),
    randomMax,
    h('span', { class: 'muted small' }, '分钟'),
  );

  const renderFields = () => {
    const kind = trigger.value;
    const parts = [];
    if (kind === 'daily' || kind === 'weekly' || kind === 'once') {
      if (kind === 'once') parts.push(h('div', { class: 'field' }, h('span', {}, '日期'), date));
      parts.push(h('div', { class: 'field' }, h('span', {}, '时间'), time));
    }
    if (kind === 'weekly') parts.push(h('div', { class: 'field' }, h('span', {}, '星期'), weekday));
    if (kind === 'every') {
      parts.push(h('div', { class: 'row', style: 'gap:8px;align-items:end' },
        h('div', { class: 'field', style: 'flex:1' }, h('span', {}, '间隔'), interval),
        h('div', { class: 'field', style: 'width:100px' }, h('span', {}, '单位'), unit),
      ));
    }
    if (kind === 'custom') parts.push(h('div', { class: 'field' }, h('span', {}, 'Cron（分 时 日 月 周）'), cron));
    triggerFields.replaceChildren(...parts);

    const mode = executor.value;
    executorFields.replaceChildren(
      mode === 'proactive'
        ? h('div', { class: 'hint-box' }, '到点让助手主动说一句话；是否开口仍由模型判断，不会硬发。')
        : mode === 'agent'
          ? h('div', { class: 'field' }, h('span', {}, '提示内容'), prompt)
          : h('div', { class: 'field' }, h('span', {}, '命令'), command),
    );
    randomFields.classList.toggle('hidden', !randomEnabled.checked);
  };

  trigger.addEventListener('change', renderFields);
  executor.addEventListener('change', renderFields);
  randomEnabled.addEventListener('change', renderFields);

  const submit = async () => {
    try {
      const kind = trigger.value;
      const once = kind === 'once';
      let cronExpr = '';
      let runAt = '';
      if (once) {
        if (!date.value) return toast('选一个日期', true);
        runAt = new Date(`${date.value}T${time.value || '09:00'}:00`).toISOString();
      } else if (kind === 'daily' || kind === 'weekly') {
        const [hour, minute] = String(time.value || '09:00').split(':').map(Number);
        cronExpr = `${minute || 0} ${hour || 0} * * ${kind === 'weekly' ? weekday.value : '*'}`;
      } else if (kind === 'every') {
        const n = Math.max(1, Number(interval.value) || 1);
        cronExpr = unit.value === 'hours' ? (n === 1 ? '0 * * * *' : `0 */${n} * * *`) : `*/${n} * * * *`;
      } else {
        if (!cron.value.trim()) return toast('填写 cron 表达式', true);
        cronExpr = cron.value.trim();
      }
      const minimum = Math.max(0, Number(randomMin.value) || 0);
      const maximum = Math.max(minimum, Number(randomMax.value) || minimum);
      const mode = executor.value;
      await api('/api/schedules', {
        method: 'POST',
        body: {
          name: name.value,
          executor: mode,
          command: mode === 'shell' ? command.value : '',
          prompt: mode === 'agent' ? prompt.value : '',
          cron: once ? '' : cronExpr,
          once,
          runAt,
          deviceId: device.value,
          randomEnabled: randomEnabled.checked,
          randomMinMin: minimum,
          randomMaxMin: maximum,
        },
      });
      closeModal();
      toast('已创建');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };

  renderFields();
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '新建定时任务')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '名称'), name),
      h('div', { class: 'field' }, h('span', {}, '做什么'), executor),
      executorFields,
      h('div', { class: 'field' }, h('span', {}, '什么时候'), trigger),
      triggerFields,
      h('div', { class: 'field' }, h('span', {}, '随机时间'),
        h('label', { class: 'row small', style: 'gap:8px' }, randomEnabled, h('span', {}, '在计划时间之后随机延迟')),
      ),
      randomFields,
      h('div', { class: 'field' }, h('span', {}, '在哪台设备执行'), device),
      h('div', { class: 'hint-box' }, '只会在选中的设备上执行；随机延迟只在循环任务上生效。设备离线时不会自动换机器。'),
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
    deviceName: '',
    model: { providerId: '', providerName: '', apiKey: '', model: '', baseURL: '', kind: 'openai', custom: false },
    join: { endpoint: '', password: '', passwordless: false },
    joinPassword: '',
  },
};

const WIZARD_STEPS = {
  create: [
    ['name', '先给它起个名字', '以后它会用这个名字介绍自己。'],
    ['nickname', '它该怎么称呼你？', '这个昵称会随 Harness 同步到所有设备。'],
    ['join-password', '设置局域网加入密码', '作为主机必须设置密码；其它设备在同一局域网搜到后，输入这个密码加入。'],
    ['persona', '你希望它是什么性格？', '之后可以随时在设置里修改。'],
    ['model', '接入一个模型', '选供应商、填 API Key；也可以先跳过。'],
    ['confirm', '准备就绪', '确认一下，马上开始。'],
  ],
  join: [
    ['discover', '找到另一台电脑', '同一局域网会自动发现；也可以手动填地址。'],
    ['password', '输入加入密码', '在另一台电脑的「设备」页设置；地址 + 密码就能加入。'],
    ['confirm', '准备加入', '确认后拉取人格、记忆与配置。'],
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
      h('span', { class: 'choice-text' }, h('strong', {}, title), h('span', {}, desc)),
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
      choice('✦', '创建主机（这台电脑保存数据）', '这台电脑保存共享数据、网页版和任务；其它设备用地址 + 加入密码连接。', 'create'),
      choice('⇄', '连接到已有主机', '这台电脑只作为客户端，连接到别人的主机；自动发现或填地址。', 'join'),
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

  if (id === 'join-password') {
    const input = h('input', { type: 'password', value: wizard.data.joinPassword, placeholder: '设置这台主机的加入密码', oninput: (event) => { wizard.data.joinPassword = event.target.value; } });
    return [
      h('div', { class: 'field' }, h('span', {}, '局域网加入密码'), input),
      h('div', { class: 'hint-box' }, '只有设置了密码的主机才会在同一局域网显示出来；其它设备输入这个密码加入。'),
    ];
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

  if (id === 'model') return modelStep();

  if (id === 'discover') {
    const endpoint = h('input', { id: 'wizard-endpoint', value: wizard.data.join.endpoint, placeholder: 'http://192.168.1.5:17890', oninput: (event) => { wizard.data.join.endpoint = event.target.value; wizard.data.join.verified = false; wizard.data.join.passwordless = false; } });
    return [
      h('div', { class: 'field' },
        h('span', {}, '附近的设备（自动发现）'),
        h('div', { id: 'wizard-nearby', class: 'nearby-list' }, h('div', { class: 'muted small' }, '正在搜索同一局域网的设备…')),
      ),
      h('div', { class: 'field' }, h('span', {}, '或者手动填写地址'), endpoint),
      h('div', { class: 'hint-box' }, '不需要服务器也能用：两台设备都在局域网时，加入对方的 peer 设备即可直接同步数据、互相控制；加入服务器则把大脑放到服务器上。两种都用「地址 + 加入密码」。'),
    ];
  }

  if (id === 'password') {
    const device = h('input', { value: wizard.data.deviceName, placeholder: '这台电脑的名字（可选）', oninput: (event) => { wizard.data.deviceName = event.target.value; } });
    if (wizard.data.join.passwordless) {
      return [
        h('div', { class: 'hint-box' },
          h('div', {}, `目标设备：${wizard.data.join.endpoint || '未选择'}`),
          h('div', { style: 'margin-top:6px' }, '同一局域网匹配，不需要密码。直接点「下一步」即可加入。'),
        ),
        h('div', { class: 'field' }, h('span', {}, '这台电脑的名字'), device),
      ];
    }
    const input = h('input', { type: 'password', value: wizard.data.join.password, placeholder: '加入密码', oninput: (event) => { wizard.data.join.password = event.target.value; wizard.data.join.verified = false; } });
    setTimeout(() => input.focus(), 30);
    return [
      h('div', { class: 'field' }, h('span', {}, `目标设备：${wizard.data.join.endpoint || '未选择'}`), input),
      h('div', { class: 'field' }, h('span', {}, '这台电脑的名字'), device),
      h('div', { class: 'hint-box' }, '点「下一步」会先校验密码；错了直接在这里改。密码只用于加入握手，不会明文保存或传输。'),
    ];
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
  const rows = [['方式', wizard.mode === 'create' ? '创建新 Harness' : '加入已有集群']];
  if (wizard.mode === 'create') {
    rows.push(['助手', wizard.data.name || '坚果'], ['称呼', wizard.data.userName || '未填写'], ['性格', preset.label]);
    rows.push(['模型', model.apiKey && model.model ? `${model.providerName || model.providerId} / ${model.model}` : '稍后配置']);
    rows.push(['加入密码', wizard.data.joinPassword ? '已设置' : '稍后设置']);
  } else {
    rows.push(['设备', wizard.data.join.endpoint || '未选择'], ['加入方式', wizard.data.join.passwordless ? '局域网匹配（免密码）' : wizard.data.join.verified ? '密码已验证' : wizard.data.join.password ? '已填写密码' : '未填写密码']);
  }
  return h('div', { class: 'wizard-summary' }, rows.map(([label, value]) => h('div', {}, h('span', {}, label), h('span', {}, value))));
}

async function startDiscoverPolling() {
  const box = () => $('#wizard-nearby');
  const refresh = async () => {
    const target = box();
    if (!target) return;
    try {
      const data = await apiPublic('/api/bootstrap');
      const list = data.nearby || [];
      if (!list.length) {
        target.replaceChildren(h('div', { class: 'muted small' }, '没有发现设备。确认另一台已打开、在同一局域网，并允许了防火墙；也可以手动填写地址。'));
        return;
      }
      target.replaceChildren(
        ...list.map((device) => {
          const label = device.mode === 'server'
            ? '服务器'
            : device.mode === 'client'
              ? `客户端 · 大脑在 ${device.serverName || device.serverUrl || '服务器'}`
              : device.joinMode === 'lan'
                ? '局域网设备 · 免密码'
                : '局域网设备';
          const joinTarget = device.joinTarget || device.endpoint;
          return h('div', { class: 'nearby-item' },
            h('div', { style: 'flex:1;min-width:0' },
              h('strong', {}, device.name),
              h('div', { class: 'muted small' }, `${device.platform} · ${device.endpoint} · ${label}`),
            ),
            device.joinable
              ? h('button', {
                class: 'sm primary',
                onclick: () => {
                  wizard.data.join.endpoint = joinTarget;
                  wizard.data.join.verified = false;
                  if (device.joinMode === 'lan') {
                    // 同一局域网直接匹配：不填密码，跳到确认页。
                    wizard.data.join.passwordless = true;
                    wizard.data.join.password = '';
                    wizard.step = WIZARD_STEPS.join.length - 1;
                  } else {
                    wizard.data.join.passwordless = false;
                    wizard.step += 1;
                  }
                  renderWizard();
                },
              }, device.joinMode === 'lan' ? '直接连接' : device.mode === 'client' ? '加入其服务器' : '加入')
              : h('span', { class: 'muted small' }, '不能直接加入'),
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

  // 密码这一步当场验证：错了就停在这里改，不用退回去重选设备。
  // 局域网免密码匹配直接过。
  if (!skip && wizard.mode === 'join' && current === 'password' && !wizard.data.join.passwordless) {
    void verifyWizardPassword();
    return;
  }

  if (wizard.step < steps.length - 1) {
    wizard.step += 1;
    renderWizard();
    return;
  }
  void finishWizard();
}

async function verifyWizardPassword() {
  if (wizard.busy) return;
  wizard.busy = true;
  renderWizard();
  try {
    const result = await apiPublic('/api/join/check', {
      method: 'POST',
      body: {
        serverUrl: wizard.data.join.endpoint.trim(),
        password: wizard.data.join.password,
        deviceName: wizard.data.deviceName.trim(),
      },
    });
    wizard.data.join.verified = true;
    wizard.data.join.serverName = result.name || '';
    toast(`密码正确${result.name ? `，目标是「${result.name}」` : ''}`);
    wizard.step += 1;
  } catch (err) {
    wizard.data.join.verified = false;
    toast(err.message, true);
  } finally {
    wizard.busy = false;
    renderWizard();
  }
}

function validateWizardStep(id) {
  if (id === 'name' && !wizard.data.name.trim()) return '给助手起个名字';
  if (id === 'join-password' && !wizard.data.joinPassword.trim()) return '作为主机需要设置加入密码';
  if (id === 'discover' && !wizard.data.join.endpoint.trim()) return '选择附近的设备，或填写地址';
  if (id === 'password' && !wizard.data.join.passwordless && !wizard.data.join.password) return '填写加入密码';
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
          joinPassword: wizard.data.joinPassword || undefined,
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
    } else {
      result = await apiPublic('/api/join', {
        method: 'POST',
        body: {
          serverUrl: wizard.data.join.endpoint.trim(),
          password: wizard.data.join.password,
          deviceName: wizard.data.deviceName.trim(),
        },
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
  let route = location.hash.slice(1) || 'assistant';
  route = normalizeRoute(route);
  if (route !== state.route) navigate(route, { push: false });
});

// 左下角「设备 ›」：只绑一次，跳到设备页
document.getElementById('device-summary')?.addEventListener('click', () => { location.hash = '#connect'; });

// 手机端侧栏：和桌面一样的导航，只是收成抽屉。
document.getElementById('mobile-menu')?.addEventListener('click', openMobileSidebar);
document.getElementById('sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);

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

boot();
