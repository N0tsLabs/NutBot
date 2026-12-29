import { reactive, ref } from 'vue';
import { api, apiPublic, getToken, setToken } from '../services/api.js';
import { applyTheme } from './useTheme.js';
import { toast } from './useToast.js';
import { toolLabel, toolDigest } from '../utils/format.js';

const APPROVAL_MODE_KEY = 'n0ts.approvalMode';

export const store = reactive({
  bootState: 'boot', // 'boot' | 'wizard' | 'login' | 'ready'
  connected: false,
  connLabel: '连接中…',

  harness: null,
  config: null,
  identity: null,
  devices: [],
  projects: [],
  workers: [],
  activeProjectId: '',
  focusedTaskId: '',
  approvals: [],
  liveTasks: [],
  flows: { defs: [], runs: [] },
  balance: { providers: [], updatedAt: '' },
  updateStatus: { status: 'idle' },

  voice: {
    supported: false,
    enabled: false,
    running: false,
    armed: false,
    phase: 'idle', // idle | loading | listening | thinking | speaking | error
    wakeWord: '小坚果',
    partial: '',
    lastHeard: '',
    level: { rms: 0, peak: 0, at: 0 },
    spectrum: [],
    error: '',
  },

  chat: {
    sessionId: 'main',
    loadingOlder: false,
    sending: false,
    showGoal: false,
    taskRevision: {},
    sessions: { main: null, tasks: [] },
    messages: [],
    hasMore: false,
    pending: false,
    runId: '',
    streaming: '',
    thinkingText: '',
    activity: '',
    liveRun: null, // { runId, startedAt, steps: [], thinking: string, done: boolean }
    todos: [],
    sessionApprovals: [],
    goal: null,
    planMode: false,
    approvalMode: localStorage.getItem(APPROVAL_MODE_KEY) === 'auto' ? 'auto' : 'ask',
    quickModels: null,
    replyTo: null,
    pendingFiles: [],
  },
});

let eventSource = null;
let sessionRefreshTimer = null;
let remoteRefreshTimer = null;
let sessionsRequest = 0;
let liveRefreshTimer = null;

export function setApprovalMode(mode) {
  const next = mode === 'auto' ? 'auto' : 'ask';
  store.chat.approvalMode = next;
  try {
    localStorage.setItem(APPROVAL_MODE_KEY, next);
  } catch {
    /* ignore */
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === APPROVAL_MODE_KEY) {
      store.chat.approvalMode = event.newValue === 'auto' ? 'auto' : 'ask';
    }
  });
}

export function currentSession() {
  const sid = store.chat.sessionId || 'main';
  if (sid === 'main') return store.chat.sessions.main;
  return (store.chat.sessions.tasks || []).find((t) => t.id === sid) || store.chat.sessions.main;
}

export async function refreshSessions() {
  const request = ++sessionsRequest;
  try {
    const data = await api('/api/sessions');
    if (request !== sessionsRequest) return;
    store.chat.sessions = {
      employees: data.employees || [],
      workers: data.workers || [],
      main: data.main || { id: 'main', title: '主会话', status: 'idle' },
      tasks: Array.isArray(data.tasks) ? data.tasks : [],
    };
  } catch {
    /* ignore */
  }
}

export async function refreshApprovals() {
  try {
    const data = await api('/api/approvals');
    store.approvals = Array.isArray(data.approvals) ? data.approvals : [];
  } catch {
    /* ignore */
  }
}

export async function refreshDevices() {
  try {
    const data = await api('/api/devices');
    store.devices = Array.isArray(data.devices) ? data.devices : [];
  } catch {
    /* ignore */
  }
}

export async function refreshLive() {
  try {
    const data = await api('/api/live');
    store.liveTasks = Array.isArray(data.tasks) ? data.tasks : [];
  } catch {
    /* ignore */
  }
}

export async function refreshProjects() {
  try {
    const data = await api('/api/projects');
    store.projects = Array.isArray(data.projects) ? data.projects : [];
  } catch {
    /* ignore */
  }
}

export async function refreshWorkers(force = false) {
  try {
    const data = await api(force ? '/api/workers?refresh=1' : '/api/workers');
    store.workers = Array.isArray(data.workers) ? data.workers : [];
  } catch {
    /* ignore */
  }
}

export function setActiveProject(projectId = '') {
  store.activeProjectId = projectId || '';
}

export function focusTask(taskId = '') {
  store.focusedTaskId = taskId || '';
}

export async function refreshQuickModels() {
  try {
    store.chat.quickModels = await api('/api/models/quick');
  } catch {
    /* ignore */
  }
}

