/* ==========================================================================
   点阵引擎 · DotField
   把「低分辨率内容层」画成点阵：内容层只有 1px = 1 个点，亮度决定点的大小和实度。
   两个内容层：lo（普通文字/线条，用 --fg）· la（强调，用 --accent）。
   用法：
     var f = DotField(canvas, { pitch: 4, fps: 30, draw: function (L, t) { ... } });
     f.start();
   L 提供：L.W L.H L.clear() L.text() L.rect() L.field() L.lo L.la
   ========================================================================== */
(function () {
  'use strict';

  var EDGES = [12, 24, 60, 172, 256];      // alpha 四档分界
  var SIZES = [1, 1, 2, 3];                // 点的大小（px）
  var ALPHAS = [0.2, 0.42, 0.72, 1];       // 点的实度

  function gauss(x, c, w) { var d = (x - c) / w; return Math.exp(-d * d); }

  function DotField(canvas, opts) {
    opts = opts || {};
    var P = opts.pitch || 4;
    var fps = opts.fps || 30;
    var cv = canvas;
    var ctx = cv.getContext('2d');
    var lo = document.createElement('canvas'), lctx = lo.getContext('2d', { willReadFrequently: true });
    var la = document.createElement('canvas'), actx = la.getContext('2d', { willReadFrequently: true });
    var W = 0, H = 0, dpr = 1, last = 0, raf = 0, running = false, visible = true;
    var fg = '#ededed', accent = '#f4f4f4', bg = '#0b0b0c';

    function readTheme() {
      var cs = getComputedStyle(document.documentElement);
      fg = cs.getPropertyValue('--fg').trim() || fg;
      accent = cs.getPropertyValue('--accent').trim() || accent;
      bg = cs.getPropertyValue('--bg').trim() || bg;
    }

    function size() {
      var rect = cv.getBoundingClientRect();
      var w = Math.max(1, Math.round(rect.width || cv.clientWidth || 300));
      var h = Math.max(1, Math.round(rect.height || cv.clientHeight || 150));
      dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      W = Math.max(1, Math.floor(w / P));
      H = Math.max(1, Math.floor(h / P));
      lo.width = la.width = W;
      lo.height = la.height = H;
    }

    function dots(data, color) {
      var n = W * H;
      ctx.fillStyle = color;
      for (var bucket = 0; bucket < 4; bucket++) {
        var lo2 = EDGES[bucket], hi2 = EDGES[bucket + 1];
        var s = SIZES[bucket];
        var off = (P - s) / 2;
        ctx.globalAlpha = ALPHAS[bucket];
        ctx.beginPath();
        for (var i = 0, p = 0; i < n; i++, p += 4) {
          var v = data[p + 3];               // 内容层全是白色，亮度 = alpha
          if (v >= lo2 && v < hi2) {
            ctx.rect((i % W) * P + off, ((i / W) | 0) * P + off, s, s);
          }
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    var L = {
      get W() { return W; },
      get H() { return H; },
      get P() { return P; },
      lo: lctx,
      la: actx,
      clear: function () {
        lctx.clearRect(0, 0, W, H);
        actx.clearRect(0, 0, W, H);
        lctx.fillStyle = '#fff';
        actx.fillStyle = '#fff';
        lctx.textAlign = actx.textAlign = 'center';
        lctx.textBaseline = actx.textBaseline = 'middle';
      },
      /** 在内容层写字。layer: 'lo' | 'la' */
      text: function (str, x, y, px, o) {
        o = o || {};
        var c = o.layer === 'la' ? actx : lctx;
        c.save();
        c.globalAlpha = o.alpha == null ? 1 : o.alpha;
        c.textAlign = o.align || 'center';
        c.textBaseline = o.baseline || 'middle';
        c.font = (o.weight || 600) + ' ' + Math.max(6, Math.round(px)) + 'px ' +
          (o.mono === false ? '"Microsoft YaHei UI", "PingFang SC", sans-serif' : '"Cascadia Mono", Consolas, monospace');
        c.fillText(str, x, y);
        c.restore();
      },
      /** 在内容层画矩形（单位：点） */
      rect: function (x, y, w, h, alpha, layer) {
        var c = layer === 'la' ? actx : lctx;
        c.save();
        c.globalAlpha = alpha == null ? 1 : alpha;
        c.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
        c.restore();
      },
      /** 很淡的缓慢波纹背景场 */
      field: function (t, amp, base) {
        amp = amp == null ? 10 : amp;
        base = base == null ? 26 : base;
        for (var y = 0; y < H; y++) {
          var row = Math.sin(y * 0.07 - t * 0.4);
          for (var x = 0; x < W; x++) {
            var v = base + amp * Math.sin(x * 0.045 + t * 0.6) * row;
            if (v > 8) {
              lctx.globalAlpha = Math.min(1, v / 255);
              lctx.fillRect(x, y, 1, 1);
            }
          }
        }
        lctx.globalAlpha = 1;
      },
      /** 竖直扫描线（思考） */
      scan: function (t, alpha) {
        var sx = ((t * 0.42) % 1.25 - 0.12) * W;
        for (var x = Math.max(0, Math.floor(sx - 8)); x < Math.min(W, sx + 8); x++) {
          lctx.globalAlpha = (alpha == null ? 0.5 : alpha) * gauss(x, sx, 3.2);
          lctx.fillRect(x, 0, 1, H);
        }
        lctx.globalAlpha = 1;
      },
      /** 横向声纹带 */
      wave: function (t, levelFn, o) {
        o = o || {};
        var x0 = Math.floor(W * (o.from == null ? 0.2 : o.from));
        var x1 = Math.floor(W * (o.to == null ? 0.8 : o.to));
        var mid = Math.round(H * (o.mid == null ? 0.5 : o.mid));
        var peak = H * (o.peak == null ? 0.3 : o.peak);
        for (var x = x0; x < x1; x += (o.gap || 2)) {
          var env = gauss(x, (x0 + x1) / 2, (x1 - x0) * 0.28);
          var a = Math.max(1, levelFn(t, x) * env * peak);
          lctx.globalAlpha = 0.95;
          lctx.fillRect(x, Math.round(mid - a), 1, Math.round(a * 2));
        }
        lctx.globalAlpha = 1;
      },
      /** 点阵进度条 */
      progress: function (p, o) {
        o = o || {};
        var x0 = Math.floor(W * (o.from == null ? 0.2 : o.from));
        var x1 = Math.floor(W * (o.to == null ? 0.8 : o.to));
        var y = Math.floor(H * (o.mid == null ? 0.5 : o.mid));
        lctx.globalAlpha = 0.22;
        lctx.fillRect(x0, y, x1 - x0, 3);
        lctx.globalAlpha = 1;
        lctx.fillRect(x0, y, Math.round((x1 - x0) * Math.max(0, Math.min(1, p))), 3);
      }
    };

    function frame(now) {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      if (!visible || document.hidden) return;
      if (now - last < 1000 / fps - 2) return;
      last = now;
      var t = now / 1000;
      if (opts.draw) opts.draw(L, t);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cv.width / dpr, cv.height / dpr);
      dots(lctx.getImageData(0, 0, W, H).data, fg);
      dots(actx.getImageData(0, 0, W, H).data, accent);
    }

    var api = {
      L: L,
      start: function () {
        if (running) return api;
        running = true;
        readTheme();
        size();
        raf = requestAnimationFrame(frame);
        return api;
      },
      stop: function () { running = false; cancelAnimationFrame(raf); return api; },
      resize: size,
      refreshTheme: readTheme,
      get size() { return [W, H, P]; }
    };

    window.addEventListener('resize', size);
    // 主题或强调色变了就重新取色
    new MutationObserver(readTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; }, { threshold: 0 }).observe(cv);
    }
    return api;
  }

  DotField.gauss = gauss;
  window.DotField = DotField;
})();
