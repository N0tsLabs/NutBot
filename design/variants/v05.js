/* 方案 05 · 声纹
   一条由细竖线组成的声纹带就是「它现在在干什么」：平的时候是待命，
   灵敏起伏是聆听，缓慢平移是思考，跟着说话节奏跳是回答，被压成一条实线是执行。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '声纹' };

  function fit(cv) {
    var r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    return { w: w, h: h, dpr: dpr };
  }
  function colors() {
    var cs = getComputedStyle(document.documentElement);
    return { fg: cs.getPropertyValue('--fg').trim(), dim: cs.getPropertyValue('--dim').trim(), faint: cs.getPropertyValue('--faint').trim(), ghost: cs.getPropertyValue('--ghost').trim(), accent: cs.getPropertyValue('--accent').trim() };
  }
  function gauss(x, c, w) { var d = (x - c) / w; return Math.exp(-d * d); }

  function wave(cv, o) {
    var g = fit(cv), ctx = cv.getContext('2d'), c = colors(), st = 'idle', start = performance.now();
    function draw(now) {
      var t = now / 1000, w = g.w, h = g.h, cy = h * (o.cy || .5);
      ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      var x0 = w * (o.from == null ? .06 : o.from), x1 = w * (o.to == null ? .94 : o.to);
      var mid = (x0 + x1) / 2, span = (x1 - x0) / 2;
      var step = o.step || 6, bw = o.bar || 2;
      var amp = 0, mode = 'level', color = c.fg, alpha = .9, fill = 0;
      if (st === 'idle') amp = (o.amp || 30) * .14;
      else if (st === 'listen') { amp = (o.amp || 30) * .9; }
      else if (st === 'think') { amp = (o.amp || 30) * .35; mode = 'travel'; }
      else if (st === 'speak') { amp = (o.amp || 30) * .7; mode = 'speak'; }
      else if (st === 'work') { mode = 'flat'; fill = o.progress(); }
      else if (st === 'approve') { amp = (o.amp || 30) * .2; color = c.accent; alpha = .55 + .45 * Math.sin((now - start) / 1000 * 4.2); }

      if (mode === 'flat') {
        ctx.fillStyle = c.ghost; ctx.fillRect(x0, cy - 1, x1 - x0, 2);
        ctx.fillStyle = c.fg; ctx.fillRect(x0, cy - 1, (x1 - x0) * fill, 2);
        return;
      }
      ctx.fillStyle = color;
      for (var x = x0; x <= x1; x += step) {
        var env = gauss(x, mid, span * .55);
        var v;
        if (mode === 'level') v = o.level(t, x * .05);
        else if (mode === 'travel') v = .5 + .5 * Math.sin(x * .02 - t * 2.2);
        else v = o.level(t, x * .07) * (Math.sin(t * 6.3 + x * .05) > -.25 ? 1 : .15);
        var hh = Math.max(1, v * amp * env);
        ctx.globalAlpha = alpha * (.35 + .65 * env);
        ctx.fillRect(Math.round(x), cy - hh, bw, hh * 2);
      }
      ctx.globalAlpha = 1;
    }
    return { set: function (s) { if (s !== st) start = performance.now(); st = s; }, draw: draw, resize: function () { g = fit(cv); } };
  }

  ORN.chat = {
    mount: function (ctx) {
      var cv = document.createElement('canvas');
      cv.className = 'wv-strip';
      var wrap = document.querySelector('.composer-wrap');
      if (wrap) wrap.insertBefore(cv, wrap.firstChild);
      else ctx.status.appendChild(cv);
      var p = wave(cv, { amp: 16, step: 5, bar: 2, from: .02, to: .98, level: ctx.level, progress: function () { return .62; } });
      var raf = 0, last = 0;
      function loop(now) { raf = requestAnimationFrame(loop); if (now - last < 40) return; last = now; p.draw(now); }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', p.resize);
      return {
        set: function (s) { p.set(s); },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize); if (cv.parentNode) cv.parentNode.removeChild(cv); }
      };
    }
  };

  ORN.deck = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML = '<canvas class="wv-canvas"></canvas><div class="wv-time mono"></div><div class="wv-state"></div>';
      var cv = host.querySelector('.wv-canvas'), timeEl = host.querySelector('.wv-time'), stateEl = host.querySelector('.wv-state');
      var p = wave(cv, {
        amp: 90, step: 8, bar: 2, from: .1, to: .9, cy: .5, level: ctx.level,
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
      return {
        set: function (s) {
          p.set(s);
          var w = ctx.text[s][0];
          if (w !== cur) { cur = w; ctx.decode(stateEl, w, 380); }
          host.classList.toggle('ask', s === 'approve');
        },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize); }
      };
    }
  };
})();
