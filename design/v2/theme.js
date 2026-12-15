/* 主题与强调色：全站共用，存在 localStorage，改 html[data-theme] / [data-accent] */
(function () {
  'use strict';
  var KEY = 'n0ts.theme', KEY2 = 'n0ts.accent';
  var root = document.documentElement;

  function get() { return root.dataset.theme || 'dark'; }
  function getAccent() { return root.dataset.accent || 'mono'; }

  function set(theme) {
    root.dataset.theme = theme;
    try { localStorage.setItem(KEY, theme); } catch (e) { /* 隐私模式 */ }
    sync();
  }
  function setAccent(accent) {
    root.dataset.accent = accent;
    try { localStorage.setItem(KEY2, accent); } catch (e) { /* 隐私模式 */ }
    sync();
  }
  function toggle() { set(get() === 'dark' ? 'light' : 'dark'); }

  function sync() {
    document.querySelectorAll('[data-theme-btn]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.themeBtn === get()));
    });
    document.querySelectorAll('[data-accent-btn]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.accentBtn === getAccent()));
    });
    var label = document.getElementById('theme-label');
    if (label) label.textContent = get() === 'dark' ? '深色' : '浅色';
  }

  try {
    var t = localStorage.getItem(KEY), a = localStorage.getItem(KEY2);
    if (t) root.dataset.theme = t;
    if (a) root.dataset.accent = a;
  } catch (e) { /* 忽略 */ }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-theme-btn],[data-accent-btn]');
    if (!b) return;
    if (b.dataset.themeBtn) set(b.dataset.themeBtn);
    else setAccent(b.dataset.accentBtn);
  });

  document.addEventListener('DOMContentLoaded', sync);
  window.Theme = { get: get, set: set, toggle: toggle, getAccent: getAccent, setAccent: setAccent };
})();
