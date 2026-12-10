
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const UI = window.NutUI || {};
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));

  /* ------------------------------------------------------------------ *
   * 基础状态
   * ------------------------------------------------------------------ */

  const STORAGE = { theme: 'nutbot-office-theme-v2', view: 'nutbot-office-view-v2' };
  const readStore = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const writeStore = (key, value) => { try { localStorage.setItem(key, value); } catch { /* ignore */ } };

  const state = {
    filter: 'all',
    query: '',
    view: 'office',
    currentId: null,
    sessionOpen: false,
    preview: null,
    officePage: 0,
    collapsed: new Set(['done']),
    teamEmployeeId: '',
  };

  const OFFICE_PAGE_SIZE = 8;
  const params = new URLSearchParams(location.search);
  const EMBED = params.get('embed') === '1';

  if (EMBED) document.body.classList.add('embedded');

  const real = {
    token: '', started: false, online: false, lastSync: 0, loading: false, pending: false, hasData: false,
    bootstrap: null, devices: [], employees: [], es: null, timer: null, refreshTimer: null,
    approvals: 0, usage: null, approvalData: null, usageData: null, extraAt: 0,
    embedSid: '', embedReady: false,
  };

  const GROUP_ORDER = ['user', 'assistant', 'blocked', 'running', 'done', 'cancelled', 'idle'];
  const GROUP_LABEL = {
    user: '待你决定',
    assistant: '助理处理中',
    blocked: '阻塞',
    running: '进行中',
    done: '已完成',
    cancelled: '已取消',
    idle: '空闲',
  };

  /* ------------------------------------------------------------------ *
   * 数据（原型）
   * ------------------------------------------------------------------ */

  const sessions = [];

  let MAIN_SESSION = {
    id: 'main', isMain: true, short: '坚果', title: '主助理 · 坚果', agent: '主助理',
    device: '本机', status: 'running', progress: 0, minutesAgo: 0, round: 0,
    workdir: '',
  };

  function minutesSince(value) {
    const time = Date.parse(String(value || ''));
    if (!Number.isFinite(time)) return 0;
    return Math.max(0, (Date.now() - time) / 60000);
  }

  function mapRealTask(task, index, selfDevice) {
    const status = String(task.status || 'idle');
    const rounds = Number(task.rounds) || 0;
    const maxRounds = Number(task.maxRounds) || 20;
    const last = String(task.lastLine || '');
    const objective = String(task.objective || '');
    const title = String(task.title || '未命名会话');
    const decision = task.decision && typeof task.decision === 'object' ? task.decision : {};
    const needsUser = status === 'waiting';
    let progress = 5;
    if (status === 'done') progress = 100;
    else if (status === 'idle' || status === 'cancelled') progress = 0;
    else if (status === 'review') progress = 90;
    else if (status === 'waiting') progress = 60;
    else if (status === 'blocked') progress = 20;
    else progress = Math.max(5, Math.min(92, Math.round((rounds / Math.max(1, maxRounds)) * 100)));
    const model = String(task.workerModel || task.modelLabel || task.model || '').trim();
    const employee = String(task.employeeName || task.roleName || '').trim();
    const engine = String(task.engine || task.worker || 'builtin');
    const engineLabel = String(task.engineLabel || (engine === 'builtin' ? '内置' : engine));
    const agent = String(employee
      ? `${employee}${model ? ` · ${model}` : ''}`
      : `${engineLabel}${model ? ` · ${model}` : ''}`).slice(0, 40);
    return {
      id: String(task.id),
      short: title,
      title,
      agent,
      engine,
      engineLabel,
      employeeName: employee,
      employeeRole: String(task.roleName || '').slice(0, 40),
      model: model.slice(0, 80),
      device: String(task.device || selfDevice),
      status,
      needsUser,
      progress,
      minutesAgo: minutesSince(task.lastMessageAt || task.updatedAt),
      round: rounds,
      maxRounds,
      subagentCount: Number(task.subagentCount) || 0,
      brief: objective || last || title,
      delegation: '',
      workerUpdate: last,
      assistantPending: ['waiting', 'blocked', 'review'].includes(status) ? last : '',
      escalation: needsUser
        ? {
          question: String(decision.question || last || '需要你决定'),
          detail: String(decision.detail || ''),
          options: Array.isArray(decision.options)
            ? decision.options.map((option, optionIndex) => ({
              key: String(option?.key || String.fromCharCode(65 + optionIndex)),
              label: String(option?.label || option || ''),
              desc: String(option?.desc || option?.detail || ''),
              recommend: Boolean(option?.recommend),
            })).filter((option) => option.label)
            : [],
          recommendation: String(decision.recommendation || ''),
        }
        : null,
      checks: Array.isArray(task.acceptanceChecks)
        ? task.acceptanceChecks.map((item) => ({
          text: String(item?.text || item || ''),
          done: status === 'done',
        })).filter((item) => item.text)
        : [],
      workdir: String(task.workdir || ''),
      raw: task,
    };
  }

  function applyRealData(data, bootstrap, devices, approvals = null, usage = null) {
    real.approvals = Array.isArray(approvals?.approvals) ? approvals.approvals.length : 0;
    real.usage = usage || null;
    const selfDevice = (devices || []).find((device) => device.self)?.name
      || bootstrap?.device?.name
      || '本机';
    const name = bootstrap?.harness?.name || bootstrap?.harness?.persona?.name || '坚果';
    const main = data.main || {};
    Object.assign(MAIN_SESSION, {
      short: String(name).slice(0, 1),
      title: `主助理 · ${name}`,
      agent: '主助理',
      device: selfDevice,
      status: main.status || 'idle',
      progress: 100,
      minutesAgo: minutesSince(main.lastMessageAt || main.updatedAt),
      round: Number(main.rounds) || 0,
      brief: String(main.lastLine || '正在统筹所有会话'),
      needsUser: false,
    });
    const tasks = (data.tasks || [])
      .filter((task) => !task.archived)
      .map((task, index) => mapRealTask(task, index, selfDevice));
    sessions.splice(0, sessions.length, ...tasks);
    real.bootstrap = bootstrap;
    real.devices = devices || [];
    real.employees = Array.isArray(data.employees) ? data.employees : [];
    real.hasData = true;
    real.lastSync = Date.now();
    real.online = true;
    renderAll();
  }

  async function officeApi(path, options = {}) {
    const method = options.method || 'GET';
    const timeoutMs = Number(options.timeoutMs) || (method === 'GET' ? 8_000 : 30_000);
    const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    let response;
    try {
      response = await fetch(path, {
        method,
        headers: {
          ...(real.token ? { authorization: `Bearer ${real.token}` } : {}),
          ...(options.body ? { 'content-type': 'application/json' } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal,
      });
    } catch (err) {
      const timedOut = err?.name === 'TimeoutError' || /aborted|timeout/i.test(String(err?.message || ''));
      throw new Error(timedOut
        ? '主机响应超时。请确认主机已启动、地址正确；客户端模式需要能访问主机所在的网络。'
        : '连接不上主机。请确认主机已启动、地址正确；客户端模式需要能访问主机所在的网络。');
    }
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    if (response.status === 401) {
      const error = new Error('登录已失效，请回到坚果助手重新进入办公室');
      error.status = 401;
      throw error;
    }
    if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
    return data;
  }

  /* --------------------------- 真实对话 --------------------------- */

  function realChatUrl(sid) {
    const query = new URLSearchParams({
      embed: 'chat',
      sid: sid || 'main',
      theme: document.documentElement.dataset.theme || 'dark',
    });
    if (real.token) query.set('token', real.token);
    return `/?${query.toString()}`;
  }

  /** 侧栏直接用软件自己的对话页，功能（附件、模型、计划、语音、工具详情）天然一致。 */
  function syncRealChat(session) {
    const frame = $('#realChatFrame');
    const view = $('#sessionView');
    if (!frame || !view) return;
    const sid = session?.id || 'main';
    view.classList.add('real-mode');
    frame.hidden = false;
    if (!real.embedSid) {
      real.embedSid = sid;
      frame.src = realChatUrl(sid);
      frame.addEventListener('load', () => {
        real.embedReady = true;
        try {
          frame.contentWindow?.postMessage({
            type: 'n0ts:embed-theme',
            theme: document.documentElement.dataset.theme || 'dark',
          }, location.origin);
        } catch { /* iframe 未就绪 */ }
      }, { once: true });
      return;
    }
    if (real.embedSid === sid) return;
    real.embedSid = sid;
    if (real.embedReady) {
      try {
        frame.contentWindow?.postMessage({ type: 'n0ts:embed-session', sid }, location.origin);
      } catch { /* iframe 未就绪 */ }
    } else {
      frame.src = realChatUrl(sid);
    }
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* 某些内嵌环境没有剪贴板权限，退回选中复制 */
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }

  function showSharePop(url) {
    const pop = $('#sharePop');
    const input = $('#shareUrl');
    if (!pop || !input) return;
    input.value = url;
    pop.hidden = false;
    input.focus();
    input.select();
  }

  async function shareOfficeLink() {
    let url = `${location.origin}/office`;
    try {
      const info = await officeApi('/api/phone/connect');
      const base = String(info.address || info.lan || location.origin).replace(/\/+$/, '');
      if (base) url = `${base}/office`;
    } catch {
      /* 读不到就退回当前地址 */
    }
    showSharePop(url);
    const copied = await copyText(url);
    toast(copied ? '访问链接已复制' : '链接已生成，按 Ctrl+C 复制');
  }

  function setRealConnection(online, text) {
    real.online = Boolean(online);
    const dot = $('#liveDot');
    const label = $('#liveText');
    if (dot) dot.className = `live-dot ${real.online ? '' : 'warn'}`;
    if (label) {
      label.textContent = text || (real.online ? '实时同步' : '重连中');
      label.title = real.lastSync
        ? `最后同步 ${new Date(real.lastSync).toLocaleTimeString()}`
        : '';
    }
    const devices = real.devices || [];
    const onlineCount = devices.filter((device) => device.online !== false).length;
    const deviceLabel = $('#liveDevices');
    if (deviceLabel) deviceLabel.textContent = devices.length ? `${onlineCount} 台设备在线` : '设备检测中';
  }

  async function refreshRealData() {
    if (!real.token) return;
    if (real.loading) {
      real.pending = true;
      return;
    }
    real.loading = true;
    try {
      const [sessionData, bootstrap, deviceData] = await Promise.all([
        officeApi('/api/sessions'),
        officeApi('/api/bootstrap'),
        officeApi('/api/devices').catch(() => null),
      ]);
      let approvalData = real.approvalData;
      let usageData = real.usageData;
      if (Date.now() - (real.extraAt || 0) > 10_000) {
        real.extraAt = Date.now();
        const [nextApprovals, nextUsage] = await Promise.all([
          officeApi('/api/approvals').catch(() => null),
          officeApi('/api/usage').catch(() => null),
        ]);
        if (nextApprovals) real.approvalData = approvalData = nextApprovals;
        if (nextUsage) real.usageData = usageData = nextUsage;
      }
      applyRealData(sessionData, bootstrap, deviceData?.devices || [], approvalData, usageData);
      setRealConnection(true, '实时同步');
      hideOfficeNotice();
    } catch (error) {
      if (error.status === 401) {
        setRealConnection(false, '登录失效');
        showOfficeNotice('需要重新登录', error.message, '/');
      } else {
        setRealConnection(false, '同步失败');
        const retry = () => { void refreshRealData(); };
        if (!real.hasData) {
          showOfficeNotice(
            '连接不上主机',
            '请确认主机已启动、地址正确；办公室需要能访问主机所在的网络。',
            '',
            { retry },
          );
        } else {
          toast('连接不上主机，显示上次内容');
        }
      }
    } finally {
      real.loading = false;
      if (real.pending) {
        real.pending = false;
        scheduleRealRefresh();
      }
    }
  }

  function scheduleRealRefresh() {
    clearTimeout(real.refreshTimer);
    real.refreshTimer = setTimeout(() => { void refreshRealData(); }, 220);
  }

  function startReal(token) {
    if (!token) {
      showOfficeNotice('需要登录', '请从坚果助手的左侧「办公室」进入。', '/');
      return;
    }
    real.token = token;
    if (real.started) {
      void refreshRealData();
      return;
    }
    real.started = true;
    setRealConnection(false, '正在同步');
    if (!real.hasData) {
      showOfficeNotice('正在连接软件…', '正在读取会话和实时状态。', '', { skeleton: true });
    }
    void refreshRealData();
    const source = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    real.es = source;
    source.addEventListener('hello', () => {
      setRealConnection(true, '实时同步');
      void refreshRealData();
    });
    source.addEventListener('chat.event', (event) => {
      try {
        const payload = JSON.parse(event.data);
        const sid = payload.sessionId || 'main';
        if (['session.created', 'session.updated', 'run.end', 'message', 'message.updated'].includes(payload.type)) {
          scheduleRealRefresh();
        }
      } catch {
        /* ignore malformed event */
      }
    });
    source.addEventListener('device.updated', scheduleRealRefresh);
    source.addEventListener('task.updated', scheduleRealRefresh);
    source.addEventListener('state.updated', scheduleRealRefresh);
    source.onerror = () => setRealConnection(false, '重连中');
    clearInterval(real.timer);
    real.timer = setInterval(() => {
      if (document.hidden) return;
      void refreshRealData();
    }, 15000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void refreshRealData();
    });
  }

  function showOfficeNotice(title, text, link = '', options = {}) {
    const box = $('#officeNotice');
    if (!box) return;
    box.hidden = false;
    const heading = $('#officeNoticeTitle');
    const copy = $('#officeNoticeText');
    const action = $('#officeNoticeLink');
    if (heading) heading.textContent = title;
    if (copy) copy.textContent = text;
    if (action) {
      action.hidden = !link;
      if (link) action.href = link;
    }
    const skeleton = $('#officeNoticeSkeleton');
    if (skeleton) {
      skeleton.hidden = !options.skeleton;
      if (options.skeleton && !skeleton.firstChild && UI.skeletonPage) {
        skeleton.append(UI.skeletonPage('office'));
      }
    }
    const retry = $('#officeNoticeRetry');
    if (retry) {
      retry.hidden = !options.retry;
      retry.onclick = options.retry || null;
    }
  }

  function hideOfficeNotice() {
    const box = $('#officeNotice');
    if (box) box.hidden = true;
    const skeleton = $('#officeNoticeSkeleton');
    if (skeleton) skeleton.hidden = true;
    const retry = $('#officeNoticeRetry');
    if (retry) retry.hidden = true;
  }

  const OFFICE_STATE_KEY = 'nutbot-office-state-v1';

  function saveOfficeState() {
    try {
      localStorage.setItem(OFFICE_STATE_KEY, JSON.stringify({
        filter: state.filter,
        query: state.query,
        view: state.view,
        page: state.officePage,
      }));
    } catch {
      /* ignore */
    }
  }

  function restoreOfficeState() {
    try {
      const saved = JSON.parse(localStorage.getItem(OFFICE_STATE_KEY) || 'null');
      if (!saved || typeof saved !== 'object') return;
      if (saved.filter) state.filter = String(saved.filter);
      if (typeof saved.query === 'string') state.query = saved.query;
      if (saved.view === 'office' || saved.view === 'list' || saved.view === 'team') state.view = saved.view;
      state.officePage = Math.max(0, Number(saved.page) || 0);
    } catch {
      /* ignore */
    }
  }

  function findSession(id) {
    if (id === 'main') return MAIN_SESSION;
    return sessions.find((item) => item.id === id) || null;
  }

  function groupOf(session) {
    if (session.isMain) return 'running';
    if (session.needsUser) return 'user';
    if (session.status === 'blocked') return 'blocked';
    if (session.status === 'waiting' || session.status === 'review') return 'assistant';
    if (session.status === 'running') return 'running';
    if (session.status === 'done') return 'done';
    if (session.status === 'cancelled') return 'cancelled';
    return 'idle';
  }

  function toneOf(session) {
    if (session.isMain) return 'running';
    if (session.needsUser) return 'user';
    if (session.status === 'review') return 'review';
    if (session.status === 'blocked') return 'blocked';
    if (session.status === 'waiting') return 'assistant';
    if (session.status === 'running') return 'running';
    if (session.status === 'done') return 'done';
    if (session.status === 'cancelled') return 'cancelled';
    return 'idle';
  }

  function statusLabel(session) {
    if (session.isMain) return '在线';
    if (session.needsUser) return '待你决定';
    if (session.status === 'review') return '待验收';
    if (session.status === 'blocked') return '阻塞';
    if (session.status === 'waiting') return '助理处理中';
    if (session.status === 'running') return '进行中';
    if (session.status === 'done') return '已完成';
    if (session.status === 'cancelled') return '已取消';
    return '空闲';
  }

  const ICON_HOURGLASS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2h8M4 14h8M5 2c0 2.7 3 3.7 3 6s-3 3.3-3 6M11 2c0 2.7-3 3.7-3 6s3 3.3 3 6"/></svg>';
  const ICON_COFFEE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5.5h8v3.2a4 4 0 0 1-8 0V5.5Z"/><path d="M11 6.3h1.6a1.8 1.8 0 0 1 0 3.6H11M5 3.2v1M8 2.4v1.6"/></svg>';
  const ROBOT_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="7.5" width="14" height="11" rx="3"/><path d="M12 3.5v4M9 12h.01M15 12h.01M9 15.5h6M2.8 11v3M21.2 11v3"/></svg>';

  function badgeIcon(tone) {
    if (tone === 'running') return '<span class="badge-bars"><i></i><i></i><i></i></span>';
    if (tone === 'user') return '?';
    if (tone === 'blocked') return '!';
    if (tone === 'assistant') return '…';
    if (tone === 'review') return ICON_HOURGLASS;
    if (tone === 'done') return '✓';
    if (tone === 'cancelled') return '×';
    return ICON_COFFEE;
  }

  function deskPriority(session) {
    if (session.needsUser) return 0;
    if (session.status === 'waiting' || session.status === 'blocked') return 1;
    if (session.status === 'running') return 2;
    if (session.status === 'review') return 3;
    return 4;
  }

  function activeSessions() {
    return sessions
      .filter((session) => ['running', 'waiting', 'review', 'blocked'].includes(session.status)
        // 刚完成的会话在工位停留一会儿，让绿色完成画面能被看到，再回休息区。
        || (session.status === 'done' && session.minutesAgo < 2))
      .slice()
      .sort((a, b) => deskPriority(a) - deskPriority(b) || a.minutesAgo - b.minutesAgo);
  }

  function loungeSessions() {
    const idle = sessions
      .filter((session) => session.status === 'idle')
      .sort((a, b) => a.minutesAgo - b.minutesAgo);
    const done = sessions
      .filter((session) => session.status === 'done' && session.minutesAgo >= 2)
      .sort((a, b) => a.minutesAgo - b.minutesAgo);
    return [...idle, ...done].slice(0, 3);
  }

  function officePageCount() {
    return Math.max(1, Math.ceil(activeSessions().length / OFFICE_PAGE_SIZE));
  }

  function officePageSessions() {
    const pages = officePageCount();
    state.officePage = Math.min(Math.max(0, state.officePage), pages - 1);
    return activeSessions().slice(state.officePage * OFFICE_PAGE_SIZE, (state.officePage + 1) * OFFICE_PAGE_SIZE);
  }

  function compareSessions(a, b) {
    const diff = GROUP_ORDER.indexOf(groupOf(a)) - GROUP_ORDER.indexOf(groupOf(b));
    if (diff) return diff;
    return a.minutesAgo - b.minutesAgo;
  }

  function counts() {
    const result = { all: sessions.length, user: 0, assistant: 0, blocked: 0, running: 0, done: 0, cancelled: 0, idle: 0 };
    for (const session of sessions) result[groupOf(session)] += 1;
    return result;
  }

  /* ------------------------------------------------------------------ *
   * 时间 / 色彩
   * ------------------------------------------------------------------ */

  function systemMinutes() {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }

  let minutes = systemMinutes();

  function effectiveMinutes() {
    if (state.preview === 'day') return 10 * 60 + 24;
    if (state.preview === 'dusk') return 17 * 60 + 40;
    if (state.preview === 'night') return 21 * 60 + 10;
    return systemMinutes();
  }

  function fmtClock(value) {
    const hours = Math.floor(value / 60) % 24;
    const mins = Math.floor(value % 60);
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

  function periodName(value) {
    const hours = value / 60;
    if (hours >= 7 && hours < 17) return '白天';
    if (hours >= 17 && hours < 19) return '黄昏';
    return '夜晚';
  }

  function lightLevel(value = minutes) {
    const hours = value / 60;
    if (hours >= 7 && hours < 17) return 1;
    if (hours >= 17 && hours < 19) return 1 - (hours - 17) / 2;
    return 0;
  }

  function updatedText(minsAgo) {
    if (minsAgo < 1) return '刚刚';
    if (minsAgo < 60) return `${Math.floor(minsAgo)} 分钟前`;
    if (minsAgo < 1440) return `${Math.floor(minsAgo / 60)} 小时前`;
    if (minsAgo < 2880) return '昨天';
    return `${Math.floor(minsAgo / 1440)} 天前`;
  }

  function mix(a, b, t) {
    const pa = parseInt(a.slice(1), 16);
    const pb = parseInt(b.slice(1), 16);
    const ar = (pa >> 16) & 255, ag = (pa >> 8) & 255, ab = pa & 255;
    const br = (pb >> 16) & 255, bg = (pb >> 8) & 255, bb = pb & 255;
    const r = Math.round(ar + (br - ar) * t);
    const g = Math.round(ag + (bg - ag) * t);
    const bl = Math.round(ab + (bb - ab) * t);
    return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
  }

  function rgba(hex, alpha) {
    const value = parseInt(hex.slice(1), 16);
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
  }

  const DAY = {
    wall: '#e6e6e6', wallLine: '#d7d7d7', floor: '#aeaeae', floorAlt: '#a6a6a6', floorLine: '#979797',
    rug: '#c7c7c7', rugLine: '#afafaf', chair: '#505050', chairLight: '#606060',
    desk: '#7b7b7b', deskLight: '#919191', deskDark: '#575757', frame: '#4c4c4c', monitor: '#242a26',
    whiteboard: '#e4e4e4', plant: '#6f6f6f', plantDark: '#575757', pot: '#707070',
    mug: '#838383', lamp: '#3d3d3d', lampShade: '#989898', paper: '#ebebeb',
  };
  const NIGHT = {
    wall: '#4a4741', wallLine: '#423f3a', floor: '#343434', floorAlt: '#2f2f2f', floorLine: '#282828',
    rug: '#3b3b3b', rugLine: '#303030', chair: '#2f2f2f', chairLight: '#3a3a3a',
    desk: '#464646', deskLight: '#545454', deskDark: '#2e2e2e', frame: '#2c2c2c', monitor: '#141816',
    whiteboard: '#595959', plant: '#4d4d4d', plantDark: '#3b3b3b', pot: '#4c4c4c',
    mug: '#5c5c5c', lamp: '#232323', lampShade: '#535353', paper: '#858585',
  };
  const SCR = { blue: '#adadad', warm: '#adadad', green: '#b6b6b6', dim: '#707070' };
  const SHIRTS = ['#787878', '#747474', '#787878', '#747474', '#787878', '#747474', '#6d6d6d'];
  const SKINS = ['#c3c3c3', '#b0b0b0', '#cfcfcf', '#a2a2a2'];
  const HAIRS = ['#2e2a26', '#303030', '#25262a', '#373737'];

  function palette() {
    const level = lightLevel();
    const result = {};
    for (const key of Object.keys(DAY)) result[key] = mix(NIGHT[key], DAY[key], level);
    const dusk = Math.max(0, 1 - Math.abs(level - 0.45) / 0.5);
    result.wall = mix(result.wall, '#939393', dusk * 0.16);
    result.floor = mix(result.floor, '#737373', dusk * 0.12);
    return result;
  }

  function skyState() {
    const hours = minutes / 60;
    if (hours >= 7 && hours < 17) {
      return { top: '#ababab', bottom: '#e6e6e6', city: '#7e7e7e', light: '#e7e7e7', stars: false };
    }
    if (hours >= 17 && hours < 19) {
      return { top: '#595959', bottom: '#adadad', city: '#363636', light: '#c7c7c7', stars: false };
    }
    return { top: '#191919', bottom: '#303030', city: '#131313', light: '#ededed', stars: true };
  }

  /* ------------------------------------------------------------------ *
   * Canvas 绘制
   * ------------------------------------------------------------------ */

  const canvas = $('#scene');
  const ctx = canvas.getContext('2d');
  const W = 480;
  const H = 400;
  const SCALE = 3;
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);

  function px(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function line(x1, y1, x2, y2, color) {
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    const steps = Math.max(dx, dy);
    for (let i = 0; i <= steps; i += 1) {
      px(x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps, 1, 1, color);
    }
  }

  function circle(cx, cy, radius, color) {
    for (let y = -radius; y <= radius; y += 1) {
      for (let x = -radius; x <= radius; x += 1) {
        if (x * x + y * y <= radius * radius) px(cx + x, cy + y, 1, 1, color);
      }
    }
  }

  function warmGlow(cx, cy, radius, alpha) {
    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    gradient.addColorStop(0, `rgba(200, 200, 200, ${alpha})`);
    gradient.addColorStop(0.55, `rgba(189, 189, 189, ${alpha * 0.42})`);
    gradient.addColorStop(1, 'rgba(189, 189, 189, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  }

  const DESK_X = [14, 132, 250, 368];
  const DESK_Y = [108, 216];
  const DESK_W = 104;
  const LOUNGE_TOP = 312;
  const LOUNGE_X = [84, 240, 396];
  const LOUNGE_W = 124;

  const fx = new Map();
  let nextRandomAt = 1800 + Math.random() * 2400;

  let cat = null;
  let shootingStar = null;

  function rg(hex, alpha) {
    return rgba(hex, alpha);
  }

  function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function setFx(id, kind, duration, extra = {}) {
    const now = performance.now();
    fx.set(id, { kind, started: now, until: now + duration, ...extra });
  }

  function getFx(id, t) {
    const value = fx.get(id);
    if (!value) return null;
    if (value.until <= t) {
      fx.delete(id);
      return null;
    }
    return value;
  }

  function defaultDeskActivity(session, index, t) {
    if (!session) return 'empty';
    const event = getFx(session.id, t);
    if (event) return event.kind;
    if (session.status === 'blocked' || session.status === 'waiting') return 'wait';
    if (session.status === 'review') return 'review';
    return 'type';
  }

  function defaultLoungeActivity(session, index, t) {
    const event = getFx(session.id, t);
    if (event) return event.kind;
    if (session.status === 'done') {
      return ['relax', 'stretch', 'celebrate'][(Math.floor(t / 6400) + index) % 3];
    }
    return ['coffee', 'phone', 'stretch', 'window'][(Math.floor(t / 5200) + index) % 4];
  }

  function drawBubble(x, y, dots = 3) {
    px(x - 8, y - 8, 19, 11, 'rgba(30,28,24,.24)');
    px(x - 9, y - 9, 19, 11, '#f0f0f0');
    px(x - 5, y + 2, 4, 3, '#f0f0f0');
    for (let i = 0; i < dots; i += 1) px(x - 5 + i * 4, y - 4, 2, 2, '#6c7168');
  }

  function drawSparkles(x, y, t, index) {
    for (let i = 0; i < 3; i += 1) {
      const angle = t / 900 + index * 1.7 + i * 2.1;
      const sx = x + Math.cos(angle) * (11 + i * 3);
      const sy = y + Math.sin(angle) * (5 + i * 2);
      px(sx, sy, 1, 1, i === 1 ? '#adadad' : '#d6d6d6');
    }
  }

  function drawSeatedFigure(cx, headY, session, index, activity, t, dir = 0) {
    const p = palette();
    const skin = SKINS[index % SKINS.length];
    const hair = HAIRS[index % HAIRS.length];
    const shirt = SHIRTS[index % SHIRTS.length];
    const bob = activity === 'stretch'
      ? Math.round(Math.sin(t / 220))
      : activity === 'type'
        ? Math.floor(t / 260 + index) % 2
        : 0;
    headY += bob;
    const hx = cx + (activity === 'phone' ? 1 : activity === 'window' ? -1 : dir);

    px(hx - 6, headY, 12, 11, skin);
    px(hx - 7, headY - 3, 14, 4, hair);
    px(hx - 8, headY + 1, 2, 6, hair);
    px(hx + 6, headY + 1, 2, 6, hair);
    const eyeY = headY + (activity === 'phone' ? 6 : 4);
    px(hx - 3, eyeY, 1, 1, '#222222');
    px(hx + 2, eyeY, 1, 1, '#222222');
    px(hx - 1, headY + 8, 3, 1, 'rgba(75, 75, 75, .7)');

    px(cx - 10, headY + 11, 20, 13, shirt);
    px(cx - 10, headY + 11, 20, 2, 'rgba(255,255,255,.14)');

    if (activity === 'type') {
      const frame = Math.floor(t / 220 + index) % 2;
      px(cx - 12, headY + 14, 3, 10, shirt);
      px(cx + 9, headY + 14, 3, 10, shirt);
      px(cx - 12, headY + 23 + frame, 3, 3, skin);
      px(cx + 9, headY + 24 - frame, 3, 3, skin);
    } else if (activity === 'wait' || activity === 'review') {
      px(cx + 9, headY + 8, 3, 10, shirt);
      px(cx + 9, headY + 2, 3, 7, skin);
      px(cx + 8, headY, 5, 4, skin);
      px(cx - 12, headY + 15, 3, 8, shirt);
      px(cx - 12, headY + 22, 3, 3, skin);
    } else if (activity === 'sip' || activity === 'coffee') {
      px(cx + 8, headY + 12, 3, 8, shirt);
      px(cx + 10, headY + 10, 4, 4, skin);
      px(cx + 9, headY + 6, 7, 5, p.mug);
      px(cx + 16, headY + 7, 2, 3, p.mug);
      px(cx + 11, headY + 2, 1, 3, 'rgba(204, 204, 204, .65)');
      px(cx + 13, headY + 1, 1, 2, 'rgba(204, 204, 204, .48)');
      px(cx - 12, headY + 15, 3, 8, shirt);
      px(cx - 12, headY + 22, 3, 3, skin);
    } else if (activity === 'phone') {
      px(cx + 9, headY + 13, 3, 7, shirt);
      px(cx + 10, headY + 18, 4, 3, skin);
      px(cx + 11, headY + 13, 4, 6, '#2f2f2f');
      px(cx + 12, headY + 14, 2, 4, '#adadad');
      px(cx - 12, headY + 15, 3, 8, shirt);
      px(cx - 12, headY + 22, 3, 3, skin);
    } else if (activity === 'stretch' || activity === 'celebrate') {
      px(cx - 14, headY + 1, 3, 12, shirt);
      px(cx + 11, headY + 1, 3, 12, shirt);
      px(cx - 15, headY - 1, 4, 4, skin);
      px(cx + 12, headY - 1, 4, 4, skin);
    } else if (activity === 'relax') {
      px(cx - 14, headY + 2, 3, 8, shirt);
      px(cx + 11, headY + 2, 3, 8, shirt);
      px(cx - 16, headY + 8, 3, 3, skin);
      px(cx + 13, headY + 8, 3, 3, skin);
    } else if (activity === 'window' || activity === 'look') {
      px(cx - 12, headY + 15, 3, 8, shirt);
      px(cx - 13, headY + 22, 3, 3, skin);
      px(cx + 9, headY + 10, 3, 5, shirt);
      px(cx + 8, headY + 7, 4, 3, skin);
    } else if (activity === 'chat') {
      px(cx + 8, headY + 13, 3, 7, shirt);
      px(cx + 9, headY + 10, 4, 4, skin);
      px(cx - 12, headY + 15, 3, 8, shirt);
      px(cx - 12, headY + 22, 3, 3, skin);
    } else {
      px(cx - 12, headY + 15, 3, 8, shirt);
      px(cx + 9, headY + 15, 3, 8, shirt);
      px(cx - 12, headY + 22, 3, 3, skin);
      px(cx + 9, headY + 22, 3, 3, skin);
    }
    return { cx, headY };
  }

  function drawStandingFigure(cx, topY, session, index, t) {
    const p = palette();
    const skin = SKINS[index % SKINS.length];
    const hair = HAIRS[index % HAIRS.length];
    const shirt = SHIRTS[index % SHIRTS.length];
    const step = Math.sin(t / 130 + index) > 0 ? 1 : -1;

    px(cx - 5, topY + 16, 3, 9, '#3d3b36');
    px(cx + 2, topY + 16, 3, 9, '#3d3b36');
    px(cx - 5 + step, topY + 25, 4, 2, '#252525');
    px(cx + 2 - step, topY + 25, 4, 2, '#252525');
    px(cx - 7, topY + 6, 14, 12, shirt);
    px(cx - 7, topY + 6, 14, 2, 'rgba(255,255,255,.14)');
    px(cx - 5, topY, 10, 10, skin);
    px(cx - 6, topY - 3, 12, 4, hair);
    px(cx - 8, topY + 1, 2, 5, hair);
    px(cx + 6, topY + 1, 2, 5, hair);
    px(cx - 3, topY + 4, 1, 1, '#222222');
    px(cx + 2, topY + 4, 1, 1, '#222222');
    px(cx - 9, topY + 8, 2, 8, shirt);
    px(cx + 7, topY + 8, 2, 8, shirt);
    px(cx - 9, topY + 16, 2, 2, skin);
    px(cx + 7, topY + 16, 2, 2, skin);
  }

  function drawDeskUnit(x, y, session, index, t) {
    const p = palette();
    const running = session && session.status === 'running';
    const waiting = session && session.status === 'waiting';
    const blocked = session && session.status === 'blocked';
    const review = session && session.status === 'review';
    const done = session && session.status === 'done';
    const empty = !session;
    const activity = empty ? 'empty' : defaultDeskActivity(session, index, t);
    const event = session ? getFx(session.id, t) : null;
    const dir = event?.dir || 0;

    px(x + 8, y + 72, 88, 3, 'rgba(0,0,0,.14)');
    px(x + 27, y + 2, 50, 20, p.chair);
    px(x + 30, y + 4, 44, 14, p.chairLight);
    px(x + 38, y + 9, 28, 2, 'rgba(255,255,255,.06)');

    if (!empty) drawSeatedFigure(x + 52, y - 10, session, index, activity, t, dir);

    px(x + 18, y + 14, 52, 32, p.frame);
    px(x + 21, y + 17, 46, 26, p.monitor);
    if (empty) {
      px(x + 40, y + 29, 4, 2, 'rgba(165, 165, 165, .45)');
    } else if (running) {
      const lengths = [26, 35, 18, 40, 28];
      for (let i = 0; i < 4; i += 1) {
        const len = lengths[(i + Math.floor(t / 650)) % lengths.length];
        px(x + 25, y + 21 + i * 5, len, 2, i === 1 ? '#adadad' : '#767676');
      }
      // 工作中：蓝色状态块，和完成态的绿色对勾明确区分。
      px(x + 56, y + 21, 5, 5, '#979797');
      px(x + 25, y + 41, 13, 2, '#767676');
    } else if (waiting || blocked) {
      const tone = blocked ? '#8f8f8f' : SCR.warm;
      px(x + 25, y + 21, 32, 2, tone);
      px(x + 25, y + 26, 23, 2, blocked ? 'rgba(143, 143, 143, .55)' : 'rgba(173, 173, 173, .6)');
      px(x + 54, y + 31, 7, 7, tone);
      px(x + 56, y + 33, 3, 3, p.monitor);
    } else if (review || done) {
      line(x + 36, y + 30, x + 41, y + 36, SCR.green);
      line(x + 41, y + 36, x + 52, y + 23, SCR.green);
    } else {
      px(x + 25, y + 21, 27, 2, 'rgba(162, 162, 162, .4)');
    }
    px(x + 41, y + 46, 6, 3, p.frame);
    px(x + 37, y + 49, 14, 2, p.frame);

    px(x, y + 46, DESK_W, 22, p.desk);
    px(x, y + 46, DESK_W, 3, p.deskLight);
    px(x, y + 65, DESK_W, 3, p.deskDark);
    for (let gx = x + 12; gx < x + 96; gx += 18) px(gx, y + 52, 1, 12, rgba(p.deskDark, 0.24));
    px(x + 7, y + 68, 2, 5, p.deskDark);
    px(x + 95, y + 68, 2, 5, p.deskDark);

    px(x + 22, y + 53, 50, 5, '#2c302c');
    for (let i = 0; i < 12; i += 1) px(x + 24 + i * 4, y + 55, 2, 1, '#777777');

    px(x + 83, y + 50, 5, 5, p.mug);
    px(x + 88, y + 51, 2, 3, p.mug);
    if (running || activity === 'sip') {
      px(x + 84, y + 47, 1, 2, 'rgba(204, 204, 204, .7)');
      px(x + 86, y + 46, 1, 2, 'rgba(204, 204, 204, .5)');
    }

    px(x + 7, y + 45, 10, 2, p.lamp);
    px(x + 12, y + 37, 1, 8, p.lamp);
    px(x + 8, y + 33, 9, 4, p.lampShade);
    px(x + 10, y + 37, 5, 2, p.lampShade);

    if (empty) {
      px(x + 78, y + 49, 14, 2, rg(p.paper, 0.75));
      px(x + 80, y + 47, 10, 2, rg(p.paper, 0.55));
    }

    if (session && activity === 'chat') drawBubble(x + 86, y + 6);
  }

  function drawWindow() {
    const sky = skyState();
    px(14, 12, 116, 62, '#4e4e4e');
    px(18, 16, 108, 54, sky.top);
    for (let y = 16; y < 70; y += 3) {
      px(18, y, 108, 3, mix(sky.top, sky.bottom, (y - 16) / 54));
    }
    if (sky.stars) {
      const stars = [[28, 22], [44, 18], [62, 27], [78, 20], [96, 25], [38, 34], [106, 36], [54, 40], [116, 31]];
      for (const [x, y] of stars) px(x, y, 1, 1, 'rgba(230, 230, 230, .8)');
      circle(107, 27, 5, sky.light);
      px(109, 24, 5, 4, sky.top);
    } else {
      circle(96, 28, 5, sky.light);
      px(26, 28, 20, 3, 'rgba(255,255,255,.28)');
      px(34, 24, 12, 2, 'rgba(255,255,255,.2)');
      px(68, 38, 24, 2, 'rgba(255,255,255,.18)');
    }
    px(18, 57, 108, 13, sky.city);
    for (let i = 0; i < 9; i += 1) {
      const bx = 20 + i * 12;
      const bh = 5 + ((i * 7) % 9);
      px(bx, 59 - bh, 8, bh, mix(sky.city, '#0f0f0f', 0.35));
      if (sky.stars && i % 2 === 0) px(bx + 2, 60 - bh, 1, 1, '#c1c1c1');
    }
    px(70, 16, 3, 54, '#4e4e4e');
    px(18, 42, 108, 3, '#4e4e4e');
    px(12, 72, 120, 3, '#747474');
  }

  function drawConsole(t) {
    px(160, 10, 160, 64, '#424242');
    px(164, 14, 152, 56, '#1b211e');
    px(168, 18, 144, 48, '#121815');
    px(168, 18, 144, 8, '#1d2621');
    px(172, 21, 4, 2, '#b9b9b9');
    px(178, 21, 22, 2, '#606060');
    px(270, 21, 36, 2, '#393939');

    for (let i = 0; i < 3; i += 1) {
      const yy = 30 + i * 9;
      const color = i === 0 ? SCR.warm : i === 1 ? SCR.green : SCR.blue;
      px(173, yy, 5, 5, color);
      px(182, yy + 1, 58 - i * 5, 2, i === 0 ? '#878787' : '#606060');
      px(246, yy + 1, 18 + i * 5, 2, '#3e3e3e');
    }
    for (let i = 0; i < 12; i += 1) {
      const bh = 3 + ((i * 7) % 10);
      px(173 + i * 6, 63 - bh, 3, bh, i % 3 === 0 ? SCR.green : '#4c4c4c');
    }
    px(240, 58, 66, 1, '#363636');
    px(240, 61, 44, 1, '#363636');
  }

  function drawRobot(t) {
    const bob = Math.sin(t / 650) * 1.5;
    const cx = 240;
    const headY = 36 + bob;

    const glow = ctx.createRadialGradient(cx, 78, 0, cx, 78, 26);
    glow.addColorStop(0, 'rgba(201, 201, 201, .16)');
    glow.addColorStop(1, 'rgba(201, 201, 201, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - 26, 52, 52, 52);

    const pulse = (t / 1400) % 1;
    ctx.globalAlpha = (1 - pulse) * 0.28;
    circle(cx, 26, 3 + pulse * 9, '#b9b9b9');
    ctx.globalAlpha = 1;

    px(cx - 9, headY - 8, 18, 4, '#d7ddd8');
    px(cx - 11, headY - 4, 22, 13, '#c7d0ca');
    px(cx - 9, headY + 9, 18, 3, '#a5a5a5');
    px(cx - 7, headY - 2, 14, 9, '#111816');
    px(cx - 4, headY + 1, 2, 2, '#d0d0d0');
    px(cx + 3, headY + 1, 2, 2, '#d0d0d0');
    px(cx - 2, headY + 5, 5, 1, '#737373');
    px(cx - 14, headY + 1, 3, 8, '#a5a5a5');
    px(cx + 11, headY + 1, 3, 8, '#a5a5a5');

    px(cx - 1, headY - 15, 2, 8, '#a5a5a5');
    px(cx - 3, headY - 18, 4, 4, '#c3c3c3');
    px(cx - 2, headY - 17, 2, 1, '#e4e4e4');

    px(cx - 9, headY + 13, 18, 14, '#c7d0ca');
    px(cx - 7, headY + 15, 14, 10, '#3e3e3e');
    px(cx - 3, headY + 17, 7, 2, '#d0d0d0');
    px(cx - 3, headY + 21, 4, 1, '#737373');
    px(cx - 13, headY + 15, 3, 9, '#a5a5a5');
    px(cx + 10, headY + 15, 3, 9, '#a5a5a5');
    px(cx - 13, headY + 24, 3, 2, '#888888');
    px(cx + 10, headY + 24, 3, 2, '#888888');

    ctx.globalAlpha = 0.55;
    px(cx - 10, 76, 20, 1, '#c9c9c9');
    ctx.globalAlpha = 1;
  }

  function drawWhiteboard() {
    px(338, 14, 124, 60, '#4e4e4e');
    px(342, 18, 116, 52, palette().whiteboard);
    px(348, 24, 12, 12, '#acacac');
    px(364, 24, 12, 12, '#9e9e9e');
    px(380, 24, 12, 12, '#a7a7a7');
    px(348, 42, 26, 2, '#8d928b');
    px(348, 47, 34, 2, '#a1a59d');
    px(348, 52, 20, 2, '#a1a59d');
    for (let i = 0; i < 6; i += 1) {
      const bh = 4 + (i * 5) % 14;
      px(424 + i * 6, 60 - bh, 4, bh, i % 2 ? '#9a9a9a' : '#a3a3a3');
    }
    px(336, 74, 128, 2, '#363636');
  }

  function drawClock() {
    const p = palette();
    px(318, 20, 20, 20, '#4e4e4e');
    circle(328, 30, 8, p.whiteboard);
    const hour = (minutes / 60) % 12;
    const minute = minutes % 60;
    line(328, 30, 328 + Math.sin((hour / 12) * Math.PI * 2 - Math.PI / 2) * 4, 30 + Math.cos((hour / 12) * Math.PI * 2 - Math.PI / 2) * 4, '#363636');
    line(328, 30, 328 + Math.sin((minute / 60) * Math.PI * 2 - Math.PI / 2) * 6, 30 + Math.cos((minute / 60) * Math.PI * 2 - Math.PI / 2) * 6, '#656565');
    px(327, 29, 2, 2, '#4e4e4e');
  }

  function drawPlant(x, y) {
    const p = palette();
    px(x + 4, y + 18, 10, 9, p.pot);
    px(x + 5, y + 19, 8, 6, mix(p.pot, '#ffffff', 0.08));
    px(x + 7, y + 6, 3, 13, p.plant);
    px(x + 2, y + 10, 5, 7, p.plantDark);
    px(x + 11, y + 9, 5, 8, p.plant);
    px(x + 8, y + 2, 3, 8, p.plant);
    px(x + 4, y + 6, 4, 6, p.plantDark);
  }

  function drawLoungePerson(homeX, session, index, t, walking) {
    const event = getFx(session.id, t);
    const activity = walking ? 'walk' : defaultLoungeActivity(session, index, t);
    let x = homeX;
    if (walking && event) {
      const duration = Math.max(1, event.until - event.started);
      const phase = Math.min(1, Math.max(0, (t - event.started) / duration));
      const eased = Math.sin(phase * Math.PI);
      x = (event.homeX ?? homeX) + ((event.toX ?? homeX) - (event.homeX ?? homeX)) * eased;
    }
    if (walking) {
      drawStandingFigure(x, 328, session, index + 4, t);
      return;
    }
    drawSeatedFigure(x, 326, session, index + 4, activity, t, event?.dir || 0);
    if (activity === 'chat') drawBubble(x + 18, 312);
    if (session.status === 'done') drawSparkles(x, 320, t, index);
  }

  function drawLounge(t) {
    const p = palette();
    const resting = loungeSessions();

    px(4, LOUNGE_TOP, W - 8, H - LOUNGE_TOP - 4, mix(p.rug, p.floor, 0.35));
    px(4, LOUNGE_TOP, W - 8, 1, p.rugLine);
    drawPlant(1, 316);

    px(454, 334, 2, 36, p.lamp);
    px(448, 328, 14, 6, p.lampShade);
    px(453, 330, 4, 2, '#dddddd');

    px(26, 334, 428, 24, p.chair);
    px(30, 338, 420, 14, p.chairLight);
    for (let i = 0; i < 3; i += 1) {
      px(38 + i * 140, 340, 118, 10, mix(p.chairLight, '#ffffff', 0.03));
      px(38 + i * 140, 340, 1, 10, rgba(p.chair, 0.5));
    }

    resting.forEach((session, index) => {
      if (getFx(session.id, t)?.kind !== 'walk') drawLoungePerson(LOUNGE_X[index], session, index, t, false);
    });

    px(22, 354, 436, 18, p.chair);
    px(28, 356, 424, 10, p.chairLight);
    px(34, 370, 3, 7, p.chair);
    px(442, 370, 3, 7, p.chair);

    px(188, 356, 104, 12, p.desk);
    px(188, 356, 104, 2, p.deskLight);
    px(196, 368, 2, 10, p.deskDark);
    px(282, 368, 2, 10, p.deskDark);
    px(204, 362, 8, 5, p.mug);
    px(212, 363, 2, 3, p.mug);
    px(220, 361, 1, 2, 'rgba(204, 204, 204, .55)');
    px(246, 360, 22, 6, p.paper);
    px(248, 361, 18, 1, '#a3a3a3');

    resting.forEach((session, index) => {
      if (getFx(session.id, t)?.kind === 'walk') drawLoungePerson(LOUNGE_X[index], session, index, t, true);
    });
  }

  /** 猫的走路节奏：走一半 → 停下坐一会儿 → 继续走完。 */
  function catWalkProgress(progress) {
    if (progress < 0.38) return (progress / 0.38) * 0.55;
    if (progress < 0.64) return 0.55;
    return 0.55 + ((progress - 0.64) / 0.36) * 0.45;
  }

  /** 完整的小猫：身体、头、耳朵、眼睛、尾巴和四条腿，按方向镜像。 */
  function drawCat(x, dir, t, paused) {
    const toward = dir > 0 ? 1 : -1;
    const bodyW = 20;
    const bodyH = 7;
    const bodyY = 382 + (paused ? 1 : 0);
    const bodyX = toward > 0 ? x : x - bodyW;
    const headW = 8;
    const headH = 8;
    const headX = toward > 0 ? bodyX + bodyW - 2 : bodyX - headW + 2;
    const headY = bodyY - 4 + (paused ? 1 : 0);

    // 地面阴影
    px(bodyX - 2, bodyY + bodyH + 4, bodyW + 4, 2, 'rgba(0, 0, 0, .18)');

    // 身体和肚皮
    px(bodyX, bodyY, bodyW, bodyH, '#4c4c4c');
    px(bodyX + 3, bodyY + 2, bodyW - 6, 2, '#5c5c5c');

    // 尾巴：走路时左右摆，坐下时卷起来
    const tailWave = paused ? -2 : Math.sin(t / 120) * 2;
    const tailX = toward > 0 ? bodyX - 2 : bodyX + bodyW;
    const tailDir = toward > 0 ? -1 : 1;
    px(tailX, bodyY + 1, 3, 2, '#4c4c4c');
    px(tailX + tailDir * 3, bodyY - 1 + tailWave, 2, 3, '#4c4c4c');
    px(tailX + tailDir * 5, bodyY - 3 + tailWave, 2, 2, '#4c4c4c');

    // 头、耳朵和脸
    px(headX, headY, headW, headH, '#4c4c4c');
    px(headX + 1, headY - 2, 2, 3, '#4c4c4c');
    px(headX + headW - 3, headY - 2, 2, 3, '#4c4c4c');
    px(headX + 1, headY - 1, 1, 1, '#9a9a9a');
    px(headX + headW - 2, headY - 1, 1, 1, '#9a9a9a');
    px(toward > 0 ? headX + headW - 3 : headX + 2, headY + 3, 1, 1, '#d6d6d6');
    px(toward > 0 ? headX + headW - 1 : headX, headY + 5, 1, 1, '#b1b1b1');

    // 四条腿：两两交替，停下时不迈步
    if (paused) {
      px(bodyX + 3, bodyY + bodyH - 1, 6, 2, '#3e3e3e');
      px(bodyX + 12, bodyY + bodyH - 1, 6, 2, '#3e3e3e');
      // 坐下时头顶冒一个音符
      px(headX + (toward > 0 ? headW + 2 : -3), headY - 6, 1, 4, '#d6d6d6');
      px(headX + (toward > 0 ? headW + 3 : -2), headY - 6, 2, 1, '#d6d6d6');
      return;
    }
    const legOffsets = [3, 7, 13, 17];
    legOffsets.forEach((offset, index) => {
      const swing = Math.sin(t / 90 + index * (Math.PI / 2));
      const lift = swing > 0.35 ? 1 : 0;
      px(bodyX + offset, bodyY + bodyH - 1, 2, 3 + lift, '#3e3e3e');
    });
  }

  function drawEffects(t) {
    if (cat) {
      const progress = (t - cat.started) / cat.duration;
      if (progress >= 1) {
        cat = null;
      } else {
        const walk = catWalkProgress(progress);
        const x = cat.dir > 0 ? -28 + walk * (W + 56) : W + 28 - walk * (W + 56);
        drawCat(x, cat.dir, t, progress >= 0.38 && progress < 0.64);
      }
    }

    if (shootingStar) {
      const progress = (t - shootingStar.started) / shootingStar.duration;
      if (progress >= 1) {
        shootingStar = null;
      } else if (skyState().stars) {
        const x = 26 + progress * 70;
        const y = 20 + progress * 18;
        line(x, y, x + 12, y - 5, 'rgba(255,255,255,.9)');
        line(x - 5, y + 2, x + 4, y - 1, 'rgba(255,255,255,.35)');
      }
    }
  }

  function scheduleRandom(t) {
    if (t < nextRandomAt) return;
    nextRandomAt = t + 2800 + Math.random() * 3800;

    const active = activeSessions().slice(0, 8);
    const lounge = loungeSessions();
    const roll = Math.random();

    if (roll < 0.24 && active.length) {
      const session = pick(active);
      setFx(session.id, pick(['sip', 'phone', 'stretch', 'look']), 2600 + Math.random() * 1800);
      return;
    }
    if (roll < 0.42 && lounge.length) {
      const session = pick(lounge);
      setFx(session.id, pick(['coffee', 'phone', 'stretch', 'window']), 3200 + Math.random() * 2200);
      return;
    }
    if (roll < 0.60 && lounge.length >= 2) {
      const first = Math.floor(Math.random() * lounge.length);
      let second = (first + 1) % lounge.length;
      if (second === first) second = (second + 1) % lounge.length;
      const a = lounge[first];
      const b = lounge[second];
      setFx(a.id, 'chat', 4600, { partner: b.id, dir: first < second ? 1 : -1 });
      setFx(b.id, 'chat', 4600, { partner: a.id, dir: first < second ? -1 : 1 });
      return;
    }
    if (roll < 0.72 && lounge.length) {
      const index = Math.floor(Math.random() * lounge.length);
      const session = lounge[index];
      const homeX = LOUNGE_X[index];
      const toX = homeX + (homeX < 240 ? 44 : -44);
      setFx(session.id, 'walk', 5400, { homeX, toX });
      return;
    }
    if (roll < 0.84 && active.length >= 2) {
      const pairs = [];
      for (let i = 0; i < active.length; i += 1) {
        for (let j = i + 1; j < active.length; j += 1) {
          if (Math.floor(i / 4) === Math.floor(j / 4) && Math.abs(i - j) === 1) pairs.push([i, j]);
        }
      }
      if (pairs.length) {
        const [i, j] = pick(pairs);
        const a = active[i];
        const b = active[j];
        setFx(a.id, 'chat', 3600, { partner: b.id, dir: 1 });
        setFx(b.id, 'chat', 3600, { partner: a.id, dir: -1 });
        return;
      }
    }
    if (roll < 0.91) {
      cat = { started: t, duration: 9000, dir: Math.random() > 0.5 ? 1 : -1 };
      return;
    }
    if (roll < 0.96) {
      shootingStar = { started: t, duration: 1700 };
    }
  }

  function drawRoom(t) {
    const p = palette();
    const level = lightLevel();

    px(0, 0, W, 96, p.wall);
    for (let x = 0; x < W; x += 36) px(x, 0, 1, 96, p.wallLine);
    for (let y = 24; y < 96; y += 36) px(0, y, W, 1, rgba(p.wallLine, 0.36));
    px(0, 94, W, 2, p.wallLine);

    for (let row = 0, y = 96; y < H; y += 14, row += 1) {
      px(0, y, W, 14, row % 2 ? p.floor : p.floorAlt);
      px(0, y, W, 1, p.floorLine);
      for (let x = row % 2 ? -24 : 0; x < W; x += 72) px(x, y, 1, 14, p.floorLine);
    }

    px(6, 104, W - 12, 202, p.rug);
    px(6, 104, W - 12, 2, p.rugLine);
    px(6, 304, W - 12, 2, p.rugLine);
    px(6, 104, 2, 202, p.rugLine);
    px(W - 8, 104, 2, 202, p.rugLine);
    px(0, 308, W, 2, rgba(p.floorLine, 0.7));

    if (level > 0.35) {
      ctx.globalAlpha = 0.045 * level;
      ctx.fillStyle = '#dcdcdc';
      ctx.beginPath();
      ctx.moveTo(20, 76);
      ctx.lineTo(126, 76);
      ctx.lineTo(190, 270);
      ctx.lineTo(56, 270);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    drawWindow();
    drawConsole(t);
    drawRobot(t);
    drawWhiteboard();
    drawClock();
    drawPlant(1, 78);

    px(90, 0, 1, 7, p.chair);
    px(80, 7, 21, 3, p.lamp);
    px(84, 8, 13, 1, level < 0.5 ? '#dddddd' : p.lampShade);
    px(386, 0, 1, 7, p.chair);
    px(376, 7, 21, 3, p.lamp);
    px(380, 8, 13, 1, level < 0.5 ? '#dddddd' : p.lampShade);

    const darkness = 1 - level;
    if (darkness > 0.15) {
      ctx.globalAlpha = darkness * 0.04;
      ctx.fillStyle = '#c8c8c8';
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      warmGlow(90, 135, 126, darkness * 0.19);
      warmGlow(386, 135, 126, darkness * 0.19);
      for (const x of DESK_X) {
        warmGlow(x + 12, 170, 38, darkness * 0.11);
        warmGlow(x + 12, 278, 38, darkness * 0.11);
      }
      warmGlow(240, 48, 96, darkness * 0.09);
      warmGlow(450, 342, 34, darkness * 0.08);
      warmGlow(240, 352, 110, darkness * 0.08);
    }
  }

  function draw(t) {
    scheduleRandom(t);
    ctx.clearRect(0, 0, W, H);
    const active = officePageSessions();
    drawRoom(t);
    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        const index = row * 4 + col;
        drawDeskUnit(DESK_X[col], DESK_Y[row], active[index], index, t);
      }
    }
    drawLounge(t);
    drawEffects(t);
  }

  function loop(t) {
    if (!document.hidden && state.view === 'office') draw(t);
    requestAnimationFrame(loop);
  }

  /* ------------------------------------------------------------------ *
   * 渲染：顶部 / 左侧
   * ------------------------------------------------------------------ */

  function renderChrome() {
    const c = counts();
    const active = activeSessions();
    const resting = loungeSessions();
    const pages = officePageCount();
    const pageSessions = officePageSessions();
    $('#statRunning').textContent = c.running;
    $('#statAssistant').textContent = c.assistant;
    $('#statBlocked').textContent = c.blocked;
    $('#statUser').textContent = c.user;
    $('#statDone').textContent = c.done;
    $('#railCount').textContent = sessions.length;
    $('#chipAll').textContent = c.all;
    $('#chipUser').textContent = c.user;
    $('#chipAssistant').textContent = c.assistant;
    $('#chipRunning').textContent = c.running;
    $('#chipDone').textContent = c.done;
    const assistantName = String(MAIN_SESSION.title || '主助理 · 坚果').replace(/^主助理 · /, '');
    const mainName = $('#mainName');
    if (mainName) mainName.textContent = MAIN_SESSION.title || '主助理 · 坚果';
    const assistantNameNode = $('#assistantName');
    if (assistantNameNode) assistantNameNode.textContent = `机器人 · ${assistantName}`;
    $('#mainSub').textContent = `机器人 · 协调 ${active.length} 个会话`;
    const badge = $('#mainBadge');
    badge.textContent = String(c.user);
    badge.classList.toggle('show', c.user > 0);
    $('#assistantSceneSub').textContent = `协调 ${active.length} 个会话`;
    $('#assistantSceneBadge').textContent = c.user > 0 ? `· ${c.user} 待决定` : '';
    const pageSuffix = pages > 1 ? ` · 第 ${state.officePage + 1}/${pages} 页` : '';
    $('#officeSub').textContent = `${active.length} 个活跃会话 · ${resting.length} 人在休息区${pageSuffix}`;
    $('#capacityText').textContent = `${pageSessions.length} / ${OFFICE_PAGE_SIZE} 工位 · ${resting.length} 人休息`;
    const pageCtrl = $('#pageCtrl');
    if (pageCtrl) {
      pageCtrl.hidden = pages <= 1;
      $('#pageNow').textContent = state.officePage + 1;
      $('#pageTotal').textContent = pages;
      $('#pagePrev').disabled = state.officePage <= 0;
      $('#pageNext').disabled = state.officePage >= pages - 1;
    }
    $('#mainCard').classList.toggle('on', state.currentId === 'main');

    $$('#stats .stat').forEach((button) => {
      button.classList.toggle('on', state.filter === button.dataset.filter);
      if (button.dataset.filter === 'user') button.classList.toggle('alert', c.user > 0);
      if (button.dataset.filter === 'blocked') button.classList.toggle('critical', c.blocked > 0);
    });
    $$('#filters .chip').forEach((button) => {
      button.classList.toggle('on', state.filter === button.dataset.filter);
    });
    const briefRunning = $('#briefRunning');
    if (briefRunning) briefRunning.textContent = `${c.running + c.assistant} 进行中`;
    const briefLine = $('#briefLine');
    if (briefLine) {
      const done = c.done;
      const wait = c.user;
      const today = real.usage?.today
        ? Number(real.usage.today.input || 0) + Number(real.usage.today.output || 0)
        : 0;
      briefLine.textContent = `今天完成 ${done} 个 · 等你决定 ${wait} 个${today ? ` · 用量 ${today.toLocaleString('zh-CN')} tokens` : ''}`;
    }
    const briefApprovals = $('#briefApprovals');
    if (briefApprovals) {
      const count = Number(real.approvals) || 0;
      briefApprovals.innerHTML = `待批准 <b>${count}</b>`;
      briefApprovals.classList.toggle('alert', count > 0);
    }
  }

  function visibleSessions() {
    const query = state.query.trim().toLowerCase();
    return sessions.filter((session) => {
      if (state.filter === 'blocked') {
        if (session.status !== 'blocked') return false;
      } else if (state.filter !== 'all' && groupOf(session) !== state.filter) {
        return false;
      }
      if (!query) return true;
      const text = `${session.title} ${session.short} ${session.agent} ${session.device} ${session.brief} ${statusLabel(session)}`;
      return text.toLowerCase().includes(query);
    }).sort(compareSessions);
  }

  function railRow(session) {
    const tone = toneOf(session);
    const selected = session.id === state.currentId;
    const sub = session.needsUser
      ? `${esc(session.agent)}<span class="sep">·</span><span class="ask">需要你拍板</span>`
      : session.status === 'blocked'
        ? `${esc(session.agent)}<span class="sep">·</span><span class="blocked-text">阻塞</span>`
        : `${esc(session.agent)}<span class="sep">·</span>${esc(session.device)}`;
    const progress = ['done', 'idle', 'cancelled'].includes(tone)
      ? ''
      : `<div class="row-progress"><i style="width:${Math.max(0, Math.min(100, session.progress))}%"></i></div>`;
    return `
      <button class="session-row group-${tone} ${selected ? 'on' : ''}" type="button" data-id="${session.id}" aria-current="${selected ? 'true' : 'false'}" title="${esc(session.title)} · ${esc(statusLabel(session))}">
        <span class="row-top">
          <span class="row-ic ${tone}">${badgeIcon(tone)}</span>
          <span class="row-title">${esc(session.title)}</span>
          ${session.needsUser ? '<span class="row-badge accent">1</span>' : ''}
          <span class="row-time">${updatedText(session.minutesAgo)}</span>
        </span>
        <span class="row-sub">${sub}</span>
        ${progress}
      </button>
    `;
  }

  function renderRail() {
    const list = $('#railList');
    const scrollTop = list.scrollTop;
    const items = visibleSessions();
    if (!items.length) {
      list.innerHTML = '<div class="rail-empty"><b>没有匹配的会话</b>换个关键词，或把筛选切回「全部」。</div>';
      list.scrollTop = 0;
      return;
    }

    const groups = {};
    for (const session of items) {
      const group = groupOf(session);
      (groups[group] ||= []).push(session);
    }

    list.innerHTML = GROUP_ORDER.map((group) => {
      const members = groups[group];
      if (!members || !members.length) return '';
      const holdsCurrent = members.some((session) => session.id === state.currentId);
      const collapsed = !state.query && state.filter === 'all' && state.collapsed.has(group) && !holdsCurrent;
      const dot = group === 'user' || group === 'assistant'
        ? 'amber'
        : group === 'blocked'
          ? 'red'
          : group === 'running' ? 'green' : '';
      return `
        <section class="group ${collapsed ? 'collapsed' : ''}">
          <button class="group-label" type="button" data-group="${group}" aria-expanded="${!collapsed}">
            <i class="gdot ${dot}"></i>
            ${GROUP_LABEL[group]}
            <b>${members.length}</b>
            <svg class="gchevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m4 6 4 4 4-4"/></svg>
          </button>
          <div class="group-rows">${members.map(railRow).join('')}</div>
        </section>
      `;
    }).join('');

    list.scrollTop = scrollTop;
  }

  /* ------------------------------------------------------------------ *
   * 渲染：场景上的工位
   * ------------------------------------------------------------------ */

  function deskHitHtml(session, index) {
    const col = index % 4;
    const row = Math.floor(index / 4);
    const x = DESK_X[col];
    const y = DESK_Y[row];
    if (!session) {
      return `
        <button class="desk-hit empty" type="button" style="left:${((x + 52) / W) * 100}%;top:${((y - 12) / H) * 100}%;width:${(DESK_W / W) * 100}%;height:${(104 / H) * 100}%;" aria-label="空位，交给助理">
          <span class="desk-label"><span class="desk-name empty">＋ 空位</span></span>
        </button>
      `;
    }

    const tone = toneOf(session);
    const brand = window.NutBrand?.engineMeta(session.engine) || {};
    return `
      <button class="desk-hit group-${tone}" type="button" data-id="${session.id}" style="left:${((x + 52) / W) * 100}%;top:${((y - 12) / H) * 100}%;width:${(DESK_W / W) * 100}%;height:${(104 / H) * 100}%;" aria-label="${esc(session.title)}，${esc(session.agent)}，${esc(session.engineLabel || '')}，${esc(statusLabel(session))}，${session.progress}%">
        <span class="state-badge ${tone}" aria-hidden="true">${badgeIcon(tone)}</span>
        <span class="desk-label">
          <span class="desk-name"><span class="desk-engine" style="--brand:${brand.color || 'var(--accent)'}" title="${esc(session.engineLabel || '')}">${brand.svg || ''}</span><span class="task-name">${esc(session.title)}</span>${session.subagentCount ? `<span class="desk-subs">${session.subagentCount} 助手</span>` : ''}</span>
          <span class="desk-progress"><i style="width:${Math.max(0, Math.min(100, session.progress))}%"></i></span>
        </span>
      </button>
    `;
  }

  function loungeHitHtml(session, index) {
    const x = LOUNGE_X[index];
    const tone = toneOf(session);
    return `
      <button class="lounge-hit group-${tone}" type="button" data-id="${session.id}" style="left:${(x / W) * 100}%;top:${(LOUNGE_TOP / H) * 100}%;width:${(LOUNGE_W / W) * 100}%;height:${((H - LOUNGE_TOP - 2) / H) * 100}%;" aria-label="${esc(session.title)}，${esc(statusLabel(session))}">
        <span class="state-badge ${tone}" aria-hidden="true">${badgeIcon(tone)}</span>
        <span class="lounge-label"><span class="lounge-name ${tone}"><i class="lounge-dot ${tone}"></i><span class="task-name">${esc(session.title)}</span></span></span>
      </button>
    `;
  }

  function renderLounge() {
    $('#loungeLayer').innerHTML = loungeSessions().map(loungeHitHtml).join('');
  }

  function renderDesks() {
    const active = officePageSessions();
    const slots = [];
    for (let index = 0; index < OFFICE_PAGE_SIZE; index += 1) slots.push(active[index] || null);
    $('#deskLayer').innerHTML = slots.map(deskHitHtml).join('');
    $('#assistantSceneBadge').textContent = counts().user > 0 ? `· ${counts().user} 待决定` : '';
  }

  /* ------------------------------------------------------------------ *
   * 渲染：列表视图
   * ------------------------------------------------------------------ */

  function listRow(session) {
    const tone = toneOf(session);
    const width = (tone === 'idle' || tone === 'cancelled') ? 0 : tone === 'done' ? 100 : Math.max(0, Math.min(100, session.progress));
    return `
      <button class="table-row group-${tone} ${state.currentId === session.id ? 'on' : ''}" type="button" data-id="${session.id}" aria-current="${state.currentId === session.id ? 'true' : 'false'}">
        <span class="t-status"><i class="sdot ${tone}"></i>${esc(statusLabel(session))}</span>
        <span class="t-title"><b>${esc(session.title)}</b><span>${esc(session.brief)}</span></span>
        <span class="t-agent">${esc(session.agent)}</span>
        <span class="t-device">${esc(session.device)}</span>
        <span class="t-progress"><span class="track"><i style="width:${width}%"></i></span><b>${session.round || 0}/${session.maxRounds || 20}</b></span>
        <span class="t-time">${updatedText(session.minutesAgo)}</span>
      </button>
    `;
  }

  function renderList() {
    const items = visibleSessions();
    const wrap = document.querySelector('.table-wrap');
    const scrollTop = wrap ? wrap.scrollTop : 0;
    $('#listRows').innerHTML = items.length
      ? items.map(listRow).join('')
      : '<div class="table-empty">没有匹配的会话。</div>';
    if (wrap) wrap.scrollTop = scrollTop;
  }

  /* ------------------------------------------------------------------ *
   * 渲染：员工
   * ------------------------------------------------------------------ */

  function teamStatus(employee) {
    const workload = employee?.workload || {};
    const running = Number(workload.running) || 0;
    const queued = Number(workload.queued) || 0;
    const review = Number(workload.review) || 0;
    if (queued) return { short: `${queued} 排队`, long: `${running} 进行 · ${queued} 排队`, tone: 'queued' };
    if (running) return { short: `${running} 进行中`, long: `${running} 进行中`, tone: 'running' };
    if (review) return { short: `${review} 待验收`, long: `${review} 待验收`, tone: 'review' };
    return { short: '空闲', long: '空闲', tone: 'idle' };
  }

  function selectTeamEmployee(id) {
    state.teamEmployeeId = id ? String(id) : '';
    renderTeam();
  }

  function renderTeam() {
    const grid = $('#teamGrid');
    const panel = $('#teamPanel');
    if (!grid || !panel) return;
    const employees = (real.employees || []).filter((employee) => employee.enabled !== false);
    const sub = $('#teamSub');
    if (sub) {
      const active = employees.filter((employee) => teamStatus(employee).tone !== 'idle').length;
      sub.textContent = `${employees.length} 个员工 · ${active} 个在处理任务 · 点击员工查看任务`;
    }
    if (!employees.length) {
      grid.replaceChildren(UI.emptyState ? UI.emptyState('👥', '还没有员工。到「模型 → 员工」里招聘。') : h('div', {}, '还没有员工'));
      panel.replaceChildren();
      return;
    }
    grid.replaceChildren(...employees.map(teamCard));
    renderTeamPanel();
  }

  function teamCard(employee) {
    const status = teamStatus(employee);
    const workload = employee.workload || {};
    const tasks = Array.isArray(workload.tasks) ? workload.tasks : [];
    const modelLabel = employee.modelLabel || employee.model?.label || '跟随默认模型';
    const model = employee.model;
    const dotTone = workload.queued ? 'is-full' : '';
    return UI.h('button', {
      type: 'button',
      class: `nut-office-card${state.teamEmployeeId === employee.id ? ' selected' : ''}`,
      onclick: () => selectTeamEmployee(employee.id),
    },
    UI.h('div', { class: 'nut-office-top' },
      UI.avatar({ name: employee.name, avatar: employee.avatar, color: employee.color, size: 'lg' }),
      UI.badge(status.short, status.tone),
    ),
    UI.h('div', { class: 'nut-office-name' }, employee.name),
    UI.h('div', { class: 'nut-office-role' }, employee.role),
    UI.h('div', { class: 'nut-office-model' },
      UI.h('span', { class: `model-dot ${dotTone}`.trim() }),
      employee.engine && employee.engine !== 'auto'
        ? UI.engineBadge(employee.engine, {
          label: employee.engineLabel || employee.engine,
          size: 13,
          showLabel: false,
        })
        : null,
      modelLabel,
      UI.h('span', { class: 'muted' }, model ? `${workload.running || 0} 请求` : ''),
    ),
    UI.h('div', { class: 'nut-office-count' }, tasks.length ? `${tasks.length} 个任务` : '空闲，可派活'),
    );
  }

  function renderTeamPanel() {
    const panel = $('#teamPanel');
    if (!panel) return;
    const employee = (real.employees || []).find((item) => item.id === state.teamEmployeeId);
    if (!employee) {
      panel.replaceChildren(UI.h('div', {
        style: 'background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px;color:var(--muted);font-size:12px;line-height:1.7',
      }, '点击左边的员工，查看他正在做什么。'));
      return;
    }
    const status = teamStatus(employee);
    const workload = employee.workload || {};
    const tasks = Array.isArray(workload.tasks) ? workload.tasks : [];
    const modelLabel = employee.modelLabel || employee.model?.label || '跟随默认模型';
    const metrics = UI.h('div', {
      style: 'display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 0;padding:11px;border-radius:11px;background:var(--surface-2)',
    },
    UI.stat('当前请求', workload.running || 0),
    UI.stat('任务', workload.total || tasks.length),
    UI.stat('排队', workload.queued || 0),
    );
    const taskList = tasks.length
      ? UI.h('div', { class: 'nut-work-list' }, ...tasks.map((task) => UI.h('button', {
          type: 'button',
          class: 'nut-work-row',
          onclick: () => openSession(task.id),
        },
        UI.taskTag(task.status),
        UI.h('div', { class: 'nut-work-main' },
          UI.h('b', {}, task.title || '未命名任务'),
          UI.h('small', {}, task.status === 'idle'
            ? '等待供应商限流恢复'
            : `第 ${task.rounds || 0}/${task.maxRounds || 20} 轮 · ${task.lastLine || ''}`),
        ),
        UI.h('span', { class: 'muted' }, '›'),
        )))
      : UI.h('div', { class: 'rail-empty', style: 'padding:18px 0' }, '空闲中，没有任务。');
    panel.replaceChildren(UI.h('div', {
      style: 'background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px;box-shadow:var(--shadow-card, none)',
    },
    UI.h('div', { style: 'display:flex;align-items:center;gap:11px' },
      UI.avatar({ name: employee.name, avatar: employee.avatar, color: employee.color, size: 'lg' }),
      UI.h('div', { style: 'flex:1;min-width:0' },
        UI.h('b', {}, employee.name),
        UI.h('div', { style: 'font-size:11px;color:var(--muted);margin-top:2px' }, `${employee.role} · ${modelLabel}`),
      ),
      UI.h('button', { class: 'btn ghost', type: 'button', onclick: () => selectTeamEmployee('') }, '×'),
    ),
    metrics,
    taskList,
    UI.h('button', {
      class: 'btn primary',
      type: 'button',
      style: 'width:100%;margin-top:10px',
      onclick: openMainComposer,
    }, `＋ 给 ${employee.name} 派活`),
    ));
  }

  /* ------------------------------------------------------------------ *
   * 渲染：会话详情
   * ------------------------------------------------------------------ */

  function renderSession() {
    const session = findSession(state.currentId);
    if (!session) {
      finishClose();
      return;
    }
    if (session.isMain) {
      $('#chatAvatar').innerHTML = ROBOT_SVG;
    } else {
      $('#chatAvatar').textContent = session.short.slice(0, 1);
    }
    $('#chatTitle').textContent = session.isMain ? '主助理 · 坚果' : session.title;
    $('#chatMeta').textContent = session.isMain
      ? `机器人 · 正在协调 ${activeSessions().length} 个会话`
      : `${session.agent} · ${session.device}`;
    const pill = $('#chatStatus');
    pill.className = `status-pill group-${toneOf(session)}`;
    pill.innerHTML = `<i class="sdot ${toneOf(session)}"></i><span>${esc(statusLabel(session))}</span>`;

    $('#stopBtn').hidden = Boolean(session.isMain) || ['done', 'idle'].includes(session.status);
    syncRealChat(session);
  }

  const hoverCard = $('#hoverCard');
  let hoverHit = null;
  let hoverSessionId = null;
  let hoverNowTimer = null;

  function activityText(session) {
    if (session.isMain) return '正在分配 / 处理消息';
    const event = getFx(session.id, performance.now());
    const map = {
      sip: '正在喝茶',
      coffee: '正在喝咖啡',
      phone: '正在看手机',
      stretch: '正在伸懒腰',
      window: '正在看窗外',
      look: '正在发呆',
      chat: '正在和旁边的会话聊两句',
      walk: '正在休息区走动',
      relax: '正在休息',
      celebrate: '刚完成，正在庆祝',
    };
    if (event) return map[event.kind] || '正在忙';
    if (session.needsUser) return '等你拍板';
    if (session.status === 'running') return '正在执行';
    if (session.status === 'blocked') return '卡住了，等助理处理';
    if (session.status === 'waiting') return '等助理处理';
    if (session.status === 'review') return '等助理验收';
    if (session.status === 'done') return '已完成，在休息区';
    if (session.status === 'idle') return '摸鱼中，等新会话';
    return '待命';
  }

  function hoverStatus(session) {
    const tone = toneOf(session);
    return `<span class="hc-status ${tone}"><span class="hc-ic">${badgeIcon(tone)}</span><span>${esc(statusLabel(session))}</span></span>`;
  }

  function hoverHtml(hit) {
    if (hit.classList.contains('assistant-hit')) {
      const active = activeSessions();
      const c = counts();
      return `
        <div class="hc-head">
          <span class="hc-avatar" aria-hidden="true">${ROBOT_SVG}</span>
          <div class="hc-title"><b>主助理 · 坚果</b><span>${active.length} 个会话 · ${c.user} 个待你决定</span></div>
          <span class="hc-status running">${badgeIcon('running')}在线</span>
        </div>
        <div class="hc-foot">点击和助理对话 →</div>
      `;
    }

    if (hit.classList.contains('empty')) {
      return `
        <div class="hc-head">
          <span class="hc-avatar" aria-hidden="true">＋</span>
          <div class="hc-title"><b>空位</b><span>还没有分配会话</span></div>
        </div>
        <div class="hc-foot">点击交给助理 →</div>
      `;
    }

    const session = findSession(hit.dataset.id);
    if (!session) return '';
    const index = sessions.indexOf(session);
    const color = SHIRTS[index % SHIRTS.length] || '#787878';
    const alert = session.needsUser && session.escalation
      ? `<div class="hc-note alert">${esc(session.escalation.question)}</div>`
      : '';
    return `
      <div class="hc-head">
        <span class="hc-avatar" style="background:${color}" aria-hidden="true">${esc(session.title.slice(0, 1))}</span>
        <div class="hc-title"><b>${esc(session.title)}</b><span>${esc(session.agent)}</span></div>
        ${hoverStatus(session)}
      </div>
      ${alert}
      <div class="hc-foot">点击先在这里回复 →</div>
    `;
  }

  function positionHover(hit) {
    const rect = hit.getBoundingClientRect();
    const cardRect = hoverCard.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - cardRect.width / 2;
    let top = rect.bottom + 10;
    if (top + cardRect.height > window.innerHeight - 8) {
      top = rect.top - cardRect.height - 10;
    }
    left = Math.max(8, Math.min(window.innerWidth - cardRect.width - 8, left));
    top = Math.max(8, Math.min(window.innerHeight - cardRect.height - 8, top));
    hoverCard.style.left = `${Math.round(left)}px`;
    hoverCard.style.top = `${Math.round(top)}px`;
  }

  function showHover(hit) {
    if (!hit || window.matchMedia('(hover: none)').matches) return;
    hoverHit = hit;
    hoverSessionId = hit.dataset.id || null;
    hoverCard.innerHTML = hoverHtml(hit);
    if (!hoverCard.innerHTML) return;
    hoverCard.classList.add('show');
    hoverCard.setAttribute('aria-hidden', 'false');
    positionHover(hit);
    clearInterval(hoverNowTimer);
    hoverNowTimer = setInterval(() => {
      if (!hoverHit || !document.contains(hoverHit)) {
        hideHover();
        return;
      }
      const session = findSession(hoverSessionId);
      const node = hoverCard.querySelector('.hc-now-text');
      if (session && node) node.textContent = `现在：${activityText(session)}`;
    }, 900);
  }

  function hideHover() {
    clearInterval(hoverNowTimer);
    hoverNowTimer = null;
    hoverHit = null;
    hoverSessionId = null;
    hoverCard.classList.remove('show');
    hoverCard.setAttribute('aria-hidden', 'true');
  }

  /* ------------------------------------------------------------------ *
   * 操作
   * ------------------------------------------------------------------ */

  function renderAll() {
    hideHover();
    renderChrome();
    renderRail();
    renderDesks();
    renderLounge();
    if (state.view === 'list') renderList();
    if (state.view === 'team') renderTeam();
    if (state.sessionOpen) renderSession();
  }

  function openSession(id, options = {}) {
    const session = findSession(id);
    if (!session) return;
    saveOfficeState();
    hideHover();
    state.currentId = session.id;
    state.sessionOpen = true;
    $('#chatMask').hidden = false;
    $('#stage').classList.add('session-open');
    $('#sessionView').setAttribute('aria-hidden', 'false');
    $('#sessionView').inert = false;
    $('#officeView').inert = true;
    $('#listView').inert = true;
    $('#teamView').inert = true;
    if (options.history !== false) {
      const target = `#/s/${encodeURIComponent(session.id)}`;
      if (location.hash !== target) history.pushState({ view: 'session' }, '', target);
    }
    renderSession();
  }

  /** 明确要去软件的完整会话页。 */
  function enterSoftwareSession() {
    const session = findSession(state.currentId);
    if (EMBED) {
      window.parent.postMessage({ type: 'n0ts:open-session', sid: session?.id || 'main' }, location.origin);
      return;
    }
    location.href = '/#assistant';
  }

  function finishClose() {
    if (!state.sessionOpen) return;
    hideHover();
    const previousId = state.currentId;
    state.sessionOpen = false;
    state.currentId = null;
    $('#chatMask').hidden = true;
    $('#stage').classList.remove('session-open');
    $('#sessionView').setAttribute('aria-hidden', 'true');
    $('#sessionView').inert = true;
    $('#officeView').inert = false;
    $('#listView').inert = false;
    $('#teamView').inert = false;
    renderChrome();
    renderRail();
    setTimeout(() => {
      const row = document.querySelector(`.session-row[data-id="${previousId}"]`);
      if (row) row.focus({ preventScroll: true });
    }, 230);
  }

  function closeSession() {
    if (!state.sessionOpen) return;
    if (history.state?.view === 'session') {
      history.back();
      return;
    }
    finishClose();
  }

  function parseSessionHash() {
    const match = location.hash.match(/^#\/s\/([\w-]+)/);
    return match ? match[1] : null;
  }

  function syncFromLocation() {
    const id = parseSessionHash();
    if (id && findSession(id)) {
      if (!state.sessionOpen) openSession(id, { history: false });
      else if (state.currentId !== id) {
        state.currentId = id;
        renderAll();
      }
      return;
    }
    if (state.sessionOpen) finishClose();
  }

  function openMainComposer() {
    openSession('main');
  }

  function toast(message) {
    const node = $('#toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove('show'), 2200);
  }

  /* ------------------------------------------------------------------ *
   * 视图 / 主题 / 时间 / 布局
   * ------------------------------------------------------------------ */

  function viewStorageKey() {
    return window.matchMedia('(max-width: 620px)').matches ? `${STORAGE.view}-mobile` : STORAGE.view;
  }

  function setView(view) {
    hideHover();
    state.view = view === 'list' ? 'list' : view === 'team' ? 'team' : 'office';
    $('#officeView').hidden = state.view !== 'office';
    $('#listView').hidden = state.view !== 'list';
    $('#teamView').hidden = state.view !== 'team';
    $$('#viewSeg button, #viewSeg2 button, #viewSeg3 button').forEach((button) => {
      button.classList.toggle('on', button.dataset.view === state.view);
    });
    if (state.view === 'list') renderList();
    if (state.view === 'team') renderTeam();
    if (state.view === 'office') requestAnimationFrame(fitScene);
    writeStore(viewStorageKey(), state.view);
  }

  function setFilter(filter) {
    state.filter = filter || 'all';
    $('#railList').scrollTop = 0;
    const wrap = document.querySelector('.table-wrap');
    if (wrap) wrap.scrollTop = 0;
    renderChrome();
    renderRail();
    if (state.view === 'list') renderList();
  }

  function setTheme(theme, options = {}) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    writeStore(STORAGE.theme, next);
    if (EMBED && !options.fromParent) {
      try { window.parent.postMessage({ type: 'n0ts:theme-change', theme: next }, location.origin); } catch { /* ignore */ }
    }
    try {
      $('#realChatFrame')?.contentWindow?.postMessage({ type: 'n0ts:embed-theme', theme: next }, location.origin);
    } catch { /* 内嵌对话未就绪 */ }
    $('#themeBtn').setAttribute('aria-label', next === 'dark' ? '切换到浅色' : '切换到深色');
    $('#themeIcon').innerHTML = next === 'dark'
      ? '<path d="M13.2 9.4A5.4 5.4 0 0 1 6.6 2.8 5.5 5.5 0 1 0 13.2 9.4Z"/>'
      : '<circle cx="8" cy="8" r="3.1"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/>';
  }

  function refreshClock() {
    minutes = effectiveMinutes();
    $('#clockText').textContent = fmtClock(minutes);
    $('#periodText').textContent = periodName(minutes);
    $('#clockBtn').classList.toggle('preview', Boolean(state.preview));
    $('#clockBtn').title = state.preview
      ? '演示时间，点击切换：白天 / 黄昏 / 夜晚 / 跟随系统'
      : '系统时间，点击预览白天 / 黄昏 / 夜晚';
  }

  function cyclePreview() {
    const order = [null, 'day', 'dusk', 'night'];
    const index = order.indexOf(state.preview);
    state.preview = order[(index + 1) % order.length];
    refreshClock();
    if (state.preview === null) toast('已跟随系统时间');
    else toast(`预览：${periodName(minutes)} ${fmtClock(minutes)}`);
  }

  function fitScene() {
    const wrap = $('#sceneWrap');
    const box = $('#canvasBox');
    if (!wrap || !box || wrap.clientWidth < 20 || wrap.clientHeight < 20) return;
    const ratio = W / H;
    const maxWidth = wrap.clientWidth - 20;
    const maxHeight = wrap.clientHeight - 20;
    let width = maxWidth;
    let height = width / ratio;
    if (height > maxHeight) {
      height = maxHeight;
      width = height * ratio;
    }
    width = Math.max(240, Math.floor(width));
    height = Math.floor(width / ratio);
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
  }

  function openDrawer() {
    document.body.classList.add('rail-open');
    $('#railToggle').setAttribute('aria-expanded', 'true');
  }

  function closeDrawer() {
    document.body.classList.remove('rail-open');
    $('#railToggle').setAttribute('aria-expanded', 'false');
  }

  /** 手机返回键先进来问一句：弹层 / 会话 / 侧栏能关就先关。 */
  window.NutBotOfficeBack = () => {
    const sharePop = $('#sharePop');
    if (sharePop && !sharePop.hidden) {
      sharePop.hidden = true;
      return true;
    }
    if (state.sessionOpen) {
      closeSession();
      return true;
    }
    if (document.body.classList.contains('rail-open')) {
      closeDrawer();
      return true;
    }
    return false;
  };

  /* ------------------------------------------------------------------ *
   * 事件绑定
   * ------------------------------------------------------------------ */

  $('#mainCard').addEventListener('click', () => openSession('main'));
  $('#assistantHit').addEventListener('click', () => openSession('main'));
  $('#backBtn').addEventListener('click', closeSession);
  $('#chatMask').addEventListener('click', closeSession);
  $('#enterSessionBtn').addEventListener('click', enterSoftwareSession);
  $('#shareBtn').addEventListener('click', () => { void shareOfficeLink(); });
  $('#shareCopy').addEventListener('click', async () => {
    const input = $('#shareUrl');
    const text = input?.value || '';
    if (!text) return;
    input.focus();
    input.select();
    const copied = await copyText(text);
    toast(copied ? '已复制访问链接' : '请按 Ctrl+C 复制');
  });
  $('#shareClose').addEventListener('click', () => { $('#sharePop').hidden = true; });
  $('#shareUrl').addEventListener('click', (event) => event.target.select());
  $('#exitConsole').addEventListener('click', () => {
    if (EMBED) window.parent.postMessage({ type: 'n0ts:exit-console' }, location.origin);
    else location.href = '/';
  });
  $('#stopBtn').addEventListener('click', async () => {
    const session = findSession(state.currentId);
    if (!session || session.isMain) return;
    try {
      await officeApi('/api/chat/stop', { method: 'POST', body: { sid: session.id } });
      toast('已请求助理停止这个会话');
      scheduleRealRefresh();
    } catch (error) {
      toast(error.message, true);
    }
  });

  $('#themeBtn').addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  $('#clockBtn').addEventListener('click', cyclePreview);
  $('#railToggle').addEventListener('click', openDrawer);
  $('#backdrop').addEventListener('click', closeDrawer);
  $('#briefApprovals').addEventListener('click', () => {
    window.parent.postMessage({ type: 'n0ts:open-approvals' }, location.origin);
  });
  $('#briefRun').addEventListener('click', () => {
    window.parent.postMessage({ type: 'n0ts:run-brief' }, location.origin);
  });
  $('#assignBtn').addEventListener('click', openMainComposer);
  $('#assignBtn2').addEventListener('click', openMainComposer);
  $('#assignBtn3').addEventListener('click', openMainComposer);
  $('#pagePrev').addEventListener('click', () => {
    const pages = officePageCount();
    state.officePage = Math.max(0, state.officePage - 1);
    if (state.officePage > pages - 1) state.officePage = pages - 1;
    hideHover();
    renderChrome();
    renderDesks();
  });
  $('#pageNext').addEventListener('click', () => {
    const pages = officePageCount();
    state.officePage = Math.min(pages - 1, state.officePage + 1);
    hideHover();
    renderChrome();
    renderDesks();
  });

  $('#searchInput').addEventListener('input', (event) => {
    state.query = event.target.value;
    $('#railList').scrollTop = 0;
    const wrap = document.querySelector('.table-wrap');
    if (wrap) wrap.scrollTop = 0;
    renderRail();
    if (state.view === 'list') renderList();
  });

  $('#filters').addEventListener('click', (event) => {
    const chip = event.target.closest('[data-filter]');
    if (chip) setFilter(chip.dataset.filter);
  });

  $('#stats').addEventListener('click', (event) => {
    const stat = event.target.closest('[data-filter]');
    if (stat) setFilter(stat.dataset.filter);
  });

  $$('#viewSeg button, #viewSeg2 button, #viewSeg3 button').forEach((button) => {
    button.addEventListener('click', () => setView(button.dataset.view));
  });

  $('#railList').addEventListener('click', (event) => {
    const group = event.target.closest('[data-group]');
    if (group) {
      const name = group.dataset.group;
      if (state.collapsed.has(name)) state.collapsed.delete(name);
      else state.collapsed.add(name);
      renderRail();
      return;
    }
    const row = event.target.closest('.session-row');
    if (row) openSession(row.dataset.id);
  });

  $('#listRows').addEventListener('click', (event) => {
    const row = event.target.closest('.table-row');
    if (row) openSession(row.dataset.id);
  });

  $('#deskLayer').addEventListener('click', (event) => {
    const hit = event.target.closest('.desk-hit');
    if (!hit) return;
    if (hit.dataset.id) {
      openSession(hit.dataset.id);
    } else {
      openMainComposer();
    }
  });

  $('#loungeLayer').addEventListener('click', (event) => {
    const hit = event.target.closest('.lounge-hit');
    if (hit?.dataset.id) openSession(hit.dataset.id);
  });

  const sceneOverlay = $('#sceneOverlay');
  function hoveredHit(event) {
    const hit = event.target.closest('.desk-hit, .lounge-hit, .assistant-hit');
    if (!hit) return null;
    if (event.relatedTarget && hit.contains(event.relatedTarget)) return null;
    return hit;
  }
  sceneOverlay.addEventListener('mouseover', (event) => {
    const hit = hoveredHit(event);
    if (hit) showHover(hit);
  });
  sceneOverlay.addEventListener('mouseout', (event) => {
    const hit = hoveredHit(event);
    if (hit) hideHover();
  });
  sceneOverlay.addEventListener('focusin', (event) => {
    const hit = event.target.closest('.desk-hit, .lounge-hit, .assistant-hit');
    if (hit) showHover(hit);
  });
  sceneOverlay.addEventListener('focusout', () => hideHover());
  window.addEventListener('scroll', hideHover, true);
  window.addEventListener('resize', hideHover);



  window.addEventListener('popstate', syncFromLocation);
  window.addEventListener('resize', () => {
    fitScene();
    if (window.innerWidth > 900) closeDrawer();
  });
  new ResizeObserver(() => fitScene()).observe($('#sceneWrap'));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if ($('#sharePop') && !$('#sharePop').hidden) {
        $('#sharePop').hidden = true;
        return;
      }
      if (state.sessionOpen) {
        closeSession();
        return;
      }
      if (document.body.classList.contains('rail-open')) {
        closeDrawer();
        return;
      }
      if (document.activeElement === $('#searchInput')) {
        $('#searchInput').value = '';
        state.query = '';
        renderRail();
      }
      return;
    }
    if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      event.preventDefault();
      $('#searchInput').focus();
    }
  });

  /* ------------------------------------------------------------------ *
   * 启动
   * ------------------------------------------------------------------ */

  function boot() {
    const mobile = window.matchMedia('(max-width: 620px)').matches;
    restoreOfficeState();
    const theme = params.get('theme') || localStorage.getItem('n0ts.theme') || readStore(STORAGE.theme) || 'light';
    setTheme(theme);
    const initialView = mobile
      ? (readStore(`${STORAGE.view}-mobile`) || 'list')
      : (readStore(STORAGE.view) || 'office');
    setView(initialView);
    const search = $('#searchInput');
    if (search) search.value = state.query;
    refreshClock();
    setInterval(refreshClock, 30000);

    renderAll();
    fitScene();
    requestAnimationFrame(loop);

    if (EMBED) {
      $('#exitConsole').hidden = false;
      showOfficeNotice('正在连接软件…', '正在读取会话和实时状态。');
      setTimeout(() => {
        try { window.parent.postMessage({ type: 'n0ts:office-ready' }, location.origin); } catch { /* ignore */ }
      }, 0);
      return;
    }
    const token = params.get('token') || localStorage.getItem('n0ts.token') || '';
    if (token) {
      hideOfficeNotice();
      startReal(token);
    } else {
      showOfficeNotice('需要登录', '请从坚果助手的左侧「办公室」进入。', '/');
    }
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    const data = event.data || {};
    if (data.type === 'n0ts:auth' && data.token) {
      if (data.theme) setTheme(data.theme);
      startReal(data.token);
      return;
    }
    if (data.type === 'n0ts:theme' && data.theme) setTheme(data.theme, { fromParent: true });
  });

  boot();
})();

