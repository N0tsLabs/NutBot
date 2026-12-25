/* 首帧主题：样式生效前先按本地偏好切好，避免深浅色闪一下。
   必须是外部文件：harness 的 CSP 是 script-src 'self'，内联脚本会被直接拦掉。 */
(() => {
  try {
    // 仅在 Electron 桌面外壳里显示自绘标题栏；手机/普通浏览器保持原页面。
    if (window.n0tsDesktop?.isDesktop) document.documentElement.classList.add('desktop-shell');
    const THEMES = ['amber', 'frost'];
    const LEGACY = { dark: 'amber', ether: 'amber', light: 'frost' };
    const saved = localStorage.getItem('n0ts.theme');
    if (THEMES.includes(saved)) document.documentElement.dataset.theme = saved;
    else if (LEGACY[saved]) document.documentElement.dataset.theme = LEGACY[saved];
    else document.documentElement.dataset.theme = 'amber';
  } catch {
    /* 隐私模式下保持默认深色 */
  }
})();
