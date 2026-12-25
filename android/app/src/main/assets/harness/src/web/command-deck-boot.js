/* 中控台首帧：在样式生效前先恢复主题与布局，避免闪白和布局跳动。 */
(() => {
  try {
    const THEMES = ['amber', 'frost'];
    const LEGACY = { dark: 'amber', ether: 'amber', light: 'frost' };
    const savedTheme = localStorage.getItem('n0ts.theme');
    const queryTheme = new URLSearchParams(location.search).get('theme');
    const wanted = queryTheme || savedTheme;
    if (THEMES.includes(wanted)) document.documentElement.dataset.theme = wanted;
    else if (LEGACY[wanted]) document.documentElement.dataset.theme = LEGACY[wanted];
    else document.documentElement.dataset.theme = 'amber';
    const queryLayout = new URLSearchParams(location.search).get('layout');
    const layout = queryLayout || localStorage.getItem('n0ts.deck.layout.v2');
    document.documentElement.dataset.layout = layout === 'minimal' ? 'minimal' : 'dense';
  } catch {
    /* 隐私模式下使用默认值 */
  }
})();
