/* ==========================================================================
   方案骨架 · 渲染与假数据
   page.html?v=01..10&p=chat|deck
   每版只需要提供 window.ORN = { name, chat: { mount(ctx) }, deck: { mount(ctx) } }
   ========================================================================== */
(function () {
  'use strict';

  var qs = new URLSearchParams(location.search);
  var V = qs.get('v') || '01';
  var P = qs.get('p') === 'deck' ? 'deck' : 'chat';
  var CLEAN = qs.get('clean') === '1';

  var STATES = [
    { id: 'idle', label: '待命' },
    { id: 'listen', label: '聆听' },
    { id: 'think', label: '思考' },
    { id: 'speak', label: '说话' },
    { id: 'work', label: '执行' },
    { id: 'approve', label: '待确认' }
  ];
  /* 某一版要加自己的状态（比如 04 的「浏览」），在 ORN.states 里声明；不声明的版本完全不受影响 */
  function extendStates() {
    var orn = window.ORN;
    if (orn && Array.isArray(orn.states)) STATES = STATES.concat(orn.states);
  }
  var ACCENTS = ['mono', 'cyan', 'amber'];

  var DATA = {
    model: 'deepseek-v4-flash',
    quota: 0.62,
    say: '已经整理好了，删掉了 12 个临时文件，下载目录现在只剩 8 个文件。',
    prompt: '把下载目录整理一下，临时文件可以删掉。',
    automations: [
      { title: '整理下载目录', cron: '每天 22:00', next: '22:00' },
      { title: '早晨简报', cron: '每天 07:30', next: '明天 07:30' }
    ],
    tasks: [
      { title: '整理下载目录', device: 'N0ts-laptop', progress: 0.62, eta: '约 1 分钟' },
      { title: '把相册同步到 NAS', device: 'ONEPLUS', progress: 0.18, eta: '约 6 分钟' },
      { title: '导出上周账单', device: 'Mac mini', progress: 0.41, eta: '约 3 分钟' }
    ],
    approval: { title: '删除 12 个临时文件', detail: 'run · Remove-Item $env:TEMP\\*.tmp', device: 'N0ts-laptop', risk: '中' },
    devices: [
      { name: 'N0ts-laptop', kind: '电脑', online: true },
      { name: 'ONEPLUS A5010', kind: '手机', online: true },
      { name: 'Mac mini', kind: '电脑', online: false }
    ],
    events: [
      { t: '19:12', text: '完成「周报草稿」' },
      { t: '19:05', text: '同步了 3 条记忆' },
      { t: '18:40', text: '早晨简报已发送' }
    ],
    sessions: [
      { t: '整理下载目录', m: '19:12 · 2 条消息' },
      { t: '相册同步到 NAS', m: '18:40 · 6 条消息' },
      { t: '周报草稿', m: '昨天 · 11 条消息' },
      { t: '把发票导出成 PDF', m: '周二 · 4 条消息' }
    ],
    messages: [
      { role: 'user', time: '19:12', text: '把下载目录整理一下，临时文件可以删掉。' },
      {
        role: 'assistant', time: '19:12',
        tools: [{ k: 'run', t: 'Remove-Item $env:TEMP\\*.tmp', m: '0.4s' }, { k: 'list', t: '下载目录 · 20 项 → 8 项', m: '0.1s' }],
        text: '已经整理好了，删掉了 12 个临时文件，下载目录现在只剩 8 个文件。'
      },
      { role: 'user', time: '19:14', text: '顺便把相册同步到 NAS。' },
      {
        role: 'assistant', time: '19:14',
        tools: [{ k: 'run', t: 'rclone copy DCIM nas:photos', m: '进行中' }],
        text: '在同步了，大约还要 6 分钟。要我同步完提醒你吗？'
      },
      {
        role: 'assistant', time: '19:15',
        ask: { title: '删除 12 个临时文件', detail: 'run · Remove-Item $env:TEMP\\*.tmp', device: 'N0ts-laptop', risk: '中' }
      }
    ]
  };

  /* ---------------- 主题 ---------------- */
  var root = document.documentElement;
  function applyTheme(t) { root.dataset.theme = t; try { localStorage.setItem('n0ts.theme', t); } catch (e) {} syncCtl(); }
  function applyAccent(a) { root.dataset.accent = a; try { localStorage.setItem('n0ts.accent', a); } catch (e) {} syncCtl(); }
  function cycleAccent() { var i = ACCENTS.indexOf(root.dataset.accent || 'mono'); applyAccent(ACCENTS[(i + 1) % ACCENTS.length]); }
  try {
    var st = localStorage.getItem('n0ts.theme'), sa = localStorage.getItem('n0ts.accent');
    if (st) root.dataset.theme = st;
    if (sa) root.dataset.accent = sa;
  } catch (e) {}

  /* ---------------- 小工具 ---------------- */
  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t.__t); t.__t = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }
  function clock() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return { hm: p(d.getHours()) + ':' + p(d.getMinutes()), hms: p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()), ss: p(d.getSeconds()), date: (d.getMonth() + 1) + '月' + d.getDate() + '日', week: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()] };
  }
  function level(t, seed) {
    var a = Math.sin(t * 3.1 + seed) * 0.5 + 0.5, b = Math.sin(t * 7.7 + seed * 1.7) * 0.5 + 0.5, c = Math.sin(t * 1.3 + seed * 0.6) * 0.5 + 0.5;
    return Math.max(0, Math.min(1, a * 0.55 + b * 0.25 + c * 0.2));
  }
  /* 文字解码：状态切换时用 */
  var GLYPHS = '▚▞░▒▓/\\|<>—·=+';
  function decode(node, text, dur) {
    if (!node) return;
    dur = dur || 420;
    var chars = Array.from(String(text)), start = performance.now();
    if (node.__raf) cancelAnimationFrame(node.__raf);
    (function step(now) {
      var p = Math.min(1, (now - start) / dur), head = Math.floor(p * chars.length), out = '';
      for (var i = 0; i < chars.length; i++) {
        var c = chars[i];
        if (c === ' ' || i < head) { out += c; continue; }
        if (i < head + 3) out += GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
      }
      node.textContent = out;
      if (p < 1) node.__raf = requestAnimationFrame(step); else node.textContent = text;
    })(start);
  }

  var ICONS = {
    assistant: '<path d="M4 5h16v11H9l-5 4V5z"/>',
    voice: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
    approvals: '<path d="M6 4h12v16l-6-4-6 4V4z"/><path d="M9 9h6M9 12h6"/>',
    automation: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
    memory: '<path d="M12 3 4 7l8 4 8-4-8-4z"/><path d="M4 12l8 4 8-4"/><path d="M4 17l8 4 8-4"/>',
    models: '<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 9h8M8 12h8M8 15h5"/>',
    connect: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>',
    settings: '<path d="M4 7h10"/><path d="M18 7h2"/><circle cx="16" cy="7" r="2"/><path d="M4 17h4"/><path d="M12 17h8"/><circle cx="10" cy="17" r="2"/>'
  };
  function icon(name) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>'; }

  var NAV = [['assistant', '对话'], ['voice', '语音'], ['approvals', '审批'], ['automation', '自动化'], ['memory', '记忆'], ['models', '模型'], ['connect', '连接'], ['settings', '设置']];

  /* ---------------- 对话页 ---------------- */
  function buildChat() {
    document.body.classList.add('chat');
    var shell = el('<div class="shell"></div>');

    var nav = NAV.map(function (n, i) {
      return '<button data-route="' + n[0] + '"' + (i === 0 ? ' aria-current="page"' : '') + '>' + icon(n[0]) + '<span class="nav-label">' + n[1] + '</span>' +
        (n[0] === 'approvals' ? '<span class="nav-badge">2</span>' : '') + '</button>';
    }).join('');
    var sessions = DATA.sessions.map(function (s, i) {
      return '<button' + (i === 0 ? ' aria-current="true"' : '') + '><span class="t">' + esc(s.t) + '</span><span class="m">' + esc(s.m) + '</span></button>';
    }).join('');

    shell.innerHTML =
      '<aside class="sidebar">' +
        '<div class="brand"><div class="brand-text"><strong>坚果助手</strong><span>NutBot · 本机</span></div></div>' +
        '<nav class="nav-vertical">' + nav + '</nav>' +
        '<div class="side-section"><span>会话</span><span class="mono">4</span></div>' +
        '<div class="side-list">' + sessions + '</div>' +
        '<div class="sidebar-foot">' +
          '<div class="foot-row"><button class="foot-btn" data-theme-btn="dark">深色</button><button class="foot-btn" data-theme-btn="light">浅色</button></div>' +
          '<div class="foot-row"><button class="foot-btn" data-accent-btn="mono">纯白</button><button class="foot-btn" data-accent-btn="cyan">冰青</button><button class="foot-btn" data-accent-btn="amber">暖橙</button></div>' +
          '<div class="foot-row"><button class="foot-btn"><i class="dot ok"></i><span>3 台设备 · 2 在线</span></button></div>' +
        '</div>' +
      '</aside>' +
      '<main class="main">' +
        '<div class="orn-bg" id="ornBg"></div>' +
        '<header class="main-head">' +
          '<div class="main-head-text"><h1>整理下载目录</h1><p>今天 19:12 · 2 条消息 · deepseek-v4-flash</p></div>' +
          '<div class="row"><span class="chip"><i class="dot ok"></i>本机</span><button class="btn sm" id="btnDeck">中控台</button><button class="btn sm" id="btnNew">新对话</button></div>' +
        '</header>' +
        '<div class="orn-status" id="ornStatus"></div>' +
        '<div class="view chat-view" id="view">' +
          '<div class="chat-scroll" id="scroll"><div class="chat-col" id="col"></div></div>' +
          '<div class="composer-wrap"><div class="composer">' +
            '<textarea id="input" rows="1" placeholder="说点什么…"></textarea>' +
            '<div class="composer-bar"><span class="chip mono">' + esc(DATA.model) + '</span><span class="spacer"></span>' +
            '<span class="composer-hint mono">⏎ 发送 · ⇧⏎ 换行</span><button class="btn primary" id="send">发送</button></div>' +
          '</div></div>' +
        '</div>' +
      '</main>';
    document.body.appendChild(shell);
    document.body.appendChild(el('<div class="toast" id="toast"></div>'));

    var col = document.getElementById('col'), scroll = document.getElementById('scroll');
    var chatState = 'idle';
    var orn = { set: function () {} };
    var mounted = false;

    function msgHTML(m) {
      if (m.ask) {
        return '<div class="msg assistant"><div class="msg-head"><span>坚果</span><span>' + m.time + '</span><span>需要确认</span></div>' +
          '<div class="ask"><div class="ask-title">' + esc(m.ask.title) + '</div>' +
          '<div class="ask-detail">' + esc(m.ask.detail) + '</div>' +
          '<div class="ask-meta"><span>' + esc(m.ask.device) + '</span><span>风险 ' + esc(m.ask.risk) + '</span></div>' +
          '<div class="ask-acts"><button class="btn primary" data-act="yes"><kbd>A</kbd>允许</button><button class="btn" data-act="no"><kbd>D</kbd>拒绝</button></div></div></div>';
      }
      var tools = (m.tools || []).map(function (t) {
        return '<div class="tool"><span class="k">' + esc(t.k) + '</span><span class="t">' + esc(t.t) + '</span><span class="m">' + esc(t.m) + '</span></div>';
      }).join('');
      return '<div class="msg ' + m.role + '"><div class="msg-head"><span>' + (m.role === 'user' ? '你' : '坚果') + '</span><span>' + m.time + '</span></div>' +
        (tools ? '<div>' + tools + '</div>' : '') +
        (m.text ? '<div class="msg-body"><p>' + esc(m.text) + '</p></div>' : '') + '</div>';
    }

    function renderEmpty() {
      col.innerHTML = '<div class="empty"><canvas class="orn-hero" id="ornHero"></canvas><h2>晚上好，需要我做什么？</h2>' +
        '<p>我可以整理文件、跑任务、盯着进度，完了告诉你。</p>' +
        '<div class="suggests"><button class="chip" data-sug="整理下载目录">整理下载目录</button><button class="chip" data-sug="把相册同步到 NAS">把相册同步到 NAS</button><button class="chip" data-sug="看看今天做了什么">看看今天做了什么</button></div></div>';
      mountOrn(true);
    }
    function renderMessages(list) { col.innerHTML = list.map(msgHTML).join(''); scroll.scrollTop = scroll.scrollHeight; }

    var mode = qs.get('s') === 'empty' ? 'empty' : 'chat';
    if (mode === 'empty') renderEmpty(); else renderMessages(DATA.messages);

    /* 发送：先出现「思考」，再回一句 */
    function send(text) {
      if (!text.trim()) return;
      if (mode === 'empty') {
        mode = 'chat'; col.innerHTML = '';
        if (orn.destroy) { try { orn.destroy(); } catch (e) {} }
        mounted = false;
      }
      DATA.messages.push({ role: 'user', time: clock().hm, text: text });
      var think = el('<div class="msg assistant"><div class="msg-head"><span>坚果</span><span>思考中</span></div><div class="msg-body dim">…</div></div>');
      col.appendChild(el(msgHTML(DATA.messages[DATA.messages.length - 1])));
      col.appendChild(think);
      scroll.scrollTop = scroll.scrollHeight;
      chatState = 'think'; orn.set('think');
      setTimeout(function () {
        var reply = { role: 'assistant', time: clock().hm, tools: [{ k: 'run', t: 'Get-ChildItem $HOME\\Downloads', m: '0.2s' }], text: '好，我先看一下目录。' };
        DATA.messages.push(reply);
        think.replaceWith(el(msgHTML(reply)));
        chatState = 'speak'; orn.set('speak');
        scroll.scrollTop = scroll.scrollHeight;
        setTimeout(function () { chatState = 'idle'; orn.set('idle'); }, 2400);
      }, 1400);
    }

    document.getElementById('send').onclick = function () { var i = document.getElementById('input'); send(i.value); i.value = ''; };
    document.getElementById('input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.getElementById('send').click(); }
    });
    document.addEventListener('click', function (e) {
      var sug = e.target.closest('[data-sug]');
      if (sug) { document.getElementById('input').value = sug.dataset.sug; document.getElementById('input').focus(); return; }
      var act = e.target.closest('[data-act]');
      if (act) {
        var card = act.closest('.ask');
        card.innerHTML = '<div class="ask-title">' + (act.dataset.act === 'yes' ? '已允许' : '已拒绝') + '</div><div class="ask-detail dim">' + (act.dataset.act === 'yes' ? '继续执行' : '不会执行') + '</div>';
        card.style.animation = 'none';
        return;
      }
      var nav2 = e.target.closest('.nav-vertical button');
      if (nav2 && nav2.dataset.route !== 'assistant') { toast('这一版只做「对话页」和「中控台」'); return; }
      var ses = e.target.closest('.side-list button');
      if (ses) {
        document.querySelectorAll('.side-list button').forEach(function (b) { b.removeAttribute('aria-current'); });
        ses.setAttribute('aria-current', 'true');
        document.querySelector('.main-head h1').textContent = ses.querySelector('.t').textContent;
        mode = 'chat'; renderMessages(DATA.messages);
      }
    });
    document.getElementById('btnNew').onclick = function () { mode = 'empty'; DATA.messages = []; renderEmpty(); };
    document.getElementById('btnDeck').onclick = function () { location.href = 'page.html?v=' + V + '&p=deck'; };

    var orn2 = orn;
    function mountOrn(force) {
      if (!window.ORN || !window.ORN.chat) return;
      if (mounted && !force) return;
      if (mounted && orn2.destroy) { try { orn2.destroy(); } catch (e) {} }
      var bg = document.getElementById('ornBg'), st = document.getElementById('ornStatus');
      if (bg) bg.innerHTML = '';
      if (st) st.innerHTML = '';
      mounted = true;
      orn2 = window.ORN.chat.mount({
        hero: document.getElementById('ornHero'),
        status: st,
        bg: bg,
        data: DATA,
        state: function () { return chatState; },
        clock: clock,
        level: level,
        decode: decode
      }) || { set: function () {} };
      orn2.set(chatState);
      orn = orn2;
      /* 装饰条挂上去之后可视区变矮了，补一次滚到底，否则最后一条审批卡会被吃掉 */
      var sc = document.getElementById('scroll');
      if (sc) sc.scrollTop = sc.scrollHeight;
    }
    mountOrn();
    return { orn: orn };
  }

  /* ---------------- 中控台 ---------------- */
  function buildDeck() {
    document.body.classList.add('deck');
    document.body.insertAdjacentHTML('beforeend',
      '<div class="orn-deck" id="ornDeck"></div>' +
      '<header class="deck-top sec"><span class="brand"><b>坚果</b><i class="mono">/ 中控台</i></span><span class="mono">屏幕 02</span></header>' +
      '<section class="deck-caption"><p class="deck-sub" id="sub">有什么需要我做的吗</p>' +
      '<div class="deck-rows" id="rows"></div>' +
      '<footer class="deck-foot sec"><div class="deck-devices" id="devices"></div><div class="mono" id="model"></div></footer></section>' +
      '<div class="toast" id="toast"></div>');

    var TEXT = {
      idle: ['待命', '有什么需要我做的吗'],
      listen: ['聆听中', '你说，我在听'],
      think: ['思考中', '正在想怎么回答'],
      speak: ['正在说', ''],
      work: ['执行中', '2 个任务在跑 · 约 6 分钟'],
      approve: ['需要确认', '删除 12 个临时文件 · N0ts-laptop']
    };
    var ornDwell = (window.ORN && window.ORN.dwell) || {};
    if (window.ORN && window.ORN.text) Object.assign(TEXT, window.ORN.text);
    var S = { state: 'idle', ambient: false, auto: true, approved: null };
    var listeners = [];
    function emit() { listeners.forEach(function (fn) { fn(S); }); }
    function set(state) { if (state === S.state) return; S.state = state; S.approved = null; emit(); }
    function setAmbient(on) { S.ambient = !!on; document.body.classList.toggle('ambient', S.ambient); emit(); }
    function decide(yes) { S.approved = yes ? 'yes' : 'no'; emit(); setTimeout(function () { set('idle'); }, 1400); }

    var orn = { set: function () {} };
    if (window.ORN && window.ORN.deck) {
      orn = window.ORN.deck.mount({
        canvas: document.getElementById('ornDeck'),
        data: DATA,
        state: function () { return S.state; },
        approved: function () { return S.approved; },
        /* 视觉载体可以主动切状态（比如点语音球进聆听）；会停掉自动演示 */
        set: function (s) { S.auto = false; syncCtl(); set(s); },
        /* 审批卡的按钮也要能拍板 */
        decide: decide,
        clock: clock,
        level: level,
        decode: decode,
        text: TEXT
      }) || { set: function () {} };
    }

    var lastState = null, lastApproved = null, speakTimer = null;
    function render() {
      var st = S.state;
      if (st === lastState && S.approved === lastApproved) return;
      lastState = st; lastApproved = S.approved;
      orn.set(st, S.approved);
      var sub = document.getElementById('sub');
      clearInterval(speakTimer);
      if (st === 'speak') {
        var chars = Array.from(DATA.say), i = 0; sub.textContent = '';
        speakTimer = setInterval(function () { sub.textContent += chars[i++] || ''; if (i >= chars.length) clearInterval(speakTimer); }, 38);
      } else if (st === 'approve' && S.approved) {
        decode(sub, S.approved === 'yes' ? '已允许，继续执行' : '已拒绝');
      } else {
        decode(sub, TEXT[st][1], 380);
      }
      var html = [];
      if (st === 'work') {
        DATA.tasks.forEach(function (k) {
          html.push('<div class="deck-row"><span class="k">task</span><span class="t">' + esc(k.title) + '</span><span class="m">' + esc(k.device) + '</span><span class="pct">' + Math.round(k.progress * 100) + '%</span><span class="m">' + esc(k.eta) + '</span></div>');
        });
      } else if (st === 'approve') {
        var a = DATA.approval;
        html.push('<div class="deck-row ask"><span class="k">run</span><span class="t">' + esc(a.title) + '</span><span class="m">' + esc(a.detail) + '</span><span class="acts"><button class="deck-act yes" data-act="yes"><kbd>A</kbd>允许</button><button class="deck-act" data-act="no"><kbd>D</kbd>拒绝</button></span></div>');
      } else if (st === 'idle') {
        DATA.events.slice(0, 2).forEach(function (e) { html.push('<div class="deck-row old"><span class="k">' + e.t + '</span><span class="t">' + esc(e.text) + '</span></div>'); });
      }
      var rows = document.getElementById('rows');
      rows.innerHTML = html.join('');
      rows.querySelectorAll('.deck-row').forEach(function (r, k) { setTimeout(function () { r.classList.add('in'); }, 80 + k * 80); });
    }
    listeners.push(render);

    document.getElementById('devices').innerHTML = DATA.devices.map(function (d) {
      return '<span class="' + (d.online ? '' : 'off') + '"><i class="dot ' + (d.online ? 'ok' : '') + '"></i>' + esc(d.name) + '</span>';
    }).join('');
    document.getElementById('model').textContent = DATA.model + ' · 额度 ' + Math.round(DATA.quota * 100) + '% · 屏幕 02';

    document.getElementById('rows').addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]');
      if (b) decide(b.dataset.act === 'yes');
    });

    /* 自动演示 */
    var ORDER = ['idle', 'listen', 'think', 'speak', 'work', 'approve', 'idle'];
    if (window.ORN && Array.isArray(window.ORN.order)) ORDER = window.ORN.order;
    var autoTimer = null;
    function schedule() {
      clearTimeout(autoTimer);
      if (!S.auto) return;
      var next = ORDER[(ORDER.indexOf(S.state) + 1) % ORDER.length];
      var wait = ornDwell[next] || (next === 'idle' ? 7000 : 5200);
      autoTimer = setTimeout(function () { if (!S.auto) return; set(next); schedule(); }, wait);
    }
    if (CLEAN) S.auto = false;

    /* 鼠标/键盘唤醒 + 45 秒无操作进挂机 */
    var wakeTimer = null, idleTimer = null;
    function wake() {
      document.body.classList.add('ui-awake');
      clearTimeout(wakeTimer);
      wakeTimer = setTimeout(function () { document.body.classList.remove('ui-awake'); }, 3500);
    }
    function resetIdle() {
      clearTimeout(idleTimer);
      if (S.ambient) setAmbient(false);
      idleTimer = setTimeout(function () { setAmbient(true); }, 45000);
    }
    window.addEventListener('mousemove', wake); window.addEventListener('mousedown', wake);
    window.addEventListener('mousemove', resetIdle); window.addEventListener('keydown', resetIdle);
    document.addEventListener('keydown', function (e) {
      wake();
      var k = e.key.toLowerCase();
      if (k >= '1' && k <= '9' && STATES[Number(k) - 1]) { S.auto = false; syncCtl(); set(STATES[Number(k) - 1].id); }
      else if (k === 'm') setAmbient(!S.ambient);
      else if (k === 't') cycleAccent();
      else if (k === 'h') document.body.classList.toggle('ctl-off');
      else if (k === ' ') { e.preventDefault(); S.auto = !S.auto; syncCtl(); schedule(); }
      else if (k === 'a' && S.state === 'approve') decide(true);
      else if (k === 'd' && S.state === 'approve') decide(false);
    });

    emit(); schedule(); resetIdle();
    /* 截图/调试用：?st=browse 直接停在某个状态 */
    var forced = qs.get('st');
    if (forced && STATES.some(function (s) { return s.id === forced; })) {
      S.auto = false; syncCtl(); set(forced);
    }
    return { S: S, set: set, setAmbient: setAmbient, schedule: schedule, decide: decide };
  }

  /* ---------------- 控制条 ---------------- */
  function buildCtl() {
    var n = Number(V), prev = String(n === 1 ? 10 : n - 1).padStart(2, '0'), next = String(n === 10 ? 1 : n + 1).padStart(2, '0');
    var bar = el('<div class="ctl"></div>');
    var html = '<a class="btn sm ghost mono" href="page.html?v=' + prev + '&p=' + P + '">‹ ' + prev + '</a>' +
      '<span class="mono" style="padding:0 6px">' + V + ' / 10</span>' +
      '<a class="btn sm ghost mono" href="page.html?v=' + next + '&p=' + P + '">' + next + ' ›</a><span class="sep"></span>' +
      '<a class="btn sm ghost" href="page.html?v=' + V + '&p=chat">对话页</a><a class="btn sm ghost" href="page.html?v=' + V + '&p=deck">中控台</a><span class="sep"></span>';
    if (P === 'deck') {
      html += STATES.map(function (s, i) { return '<button data-state="' + s.id + '"><kbd>' + (i + 1) + '</kbd>' + s.label + '</button>'; }).join('') + '<span class="sep"></span>' +
        '<button id="ctlAuto"><kbd>空格</kbd>自动</button><button id="ctlAmbient"><kbd>M</kbd>挂机</button>';
    }
    html += '<button data-theme-btn="dark">深色</button><button data-theme-btn="light">浅色</button><button id="ctlAccent"><kbd>T</kbd>强调色</button><span class="sep"></span><button id="ctlHide"><kbd>H</kbd>隐藏</button>';
    bar.innerHTML = html;
    document.body.appendChild(bar);
    if (CLEAN) document.body.classList.add('ctl-off');

    bar.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.state && window.__deck) { window.__deck.S.auto = false; syncCtl(); window.__deck.set(b.dataset.state); }
      else if (b.id === 'ctlAuto' && window.__deck) { window.__deck.S.auto = !window.__deck.S.auto; syncCtl(); window.__deck.schedule(); }
      else if (b.id === 'ctlAmbient' && window.__deck) window.__deck.setAmbient(!window.__deck.S.ambient);
      else if (b.id === 'ctlAccent') cycleAccent();
      else if (b.id === 'ctlHide') document.body.classList.add('ctl-off');
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-theme-btn],[data-accent-btn]');
      if (!b) return;
      if (b.dataset.themeBtn) applyTheme(b.dataset.themeBtn); else applyAccent(b.dataset.accentBtn);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key.toLowerCase() === 't' && P === 'chat') cycleAccent();
      if (e.key.toLowerCase() === 'h' && P === 'chat') document.body.classList.toggle('ctl-off');
    });
    syncCtl();
  }
  function syncCtl() {
    document.querySelectorAll('[data-theme-btn]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.themeBtn === (root.dataset.theme || 'dark'))); });
    document.querySelectorAll('[data-accent-btn]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.accentBtn === (root.dataset.accent || 'mono'))); });
    document.querySelectorAll('.ctl button[data-state]').forEach(function (b) { b.classList.toggle('on', window.__deck && b.dataset.state === window.__deck.S.state); });
    var a = document.getElementById('ctlAuto'); if (a && window.__deck) a.classList.toggle('on', window.__deck.S.auto);
    var m = document.getElementById('ctlAmbient'); if (m && window.__deck) m.classList.toggle('on', window.__deck.S.ambient);
  }

  window.Render = {
    build: function () {
      extendStates();
      try {
        if (P === 'deck') {
          window.__deck = buildDeck();
        } else {
          buildChat();
        }
      } catch (err) {
        console.error(err);
        var b = document.createElement('pre');
        b.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:99;max-width:60ch;padding:12px;border:1px solid var(--bad);color:var(--bad);font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;background:var(--bg)';
        b.textContent = '这一版渲染出错：\n' + (err && err.stack || err);
        document.body.appendChild(b);
      }
      buildCtl();
      document.title = '方案 ' + V + ' · ' + (P === 'deck' ? '中控台' : '对话页') + (window.ORN ? ' · ' + window.ORN.name : '');
    }
  };
})();
