/* 办公室首帧主题：在样式生效前先按本地设置切换，避免深色模式下闪白。 */
(() => {
  try {
    const fromUrl = new URLSearchParams(location.search).get('theme');
    const saved = fromUrl === 'dark' || fromUrl === 'light'
      ? fromUrl
      : (localStorage.getItem('n0ts.theme') || localStorage.getItem('nutbot-office-theme-v2'));
    document.documentElement.dataset.theme = saved === 'dark' ? 'dark' : 'light';
  } catch {
    /* 隐私模式禁用 localStorage 时保持默认浅色 */
  }
})();
