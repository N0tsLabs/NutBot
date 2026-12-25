import { ref } from 'vue';
import { api } from '../services/api.js';

const THEME_KEY = 'n0ts.theme';
const currentTheme = ref('light');

export const THEMES = [
  { id: 'light', name: '浅色工作台', desc: '清爽明亮 · 日间高可读' },
  { id: 'dark', name: '深色工作台', desc: '沉稳黑曜石 · 科技质感' },
];

export function normalizeTheme(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'dark' || v === 'amber' || v === 'ether') return 'dark';
  return 'light';
}

export function applyTheme(theme, { persist = true, syncServer = false } = {}) {
  const next = normalizeTheme(theme);
  currentTheme.value = next;
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', next);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'dark' ? '#090d16' : '#f6f8fb');
  }
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignore */
    }
  }
  if (syncServer) {
    api('/api/config', { method: 'PUT', body: { ui: { theme: next } } }).catch(() => {});
  }
  return next;
}

export function initTheme(defaultTheme = 'light') {
  let saved = '';
  try {
    saved = localStorage.getItem(THEME_KEY) || '';
  } catch {
    saved = '';
  }
  applyTheme(saved || defaultTheme, { persist: Boolean(saved) });

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (event.key === THEME_KEY && event.newValue) {
        applyTheme(event.newValue, { persist: false });
      }
    });
  }
}

export function useTheme() {
  const toggleTheme = () => {
    const next = currentTheme.value === 'light' ? 'dark' : 'light';
    applyTheme(next, { persist: true, syncServer: true });
  };

  const setTheme = (id) => {
    applyTheme(id, { persist: true, syncServer: true });
  };

  return {
    theme: currentTheme,
    themes: THEMES,
    toggleTheme,
    setTheme,
    applyTheme,
  };
}
