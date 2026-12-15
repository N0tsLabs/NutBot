/* ==========================================================================
   中控台方案 · 演示数据与状态机（选方案阶段用假数据，不连真实接口）
   状态：idle 待命 / listen 聆听 / think 思考 / speak 说话 / work 执行 / approve 待确认
   快捷键：1-6 切状态 · M 挂机模式 · T 强调色 · A 允许 / D 拒绝 · H 隐藏控制条
   ========================================================================== */
(function () {
  'use strict';

  var listeners = [];
  var STATES = [
    { id: 'idle', label: '待命' },
    { id: 'listen', label: '聆听' },
    { id: 'think', label: '思考' },
    { id: 'speak', label: '说话' },
    { id: 'work', label: '执行' },
    { id: 'approve', label: '待确认' }
  ];
  var ACCENTS = ['mono', 'cyan', 'amber'];

  var D = {
    state: 'idle',
    ambient: false,
    accent: 'mono',
    auto: true,
    approved: null,
    STATES: STATES,

    data: {
      tasks: [
        { id: 't1', title: '整理下载目录', device: 'N0ts-laptop', progress: 0.62, eta: '约 1 分钟' },
        { id: 't2', title: '把相册同步到 NAS', device: 'ONEPLUS', progress: 0.18, eta: '约 6 分钟' }
      ],
      approval: {
        id: 'a1',
        title: '删除 12 个临时文件',
        detail: 'run · Remove-Item $env:TEMP\\*.tmp',
        device: 'N0ts-laptop',
        risk: '中'
      },
      devices: [
        { name: 'N0ts-laptop', kind: '电脑', online: true },
        { name: 'ONEPLUS A5010', kind: '手机', online: true },
        { name: 'Mac mini', kind: '电脑', online: false }
      ],
      events: [
        { t: '19:12', text: '完成「周报草稿」' },
        { t: '19:05', text: '同步了 3 条记忆' },
        { t: '18:40', text: '早晨简报已发送' }
      ],
      model: 'deepseek-v4-flash',
      quota: 0.62,
      say: '已经整理好了，删掉了 12 个临时文件，下载目录现在只剩 8 个文件。'
    },

    on: function (fn) {
      listeners.push(fn);
      fn(D);
      return function () {
        var i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },

    set: function (state) {
      if (state === D.state) return;
      D.state = state;
      D.approved = null;
      emit();
    },

    setAmbient: function (on) {
      D.ambient = !!on;
      document.body.classList.toggle('ambient', D.ambient);
      emit();
    },

    cycleAccent: function () {
      D.accent = ACCENTS[(ACCENTS.indexOf(D.accent) + 1) % ACCENTS.length];
      document.documentElement.dataset.accent = D.accent;
      emit();
    },

    decide: function (yes) {
      D.approved = yes ? 'yes' : 'no';
      emit();
      setTimeout(function () { D.set('idle'); }, 1400);
    }
  };

  function emit() {
    for (var i = 0; i < listeners.length; i++) listeners[i](D);
  }

  /* ---------------- 文本解码动效：状态切换时用 ---------------- */
  var GLYPHS = '▚▞░▒▓/\\|<>—·=+';
  D.decode = function (el, text, opts) {
    if (!el) return;
    opts = opts || {};
    var dur = opts.dur || 460;
    var chars = Array.from(String(text));
    var start = performance.now();
    if (el.__decodeRaf) cancelAnimationFrame(el.__decodeRaf);
    if (opts.instant) { el.textContent = text; return; }
    (function step(now) {
      var p = Math.min(1, (now - start) / dur);
      var head = Math.floor(p * chars.length);
      var out = '';
      for (var i = 0; i < chars.length; i++) {
        var c = chars[i];
        if (c === ' ' || i < head) { out += c; continue; }
        if (i < head + 3) out += GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
      }
      el.textContent = out;
      if (p < 1) el.__decodeRaf = requestAnimationFrame(step);
      else el.textContent = text;
    })(start);
  };

  /* ---------------- 时间 ---------------- */
  var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var booted = Date.now();
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  D.clock = function () {
    var d = new Date();
    return {
      hm: pad(d.getHours()) + ':' + pad(d.getMinutes()),
      hms: pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()),
      ss: pad(d.getSeconds()),
      date: (d.getMonth() + 1) + '月' + d.getDate() + '日',
      week: WEEK[d.getDay()],
      uptime: (function () {
        var s = Math.floor((Date.now() - booted) / 1000);
        return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
      })()
    };
  };

  /* ---------------- 模拟音频电平（聆听 / 说话用） ---------------- */
  D.level = function (t, seed) {
    // t 秒；返回 0..1 的平滑随机包络
    var a = Math.sin(t * 3.1 + seed) * 0.5 + 0.5;
    var b = Math.sin(t * 7.7 + seed * 1.7) * 0.5 + 0.5;
    var c = Math.sin(t * 1.3 + seed * 0.6) * 0.5 + 0.5;
    return Math.max(0, Math.min(1, a * 0.55 + b * 0.25 + c * 0.2));
  };

  /* ---------------- 预览控制条 ---------------- */
  var wakeTimer = null;
  function wake() {
    document.body.classList.add('ui-awake');
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(function () {
      document.body.classList.remove('ui-awake');
    }, 3500);
  }

  function buildCtl() {
    var bar = document.createElement('div');
    bar.className = 'deck-ctl';
    STATES.forEach(function (s, i) {
      var b = document.createElement('button');
      b.dataset.state = s.id;
      b.innerHTML = '<kbd>' + (i + 1) + '</kbd>' + s.label;
      b.onclick = function () { D.auto = false; syncAuto(); D.set(s.id); };
      bar.appendChild(b);
    });
    bar.appendChild(sep());
    var auto = document.createElement('button');
    auto.id = 'ctlAuto';
    auto.innerHTML = '<kbd>空格</kbd>自动演示';
    auto.onclick = function () { D.auto = !D.auto; syncAuto(); };
    bar.appendChild(auto);
    var amb = document.createElement('button');
    amb.id = 'ctlAmbient';
    amb.innerHTML = '<kbd>M</kbd>挂机';
    amb.onclick = function () { D.setAmbient(!D.ambient); };
    bar.appendChild(amb);
    var acc = document.createElement('button');
    acc.id = 'ctlAccent';
    acc.innerHTML = '<kbd>T</kbd>强调色';
    acc.onclick = function () { D.cycleAccent(); };
    bar.appendChild(acc);
    bar.appendChild(sep());
    var hide = document.createElement('button');
    hide.innerHTML = '<kbd>H</kbd>隐藏';
    hide.onclick = function () { document.body.classList.add('ctl-off'); };
    bar.appendChild(hide);
    document.body.appendChild(bar);
  }
  function sep() {
    var s = document.createElement('span');
    s.className = 'sep';
    return s;
  }
  function syncAuto() {
    var el = document.getElementById('ctlAuto');
    if (el) el.classList.toggle('on', D.auto);
  }

  function syncCtl() {
    var btns = document.querySelectorAll('.deck-ctl button[data-state]');
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('on', btns[i].dataset.state === D.state);
    var amb = document.getElementById('ctlAmbient');
    if (amb) amb.classList.toggle('on', D.ambient);
    syncAuto();
  }

  /* 自动演示：按真实使用顺序循环 */
  var ORDER = ['idle', 'listen', 'think', 'speak', 'work', 'approve', 'idle'];
  var autoTimer = null;
  function scheduleAuto() {
    clearTimeout(autoTimer);
    if (!D.auto) return;
    var i = ORDER.indexOf(D.state);
    var next = ORDER[(i + 1) % ORDER.length];
    autoTimer = setTimeout(function () {
      if (!D.auto) return;
      D.set(next);
      scheduleAuto();
    }, next === 'idle' ? 7000 : 5200);
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (new URLSearchParams(location.search).get('clean') === '1') {
      document.body.classList.add('ctl-off');
      D.auto = false;
    }
    buildCtl();
    D.on(syncCtl);
    syncCtl();
    scheduleAuto();

    window.addEventListener('mousemove', wake);
    window.addEventListener('mousedown', wake);
    window.addEventListener('keydown', function (e) {
      wake();
      var k = e.key.toLowerCase();
      if (k >= '1' && k <= '6') { D.auto = false; syncAuto(); D.set(STATES[Number(k) - 1].id); }
      else if (k === 'm') D.setAmbient(!D.ambient);
      else if (k === 't') D.cycleAccent();
      else if (k === 'h') document.body.classList.toggle('ctl-off');
      else if (k === ' ') { e.preventDefault(); D.auto = !D.auto; syncAuto(); scheduleAuto(); }
      else if (k === 'a' && D.state === 'approve') D.decide(true);
      else if (k === 'd' && D.state === 'approve') D.decide(false);
    });

    // 真实副屏行为：45 秒无操作自动进入挂机模式
    var idleTimer = null;
    function resetIdle() {
      clearTimeout(idleTimer);
      if (D.ambient) D.setAmbient(false);
      idleTimer = setTimeout(function () { D.setAmbient(true); }, 45000);
    }
    window.addEventListener('mousemove', resetIdle);
    window.addEventListener('keydown', resetIdle);
    resetIdle();
  });

  window.DECK = D;
})();
