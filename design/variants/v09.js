/* 方案 09 · 流场
   一层很淡的粒子顺着流场缓慢流动，像风。状态不改变颜色，只改变流向：
   平流是待命，打旋是思考，向外散是说话，排成一线是执行，凝住不动是要你拍板。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '流场' };
  var TAU = Math.PI * 2;

  function fit(cv) {
    var r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    return { w: w, h: h, dpr: dpr };
  }
  function colors() {
    var cs = getComputedStyle(document.documentElement);
    return { fg: cs.getPropertyValue('--fg').trim(), faint: cs.getPropertyValue('--faint').trim(), accent: cs.getPropertyValue('--accent').trim() };
  }

  function flow(cv, o) {
    var g = fit(cv), ctx = cv.getContext('2d'), c = colors(), st = 'idle', start = performance.now();
    var N = o.count || 160, ps = [], i;
    for (i = 0; i < N; i++) ps.push({ x: Math.random(), y: Math.random(), s: .4 + Math.random() * .8, p: Math.random() * TAU });

    function angle(x, y, t) {
      var cx = .5, cy = o.cy || .5, dx = x - cx, dy = y - cy;
      if (st === 'think') return Math.atan2(dy, dx) + Math.PI / 2;
      if (st === 'speak') return Math.atan2(dy, dx);
      if (st === 'listen') return Math.sin(x * 9 + t * 1.3) * 1.4 + Math.sin(y * 7 - t) * 1.2;
      if (st === 'work') return Math.sin(y * 3.1) * .12;
      if (st === 'approve') return Math.sin(t * .4 + x * 4) * .5;
      return Math.sin(y * 5 + t * .5) * .22;
    }
    function speed() {
      if (st === 'idle') return .00045;
      if (st === 'listen') return .0011;
      if (st === 'think') return .0013;
      if (st === 'speak') return .0016;
      if (st === 'work') return .0012;
      return .00016;
    }
    function draw(now) {
      var t = now / 1000, w = g.w, h = g.h, sp = speed();
      ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      var ask = st === 'approve';
      var pulse = ask ? .55 + .45 * Math.sin((now - start) / 1000 * 4.2) : 1;
      ctx.strokeStyle = ask ? c.accent : c.fg;
      ctx.lineWidth = 1;
      var len = o.len || 9;
      for (var k = 0; k < N; k++) {
        var p = ps[k], a = angle(p.x, p.y, t), v = sp * p.s * (st === 'listen' ? (.5 + o.level(t, p.p)) : 1);
        var vx = Math.cos(a) * v, vy = Math.sin(a) * v;
        p.x += vx; p.y += vy;
        if (p.x > 1.02) p.x = -.02; if (p.x < -.02) p.x = 1.02;
        if (p.y > 1.02) p.y = -.02; if (p.y < -.02) p.y = 1.02;
        ctx.globalAlpha = (o.alpha || .6) * pulse * (.35 + .65 * p.s);
        ctx.beginPath();
        ctx.moveTo(p.x * w, p.y * h);
        ctx.lineTo(p.x * w - Math.cos(a) * len * p.s, p.y * h - Math.sin(a) * len * p.s);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    return { set: function (s) { if (s !== st) start = performance.now(); st = s; }, draw: draw, resize: function () { g = fit(cv); } };
  }

  ORN.chat = {
    mount: function (ctx) {
      var bg = ctx.bg, cv = document.createElement('canvas');
      cv.className = 'fl-bg';
      bg.appendChild(cv);
      var p = flow(cv, { count: 110, alpha: .18, len: 6, level: ctx.level });
      var raf = 0, last = 0;
      function loop(now) { raf = requestAnimationFrame(loop); if (now - last < 40) return; last = now; p.draw(now); }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', p.resize);
      return {
        set: function (s) { p.set(s); },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize); }
      };
    }
  };

  ORN.deck = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML = '<canvas class="fl-canvas"></canvas><div class="fl-time mono"></div><div class="fl-state"></div>';
      var cv = host.querySelector('.fl-canvas'), timeEl = host.querySelector('.fl-time'), stateEl = host.querySelector('.fl-state');
      var p = flow(cv, { count: 240, alpha: .7, len: 14, cy: .46, level: ctx.level });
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
