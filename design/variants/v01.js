/* 方案 01 · 墨线
   全部动效压在一根横线上：线不动时是待命，线起伏是聆听，线上一段光走过是思考，
   线被填满是执行，线变色并脉冲是要你拍板。对话页只用同一根线做状态条。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '墨线' };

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

  /* 画一根线：返回每帧调用 */
  function linePainter(cv, opts) {
    var g = fit(cv), c = colors(), st = 'idle', approved = null, start = performance.now();
    var ctx = cv.getContext('2d');
    function draw(now) {
      var t = now / 1000, w = g.w, h = g.h, y = h * (opts.y || 0.5);
      ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      // 底线
      ctx.strokeStyle = c.line; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(w, y + .5); ctx.stroke();

      var x0 = w * (opts.from == null ? 0 : opts.from), x1 = w * (opts.to == null ? 1 : opts.to);
      var amp = 0, seg = null, fill = 0, accentOn = false;
      if (st === 'idle') amp = 1.2 + Math.sin(t * .7) * .8;
      else if (st === 'listen') amp = 3 + opts.level(t, 1) * (opts.listenAmp || 16);
      else if (st === 'think') seg = { x: ((t * .42) % 1.25 - .12), w: .14 };
      else if (st === 'speak') amp = 2 + opts.level(t, 2.3) * (opts.speakAmp || 11) * (Math.sin(t * 6.3) > -.25 ? 1 : .15);
      else if (st === 'work') fill = opts.progress();
      else if (st === 'approve') { accentOn = true; amp = 1.5; }

      if (amp > 0) {
        ctx.strokeStyle = accentOn ? c.accent : c.fg;
        ctx.globalAlpha = accentOn ? .55 + .45 * Math.sin((now - start) / 1000 * 4.2) : .9;
        ctx.lineWidth = accentOn ? 1.5 : 1;
        ctx.beginPath();
        for (var x = x0; x <= x1; x += 2) {
          var env = Math.exp(-Math.pow((x - (x0 + x1) / 2) / ((x1 - x0) * .32), 2));
          var yy = y + Math.sin(x * .018 + t * 1.4) * amp * env;
          if (x === x0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      if (seg) {
        var sx = x0 + (x1 - x0) * seg.x, sw = (x1 - x0) * seg.w;
        var grad = ctx.createLinearGradient(sx, 0, sx + sw, 0);
        grad.addColorStop(0, 'transparent'); grad.addColorStop(.5, c.fg); grad.addColorStop(1, 'transparent');
        ctx.globalAlpha = 1; ctx.strokeStyle = grad; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(sx, y + .5); ctx.lineTo(sx + sw, y + .5); ctx.stroke();
      }
      if (fill > 0) {
        ctx.globalAlpha = 1; ctx.strokeStyle = c.fg; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x0, y + .5); ctx.lineTo(x0 + (x1 - x0) * fill, y + .5); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    return {
      set: function (s, a) { if (s !== st) start = performance.now(); st = s; approved = a; },
      draw: draw,
      resize: function () { g = fit(cv); }
    };
  }

  /* ---------- 对话页 ---------- */
  ORN.chat = {
    mount: function (ctx) {
      var cv = document.createElement('canvas');
      cv.className = 'ink-status';
      ctx.status.appendChild(cv);
      var p = linePainter(cv, { y: .5, from: .04, to: .96, listenAmp: 7, speakAmp: 6, level: ctx.level, progress: function () { return .62; } });
      var raf = 0, last = 0;
      function loop(now) {
        raf = requestAnimationFrame(loop);
        if (now - last < 33) return; last = now;
        p.draw(now);
      }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', p.resize);
      return {
        set: function (s) { p.set(s); },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize); }
      };
    }
  };

  /* ---------- 中控台 ---------- */
  ORN.deck = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML = '<canvas class="ink-canvas"></canvas><div class="ink-time mono"></div><div class="ink-state"></div>';
      var cv = host.querySelector('.ink-canvas'), timeEl = host.querySelector('.ink-time'), stateEl = host.querySelector('.ink-state');
      var p = linePainter(cv, {
        y: .52, from: .08, to: .92, listenAmp: 26, speakAmp: 18, level: ctx.level,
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
        set: function (st, approved) {
          p.set(st, approved);
          var word = ctx.text[st][0];
          if (word !== cur) { cur = word; ctx.decode(stateEl, word, 380); }
          stateEl.classList.toggle('ask', st === 'approve');
        },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize); }
      };
    }
  };
})();
