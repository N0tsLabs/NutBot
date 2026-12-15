/* 方案 02 · 光标
   最接近 Codex：只有文字和光标。中控台是一条秒针尺 + 一个闪烁的块状光标，
   状态变化就是光标后面那行字被重新写出来。对话页把气泡和边框全部拿掉。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '光标' };

  function fit(cv) {
    var r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    return { w: w, h: h, dpr: dpr };
  }
  function colors() {
    var cs = getComputedStyle(document.documentElement);
    return { fg: cs.getPropertyValue('--fg').trim(), dim: cs.getPropertyValue('--dim').trim(), faint: cs.getPropertyValue('--faint').trim(), accent: cs.getPropertyValue('--accent').trim(), line: cs.getPropertyValue('--line-2').trim() };
  }

  /* 秒针尺：60 个刻度，一个游标走在当前秒上 */
  function ruler(cv, opts) {
    var g = fit(cv), c = colors(), ctx = cv.getContext('2d'), live = !!opts.live;
    function draw(now) {
      var t = now / 1000, w = g.w, h = g.h, base = h - 1;
      ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = c.line; ctx.fillRect(0, base, w, 1);
      var n = opts.ticks || 60, pad = opts.pad == null ? 0 : opts.pad;
      for (var i = 0; i <= n; i++) {
        var x = pad + (w - pad * 2) * (i / n);
        var major = i % 5 === 0;
        ctx.fillStyle = major ? c.dim : c.faint;
        ctx.globalAlpha = major ? .9 : .5;
        ctx.fillRect(Math.round(x), base - (major ? (opts.major || 9) : (opts.minor || 5)), 1, major ? (opts.major || 9) : (opts.minor || 5));
      }
      // 游标：当前秒
      var sec = (t % 60) / 60;
      var cx = pad + (w - pad * 2) * sec;
      ctx.globalAlpha = 1; ctx.fillStyle = c.accent;
      ctx.fillRect(Math.round(cx) - 1, base - (opts.major || 9) - 4, 2, (opts.major || 9) + 4);
      if (live) {
        // 正在说话/聆听时，游标两侧带一小段声纹
        var amp = opts.level(t, 1.3) * (opts.amp || 10);
        ctx.fillStyle = c.fg;
        for (var k = -18; k <= 18; k++) {
          var a = amp * Math.exp(-(k * k) / 90);
          ctx.globalAlpha = .8;
          ctx.fillRect(Math.round(cx + k * 3), base - 2 - a, 2, Math.max(1, a));
        }
        ctx.globalAlpha = 1;
      }
    }
    return { draw: draw, resize: function () { g = fit(cv); }, setLive: function (v) { live = !!v; } };
  }

  function cursorEl() { var i = document.createElement('i'); i.className = 'cur'; return i; }

  ORN.chat = {
    mount: function (ctx) {
      var wrap = document.createElement('div');
      wrap.className = 'cur-status';
      wrap.innerHTML = '<span class="cur-word mono"></span>';
      var cv = document.createElement('canvas');
      wrap.appendChild(cv);
      ctx.status.appendChild(wrap);
      var word = wrap.querySelector('.cur-word');
      var p = ruler(cv, { ticks: 60, major: 8, minor: 4 });
      var raf = 0, last = 0, st = 'idle';
      function loop(now) { raf = requestAnimationFrame(loop); if (now - last < 40) return; last = now; p.draw(now); }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', p.resize);
      var h2 = document.querySelector('.empty h2');
      if (h2 && !h2.querySelector('.cur')) h2.appendChild(cursorEl());
      return {
        set: function (s) {
          st = s;
          ctx.decode(word, s === 'think' ? '思考中' : s === 'speak' ? '正在回答' : '待命', 300);
        },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize); }
      };
    }
  };

  ORN.deck = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML = '<div class="cur-time mono"></div><div class="cur-state"><span class="cur-word"></span><i class="cur"></i></div><canvas class="cur-ruler"></canvas>';
      var timeEl = host.querySelector('.cur-time'), word = host.querySelector('.cur-word');
      var cv = host.querySelector('.cur-ruler');
      var p = ruler(cv, { ticks: 60, major: 16, minor: 8, pad: 40, level: ctx.level, live: false, amp: 18 });
      var raf = 0, last = 0, cur = '', st = 'idle';
      function loop(now) {
        raf = requestAnimationFrame(loop);
        if (now - last < 33) return; last = now;
        p.setLive(st === 'listen' || st === 'speak');
        p.draw(now);
        var c = ctx.clock();
        if (timeEl.textContent !== c.hm) timeEl.textContent = c.hm;
      }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', p.resize);
      return {
        set: function (s) {
          st = s;
          var w = ctx.text[s][0];
          if (w !== cur) { cur = w; ctx.decode(word, w, 380); }
          host.classList.toggle('ask', s === 'approve');
        },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize); }
      };
    }
  };
})();
