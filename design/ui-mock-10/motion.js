/* 共享演示脚本：注入 AI 浏览器弹窗 / 侧边抽屉 / 演示控制条，并自动轮播。
   各版在 <head> 里声明 window.MOCK = { core: '中心容器选择器', wrap: false? } */
(function () {
  const cfg = window.MOCK || {};
  const B = document.body;

  const LIVE = `
  <div class="lc">
    <div class="lc-head"><i class="lc-dot"></i><b>LIVE</b><span>AI 浏览器</span><em>github.com/N0tsLabs/NutBot</em></div>
    <div class="lc-view">
      <div class="lc-shot"><i></i><i></i><i></i></div>
      <span class="lc-btn"></span><span class="lc-cursor"></span>
    </div>
    <ol class="lc-steps"><li class="done">打开 Release 页面</li><li class="on">点击下载便携版</li><li>校验文件并归档</li></ol>
  </div>`;

  const DRAWER = `
  <header class="dw-head">
    <div class="dw-tabs"><button class="on">运行监控</button><button>AI 浏览器</button></div>
    <button class="dw-close" data-act="reset" aria-label="关闭">✕</button>
  </header>
  <div class="dw-body">
    <div class="dw-sec"><div class="dw-label">正在执行 · 2</div>
      <div class="dw-item"><b>同步检查 · 电脑 ↔ 手机</b><span class="dw-bar"><i style="width:62%"></i></span><small>62% · 预计 1 分钟</small></div>
      <div class="dw-item"><b>抓取竞品更新</b><span class="dw-bar"><i style="width:12%"></i></span><small>12% · 3 个来源</small></div>
    </div>
    <div class="dw-sec"><div class="dw-label">事件流</div>
      <ul class="dw-log">
        <li><i>14:31:52</i>wake word detected</li>
        <li><i>14:31:55</i>stt final · 0.9s</li>
        <li><i>14:31:56</i>llm MiniMax-M3 · 412 tok</li>
        <li><i>14:31:57</i>tts speak · 180ms</li>
        <li><i>14:32:01</i>memory +128 facts</li>
        <li><i>14:32:07</i>backup waiting approval</li>
      </ul>
    </div>
  </div>`;

  // 1) 中心容器：把原有内容包进 .main，再追加一个宽度为 0 的 .live 弹窗位
  const core = cfg.core && document.querySelector(cfg.core);
  if (core) {
    if (cfg.wrap !== false) {
      const main = document.createElement('div');
      main.className = 'main';
      [...core.children].forEach((child) => main.appendChild(child));
      core.appendChild(main);
      core.classList.add('mk-core');
    }
    const live = document.createElement('div');
    live.className = 'live';
    live.innerHTML = '<div class="live-inner">' + LIVE + '</div>';
    core.appendChild(live);
  }

  // 2) 侧边抽屉
  const drawer = document.createElement('aside');
  drawer.className = 'drawer';
  drawer.setAttribute('aria-label', '运行监控');
  drawer.innerHTML = DRAWER;
  B.appendChild(drawer);

  // 3) 演示控制条：自动轮播「待机 → AI 浏览器 → 待机 → 侧边抽屉」，点任意按钮转为手动
  const bar = document.createElement('div');
  bar.className = 'demo-bar';
  bar.innerHTML = '<button data-act="auto">自动演示</button><button data-act="live">AI 浏览器</button><button data-act="drawer">侧边抽屉</button><button data-act="reset">复位</button>';
  B.appendChild(bar);

  const seq = ['', 'live', '', 'drawer'];
  let auto = true;
  let idx = 0;

  const paint = (state) => {
    B.classList.toggle('mk-live', state === 'live');
    B.classList.toggle('mk-drawer', state === 'drawer');
    bar.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.dataset.act === state || (b.dataset.act === 'auto' && auto));
    });
  };
  const go = (state) => {
    idx = Math.max(0, seq.indexOf(state));
    paint(state);
  };

  setInterval(() => {
    if (!auto) return;
    idx = (idx + 1) % seq.length;
    paint(seq[idx]);
  }, 3600);

  bar.addEventListener('click', (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    if (act === 'auto') {
      auto = !auto;
      paint(seq[idx]);
      return;
    }
    auto = false;
    go(act);
  });
  drawer.addEventListener('click', (e) => {
    if (e.target.dataset.act === 'reset') {
      auto = false;
      go('');
    }
  });

  paint('');
})();
