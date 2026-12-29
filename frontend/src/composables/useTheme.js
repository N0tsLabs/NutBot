import { ref } from 'vue';
import { api } from '../services/api.js';

const THEME_KEY = 'n0ts.theme';
const currentTheme = ref('dark');

export const THEMES = [
  { id: 'dark', name: '深色工作台', desc: 'Orca 中性黑曜石 · 极简专注' },
  { id: 'light', name: '浅色工作台', desc: '清爽中性灰白 · 日间高可读' },
];

export function normalizeTheme(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'light') return 'light';
  return 'dark';
}

function renderThemeIconSvg(isDark) {
  const bg = isDark ? '#151515' : '#ffffff';
  const fg = isDark ? '#ececec' : '#141414';
  const border = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="256" height="256">
    <rect x="2" y="2" width="60" height="60" rx="14" fill="${bg}" stroke="${border}" stroke-width="1.5"/>
    <g transform="translate(6 6) scale(0.8125)" fill="${fg}">
      <path d="M32 8l3.5 5.5h-7L32 8Z"/>
      <path d="M15 24.5L23.5 16h17L49 24.5 46.5 29h-29L15 24.5Z"/>
      <path d="M19 33h26l-3.2 14.5L32 56l-9.8-8.5L19 33Z"/>
    </g>
  </svg>`;
}

function syncThemeIcons(theme) {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  const svg = renderThemeIconSvg(isDark);
  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  for (const link of document.querySelectorAll('link[rel="icon"]')) {
    link.setAttribute('href', svgDataUrl);
  }
  if (!window.n0tsDesktop?.setThemeIcon) return;
  const img = new Image();
  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, 128, 128);
      window.n0tsDesktop.setThemeIcon(theme, canvas.toDataURL('image/png'));
    } catch {
      /* ignore */
    }
  };
  img.src = svgDataUrl;
}

export function applyTheme(theme, { persist = true, syncServer = false } = {}) {
  const next = normalizeTheme(theme);
  currentTheme.value = next;
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', next);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'dark' ? '#151515' : '#ffffff');
    syncThemeIcons(next);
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

export function initTheme(defaultTheme = 'dark') {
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
