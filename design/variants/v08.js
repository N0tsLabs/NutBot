/* 方案 08 · 蓝图
   工程制图的语言：坐标网格、十字准星、尺寸标注、角标。
   界面不再是「卡片」，而是一张带标注的图；状态用准星和标注框的位置/大小来说话。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '蓝图' };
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

  function grid(ctx, w, h, c, o) {
    var s = o.size || 40;
    ctx.fillStyle = c.faint;
    for (var x = 0; x < w; x += s) { ctx.globalAlpha = (x / s) % 5 === 0 ? .16 : .07; ctx.fillRect(Math.round(x), 0, 1, h); }
    for (var y = 0; y < h; y += s) { ctx.globalAlpha = (y / s) % 5 === 0 ? .16 : .07; ctx.fillRect(0, Math.round(y), w, 1); }
    ctx.globalAlpha = 1;
  }
  function corners(ctx, x, y, w, h, len, c) {
    ctx.strokeStyle = c.dim; ctx.lineWidth = 1; ctx.globalAlpha = .9;
    [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]].forEach(function (p) {
      ctx.beginPath();
      ctx.moveTo(p[0] + p[2] * len, p[1]); ctx.lineTo(p[0], p[1]); ctx.lineTo(p[0], p[1] + p[3] * len);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  function dimLine(ctx, x0, y0, x1, y1, label, c) {
    ctx.strokeStyle = c.faint; ctx.lineWidth = 1; ctx.globalAlpha = .8;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    var vert = x0 === x1;
    ctx.beginPath();
    if (vert) { ctx.moveTo(x0 - 4, y0); ctx.lineTo(x0 + 4, y0); ctx.moveTo(x0 - 4, y1); ctx.lineTo(x0 + 4, y1); }
    else { ctx.moveTo(x0, y0 - 4); ctx.lineTo(x0, y0 + 4); ctx.moveTo(x1, y1 - 4); ctx.lineTo(x1, y1 + 4); }
    ctx.stroke();
    ctx.globalAlpha = .7; ctx.fillStyle = c.dim;
    ctx.font = '10px "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = vert ? 'left' : 'center';
    ctx.fillText(label, vert ? x0 + 8 : (x0 + x1) / 2, (y0 + y1) / 2 + (vert ? 3 : -6));
    ctx.textAlign = 'left'; ctx.globalAlpha = 1;
  }

  /* ---------- 对话页：网格 + 角标 + 跟随鼠标的准星 ---------- */
  ORN.chat = {
    mount: function (ctx) {
      var bg = ctx.bg, cv = document.createElement('canvas');
      cv.className = 'bp-bg';
      bg.appendChild(cv);
      var g = fit(cv), c2 = cv.getContext('2d'), mouse = null, raf = 0, dirty = true;
      function paint() {
        var c = colors(), w = g.w, h = g.h;
        c2.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        c2.clearRect(0, 0, w, h);
        grid(c2, w, h, c, { size: 40 });
        corners(c2, 16, 16, w - 32, h - 32, 14, c);
        if (mouse) {
          c2.strokeStyle = c.fg; c2.globalAlpha = .35; c2.lineWidth = 1;
          c2.beginPath();
          c2.moveTo(mouse.x, 0); c2.lineTo(mouse.x, mouse.y - 6);
          c2.moveTo(mouse.x, mouse.y + 6); c2.lineTo(mouse.x, h);
          c2.moveTo(0, mouse.y); c2.lineTo(mouse.x - 6, mouse.y);
          c2.moveTo(mouse.x + 6, mouse.y); c2.lineTo(w, mouse.y);
          c2.stroke(); c2.globalAlpha = 1;
          c2.fillStyle = c.dim; c2.font = '10px "Cascadia Mono", Consolas, monospace';
          c2.fillText(Math.round(mouse.x) + ', ' + Math.round(mouse.y), mouse.x + 10, mouse.y - 8);
        }
      }
      function loop() { raf = requestAnimationFrame(loop); if (dirty) { dirty = false; paint(); } }
      raf = requestAnimationFrame(loop);
      function onMove(e) {
        var r = cv.getBoundingClientRect();
        mouse = { x: e.clientX - r.left, y: e.clientY - r.top }; dirty = true;
      }
      function onResize() { g = fit(cv); dirty = true; }
      window.addEventListener('mousemove', onMove);
      window.addEventListener('resize', onResize);
      paint();
      return {
        set: function () { dirty = true; },
        destroy: function () { cancelAnimationFrame(raf); window.removeEventListener('mousemove', onMove); window.removeEventListener('resize', onResize); }
      };
    }
  };

  /* ---------- 中控台：标注框 + 准星 ---------- */
  ORN.deck = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML = '<canvas class="bp-canvas"></canvas><div class="bp-box"><div class="bp-time mono"></div><div class="bp-state"></div></div>';
      var cv = host.querySelector('.bp-canvas'), timeEl = host.querySelector('.bp-time'), stateEl = host.querySelector('.bp-state');
      var g = fit(cv), c2 = cv.getContext('2d'), st = 'idle', start = performance.now(), raf = 0, last = 0, cur = '';
      function draw(now) {
        var t = now / 1000, w = g.w, h = g.h, c = colors();
        c2.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        c2.clearRect(0, 0, w, h);
        grid(c2, w, h, c, { size: 48 });
        var fw = w * .46, fh = h * .42, fx = (w - fw) / 2, fy = h * .2;
        var ask = st === 'approve', pulse = ask ? .55 + .45 * Math.sin((now - start) / 1000 * 4.2) : 1;
        // 标注框
        c2.strokeStyle = ask ? c.accent : c.line; c2.lineWidth = 1; c2.globalAlpha = ask ? pulse : 1;
        c2.strokeRect(Math.round(fx) + .5, Math.round(fy) + .5, Math.round(fw), Math.round(fh));
        c2.globalAlpha = 1;
        corners(c2, fx, fy, fw, fh, 16, c);
        dimLine(c2, fx, fy - 18, fx + fw, fy - 18, Math.round(fw) + ' px', c);
        dimLine(c2, fx + fw + 18, fy, fx + fw + 18, fy + fh, Math.round(fh) + ' px', c);
        // 执行：框从左往右被填满
        if (st === 'work') {
          var p = ctx.data.tasks.reduce(function (s, k) { return s + k.progress; }, 0) / ctx.data.tasks.length;
          c2.fillStyle = c.fg; c2.globalAlpha = .12;
          c2.fillRect(fx, fy, fw * p, fh); c2.globalAlpha = 1;
          c2.fillStyle = c.fg; c2.fillRect(fx, fy + fh - 2, fw * p, 2);
        }
        // 准星
        var cx = w / 2, cy = fy + fh / 2;
        if (st === 'think') { cx += Math.sin(t * 1.1) * fw * .3; cy += Math.sin(t * 1.7) * fh * .28; }
        else if (st === 'listen') { cx += (ctx.level(t, 1) - .5) * fw * .2; cy += (ctx.level(t, 2.2) - .5) * fh * .2; }
        else if (st === 'speak') { cx += Math.sin(t * 5.2) * fw * .06 * ctx.level(t, 3); }
        c2.strokeStyle = ask ? c.accent : c.fg; c2.globalAlpha = .5; c2.lineWidth = 1;
        c2.beginPath();
        c2.moveTo(cx, fy); c2.lineTo(cx, cy - 8); c2.moveTo(cx, cy + 8); c2.lineTo(cx, fy + fh);
        c2.moveTo(fx, cy); c2.lineTo(cx - 8, cy); c2.moveTo(cx + 8, cy); c2.lineTo(fx + fw, cy);
        c2.stroke(); c2.globalAlpha = 1;
        c2.fillStyle = c.faint; c2.font = '10px "Cascadia Mono", Consolas, monospace';
        c2.fillText('x ' + Math.round(cx) + '  y ' + Math.round(cy), cx + 12, cy - 10);
        // 说话：框底一条声纹
        if (st === 'speak' || st === 'listen') {
          c2.fillStyle = c.fg;
          for (var x = fx + 8; x < fx + fw - 8; x += 5) {
            var a = ctx.level(t, x * .05) * fh * .16 * (st === 'speak' ? (Math.sin(t * 6.3 + x * .05) > -.25 ? 1 : .15) : 1);
            c2.globalAlpha = .8; c2.fillRect(x, fy + fh - 8 - a, 2, Math.max(1, a));
          }
          c2.globalAlpha = 1;
        }
      }
      function loop(now) {
        raf = requestAnimationFrame(loop);
        if (now - last < 33) return; last = now;
        draw(now);
        var c = ctx.clock();
        if (timeEl.textContent !== c.hm) timeEl.textContent = c.hm;
      }
      raf = requestAnimationFrame(loop);
      window.addEventListener('resize', function () { g = fit(cv); });
      return {
        set: function (s) {
          if (s !== st) start = performance.now();
          st = s;
          var w = ctx.text[s][0];
          if (w !== cur) { cur = w; ctx.decode(stateEl, w, 380); }
          host.classList.toggle('ask', s === 'approve');
        },
        destroy: function () { cancelAnimationFrame(raf); }
      };
    }
  };
})();
