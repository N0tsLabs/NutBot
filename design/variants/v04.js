/* 方案 04 · 点阵
   点是唯一的像素：语音球、刻度环、进度、扫描线全部落在同一个点阵里。
   中控台是一张「值班台」：左边一列是在办的事，右边是坚果自己。
   小球不是仪表盘 —— 它是「坚果」这张卡上的一部分，它在干什么，和别的任务一样要盯。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '点阵' };

  /* 这一版自己多一个「浏览」状态：AI 打开浏览器一步一步搜，最后汇报。
     声明在这里，演示框架才会多给一个按钮和快捷键；别的版本不受影响。 */
  ORN.states = [{ id: 'browse', label: '浏览' }];
  ORN.text = { browse: ['正在搜索', '正在打开浏览器搜索「坚果助手 评测」'] };
  ORN.order = ['idle', 'listen', 'think', 'browse', 'speak', 'work', 'approve', 'idle'];
  ORN.dwell = { browse: 9500 };

  var EDGES = [12, 24, 60, 172, 256], SIZES = [1, 1, 2, 3], ALPHAS = [.2, .42, .72, 1];

  function gauss(x, c, w) { var d = (x - c) / w; return Math.exp(-d * d); }

  function DotField(cv, o) {
    var P = o.pitch || 4, fps = o.fps || 30;
    var ctx = cv.getContext('2d');
    var lo = document.createElement('canvas'), lctx = lo.getContext('2d', { willReadFrequently: true });
    var la = document.createElement('canvas'), actx = la.getContext('2d', { willReadFrequently: true });
    var W = 0, H = 0, dpr = 1, last = 0, raf = 0, fg = '#ededed', accent = '#f4f4f4', bg = '#0b0b0c';

    function theme() {
      var cs = getComputedStyle(document.documentElement);
      fg = cs.getPropertyValue('--fg').trim() || fg;
      accent = cs.getPropertyValue('--accent').trim() || accent;
      bg = cs.getPropertyValue('--bg').trim() || bg;
    }
    function size() {
      var r = cv.getBoundingClientRect();
      var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
      dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      W = Math.max(1, Math.floor(w / P)); H = Math.max(1, Math.floor(h / P));
      lo.width = la.width = W; lo.height = la.height = H;
    }
    function dots(data, color) {
      var n = W * H;
      ctx.fillStyle = color;
      for (var b = 0; b < 4; b++) {
        var lo2 = EDGES[b], hi2 = EDGES[b + 1], s = SIZES[b], off = (P - s) / 2;
        ctx.globalAlpha = ALPHAS[b];
        ctx.beginPath();
        for (var i = 0, p = 0; i < n; i++, p += 4) {
          var v = data[p + 3];
          if (v >= lo2 && v < hi2) ctx.rect((i % W) * P + off, ((i / W) | 0) * P + off, s, s);
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    var L = {
      get W() { return W; }, get H() { return H; }, lo: lctx, la: actx,
      clear: function () {
        lctx.clearRect(0, 0, W, H); actx.clearRect(0, 0, W, H);
        lctx.fillStyle = actx.fillStyle = '#fff';
        lctx.textAlign = actx.textAlign = 'center';
        lctx.textBaseline = actx.textBaseline = 'middle';
      },
      text: function (str, x, y, px, opt) {
        opt = opt || {};
        var c = opt.layer === 'la' ? actx : lctx;
        c.save();
        c.globalAlpha = opt.alpha == null ? 1 : opt.alpha;
        c.font = (opt.weight || 600) + ' ' + Math.max(6, Math.round(px)) + 'px ' + (opt.sans ? '"Microsoft YaHei UI","PingFang SC",sans-serif' : '"Cascadia Mono",Consolas,monospace');
        c.fillText(str, x, y);
        c.restore();
      },
      field: function (t, amp, base) {
        amp = amp == null ? 10 : amp; base = base == null ? 26 : base;
        for (var y = 0; y < H; y++) {
          var row = Math.sin(y * .07 - t * .4);
          for (var x = 0; x < W; x++) {
            var v = base + amp * Math.sin(x * .045 + t * .6) * row;
            if (v > 8) { lctx.globalAlpha = Math.min(1, v / 255); lctx.fillRect(x, y, 1, 1); }
          }
        }
        lctx.globalAlpha = 1;
      },
      /* 球外的光晕：离中心越近点越亮，一圈圈退到背景的亮度 */
      aura: function (cx, cy, r0, r1, amp, opt) {
        opt = opt || {};
        var c = opt.layer === 'la' ? actx : lctx;
        for (var y = 0; y < H; y++) {
          for (var x = 0; x < W; x++) {
            var dx = x - cx, dy = y - cy, d = Math.sqrt(dx * dx + dy * dy);
            var v = amp * Math.max(0, 1 - (d - r0) / (r1 - r0));
            if (v > 8) { c.globalAlpha = Math.min(1, v / 255); c.fillRect(x, y, 1, 1); }
          }
        }
        c.globalAlpha = 1;
      },
      scan: function (t, alpha) {
        var sx = ((t * .42) % 1.25 - .12) * W;
        for (var x = Math.max(0, Math.floor(sx - 8)); x < Math.min(W, sx + 8); x++) {
          lctx.globalAlpha = (alpha == null ? .5 : alpha) * gauss(x, sx, 3.2);
          lctx.fillRect(x, 0, 1, H);
        }
        lctx.globalAlpha = 1;
      },
      wave: function (t, levelFn, opt) {
        opt = opt || {};
        var x0 = Math.floor(W * (opt.from == null ? .2 : opt.from)), x1 = Math.floor(W * (opt.to == null ? .8 : opt.to));
        var mid = Math.round(H * (opt.mid == null ? .5 : opt.mid)), peak = H * (opt.peak == null ? .3 : opt.peak);
        for (var x = x0; x < x1; x += (opt.gap || 2)) {
          var env = gauss(x, (x0 + x1) / 2, (x1 - x0) * .28);
          var a = Math.max(1, levelFn(t, x * .09) * env * peak);
          lctx.globalAlpha = .95;
          lctx.fillRect(x, Math.round(mid - a), 1, Math.round(a * 2));
        }
        lctx.globalAlpha = 1;
      },
      progress: function (p, opt) {
        opt = opt || {};
        var x0 = Math.floor(W * (opt.from == null ? .2 : opt.from)), x1 = Math.floor(W * (opt.to == null ? .8 : opt.to));
        var y = Math.floor(H * (opt.mid == null ? .5 : opt.mid));
        lctx.globalAlpha = .22; lctx.fillRect(x0, y, x1 - x0, 3);
        lctx.globalAlpha = 1; lctx.fillRect(x0, y, Math.round((x1 - x0) * Math.max(0, Math.min(1, p))), 3);
      }
    };
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      if (now - last < 1000 / fps - 2) return;
      last = now;
      o.draw(L, now / 1000);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!o.transparent) { ctx.fillStyle = bg; ctx.fillRect(0, 0, cv.width / dpr, cv.height / dpr); }
      dots(lctx.getImageData(0, 0, W, H).data, fg);
      dots(actx.getImageData(0, 0, W, H).data, accent);
    }
    window.addEventListener('resize', size);
    /* 容器自己变尺寸时也要重算（比如卡片展开把画面挤矮） */
    var ro = window.ResizeObserver ? new ResizeObserver(size) : null;
    if (ro) ro.observe(cv);
    new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] });
    theme(); size(); raf = requestAnimationFrame(frame);
    return { L: L, stop: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', size); if (ro) ro.disconnect(); } };
  }

  /* ---------- 对话页：一条点阵带 + 空状态点阵场 ---------- */
  ORN.chat = {
    mount: function (ctx) {
      var strip = document.createElement('canvas');
      strip.className = 'mx-strip';
      ctx.status.appendChild(strip);
      var st = 'idle', start = performance.now();
      var f1 = DotField(strip, {
        pitch: 4, fps: 24,
        draw: function (L, t) {
          L.clear();
          L.field(t, st === 'idle' ? 16 : 10, 32);
          if (st === 'think') L.scan(t, .55);
          if (st === 'speak') L.wave(t, ctx.level, { from: .3, to: .7, mid: .5, peak: .42, gap: 2 });
        }
      });
      var f2 = null;
      if (ctx.hero) {
        f2 = DotField(ctx.hero, {
          pitch: 4, fps: 24,
          draw: function (L, t) {
            L.clear();
            L.field(t, 14, 30);
            L.text('·', L.W / 2, L.H / 2, L.H * .5, { alpha: .9 });
          }
        });
      }
      return {
        set: function (s) { if (s !== st) start = performance.now(); st = s; },
        destroy: function () { f1.stop(); if (f2) f2.stop(); }
      };
    }
  };

  /* ---------- 中控台：点阵值班台 ---------- */

  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }

  /* 「浏览」这条链路：一步一步打开浏览器去搜索，最后把结果汇报成一张卡 */
  var BROWSE = {
    query: '坚果助手 评测',
    steps: [
      { tool: 'browser.open',  label: '打开页面',    args: 'bing.com',      ms: 420 },
      { tool: 'browser.type',  label: '输入关键词',  args: '坚果助手 评测',  ms: 310 },
      { tool: 'browser.click', label: '点搜索',      args: 'button#search', ms: 180 },
      { tool: 'browser.read',  label: '读取结果',    args: '5 条结果',      ms: 640 },
      { tool: 'browser.click', label: '打开第 2 条', args: 'result · 2',    ms: 260 },
      { tool: 'extract',       label: '提炼要点',    args: '3 条',          ms: 520 }
    ],
    report: {
      title: '找到 3 条相关信息',
      body: '最相关的是《坚果助手 v4 发布》，12 月 10 日上线，新增点阵中控台与多设备同步。',
      points: ['发布于 12 月 10 日', '新增点阵中控台', '支持多设备同步'],
      meta: '6 步 · 2.3s · bing.com'
    }
  };
  var STEP_MS = 720;   /* 演示里每一步的时长，不是真实耗时 */

  /* 点阵浏览器画面：把「AI 正在网页上做什么」画成线框。
     step 是正在跑的那一步，prog 是这一步里的进度；跑完后 step = 步数。 */
  function drawPage(L, t, step, prog) {
    var W = L.W, H = L.H, c = L.lo;
    var chrome = 6, px = 4, py = chrome + 3, i, k, u, q;

    /* 浏览器外壳：三个小点 + 地址栏 */
    c.globalAlpha = .4;
    for (i = 0; i < 3; i++) c.fillRect(2 + i * 3, 2, 1, 1);
    var ax0 = 12, ax1 = W - 3;
    c.globalAlpha = .2;
    c.fillRect(ax0, 1, ax1 - ax0, 1); c.fillRect(ax0, 4, ax1 - ax0, 1);
    c.fillRect(ax0, 1, 1, 4); c.fillRect(ax1, 1, 1, 4);
    c.globalAlpha = .5;
    var ulen = Math.round((ax1 - ax0 - 4) * (step > 0 ? 1 : prog));
    for (u = 0; u < ulen; u += 2) c.fillRect(ax0 + 2 + u, 2, 1, 1);
    c.globalAlpha = .14;
    c.fillRect(0, chrome, W, 1);

    /* 加载条：打开页面、点搜索这两步会有 */
    if (step === 0 || step === 2) {
      c.globalAlpha = .12; c.fillRect(px, py, W - px * 2, 1);
      c.globalAlpha = .7;
      var seg = Math.max(2, Math.round((W - px * 2) * .18));
      c.fillRect(px + Math.round((W - px * 2 - seg) * prog), py, seg, 1);
    }

    /* 搜索框：第 2 步出现，关键词随输入长出来；第 3 步点下去时边框亮一下 */
    if (step >= 1) {
      var bx0 = 8, bx1 = W - 8, by0 = py + 3, by1 = by0 + 5;
      c.globalAlpha = .3 + (step === 2 ? .5 * Math.sin(prog * Math.PI) : 0);
      c.fillRect(bx0, by0, bx1 - bx0, 1); c.fillRect(bx0, by1, bx1 - bx0, 1);
      c.fillRect(bx0, by0, 1, by1 - by0 + 1); c.fillRect(bx1, by0, 1, by1 - by0 + 1);
      var tlen = Math.round((bx1 - bx0 - 6) * .62 * (step > 1 ? 1 : prog));
      c.globalAlpha = .75;
      for (q = 0; q < tlen; q += 2) c.fillRect(bx0 + 3 + q, by0 + 2, 1, 1);
      if (step === 1 && Math.floor(t * 3) % 2 === 0) { c.globalAlpha = .9; c.fillRect(bx0 + 4 + tlen, by0 + 1, 1, 3); }
    }

    /* 结果条：第 4 步一条条出来，第 5 步选中其中一条 */
    if (step >= 3) {
      var ry0 = py + 11, rowH = 7;
      for (k = 0; k < 4; k++) {
        var y = ry0 + k * rowH;
        if (y + 5 > H) break;
        var shown = step > 3 ? 1 : Math.max(0, Math.min(1, prog * 4 - k));
        if (shown <= 0) continue;
        var pick = step >= 4 && k === 1;
        c.globalAlpha = (pick ? 1 : .62) * shown;
        c.fillRect(px + 2, y, Math.round((W - px * 2 - 4) * (pick ? .62 : .5)), 1);
        c.globalAlpha = (pick ? .5 : .26) * shown;
        c.fillRect(px + 2, y + 2, Math.round((W - px * 2 - 4) * .86), 1);
        c.fillRect(px + 2, y + 4, Math.round((W - px * 2 - 4) * .58), 1);
        if (pick) { c.globalAlpha = .95; c.fillRect(px - 1, y - 1, 1, 7); }
      }
    }
    c.globalAlpha = 1;
  }

  /* 点阵进度条：不是一条实线，是一排小方点，填到哪算哪 */
  function barHTML(p, n) {
    n = n || 26;
    var on = Math.round(Math.max(0, Math.min(1, p)) * n), h = '<span class="mx-bar">';
    for (var i = 0; i < n; i++) h += '<i class="' + (i < on ? 'on' : '') + '"></i>';
    return h + '</span>';
  }

  /* 「在办」：需要盯的事。紧急的排前面 */
  function monitorList(ctx, st, run) {
    var d = ctx.data, out = [];
    if (st === 'approve') {
      out.push({ k: 'approval', tag: '待确认', title: d.approval.title,
        meta: '风险 ' + d.approval.risk + ' · ' + d.approval.device,
        cmd: d.approval.detail.replace(/^run · /, ''), pulse: true, act: true });
    }
    if (st === 'browse') {
      var i = run ? Math.min(run.step, BROWSE.steps.length - 1) : 0, s = BROWSE.steps[i];
      out.push({ k: 'live', tag: '正在浏览', title: '搜索「' + BROWSE.query + '」',
        meta: '/' + s.tool + ' ' + s.label + ' · ' + Math.min((run ? run.step : 0) + 1, BROWSE.steps.length) + '/' + BROWSE.steps.length,
        bar: run ? (run.step + (run.done ? 1 : 0)) / BROWSE.steps.length : 0 });
    }
    d.tasks.forEach(function (t) {
      out.push({ k: 'task', tag: st === 'work' ? '执行中' : '任务', title: t.title,
        meta: t.device + ' · ' + t.eta, bar: t.progress });
    });
    (d.automations || []).forEach(function (a) {
      out.push({ k: 'auto', tag: '自动化', title: a.cron + ' ' + a.title, meta: '下次 ' + a.next });
    });
    return out;
  }

  function itemHTML(it) {
    var h = '<div class="mx-item k-' + it.k + (it.pulse ? ' pulse' : '') + '">' +
      '<div class="mx-item-top"><span class="mx-item-tag">' + esc(it.tag) + '</span>' +
      '<span class="mx-item-title">' + esc(it.title) + '</span></div>';
    if (it.cmd) h += '<code class="mx-item-cmd">' + esc(it.cmd) + '</code>';
    if (it.bar != null) h += barHTML(it.bar);
    h += '<div class="mx-item-foot"><span class="mx-item-meta">' + esc(it.meta) + '</span>';
    if (it.act) h += '<span class="mx-item-acts"><button type="button" data-act="yes">允许</button>' +
      '<button type="button" data-act="no">拒绝</button></span>';
    return h + '</div></div>';
  }

  var ORN_DECK = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML = '<canvas class="mx-canvas"></canvas>';
      var cv = host.querySelector('.mx-canvas');
      var st = 'idle', t0 = performance.now() / 1000, lastApproved = null;
      var run = null;          /* 当前这次浏览：{ step, t0, done } */

      /* ---- 顶栏：品牌 ｜ 在办几件 ｜ 时间（小读数，不抢主题） ---- */
      var top = document.querySelector('.deck-top');
      var timeEl = null, dateEl = null, countEl = null, lastKey = '';
      if (top) {
        top.innerHTML = '<span class="brand"><b>坚果</b><i class="mono">/ 中控台</i></span>' +
          '<span class="mx-count mono"></span>' +
          '<span class="mx-clock mono"><b id="mxTime"></b><i id="mxDate"></i></span>';
        timeEl = top.querySelector('#mxTime');
        dateEl = top.querySelector('#mxDate');
        countEl = top.querySelector('.mx-count');
      }

      /* ---- 左栏：在办 ---- */
      var board = document.createElement('section');
      board.className = 'mx-board';
      board.innerHTML = '<header class="mx-sec-head"><span class="k">在办</span><span class="mx-sec-n mono"></span></header>' +
        '<div class="mx-items"></div>';
      document.body.appendChild(board);
      var itemsEl = board.querySelector('.mx-items');
      var secN = board.querySelector('.mx-sec-n');

      /* ---- 右栏：坚果自己 ---- */
      var panel = document.createElement('section');
      panel.className = 'mx-panel';
      panel.innerHTML =
        '<div class="mx-orb"></div>' +
        '<div class="mx-state"></div>' +
        '<div class="mx-talkzone"><div class="mx-talk"><p class="u"></p><p class="a"></p></div>' +
        '<div class="mx-hint">轻点小球说话</div></div>' +
        '<div class="mx-live"></div>';
      document.body.appendChild(panel);
      var orbBox = panel.querySelector('.mx-orb');
      var stateEl = panel.querySelector('.mx-state');
      var talkU = panel.querySelector('.mx-talk .u');
      var talkA = panel.querySelector('.mx-talk .a');
      var liveEl = panel.querySelector('.mx-live');

      /* ---- 底栏：设备/模型一行 + 刚刚发生的事 ---- */
      var foot = document.createElement('footer');
      foot.className = 'mx-foot';
      foot.innerHTML = '<span class="mx-foot-meta mono"></span><span class="mx-foot-recent"></span>';
      document.body.appendChild(foot);
      var footMeta = foot.querySelector('.mx-foot-meta');
      var footRecent = foot.querySelector('.mx-foot-recent');

      /* ---- 侧边浮出的信息卡：实时浏览器 / 汇报 ---- */
      liveEl.innerHTML =
        '<div class="mx-live-head"><i class="mx-live-dot"></i><span class="mx-live-tag mono"></span>' +
        '<span class="mx-live-title"></span><span class="mx-live-meta mono"></span></div>' +
        '<div class="mx-live-view"><canvas class="mx-view"></canvas></div>' +
        '<div class="mx-live-steps"></div><div class="mx-live-body"></div>';
      var liveTag = liveEl.querySelector('.mx-live-tag'), liveTitle = liveEl.querySelector('.mx-live-title'),
        liveMeta = liveEl.querySelector('.mx-live-meta'), liveSteps = liveEl.querySelector('.mx-live-steps'),
        liveBody = liveEl.querySelector('.mx-live-body');

      function setLive(m) {
        liveEl.classList.toggle('open', !!m);
        liveEl.classList.toggle('report', m === 'report');
        panel.classList.toggle('live', !!m);
      }

      /* 步骤流：新的解码出来，上一条从「执行中」转成「完成」 */
      function pushStep(i) {
        var s = BROWSE.steps[i];
        var row = document.createElement('div');
        row.className = 'mx-step run';
        row.innerHTML = '<i class="mx-step-dot"></i><span class="k mono">' + esc('/' + s.tool) + '</span>' +
          '<span class="t">' + esc(s.label) + '</span><span class="a">' + esc(s.args) + '</span>' +
          '<span class="m mono">' + s.ms + 'ms</span>';
        liveSteps.appendChild(row);
        while (liveSteps.children.length > 3) liveSteps.removeChild(liveSteps.firstChild);
        var prev = row.previousElementSibling;
        if (prev) prev.classList.remove('run');
        var t = row.querySelector('.t');
        if (ctx.decode) ctx.decode(t, s.label, 300);
      }

      function startBrowse() {
        run = { step: 0, t0: performance.now() / 1000, done: false };
        liveSteps.innerHTML = ''; liveBody.innerHTML = '';
        liveTag.textContent = 'LIVE';
        liveTitle.textContent = '搜索「' + BROWSE.query + '」';
        liveMeta.textContent = '步骤 1/' + BROWSE.steps.length;
        setLive('live');
        pushStep(0);
        renderList();
      }

      function showReport() {
        var r = BROWSE.report;
        liveSteps.querySelectorAll('.mx-step').forEach(function (n) { n.classList.remove('run'); });
        liveTag.textContent = 'DONE';
        liveTitle.textContent = '汇报 · 搜索「' + BROWSE.query + '」';
        liveMeta.textContent = r.meta;
        setLive('report');
        liveBody.innerHTML = '<div class="mx-report"><h4>' + esc(r.title) + '</h4><p>' + esc(r.body) + '</p>' +
          '<ul>' + r.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' +
          '<div class="mx-report-acts"><button type="button" class="mx-btn" data-act="ok">知道了</button>' +
          '<span class="mono">REPORT</span></div></div>';
        if (ctx.decode) {
          ctx.decode(liveBody.querySelector('h4'), r.title, 380);
          ctx.decode(liveBody.querySelector('p'), r.body, 560);
        }
        renderList();
      }

      /* ---- 在办列表 ---- */
      function renderList() {
        var items = monitorList(ctx, st, run);
        itemsEl.innerHTML = items.map(itemHTML).join('');
        var n = items.length;
        if (secN) secN.textContent = n + ' 项';
        if (countEl) {
          var urgent = items.filter(function (it) { return it.pulse; }).length;
          countEl.textContent = urgent ? urgent + ' 项待确认' : '在办 ' + n;
          countEl.classList.toggle('urgent', urgent > 0);
        }
      }

      /* ---- 状态字 / 对话 ---- */
      function showState() {
        var s = ctx.text[st][0];
        stateEl.classList.toggle('hot', st === 'approve');
        if (ctx.decode) ctx.decode(stateEl, s, 380); else stateEl.textContent = s;
        talkU.textContent = ctx.data.prompt;
        var line = ctx.text[st][1] || '';
        if (st === 'speak') { typeOut(talkA, ctx.data.say); }
        else { if (ctx.decode) ctx.decode(talkA, line, 380); else talkA.textContent = line; }
      }
      var typeTimer = null;
      function typeOut(node, text) {
        clearInterval(typeTimer);
        var chars = Array.from(String(text || '')), i = 0;
        node.textContent = '';
        typeTimer = setInterval(function () {
          node.textContent += chars[i++] || '';
          if (i >= chars.length) clearInterval(typeTimer);
        }, 38);
      }

      /* ---- 设备 / 模型一行 ---- */
      function renderFoot() {
        var d = ctx.data;
        var on = d.devices.filter(function (x) { return x.online; }).length;
        footMeta.textContent = on + '/' + d.devices.length + ' 设备在线 · ' + d.model + ' · 额度 ' + Math.round(d.quota * 100) + '%';
        footRecent.textContent = d.events[0].t + ' ' + d.events[0].text;
      }
      renderFoot();

      /* ---- 点阵球 ---- */
      var PTS = [];
      (function () {
        for (var lat = -81; lat <= 81; lat += 9) {
          var la = lat * Math.PI / 180, y = Math.sin(la), r = Math.cos(la);
          var n = Math.max(1, Math.round(52 * r));
          for (var k = 0; k < n; k++) {
            var th = k / n * Math.PI * 2;
            PTS.push([Math.cos(th) * r, y, Math.sin(th) * r, k / n]);
          }
        }
      })();

      var AI_CX = .731, AI_CY = .32;   /* 右栏面板中心：横向 73.1%，纵向 32% */
      var orbCx = AI_CX, orbCy = AI_CY, orbR = 100;
      /* 球的位置和大小跟着自己的占位框走：窗口比例变了也不会偏出框或被裁 */
      function measureOrb() {
        var r = orbBox.getBoundingClientRect();
        if (!r.width || !r.height) return;
        orbCx = (r.left + r.width / 2) / window.innerWidth;
        orbCy = (r.top + r.height / 2) / window.innerHeight;
        orbR = Math.min(r.width, r.height) * .30;
      }
      if (window.ResizeObserver) new ResizeObserver(measureOrb).observe(orbBox);
      window.addEventListener('resize', function () { measureOrb(); renderList(); });

      var rot = 0, lastT = null;
      var f = DotField(cv, {
        pitch: 4, fps: 30,
        draw: function (L, t) {
          L.clear();
          var W = L.W, H = L.H;
          var cx = Math.round(W * orbCx), cy = Math.round(H * orbCy);
          var amp = (st === 'listen' || st === 'speak') ? ctx.level(t, 1) : 0;
          var R = orbR / 4 * (1 + Math.sin(t * 1.1) * .014 + amp * .045);
          var pulse = st === 'approve' ? .74 + .26 * Math.sin((t - t0) * 4.2) : 1;
          var hot = st === 'approve' ? L.la : L.lo;

          if (timeEl) {
            var c = ctx.clock(), key = c.hm + c.date;
            if (key !== lastKey) { lastKey = key; timeEl.textContent = c.hm; dateEl.textContent = c.date + ' ' + c.week; }
          }

          /* 背景：几乎静止的均匀点阵 + 球外一圈光晕，让球成为唯一的主体 */
          L.field(t, 2, 17);
          L.aura(cx, cy, R * 1.5, R * 4.4, 26);
          if (st === 'think') L.scan(t, .38);

          /* 转角按帧累加：换状态时只改转速，球不会突然跳一下 */
          var speed = st === 'think' ? 2.2 : st === 'speak' ? 1.5 : st === 'listen' ? 1.4 : .55;
          rot += (lastT == null ? 0 : Math.min(.1, t - lastT)) * speed;
          lastT = t;
          var ry = rot * .5, rx = .34 + Math.sin(t * .37) * .14;
          var cry = Math.cos(ry), sry = Math.sin(ry), crx = Math.cos(rx), srx = Math.sin(rx);
          var band = st === 'think' ? Math.sin(t * 1.6) : null;
          for (var i = 0; i < PTS.length; i++) {
            var p = PTS[i];
            var x1 = p[0] * cry + p[2] * sry, z1 = -p[0] * sry + p[2] * cry;
            var y2 = p[1] * crx - z1 * srx, z2 = p[1] * srx + z1 * crx;
            var rip = (st === 'listen' || st === 'speak')
              ? Math.sin(t * 6.5 + p[1] * 9 + p[3] * 12.566) * (.03 + amp * .1)
              : Math.sin(t * 2.4 + p[1] * 7) * .02;
            var k = 1 + rip, depth = (z2 + 1) / 2;
            var edge = Math.sqrt(x1 * x1 + y2 * y2);
            var a = .1 + .7 * depth * depth + .34 * Math.pow(edge, 8);
            if (band !== null) a = Math.min(1, a + .5 * gauss(y2, band, .12));
            hot.globalAlpha = Math.min(1, a) * pulse;
            hot.fillRect(Math.round(cx + x1 * R * k), Math.round(cy + y2 * R * k), 1, 1);
          }

          /* 刻度环：60 秒一圈，当前秒最亮；执行时按进度点亮一段弧 */
          var ringR = R * 1.4, N = 120;
          var secIdx = Math.round((Number(ctx.clock().ss) || 0) / 60 * N) % N;
          var prog = st === 'work'
            ? ctx.data.tasks.reduce(function (s, q) { return s + q.progress; }, 0) / ctx.data.tasks.length
            : -1;
          for (var j = 0; j < N; j++) {
            var ang = j / N * Math.PI * 2 - Math.PI / 2;
            var d = Math.abs(j - secIdx); d = Math.min(d, N - d);
            var a2 = d === 0 ? 1 : d < 3 ? .62 : (j % 2 === 0 ? .26 : .1);
            if (prog >= 0 && j / N <= prog) a2 = Math.max(a2, .7);
            hot.globalAlpha = a2 * pulse;
            hot.fillRect(Math.round(cx + Math.cos(ang) * ringR), Math.round(cy + Math.sin(ang) * ringR), 1, 1);
          }

          /* 外层弧段：分层轨道，各自缓慢反向旋转 */
          var ARCS = [[1.15, 3, .52, .11, .24], [1.55, 2, 1.05, -.07, .15]];
          for (var s3 = 0; s3 < ARCS.length; s3++) {
            var A = ARCS[s3], rr2 = R * A[0], span = A[2];
            var base = rot * A[3] * 2 + s3 * 1.7;
            L.lo.globalAlpha = A[4] * pulse;
            for (var q2 = 0; q2 < A[1]; q2++) {
              var a0 = base + q2 * Math.PI * 2 / A[1], n2 = Math.max(2, Math.round(span * rr2));
              for (var m2 = 0; m2 < n2; m2++) {
                var an = a0 + m2 / n2 * span;
                L.lo.fillRect(Math.round(cx + Math.cos(an) * rr2), Math.round(cy + Math.sin(an) * rr2), 1, 1);
              }
            }
          }

          /* 说话/聆听：球外一圈圈外扩的涟漪 */
          if (st === 'listen' || st === 'speak') {
            for (var q = 0; q < 2; q++) {
              var ph = (t * .45 + q * .5) % 1;
              var rr = R * (1.1 + ph * .82), aa = (1 - ph) * (.28 + amp * .5);
              for (var m = 0; m < 96; m++) {
                var a3 = m / 96 * Math.PI * 2;
                L.lo.globalAlpha = aa;
                L.lo.fillRect(Math.round(cx + Math.cos(a3) * rr), Math.round(cy + Math.sin(a3) * rr), 1, 1);
              }
            }
          }
          hot.globalAlpha = 1;
        }
      });

      /* 画面本身也是一个点阵：画的是「AI 正在网页上做什么」 */
      DotField(liveEl.querySelector('.mx-view'), {
        pitch: 4, fps: 24,
        draw: function (L, t) {
          L.clear();
          if (!run) return;
          if (!run.done && t - run.t0 >= STEP_MS / 1000) {
            run.step++; run.t0 = t;
            if (run.step >= BROWSE.steps.length) { run.done = true; showReport(); return; }
            pushStep(run.step);
            liveMeta.textContent = '步骤 ' + (run.step + 1) + '/' + BROWSE.steps.length;
            renderList();
          }
          drawPage(L, t, run.done ? BROWSE.steps.length : run.step,
            run.done ? 1 : Math.min(1, (t - run.t0) / (STEP_MS / 1000)));
        }
      });

      /* 点球说话：和原来的语音小球一样，点一下进聆听，再点一下回待命 */
      cv.addEventListener('click', function (e) {
        if (!ctx.set) return;
        var r = cv.getBoundingClientRect();
        var x = e.clientX - r.left - r.width * orbCx, y = e.clientY - r.top - r.height * orbCy;
        if (Math.sqrt(x * x + y * y) > orbR * 1.25) return;
        ctx.set(st === 'listen' ? 'idle' : 'listen');
      });

      /* 卡片上的按钮 */
      document.addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('[data-act]') : null;
        if (!b) return;
        if (b.dataset.act === 'ok') { if (ctx.set) ctx.set('idle'); }
        else if (ctx.decide) ctx.decide(b.dataset.act === 'yes');
      });

      renderList();
      showState();
      requestAnimationFrame(measureOrb);

      return {
        set: function (s, approved) {
          if (s === st && approved === lastApproved) return;
          st = s; lastApproved = approved; t0 = performance.now() / 1000;
          run = null;
          setLive('');
          if (s === 'browse') startBrowse();
          renderList();
          showState();
        },
        destroy: function () { clearInterval(typeTimer); f.stop(); }
      };
    }
  };

  ORN.deck = ORN_DECK;
})();
