/* 方案 06 · 刻度
   把界面当成一台仪器：所有信息都挂在刻度上，用游标和读数说话。
   对话页左侧是一条竖直刻度尺，每条消息在尺子上有一个游标；中控台是一条横尺 + 读数。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '刻度' };

  function fit(cv) {
    var r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    return { w: w, h: h, dpr: dpr };
  }
  function colors() {
    var cs = getComputedStyle(document.documentElement);
    return { fg: cs.getPropertyValue('--fg').trim(), dim: cs.getPropertyValue('--dim').trim(), faint: cs.getPropertyValue('--faint').trim(), ghost: cs.getPropertyValue('--ghost').trim(), accent: cs.getPropertyValue('--accent').trim(), line: cs.getPropertyValue('--line-2').trim() };
  }

  /* 横向刻度尺 + 游标 */
  function hruler(cv, o) {
    var g = fit(cv), ctx = cv.getContext('2d'), c = colors(), st = 'idle', start = performance.now();
    function draw(now) {
      var t = now / 1000, w = g.w, h = g.h, base = h - 1;
      ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = c.line; ctx.fillRect(0, base, w, 1);
      var n = o.n || 60, pad = o.pad || 0, major = o.major || 5;
      for (var i = 0; i <= n; i++) {
        var x = pad + (w - pad * 2) * (i / n), big = i % major === 0;
        ctx.fillStyle = big ? c.dim : c.faint;
        ctx.globalAlpha = big ? .9 : .45;
        ctx.fillRect(Math.round(x), base - (big ? o.mh || 12 : o.sh || 6), 1, big ? o.mh || 12 : o.sh || 6);
        if (big && o.labels) {
          ctx.globalAlpha = .7; ctx.font = '10px "Cascadia Mono", Consolas, monospace';
          ctx.fillText(String(i), Math.round(x) + 3, base - (o.mh || 12) - 3);
        }
      }
      ctx.globalAlpha = 1;
      var sec = (t % 60) / 60, cx = pad + (w - pad * 2) * sec;
      var ask = st === 'approve';
      ctx.fillStyle = ask ? c.accent : c.fg;
      ctx.globalAlpha = ask ? .55 + .45 * Math.sin((now - start) / 1000 * 4.2) : 1;
      ctx.fillRect(Math.round(cx) - 1, 0, 2, h);
      // 游标上的小三角
      ctx.beginPath(); ctx.moveTo(Math.round(cx) - 4, 0); ctx.lineTo(Math.round(cx) + 4, 0); ctx.lineTo(Math.round(cx), 6); ctx.closePath(); ctx.fill();
      // 执行：尺子被填满一段
      if (st === 'work') {
        var p = o.progress();
        ctx.globalAlpha = .9; ctx.fillStyle = c.fg;
        ctx.fillRect(pad, base - 2, (w - pad * 2) * p, 2);
      }
      ctx.globalAlpha = 1;
    }
    return { set: function (s) { if (s !== st) start = performance.now(); st = s; }, draw: draw, resize: function () { g = fit(cv); } };
  }

  ORN.chat = {
    mount: function (ctx) {
      // 顶部：一条小横尺 + 读数
      var wrap = document.createElement('div');
      wrap.className = 'rl-status';
      wrap.innerHTML = '<span class="rl-read mono"></span><canvas class="rl-strip"></canvas>';
      ctx.status.appendChild(wrap);
      var read = wrap.querySelector('.rl-read'), cv = wrap.querySelector('.rl-strip');
      var p = hruler(cv, { n: 60, mh: 8, sh: 4 });
      var raf = 0, last = 0;
      function loop(now) { raf = requestAnimationFrame(loop); if (now - last < 40) return; last = now; p.draw(now); }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', p.resize);

      // 左侧竖直刻度尺 + 每条消息一个游标
      var bg = ctx.bg, bcv = document.createElement('canvas');
      bcv.className = 'rl-vert';
      bg.appendChild(bcv);
      var g = fit(bcv), bctx = bcv.getContext('2d');
      function paint() {
        var c = colors(), w = g.w, h = g.h, x = 34;
        bctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        bctx.clearRect(0, 0, w, h);
        bctx.fillStyle = c.line; bctx.fillRect(x, 0, 1, h);
        var scroll = document.getElementById('scroll');
        var top = scroll ? scroll.scrollTop : 0;
        for (var y = -(top % 20); y < h; y += 20) {
          var major = Math.round((y + top) / 20) % 5 === 0;
          bctx.fillStyle = major ? c.dim : c.faint;
          bctx.globalAlpha = major ? .8 : .4;
          bctx.fillRect(x, Math.round(y), major ? 9 : 5, 1);
        }
        bctx.globalAlpha = 1;
        var base = bcv.getBoundingClientRect();
        document.querySelectorAll('.msg').forEach(function (m) {
          var r = m.getBoundingClientRect();
          var y = r.top - base.top + r.height / 2;
          if (y < 0 || y > h) return;
          var isUser = m.classList.contains('user');
          bctx.fillStyle = isUser ? c.dim : c.fg;
          bctx.fillRect(x - 9, Math.round(y) - 1, 9, 2);
          bctx.globalAlpha = .45;
          bctx.fillRect(x + 6, Math.round(y), 10, 1);
          bctx.globalAlpha = 1;
        });
      }
      var scrollEl = document.getElementById('scroll');
      if (scrollEl) scrollEl.addEventListener('scroll', function () { requestAnimationFrame(paint); });
      var mo = new MutationObserver(function () { requestAnimationFrame(paint); });
      var col = document.getElementById('col');
      if (col) mo.observe(col, { childList: true, subtree: true });
      window.addEventListener('resize', function () { g = fit(bcv); paint(); });
      paint();

      return {
        set: function (s) {
          p.set(s);
          ctx.decode(read, s === 'think' ? '思考中' : s === 'speak' ? '正在回答' : '待命', 300);
          requestAnimationFrame(paint);
        },
        destroy: function () {
          cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize);
          mo.disconnect();
        }
      };
    }
  };

  ORN.deck = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML =
        '<div class="rl-time mono"></div>' +
        '<div class="rl-state"></div>' +
        '<div class="rl-readouts mono"></div>' +
        '<canvas class="rl-ruler"></canvas>';
      var timeEl = host.querySelector('.rl-time'), stateEl = host.querySelector('.rl-state'), ro = host.querySelector('.rl-readouts');
      var cv = host.querySelector('.rl-ruler');
      var p = hruler(cv, {
        n: 60, major: 5, mh: 18, sh: 9, pad: 0, labels: true,
        progress: function () { return ctx.data.tasks.reduce(function (s, k) { return s + k.progress; }, 0) / ctx.data.tasks.length; }
      });
      var raf = 0, last = 0, cur = '';
      function loop(now) {
        raf = requestAnimationFrame(loop);
        if (now - last < 33) return; last = now;
        p.draw(now);
        var c = ctx.clock();
        if (timeEl.textContent !== c.hm) timeEl.textContent = c.hm;
      }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', p.resize);
      function readouts(st) {
        var d = ctx.data;
        var items = [
          ['任务', st === 'work' ? d.tasks.map(function (k) { return Math.round(k.progress * 100) + '%'; }).join(' / ') : '—'],
          ['设备', d.devices.filter(function (x) { return x.online; }).length + ' / ' + d.devices.length],
          ['额度', Math.round(d.quota * 100) + '%'],
          ['模型', d.model]
        ];
        return items.map(function (it) { return '<span><i>' + it[0] + '</i>' + it[1] + '</span>'; }).join('');
      }
      return {
        set: function (s) {
          p.set(s);
          var w = ctx.text[s][0];
          if (w !== cur) { cur = w; ctx.decode(stateEl, w, 380); }
          ro.innerHTML = readouts(s);
          host.classList.toggle('ask', s === 'approve');
        },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize); }
      };
    }
  };
})();
