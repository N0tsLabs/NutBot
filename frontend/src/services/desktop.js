export const desktop = typeof window !== 'undefined' ? window.n0tsDesktop || null : null;

export const isDesktop = Boolean(desktop?.isDesktop);

export function initDesktopShellClass() {
  if (isDesktop && typeof document !== 'undefined') {
    document.documentElement.classList.add('desktop-shell');
  }
}
