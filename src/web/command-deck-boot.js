/* 中控台首帧：在样式生效前先恢复主题与布局，避免闪白和布局跳动。 */
(() => {
  try {
    const savedTheme = localStorage.getItem('n0ts.theme');
    if (savedTheme === 'light' || savedTheme === 'dark') {
      document.documentElement.dataset.theme = savedTheme;
    }
    const queryLayout = new URLSearchParams(location.search).get('layout');
    const layout = queryLayout || localStorage.getItem('n0ts.deck.layout.v2');
    document.documentElement.dataset.layout = layout === 'minimal' ? 'minimal' : 'dense';
  } catch {
    /* 隐私模式下使用默认值 */
  }
})();
