const desktop = window.n0tsDesktop;
const demoMode = new URLSearchParams(location.search).get('demo') === '1';
const state = { data: null };

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

const DEMO = {
  name: '坚果助手',
  sessions: [{ status: 'running' }, { status: 'review' }],
  config: { notify: true },
  updatedAt: new Date().toISOString(),
  balance: [
    { id: 'deepseek', name: 'DeepSeek', kind: 'balance', status: 'ok', balance: 0.65, currency: 'CNY', modelCount: 4 },
    {
      id: 'go', name: 'OpenCode Go', kind: 'quota', status: 'ok', isDefault: true,
      windows: [
        { id: 'rolling', label: '5 小时', remainingPercent: 98, resetsAt: new Date(Date.now() + 3 * 3600e3).toISOString() },
        { id: 'weekly', label: '周', remainingPercent: 55, resetsAt: new Date(Date.now() + 2 * 86400e3).toISOString() },
        { id: 'monthly', label: '月', remainingPercent: 78, resetsAt: new Date(Date.now() + 29 * 86400e3).toISOString() },
      ],
    },
  ],
};

const SHORT = { rolling: '5h', weekly: '周', monthly: '月' };
const ORDER = { rolling: 0, weekly: 1, monthly: 2 };

function windows(provider) {
  return (provider.windows || []).map((window) => ({
    ...window,
    short: SHORT[window.id] || window.label || window.id,
    remainingPercent: Number(window.remainingPercent) || 0,
  }));
}

/** 额度窗口按时间从短到长：5 小时 → 周 → 月。 */
function orderedWindows(provider) {
  return windows(provider).sort((left, right) => (ORDER[left.id] ?? 9) - (ORDER[right.id] ?? 9));
}

function primaryWindow(provider) {
  return orderedWindows(provider)[0] || null;
}

function tone(provider) {
  if (provider.status === 'error') return 'bad';
  if (provider.status === 'unsupported' || provider.kind === 'local') return 'muted';
  if (provider.kind === 'quota') {
    const list = windows(provider);
    if (list.some((window) => window.status === 'rate-limited')) return 'bad';
    if (list.some((window) => window.remainingPercent <= 10)) return 'warn';
    return 'ok';
  }
  if (provider.kind === 'balance') {
    const value = Number(provider.balance);
    const threshold = provider.currency === 'CNY' ? 5 : 1;
    if (provider.available === false || value <= 0) return 'bad';
    if (Number.isFinite(value) && value <= threshold) return 'warn';
    return 'ok';
  }
  if (provider.status === 'warning') return 'warn';
  return 'ok';
}

function money(currency, value) {
  const symbol = currency === 'CNY' ? '¥' : currency === 'USD' ? '$' : '';
  const number = Number(value);
  return Number.isFinite(number) ? `${symbol}${number.toFixed(2)}` : '—';
}

function primary(provider) {
  if (provider.kind === 'balance') return { value: money(provider.currency, provider.balance), label: '余额' };
  if (provider.kind === 'quota') {
    const window = primaryWindow(provider);
    return window
      ? { value: `${window.remainingPercent}%`, label: `${window.short} 剩余` }
      : { value: '—', label: '套餐额度' };
  }
  if (provider.status === 'error') return { value: '查询失败', label: '' };
  if (provider.kind === 'local') return { value: '本地', label: '模型' };
  return { value: '—', label: '后台查看' };
}

function resetText(iso) {
  const time = Date.parse(String(iso || ''));
  if (!Number.isFinite(time)) return '';
  const diff = time - Date.now();
  if (diff <= 0) return '即将重置';
  const minutes = Math.round(diff / 60000);
  if (minutes < 60) return `${minutes} 分钟后重置`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} 小时 ${minutes % 60} 分后重置`;
  return `${Math.floor(hours / 24)} 天后重置`;
}

function secondary(provider) {
  if (provider.kind === 'quota') {
    const window = primaryWindow(provider);
    return window ? resetText(window.resetsAt) : '';
  }
  if (provider.kind === 'balance') return `${provider.modelCount || 0} 个模型`;
  if (provider.status === 'error') return '查询失败';
  if (provider.kind === 'local') return '本地运行';
  return '';
}

function providerRow(provider) {
  const level = tone(provider);
  const metric = primary(provider);
  const subline = secondary(provider);
  const row = el('div', 'row');
  row.title = '打开模型与额度';
  row.addEventListener('click', () => act('open-models'));
  row.append(el('span', `dot ${level}`));
  const main = el('div', 'main');
  main.append(el('div', 'name', provider.name || '服务商'));
  main.append(el('div', 'sub', subline || ''));
  if (provider.kind === 'quota') {
    const window = primaryWindow(provider);
    if (window) {
      const bar = el('div', 'bar');
      const fill = el('i', window.status === 'rate-limited' || window.remainingPercent <= 0 ? 'bad' : window.remainingPercent <= 10 ? 'warn' : '');
      fill.style.width = `${Math.max(0, Math.min(100, window.remainingPercent))}%`;
      bar.append(fill);
      main.append(bar);
    }
  }
  row.append(main);
  const value = el('div', 'value');
  value.append(el('b', '', metric.value), el('span', '', metric.label));
  row.append(value);
  return row;
}

function clock(iso) {
  const date = new Date(iso);
  return Number.isFinite(date.getTime())
    ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : '';
}

function fitWindow() {
  if (!desktop?.trayAction) return;
  requestAnimationFrame(() => {
    const header = document.querySelector('header')?.getBoundingClientRect().height || 0;
    const section = document.querySelector('.section-label')?.getBoundingClientRect().height || 0;
    const rows = document.getElementById('rows')?.getBoundingClientRect().height || 0;
    const footer = document.querySelector('footer')?.getBoundingClientRect().height || 0;
    void desktop.trayAction('resize', { height: Math.ceil(header + section + rows + footer + 18) });
  });
}

function render() {
  const data = state.data || {};
  $('name').textContent = data.name || '坚果助手';
  const sessions = data.sessions || [];
  const active = sessions.filter((session) => ['running', 'waiting'].includes(session.status)).length;
  const review = sessions.filter((session) => session.status === 'review').length;
  $('status').textContent = active || review
    ? [active ? `${active} 个在跑` : '', review ? `${review} 个待验收` : ''].filter(Boolean).join(' · ')
    : '空闲';
  $('updated').textContent = data.updatedAt ? `更新于 ${clock(data.updatedAt)}` : '';
  $('notify').checked = data.config?.notify !== false;
  const providers = data.balance || [];
  const host = $('rows');
  if (!providers.length) {
    host.replaceChildren(el('div', 'empty', data.balanceLoading ? '正在读取额度…' : '还没有配置服务商'));
    fitWindow();
    return;
  }
  host.replaceChildren(...providers.slice(0, 12).map(providerRow));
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
});
desktop?.onTrayRefresh?.(() => { void load(); });
void load();
setInterval(() => { if (!document.hidden) void load(); }, 15000);