let revision = 0;
export async function refreshChat(sid = store.chat.sessionId) {
  const id = sid || 'main';
  if (id !== store.chat.sessionId) return;
  const request = ++revision;
  const data = await api(`/api/chat/messages?sid=${encodeURIComponent(id)}&limit=60&todos=1`);
  if (request !== revision || id !== store.chat.sessionId) return;
  const latest = data.messages || [];
  const previous = store.chat.messages;
  const overlap = latest[0]?.id && previous.findIndex((m) => m.id === latest[0].id);
  const keep = data.hasMore && overlap > 0 && previous[0]?.at > (data.clearedAt || '');
  store.chat.messages = keep ? [...previous.slice(0, overlap), ...latest] : latest;
  if (!keep) store.chat.hasMore = Boolean(data.hasMore);
  store.chat.todos = Array.isArray(data.todos) ? data.todos : [];
  store.chat.pending = Boolean(data.running);
  store.chat.runId = data.runId || '';
}

export async function switchSession(sid = 'main') {
  store.chat.sessionId = sid || 'main';
  store.chat.messages = [];
  store.chat.replyTo = null;
  store.chat.streaming = '';
  store.chat.thinkingText = '';
  store.chat.liveRun = null;
  store.chat.sessionApprovals = [];
  await refreshChat(store.chat.sessionId);
  const [goalData, planData] = await Promise.all([
    api(`/api/goal?sessionId=${encodeURIComponent(store.chat.sessionId)}`).catch(() => ({ goal: null })),
    api(`/api/plan?sessionId=${encodeURIComponent(store.chat.sessionId)}`).catch(() => ({ planMode: false })),
  ]);
  store.chat.goal = goalData.goal || null;
  store.chat.planMode = Boolean(planData.planMode);
}

export async function loadOlderChat() {
  const chat = store.chat;
  const first = chat.messages[0];
  if (!first?.at || chat.loadingOlder || !chat.hasMore) return;
  const sid = chat.sessionId;
  chat.loadingOlder = true;
  try {
    const data = await api(
      `/api/chat/messages?sid=${encodeURIComponent(sid)}&before=${encodeURIComponent(first.at)}&beforeId=${encodeURIComponent(first.id)}&limit=50`
    );
    if (chat.sessionId !== sid || first.id !== chat.messages[0]?.id) return;
    const seen = new Set(chat.messages.map((m) => m.id));
    const older = (data.messages || []).filter((m) => !seen.has(m.id));
    chat.messages = [...older, ...chat.messages];
    chat.hasMore = Boolean(older.length && data.hasMore);
  } finally { chat.loadingOlder = false; }
}

function upsertMessage(msg) {
  if (!msg) return;
  const idx = store.chat.messages.findIndex((m) => m.id && msg.id && m.id === msg.id);
  if (idx >= 0) {
    store.chat.messages[idx] = { ...store.chat.messages[idx], ...msg };
  } else {
    store.chat.messages.push(msg);
  }
}

function scheduleSessionRefresh() {
  clearTimeout(sessionRefreshTimer);
  sessionRefreshTimer = setTimeout(() => {
    void refreshSessions();
  }, 280);
}

function scheduleLiveRefresh() {
  clearTimeout(liveRefreshTimer);
  liveRefreshTimer = setTimeout(() => {
    void refreshLive();
  }, 320);
}

const speechListeners = new Set();

export function subscribeSpeech(listener) {
  speechListeners.add(listener);
  return () => speechListeners.delete(listener);
}

