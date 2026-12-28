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

function renderThemeIconSvg(isDark) {
  const accent = isDark ? '#38bdf8' : '#2563eb';
  const ring = isDark ? '#818cf8' : '#4f46e5';
  const bg0 = isDark ? '#111c33' : '#ffffff';
  const bg1 = isDark ? '#070b14' : '#e8eff8';
  const border = isDark ? 'rgba(56,189,248,0.28)' : 'rgba(15,23,42,0.14)';
  const capFill = isDark ? '#1e293b' : '#e2e8f0';
  const bodyFill = isDark ? '#0b1324' : '#ffffff';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
    <defs>
      <radialGradient id="bg" cx="50%" cy="45%" r="65%"><stop offset="0%" stop-color="${bg0}"/><stop offset="100%" stop-color="${bg1}"/></radialGradient>
      <linearGradient id="cap" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${accent}"/><stop offset="100%" stop-color="${ring}"/></linearGradient>
    </defs>
    <rect width="256" height="256" rx="58" fill="url(#bg)" stroke="${border}" stroke-width="4"/>
    <circle cx="128" cy="128" r="104" fill="none" stroke="${accent}" stroke-width="3" stroke-dasharray="5 9" opacity="${isDark ? 0.5 : 0.35}"/>
    <circle cx="128" cy="128" r="94" fill="none" stroke="${ring}" stroke-width="3.5" stroke-dasharray="44 24 14 24" opacity="${isDark ? 0.7 : 0.52}"/>
    <rect x="122" y="34" width="12" height="28" rx="6" fill="${accent}"/>
    <path d="M68 94 L88 64 L168 64 L188 94 L176 108 L80 108 Z" fill="${capFill}" stroke="url(#cap)" stroke-width="5" stroke-linejoin="round"/>
    <line x1="86" y1="84" x2="170" y2="84" stroke="${accent}" stroke-width="3" opacity="0.65"/>
    <path d="M78 115 L178 115 L166 176 L128 208 L90 176 Z" fill="${bodyFill}" stroke="${accent}" stroke-width="5" stroke-linejoin="round"/>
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
    if (meta) meta.setAttribute('content', next === 'dark' ? '#090d16' : '#f6f8fb');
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
