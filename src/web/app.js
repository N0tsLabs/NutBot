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
  ['devices', '设备'],
  ['tasks', '执行记录'],
  ['memory', '记忆'],
  ['models', '模型'],
  ['automation', '自动化'],
  ['settings', '设置'],
];

const PAGE_META = {
  assistant: ['助手', '和它说一句话，它自己决定做什么'],
  devices: ['设备', '配对后的电脑共享同一个 Harness'],
  tasks: ['执行记录', '对话里产生的工具调用与任务'],
  memory: ['记忆', '随 Harness 同步的长期记忆'],
  models: ['模型', '选择供应商、填入 Key，或完全自定义'],
  automation: ['自动化', '定时任务、技能与 MCP 配置'],
  settings: ['设置', '人格、执行策略与 agent 模板'],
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

const state = {
  token: localStorage.getItem('n0ts.token') || '',
  route: 'assistant',
  bootstrap: null,
  devices: [],
  tasks: [],
  skills: [],
  tasksLoading: false,
  memoryQuery: '',
  modelQuery: '',
  automationTab: 'schedules',
  openTask: null,
  es: null,
  modal: null,
  chat: { messages: [], pending: false, runId: null, loaded: false, approvals: [], streaming: '', pendingImages: [] },
  voice: { ptt: false, hotkey: 'Ctrl+Shift+Space' },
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

function badge(status) {
  return h('span', { class: `badge ${status}` }, STATUS_LABEL[status] || status);
}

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
  await Promise.allSettled([refreshDevices(), refreshTasks(), refreshSkills()]);
  renderChrome();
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

function renderChrome() {
  const harness = state.bootstrap?.harness;
  // 产品名固定「坚果助手」；助手自己的名字（人格）放在副标题里，避免混淆。
  $('#brand-name').textContent = '坚果助手';
  $('#brand-sub').textContent = harness?.name ? `${harness.name} · N0tsBot` : 'N0tsBot';
  $('#self-device').textContent = state.bootstrap?.device?.name || '本机';
  $('#self-endpoint').textContent = state.bootstrap?.endpoint || '';
  const [title, subtitle] = PAGE_META[state.route] || PAGE_META.assistant;
  $('#page-title').textContent = title;
  $('#page-sub').textContent = subtitle;
  for (const button of document.querySelectorAll('#nav button')) {
    button.classList.toggle('active', button.dataset.route === state.route);
  }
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
  source.addEventListener('chat.event', (event) => {
    const payload = JSON.parse(event.data);
    if (payload.type === 'delta') {
      state.chat.streaming += payload.text || '';
      state.chat.pending = true;
      renderChatList();
      updateChatChrome();
      return;
    }
    if (payload.type === 'approval') {
      state.chat.approvals.push({ id: payload.id, tool: payload.tool, args: payload.args });
      renderChatList();
    }
    if (payload.type === 'approval.resolved') {
      state.chat.approvals = state.chat.approvals.filter((approval) => approval.id !== payload.id);
      renderChatList();
    }
    if (payload.type === 'message' && payload.message?.role === 'assistant') {
      state.chat.streaming = '';
    }
    if (payload.type === 'run.end') {
      state.chat.pending = false;
      state.chat.runId = null;
      state.chat.approvals = [];
      state.chat.streaming = '';
      updateChatChrome();
    }
    if (['message', 'tool', 'run.end'].includes(payload.type)) scheduleChatRefresh();
  });
  source.onerror = () => setConn(false, '重连中');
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

function chatMessageNode(message) {
  const mine = message.role === 'user';
  const error = message.kind === 'error';
  const images = (message.images || []).map((sha) =>
    h('img', {
      class: 'chat-image',
      src: `/api/blobs/${sha}?token=${encodeURIComponent(state.token)}`,
      alt: '图片',
      loading: 'lazy',
    }),
  );
  return h('div', { class: `chat-msg ${mine ? 'user' : 'assistant'}` },
    h('div', { class: `chat-bubble${error ? ' error' : ''}` },
      h('div', { class: `chat-text${mine ? '' : ' rich'}` }, mine ? (message.text || '') : richText(message.text)),
      images.length ? h('div', { class: 'chat-images' }, images) : null,
      message.compact ? null : h('div', { class: 'chat-meta' },
        fmtTime(message.at),
        message.model ? ` · ${message.model}` : '',
      ),
    ),
  );
}

function toolMessageNode(message) {
  const result = message.result || {};
  const path = message.args?.path || '';
  let body;
  if (!message.ok) {
    body = h('pre', { class: 'tool-pre' }, String(result.error || '执行失败'));
  } else if (message.tool === 'list_dir') {
    const entries = Array.isArray(result.entries) ? result.entries : [];
    body = h('div', { class: 'tool-entries' },
      entries.slice(0, 20).map((entry) =>
        h('div', { class: 'tool-entry' },
          h('span', {}, `${entry.type === 'dir' ? '📁' : '📄'} ${entry.name}`),
          h('span', { class: 'muted small' }, entry.type === 'dir' ? '' : fmtBytes(entry.size)),
        ),
      ),
      entries.length > 20 ? h('div', { class: 'muted small' }, `…还有 ${entries.length - 20} 项`) : null,
    );
  } else {
    body = h('pre', { class: 'tool-pre' }, String(result.text || '').slice(0, 1000));
  }

  return h('div', { class: `tool-card${message.ok ? '' : ' err'}` },
    h('div', { class: 'tool-head' },
      h('span', { class: 'tool-icon' }, message.tool === 'read_file' ? '📄' : '📁'),
      h('strong', {}, message.tool || 'tool'),
      h('span', { class: 'muted small', style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis' }, path),
      h('span', { class: `badge ${message.ok ? 'succeeded' : 'failed'}` }, message.ok ? '完成' : '失败'),
    ),
    body,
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
  const decide = async (approved, button) => {
    button.disabled = true;
    try {
      await api('/api/chat/approve', { method: 'POST', body: { id: approval.id, approve: approved } });
    } catch (err) {
      toast(err.message, true);
    }
  };
  return h('div', { class: 'approval-card' },
    h('div', { class: 'row', style: 'gap:8px' },
      h('span', {}, '🔐'),
      h('strong', {}, '需要你批准'),
      h('span', { class: 'chip' }, approval.tool),
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted small' }, args.device ? `设备：${args.device}` : ''),
    ),
    h('div', { class: 'approval-detail' }, detail),
    h('div', { class: 'row', style: 'justify-content:flex-end' },
      h('button', { class: 'sm ghost', onclick: (event) => decide(false, event.target) }, '拒绝'),
      h('button', { class: 'sm primary', onclick: (event) => decide(true, event.target) }, '允许'),
    ),
  );
}

function chatNodes() {
  if (!state.chat.messages.length) {
    return [h('div', { class: 'chat-empty' },
      h('span', { class: 'big' }, '◈'),
      h('p', {}, '说一句话，比如「看看 D:\\project 里有什么」'),
      h('p', { class: 'muted small' }, '它会自己决定是直接回答，还是先调用工具查看。'),
    )];
  }
  const nodes = state.chat.messages.map((message) =>
    message.role === 'tool' ? toolMessageNode(message) : chatMessageNode(message),
  );
  for (const approval of state.chat.approvals) nodes.push(approvalNode(approval));
  if (state.chat.streaming) {
    nodes.push(h('div', { class: 'chat-msg assistant' },
      h('div', { class: 'chat-bubble streaming' }, state.chat.streaming),
    ));
  }
  if (state.chat.pending && !state.chat.streaming) {
    nodes.push(h('div', { class: 'chat-msg assistant' },
      h('div', { class: 'chat-bubble typing' }, h('span', { class: 'typing-ellipsis' }, '...')),
    ));
  }
  return nodes;
}

function renderChatList() {
  const list = $('#chat-list');
  if (!list) return;
  list.replaceChildren(...chatNodes());
  list.scrollTop = list.scrollHeight;
}

function updateChatChrome() {
  const stop = $('#chat-stop');
  const send = $('#chat-send');
  const status = $('#chat-status');
  if (stop) stop.classList.toggle('hidden', !state.chat.pending);
  if (send) send.disabled = state.chat.pending;
  if (status) status.textContent = state.chat.pending ? '正在思考…' : '';
}

async function refreshChat() {
  const data = await api('/api/chat/messages');
  state.chat.messages = data.messages || [];
  state.chat.loaded = true;
  renderChatList();
  updateChatChrome();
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
  box.classList.toggle('hidden', !state.chat.pendingImages.length);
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
  );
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
  if (!text && !images.length) return toast('说点什么，或者发一张图片', true);
  state.chat.streaming = '';
  state.chat.pending = true;
  input.value = '';
  updateChatChrome();
  renderChatList();
  try {
    const result = await api('/api/chat/messages', { method: 'POST', body: { text, images } });
    for (const image of state.chat.pendingImages) URL.revokeObjectURL(image.url);
    state.chat.pendingImages = [];
    renderPendingImages();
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

async function stopChat() {
  try {
    await api('/api/chat/stop', { method: 'POST' });
  } catch (err) {
    toast(err.message, true);
  }
}

const views = {
  async assistant() {
    await refreshChat().catch(() => {});
    const input = h('textarea', { id: 'chat-input', rows: '2', placeholder: '和坚果说点什么…' });
    const send = h('button', { id: 'chat-send', class: 'primary', onclick: () => sendChat() }, '发送');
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
    const fileInput = h('input', { id: 'chat-image-input', type: 'file', accept: 'image/*', multiple: true, class: 'hidden' });
    const imagePreview = h('div', { id: 'chat-images', class: 'chat-images-preview hidden' });
    const attach = h('button', { class: 'ghost sm', title: '发送图片', onclick: () => fileInput.click() }, '🖼 图片');
    fileInput.addEventListener('change', () => {
      for (const file of fileInput.files || []) addChatImage(file);
      fileInput.value = '';
    });

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendChat();
      }
    });
    input.addEventListener('paste', (event) => {
      const files = [...(event.clipboardData?.items || [])]
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter(Boolean);
      if (files.length) {
        event.preventDefault();
        for (const file of files) addChatImage(file);
      }
    });
    setTimeout(() => {
      input.focus();
      renderPendingImages();
      updatePttButton();
      const list = $('#chat-list');
      if (list) list.scrollTop = list.scrollHeight;
    }, 40);

    return h('div', { class: 'chat-wrap' },
      h('div', { id: 'chat-list', class: 'chat-list' }, chatNodes()),
      h('div', {
        class: 'chat-composer card',
        ondragover: (event) => event.preventDefault(),
        ondrop: (event) => {
          event.preventDefault();
          for (const file of event.dataTransfer?.files || []) addChatImage(file);
        },
      },
        fileInput,
        imagePreview,
        input,
        h('div', { class: 'composer-row' },
          h('span', { class: 'muted small' }, `${state.bootstrap?.device?.name || '本机'} · 本机工具`),
          h('span', { class: 'spacer' }),
          status,
          attach,
          mic,
          stop,
          send,
        ),
      ),
    );
  },

  async tasks() {
    await refreshTasks();
    return h('div', {},
      h('div', { class: 'toolbar' },
        h('span', { class: 'muted small' }, `共 ${state.tasks.length} 条执行记录`),
        h('span', { class: 'spacer' }),
        h('button', { class: 'ghost sm', onclick: () => render() }, '刷新'),
      ),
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
                      if (!confirm(`从 Harness 中移除「${device.name}」？\n它需要重新配对才能接入。`)) return;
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
    );
  },

  async memory() {
    const query = new URLSearchParams({ limit: '100' });
    if (state.memoryQuery) query.set('q', state.memoryQuery);
    const [data, profileData] = await Promise.all([
      api(`/api/memory?${query}`),
      api('/api/memory?prefix=profile%2F&limit=50'),
    ]);
    const search = debounce(() => render({ silent: true }), 260);
    const knownProfile = Object.fromEntries(
      (profileData.items || [])
        .map((item) => [String(item.key || '').replace(/^profile\//, ''), item.value])
        .filter(([key]) => PROFILE_FIELDS[key]),
    );
    const missingCount = Object.keys(PROFILE_FIELDS).filter((key) => !knownProfile[key]).length;

    return h(
      'div',
      {},
      h('div', { class: 'section-title' }, h('h2', {}, '关于你'), h('span', { class: 'spacer' }),
        h('span', { class: 'muted small' }, missingCount ? `还差 ${missingCount} 项` : '已经比较了解你')),
      h('div', { class: 'card' },
        h('div', { class: 'profile-grid' },
          Object.entries(PROFILE_FIELDS).map(([key, label]) => {
            const value = knownProfile[key];
            return h('div', { class: `profile-item${value ? ' known' : ''}` },
              h('div', { class: 'profile-label' }, label),
              h('div', { class: 'profile-value' }, value ? truncate(stringify(value), 70) : '还不知道'),
              h('button', { class: 'ghost sm', onclick: () => openMemoryForm(`profile/${key}`) }, value ? '修改' : '补充'),
            );
          }),
        ),
        h('div', { class: 'hint-box', style: 'margin-top:14px' }, '助手会在聊天里慢慢问，不会一次填表；你也可以直接补充，所有设备同步。'),
      ),
      h('div', { class: 'section-title' }, h('h2', {}, '记忆与事实')),
      h(
        'div',
        { class: 'toolbar' },
        h('input', { id: 'memory-search', placeholder: '搜索记忆…', value: state.memoryQuery, oninput: (event) => { state.memoryQuery = event.target.value; search(); } }),
        h('button', { class: 'primary', onclick: () => openMemoryForm() }, '＋ 写入记忆'),
      ),
      h(
        'div',
        { class: 'card pad-none' },
        data.items.length
          ? h(
              'div',
              { class: 'table-wrap' },
              h(
                'table',
                {},
                h('thead', {}, h('tr', {}, h('th', {}, 'Key'), h('th', {}, '内容'), h('th', {}, '来源'), h('th', {}, '更新'), h('th', {}, ''))),
                h(
                  'tbody',
                  {},
                  data.items.map((item) =>
                    h(
                      'tr',
                      {},
                      h('td', { class: 'mono' }, item.key),
                      h('td', {}, truncate(item.type === 'list' ? (item.items || []).map((entry) => entry.text).join(' | ') : stringify(item.value), 90)),
                      h('td', { class: 'muted small mono' }, item.deviceId || '—'),
                      h('td', { class: 'muted small' }, fmtTime(item.updatedAt)),
                      h('td', {}, h('button', {
                        class: 'sm danger',
                        onclick: async () => {
                          if (!confirm(`删除记忆 ${item.key}？`)) return;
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
      h('p', { class: 'muted small', style: 'margin-top:12px' }, `共 ${data.stats.keys} 条 · 约 ${formatBytes(data.stats.approxBytes)} · op log seq ${data.stats.latestSeq}。冲突按 HLC 合并，离线写入也不会丢。`),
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
                    h('button', { class: 'sm danger', onclick: async () => { if (!confirm(`删除「${schedule.name}」？`)) return; await api(`/api/schedules/${schedule.id}`, { method: 'DELETE' }); render({ silent: true }); } }, '删除'),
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
                  h('button', { class: 'sm danger', onclick: async () => { if (!confirm(`删除技能 ${skill.name}？`)) return; await api(`/api/skills?name=${encodeURIComponent(skill.name)}`, { method: 'DELETE' }); await refreshSkills(); render({ silent: true }); } }, '删除'),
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
                h('td', {}, h('button', { class: 'sm danger', onclick: async () => { if (!confirm(`删除 ${server.name}？`)) return; await api(`/api/mcp?name=${encodeURIComponent(server.name)}`, { method: 'DELETE' }); render({ silent: true }); } }, '删除')),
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
    const voiceLang = h('select', {}, [
      ['zh-CN', '中文（zh-CN）'],
      ['en-US', 'English（en-US）'],
    ].map(([value, label]) => h('option', { value, selected: (voiceStatus.culture || 'zh-CN') === value }, label)));
    const voiceSpeak = h('input', { type: 'checkbox', checked: voiceStatus.autoSpeak !== false });
    const voiceHotkey = h('input', { value: voiceStatus.hotkey || 'Ctrl+Shift+Space', placeholder: '例如 Ctrl+Shift+Space' });
    const voiceStateText = !voiceStatus.supported
      ? '当前系统不支持（仅 Windows 离线语音）'
      : voiceStatus.lastError
        ? `不可用：${voiceStatus.lastError}`
        : voiceStatus.running
          ? '监听中'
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

    const mode = h('select', {}, ['allowlist', 'ask', 'full'].map((value) => h('option', { value, selected: config.policy.defaultMode === value }, value)));
    const onMiss = h('select', {}, [['ask', '转人工批准'], ['deny', '直接拒绝']].map(([value, label]) => h('option', { value, selected: config.policy.onMiss === value }, label)));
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

    const profileName = h('select', {}, Object.keys(config.agent.profiles).map((key) => h('option', { value: key, selected: config.agent.defaultProfile === key }, key)));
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
    const autoLaunch = h('input', { type: 'checkbox' });
    if (desktop) {
      desktop.getAutoLaunch().then((enabled) => { autoLaunch.checked = Boolean(enabled); }).catch(() => {});
    }

    return h(
      'div',
      {},
      h('div', { class: 'section-title' }, h('h2', {}, '这个 Harness 是谁')),
      h(
        'div',
        { class: 'card', style: 'display:grid;gap:14px' },
        h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
          h('div', { class: 'field' }, h('span', {}, 'Harness 名称'), name),
          h('div', { class: 'field' }, h('span', {}, '助手自称'), personaName),
        ),
        h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
          h('div', { class: 'field' }, h('span', {}, '你的昵称'), userName),
          h('div', { class: 'field' }, h('span', {}, '主动交互'),
            h('label', { class: 'row small', style: 'height:38px;gap:8px' },
              proactiveEnabled,
              h('span', {}, proactiveEnabled.checked ? '开启（可随时关闭）' : '已关闭'),
            ),
          ),
        ),
        h('div', { class: 'field' }, h('span', {}, '语气'), tone),
        h('div', { class: 'field' }, h('span', {}, '边界'), boundaries),
        h('div', { class: 'field' }, h('span', {}, '附加要求'), systemPrompt),
        h('div', { class: 'field' }, h('span', {}, '注入给 agent 的样子'), preview),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: saveHarness }, '保存并同步')),
      ),
      h('p', { class: 'muted small' }, '这些内容存在共享状态里：在任意一台设备修改，几秒内所有设备都会变成同一个助手。'),

      h('div', { class: 'section-title' }, h('h2', {}, '浏览器')),
      h('div', { class: 'card', style: 'display:grid;gap:12px' },
        h('div', { class: 'row' },
          h('span', { class: `browser-state ${browser.connected ? 'ok' : 'off'}` },
            h('span', { class: 'dot' }),
            browser.connected
              ? `已连接${browser.extensionVersion ? ` · 扩展 v${browser.extensionVersion}` : ''}`
              : browser.running
                ? '未连接：扩展没有连上'
                : browser.installed
                  ? '未连接：Kimi daemon 没有运行'
                  : '未连接：还没有安装 Kimi 扩展',
          ),
          h('span', { class: 'spacer' }),
          h('button', { class: 'ghost sm', onclick: () => render() }, '重新检测'),
        ),
        browser.connected
          ? h('div', { class: 'hint-box' }, 'Agent 可以通过 Kimi 浏览器扩展操作你当前登录的浏览器；点击、填表、打开页面会先弹审批。')
          : h('div', { class: 'hint-box', style: 'display:grid;gap:10px' },
              h('div', {}, '按 Kimi 官方步骤安装并连接扩展：'),
              h('ol', { style: 'margin:0 0 0 18px;padding:0;display:grid;gap:4px' },
                h('li', {}, '安装 Kimi 浏览器扩展（Chrome / Edge），并固定到工具栏；'),
                h('li', {}, '打开扩展，按提示登录并允许连接本机；'),
                h('li', {}, '如果本机还没有 daemon，先运行下面的官方安装命令；'),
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
              h('pre', { class: 'log', style: 'max-height:none;font-size:11px' },
                browser.installCommand || 'irm https://cdn.kimi.com/webbridge/install.ps1 | iex'),
            ),
      ),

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
          h('div', { class: 'field' }, h('span', {}, '识别语言'), voiceLang),
        ),
        h('div', { class: 'field' }, h('span', {}, '按住说话快捷键'), voiceHotkey),
        h('div', { class: 'field' }, h('span', {}, '语音回复'),
          h('label', { class: 'row small', style: 'height:38px;gap:8px' }, voiceSpeak, h('span', {}, '朗读助手回复')),
        ),
        h('div', { class: 'hint-box' }, '中文唤醒词（坚果、贾维斯）可直接用；英文 Jarvis 需要 Windows 安装 English (US) 语音识别包，并把识别语言切到 en-US。声纹未启用，任何人喊唤醒词都能唤醒。按住快捷键（默认 Ctrl+Shift+Space）或聊天页「按住说话」可直接说话，不需要开启常驻语音。'),
        h('div', { class: 'row' },
          h('button', {
            class: 'primary',
            onclick: async () => {
              try {
                const result = await api('/api/voice/config', {
                  method: 'PUT',
                  body: { enabled: voiceEnabled.checked, wakeWord: voiceWake.value, culture: voiceLang.value, autoSpeak: voiceSpeak.checked, hotkey: voiceHotkey.value },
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
          h('div', { class: 'field' }, h('span', {}, '默认模式'), mode),
          h('div', { class: 'field' }, h('span', {}, '白名单未命中'), onMiss),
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
        h('div', { class: 'field' }, h('span', {}, '默认 profile'), profileName),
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

function openModal(content, options = {}) {
  closeModal();
  const root = $('#modal-root');
  root.classList.remove('hidden');
  root.replaceChildren(h('div', { class: 'modal', onclick: (event) => event.stopPropagation() }, content));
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
      api(`/api/models/catalog?q=${encodeURIComponent(providerId)}&limit=5`),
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
  const modelSelect = h(
    'select',
    { size: Math.min(8, Math.max(3, models.length)) },
    models.map((model) =>
      h('option', {
        value: model.id,
        selected: selected?.provider === providerId ? selected.model === model.id : models[0]?.id === model.id,
      }, `${model.name} · ${model.id}`),
    ),
  );
  const status = h('span', { class: 'muted small' }, '');

  const test = async () => {
    status.textContent = '测试中…';
    try {
      const result = await api('/api/models/test', {
        method: 'POST',
        body: { providerId, apiKey: key.value || undefined, model: modelSelect.value },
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
          makeDefault: { model: modelSelect.value },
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
      h('div', { class: 'field' }, h('span', {}, '模型（可多选一）'), h('div', { class: 'model-picker' }, modelSelect)),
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
  const kind = h('select', {}, [
    ['openai', 'OpenAI 兼容（大多数）'],
    ['anthropic', 'Anthropic 原生'],
    ['google', 'Google Gemini'],
  ].map(([value, label]) => h('option', { value }, label)));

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
      h('div', { class: 'field' }, h('span', {}, '协议'), kind),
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

function openJoin() {
  const endpoint = h('input', { id: 'join-endpoint', placeholder: 'http://192.168.1.5:17890' });
  const code = h('input', { id: 'join-code', placeholder: '另一台电脑上显示的配对码' });
  const deviceName = h('input', { placeholder: '这台电脑的名字（可选）' });
  const pairing = h('textarea', { rows: '2', placeholder: '（可选）也可以直接粘贴完整的配对信息' });
  const nearby = h('div', { class: 'nearby-list' }, h('div', { class: 'muted small' }, '正在搜索同一局域网的设备…'));

  const refresh = async () => {
    try {
      const data = await apiPublic('/api/bootstrap');
      const list = (data.nearby || []).filter((device) => device.mode !== 'client');
      if (!list.length) {
        nearby.replaceChildren(
          h('div', { class: 'muted small' }, '没有发现设备。确认另一台已打开、在同一局域网，并允许了 Windows 防火墙。'),
        );
        return;
      }
      nearby.replaceChildren(
        ...list.map((device) =>
          h('div', { class: 'nearby-item' },
            h('div', { style: 'flex:1;min-width:0' },
              h('strong', {}, device.name),
              h('div', { class: 'muted small' }, `${device.platform} · ${device.endpoint}`),
            ),
            h('button', {
              class: 'sm',
              onclick: () => {
                endpoint.value = device.endpoint;
                code.focus();
                toast(`已选择 ${device.name}，请输入它显示的配对码`);
              },
            }, '选择'),
          ),
        ),
      );
    } catch (err) {
      nearby.replaceChildren(h('div', { class: 'muted small' }, `搜索失败：${err.message}`));
    }
  };
  const timer = setInterval(refresh, 4000);
  refresh();

  const submit = async () => {
    try {
      const result = await apiPublic('/api/pair/join', {
        method: 'POST',
        body: {
          pairing: pairing.value.trim(),
          endpoint: endpoint.value.trim(),
          code: code.value.trim(),
          deviceName: deviceName.value,
        },
      });
      clearInterval(timer);
      storeToken(result.uiToken);
      toast('已加入');
      await boot();
    } catch (err) {
      toast(err.message, true);
    }
  };

  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '加入已有 Harness')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' },
        h('span', {}, '附近的设备（同一局域网，自动发现）'),
        nearby,
      ),
      h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
        h('div', { class: 'field' }, h('span', {}, '设备地址'), endpoint),
        h('div', { class: 'field' }, h('span', {}, '配对码'), code),
      ),
      h('div', { class: 'field' }, h('span', {}, '设备名'), deviceName),
      h('div', { class: 'field' }, h('span', {}, '已有配对信息（可选）'), pairing),
      h('div', { class: 'hint-box' }, '加入后会拉取人格、配置、记忆、技能和定时任务。配对码在另一台电脑的「设备 → 配对一台新电脑」里生成。'),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消'), h('button', { class: 'primary', onclick: submit }, '加入')),
  ), { onClose: () => clearInterval(timer) });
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

function openCreateHarness() {
  const name = h('input', { value: '坚果', placeholder: '比如：坚果、小助手、Jarvis' });
  const userName = h('input', { placeholder: '我该怎么称呼你？' });
  const deviceName = h('input', { placeholder: '这台电脑的名字（可选）' });
  const proactive = h('input', { type: 'checkbox', checked: true });
  let preset = 'concise';

  const cards = Object.entries(PERSONA_PRESETS).map(([key, value]) =>
    h(
      'button',
      {
        type: 'button',
        class: `radio-card${key === preset ? ' active' : ''}`,
        onclick: () => {
          preset = key;
          for (const card of cards) card.classList.toggle('active', card.dataset.preset === key);
        },
        dataset: { preset: key },
      },
      h('strong', {}, value.label),
      h('span', {}, value.tone),
    ),
  );

  const submit = async () => {
    if (!name.value.trim()) return toast('给助手起个名字', true);
    const chosen = PERSONA_PRESETS[preset];
    try {
      const result = await apiPublic('/api/harness/init', {
        method: 'POST',
        body: {
          name: name.value.trim(),
          userName: userName.value.trim(),
          deviceName: deviceName.value.trim(),
          persona: { tone: chosen.tone, boundaries: chosen.boundaries },
          proactive: { enabled: proactive.checked },
        },
      });
      storeToken(result.uiToken);
      toast('已创建，开始使用');
      await boot();
    } catch (err) {
      toast(err.message, true);
    }
  };

  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '先认识一下')),
    h('div', { class: 'modal-body' },
      h('p', { class: 'muted', style: 'margin:0' }, '这些设置会随 Harness 同步：以后在任何一台电脑打开，都是同一个助手。'),
      h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
        h('div', { class: 'field' }, h('span', {}, '助手叫什么'), name),
        h('div', { class: 'field' }, h('span', {}, '你的昵称'), userName),
      ),
      h('div', { class: 'field' },
        h('span', {}, '它的性格'),
        h('div', { class: 'radio-cards' }, cards),
      ),
      h('label', { class: 'row small', style: 'gap:8px' },
        proactive,
        h('span', {}, '允许它主动找我（默认开启，可随时在设置里关闭）'),
      ),
      h('div', { class: 'hint-box' }, '主动消息会遵守静默时段（23:00–08:00），并有每日上限，避免变成骚扰。'),
      h('div', { class: 'field' }, h('span', {}, '这台电脑的名字（可选）'), deviceName),
    ),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '取消'),
      h('button', { class: 'primary', onclick: submit }, '创建并开始'),
    ),
  ));
  name.focus();
}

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

function openMemoryForm(prefillKey = '') {
  const key = h('input', { value: prefillKey, placeholder: 'profile/tone 或 fact/office-address' });
  const value = h('textarea', { placeholder: '值：字符串或 JSON' });
  const tags = h('input', { placeholder: '标签，逗号分隔（可选）' });
  const submit = async () => {
    try {
      let parsed = value.value;
      try { parsed = JSON.parse(value.value); } catch { /* 纯文本 */ }
      await api('/api/memory', { method: 'POST', body: { key: key.value.trim(), value: parsed, tags: tags.value.split(',').map((item) => item.trim()).filter(Boolean) } });
      closeModal();
      toast('已写入，并同步到所有设备');
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '写入记忆')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, 'Key'), key),
      h('div', { class: 'field' }, h('span', {}, '值'), value),
      h('div', { class: 'field' }, h('span', {}, '标签'), tags),
      h('div', { class: 'hint-box' }, '约定：profile/* 偏好、fact/* 事实、journal/* 过程记录。'),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消'), h('button', { class: 'primary', onclick: submit }, '写入')),
  ));
  if (prefillKey) value.focus();
  else key.focus();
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

function openServerJoin() {
  const serverUrl = h('input', { value: '', placeholder: 'http://1.2.3.4:17890 或 https://bot.example.com' });
  const password = h('input', { type: 'password', placeholder: '服务器密码' });
  const deviceName = h('input', { placeholder: '这台电脑的名字（可选）' });
  const submit = async () => {
    try {
      const result = await apiPublic('/api/server/join', {
        method: 'POST',
        body: { serverUrl: serverUrl.value.trim(), password: password.value, deviceName: deviceName.value },
      });
      storeToken(result.uiToken);
      toast('已连接服务器');
      await boot();
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h('div', {},
    h('div', { class: 'modal-head' }, h('h3', {}, '连接服务器')),
    h('div', { class: 'modal-body' },
      h('div', { class: 'field' }, h('span', {}, '服务器地址'), serverUrl),
      h('div', { class: 'field' }, h('span', {}, '密码'), password),
      h('div', { class: 'field' }, h('span', {}, '这台电脑的名字'), deviceName),
      h('div', { class: 'hint-box' }, '服务器需要先运行 `n0ts server --password ...`。密码只用于加入握手，不会明文上传；之后用服务器签发的设备令牌通信。'),
    ),
    h('div', { class: 'modal-foot' }, h('button', { class: 'ghost', onclick: closeModal }, '取消'), h('button', { class: 'primary', onclick: submit }, '连接')),
  ));
  serverUrl.focus();
}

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
      h('div', { class: 'field' }, h('span', {}, '或者手动填写地址'), endpoint),
      h('div', { class: 'hint-box' }, '需要另一台电脑已经创建好 Harness，并打开了「配对一台新电脑」生成配对码。'),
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
        ...list.map((device) =>
          h('div', { class: 'nearby-item' },
            h('div', { style: 'flex:1;min-width:0' },
              h('strong', {}, device.name),
              h('div', { class: 'muted small' }, `${device.platform} · ${device.endpoint}`),
            ),
            h('button', {
              class: 'sm',
              onclick: () => {
                wizard.data.join.endpoint = device.endpoint;
                wizard.step += 1;
                renderWizard();
              },
            }, '选择'),
          ),
        ),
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