export function connectEvents() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  const token = getToken();
  if (!token) return;

  const src = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
  eventSource = src;

  src.addEventListener('hello', () => {
    if (store.connLabel === '重连中…') void refreshAll();
    store.connected = true;
    store.connLabel = '已连接';
  });

  src.onerror = () => {
    store.connected = false;
    store.connLabel = '重连中…';
  };

  src.addEventListener('device.updated', () => void refreshDevices());
  src.addEventListener('task.updated', () => {
    scheduleSessionRefresh();
    scheduleLiveRefresh();
    void refreshProjects();
  });
  src.addEventListener('state.updated', (event) => {
    scheduleSessionRefresh();
    scheduleLiveRefresh();
    void refreshProjects();
    if (!JSON.parse(event.data || '{}').remote) return;
    // 远端事件可能早于数据到达。实际合并后再读一次，订正打开的聊天和任务。
    clearTimeout(remoteRefreshTimer);
    remoteRefreshTimer = setTimeout(() => {
      if (src !== eventSource) return;
      if (!store.chat.pending) void refreshChat().catch(err => toast(err.message, true));
      store.chat.remoteRevision = (store.chat.remoteRevision || 0) + 1;
      void refreshQuickModels();
    }, 350);
  });

  src.addEventListener('chat.event', (event) => {
    let payload = {};
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    const sid = payload.sessionId || 'main';
    const current = store.chat.sessionId || 'main';

    if (['session.created', 'session.updated', 'run.end', 'message'].includes(payload.type)) {
      scheduleSessionRefresh();
      scheduleLiveRefresh();
    }

    if (payload.type === 'voice.speak' || payload.type === 'voice.stop') {
      for (const listener of speechListeners) listener(payload);
      return;
    }

    if (payload.type === 'voice.state' && payload.voice) {
      Object.assign(store.voice, payload.voice);
      return;
    }

    if (payload.type === 'voice.dismissed') {
      store.voice.partial = '';
      store.voice.lastDismissedText = String(payload.text || '');
      store.voice.lastDismissedAt = Date.now();
      return;
    }

    if (payload.type === 'voice.partial') {
      store.voice.partial = String(payload.text || '');
      return;
    }

    if (payload.type === 'voice.level') {
      store.voice.level = {
        rms: Number(payload.rms) || 0,
        peak: Number(payload.peak) || 0,
        at: Number(payload.at) || Date.now(),
      };
      return;
    }

    if (payload.type === 'voice.spectrum') {
      store.voice.spectrum = Array.isArray(payload.bins) ? payload.bins : [];
      return;
    }

    if (payload.type === 'approval' || payload.type === 'approval.resolved') {
      void refreshApprovals();
    }

    if (payload.type === 'todo.updated' && sid === current) {
      store.chat.todos = Array.isArray(payload.todos) ? payload.todos : [];
      return;
    }

    if (sid !== 'main' && ['message', 'message.updated', 'run.end'].includes(payload.type)) {
      store.chat.taskRevision[sid] = (store.chat.taskRevision[sid] || 0) + 1;
    }
    if (sid !== current) return;
    if (['run.start', 'message', 'run.end'].includes(payload.type)) revision++;

    if (payload.type === 'run.start') {
      store.chat.pending = true;
      store.chat.runId = payload.runId || '';
      store.chat.streaming = '';
      store.chat.thinkingText = '';
      store.chat.activity = '正在思考…';
      store.chat.liveRun = {
        runId: store.chat.runId,
        startedAt: Date.now(),
        steps: [],
        thinking: '',
        done: false,
      };
      return;
    }

    if (payload.type === 'thinking' || payload.type === 'reasoning') {
      const chunk = payload.text || payload.delta || '';
      store.chat.thinkingText += chunk;
      store.chat.pending = true;
      if (!store.chat.liveRun) {
        store.chat.liveRun = { runId: payload.runId || '', startedAt: Date.now(), steps: [], thinking: '', done: false };
      }
      store.chat.liveRun.thinking += chunk;
      return;
    }

    if (payload.type === 'delta') {
      store.chat.streaming += payload.text || '';
      store.chat.pending = true;
      if (payload.thinking) {
        store.chat.thinkingText += payload.thinking;
        if (store.chat.liveRun) store.chat.liveRun.thinking += payload.thinking;
      }
      return;
    }

    if (payload.type === 'tool.start') {
      store.chat.pending = true;
      store.chat.activity = `${toolLabel(payload.name, payload.args)} ${toolDigest(payload.name, payload.args)}`.trim();
      if (!store.chat.liveRun) {
        store.chat.liveRun = { runId: payload.runId || '', startedAt: Date.now(), steps: [], thinking: '', done: false };
      }
      // 防止同一工具在审批前后重复压入两条步骤
      const existing = store.chat.liveRun.steps.find(
        (s) => s.kind === 'tool' && s.name === payload.name && (s.status === 'running' || s.status === 'waiting')
      );
      if (existing) {
        existing.status = 'running';
        if (payload.args) existing.args = payload.args;
      } else {
        store.chat.liveRun.steps.push({
          id: `tool-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'tool',
          name: payload.name,
          args: payload.args || {},
          status: 'running',
          startedAt: Date.now(),
        });
      }
      return;
    }

    if (payload.type === 'tool') {
      const run = store.chat.liveRun;
      if (run) {
        // FIFO 匹配最先开始且未完成的同名步骤，并从 liveRun 移除（已由 role:'tool' 消息接管有序展示，避免重复）
        const idx = run.steps.findIndex(
          (s) => s.kind === 'tool' && s.name === payload.name && ['running', 'waiting', 'denied'].includes(s.status)
        );
        if (idx >= 0) run.steps.splice(idx, 1);
      }
      store.chat.activity = '';
      return;
    }

    if (payload.type === 'approval') {
      store.chat.sessionApprovals.push({ id: payload.id, tool: payload.tool, args: payload.args || {} });
      if (!store.chat.liveRun) {
        store.chat.liveRun = { runId: payload.runId || '', startedAt: Date.now(), steps: [], thinking: '', done: false };
      }
      // 复用已有同名 tool 步骤原地切换为 waiting，不再额外 push 一条重复项
      const existing = store.chat.liveRun.steps.find(
        (s) => s.kind === 'tool' && s.name === payload.tool && s.status === 'running' && !s.approvalId
      );
      if (existing) {
        existing.status = 'waiting';
        existing.approvalId = payload.id;
        if (payload.args) existing.args = payload.args;
      } else {
        store.chat.liveRun.steps.push({
          id: `approval-${payload.id}`,
          approvalId: payload.id,
          kind: 'tool',
          name: payload.tool,
          args: payload.args || {},
          status: 'waiting',
          startedAt: Date.now(),
        });
      }
      return;
    }

    if (payload.type === 'approval.resolved') {
      store.chat.sessionApprovals = store.chat.sessionApprovals.filter((a) => a.id !== payload.id);
      if (payload.approved && payload.scope === 'session') {
        setApprovalMode('auto');
      }
      if (store.chat.liveRun) {
        const idx = store.chat.liveRun.steps.findIndex(
          (s) => s.approvalId === payload.id || s.id === `approval-${payload.id}`
        );
        if (idx >= 0) {
          if (payload.approved) {
            store.chat.liveRun.steps[idx].status = 'running';
          } else {
            store.chat.liveRun.steps.splice(idx, 1);
          }
        }
      }
      return;
    }

    if (payload.message?.internal) return;
    if (payload.type === 'message' && payload.message) {
      const incoming = { ...payload.message };
      if (incoming.role === 'assistant') {
        if (!incoming.elapsedMs && store.chat.liveRun?.startedAt) {
          incoming.elapsedMs = Math.max(100, Date.now() - store.chat.liveRun.startedAt);
        }
        if (!incoming.model && store.chat.quickModels?.default?.model) {
          incoming.model = store.chat.quickModels.default.model;
        }
        store.chat.streaming = '';
        store.chat.thinkingText = '';
        store.chat.activity = '';
      }
      upsertMessage(incoming);
      return;
    }

    if (payload.type === 'message.updated' && payload.message) {
      upsertMessage(payload.message);
      return;
    }

    if (payload.type === 'run.end') {
      store.chat.pending = false;
      store.chat.runId = '';
      store.chat.sessionApprovals = [];
      store.chat.streaming = '';
      store.chat.thinkingText = '';
      store.chat.activity = '';
      store.chat.liveRun = null;
      setTimeout(() => {
        void refreshChat(current).catch((err) => toast(err.message, true));
        void api('/api/goal').then((data) => { store.chat.goal = data.goal; }).catch(() => {});
      }, 500);
    }
  });
}

export async function refreshAll() {
  const [harnessRes, configRes, goalRes, planRes] = await Promise.all([
    api('/api/harness').catch(() => null),
    api('/api/config').catch(() => null),
    api(`/api/goal?sessionId=${encodeURIComponent(store.chat.sessionId)}`).catch(() => ({ goal: null })),
    api(`/api/plan?sessionId=${encodeURIComponent(store.chat.sessionId)}`).catch(() => ({ planMode: false })),
    refreshSessions(),
    refreshApprovals(),
    refreshDevices(),
    refreshProjects(),
    refreshWorkers(),
    refreshLive(),
    refreshChat().catch((err) => toast(err.message, true)),
  ]);
  if (harnessRes) {
    store.harness = harnessRes.harness || harnessRes;
    store.identity = harnessRes.identity || null;
    const name = store.harness?.profile?.name;
    if (name && typeof document !== 'undefined') document.title = name;
  }
  if (configRes) {
    store.config = configRes;
    const serverTheme = configRes.ui?.theme || configRes.theme;
    if (serverTheme) applyTheme(serverTheme, { persist: true });
  }
  store.chat.goal = goalRes?.goal || null;
  store.chat.planMode = Boolean(planRes?.planMode);
  void refreshQuickModels();
}

export async function bootApp() {
  store.bootState = 'boot';
  eventSource?.close();
  eventSource = null;
  store.connected = false;
  try {
    const status = await apiPublic('/api/bootstrap');
    store.mode = status.mode || '';
    if (!status.initialized) {
      store.bootState = 'wizard';
      return;
    }
    const token = getToken();
    if (token) {
      try {
        await api('/api/harness');
        store.bootState = 'ready';
        connectEvents();
        await refreshAll();
        return;
      } catch {
        setToken('');
      }
    }
    store.bootState = 'login';
  } catch (err) {
    toast(err.message || '连接本机核心失败', true);
    store.bootState = 'login';
  }
}
