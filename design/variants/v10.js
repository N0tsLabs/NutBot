/* 方案 10 · 终端
   纯文本流：等宽字体、时间戳、提示符和光标。信息一点不省，但全部退成「字」，
   没有任何图形元素——中控台就是一段会自己往下写的日志。 */
(function () {
  'use strict';
  var ORN = window.ORN = { name: '终端' };

  function cursor() { var i = document.createElement('i'); i.className = 'cur'; return i; }

  ORN.chat = {
    mount: function (ctx) {
      var wrap = document.createElement('div');
      wrap.className = 'tm-status mono';
      wrap.innerHTML = '<span class="tm-prompt">nutbot ›</span><span class="tm-word"></span>';
      wrap.appendChild(cursor());
      ctx.status.appendChild(wrap);
      var word = wrap.querySelector('.tm-word');
      return {
        set: function (s) { ctx.decode(word, s === 'think' ? '思考中…' : s === 'speak' ? '正在回答' : '待命', 300); },
        destroy: function () {}
      };
    }
  };

  ORN.deck = {
    mount: function (ctx) {
      var host = ctx.canvas;
      host.innerHTML = '<div class="tm-log mono"></div><div class="tm-now mono"><span class="tm-time"></span><span class="tm-word"></span></div>';
      var log = host.querySelector('.tm-log'), now = host.querySelector('.tm-now'), timeEl = host.querySelector('.tm-time'), word = host.querySelector('.tm-word');
      now.appendChild(cursor());
      var lines = [], cur = '', raf = 0;
      function push(text) {
        var c = ctx.clock();
        var line = document.createElement('div');
        line.textContent = c.hms + '  ' + text;
        log.appendChild(line);
        lines.push(line);
        while (lines.length > 6) { var old = lines.shift(); if (old.parentNode) old.parentNode.removeChild(old); }
      }
      function loop() {
        raf = requestAnimationFrame(loop);
        var c = ctx.clock();
        if (timeEl.textContent !== c.hms) timeEl.textContent = c.hms;
      }
      raf = requestAnimationFrame(loop);
      // 开机先写两行
      push('系统就绪 · 3 台设备');
      push('待命');
      return {
        set: function (s, approved) {
          var w = ctx.text[s][0];
          if (w !== cur) {
            cur = w;
            ctx.decode(word, w, 380);
            push(s === 'approve' && approved ? (approved === 'yes' ? '已允许，继续执行' : '已拒绝') : (ctx.text[s][1] || w));
          }
          host.classList.toggle('ask', s === 'approve');
        },
        destroy: function () { cancelAnimationFrame(raf); }
      };
    }
  };
})();
