/* 方案 03 · 轨道
   一个细环就是全部状态：环上的点是设备，环内的弧是任务进度，环心的波纹是声音，
   绕环一圈的光是思考。对话页只把环缩小放进标题栏下面。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '轨道' };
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

  function orbit(cv, o) {
    var g = fit(cv), ctx = cv.getContext('2d'), c = colors(), st = 'idle', start = performance.now();
    function draw(now) {
      var t = now / 1000, w = g.w, h = g.h, cx = w / 2, cy = h * (o.cy || .5);
      var R = Math.min(w, h) * (o.r || .38);
      ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      var ask = st === 'approve';
      var pulse = ask ? .55 + .45 * Math.sin((now - start) / 1000 * 4.2) : 1;

      // 底环
      ctx.strokeStyle = ask ? c.accent : c.line; ctx.lineWidth = 1; ctx.globalAlpha = ask ? pulse : 1;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;

      // 设备节点：慢慢漂
      var n = o.data.devices.length;
      for (var i = 0; i < n; i++) {
        var d = o.data.devices[i], a = -Math.PI / 2 + i * TAU / n + t * .05;
        var x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R;
        ctx.beginPath();
        if (d.online) { ctx.fillStyle = c.fg; ctx.arc(x, y, o.node || 3, 0, TAU); ctx.fill(); }
        else { ctx.strokeStyle = c.faint; ctx.lineWidth = 1; ctx.arc(x, y, (o.node || 3) - .5, 0, TAU); ctx.stroke(); }
      }

      // 任务弧：内圈，每条任务一段
      if ((st === 'work' || st === 'idle') && o.tasks !== false) {
        o.data.tasks.forEach(function (k, j) {
          var r = R * .78 - j * (o.gap || 12);
          ctx.strokeStyle = c.ghost; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
          ctx.strokeStyle = c.fg;
          ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * k.progress); ctx.stroke();
        });
      }

      // 声音：环心一圈波纹
      if (st === 'listen' || st === 'speak') {
        var base = R * .5, amp = R * (st === 'listen' ? .22 : .16);
        for (var a2 = 0; a2 < TAU; a2 += TAU / 96) {
          var syl = st === 'speak' ? (Math.sin(t * 6.3 + a2 * 3) > -.25 ? 1 : .2) : 1;
          var rr = base + o.level(t, a2 * 2.2) * amp * syl;
          ctx.fillStyle = c.fg; ctx.globalAlpha = .9;
          ctx.fillRect(cx + Math.cos(a2) * rr - 1, cy + Math.sin(a2) * rr - 1, 2, 2);
        }
        ctx.globalAlpha = 1;
      }

      // 思考：一道光绕环走
      if (st === 'think') {
        var sa = (t * 1.4) % TAU;
        var grad = ctx.createConicGradient ? ctx.createConicGradient(sa, cx, cy) : null;
        if (grad) {
          grad.addColorStop(0, c.fg); grad.addColorStop(.12, 'transparent'); grad.addColorStop(1, 'transparent');
          ctx.strokeStyle = grad; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
        } else {
          ctx.strokeStyle = c.fg; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(cx, cy, R, sa, sa + .5); ctx.stroke();
        }
      }

      // 待命：环心一个很小的呼吸点
      if (st === 'idle') {
        ctx.fillStyle = c.faint; ctx.globalAlpha = .5 + .5 * Math.sin(t * 1.2);
        ctx.beginPath(); ctx.arc(cx, cy, 2, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
      }
    }
    return {
      set: function (s) { if (s !== st) start = performance.now(); st = s; },
      draw: draw,
      resize: function () { g = fit(cv); }
    };
  }

  ORN.chat = {
    mount: function (ctx) {
      var wrap = document.createElement('div');
      wrap.className = 'orb-status';
      wrap.innerHTML = '<canvas class="orb-ring"></canvas><span class="orb-word mono"></span><span class="spacer"></span><span class="orb-devices"></span>';
      ctx.status.appendChild(wrap);
      var cv = wrap.querySelector('.orb-ring'), word = wrap.querySelector('.orb-word');
      wrap.querySelector('.orb-devices').innerHTML = ctx.data.devices.map(function (d) {
        return '<span class="' + (d.online ? '' : 'off') + '"><i class="dot ' + (d.online ? 'ok' : '') + '"></i>' + d.name + '</span>';
      }).join('');
      var p = orbit(cv, { r: .4, node: 2.5, gap: 6, tasks: false, data: ctx.data, level: ctx.level });
      var raf = 0, last = 0;
      function loop(now) { raf = requestAnimationFrame(loop); if (now - last < 40) return; last = now; p.draw(now); }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', p.resize);
      return {
        set: function (s) {
          p.set(s);
          ctx.decode(word, s === 'think' ? '思考中' : s === 'speak' ? '正在回答' : '待命', 300);
        },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('resize', p.resize); }
      };
    }
  };

  ORN.deck = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML = '<canvas class="orb-canvas"></canvas><div class="orb-center"><div class="orb-time mono"></div><div class="orb-state"></div></div>';
      var cv = host.querySelector('.orb-canvas'), timeEl = host.querySelector('.orb-time'), stateEl = host.querySelector('.orb-state');
      var p = orbit(cv, { r: .30, cy: .44, node: 4, gap: 16, data: ctx.data, level: ctx.level });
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
