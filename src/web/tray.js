const desktop = window.n0tsDesktop;
const demoMode = new URLSearchParams(location.search).get('demo') === '1';
const state = { data: null };

const $ = (id) => document.getElementById(id);

const DEMO = {
  name: '坚果助手',
  sessions: [{ status: 'running' }, { status: 'review' }],
  config: { notify: true },
  updatedAt: new Date().toISOString(),
};

function clock(iso) {
  const date = new Date(iso);
  return Number.isFinite(date.getTime())
    ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : '';
}

function fitWindow() {
  if (!desktop?.trayAction) return;
  requestAnimationFrame(() => {
    const tray = document.querySelector('.tray');
    const height = Math.ceil((tray?.scrollHeight || 280) + 20);
    void desktop.trayAction('resize', { height: Math.max(320, height) });
  });
}

function render() {
  const data = state.data || {};
  $('name').textContent = data.name || '坚果助手';
  const sessions = data.sessions || [];
  const active = sessions.filter((session) => ['running', 'waiting'].includes(session.status)).length;
  const review = sessions.filter((session) => session.status === 'review').length;
  const parts = [];
  if (active) parts.push(`${active} 个任务运行中`);
  if (review) parts.push(`${review} 个待验收`);
  $('status').textContent = parts.length ? parts.join(' · ') : '待命';
  $('statusDetail').textContent = parts.length ? parts.join(' · ') : '待命';
  const dot = $('statusDot');
  dot.classList.toggle('on', active > 0);
  dot.classList.toggle('warn', active === 0 && review > 0);
  $('notify').checked = data.config?.notify !== false;
  fitWindow();
}

async function load(force = false) {
  if (demoMode) {
    state.data = DEMO;
    render();
    return;
  }
  if (!desktop?.getTrayState) {
    $('status').textContent = '请从桌面端托盘打开';
    return;
  }
  try {
    state.data = force && desktop.trayAction
      ? await desktop.trayAction('refresh-balance')
      : await desktop.getTrayState();
    render();
  } catch {
    $('status').textContent = '读取失败';
  }
}

async function act(action, payload) {
  if (action === 'refresh') {
    await load(true);
    return null;
  }
  return desktop?.trayAction?.(action, payload);
}

$('refresh').addEventListener('click', () => { void load(true); });
$('notify').addEventListener('change', async (event) => {
  const next = await act('toggle-notify', { enabled: event.target.checked });
  if (next && typeof next === 'object') {
    state.data = next;
    render();
  }
});
document.addEventListener('click', (event) => {
  const action = event.target.closest?.('[data-action]')?.dataset.action;
  if (action) void act(action);
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') void act('close');
  if (event.key === 'Enter') void act('open-main');
  if (event.key.toLowerCase() === 'c') void act('open-console');
  if (event.key.toLowerCase() === 's') void act('open-settings');
  if (event.key.toLowerCase() === 'q') void act('quit');
});
desktop?.onTrayRefresh?.(() => { void load(); });
void load();
setInterval(() => { if (!document.hidden) void load(); }, 15000);
