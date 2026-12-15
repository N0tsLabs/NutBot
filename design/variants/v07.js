/* 方案 07 · 星图
   设备是星，链路是连线，任务是一颗沿着连线移动的光点。
   背景只有极淡的星点，不抢文字；中控台把整屏当成一张星图。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '星图' };
  var TAU = Math.PI * 2;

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
  function rng(seed) { var s = seed; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

  function starfield(cv, o) {
    var g = fit(cv), ctx = cv.getContext('2d'), c = colors(), st = 'idle', start = performance.now();
    var stars = [], R = rng(o.seed || 7);
    for (var i = 0; i < (o.count || 70); i++) stars.push({ x: R(), y: R(), r: R() * 1.1 + .4, p: R() * TAU, s: .3 + R() * .7 });
    function draw(now) {
      var t = now / 1000, w = g.w, h = g.h;
      ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      var ask = st === 'approve';
      var pulse = ask ? .55 + .45 * Math.sin((now - start) / 1000 * 4.2) : 1;

      // 背景星
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        var tw = .35 + .65 * (.5 + .5 * Math.sin(t * s.s + s.p));
        ctx.globalAlpha = tw * (o.bgAlpha || .5);
        ctx.fillStyle = c.faint;
        ctx.fillRect(s.x * w, s.y * h, s.r, s.r);
      }
      ctx.globalAlpha = 1;
      if (!o.map) return;

      // 星图：中心 + 设备
      var cx = w * .5, cy = h * (o.cy || .44), Rr = Math.min(w, h) * (o.r || .26);
      var n = o.data.devices.length, pts = [];
      for (var k = 0; k < n; k++) {
        var a = -Math.PI / 2 + k * TAU / n + t * .02;
        pts.push({ x: cx + Math.cos(a) * Rr, y: cy + Math.sin(a) * Rr, d: o.data.devices[k] });
      }
      // 连线
      pts.forEach(function (p, j) {
        ctx.strokeStyle = p.d.online ? c.line : c.ghost;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(p.x, p.y); ctx.stroke();
        // 思考：脉冲从中心沿连线向外
        if (st === 'think') {
          var u = ((t * .9 + j * .25) % 1);
          ctx.fillStyle = c.fg; ctx.globalAlpha = 1 - u;
          ctx.fillRect(cx + (p.x - cx) * u - 1, cy + (p.y - cy) * u - 1, 2, 2);
          ctx.globalAlpha = 1;
        }
        // 执行：任务光点沿连线走
        if (st === 'work') {
          var task = o.data.tasks[j];
          if (task) {
            var u2 = task.progress;
            ctx.fillStyle = c.fg;
            ctx.beginPath(); ctx.arc(cx + (p.x - cx) * u2, cy + (p.y - cy) * u2, 2.5, 0, TAU); ctx.fill();
          }
        }
      });
      // 设备星
      pts.forEach(function (p) {
        ctx.fillStyle = p.d.online ? c.fg : c.faint;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.d.online ? 3 : 2, 0, TAU); ctx.fill();
        ctx.fillStyle = c.dim; ctx.globalAlpha = .8;
        if (o.labels !== false) {
          ctx.font = '11px "Cascadia Mono", Consolas, monospace';
          ctx.fillText(p.d.name, p.x + 8, p.y + 4);
        }
        ctx.globalAlpha = 1;
      });
      // 中心星
      var level = (st === 'listen' || st === 'speak') ? o.level(t, 1.1) : 0;
      ctx.fillStyle = ask ? c.accent : c.fg;
      ctx.globalAlpha = pulse;
      ctx.beginPath(); ctx.arc(cx, cy, 4 + level * 3, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      // 声纹：向外扩散的细环
      if (st === 'listen' || st === 'speak') {
        for (var q = 0; q < 3; q++) {
          var u3 = ((t * .6 + q / 3) % 1);
          ctx.strokeStyle = c.fg; ctx.globalAlpha = (1 - u3) * .5; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(cx, cy, 8 + u3 * Rr * .5, 0, TAU); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      // 待确认：中心一圈虚线
      if (ask) {
        ctx.strokeStyle = c.accent; ctx.globalAlpha = pulse; ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.arc(cx, cy, 14, 0, TAU); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
    }
    return { set: function (s) { if (s !== st) start = performance.now(); st = s; }, draw: draw, resize: function () { g = fit(cv); } };
  }

  ORN.chat = {
    mount: function (ctx) {
      var bg = ctx.bg, bcv = document.createElement('canvas');
      bcv.className = 'st-bg';
      bg.appendChild(bcv);
      var p1 = starfield(bcv, { count: 60, seed: 11, bgAlpha: .45 });
      var strip = document.createElement('canvas');
      strip.className = 'st-strip';
      ctx.status.appendChild(strip);
      var p2 = starfield(strip, { count: 0, map: true, r: .34, cy: .5, labels: false, data: ctx.data, level: ctx.level });
      var raf = 0, last = 0;
      function loop(now) { raf = requestAnimationFrame(loop); if (now - last < 40) return; last = now; p1.draw(now); p2.draw(now); }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', function () { p1.resize(); p2.resize(); });
      return {
        set: function (s) { p1.set(s); p2.set(s); },
        destroy: function () { cancelAnimationFrame(raf); }
      };
    }
  };

  ORN.deck = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML = '<canvas class="st-canvas"></canvas><div class="st-time mono"></div><div class="st-state"></div>';
      var cv = host.querySelector('.st-canvas'), timeEl = host.querySelector('.st-time'), stateEl = host.querySelector('.st-state');
      var p = starfield(cv, { count: 90, seed: 23, bgAlpha: .55, map: true, r: .27, cy: .46, data: ctx.data, level: ctx.level });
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
