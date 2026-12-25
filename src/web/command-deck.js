(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };

  /* ---------------- 基础环境与 API ---------------- */
  var TOKEN = (window.n0tsDesktop && window.n0tsDesktop.token)
    || localStorage.getItem('n0ts.token')
    || new URLSearchParams(location.search).get('token')
    || '';
  var urlToken = new URLSearchParams(location.search).get('token');
  if (urlToken) {
    TOKEN = urlToken;
    try { localStorage.setItem('n0ts.token', urlToken); } catch { /* ignore */ }
    try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* ignore */ }
  }
  /* 这个中控台窗口的身份：服务端按它登记「在场」，心跳一断就判定窗口没了、释放麦克风。 */
  var CONSOLE_CLIENT_ID = 'deck-' + Math.random().toString(36).slice(2, 10);
  var desktop = window.n0tsDesktop || null;
  var APPROVAL_KEY = 'n0ts.approvalMode';

  async function api(path, options) {
    options = options || {};
    var headers = Object.assign({}, options.headers || {});
    if (TOKEN) headers.authorization = 'Bearer ' + TOKEN;
    if (options.body !== undefined && typeof options.body !== 'string') {
      headers['content-type'] = 'application/json';
      options.body = JSON.stringify(options.body);
    }
    var response = await fetch(path, Object.assign({}, options, { headers }));
    var data = await response.json().catch(function () { return {}; });
    if (!response.ok) {
      // 后端回的是 { error: { code, message } }，别把整个对象丢给 Error。
      var detail = data.error;
      var message = (detail && typeof detail === 'object' ? detail.message : detail)
        || data.message
        || ('请求失败（HTTP ' + response.status + '）');
      throw new Error(String(message));
    }
    return data;
  }

  function timeText(value) {
    var date = value ? new Date(value) : new Date();
    if (Number.isNaN(date.getTime())) return '—';
    return pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds());
  }

  function shortTime(value) {
    var date = value ? new Date(value) : new Date();
    if (Number.isNaN(date.getTime())) return '—';
    return pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function elapsedText(from) {
    var start = new Date(from || Date.now()).getTime();
    if (!Number.isFinite(start)) return '—';
    var seconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
    var minutes = Math.floor(seconds / 60);
    return pad(minutes) + ':' + pad(seconds % 60);
  }

  function hostOf(url) {
    try { return new URL(url).host || url; } catch { return String(url || '—'); }
  }

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* ---------------- 状态与文案 ---------------- */
  var PHASES = {
    idle:      { label: '待命',     sub: '点击小球，或按住空格' },
    loading:   { label: '正在启动', sub: '语音模型加载中…' },
    listening: { label: '正在聆听', sub: '再点一下结束聆听' },
    thinking:  { label: '正在思考', sub: '正在处理你的请求' },
    speaking:  { label: '正在回答', sub: '点一下小球可以打断' }
  };

  var state = {
    phase: 'idle',
    amp: 0.14,
    typing: false,
    idleTimer: null,
    sheetOpen: false,
    browserOpen: false,
    selectedScreen: '',
    displays: [],
    consoleState: null,
    voice: null,
    /** 首次进入中控台的开机动画只播放一次；语音后台重连不再整屏重播。 */
    bootDismissed: false,
    voiceMode: 'idle',
    voiceEngaged: false,
    voiceEngagedUntil: 0,
    /** 用户点了小球 → 界面停在「等待唤醒词」，麦克风只等唤醒词，不会自动发送。 */
    voiceArmed: false,
    /** 语音模型还在加载：加载完要把「启动中」提示换成「等待唤醒词」。 */
    voiceLoading: false,
    voiceIdleTimer: null,
    lastUserText: '',
    lastAiText: '',
    stream: '',
    micLevel: 0,
    micPeak: 0,
    micSpectrum: [],
    speakPulse: 0,
    lastMicAt: 0,
    voiceThinkTimer: null,
    feed: [],
    feedLive: '',
    feedNote: '',
    feedStreaming: '',
    feedNoteSince: 0,
    requests: 0,
    assistantName: '坚果',
    pendingImages: [],
    pendingFiles: [],
    autoApprove: false,
    quickModel: '',
    idleMemory: { count: null, today: null },
    ops: [],
    opsRun: null,
    opsSuppressed: false,
    drawerTab: 'ops',
    browserCursor: { x: 50, y: 50, typing: '', visible: false }
  };
  // 与外层输入框共用 localStorage 的同一份「本轮权限」；不再各存一份。
  state.autoApprove = readSharedApprovalMode();
  var permissionToggle = make('button', 'permission-toggle');
  permissionToggle.type = 'button';
  permissionToggle.id = 'deckPermission';
  permissionToggle.addEventListener('click', function () { toggleConsolePermission(); });
  syncPermissionUI();

  var DECK = {
    groups: [],
    approvals: [],
    devices: [],
    automations: [],
    activity: [],
    live: null,
    browser: null,
    connected: false,
    config: null,
    selfDevice: '',
    lastTransmission: null
  };

  /* 输入框：和主窗口「对话」页共用 composer.js 的同一个组件。
     组件负责骨架和基础交互（回车发送、粘贴附件、自动长高），
     这里接上中控台自己的业务：发送、语音、附件、斜杠命令。 */
  var deckComposer = window.NutComposer.create({
    layout: 'stack',
    className: 'composer',
    prompt: 'NUT>',
    placeholder: '说点什么…',
    inputId: 'composerInput',
    sendId: 'sendBtn',
    sendClass: 'send',
    sendHTML: '<svg class="ic"><use href="#i-arrow-up"/></svg>',
    mic: true,
    micId: 'micBtn',
    micClass: 'mic',
    micTitle: '按住空格也可以',
    micHTML: '<svg class="ic"><use href="#i-mic"/></svg>',
    attach: true,
    attachId: 'attachBtn',
    attachClass: 'attach',
    attachTitle: '添加图片或文件（也可以直接粘贴/拖进来）',
    fileId: 'composerFile',
    onSend: function () { void sendText(); },
    onMic: function () { onOrb(); },
    onAttach: function (files) {
      collectFiles(files);
      showComposer(true);
    },
    onInput: function () { renderSlash(); },
    // 斜杠命令面板开着的时候回车归它，别顺手把消息发了。
    canSend: function () { return !slashMenu || slashMenu.classList.contains('hidden'); },
  });
  var composerHost = $('#deckComposer');
  if (composerHost) {
    /* 组件自己就是 .composer —— 直接换掉占位 div。
       中间夹一层 div 会打断宽度链：占位 div 是 flex item，宽度按内容收缩，
       里面的 .composer 的 width:100% 就没有可算的百分比基准了。 */
    deckComposer.root.id = 'deckComposer';
    composerHost.replaceWith(deckComposer.root);
  }
  deckComposer.addTool(permissionToggle);

  var els = {
    stage: $('#orbStage'),
    orbWrap: $('#orbWrap'),
    orbBtn: $('#orbBtn'),
    mic: $('#micBtn'),
    input: $('#composerInput'),
    speech: $('#speech'),
    userRow: $('#userRow'),
    userLine: $('#userLine'),
    aiLine: $('#aiLine'),
    label: $('#phaseLabel'),
    sub: $('#phaseSub')
  };

  /* 浏览器里直接打开中控台：手上没有令牌就跟主页面一样，弹个登录框自己登进去。
     登进去后本页和主页面共用 localStorage 里的同一个令牌。 */
  function showDeckLogin(message) {
    var box = $('#deckLogin');
    if (!box) return;
    box.hidden = false;
    var err = $('#deckLoginError');
    if (err) err.textContent = message || '';
    var input = $('#deckTokenInput');
    if (input) setTimeout(function () { input.focus(); }, 80);
  }

  if (!TOKEN) {
    // 没有令牌就没必要等语音链路开机动画了，直接把登录框摆出来。
    hideBoot(0);
    showDeckLogin('');
    setTimeout(function () {
      toast('请先输入密码');
    }, 300);
  }

  var deckLoginForm = $('#deckLoginForm');
  if (deckLoginForm) {
    deckLoginForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var input = $('#deckTokenInput');
      var err = $('#deckLoginError');
      var value = String(input?.value || '').trim();
      if (!value) return;
      if (err) err.textContent = '正在核对密码…';
      api('/api/login', { method: 'POST', body: { token: value } }).then(function () {
        try { localStorage.setItem('n0ts.token', value); } catch { /* ignore */ }
        location.reload();
      }).catch(function (e) {
        if (err) err.textContent = e?.message || '密码不正确';
      });
    });
  }

  /* ---------------- 助手昵称同步 ---------------- */
  function assistantLabel() {
    return state.assistantName || '坚果';
  }

  function applyAssistantName(name) {
    var value = String(name || '').trim() || '坚果';
    state.assistantName = value;
    setText('#brandName', value);
    setText('#focusAiName', value);
    document.title = value + ' · 中控台 — N0TS Command Deck';
    if (els.input) els.input.placeholder = '和' + value + '说点什么…';
    var sheet = $('#historySheet');
    if (sheet && !sheet.classList.contains('hidden')) renderHistory();
  }

  var identityLoadedAt = 0;
  var identityTimer = null;
  async function loadIdentity() {
    if (!TOKEN) return;
    var wait = 5000 - (Date.now() - identityLoadedAt);
    if (wait > 0) {
      if (identityTimer) clearTimeout(identityTimer);
      identityTimer = setTimeout(function () { void loadIdentity(); }, wait);
      return;
    }
    identityLoadedAt = Date.now();
    try {
      var data = await api('/api/bootstrap');
      var harness = data && data.harness;
      applyAssistantName(harness?.name || harness?.persona?.name || '坚果');
    } catch { /* 名称同步失败不影响控制台 */ }
  }

  /* ---------------- 主题：磷光终端 / 北欧冷雾 ----------------
     主题写进本地 localStorage 与软件配置，主窗口、中控台共用同一个 n0ts.theme。
     只剩这两套新版主题，老的以太蓝、瑞士浅蓝已经下线。
     id 仍叫 amber 是为了兼容老配置里的值，实际配色是磷光绿终端。 */
  var THEME_KEY = 'n0ts.theme';
  var DECK_THEMES = [
    { id: 'amber', name: '磷光终端', desc: '黑底磷光绿 · 等宽终端与扫描线', icon: 'i-palette' },
    { id: 'frost', name: '北欧冷雾', desc: '浅色冷灰蓝 · 珍珠小球与白卡', icon: 'i-palette' }
  ];
  /* 老版本存过的 id：dark / ether 归到琥珀，light 归到冷雾，保证升级后不留老页面。 */
  var LEGACY_THEME = { dark: 'amber', ether: 'amber', light: 'frost' };
  function findTheme(id) {
    for (var ti = 0; ti < DECK_THEMES.length; ti++) if (DECK_THEMES[ti].id === id) return DECK_THEMES[ti];
    return null;
  }
  function normalizeTheme(id) {
    if (findTheme(id)) return id;
    return LEGACY_THEME[id] || DECK_THEMES[0].id;
  }
  function themeMetaColor(id) {
    if (id === 'frost') return '#f5f8fc';
    return '#030704';
  }
  function applyTheme(theme, persist) {
    var next = normalizeTheme(theme);
    document.documentElement.dataset.theme = next;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeMetaColor(next));
    // 标签页图标也跟着主题换：暗色磷光牌，浅色冷雾牌
    var fav = document.getElementById('favicon-svg');
    if (fav) fav.setAttribute('href', next === 'frost' ? '/favicon-frost.svg?v=3' : '/favicon.svg?v=3');
    var def = findTheme(next);
    var icon = document.getElementById('themeIcon');
    if (icon && def) icon.innerHTML = '<use href="#' + def.icon + '"/>';
    if (persist) {
      localStorage.setItem(THEME_KEY, next);
      api('/api/config', { method: 'PUT', body: { ui: { theme: next } } }).catch(function () {});
    }
    // 小球内核与招呼语跟着主题走
    window.dispatchEvent(new CustomEvent('n0ts:theme', { detail: { theme: next } }));
    renderThemePicker();
    updateGreeting();
  }
  applyTheme(document.documentElement.dataset.theme || localStorage.getItem(THEME_KEY) || 'amber', false);

  document.getElementById('themeBtn').addEventListener('click', function () {
    var cur = document.documentElement.dataset.theme;
    var next = cur === 'amber' ? 'frost' : 'amber';
    applyTheme(next, true);
    var def = findTheme(next);
    toast('已切换主题：' + (def ? def.name : next));
  });
  var themePickerBtn = document.getElementById('themePickerBtn');
  if (themePickerBtn) {
    themePickerBtn.addEventListener('click', function () {
      openSheet();
      var grid = document.getElementById('themeGrid');
      if (grid && grid.scrollIntoView) grid.scrollIntoView({ block: 'center' });
    });
  }
  window.addEventListener('storage', function (event) {
    if (event.key === 'n0ts.theme' && event.newValue) applyTheme(event.newValue, false);
    if (event.key === APPROVAL_KEY) {
      var auto = event.newValue === 'auto';
      if (auto !== state.autoApprove) {
        setApprovalPreference(auto, { announce: true });
      }
    }
  });

  /* 主题选择器：设置面板里挑主题 */
  function renderThemePicker() {
    var box = document.getElementById('themeGrid');
    if (!box) return;
    var cur = document.documentElement.dataset.theme;
    box.textContent = '';
    DECK_THEMES.forEach(function (def) {
      var btn = make('button', 'theme-card' + (def.id === cur ? ' selected' : ''));
      btn.type = 'button';
      btn.dataset.themeId = def.id;
      var pv = make('span', 'theme-preview pv-' + def.id);
      pv.innerHTML = '<i class="pv-side"></i><i class="pv-bar a"></i><i class="pv-bar b"></i><i class="pv-orb"></i>';
      btn.appendChild(pv);
      btn.appendChild(make('span', 'theme-name', def.name));
      btn.appendChild(make('span', 'theme-desc', def.desc));
      btn.addEventListener('click', function () {
        applyTheme(def.id, true);
        toast('主题已切换：' + def.name);
      });
      box.appendChild(btn);
    });
  }

  /* 招呼语（北欧冷雾主题用）：跟着时间走 */
  function updateGreeting() {
    var el = document.getElementById('themeHello');
    if (!el) return;
    var h = new Date().getHours();
    var word = h < 5 ? '夜深了' : h < 11 ? '早上好' : h < 13 ? '中午好' : h < 18 ? '下午好' : '晚上好';
    var who = document.getElementById('brandName');
    el.textContent = word + '，' + ((who && who.textContent) || 'N0ts');
  }
  setInterval(updateGreeting, 60000);

  /* ---------------- 布局（极简 / 信息流） ---------------- */
  var LAYOUT_KEY = 'n0ts.deck.layout.v2';
  function setLayout(layout, persist) {
    var next = layout === 'dense' ? 'dense' : 'minimal';
    document.documentElement.dataset.layout = next;
    $$('.layout-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.layout === next);
    });
    if (persist) localStorage.setItem(LAYOUT_KEY, next);
    if (next === 'minimal') setTimeout(maybeShowMinimalApproval, 220);
  }
  $$('.layout-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { setLayout(btn.dataset.layout, true); });
  });
  setLayout(document.documentElement.dataset.layout || localStorage.getItem(LAYOUT_KEY) || 'dense', false);

  /* ---------------- 顶栏菜单：次级操作都收在这里 ----------------
     顶栏只留 品牌 / 在办 / 时间 三样，其余按钮点「⋯」才出来。 */
  var menuBtn = $('#menuBtn');
  var topMenu = $('#topMenu');
  function setTopMenu(on) {
    if (!topMenu) return;
    topMenu.hidden = !on;
    if (menuBtn) menuBtn.classList.toggle('active', !!on);
  }
  if (menuBtn && topMenu) {
    menuBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      setTopMenu(topMenu.hidden);
    });
    topMenu.addEventListener('click', function (event) { event.stopPropagation(); });
    document.addEventListener('click', function () { setTopMenu(false); });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') setTopMenu(false);
    });
  }

  /* ---------------- 时钟 / 问候 ---------------- */
  function pad(n) { return n < 10 ? '0' + n : String(n); }

  var deckBootAt = Date.now();

  function tickClock() {
    var now = new Date();
    $('#clock').textContent = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
    $('#date').textContent = (now.getMonth() + 1) + '月' + now.getDate() + '日 · 周' + '日一二三四五六'[now.getDay()];
    var up = $('#uptime');
    if (up) {
      var total = Math.max(0, Math.floor((Date.now() - deckBootAt) / 1000));
      var days = Math.floor(total / 86400);
      var hours = Math.floor((total % 86400) / 3600);
      var mins = Math.floor((total % 3600) / 60);
      up.textContent = (days ? days + 'd ' : '') + pad(hours) + ':' + pad(mins) + ':' + pad(total % 60);
    }
    if (now.getSeconds() === 0) scheduleIdleBriefRender(0);
  }
  tickClock();
  setInterval(tickClock, 1000);

  function greeting() {
    var h = new Date().getHours();
    if (h < 6) return '夜里好';
    if (h < 12) return '上午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }
  els.aiLine.textContent = '我在。';

  /* ---------------- 语音 / 对话（真实链路） ---------------- */
  function setPhase(phase) {
    if (!PHASES[phase]) phase = 'idle';
    state.phase = phase;
    els.stage.dataset.phase = phase;
    els.orbWrap.dataset.phase = phase;
    document.body.dataset.phase = phase;
    els.label.textContent = PHASES[phase].label;
    els.sub.textContent = PHASES[phase].sub;
    els.mic.classList.toggle('listening', phase === 'listening');
    els.mic.setAttribute('aria-pressed', phase === 'listening' ? 'true' : 'false');
    els.speech.classList.toggle('active', phase === 'speaking' || phase === 'thinking');
    var meterLabel = $('#micMeterLabel');
    var meterHint = $('#micMeterHint');
    if (meterLabel) {
      meterLabel.textContent = phase === 'listening' ? 'MIC LIVE'
        : phase === 'thinking' || phase === 'loading' ? 'THINKING'
          : phase === 'speaking' ? 'OUTPUT' : 'MIC IDLE';
    }
    if (meterHint) {
      meterHint.textContent = phase === 'listening' ? '正在收音'
        : phase === 'thinking' || phase === 'loading' ? '思考中'
          : phase === 'speaking' ? '正在回复' : '等待唤醒';
    }
  }

  function setUserLine(text, ghost) {
    if (text) {
      els.userRow.classList.add('show');
      els.userLine.textContent = text;
    } else {
      els.userRow.classList.remove('show');
    }
    els.userRow.classList.toggle('ghost', !!ghost);
  }

  /* ---------------- 聚焦一行 ---------------- */
  function latestFeedItem(role) {
    for (var i = state.feed.length - 1; i >= 0; i -= 1) {
      if (state.feed[i].role === role) return state.feed[i];
    }
    return null;
  }

  function latestFeed(role) {
    var item = latestFeedItem(role);
    return item ? item.text : '';
  }

  function renderFocus() {
    var userText = state.feedLive || latestFeed('user') || '';
    var aiText = state.feedStreaming || latestFeed('assistant') || '我在。';
    var userEl = $('#focusUser');
    var aiEl = $('#focusAi');
    var dots = $('#thinkingDots');
    var aiItem = latestFeedItem('assistant');
    var last = state.feed[state.feed.length - 1];
    var userActive = Boolean(state.feedLive)
      || (!state.feedNote && !state.feedStreaming && last?.role === 'user');
    var aiActive = Boolean(state.feedNote || state.feedStreaming)
      || state.phase === 'speaking'
      || (!state.feedLive && !state.feedNote && !state.feedStreaming && last?.role === 'assistant')
      || (!userText && !last);
    if (userEl) {
      userEl.style.display = userText ? 'flex' : 'none';
      userEl.classList.toggle('active', Boolean(userActive));
    }
    if (aiEl) {
      aiEl.classList.toggle('active', Boolean(aiActive));
      aiEl.classList.toggle('error', Boolean(aiItem && aiItem.error));
    }
    setText('#focusUserText', userText);
    setText('#focusAiText', state.feedNote ? '' : aiText);
    if (dots) dots.hidden = !state.feedNote;
    var count = state.feed.length;
    setText('#historyCount', String(count));
    var pill = $('#historyPill');
    if (pill) pill.classList.toggle('hidden', count === 0);
    var sheet = $('#historySheet');
    if (sheet && !sheet.classList.contains('hidden')) renderHistory();
  }

  function renderHistory() {
    var list = $('#historyList');
    if (!list) return;
    var nodes = state.feed.slice(-40).map(function (message) {
      var row = make('div', 'history-msg' + (message.role === 'user' ? ' me' : '') + (message.error ? ' error' : ''), message.text);
      var who = make('span', 'who', message.role === 'user' ? '你' : assistantLabel());
      row.prepend(who);
      return row;
    });
    list.replaceChildren.apply(list, nodes);
    list.scrollTop = list.scrollHeight;
  }

  function renderFeed() {
    renderFocus();
    scheduleIdleBriefRender(140);
  }

  /* ---------------- 开机动画 ---------------- */
  var bootEl = $('#bootScreen');
  var bootHideTimer = null;

  function setBootText(text, tip) {
    if (!bootEl) return;
    if (text) {
      var status = $('#bootStatusText');
      if (status) status.textContent = text;
    }
    if (tip) {
      var tipNode = $('#bootTip');
      if (tipNode) tipNode.textContent = tip;
    }
  }

  function showBoot(text, tip) {
    if (!bootEl || state.bootDismissed) return;
    if (bootHideTimer) {
      clearTimeout(bootHideTimer);
      bootHideTimer = null;
    }
    bootEl.classList.remove('done');
    // 加载期间小球下方的状态文字和聚焦行不该跟着渲染，否则和开机动画叠在一起看不清。
    document.body.classList.add('booting');
    setBootText(text, tip);
  }

  function hideBoot(delay) {
    if (!bootEl) return;
    if (bootHideTimer) clearTimeout(bootHideTimer);
    bootHideTimer = setTimeout(function () {
      bootEl.classList.add('done');
      document.body.classList.remove('booting');
      state.bootDismissed = true;
    }, Math.max(0, delay || 0));
  }

  setTimeout(function () { hideBoot(0); }, 30000);


  function feedPush(message) {
    if (!message || !message.id) return;
    var fallback = message.images?.length ? '（图片）' : (message.files?.length ? '（文件）' : '');
    var item = {
      id: message.id,
      role: message.role === 'user' ? 'user' : 'assistant',
      text: String(message.text || fallback || ''),
      error: message.kind === 'error',
      at: message.at || new Date().toISOString(),
    };
    var index = state.feed.findIndex(function (entry) { return entry.id === item.id; });
    if (index >= 0) state.feed[index] = item;
    else state.feed.push(item);
    if (state.feed.length > 40) state.feed = state.feed.slice(-40);
  }

  var typeTimer = null;
  function typeOut(text, done) {
    clearInterval(typeTimer);
    state.typing = true;
    els.speech.classList.add('typing');
    els.aiLine.textContent = '';
    if (state.phase !== 'speaking') setPhase('speaking');
    var chars = Array.from(String(text || ''));
    var i = 0;
    typeTimer = setInterval(function () {
      els.aiLine.textContent += chars[i] || '';
      state.speakPulse = 0.55 + Math.random() * 0.45;
      i += 1;
      if (i >= chars.length) {
        clearInterval(typeTimer);
        state.typing = false;
        els.speech.classList.remove('typing');
        if (done) done();
      }
    }, 22);
  }

  function interrupt() {
    clearInterval(typeTimer);
    clearTimeout(state.idleTimer);
    state.typing = false;
    els.speech.classList.remove('typing', 'active');
    endVoiceEngagementVisuals();
    state.feedLive = '';
    state.feedStreaming = '';
    setUserLine('', false);
    setPhase('idle');
    renderFeed();
  }

  /* 后台 KWS 常驻监听，但前端只在「唤醒/PTT 已触发」的交互窗口里消费电平和转写。 */
  function clearVoiceIdleTimer() {
    if (state.voiceIdleTimer) clearTimeout(state.voiceIdleTimer);
    state.voiceIdleTimer = null;
  }

  function resetVoiceMeter() {
    state.micLevel = 0;
    state.micPeak = 0;
    state.micSpectrum = [];
    state.lastMicAt = 0;
  }

  function voiceEngagedNow() {
    if (!state.voiceEngaged) return false;
    if (state.voiceEngagedUntil && Date.now() >= state.voiceEngagedUntil && state.phase === 'listening') return false;
    return true;
  }

  function endVoiceEngagementVisuals() {
    clearVoiceIdleTimer();
    state.voiceArmed = false;
    state.voiceEngaged = false;
    state.voiceEngagedUntil = 0;
    resetVoiceMeter();
    if (state.phase === 'listening') {
      state.feedLive = '';
      state.feedStreaming = '';
      setUserLine('', false);
      setPhase('idle');
      renderFeed();
    }
  }

  function scheduleVoiceIdle(until) {
    clearVoiceIdleTimer();
    if (!(until > Date.now())) return;
    var token = until;
    state.voiceIdleTimer = setTimeout(function () {
      state.voiceIdleTimer = null;
      if (state.voiceEngagedUntil !== token) return;
      endVoiceEngagementVisuals();
    }, Math.max(0, until - Date.now()) + 30);
  }

  function wakeVoiceVisuals(until) {
    clearVoiceIdleTimer();
    state.voiceEngaged = true;
    state.voiceEngagedUntil = until && until > Date.now() ? until : 0;
    if (state.voiceEngagedUntil) scheduleVoiceIdle(state.voiceEngagedUntil);
  }

  function applyVoiceState(voice) {
    if (!voice || typeof voice !== 'object') return;
    state.voice = voice;
    var capabilities = voice.capabilities || {};
    var rawPhase = voice.phase || (voice.running ? 'listening' : 'idle');
    if (rawPhase === 'error') rawPhase = 'idle';
    if (voice.ptt) rawPhase = 'listening';
    var engaged = Boolean(voice.engaged || voice.ptt || rawPhase === 'loading' || rawPhase === 'thinking' || rawPhase === 'speaking');
    var armed = state.voiceArmed === true;
    var until = engaged ? Date.parse(voice.engagedUntil || '') : NaN;
    state.voiceEngaged = engaged;
    state.voiceEngagedUntil = engaged && Number.isFinite(until) && until > Date.now() ? until : 0;
    clearVoiceIdleTimer();
    if (state.voiceEngagedUntil) scheduleVoiceIdle(state.voiceEngagedUntil);
    if (!engaged && !armed) {
      resetVoiceMeter();
      if (state.phase === 'listening') {
        state.feedLive = '';
        state.feedStreaming = '';
        setUserLine('', false);
      }
    }
    // 后台引擎就绪时 phase 仍是 listening；待机界面不显示「正在聆听/LIVE」。
    // 用户自己点了小球（armed）时，保持「等待唤醒词」的界面状态。
    var phase = engaged || rawPhase !== 'listening' ? rawPhase : (armed ? 'listening' : 'idle');
    if (rawPhase === 'loading') {
      showBoot('正在加载本地语音模型…', '首次启动约 15–20 秒，请稍等');
    } else if (rawPhase === 'listening') {
      hideBoot(600);
    } else if (rawPhase === 'thinking' || rawPhase === 'speaking') {
      hideBoot(0);
    } else if (!voice.enabled) {
      hideBoot(1800);
    } else {
      hideBoot(2200);
    }
    if (phase === 'speaking') {
      setPhase('speaking');
    } else if (phase === 'thinking') {
      setPhase('thinking');
    } else if (phase === 'loading') {
      setPhase('loading');
      state.feedNote = 'AI 正在激活…';
      state.feedNoteSince = 0;
      renderFeed();
    } else if (phase === 'listening') {
      if (state.feedNote === 'AI 正在激活…') {
        state.feedNote = '';
        renderFeed();
        if (!state.feed.length) void loadChat();
      }
      // 语音引擎回到 listening 时，不要打断正在进行的 AI 回合。
      // 但必须允许从「loading」切出来：模型加载完还停在「正在启动」是错的。
      if (voice.ptt || (state.phase !== 'thinking' && state.phase !== 'speaking')) {
        setPhase('listening');
      }
    } else if (state.phase !== 'thinking' && state.phase !== 'speaking' && (state.phase !== 'loading' || !engaged)) {
      setPhase('idle');
    }
    if (!voice.enabled && state.phase !== 'thinking' && state.phase !== 'speaking') {
      setPhase('idle');
      els.sub.textContent = '监听已暂停，点一下小球恢复';
    } else if (voice.consoleOpen === true && voice.consoleActive !== true) {
      // 窗口失焦：麦克风还热着，但这一路不接收任何语音，得让用户知道。
      els.sub.textContent = '窗口失焦，暂不接收语音 · 点一下这里继续';
    } else if (phase === 'listening') {
      els.sub.textContent = voice.ptt
        ? '正在听，说完自动发送；再点一下取消'
        : (armed ? '请说唤醒词「' + (voice.wakeWord || '小坚果') + '」' : '说「' + (voice.wakeWord || '小坚果') + '」或点小球说话');
    }
    // 模型加载完：之前提示的「启动中」要换成「等待唤醒词」，否则一直停在旧提示上。
    if (state.voiceLoading && rawPhase !== 'loading') {
      state.voiceLoading = false;
      if (armed) {
        state.feedLive = '请说唤醒词「' + (voice.wakeWord || '小坚果') + '」…';
        setUserLine('等待唤醒词…', true);
        renderFeed();
      }
    }
    var stt = voice.engine && voice.engine !== 'none'
      ? (voice.engine === 'system' ? 'System.Speech' : voice.engine)
      : (capabilities.ptt ? '可用' : '不可用');
    var tts = voice.ttsProvider === 'system' ? '系统朗读' : ('Edge · ' + (voice.edgeVoice || '晓晓').replace(/^zh-CN-/, '').replace(/Neural$/, ''));
    setText('#voiceStt', stt);
    setText('#voiceTts', tts);
    setText('#voiceWake', '“' + (voice.wakeWord || '小坚果') + '”');
    setText('#voiceLatency', voice.ptt ? 'PTT' : (engaged && rawPhase === 'listening' ? 'LIVE' : '—'));
    setText('#orbCaptionText', 'STT ' + (capabilities.ptt ? 'READY' : 'OFF') + ' · TTS ' + (voice.ttsProvider === 'system' ? 'SYSTEM' : 'EDGE') + ' · WAKE ' + (voice.wakeWord || '—'));
    var dot = $('#voiceDot');
    // 设置页小圆点只表示引擎就绪，是静态状态；它没有循环动画。
    if (dot) dot.classList.toggle('on', Boolean(capabilities.ptt || voice.running));
    var label = $('#voiceStateLabel');
    if (label) label.textContent = voice.ptt ? 'PTT' : (phase || 'idle').toUpperCase();
    if (!capabilities.ptt && !capabilities.wake) {
      els.mic.title = voice.reason || '当前设备没有可用的语音识别';
      els.sub.textContent = '当前语音不可用，可直接输入文字';
    } else {
      els.mic.title = '点击开始 / 结束语音';
    }
    if (voice.lastError && voice.lastError !== state.lastVoiceError) {
      state.lastVoiceError = voice.lastError;
      toast(voice.lastError);
    }
    if (phase !== 'loading' && state.feedNote === 'AI 正在激活…') {
      state.feedNote = '';
      state.feedNoteSince = 0;
      renderFeed();
    }
    syncVoiceSettings();
    scheduleIdleBriefRender(80);
    var warmReply = String(voice.wakeReply ?? '在的').trim();
    // 唤醒应答只用本机合成并提前缓存在内存；不把应答文案送到在线 Edge 服务。
    if (warmReply && voice.enabled !== false && TOKEN) warmConsoleSpeech(warmReply, voice, { local: true });
  }

  function syncVoiceSettings() {
    var voice = state.voice;
    var toggle = $('#toggleVoiceEnabled');
    if (toggle && document.activeElement !== toggle) toggle.checked = Boolean(voice?.enabled);
    var input = $('#voiceWakeInput');
    if (input && document.activeElement !== input) input.value = voice?.wakeWord || assistantLabel();
    var replyInput = $('#voiceWakeReplyInput');
    if (replyInput && document.activeElement !== replyInput) replyInput.value = voice?.wakeReply ?? '在的';
    var chatToggle = $('#toggleVoiceChat');
    if (chatToggle && document.activeElement !== chatToggle) chatToggle.checked = Boolean(voice?.chatEnabled);
    var deviceSelect = $('#voiceDeviceSelect');
    if (deviceSelect && document.activeElement !== deviceSelect) deviceSelect.value = voice?.inputDeviceSetting || '';
    var hint = $('#voiceSettingsHint');
    if (hint) {
      if (!voice) {
        hint.textContent = '正在读取语音状态…';
      } else if (!voice.enabled) {
        hint.textContent = '常驻监听已关闭；小球和空格说话仍然可用。';
      } else if (voice.running) {
        var heard = voice.lastHeard ? ' · 最近识别：' + voice.lastHeard : '';
        var mic = voice.inputDevice ? ' · 麦克风：' + voice.inputDevice : '';
        var warm = voice.asrReady === false ? ' · 整句识别后台加载中' : '';
        var warning = voice.lastWarning ? ' · ' + voice.lastWarning : '';
        hint.textContent = '已开启，正在监听唤醒词「' + (voice.wakeWord || '—') + '」' + mic + warm + warning + heard;
      } else {
        hint.textContent = '已开启但未监听：' + (voice.lastError || voice.reason || '请检查麦克风权限');
      }
    }
  }

  function setText(selector, value) {
    var node = $(selector);
    if (node) node.textContent = value;
  }

  async function refreshVoice() {
    try { applyVoiceState(await api('/api/voice/status')); } catch { /* 保持界面可用 */ }
  }

  var presenceTimer = null;
  /* 中控台页面持续报心跳（12 秒租约，3 秒一次）；桌面版先从主进程同步原生窗口的
     真实 open/focused 状态，避免最小化/失焦被页面误判，同时不依赖主进程定时器的续租。 */
  var presenceOwner = true;

  function reportConsolePresence(open, focused) {
    if (!TOKEN || !presenceOwner) return;
    if (desktop?.isDesktop) {
      if (typeof desktop.consoleWindowPresence !== 'function') return;
      try {
        var native = desktop.consoleWindowPresence();
        if (!native) return;
        open = native.open === true;
        focused = native.focused === true;
      } catch { return; }
    }
    api('/api/voice/console', {
      method: 'POST',
      // keepalive：页面正在卸载时，这个请求也要能发出去，否则只剩心跳超时兜底。
      keepalive: true,
      body: { open: open, focused: focused, clientId: CONSOLE_CLIENT_ID },
    }).catch(function () {});
  }

  /**
   * 在场心跳：服务端按心跳判定中控台是否还在。
   * 窗口被关掉、崩溃、进程被杀时没人会来「报我关了」，只能靠心跳超时自己收手。
   */
  function startPresenceHeartbeat() {
    if (!presenceOwner || presenceTimer) return;
    presenceTimer = setInterval(function () {
      reportConsolePresence(true, !document.hidden && document.hasFocus());
    }, 3000);
  }

  async function ensureConsoleVoice() {
    try {
      var status = await api('/api/voice/status');
      // 中控台是唯一语音入口：绝不能开「听到什么发什么」，必须先喊唤醒词。
      // continuous（唤醒后能不能连续对话）交给设置页，这里不替用户改。
      if (status.chatEnabled !== true || status.directChat === true) {
        var result = await api('/api/voice/config', {
          method: 'PUT',
          body: { chatEnabled: true, directChat: false },
        });
        applyVoiceState(result);
      } else {
        applyVoiceState(status);
      }
    } catch {
      /* 语音不可用时仍然可以文字聊天 */
    }
  }

  async function loadVoiceDevices() {
    try {
      var data = await api('/api/voice/devices');
      var select = $('#voiceDeviceSelect');
      if (!select) return;
      var current = state.voice?.inputDeviceSetting || '';
      var options = [{ value: '', label: '跟随 Windows 默认' }].concat((data.devices || []).map(function (device) {
        return { value: device.alt || device.name, label: device.name };
      }));
      select.replaceChildren(...options.map(function (option) {
        var node = document.createElement('option');
        node.value = option.value;
        node.textContent = option.label;
        return node;
      }));
      select.value = current;
    } catch {
      /* 设备列表失败不影响语音 */
    }
  }

  async function startVoice() {
    if (!TOKEN) return toast('请从坚果助手软件内打开中控台');
    reportConsolePresence(true, true);
    if (state.voice?.ptt) {
      await stopVoice();
      return;
    }
    if (state.phase === 'speaking') await stopConversation();
    wakeVoiceVisuals(0);
    resetVoiceMeter();
    state.voiceArmed = true;
    try {
      var status = await api('/api/voice/status');
      state.voiceLoading = status.phase === 'loading';
      if (status.phase === 'loading') {
        // 模型还在加载：加载遮罩已经占着中间那行字，别再叠一行提示上去。
        applyVoiceState(status);
        state.feedLive = '';
        setUserLine('语音模型启动中…', true);
      } else if (!status.running) {
        // 常驻监听没跑起来（引擎不支持唤醒词或被禁用）：这时才退回一次按键说话兜底。
        applyVoiceState(await api('/api/voice/arm', { method: 'POST' }));
        state.feedLive = '正在听，请说…';
        setUserLine('正在聆听…', true);
      } else {
        applyVoiceState(status);
        state.feedLive = '请说唤醒词「' + (status.wakeWord || '小坚果') + '」…';
        setUserLine('等待唤醒词…', true);
      }
      renderFeed();
      setPhase('listening');
    } catch (err) {
      endVoiceEngagementVisuals();
      state.feedLive = '';
      renderFeed();
      setPhase('idle');
      setUserLine(state.lastUserText, false);
      toast(err.message || '语音识别不可用');
    }
  }

  /**
   * 按住说话（空格键）：按下开始、松开结束。
   * 这是明确的「按住」手势，所以可以直接说话、不用喊唤醒词；
   * 小球按钮是另一套语义：进入「等待唤醒词」，绝不自动发送。
   */
  async function startPushToTalk() {
    if (!TOKEN) return toast('请从坚果助手软件内打开中控台');
    reportConsolePresence(true, true);
    if (state.voice?.ptt) return;
    wakeVoiceVisuals(0);
    resetVoiceMeter();
    state.voiceArmed = false;
    state.feedLive = '正在听，请说…';
    renderFeed();
    setUserLine('正在聆听…', true);
    setPhase('listening');
    try {
      applyVoiceState(await api('/api/voice/ptt', { method: 'POST' }));
    } catch (err) {
      endVoiceEngagementVisuals();
      state.feedLive = '';
      renderFeed();
      setPhase('idle');
      setUserLine(state.lastUserText, false);
      toast(err.message || '语音识别不可用');
    }
  }

  async function stopVoice() {
    // 有按键说话在跑时，先等 VAD 把最后一句收尾，否则最后一句会被截掉。
    if (state.voice?.ptt) {
      await new Promise(function (resolve) { setTimeout(resolve, 800); });
      try {
        applyVoiceState(await api('/api/voice/ptt', { method: 'POST', body: { action: 'stop' } }));
      } catch {
        endVoiceEngagementVisuals();
      }
    }
    // 退出「我在听」的界面状态；麦克风仍在等唤醒词，不主动关掉。
    endVoiceEngagementVisuals();
    state.feedLive = '';
    renderFeed();
    setPhase('idle');
    setUserLine(state.lastUserText, false);
  }

  var consoleTtsAudio = null;
  var systemVoiceNotified = false;
  var audioUnlocked = false;
  var ttsQueue = [];
  var ttsPlaying = false;
  var ttsGeneration = 0;
  var ttsServerBroken = false;
  var TTS_CACHE_LIMIT = 24;
  var ttsBlobCache = new Map();
  var ttsPrefetching = new Map();

  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      var ctx = new AudioCtx();
      ctx.resume().catch(function () {});
      var buffer = ctx.createBuffer(1, 1, 22050);
      var source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
      setTimeout(function () { ctx.close().catch(function () {}); }, 200);
    } catch { /* ignore */ }
  }

  function speakSystem(text, test, onDone) {
    if (!('speechSynthesis' in window)) {
      if (onDone) onDone();
      return false;
    }
    try {
      var utterance = new SpeechSynthesisUtterance(String(text || ''));
      utterance.lang = 'zh-CN';
      utterance.rate = 1;
      var voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      // 优先使用操作系统自带语音；不要为了即时应答挑一个需要联网的浏览器远端音色。
      var isZh = function (item) { return /^zh([-_]CN)?/i.test(item.lang || ''); };
      var voice = voices.find(function (item) { return item.localService && isZh(item); })
        || voices.find(function (item) { return item.localService; })
        || voices.find(isZh);
      if (voice) utterance.voice = voice;
      var finished = false;
      var finish = function () {
        if (finished) return;
        finished = true;
        if (onDone) onDone();
        if (!ttsPlaying && state.phase === 'speaking') {
          setPhase(state.voice?.running ? 'listening' : 'idle');
        }
      };
      utterance.onend = finish;
      utterance.onerror = function () {
        finish();
        if (test) toast('系统语音播放失败');
      };
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      if (onDone) onDone();
      return false;
    }
  }

  function cleanupTtsAudio() {
    if (!consoleTtsAudio) return;
    try { consoleTtsAudio.pause(); } catch { /* ignore */ }
    try { URL.revokeObjectURL(consoleTtsAudio.src); } catch { /* ignore */ }
    consoleTtsAudio = null;
  }

  function ttsCacheKey(text, voiceName, rate, local) {
    return (local ? 'local' : String(voiceName || 'zh-CN-XiaoxiaoNeural'))
      + '|' + Number(rate ?? 8) + '|' + String(text || '');
  }

  /** 音频按「本地/在线 + 音色 + 语速 + 文本」缓存；唤醒短应答只用本地 WAV 并提前预热。 */
  function fetchTtsBlob(text, voiceName, rate, local) {
    var key = ttsCacheKey(text, voiceName, rate, local);
    if (ttsBlobCache.has(key)) {
      var hit = ttsBlobCache.get(key);
      ttsBlobCache.delete(key);
      ttsBlobCache.set(key, hit);
      return Promise.resolve(hit);
    }
    if (ttsPrefetching.has(key)) return ttsPrefetching.get(key);
    var controller = new AbortController();
    var watchdog = setTimeout(function () { controller.abort(); }, 20000);
    var task = fetch('/api/voice/tts', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify(local
        ? { text: text, local: true, rate: rate }
        : { text: text, voice: voiceName, rate: rate }),
    }).then(async function (response) {
      if (!response.ok) {
        if (!local && response.status === 502) ttsServerBroken = true;
        throw new Error('语音合成失败（HTTP ' + response.status + '）');
      }
      var blob = await response.blob();
      if (!blob || !blob.size) throw new Error('语音合成没有返回音频');
      ttsBlobCache.set(key, blob);
      while (ttsBlobCache.size > TTS_CACHE_LIMIT) ttsBlobCache.delete(ttsBlobCache.keys().next().value);
      return blob;
    }).finally(function () {
      clearTimeout(watchdog);
      ttsPrefetching.delete(key);
    });
    ttsPrefetching.set(key, task);
    return task;
  }

  function warmConsoleSpeech(text, voice, options) {
    var local = options?.local === true;
    if (!TOKEN || !text) return false;
    if (!local && (ttsServerBroken || voice?.ttsProvider === 'system')) return false;
    var voiceName = local ? 'local' : (voice?.edgeVoice || 'zh-CN-XiaoxiaoNeural');
    var rate = voice?.edgeRate ?? 8;
    var key = ttsCacheKey(text, voiceName, rate, local);
    if (!ttsBlobCache.has(key) && !ttsPrefetching.has(key)) {
      fetchTtsBlob(text, voiceName, rate, local).catch(function () {});
    }
    return true;
  }

  function finishTtsItem(generation, item) {
    if (generation !== ttsGeneration) return;
    ttsPlaying = false;
    if (!ttsQueue.length) {
      if (state.phase === 'speaking') setPhase(state.voice?.running ? 'listening' : 'idle');
      // 真正播完才回执；带 speechId，旧的 onended 不会误结束后面的新回复。
      if (item && item.speechId && TOKEN) {
        api('/api/voice/spoken', { method: 'POST', body: { speechId: item.speechId } }).catch(function () {});
      }
    }
    pumpTts();
  }

  function useSystemVoice(value, test, generation, item, quiet) {
    var used = speakSystem(value, test, function () { finishTtsItem(generation, item); });
    if (!used) {
      finishTtsItem(generation, item);
      toast('语音播放失败，请检查系统音频输出');
      return;
    }
    if (test) toast('已使用系统语音试听');
    else if (!quiet && !systemVoiceNotified) {
      systemVoiceNotified = true;
      toast('Edge TTS 不可用，已切换系统语音');
    }
  }

  async function playTtsItem(item, generation) {
    var value = item.text;
    if (!TOKEN) {
      useSystemVoice(value, item.test, generation, item);
      if (item.test) toast('浏览器预览：已使用系统语音试听');
      return;
    }
    var wantLocal = item.local === true;
    if (!wantLocal && (ttsServerBroken || state.voice?.ttsProvider === 'system')) {
      useSystemVoice(value, item.test, generation, item);
      return;
    }
    var voiceName = wantLocal ? 'local' : (state.voice?.edgeVoice || 'zh-CN-XiaoxiaoNeural');
    var rate = state.voice?.edgeRate ?? 8;
    var key = ttsCacheKey(value, voiceName, rate, wantLocal);
    var blob = ttsBlobCache.get(key) || null;
    if (!blob && wantLocal) {
      // 本地应答还没生成好：先用浏览器所在系统的本机语音立刻出声，同时后台预热本地 WAV。
      warmConsoleSpeech(value, state.voice, { local: true });
      useSystemVoice(value, item.test, generation, item, true);
      return;
    }
    if (!blob) {
      try {
        blob = await fetchTtsBlob(value, voiceName, rate, false);
      } catch (err) {
        if (generation !== ttsGeneration) return;
        useSystemVoice(value, item.test, generation, item);
        return;
      }
    }
    if (generation !== ttsGeneration) return;
    var fallbackUsed = false;
    var fallback = function () {
      if (fallbackUsed) return;
      fallbackUsed = true;
      useSystemVoice(value, item.test, generation, item, wantLocal);
    };
    try {
      var url = URL.createObjectURL(blob);
      var audio = new Audio(url);
      consoleTtsAudio = audio;
      audio.onplaying = function () { if (item.test) toast('正在播放试听语音…'); };
      audio.onended = function () {
        if (consoleTtsAudio !== audio) return;
        cleanupTtsAudio();
        finishTtsItem(generation, item);
      };
      audio.onerror = function () {
        if (consoleTtsAudio !== audio) return;
        cleanupTtsAudio();
        fallback();
      };
      await audio.play();
    } catch (err) {
      if (generation !== ttsGeneration) return;
      cleanupTtsAudio();
      fallback();
    }
  }

  function pumpTts() {
    if (ttsPlaying || !ttsQueue.length) return;
    var item = ttsQueue.shift();
    ttsPlaying = true;
    var generation = ++ttsGeneration;
    void playTtsItem(item, generation);
  }

  function playConsoleSpeech(text, options) {
    var value = String(text || '').trim();
    if (!value) return;
    options = options || {};
    var test = Boolean(options.test);
    if (test) stopConsoleSpeech();
    ttsQueue.push({
      text: value,
      test: test,
      ack: options.ack === true,
      local: options.local === true || options.ack === true,
      speechId: options.speechId || '',
    });
    pumpTts();
  }

  function stopConsoleSpeech() {
    ttsGeneration += 1;
    ttsQueue = [];
    ttsPlaying = false;
    cleanupTtsAudio();
    try { window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
  }

  async function stopConversation() {
    stopConsoleSpeech();
    try { await api('/api/chat/stop', { method: 'POST', body: { sid: 'main' } }); } catch { /* ignore */ }
    try { await api('/api/voice/interrupt', { method: 'POST', body: {} }); } catch { /* ignore */ }
    interrupt();
  }

  async function toggleListening() {
    var running = Boolean(state.voice?.running);
    try {
      var result = await api('/api/voice/config', { method: 'PUT', body: { enabled: !running } });
      applyVoiceState(result);
      if (!result.enabled) {
        setUserLine('', false);
        setPhase('idle');
        els.sub.textContent = '监听已暂停，点一下小球恢复';
        toast('语音监听已暂停');
      } else {
        toast(result.running ? '语音监听已开启' : '语音监听启动失败：' + (result.lastError || result.reason || ''));
      }
    } catch (err) {
      toast(err.message || '切换监听失败', true);
    }
  }

  function onOrb() {
    unlockAudio();
    if (state.phase === 'speaking' || state.phase === 'thinking') {
      stopConversation();
      return;
    }
    if (state.voice?.ptt || state.voiceArmed) {
      stopVoice();
      return;
    }
    // 点小球 = 进入「等待唤醒词」；真正要送进对话的话必须先喊唤醒词，不会自动发出去。
    startVoice();
  }
  els.orbBtn.addEventListener('click', onOrb);
  els.mic.addEventListener('click', onOrb);

  /* ---------------- 文字输入（默认隐藏；悬停/点击浮出） ---------------- */
  var composerWrap = document.querySelector('.composer-wrap');
  var composerHotzone = $('#composerHotzone');
  var composerHideTimer = null;
  var composerPinned = false;
  var attachmentsBox = $('#composerAttachments');
  var slashMenu = $('#slashMenu');
  var slashItems = [];
  var slashIndex = 0;

  function attachmentsCount() {
    return state.pendingImages.length + state.pendingFiles.length;
  }

  function showComposer(pin) {
    if (!composerWrap) return;
    composerWrap.classList.add('peek');
    if (pin) {
      composerPinned = true;
      document.body.classList.add('composer-open');
    }
    if (composerHideTimer) {
      clearTimeout(composerHideTimer);
      composerHideTimer = null;
    }
    // 输入区一出现，小球能占的高度就变了 —— 重算一次，别让球被挤扁。
    scheduleResizeOrb();
  }

  function hideComposer(force) {
    if (!composerWrap) return;
    if (!force && composerPinned) return;
    composerPinned = false;
    composerWrap.classList.remove('peek');
    document.body.classList.remove('composer-open');
    if (force && document.activeElement === els.input) els.input.blur();
    if (slashMenu) slashMenu.classList.add('hidden');
    scheduleResizeOrb();
  }

  function hideComposerSoon(delay) {
    if (!composerWrap) return;
    if (composerHideTimer) clearTimeout(composerHideTimer);
    var wait = delay || 1400;
    if (composerPinned) wait = Math.max(wait, 2400);
    composerHideTimer = setTimeout(function () {
      if (els.input && els.input.value.trim()) return;
      if (attachmentsCount()) return;
      hideComposer(true);
    }, wait);
  }

  window.addEventListener('pointermove', function (event) {
    var overComposer = composerWrap && composerWrap.contains(event.target);
    var overHotzone = composerHotzone && composerHotzone.contains(event.target);
    // 不再整条底边乱弹，也不点右下角图标：只在滑到左下隐形热区或输入框本身时展开。
    if (overComposer || overHotzone) showComposer(false);
    else hideComposerSoon(1200);
  });
  document.addEventListener('mouseleave', function () { hideComposerSoon(500); });
  window.addEventListener('blur', function () { hideComposerSoon(400); });
  els.input.addEventListener('focus', function () { showComposer(false); });
  els.input.addEventListener('blur', function () {
    hideComposerSoon(600);
    if (slashMenu) slashMenu.classList.add('hidden');
  });
  composerWrap?.addEventListener('pointerdown', function () { showComposer(true); });
  composerHotzone?.addEventListener('pointerenter', function () { showComposer(false); });
  composerHotzone?.addEventListener('pointermove', function () { showComposer(false); });
  composerHotzone?.addEventListener('click', function () { showComposer(false); });
  document.addEventListener('pointerdown', function (event) {
    if (composerHotzone && composerHotzone.contains(event.target)) return;
    if (composerWrap && composerWrap.contains(event.target)) return;
    if (document.activeElement === els.input) els.input.blur();
    if (composerPinned) hideComposer(true);
  }, true);

  function autosizeComposer() {
    // 长高交给共用组件，这里只做一次转发（清空输入框后高度要收回去）。
    if (deckComposer) deckComposer.refresh();
  }

  /* ---- 附件：图片压缩后上传，其他文件直传 ---- */
  function renderAttachments() {
    if (!attachmentsBox) return;
    var nodes = [];
    state.pendingImages.forEach(function (image, index) {
      var item = make('div', 'att-item');
      var img = document.createElement('img');
      img.src = image.url;
      img.alt = image.name || 'image';
      item.appendChild(img);
      var remove = make('button', '', '×');
      remove.type = 'button';
      remove.title = '移除';
      remove.addEventListener('click', function () {
        URL.revokeObjectURL(image.url);
        state.pendingImages.splice(index, 1);
        renderAttachments();
      });
      item.appendChild(remove);
      nodes.push(item);
    });
    state.pendingFiles.forEach(function (file, index) {
      var chip = make('div', 'att-file');
      chip.title = file.name;
      chip.appendChild(make('span', 'att-file-icon', '📎'));
      chip.appendChild(make('span', 'att-file-name', file.name || '文件'));
      var remove = make('button', '', '×');
      remove.type = 'button';
      remove.title = '移除';
      remove.addEventListener('click', function () {
        state.pendingFiles.splice(index, 1);
        renderAttachments();
      });
      chip.appendChild(remove);
      nodes.push(chip);
    });
    attachmentsBox.replaceChildren.apply(attachmentsBox, nodes);
    attachmentsBox.hidden = !nodes.length;
  }

  async function uploadBlob(body, type) {
    var response = await fetch('/api/blobs', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + TOKEN, 'content-type': type || 'application/octet-stream' },
      body: body,
    });
    var data = await response.json().catch(function () { return {}; });
    if (!response.ok || !data.ok) throw new Error(data?.error?.message || '上传失败');
    return data;
  }

  async function addImage(file) {
    if (!TOKEN) return toast('请从坚果助手软件内打开中控台');
    try {
      var blob = file;
      try {
        var bitmap = await createImageBitmap(file);
        var scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close?.();
        var compressed = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.82); });
        if (compressed) blob = compressed;
      } catch { /* 压缩失败就传原图 */ }
      var data = await uploadBlob(await blob.arrayBuffer(), blob.type || file.type || 'image/jpeg');
      if (state.pendingImages.some(function (item) { return item.sha === data.sha; })) return;
      state.pendingImages.push({ sha: data.sha, url: URL.createObjectURL(blob), name: file.name || 'image' });
      renderAttachments();
      showComposer(true);
    } catch (err) {
      toast(err.message || '图片上传失败');
    }
  }

  async function addFile(file) {
    if (!file) return;
    if (file.type && file.type.indexOf('image/') === 0) return addImage(file);
    if (!TOKEN) return toast('请从坚果助手软件内打开中控台');
    try {
      var data = await uploadBlob(await file.arrayBuffer(), file.type || 'application/octet-stream');
      if (state.pendingFiles.some(function (item) { return item.sha === data.sha; })) return;
      state.pendingFiles.push({ sha: data.sha, name: file.name || 'file', size: file.size, type: file.type || '' });
      renderAttachments();
      showComposer(true);
    } catch (err) {
      toast(err.message || '文件上传失败');
    }
  }

  function collectFiles(list) {
    Array.prototype.slice.call(list || []).forEach(function (file) { void addFile(file); });
  }

  function filesFromClipboard(event) {
    return Array.prototype.slice.call(event.clipboardData?.items || [])
      .filter(function (item) { return item.kind === 'file'; })
      .map(function (item) { return item.getAsFile(); })
      .filter(Boolean);
  }

  // 粘贴附件：共用组件已经处理了输入框上的粘贴，这里只兜住整页粘贴。
  document.addEventListener('paste', function (event) {
    if (event.target === els.input) return;
    var files = filesFromClipboard(event);
    if (!files.length) return;
    event.preventDefault();
    files.forEach(function (file) { void addFile(file); });
    showComposer(true);
  });
  document.addEventListener('dragover', function (event) { event.preventDefault(); });
  document.addEventListener('drop', function (event) {
    var files = event.dataTransfer?.files;
    if (!files || !files.length) return;
    event.preventDefault();
    collectFiles(files);
  });

  /* ---- 斜杠命令 ---- */
  async function clearConsoleChat() {
    if (!TOKEN) return toast('请从坚果助手软件内打开中控台');
    try {
      await api('/api/chat/clear', { method: 'POST', body: { sid: 'main' } });
      state.feed = [];
      state.feedLive = '';
      state.feedStreaming = '';
      state.feedNote = '';
      renderFeed();
      toast('对话已清空');
    } catch (err) { toast(err.message || '清空失败'); }
  }

  async function compactConsoleChat() {
    try {
      var result = await api('/api/chat/compact', { method: 'POST' });
      toast(result.compacted ? '已压缩 ' + result.covered + ' 条较早的对话' : '对话还短，不需要压缩');
    } catch (err) { toast(err.message || '压缩失败'); }
  }

  async function toggleConsolePlan() {
    try {
      var current = await api('/api/plan');
      var next = !current.planMode;
      await api('/api/plan', { method: 'POST', body: { planMode: next } });
      toast(next ? '计划模式已开启' : '已退出计划模式');
    } catch (err) { toast(err.message || '切换计划模式失败'); }
  }

  function readSharedApprovalMode() {
    try { return localStorage.getItem(APPROVAL_KEY) === 'auto'; } catch { return false; }
  }

  function syncPermissionUI() {
    if (!permissionToggle) return;
    permissionToggle.classList.toggle('auto', state.autoApprove);
    permissionToggle.textContent = state.autoApprove ? '完全权限' : '需批准';
    permissionToggle.setAttribute('aria-pressed', String(state.autoApprove));
    permissionToggle.title = state.autoApprove
      ? '当前：完全权限（工具调用自动批准，仅当前这一轮；与主窗口同步）'
      : '当前：需批准（敏感工具调用会先问；与主窗口同步）';
  }

  function syncPermissionBackend() {
    if (!TOKEN) return;
    api('/api/voice/permission', {
      method: 'POST',
      body: { autoApprove: state.autoApprove },
    }).catch(function () { /* 心跳会重试；语音发送默认仍是需批准，不会误放行 */ });
  }

  function setApprovalPreference(auto, options) {
    options = options || {};
    state.autoApprove = auto === true;
    if (options.persist) {
      try { localStorage.setItem(APPROVAL_KEY, state.autoApprove ? 'auto' : 'ask'); } catch { /* ignore */ }
    }
    syncPermissionUI();
    syncPermissionBackend();
    scheduleIdleBriefRender(0);
    if (options.announce) toast(state.autoApprove ? '权限已同步：完全权限，本轮工具调用自动批准' : '权限已同步：需批准');
  }

  function toggleConsolePermission() {
    setApprovalPreference(!state.autoApprove, { persist: true, announce: true });
  }

  function exportConsoleChat() {
    if (!state.feed.length) return toast('当前还没有可导出的对话');
    var text = state.feed.map(function (message) {
      return (message.role === 'user' ? '你' : assistantLabel()) + '：' + message.text;
    }).join('\n\n');
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'n0ts-console-' + Date.now() + '.txt';
    link.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
    toast('对话已导出');
  }

  var CONSOLE_COMMANDS = [
    { name: 'stop', hint: '停止当前回合', run: stopConversation },
    { name: 'clear', hint: '清空对话（记忆保留）', run: clearConsoleChat },
    { name: 'compact', hint: '压缩以上对话内容', run: compactConsoleChat },
    { name: 'plan', hint: '进入或退出计划模式', run: toggleConsolePlan },
    { name: 'permission', hint: '切换工具权限', run: toggleConsolePermission },
    { name: 'export', hint: '导出当前对话', run: exportConsoleChat },
    { name: 'help', hint: '查看可用命令', run: function () { toast('可用：/stop /clear /compact /plan /permission /export'); } },
  ];

  function renderSlash() {
    if (!slashMenu) return;
    var value = els.input.value;
    var query = '';
    var searching = value.charAt(0) === '/' && !/\s/.test(value.slice(1));
    if (searching) query = value.slice(1).toLowerCase();
    slashItems = searching
      ? CONSOLE_COMMANDS.filter(function (command) { return command.name.indexOf(query) === 0; })
      : [];
    slashIndex = Math.min(slashIndex, Math.max(0, slashItems.length - 1));
    var nodes = slashItems.map(function (command, index) {
      var item = make('button', 'slash-item' + (index === slashIndex ? ' active' : ''));
      item.type = 'button';
      item.appendChild(make('span', 'slash-name', '/' + command.name));
      item.appendChild(make('span', 'slash-hint', command.hint));
      item.addEventListener('mousedown', function (event) {
        event.preventDefault();
        executeSlash(command);
      });
      return item;
    });
    slashMenu.replaceChildren.apply(slashMenu, nodes);
    slashMenu.classList.toggle('hidden', !nodes.length);
  }

  function executeSlash(command) {
    els.input.value = '';
    autosizeComposer();
    renderSlash();
    command.run();
  }

  async function sendText() {
    var text = els.input.value.trim();
    var images = state.pendingImages.map(function (image) { return image.sha; });
    var files = state.pendingFiles.map(function (file) { return { sha: file.sha, name: file.name }; });
    if (!text && !images.length && !files.length) return toast('说点什么，或者发一张图片/文件');
    if (!TOKEN) return toast('请从坚果助手软件内打开中控台');
    if (state.voice?.ptt) {
      try { await api('/api/voice/ptt', { method: 'POST', body: { action: 'stop' } }); } catch { /* ignore */ }
    }
    var draft = text;
    state.lastUserText = text || '（附件）';
    els.input.value = '';
    autosizeComposer();
    renderSlash();
    hideComposer(true);
    setUserLine(text || '（附件）', false);
    setPhase('thinking');
    try {
      const result = await api('/api/chat/messages', {
        method: 'POST',
        body: {
          sid: 'main',
          text: text,
          images: images,
          files: files,
          interrupt: true,
          autoApprove: state.autoApprove,
        },
      });
      state.pendingImages.forEach(function (image) { URL.revokeObjectURL(image.url); });
      state.pendingImages = [];
      state.pendingFiles = [];
      renderAttachments();
      if (result?.queued) {
        setPhase('idle');
        toast('主机暂时不可达，消息已排队');
      }
    } catch (err) {
      els.input.value = draft;
      autosizeComposer();
      showComposer(true);
      setPhase('idle');
      toast(err.message || '发送失败');
    }
  }

  // 发送、粘贴附件、自动长高、斜杠命令的输入联动，都由共用组件（composer.js）接管。
  els.input.addEventListener('keydown', function (e) {
    var slashOpen = slashMenu && !slashMenu.classList.contains('hidden');
    if (slashOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        slashIndex = (slashIndex + 1) % slashItems.length;
        renderSlash();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        slashIndex = (slashIndex - 1 + slashItems.length) % slashItems.length;
        renderSlash();
        return;
      }
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        if (slashItems[slashIndex]) executeSlash(slashItems[slashIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        slashMenu.classList.add('hidden');
        return;
      }
    }
    if (e.key === 'Escape') {
      e.stopPropagation();
      hideComposer(true);
    }
  });
  autosizeComposer();
  renderAttachments();

  $('#historyPill')?.addEventListener('click', function () {
    renderHistory();
    var sheet = $('#historySheet');
    if (sheet) {
      sheet.classList.remove('hidden');
      sheet.setAttribute('aria-hidden', 'false');
    }
  });
  $('#historyClose')?.addEventListener('click', function () {
    var sheet = $('#historySheet');
    if (sheet) {
      sheet.classList.add('hidden');
      sheet.setAttribute('aria-hidden', 'true');
    }
  });
  $('#historySheet')?.addEventListener('click', function (event) {
    if (event.target === this) {
      this.classList.add('hidden');
      this.setAttribute('aria-hidden', 'true');
    }
  });

  $('#exitBtn')?.addEventListener('click', function () {
    if (desktop?.closeConsole) desktop.closeConsole().catch(function () {});
    else window.close();
  });

  /* ---------------- 键盘 / 全屏 ---------------- */
  function isTypingTarget(el) {
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  window.addEventListener('keydown', function (e) {
    if (e.key === '/' && !isTypingTarget(document.activeElement) && !state.sheetOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      showComposer(true);
      els.input.value = '/';
      autosizeComposer();
      renderSlash();
      els.input.focus();
      return;
    }
    if (e.code === 'Space' && !isTypingTarget(document.activeElement) && !state.sheetOpen) {
      e.preventDefault();
      if (e.repeat) return;
      if (!state.voice?.ptt) startPushToTalk();
      return;
    }
    if ((e.key === 'f' || e.key === 'F') && !isTypingTarget(document.activeElement) && !state.sheetOpen) {
      e.preventDefault();
      toggleFullscreen();
    }
    if ((e.key === 'l' || e.key === 'L') && !isTypingTarget(document.activeElement) && !state.sheetOpen) {
      e.preventDefault();
      setLayout(document.documentElement.dataset.layout === 'dense' ? 'minimal' : 'dense', true);
    }
    if (e.key === 'Escape') {
      if (state.sheetOpen) closeSheet();
      else if (state.browserOpen) closeBrowser();
      else if (state.consoleState?.fullscreen && desktop?.applyConsole) {
        desktop.applyConsole({ fullscreen: false }).then(function (st) {
          if (st) state.consoleState = st;
          syncFsIcon(false);
        }).catch(function () {});
      } else if (document.fullscreenElement) {
        document.exitFullscreen().catch(function () {});
      }
    }
  });

  window.addEventListener('keyup', function (e) {
    if (e.code === 'Space' && !isTypingTarget(document.activeElement)) {
      if (state.voice?.ptt) stopVoice();
    }
  });

  function toggleFullscreen() {
    void toggleConsoleFullscreen();
  }

  function syncFsIcon(active) {
    var on = typeof active === 'boolean'
      ? active
      : (state.consoleState ? Boolean(state.consoleState.fullscreen) : !!document.fullscreenElement);
    $('#fsIcon').innerHTML = '<use href="#' + (on ? 'i-shrink' : 'i-expand') + '"/>';
    $('#fsBtn').title = on ? '退出全屏 (F)' : '全屏 (F)';
  }
  document.addEventListener('fullscreenchange', syncFsIcon);
  $('#fsBtn').addEventListener('click', toggleFullscreen);
  syncFsIcon();

    /* ---------------- Toast ---------------- */
  var toastTimer = null;
  function toast(message) {
    var node = $('#toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove('show'); }, 2800);
  }

  /* ---------------- 实时数据 ---------------- */
  var lastGroupStatus = new Map();
  var lastDeviceOnline = new Map();
  var approvalBaselineDone = false;
  var knownApprovalTx = new Set();
  var shownApprovalTx = new Set();
  var activityKeys = new Set();
  var browserInterval = null;
  var browserFrameInterval = null;
  var browserLogs = [];
  var taskTxSeen = new Set();

  function addActivity(title, detail, tone, key) {
    var signature = key || (title + '|' + detail);
    if (activityKeys.has(signature)) return;
    activityKeys.add(signature);
    if (activityKeys.size > 120) activityKeys.clear();
    DECK.activity.unshift({
      at: new Date().toISOString(),
      title: title,
      detail: detail || '',
      tone: tone || '',
    });
    DECK.activity = DECK.activity.slice(0, 24);
    renderActivity();
  }

  function bumpRequests(count) {
    state.requests += Math.max(1, Number(count) || 1);
    syncCounts();
  }

  function syncCounts() {
    var groups = DECK.groups || [];
    var activeGroups = groups.filter(function (group) { return group.active; }).length;
    var members = [];
    groups.forEach(function (group) { members = members.concat(group.members || []); });
    var activeMembers = members.filter(function (member) { return member.active; }).length;
    if (DECK.live?.main?.active) activeMembers += 1;
    var approvals = DECK.approvals.length;
    var onlineDevices = DECK.devices.filter(function (device) { return device.online !== false; }).length;
    var totalDevices = DECK.devices.length;

    setText('#statTasks', pad(groups.length));
    setText('#statTasksSub', activeGroups + ' 活跃 · ' + Math.max(0, groups.length - activeGroups) + ' 空闲');
    setText('#statAgents', pad(members.length + (DECK.live?.main?.active ? 1 : 0)));
    setText('#statAgentsSub', activeMembers + ' 活跃');
    setText('#reqCount', String(state.requests));
    setText('#statApprovals', pad(approvals));
    setText('#statApSub', approvals ? '等待确认' : '暂无待审');
    setText('#taskCount', pad(groups.length));
    setText('#apCount', pad(approvals));
    setText('#autoCount', pad(DECK.automations.length));
    setText('#deviceCount', onlineDevices + ' / ' + totalDevices);
    setText('#mmTasks', pad(groups.length));
    setText('#mmAgents', pad(members.length + (DECK.live?.main?.active ? 1 : 0)));
    setText('#mmReq', String(state.requests));
    setText('#mmAp', pad(approvals));
    setText('#footerDevices', onlineDevices + '/' + totalDevices + ' 设备');

    var apCount = $('#apCount');
    if (apCount) apCount.classList.toggle('hot', approvals > 0);
    var apEmpty = $('#apEmpty');
    if (apEmpty) apEmpty.hidden = approvals > 0;
    var taskEmpty = $('#taskEmpty');
    if (taskEmpty) taskEmpty.hidden = groups.length > 0;
    renderFloatingLiveCard(groups);

    /* 值班台顶栏：在办几件，有几条卡在等我拍板 */
    var boardTotal = groups.length + DECK.approvals.length + DECK.automations.length;
    var topCount = $('#topCount');
    if (topCount) {
      topCount.textContent = approvals ? approvals + ' 项待确认' : '在办 ' + boardTotal;
      topCount.classList.toggle('urgent', approvals > 0);
    }
    /* 顶栏正中那一行下面的一行小字：正在执行几件 / 累计事件几件 */
    var topSub = $('#topSub');
    if (topSub) {
      var running = groups.filter(function (g) { return g.active; }).length;
      topSub.textContent = '执行 ' + running + ' · 事件 ' + (state.requests || 0);
    }
    renderBoard();
    scheduleIdleBriefRender(60);
  }

  function renderFloatingLiveCard(groups) {
    var card = $('#floatingLiveCard');
    var list = $('#flcList');
    if (!card || !list) return;
    var active = (groups || []).filter(function (g) { return g.active; });
    var approvals = DECK.approvals || [];
    var total = active.length + approvals.length;
    card.classList.toggle('has-items', total > 0);
    setText('#flcCount', String(total));
    if (!total) { list.textContent = ''; return; }
    list.textContent = '';
    approvals.slice(0, 2).forEach(function (item) {
      var btn = make('button', 'flc-row warn');
      btn.type = 'button';
      btn.appendChild(make('em', 'flc-tag', '审批'));
      btn.appendChild(make('span', '', approvalTitle(item)));
      btn.addEventListener('click', function () { showApprovalTransmission(item); });
      list.appendChild(btn);
    });
    active.slice(0, 3).forEach(function (group) {
      var btn = make('button', 'flc-row');
      btn.type = 'button';
      btn.appendChild(make('em', 'flc-tag', statusLabel(group.status)));
      btn.appendChild(make('span', '', group.title || '运行中任务'));
      btn.addEventListener('click', function () { setLayout('dense', true); });
      list.appendChild(btn);
    });
  }

  function statusLabel(status) {
    return {
      idle: '排队', running: '执行中', waiting: '待决策', review: '待验收',
      blocked: '卡住', done: '已完成', cancelled: '已取消', failed: '失败',
      queued: '排队', awaiting_approval: '待审批', succeeded: '已完成', timeout: '超时', rejected: '已拒绝',
    }[status] || status || '未知';
  }

  function statusTone(status) {
    if (status === 'running') return 'live';
    if (['idle', 'queued', 'waiting', 'awaiting_approval', 'review'].includes(status)) return 'queued';
    return '';
  }

  function taskProgress(group) {
    var members = group.members || [];
    var member = members[0] || {};
    var rounds = Number(member.rounds) || 0;
    var max = Math.max(1, Number(member.maxRounds) || 6);
    if (['done', 'review', 'succeeded'].includes(group.status)) return 100;
    if (group.status === 'running') return clamp(Math.round((rounds / max) * 100) || 18, 8, 92);
    if (group.status === 'waiting') return clamp(Math.round((rounds / max) * 100) || 35, 12, 88);
    if (['idle', 'queued'].includes(group.status)) return 6;
    return 0;
  }

  /* ---------------- 值班台：在办 ----------------
     左栏是一列需要盯着的事情，按紧急度排：
     待确认 → 正在浏览 → 执行中的任务 → 自动化。 */
  function dotBar(progress, total) {
    var n = total || 26;
    var on = Math.round(clamp(Number(progress) || 0, 0, 1) * n);
    var box = make('div', 'bi-bar');
    for (var i = 0; i < n; i++) box.appendChild(make('i', i < on ? 'on' : ''));
    return box;
  }

  function boardItems() {
    var items = [];
    (DECK.approvals || []).forEach(function (item) {
      items.push({
        k: 'approval', tag: '待确认', title: approvalTitle(item),
        cmd: argsSummary(item.args), pulse: true, act: item,
        meta: (item.kind === 'task' ? '任务' : '工具') + ' · ' + shortTime(item.at)
      });
    });
    var browser = DECK.browser;
    if (browser && browser.url && browser.url !== 'about:blank') {
      items.push({
        k: 'live', tag: '正在浏览', title: hostOf(browser.url),
        meta: (browser.loading ? '加载中' : '实时画面') + ' · ' + (browser.title || 'AI 正在网页上操作'),
        bar: browser.loading ? 0.3 : 0.75, open: 'browser'
      });
    }
    (DECK.groups || []).forEach(function (group) {
      var member = (group.members || [])[0] || {};
      var meta = [group.device || '本机', group.engineLabel || '内置'];
      if (member.rounds) meta.push(member.rounds + '/' + (member.maxRounds || '—') + ' 轮');
      else if (group.activeMembers) meta.push(group.activeMembers + ' 个执行中');
      items.push({
        k: 'task', tag: statusLabel(group.status), title: group.title || '未命名任务',
        sub: group.lastLine || member.lastLine || '',
        meta: meta.join(' · '), bar: taskProgress(group) / 100
      });
    });
    (DECK.automations || []).forEach(function (schedule) {
      items.push({
        k: 'auto', tag: '自动化', title: schedule.title || schedule.name || '自动化',
        meta: schedule.human || schedule.nextRun || (schedule.enabled === false ? '已暂停' : '已启用')
      });
    });
    return items;
  }

  function renderBoard() {
    var box = $('#deckBoard');
    if (!box) return;
    var items = boardItems();
    var count = $('#boardCount');
    if (count) count.textContent = items.length + ' 项';
    box.textContent = '';
    if (!items.length) {
      box.appendChild(make('div', 'board-empty', '现在没有需要盯的事。'));
      return;
    }
    items.forEach(function (it) {
      var card = make('div', 'bi k-' + it.k + (it.pulse ? ' pulse' : ''));
      var top = make('div', 'bi-top');
      top.appendChild(make('span', 'bi-tag', it.tag));
      top.appendChild(make('span', 'bi-title', it.title));
      card.appendChild(top);
      if (it.cmd) card.appendChild(make('code', 'bi-cmd', it.cmd));
      if (it.sub) card.appendChild(make('div', 'bi-cmd', it.sub));
      if (it.bar != null) card.appendChild(dotBar(it.bar, 26));
      var foot = make('div', 'bi-foot');
      foot.appendChild(make('span', 'bi-meta', it.meta || ''));
      if (it.act) {
        var acts = make('span', 'bi-acts');
        var allow = make('button', 'allow', '允许');
        var deny = make('button', '', '拒绝');
        allow.type = 'button';
        deny.type = 'button';
        allow.addEventListener('click', function () { resolveApproval(it.act, true, card); });
        deny.addEventListener('click', function () { resolveApproval(it.act, false, card); });
        acts.appendChild(allow);
        acts.appendChild(deny);
        foot.appendChild(acts);
      }
      card.appendChild(foot);
      if (it.open) {
        card.classList.add('k-open');
        card.addEventListener('click', function () { openDrawer(it.open); });
      }
      box.appendChild(card);
    });
  }

  function renderTasks(groups) {
    var box = $('#deckTasks');
    if (!box) return;
    box.textContent = '';
    groups.slice(0, 4).forEach(function (group) {
      var tone = statusTone(group.status);
      var card = make('article', 'task' + (group.active ? ' active' : ' queued'));
      var top = make('div', 'task-top');
      var badge = make('span', 'badge' + (tone ? ' ' + tone : ''), statusLabel(group.status));
      if (tone === 'live') badge.prepend(make('i'));
      top.appendChild(badge);
      top.appendChild(make('span', 'mono', shortTime(group.updatedAt)));
      card.appendChild(top);
      card.appendChild(make('h3', '', group.title || '未命名任务'));

      var sub = group.lastLine || (group.members?.[0]?.lastLine) || '';
      if (sub) card.appendChild(make('p', 'task-sub', sub));

      var progress = taskProgress(group);
      var bar = make('div', 'progress');
      var fill = make('i');
      fill.style.width = progress + '%';
      bar.appendChild(fill);
      card.appendChild(bar);
      var meta = make('div', 'task-meta');
      meta.appendChild(make('span', '', progress + '%'));
      var member = (group.members || [])[0] || {};
      meta.appendChild(make('span', '', member.rounds ? member.rounds + ' / ' + (member.maxRounds || '—') + ' 轮' : (group.activeMembers || 0) + ' 个执行中'));
      card.appendChild(meta);

      var members = (group.members || []).slice(0, 3);
      if (members.length) {
        var steps = make('ol', 'steps');
        members.forEach(function (item) {
          var done = ['done', 'cancelled'].includes(item.status);
          var doing = item.status === 'running';
          var row = make('li', done ? 'done' : (doing ? 'doing' : 'todo'));
          row.appendChild(make('i', '', done ? '✓' : ''));
          row.appendChild(make('span', '', item.roleName || item.employeeName || item.title || '智能体'));
          if (doing) row.appendChild(make('em', '', item.statusLabel || '进行中'));
          steps.appendChild(row);
        });
        card.appendChild(steps);
      }

      card.appendChild(make('div', 'task-foot mono', [group.engineLabel || '内置', group.device || '本机'].filter(Boolean).join(' · ')));
      box.appendChild(card);
    });
    var empty = $('#taskEmpty');
    if (empty) empty.hidden = groups.length > 0;
  }

  function approvalTitle(item) {
    var tool = String(item.tool || '').toLowerCase();
    if (tool.includes('browser') || tool.includes('navigate') || tool.includes('web')) return '浏览器操作';
    if (tool.includes('shell') || tool.includes('exec') || tool.includes('command') || tool.includes('run')) return '执行命令';
    if (tool.includes('write') || tool.includes('edit') || tool.includes('patch')) return '修改文件';
    if (tool.includes('message') || tool.includes('send')) return '发送消息';
    return item.tool ? '工具调用 · ' + item.tool : '需要确认的操作';
  }

  function argsSummary(args) {
    if (!args || typeof args !== 'object') return '等待你的确认';
    var pick = args.command || args.cmd || args.path || args.url || args.query || args.text || args.prompt;
    if (pick) return String(pick).slice(0, 180);
    try { return JSON.stringify(args).slice(0, 180); } catch { return '等待你的确认'; }
  }

  function renderApprovals(approvals) {
    DECK.approvals = approvals || [];
    var box = $('#deckApprovals');
    if (!box) return;
    box.textContent = '';
    DECK.approvals.slice(0, 5).forEach(function (item) {
      var card = make('div', 'approval-card');
      card.dataset.approvalId = item.id;
      card.dataset.title = approvalTitle(item);
      var top = make('div', 'ap-top');
      top.appendChild(make('span', 'ap-tag', String(item.tool || 'tool').toUpperCase()));
      top.appendChild(make('span', 'ap-time mono', shortTime(item.at)));
      card.appendChild(top);
      card.appendChild(make('h3', '', approvalTitle(item)));
      card.appendChild(make('code', '', argsSummary(item.args)));
      var actions = make('div', 'ap-actions');
      var allow = make('button', 'btn primary sm', '允许');
      allow.type = 'button';
      var deny = make('button', 'btn ghost sm', '拒绝');
      deny.type = 'button';
      allow.addEventListener('click', function () { resolveApproval(item, true, card); });
      deny.addEventListener('click', function () { resolveApproval(item, false, card); });
      actions.appendChild(allow);
      actions.appendChild(deny);
      card.appendChild(actions);
      box.appendChild(card);
    });
    DECK.approvals.forEach(function (item) {
      if (knownApprovalTx.has(item.id)) return;
      knownApprovalTx.add(item.id);
      var minimal = document.documentElement.dataset.layout === 'minimal';
      // 首次加载时信息流模式已经能看到左侧审批卡，不再用弹窗遮住右栏；
      // 极简模式没有审批栏，所以第一条审批会用传输入口出现。
      if (!approvalBaselineDone && (!minimal || DECK.approvals.indexOf(item) > 0)) return;
      showApprovalTransmission(item);
    });
    approvalBaselineDone = true;
    syncCounts();
  }

  async function resolveApproval(item, approved, card) {
    if (!TOKEN) return toast('请从坚果助手软件内打开中控台');
    try {
      if (item.kind === 'task') {
        const suffix = item.deviceId
          ? '?deviceId=' + encodeURIComponent(item.deviceId)
          : '';
        await api('/api/tasks/' + encodeURIComponent(item.id) + (approved ? '/approve' : '/reject') + suffix, {
          method: 'POST',
          body: approved ? {} : { reason: '从中控台拒绝' },
        });
      } else {
        await api('/api/chat/approve', {
          method: 'POST',
          body: { id: item.id, approve: Boolean(approved), scope: 'once' },
        });
      }
      if (card) card.classList.add('leaving');
      toast(approved ? '已允许 · ' + approvalTitle(item) : '已拒绝 · ' + approvalTitle(item));
      addActivity(
        approved ? '已批准 · ' + approvalTitle(item) : '已拒绝 · ' + approvalTitle(item),
        argsSummary(item.args),
        approved ? 'accent' : 'warn',
      );
      if (liveState.report?.approval) clearLiveReport();
      await loadApprovals();
    } catch (err) {
      toast(err.message || '审批失败');
    }
  }

  function renderDevices(devices) {
    DECK.devices = devices || [];
    var box = $('#deckDevices');
    if (!box) return;
    box.textContent = '';
    DECK.devices.forEach(function (device) {
      var row = make('div', 'dev');
      row.appendChild(make('span', 'dot' + (device.self ? ' self' : (device.online !== false ? ' on' : ''))));
      row.appendChild(make('b', '', device.name || device.id || '未命名设备'));
      row.appendChild(make('small', '', device.self ? '本机' : (device.online !== false ? '在线' : '离线')));
      box.appendChild(row);
      if (device.self) setText('#footerDevice', device.name || '本机');
    });
    syncCounts();
  }

  function renderAutomations(schedules) {
    DECK.automations = schedules || [];
    var box = $('#deckAutomations');
    var panel = $('#autoPanel');
    if (panel) panel.hidden = !DECK.automations.length;
    if (!box) return;
    box.textContent = '';
    DECK.automations.slice(0, 3).forEach(function (schedule) {
      var row = make('div', 'auto-row');
      var icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('class', 'ic');
      var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#i-clock');
      icon.appendChild(use);
      row.appendChild(icon);
      var text = make('div');
      text.appendChild(make('b', '', schedule.title || schedule.name || '自动化'));
      text.appendChild(make('small', '', schedule.human || schedule.nextRun || (schedule.enabled === false ? '已暂停' : '已启用')));
      row.appendChild(text);
      row.appendChild(make('span', 'dot' + (schedule.enabled === false ? '' : ' on')));
      box.appendChild(row);
    });
    syncCounts();
  }

  /* ---------------- 待命简报：没有在办任务时，右栏显示真正有用的信息 ---------------- */
  var idleBriefTimer = null;

  function scheduleIdleBriefRender(delay) {
    if (idleBriefTimer) clearTimeout(idleBriefTimer);
    idleBriefTimer = setTimeout(function () {
      idleBriefTimer = null;
      renderIdleBrief();
    }, Math.max(0, delay === undefined ? 120 : delay));
  }

  function briefFuture(iso) {
    var when = Date.parse(iso || '');
    if (!Number.isFinite(when)) return '';
    var minutes = Math.max(1, Math.ceil((when - Date.now()) / 60000));
    if (minutes < 60) return minutes + ' 分钟后';
    var hours = Math.floor(minutes / 60);
    var rest = minutes % 60;
    if (hours < 24) return hours + ' 小时后' + (rest ? ' ' + rest + ' 分钟' : '');
    return Math.floor(hours / 24) + ' 天后';
  }

  function briefWhen(iso) {
    var date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '';
    var now = new Date();
    var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var dayDiff = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - dayStart) / 86400000);
    var prefix = dayDiff === 0 ? '今天' : dayDiff === 1 ? '明天' : (date.getMonth() + 1) + '月' + date.getDate() + '日 周' + '日一二三四五六'[date.getDay()];
    return prefix + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function briefAgo(iso) {
    var when = Date.parse(iso || '');
    if (!Number.isFinite(when)) return '';
    var seconds = Math.max(0, Math.round((Date.now() - when) / 1000));
    if (seconds < 60) return '刚刚';
    if (seconds < 3600) return Math.floor(seconds / 60) + ' 分钟前';
    if (seconds < 86400) return Math.floor(seconds / 3600) + ' 小时前';
    return Math.floor(seconds / 86400) + ' 天前';
  }

  function renderIdleBrief() {
    var panel = $('#idleBrief');
    var cards = $('#idleBriefCards');
    if (!panel || !cards) return;
    var idle = DECK.groups.length === 0 && DECK.approvals.length === 0;
    panel.hidden = !idle;
    document.querySelector('.legacy-panels')?.classList.toggle('has-idle-brief', idle);
    if (!idle) return;
    var now = new Date();
    setText('#idleBriefNow', (now.getMonth() + 1) + '月' + now.getDate() + '日 · 周' + '日一二三四五六'[now.getDay()] + ' · ' + pad(now.getHours()) + ':' + pad(now.getMinutes()));
    var nodes = [];

    // 1. 下一项真正会发生的自动化 —— 用服务端 nextRunAt，而不是摆设数字。
    var next = (DECK.automations || [])
      .filter(function (item) { return item.enabled !== false && Number.isFinite(Date.parse(item.nextRunAt || '')); })
      .sort(function (a, b) { return Date.parse(a.nextRunAt) - Date.parse(b.nextRunAt); })[0];
    var nextCard = make('article', 'idle-card next');
    nextCard.appendChild(make('span', 'idle-kicker', 'NEXT · 接下来'));
    if (next) {
      nextCard.appendChild(make('div', 'idle-next-time', briefWhen(next.nextRunAt)));
      var nextMeta = make('div', 'idle-next-meta');
      nextMeta.appendChild(make('span', 'idle-next-title', next.name || next.title || '定时提醒'));
      nextMeta.appendChild(make('span', 'idle-sub', briefFuture(next.nextRunAt) + (next.human ? ' · ' + next.human : '')));
      nextCard.appendChild(nextMeta);
      var restCount = DECK.automations.length - 1;
      nextCard.appendChild(make('div', 'idle-sub', restCount > 0 ? '还有 ' + restCount + ' 项自动化在待命' : '自动化清单里只有这一项'));
    } else {
      nextCard.appendChild(make('div', 'idle-main', '接下来没有排程'));
      nextCard.appendChild(make('div', 'idle-sub', '可以在「自动化」里添加定时提醒或简报'));
    }
    nodes.push(nextCard);

    // 2. 最近一轮真实对话 —— 只展示最后一条回复的摘要，不暴露成实时监听。
    var recent = latestFeedItem('assistant');
    var recentCard = make('article', 'idle-card recent');
    recentCard.appendChild(make('span', 'idle-kicker', 'RECENT · 最近对话'));
    if (recent?.text) {
      recentCard.appendChild(make('div', 'idle-recent-text', recent.error ? '上一条请求没有完成，可以稍后再试一次。' : recent.text));
      recentCard.appendChild(make('div', 'idle-sub', (recent.error ? '未完成' : assistantLabel()) + (recent.at ? ' · ' + briefAgo(recent.at) : '') + ' · 历史静态保存'));
    } else {
      recentCard.appendChild(make('div', 'idle-main', '还没有聊过'));
      recentCard.appendChild(make('div', 'idle-sub', '说「小坚果」或点小球，从一句话开始'));
    }
    nodes.push(recentCard);

    // 3. 长期记忆概况 —— 只报数量与今天新增，不在待机页展示私密原文。
    var memoryCard = make('article', 'idle-card memory');
    memoryCard.appendChild(make('span', 'idle-kicker', 'MEMORY · 长期记忆'));
    if (state.idleMemory.count === null) {
      memoryCard.appendChild(make('div', 'idle-main', '正在整理记忆概况…'));
    } else {
      var count = make('div', 'idle-count');
      count.appendChild(document.createTextNode(String(state.idleMemory.count)));
      count.appendChild(make('small', '', '条记得的事'));
      memoryCard.appendChild(count);
      memoryCard.appendChild(make('div', 'idle-sub', state.idleMemory.today === null ? '需要事实时会自动回忆' : '今天新增 ' + state.idleMemory.today + ' 条 · 需要时自动回忆'));
    }
    nodes.push(memoryCard);

    // 4. 本机运行状态 —— 模型、语音、权限同屏可见，方便确认当前轮次的边界。
    var systemCard = make('article', 'idle-card system');
    systemCard.appendChild(make('span', 'idle-kicker', 'SYSTEM · 本机就绪'));
    function kv(label, value, good) {
      var row = make('div', 'idle-kv' + (good ? ' good' : ''));
      row.appendChild(make('span', '', label));
      row.appendChild(make('b', '', value));
      systemCard.appendChild(row);
    }
    kv('模型', state.quickModel || '已配置 · 点击对话开始');
    var voice = state.voice || {};
    var voiceText = voice.enabled === false ? '已暂停（小球仍可说话）'
      : voice.asrReady ? '本机识别就绪 · 等待唤醒'
      : voice.running ? '语音模型加载中…' : '等待中控台连接';
    kv('语音', voiceText, Boolean(voice.asrReady));
    kv('权限', state.autoApprove ? '完全权限 · 本轮工具自动批准' : '需批准 · 敏感操作先询问', state.autoApprove);
    var online = DECK.devices.filter(function (device) { return device.online !== false; }).length;
    if (online) kv('设备', online + ' 台在线 · 本机 ' + (DECK.devices.find(function (d) { return d.self; })?.name || 'N0ts'));
    nodes.push(systemCard);
    cards.replaceChildren.apply(cards, nodes);

    setText('#idleBriefFoot', DECK.automations.length
      ? '现在没有需要处理的任务。下一项安排会按时执行，其余时间可以直接和坚果说话。'
      : '现在没有需要处理的任务。直接说句话、点小球，或到「自动化」里安排一件以后要做的事。');
  }

  function renderActivity() {
    var box = $('#deckActivity');
    var recent = $('#footerRecent');
    if (recent) {
      var first = DECK.activity[0];
      recent.textContent = first ? shortTime(first.at) + ' ' + first.title : '暂时没有事件';
    }
    if (!box) return;
    box.textContent = '';
    if (!DECK.activity.length) {
      var empty = make('div', 'feed-row');
      empty.appendChild(make('time', '', shortTime()));
      empty.appendChild(make('span', 'dot'));
      var copy = make('div');
      copy.appendChild(make('b', '', '等待实时事件'));
      copy.appendChild(make('small', '', '任务、审批和设备变化会出现在这里'));
      empty.appendChild(copy);
      box.appendChild(empty);
      return;
    }
    DECK.activity.slice(0, 5).forEach(function (item) {
      var row = make('div', 'feed-row');
      row.appendChild(make('time', '', shortTime(item.at)));
      row.appendChild(make('span', 'dot ' + (item.tone || '')));
      var copy = make('div');
      copy.appendChild(make('b', '', item.title));
      if (item.detail) copy.appendChild(make('small', '', item.detail));
      row.appendChild(copy);
      box.appendChild(row);
    });
  }

  async function loadLive() {
    var previous = new Map(DECK.groups.map(function (group) { return [group.id, group.status]; }));
    var data = await api('/api/live');
    DECK.live = data;
    DECK.groups = data.tasks || [];
    renderTasks(DECK.groups);
    DECK.groups.forEach(function (group) {
      var old = previous.get(group.id);
      if (old && old !== group.status && ['done', 'review', 'blocked', 'cancelled'].includes(group.status)) {
        showTaskTransmission(group);
      }
    });
    syncCounts();
  }

  async function loadApprovals() {
    var results = await Promise.allSettled([
      api('/api/approvals'),
      api('/api/tasks?limit=60'),
    ]);
    var chat = results[0].status === 'fulfilled' ? (results[0].value.approvals || []) : [];
    var taskList = results[1].status === 'fulfilled' ? (results[1].value.tasks || []) : [];
    var taskApprovals = taskList
      .filter(function (task) { return task.status === 'awaiting_approval'; })
      .map(function (task) {
        return {
          kind: 'task',
          id: task.id,
          tool: task.executor || 'shell',
          title: task.title,
          args: { command: task.command || task.prompt || task.title },
          sessionId: 'task',
          deviceId: task.deviceId || '',
          remote: Boolean(task.remote),
          at: task.createdAt,
        };
      });
    // 任务列表只带摘要；审批卡需要真实命令/提示词，补一次详情。
    await Promise.allSettled(taskApprovals.map(async function (item) {
      try {
        const detail = await api('/api/tasks/' + encodeURIComponent(item.id)
          + (item.deviceId ? '?deviceId=' + encodeURIComponent(item.deviceId) : ''));
        if (detail?.task) {
          item.title = detail.task.title || item.title;
          item.args = { command: detail.task.command || detail.task.prompt || item.title };
        }
      } catch { /* 保留摘要 */ }
    }));
    renderApprovals(chat.concat(taskApprovals));
  }

  async function loadDevices() {
    var data = await api('/api/devices');
    var devices = data.devices || [];
    var previous = new Map(DECK.devices.map(function (device) { return [device.id, device.online !== false]; }));
    DECK.devices = devices;
    renderDevices(devices);
    devices.forEach(function (device) {
      if (!previous.has(device.id)) return;
      var was = previous.get(device.id);
      var now = device.online !== false;
      if (was !== now) {
        addActivity(
          (device.name || device.id) + (now ? ' 已上线' : ' 已离线'),
          now ? '设备恢复连接' : '设备心跳中断',
          now ? 'on' : 'warn',
        );
        showDeviceTransmission(device, now);
      }
    });
  }

  async function loadAutomations() {
    var data = await api('/api/schedules');
    renderAutomations(data.schedules || []);
  }

  async function loadConfig() {
    try {
      var data = await api('/api/config');
      DECK.config = data;
      setText('#footerModel', data.agent?.model || data.agent?.provider || data.local?.deviceName || '—');
      setText('#footerWorkspace', data.workspace || data.workspaceDefault || '—');
      setText('#footerQuota', '—');
      if (data.local?.deviceName) setText('#footerDevice', data.local.deviceName);
    } catch { /* 配置不是关键路径 */ }
  }

  async function loadModelReadiness() {
    try {
      var quick = await api('/api/models/quick');
      var current = quick?.default;
      if (current) {
        var option = (quick.options || []).find(function (item) {
          return item.provider === current.provider && item.model === current.model;
        });
        state.quickModel = option?.name || String(current.model || '').split('/').pop();
        setText('#footerModel', state.quickModel || current.model);
      } else {
        state.quickModel = '还未配置模型';
      }
    } catch { /* 待命简报保留占位 */ }
    scheduleIdleBriefRender(0);
  }

  async function loadMemorySummary() {
    try {
      var results = await Promise.allSettled([api('/api/memory'), api('/api/memory/today')]);
      state.idleMemory.count = results[0].status === 'fulfilled'
        ? (results[0].value.items || []).length
        : null;
      state.idleMemory.today = results[1].status === 'fulfilled'
        ? (results[1].value.items || []).length
        : null;
    } catch { /* 记忆服务不可用不影响对话 */ }
    scheduleIdleBriefRender(0);
  }

  async function loadChat() {
    // 加载/思考/流式/打字时，历史刷新不能覆盖屏幕上的实时状态。
    // 语音模型冷加载只影响语音，不该让历史对话一直空白；真正正在回复时才保护实时屏幕。
    if (state.phase === 'thinking' || state.phase === 'speaking' || state.typing || state.stream) return;
    try {
      var data = await api('/api/chat/messages?limit=10');
      var messages = data.messages || [];
      var lastUser = null;
      var lastAssistant = null;
      messages.forEach(function (message) {
        if (message.kind !== 'text' && message.kind !== 'error') return;
        if (message.role === 'user') lastUser = message;
        if (message.role === 'assistant') lastAssistant = message;
      });
      if (lastUser?.text || lastUser?.images?.length || lastUser?.files?.length) {
        state.lastUserText = lastUser.text || (lastUser.images?.length ? '（图片）' : '（文件）');
        setUserLine(state.lastUserText, false);
      }
      if (lastAssistant?.text) {
        state.lastAiText = lastAssistant.text;
        els.aiLine.textContent = lastAssistant.text;
        els.aiLine.classList.toggle('error', lastAssistant.kind === 'error');
      }
      var grouped = [];
      messages
        .filter(function (message) { return message.kind === 'text' || message.kind === 'error'; })
        .forEach(function (message) {
          var fallback = message.images?.length ? '（图片）' : (message.files?.length ? '（文件）' : '');
          var text = String(message.text || fallback || '');
          var last = grouped[grouped.length - 1];
          if (message.kind !== 'error' && message.role === 'assistant' && last && last.role === 'assistant'
            && message.runId && last.runId === message.runId) {
            last.text = (last.text + ' ' + text).trim();
            last.id = message.id || last.id;
            last.at = message.at || last.at;
            return;
          }
          grouped.push({
            id: message.id,
            role: message.role === 'user' ? 'user' : 'assistant',
            text: text,
            runId: message.runId || '',
            error: message.kind === 'error',
            at: message.at || '',
          });
        });
      state.feed = grouped.slice(-12).map(function (message) {
        return { id: message.id, role: message.role, text: message.text, error: Boolean(message.error), at: message.at || '' };
      });
      state.feedLive = '';
      state.feedNote = '';
      state.feedStreaming = '';
      state.feedNoteSince = 0;
      var tools = messages.filter(function (message) { return message.kind === 'tool'; });
      if (tools.length) {
        tools.forEach(ingestToolMessage);
        renderOps();
      }
      renderFeed();
    } catch { /* 首次打开没有消息 */ }
  }

  function connectEvents() {
    if (!TOKEN) return;
    var source = new EventSource('/api/events?token=' + encodeURIComponent(TOKEN));
    DECK.es = source;
    source.addEventListener('hello', function () {
      DECK.connected = true;
      setText('#footerLink', '● 实时连接');
      setText('#footerStatus', '中控台');
      addActivity('实时连接已建立', '中控台正在接收任务、审批和设备事件', 'on', 'connected');
      if (!state.feed.length) void loadChat();
    });
    source.onerror = function () {
      DECK.connected = false;
      setText('#footerLink', '● 连接中断');
      setText('#footerStatus', '正在重连…');
    };
    source.addEventListener('chat.event', function (event) {
      try { handleChatEvent(JSON.parse(event.data)); } catch { /* ignore */ }
    });
    source.addEventListener('task.updated', function (event) {
      try {
        var task = JSON.parse(event.data);
        addActivity('任务 · ' + (task.title || task.id), statusLabel(task.status), task.status === 'failed' ? 'warn' : 'accent');
        bumpRequests();
        if (task.status === 'awaiting_approval') void loadApprovals();
        if (['succeeded', 'failed', 'timeout'].includes(task.status)) {
          var txKey = task.id + ':' + task.status;
          if (!taskTxSeen.has(txKey)) {
            taskTxSeen.add(txKey);
            showTransmission({
              channel: 'TASK / ' + String(task.status).toUpperCase(),
              tag: task.status === 'succeeded' ? 'TASK COMPLETE' : 'TASK FAILED',
              title: task.title || '任务已结束',
              body: task.error || (task.status === 'succeeded' ? '任务执行完成，可以查看结果。' : '任务没有完成，请打开任务流查看原因。'),
              meta: ['EXECUTOR · ' + (task.executor || 'shell'), 'DEVICE · ' + (task.deviceName || 'local'), 'STATE · ' + statusLabel(task.status)],
              action: '查看任务流',
              info: 'TRANSMISSION',
              autoDismiss: true,
              onPrimary: function () { setLayout('dense', true); },
            });
          }
        }
        void loadLive();
      } catch { /* ignore */ }
    });
    source.addEventListener('device.updated', function () {
      void loadDevices();
    });
    source.addEventListener('state.updated', function () {
      void loadLive();
      void loadAutomations();
      void loadIdentity();
    });
    source.addEventListener('schedule.updated', function () {
      void loadAutomations();
    });
    source.addEventListener('approval', function () { void loadApprovals(); });
    source.addEventListener('approval.resolved', function () { void loadApprovals(); });
  }

  function updateVoiceLevel(level) {
    state.micLevel = Math.min(1, (level.rms || 0) * 6);
    state.micPeak = level.peak || 0;
    state.lastMicAt = Date.now();
    var meterHint = $('#micMeterHint');
    if (meterHint && state.phase === 'listening') {
      meterHint.textContent = (level.peak || 0) > 0.02 ? '正在收音' : '等待说话';
    }
    var bar = $('#voiceLevelBar');
    if (bar) {
      var percent = Math.max(0, Math.min(100, Math.round((level.peak || 0) * 100)));
      bar.style.width = percent + '%';
      // 音频在 ffmpeg 里先衰减了 6dB，所以 0.45 左右已经接近原始满幅。
      bar.classList.toggle('hot', (level.peak || 0) > 0.48 || Math.abs(level.dc || 0) > 0.03);
    }
    var hint = $('#voiceLevelHint');
    if (!hint) return;
    if (Math.abs(level.dc || 0) > 0.03 && (level.peak || 0) > 0.45) {
      hint.textContent = '输入异常：持续满幅/直流，这个麦克风可能没在收你的声音';
    } else if ((level.peak || 0) > 0.48) {
      hint.textContent = '输入过载，建议换麦克风或降低增益';
    } else if ((level.rms || 0) < 0.002) {
      hint.textContent = '几乎没有输入，检查麦克风';
    } else {
      hint.textContent = '麦克风有输入';
    }
  }

  function updateVoiceSpectrum(bins) {
    if (!Array.isArray(bins) || !bins.length) return;
    state.micSpectrum = bins.map(function (value) {
      return Math.max(0, Math.min(1, Number(value) || 0));
    });
    state.lastMicAt = Date.now();
    var meterHint = $('#micMeterHint');
    if (meterHint && state.phase === 'listening') {
      var peak = state.micSpectrum.reduce(function (max, value) { return Math.max(max, value); }, 0);
      meterHint.textContent = peak > 0.04 ? '正在收音' : '等待说话';
    }
  }

  function handleChatEvent(payload) {
    if (!payload || !payload.type) return;
    if (payload.type === 'voice.state') {
      applyVoiceState(payload.voice || {});
      return;
    }
    if (payload.type === 'voice.speak') {
      if (!voiceEngagedNow()) wakeVoiceVisuals(0);
      clearInterval(typeTimer);
      state.typing = false;
      els.speech.classList.remove('typing');
      state.lastAiText = payload.text || '';
      els.aiLine.textContent = state.lastAiText;
      state.speakPulse = 0.8;
      state.feedNote = '';
      state.feedNoteSince = 0;
      renderFeed();
      void playConsoleSpeech(payload.text || '', {
        ack: payload.ack === true,
        local: payload.local === true || payload.ack === true,
        speechId: payload.speechId || '',
      });
      setPhase('speaking');
      return;
    }
    if (payload.type === 'voice.stop') {
      stopConsoleSpeech();
      if (state.phase === 'speaking') setPhase(voiceEngagedNow() ? 'listening' : 'idle');
      return;
    }
    if (payload.type === 'voice.partial') {
      if (payload.text && voiceEngagedNow()) {
        setUserLine(payload.text, true);
        state.feedLive = payload.text;
        renderFeed();
      }
      return;
    }
    if (payload.type === 'voice.heard') {
      // wake/wakeOnly 是服务端确认的明确触发；普通环境转写只有已唤醒/PTT 时才显示。
      if (payload.wakeOnly === true) {
        // 唤醒词只是触发器，不是用户对助理说的一句话；界面不把它写进「你」的气泡。
        if (!voiceEngagedNow()) wakeVoiceVisuals(Date.now() + 8500);
        return;
      }
      if (payload.wake === true && !voiceEngagedNow()) wakeVoiceVisuals(Date.now() + 8500);
      else if (!voiceEngagedNow()) return;
      if (payload.text) {
        setUserLine(payload.text, true);
        state.feedLive = payload.text;
        renderFeed();
        // 是否真的进入思考由服务端决定：只有被收下并送进对话的句子才会推 voice.state(thinking)/run.start。
        // 旧逻辑在这里一律切「正在思考」，会话窗口关闭时的背景声也会假装在思考，误导用户。
      }
      return;
    }
    if (payload.type === 'voice.level') {
      if (!voiceEngagedNow()) return;
      updateVoiceLevel(payload);
      return;
    }
    if (payload.type === 'voice.spectrum') {
      if (!voiceEngagedNow()) return;
      updateVoiceSpectrum(payload.bins);
      return;
    }
    var sid = payload.sessionId || 'main';
    if (payload.type === 'run.start' && sid === 'main') {
      clearTimeout(state.voiceThinkTimer);
      state.stream = '';
      state.lastAiText = '';
      state.feedLive = '';
      state.feedStreaming = '';
      state.feedNote = 'AI 正在思考…';
      state.feedNoteSince = Date.now();
      state.opsRun = { runId: payload.runId || 'run', startedAt: Date.now(), steps: 0, done: false };
      state.opsSuppressed = false;
      setBrowserCursor(50, 50, { visible: false });
      setBrowserTyping('');
      setText('#orbCaptionText', 'VOICE LINK');
      els.aiLine.textContent = '正在思考…';
      els.speech.classList.add('typing');
      renderFeed();
      setPhase('thinking');
      bumpRequests();
      addActivity('开始新一轮思考', '主会话正在生成回复', 'accent', 'run-' + (payload.runId || Date.now()));
      return;
    }
    if (payload.type === 'delta' && sid === 'main') {
      clearTimeout(state.voiceThinkTimer);
      state.stream += payload.text || '';
      state.feedNote = '';
      state.feedNoteSince = 0;
      state.feedStreaming += payload.text || '';
      clearInterval(typeTimer);
      state.typing = false;
      els.speech.classList.remove('typing');
      els.aiLine.textContent = state.stream;
      state.speakPulse = 0.55 + Math.random() * 0.45;
      renderFeed();
      setPhase('speaking');
      return;
    }
    if (payload.type === 'tool.start') {
      addActivity('执行工具 · ' + (payload.name || 'tool'), payload.args ? argsSummary(payload.args) : '', 'accent');
      if (sid === 'main') {
        setPhase('thinking');
        setText('#orbCaptionText', String(payload.name || 'tool').toUpperCase() + ' · RUNNING');
      }
      bumpRequests();
      pushOpStart(payload);
      if (/browser|navigate|web|click|scroll|snapshot/i.test(String(payload.name || ''))) {
        pushBrowserLog('TOOL', String(payload.name || 'browser'));
        browserToolCursor(payload);
        if (!state.opsSuppressed) openDrawer('browser');
      }
      return;
    }
    if (payload.type === 'tool') {
      pushOpResult(payload);
      addActivity((payload.ok === false ? '操作失败 · ' : '操作完成 · ') + (payload.name || 'tool'), payload.ms ? payload.ms + 'ms' : '', payload.ok === false ? 'warn' : 'on');
      if (/browser|navigate|web|click|scroll|snapshot/i.test(String(payload.name || ''))) {
        pushBrowserLog(payload.ok === false ? 'ERROR' : 'DONE', String(payload.name || 'browser'));
        if (/type|input|fill|paste/i.test(String(payload.name || ''))) {
          setTimeout(function () { setBrowserTyping(''); }, 900);
        }
      }
      updateDrawerLabel();
      return;
    }
    if (payload.type === 'approval') {
      addActivity('等待审批 · ' + (payload.tool || '工具调用'), argsSummary(payload.args || {}), 'warn');
      bumpRequests();
      void loadApprovals();
      return;
    }
    if (payload.type === 'approval.resolved') {
      addActivity(payload.approved ? '审批已通过' : '审批已拒绝', payload.tool || '', payload.approved ? 'on' : 'warn');
      void loadApprovals();
      return;
    }
    if (payload.type === 'message' && payload.message) {
      var message = payload.message;
      if (message.kind !== 'text' && message.kind !== 'error') return;
      if (message.role === 'user' && sid === 'main') {
        state.lastUserText = message.text || '';
        setUserLine(state.lastUserText, false);
        state.feedLive = '';
        feedPush(message);
        renderFeed();
      }
      if (message.role === 'assistant' && sid === 'main') {
        var piece = String(message.text || '').trim();
        if (!piece) return;
        if (message.kind === 'error') {
          // 这一轮失败了：把错误摆到屏幕上。中控台不能一声不吭。
          state.feedStreaming = '';
          state.lastAiText = piece;
          state.feedNote = '';
          state.feedNoteSince = 0;
          clearInterval(typeTimer);
          state.typing = false;
          els.speech.classList.remove('typing');
          els.aiLine.textContent = piece;
          els.aiLine.classList.add('error');
          feedPush(Object.assign({}, message, { text: piece }));
          renderFeed();
          addActivity('这一轮没成功', piece, 'warn');
          setPhase(state.voice?.running ? 'listening' : 'idle');
          return;
        }
        els.aiLine.classList.remove('error');
        // chat.js 会按句推送多条 assistant message；这里累加成一条完整回复。
        var accumulated = state.feedStreaming
          ? state.feedStreaming + (/[。！？!?；;：:]$/.test(state.feedStreaming) ? '' : ' ') + piece
          : piece;
        state.feedStreaming = accumulated;
        state.lastAiText = accumulated;
        state.feedNote = '';
        state.feedNoteSince = 0;
        clearInterval(typeTimer);
        state.typing = false;
        els.speech.classList.remove('typing');
        els.aiLine.textContent = accumulated;
        state.speakPulse = 0.55 + Math.random() * 0.45;
        if (!message.compact) {
          feedPush(Object.assign({}, message, { text: accumulated }));
          state.feedStreaming = '';
        }
        renderFeed();
        setPhase('speaking');
        state.idleTimer = setTimeout(function () {
          if (!state.voice?.speaking && state.phase === 'speaking') {
            setPhase(state.voice?.running ? 'listening' : 'idle');
          }
        }, 1200);
      }
      return;
    }
    if (payload.type === 'message.updated' && payload.message) {
      var updated = payload.message;
      if (updated.role === 'assistant' && sid === 'main' && updated.text) {
        state.feedStreaming = String(updated.text);
        state.lastAiText = state.feedStreaming;
        els.aiLine.textContent = state.feedStreaming;
        state.feedNote = '';
        state.feedNoteSince = 0;
        renderFeed();
        setPhase('speaking');
      }
      return;
    }
    if (payload.type === 'run.end' && sid === 'main') {
      clearTimeout(state.voiceThinkTimer);
      if (state.opsRun) {
        state.opsRun.done = true;
        state.opsRun.endedAt = Date.now();
        state.opsRun.steps = Number(payload.steps) || state.opsRun.steps || state.ops.length;
      }
      setBrowserTyping('');
      state.ops.forEach(function (op) {
        if (op.status !== 'running') return;
        op.status = payload.ok === false ? 'failed' : 'done';
        op.ms = op.ms || Math.max(0, Date.now() - op.startedAt);
      });
      renderOps();
      updateDrawerLabel();
      setText('#orbCaptionText', 'VOICE LINK');
      // 本轮若执行了工具操作且有文本汇报，右侧滑出一条操作结果摘要卡片。
      var runId = payload.runId || state.opsRun?.runId;
      var runOps = runId ? state.ops.filter(function (op) { return op.runId === runId && !op.historical; }) : [];
      if (runOps.length && state.lastAiText && !state.browserOpen) {
        var preview = state.lastAiText.replace(/\s+/g, ' ').trim().slice(0, 140);
        showTransmission({
          channel: 'ACTION REPORT',
          tag: runOps.length + ' TOOLS DONE',
          title: assistantLabel() + ' 操作汇报',
          body: preview + (state.lastAiText.length > 140 ? '…' : ''),
          meta: runOps.slice(0, 3).map(function (op) { return '/' + op.name + (op.ms ? ' ' + op.ms + 'ms' : ''); }),
          action: '查看详细步骤',
          info: 'RESULT CARD',
          autoDismiss: true,
          dismissMs: 14000,
          onPrimary: function () { openDrawer('ops'); },
        });
      }
      state.feedNote = '';
      state.feedNoteSince = 0;
      if (state.feedStreaming.trim()) {
        feedPush({ id: 'run-' + (payload.runId || Date.now()), role: 'assistant', text: state.feedStreaming.trim() });
        state.feedStreaming = '';
      }
      renderFeed();
      if (!state.voice?.speaking) {
        clearTimeout(state.idleTimer);
        state.idleTimer = setTimeout(function () {
          if (state.phase === 'thinking' || state.phase === 'speaking') {
            setPhase(state.voice?.running ? 'listening' : 'idle');
          }
        }, 1200);
      }
      bumpRequests();
      return;
    }
    if (payload.type === 'session.created' || payload.type === 'session.updated') {
      void loadLive();
      bumpRequests();
      return;
    }
    if (payload.type === 'error') toast(payload.message || '主会话出错');
  }

  async function refreshAll(initial) {
    if (!TOKEN) return;
    await Promise.allSettled([loadLive(), loadApprovals(), loadDevices(), loadAutomations(), loadConfig(), loadModelReadiness(), loadMemorySummary()]);
    if (initial) {
      setText('#footerLink', '● 实时连接');
      setText('#footerStatus', '中控台');
      addActivity('实时连接已建立', '中控台正在接收任务、审批和设备事件', 'on', 'connected');
      DECK.groups.slice(0, 2).forEach(function (group) {
        addActivity('任务 · ' + (group.title || group.id), group.lastLine || statusLabel(group.status), group.active ? 'accent' : '', 'task-' + group.id);
      });
      DECK.approvals.slice(0, 1).forEach(function (item) {
        addActivity('等待审批 · ' + approvalTitle(item), argsSummary(item.args), 'warn', 'approval-' + item.id);
      });
    }
  }

  /* ---------------- 运行监控：把 AI 的操作与搜索结果可视化 ---------------- */
  var TOOL_LABELS = {
    browser: '浏览器', run: '终端命令', read_file: '读取文件', write_file: '写入文件', edit_file: '编辑文件',
    grep: '全文搜索', glob: '查找文件', list_dir: '列出目录', memory_search: '记忆检索', memory_write: '写入记忆',
    list_devices: '设备列表', list_workers: '工作节点', list_team: '团队', manage_team: '管理团队',
    spawn_task: '派发任务', wait_tasks: '等待任务', read_task: '读取任务', message_task: '通知任务',
    review_task: '审查任务', spawn_subagent: '派生子代理', wait_subagents: '等待子代理',
    report_progress: '进度汇报', present_plan: '展示计划', update_goal: '更新目标',
    manage_schedule: '日程', send_photo: '发送图片', phone_screenshot: '手机截图',
    screenshot_computer: '电脑截图', todo_write: '待办', use_skill: '调用技能', finish_task: '完成任务'
  };

  function toolLabel(name) {
    return TOOL_LABELS[name] || '工具';
  }

  function formatToolArgs(args) {
    if (!args || typeof args !== 'object') return '';
    var lines = [];
    Object.keys(args).forEach(function (key) {
      var value = args[key];
      if (value === undefined || value === null || value === '') return;
      var text = typeof value === 'string' ? value : JSON.stringify(value);
      if (!text) return;
      lines.push(key + ': ' + text);
    });
    return lines.join('\n').slice(0, 1600);
  }

  function toolResultNode(result, status) {
    var box = make('div', 'op-result');
    if (status === 'failed') {
      box.appendChild(make('div', 'op-error', String(result?.error || '执行失败')));
      return box;
    }
    if (result === null || result === undefined) {
      box.textContent = '（无返回内容）';
      return box;
    }
    if (typeof result === 'string') {
      box.appendChild(make('pre', '', result.slice(0, 20000)));
      return box;
    }
    var list = Array.isArray(result.results) ? result.results
      : Array.isArray(result.items) ? result.items
        : Array.isArray(result.matches) ? result.matches
          : Array.isArray(result.hits) ? result.hits : null;
    if (list && list.length) {
      list.slice(0, 40).forEach(function (item) {
        var hit = make('div', 'search-hit');
        if (typeof item === 'string') {
          hit.appendChild(make('p', '', item.slice(0, 6000)));
        } else {
          var title = item.title || item.name || item.path || item.url || item.ref || item.line || '结果';
          hit.appendChild(make('b', '', String(title).slice(0, 300)));
          var link = item.url || item.href || item.link;
          if (link) {
            var anchor = make('a', '', String(link));
            anchor.href = String(link);
            anchor.target = '_blank';
            anchor.rel = 'noreferrer';
            hit.appendChild(anchor);
          }
          var snippet = item.snippet || item.text || item.content || item.description || item.match || item.value || '';
          if (snippet) hit.appendChild(make('p', '', String(snippet).slice(0, 6000)));
        }
        box.appendChild(hit);
      });
      if (list.length > 40) box.appendChild(make('p', '', '还有 ' + (list.length - 40) + ' 条结果未展开'));
      return box;
    }
    var elements = Array.isArray(result.elements) ? result.elements : null;
    if (elements && elements.length) {
      elements.slice(0, 40).forEach(function (element) {
        var hit = make('div', 'search-hit');
        var label = (element.ref ? element.ref + ' · ' : '') + (element.tag || element.role || 'element');
        hit.appendChild(make('b', '', String(label)));
        var detail = element.text || element.name || element.html || element.selector || '';
        if (detail) hit.appendChild(make('p', '', String(detail).slice(0, 2000)));
        box.appendChild(hit);
      });
      return box;
    }
    var text = result.text || result.output || result.stdout || result.note || result.summary || '';
    if (typeof text === 'string' && text.trim()) {
      box.appendChild(make('pre', '', text.slice(0, 30000)));
      if (result.stderr) box.appendChild(make('pre', '', String(result.stderr).slice(0, 8000)));
      return box;
    }
    if (result.stderr) {
      box.appendChild(make('pre', '', String(result.stderr).slice(0, 8000)));
      return box;
    }
    try {
      box.appendChild(make('pre', '', JSON.stringify(result, null, 2).slice(0, 20000)));
    } catch {
      box.textContent = '（无法显示返回内容）';
    }
    return box;
  }

  function renderOps() {
    var list = $('#opsList');
    if (!list) return;
    var nodes = state.ops.slice(-50).map(function (op) {
      var card = make('div', 'op ' + op.status);
      var head = make('div', 'op-head');
      head.appendChild(make('span', 'op-state'));
      head.appendChild(make('span', 'op-name', '/' + (op.name || 'tool')));
      head.appendChild(make('span', 'op-label', toolLabel(op.name) + (op.ms ? ' · ' + op.ms + 'ms' : '')));
      head.appendChild(make('span', 'op-time', shortTime(op.startedAt)));
      card.appendChild(head);
      var args = formatToolArgs(op.args);
      if (args) card.appendChild(make('div', 'op-args', args));
      if (op.status === 'running') card.appendChild(make('div', 'op-result', '执行中…'));
      else card.appendChild(toolResultNode(op.result, op.status));
      return card;
    });
    if (!nodes.length) {
      nodes.push(make('div', 'ops-empty', '还没有操作记录。\n让它搜索、打开网页或执行任务时，这里会实时显示每一步和完整结果。'));
    }
    list.replaceChildren.apply(list, nodes);
    var running = state.ops.some(function (op) { return op.status === 'running'; });
    setText('#opsRunState', running ? '执行中' : (state.opsRun ? (state.opsRun.done ? '已结束' : '进行中') : '待命'));
    setText('#opsCount', String(state.ops.length));
    setText('#opsSteps', String(state.opsRun?.steps || state.ops.length));
    setText('#opsElapsed', state.opsRun?.startedAt ? elapsedText(state.opsRun.startedAt) : '—');
    if (state.drawerTab === 'ops') list.scrollTop = list.scrollHeight;
    renderLiveSteps();
    updateDrawerLabel();
  }

  function pushOpStart(payload) {
    var runId = payload.runId || 'run';
    var name = payload.name || 'tool';
    var existing = state.ops.slice().reverse().find(function (op) {
      return op.status === 'running' && op.runId === runId && op.name === name;
    });
    if (existing) {
      existing.args = payload.args || existing.args;
      existing.startedAt = Date.now();
    } else {
      state.ops.push({
        id: 'op-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        runId: runId,
        name: name,
        args: payload.args || {},
        result: null,
        status: 'running',
        startedAt: Date.now(),
        ms: 0,
        historical: false
      });
      if (state.ops.length > 60) state.ops = state.ops.slice(-60);
      // 不再自动弹出运行监控抽屉：右栏那张信息卡已经实时显示「AI 在做什么」，
      // 抽屉留给用户自己点开看完整结果。
    }
    renderOps();
  }

  function pushOpResult(payload) {
    var runId = payload.runId || 'run';
    var name = payload.name || 'tool';
    var op = state.ops.slice().reverse().find(function (entry) {
      return entry.status === 'running' && entry.runId === runId && entry.name === name;
    });
    if (!op) {
      op = {
        id: 'op-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        runId: runId,
        name: name,
        args: payload.args || {},
        result: null,
        status: 'done',
        startedAt: Date.now() - (Number(payload.ms) || 0),
        ms: 0,
        historical: false
      };
      state.ops.push(op);
    }
    op.status = payload.ok === false ? 'failed' : 'done';
    op.result = payload.result;
    op.ms = Number(payload.ms) || Math.max(0, Date.now() - op.startedAt);
    if (state.ops.length > 60) state.ops = state.ops.slice(-60);
    renderOps();
  }

  function ingestToolMessage(message) {
    if (!message || !message.tool) return;
    var exists = state.ops.some(function (op) {
      return op.id === message.id;
    });
    if (exists) return;
    state.ops.push({
      id: message.id || ('hist-' + Math.random().toString(36).slice(2, 8)),
      runId: message.runId || 'history',
      name: message.tool,
      args: message.args || {},
      result: message.result || null,
      status: message.ok === false ? 'failed' : 'done',
      startedAt: new Date(message.at || Date.now()).getTime(),
      ms: Number(message.ms) || 0,
      historical: true
    });
    state.ops.sort(function (left, right) { return left.startedAt - right.startedAt; });
    if (state.ops.length > 60) state.ops = state.ops.slice(-60);
  }

  /* ---------------- AI 浏览器 ---------------- */
  var browserDrawer = $('#browserDrawer');

  function setBrowserCursor(x, y, opts) {
    opts = opts || {};
    var cur = state.browserCursor || (state.browserCursor = { x: 50, y: 50, typing: '', visible: false });
    if (Number.isFinite(x)) cur.x = clamp(x, 4, 96);
    if (Number.isFinite(y)) cur.y = clamp(y, 4, 96);
    cur.visible = opts.visible !== false;
    var node = $('#liveCursor');
    if (node) {
      node.style.left = cur.x + '%';
      node.style.top = cur.y + '%';
      node.classList.toggle('show', cur.visible);
      if (opts.click) {
        node.classList.remove('clicking');
        void node.offsetWidth;
        node.classList.add('clicking');
      }
    }
    var typing = $('#liveTyping');
    if (typing) {
      typing.style.left = cur.x + '%';
      typing.style.top = cur.y + '%';
    }
  }

  function setBrowserTyping(text) {
    var cur = state.browserCursor || (state.browserCursor = { x: 50, y: 50, typing: '', visible: false });
    cur.typing = String(text || '');
    var node = $('#liveTyping');
    if (!node) return;
    node.textContent = cur.typing ? '输入：' + cur.typing : '';
    node.classList.toggle('show', Boolean(cur.typing));
  }

  function browserToolCursor(payload) {
    var name = String(payload?.name || '').toLowerCase();
    var args = payload?.args || {};
    var x = Number(args.x);
    var y = Number(args.y);
    var hasXY = Number.isFinite(x) && Number.isFinite(y);
    if (hasXY) {
      setBrowserCursor(x > 1 ? (x / 1280) * 100 : x * 100, y > 1 ? (y / 800) * 100 : y * 100, { click: /click|tap|press/.test(name) });
    } else if (/click|tap|press/.test(name)) {
      var seed = 0;
      try { seed = JSON.stringify(args).length * 17 + name.length * 7; } catch { seed = 42; }
      setBrowserCursor(18 + (seed % 64), 18 + ((seed * 7) % 58), { click: true });
    } else if (/type|input|fill|paste/.test(name)) {
      setBrowserTyping(args.text || args.value || args.selector || '');
      setBrowserCursor(42, 46, { visible: true });
    } else if (/scroll/.test(name)) {
      setBrowserCursor(50, 50 + (String(args.direction || '').includes('up') ? -12 : 12), { visible: true });
    } else if (/navigate|open|goto|browser/.test(name)) {
      setBrowserCursor(50, 50, { visible: true });
    }
  }

  function renderBrowser(status) {
    DECK.browser = status || {};
    var active = Boolean(status?.url) && status.url !== 'about:blank';
    if (active) {
      var cur = state.browserCursor || { x: 50, y: 50 };
      setBrowserCursor(cur.x, cur.y, { visible: true });
    }
    if (state.drawerTab === 'browser') {
      setText('#browserLiveLabel', active ? (status.loading ? 'LOADING' : 'LIVE') : 'IDLE');
    }
    var url = status?.url || 'about:blank';
    var host = hostOf(url);
    setText('#browserAddress', url);
    setText('#browserChromeUrl', host);
    setText('#browserScheme', /^https:/i.test(url) ? 'HTTPS' : (/^http:/i.test(url) ? 'HTTP' : '—'));
    $$('.browser-live').forEach(function (card) {
      card.hidden = !active;
      var urlNode = card.querySelector('.bl-url');
      var metaNode = card.querySelector('.bl-meta');
      var liveNode = card.querySelector('.bl-live');
      if (urlNode) urlNode.textContent = active ? host : '等待浏览器活动';
      if (metaNode) metaNode.textContent = active ? (status.loading ? '加载中…' : (status.title || '实时画面')) : 'AI 打开浏览器后会在这里出现';
      if (liveNode) liveNode.lastChild.textContent = active ? ' AI 正在浏览' : ' 浏览器待命';
    });
    var empty = $('#browserEmpty');
    var img = $('#browserFrame');
    if (!active) {
      if (img) { img.removeAttribute('src'); img.classList.remove('show'); }
      if (empty) {
        empty.hidden = false;
        var text = empty.querySelector('p');
        var label = empty.querySelector('.eyebrow');
        if (text) text.textContent = 'AI 还没有打开浏览器';
        if (label) label.textContent = 'BROWSER IDLE';
      }
    }
    if (active) {
      var lastLog = browserLogs[0];
      if (!lastLog || lastLog.kind !== 'STATUS' || lastLog.detail !== host) pushBrowserLog('STATUS', host);
    }
    renderLiveCard();
  }

  function pushBrowserLog(kind, detail) {
    browserLogs.unshift({ at: new Date().toISOString(), kind: kind, detail: detail });
    browserLogs = browserLogs.slice(0, 5);
    var box = $('#browserLog');
    if (!box) return;
    box.textContent = '';
    browserLogs.forEach(function (row) {
      var node = make('div');
      node.appendChild(make('time', '', timeText(row.at)));
      node.appendChild(make('span', '', row.kind));
      node.appendChild(document.createTextNode(' ' + row.detail));
      box.appendChild(node);
    });
  }

  async function loadBrowser() {
    if (desktop?.builtinBrowser?.status) {
      try { renderBrowser(await desktop.builtinBrowser.status()); return; } catch { /* fallback */ }
    }
    try { renderBrowser(await api('/api/builtin-browser/status')); } catch { renderBrowser(null); }
  }

  async function refreshBrowserFrame() {
    if (!state.browserOpen && !browserActive()) return;
    var img = $('#browserFrame');
    var empty = $('#browserEmpty');
    var liveImg = $('#liveFrame');
    var liveEmpty = $('#liveEmpty');
    if (!desktop?.consoleBrowserFrame) {
      if (img) { img.removeAttribute('src'); img.classList.remove('show'); }
      if (liveImg) { liveImg.removeAttribute('src'); liveImg.classList.remove('show'); }
      if (liveEmpty) liveEmpty.textContent = '实时浏览器画面需要桌面版';
      if (empty) {
        empty.hidden = false;
        var label = empty.querySelector('.eyebrow');
        var text = empty.querySelector('p');
        if (label) label.textContent = 'DESKTOP ONLY';
        if (text) text.textContent = '实时浏览器画面需要桌面版';
      }
      return;
    }
    try {
      var result = await desktop.consoleBrowserFrame();
      if (result?.dataUrl && img) {
        img.src = result.dataUrl;
        img.classList.add('show');
        if (empty) empty.hidden = true;
      } else {
        if (img) { img.removeAttribute('src'); img.classList.remove('show'); }
        if (empty) {
          empty.hidden = false;
          var active = Boolean(DECK.browser?.url) && DECK.browser.url !== 'about:blank';
          var label = empty.querySelector('.eyebrow');
          var text = empty.querySelector('p');
          if (label) label.textContent = active ? 'CAPTURE UNAVAILABLE' : 'BROWSER IDLE';
          if (text) text.textContent = active ? '实时画面暂不可用，可点「接管」到主窗口查看' : 'AI 还没有打开浏览器';
        }
      }
      if (result?.dataUrl && liveImg) {
        liveImg.src = result.dataUrl;
        liveImg.classList.add('show');
        if (liveEmpty) liveEmpty.hidden = true;
      } else {
        if (liveImg) { liveImg.removeAttribute('src'); liveImg.classList.remove('show'); }
        if (liveEmpty) {
          liveEmpty.hidden = false;
          liveEmpty.textContent = DECK.browser?.url && DECK.browser.url !== 'about:blank'
            ? '实时画面暂不可用'
            : 'AI 打开浏览器后会在这里出现';
        }
      }
      if (result?.status) renderBrowser(result.status);
    } catch { /* ignore frame errors */ }
  }

  var opsView = $('#opsView');
  var browserView = $('#browserView');

  function startBrowserPolling() {
    clearInterval(browserInterval);
    browserInterval = setInterval(loadBrowser, 3000);
  }

  function stopBrowserPolling() {
    clearInterval(browserInterval);
    browserInterval = null;
  }

  function setDrawerTab(tab) {
    state.drawerTab = tab === 'browser' ? 'browser' : 'ops';
    if (opsView) opsView.hidden = state.drawerTab !== 'ops';
    if (browserView) browserView.hidden = state.drawerTab !== 'browser';
    $$('.drawer-tab').forEach(function (node) {
      node.classList.toggle('active', node.dataset.tab === state.drawerTab);
    });
    var clear = $('#opsClear');
    if (clear) clear.hidden = state.drawerTab !== 'ops';
    var takeover = $('#browserTakeover');
    if (takeover) takeover.hidden = state.drawerTab !== 'browser';
    if (state.drawerTab === 'browser') {
      startBrowserPolling();
      void loadBrowser();
      void refreshBrowserFrame();
    } else {
      stopBrowserPolling();
      renderOps();
    }
    updateDrawerLabel();
  }

  function updateDrawerLabel() {
    if (state.drawerTab === 'ops') {
      var running = state.ops.some(function (op) { return op.status === 'running'; });
      setText('#browserLiveLabel', running ? 'RUNNING' : (state.opsRun && !state.opsRun.done ? 'LIVE' : 'LOG'));
      return;
    }
    var active = Boolean(DECK.browser?.url) && DECK.browser.url !== 'about:blank';
    setText('#browserLiveLabel', active ? (DECK.browser.loading ? 'LOADING' : 'LIVE') : 'IDLE');
  }

  function openDrawer(tab) {
    state.browserOpen = true;
    state.opsSuppressed = false;
    browserDrawer.classList.add('show');
    browserDrawer.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('drawer-open');
    setDrawerTab(tab || state.drawerTab || 'ops');
  }

  function openBrowser() {
    openDrawer('browser');
  }

  function closeBrowser() {
    state.browserOpen = false;
    state.opsSuppressed = true;
    browserDrawer.classList.remove('show');
    browserDrawer.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('drawer-open');
    stopBrowserPolling();
  }

  $('#opsBtn')?.addEventListener('click', function () {
    if (state.browserOpen && state.drawerTab === 'ops') closeBrowser();
    else openDrawer('ops');
  });
  $('#browserBtn').addEventListener('click', function () {
    if (state.browserOpen && state.drawerTab === 'browser') closeBrowser();
    else openDrawer('browser');
  });
  $('#tabOps')?.addEventListener('click', function () { setDrawerTab('ops'); });
  $('#tabBrowser')?.addEventListener('click', function () { setDrawerTab('browser'); });
  $('#opsClear')?.addEventListener('click', function () {
    state.ops = [];
    state.opsRun = null;
    renderOps();
    toast('操作记录已清空');
  });
  $('#browserClose').addEventListener('click', closeBrowser);
  $('#browserTakeover').addEventListener('click', function () {
    if (desktop?.focusConsoleBrowser) {
      desktop.focusConsoleBrowser().catch(function () {});
      toast('已切到主窗口的浏览器');
    } else {
      toast('实时接管需要桌面版');
    }
  });
  $$('[data-open-browser]').forEach(function (node) {
    node.addEventListener('click', openBrowser);
  });

  /* ---------------- 侧边浮出的信息卡 ----------------
     AI 在浏览器里操作时，这里实时出画面；做完之后变成一张汇报卡。
     它在右栏里占自己的位置，挤不下了球就让位——两者不会互相压住。 */
  var liveState = { report: null, timer: null };

  function browserActive() {
    var url = DECK.browser?.url;
    return Boolean(url) && url !== 'about:blank';
  }

  var BROWSER_LABELS = {
    open: '打开页面', navigate: '打开页面', type: '输入', click: '点击',
    read: '读取页面', screenshot: '截图', scroll: '滚动', extract: '提炼', find: '查找',
  };

  function liveToolLabel(name) {
    var raw = String(name || '');
    if (raw.indexOf('browser.') === 0) return BROWSER_LABELS[raw.slice(8)] || '浏览器操作';
    return toolLabel(raw);
  }

  function renderLiveSteps() {
    var box = $('#liveSteps');
    if (!box) return;
    box.textContent = '';
    (state.ops || []).slice(-3).reverse().forEach(function (op) {
      var row = make('div', 'live-step' + (op.status === 'running' ? ' run' : ''));
      row.appendChild(make('i'));
      row.appendChild(make('span', 'k', '/' + (op.name || 'tool')));
      row.appendChild(make('span', 't', liveToolLabel(op.name)));
      row.appendChild(make('span', 'a', formatToolArgs(op.args) || ''));
      row.appendChild(make('span', 'm', op.ms ? op.ms + 'ms' : (op.status || '')));
      box.appendChild(row);
    });
  }

  function clearLiveReport() {
    liveState.report = null;
    clearTimeout(liveState.timer);
    liveState.timer = null;
    renderLiveCard();
  }

  function renderLiveCard() {
    var card = $('#liveCard');
    if (!card) return;
    var tag = $('#liveTag');
    var title = $('#liveTitle');
    var meta = $('#liveMeta');
    var body = $('#liveBody');
    var report = liveState.report;
    var live = browserActive();

    card.classList.toggle('no-browser', !live);
    var core = $('.core');
    /* 信息卡一出现，小球就往旁边让位：两者不会互相压住 */
    if (core) {
      core.classList.toggle('live', Boolean(report) || live);
      scheduleFitOrb();
    }

    if (report) {
      card.hidden = false;
      card.classList.add('report');
      if (tag) tag.textContent = report.tag || 'REPORT';
      if (title) title.textContent = report.title || '';
      if (meta) meta.textContent = (report.meta || []).join(' · ');
      if (body) {
        body.textContent = '';
        var wrap = make('div', 'live-report');
        wrap.appendChild(make('h4', '', report.title || '通知'));
        if (report.body) wrap.appendChild(make('p', '', report.body));
        if ((report.meta || []).length) {
          var metas = make('div', 'tx-meta');
          report.meta.forEach(function (item) { metas.appendChild(make('span', '', item)); });
          wrap.appendChild(metas);
        }
        var acts = make('div', 'live-acts');
        var primary = make('button', '', report.action || '知道了');
        primary.type = 'button';
        primary.addEventListener('click', function () {
          try { report.onPrimary?.(); } catch { /* ignore */ }
          clearLiveReport();
        });
        acts.appendChild(primary);
        if (report.secondary) {
          var secondary = make('button', 'ghost', report.secondary);
          secondary.type = 'button';
          secondary.addEventListener('click', function () {
            try { report.onSecondary?.(); } catch { /* ignore */ }
            clearLiveReport();
          });
          acts.appendChild(secondary);
        }
        acts.appendChild(make('span', 'tx-info', report.info || 'TRANSMISSION'));
        wrap.appendChild(acts);
        body.appendChild(wrap);
      }
      return;
    }

    card.classList.remove('report');
    if (!live) { card.hidden = true; return; }
    card.hidden = false;
    if (tag) tag.textContent = DECK.browser.loading ? 'LOADING' : 'LIVE';
    if (title) title.textContent = hostOf(DECK.browser.url);
    if (meta) meta.textContent = DECK.browser.title || 'AI 正在浏览';
    if (body) body.textContent = '';
    renderLiveSteps();
  }

  /* ---------------- Transmission 汇报 ----------------
     汇报不再飘在右上角，而是落进右栏那张信息卡：结果才是主角。 */
  function showTransmission(data) {
    if (!data) return;
    clearTimeout(liveState.timer);
    liveState.report = data;
    renderLiveCard();
    if (!data.approval && data.autoDismiss !== false) {
      liveState.timer = setTimeout(function () { clearLiveReport(); }, data.dismissMs || 12000);
    }
  }

  $('#liveClose')?.addEventListener('click', function () { clearLiveReport(); });
  $('#liveView')?.addEventListener('click', function () { openBrowser(); });

  function maybeShowMinimalApproval() {
    if (document.documentElement.dataset.layout !== 'minimal') return;
    var first = DECK.approvals[0];
    if (!first || shownApprovalTx.has(first.id)) return;
    showApprovalTransmission(first);
  }

  function showApprovalTransmission(item) {
    if (!item || shownApprovalTx.has(item.id)) return;
    shownApprovalTx.add(item.id);
    showTransmission({
      channel: 'APPROVAL / REQUIRED',
      tag: String(item.tool || 'TOOL').toUpperCase(),
      title: '需要你确认：' + approvalTitle(item),
      body: argsSummary(item.args),
      meta: ['SESSION · ' + (item.sessionId || 'main'), 'SCOPE · ONCE', 'AT · ' + shortTime(item.at)],
      action: '允许',
      secondary: '拒绝',
      info: 'WAITING FOR INPUT',
      approval: true,
      onPrimary: function () { resolveApproval(item, true); },
      onSecondary: function () { resolveApproval(item, false); },
    });
  }

  function showTaskTransmission(group) {
    showTransmission({
      channel: 'TASK / ' + String(group.status || '').toUpperCase(),
      tag: group.status === 'review' ? 'REVIEW READY' : 'STATE CHANGE',
      title: group.title || '任务状态更新',
      body: group.lastLine || ('任务状态：' + statusLabel(group.status)),
      meta: ['DEVICE · ' + (group.device || 'local'), 'ENGINE · ' + (group.engineLabel || '内置'), 'STATE · ' + statusLabel(group.status)],
      action: '查看任务流',
      info: 'TRANSMISSION',
      onPrimary: function () { setLayout('dense', true); },
    });
  }

  function showDeviceTransmission(device, online) {
    showTransmission({
      channel: 'DEVICE / STATUS',
      tag: online ? 'RECONNECTED' : 'DISCONNECTED',
      title: (device.name || device.id) + (online ? ' 重新上线' : ' 已离线'),
      body: online ? '设备心跳恢复，任务队列可以继续下发。' : '设备心跳中断，远程任务会暂时排队。',
      meta: ['DEVICE · ' + (device.name || device.id), online ? 'ONLINE' : 'OFFLINE', 'NODE · ' + (device.id || '—')],
      action: '知道了',
      info: online ? 'CHANNEL RESTORED' : 'CHANNEL LOST',
      autoDismiss: true,
    });
  }

  $('#eventBtn').addEventListener('click', function () {
    showTransmission({
      channel: 'SYSTEM / SELF CHECK',
      tag: 'LINK VERIFIED',
      title: '中控台自检汇报',
      body: '语音链路、实时事件和浏览器侧窗已接入。当前 ' + DECK.groups.length + ' 个任务、'
        + DECK.approvals.length + ' 条待审批、' + state.requests + ' 个实时事件。',
      meta: ['STT · ' + (state.voice?.capabilities?.ptt ? 'READY' : 'OFF'), 'TTS · ' + (state.voice?.ttsProvider || '—').toUpperCase(), 'LINK · ONLINE'],
      action: '知道了',
      info: 'SELF TEST · 10S',
      dismissMs: 10000,
    });
  });

  /* ---------------- 屏幕设置 / 桌面控制 ---------------- */
  var overlay = $('#screenOverlay');

  function selectedDisplay() {
    return (state.displays || []).find(function (display) {
      return String(display.id) === String(state.selectedScreen);
    }) || (state.displays || []).find(function (display) { return display.primary; }) || (state.displays || [])[0] || null;
  }

  function updateScreenChip() {
    var display = selectedDisplay();
    if (!display) { setText('#screenChipText', '屏幕 —'); return; }
    setText('#screenChipText', '屏幕 ' + pad(display.index));
    var chip = $('#screenChip');
    if (chip) chip.title = '屏幕 ' + pad(display.index) + ' · ' + display.width + '×' + display.height;
  }

  function renderMonitors() {
    var grid = $('#monitorGrid');
    if (!grid) return;
    grid.textContent = '';
    if (!state.displays.length) {
      grid.appendChild(make('div', 'approvals-empty', '没有检测到显示器信息'));
      return;
    }
    state.displays.forEach(function (display) {
      var button = make('button', 'monitor' + (String(display.id) === String(state.selectedScreen) ? ' selected' : ''));
      button.type = 'button';
      button.dataset.displayId = display.id;
      button.appendChild(make('span', 'inuse', '当前中控屏'));
      var preview = make('div', 'monitor-preview');
      preview.innerHTML = '<div class="mini"><div class="mini-side"><i></i><i></i><i></i><i></i></div><div class="mini-main"><span class="mini-orb"></span><span class="mini-line"></span></div></div>';
      button.appendChild(preview);
      var meta = make('div', 'monitor-meta');
      var copy = make('div');
      copy.appendChild(make('b', '', '显示器 ' + display.index + (display.primary ? ' · 主屏' : '')));
      copy.appendChild(make('small', '', display.width + '×' + display.height + ' · ' + (display.scaleFactor || 1) + 'x'));
      meta.appendChild(copy);
      var pick = make('span', 'pick');
      pick.innerHTML = '<svg class="ic"><use href="#i-check"/></svg>';
      meta.appendChild(pick);
      button.appendChild(meta);
      button.addEventListener('click', function () {
        state.selectedScreen = String(display.id);
        renderMonitors();
        updateScreenChip();
      });
      grid.appendChild(button);
    });
  }

  function applyToggles(settings) {
    if ($('#toggleFull')) $('#toggleFull').checked = settings.fullscreen !== false;
    if ($('#toggleTop')) $('#toggleTop').checked = Boolean(settings.alwaysOnTop);
  }

  async function refreshConsoleUI() {
    if (!desktop?.consoleState) {
      if ($('#desktopOnlyNote')) $('#desktopOnlyNote').hidden = false;
      if ($('#consoleExit')) $('#consoleExit').hidden = true;
      setText('#displayDetect', '浏览器预览 · 多屏控制需要桌面版');
      setText('#screenChipText', '屏幕 —');
      renderMonitors();
      return;
    }
    try {
      var st = await desktop.consoleState();
      state.consoleState = st;
      state.displays = st.displays || [];
      const selectedExists = state.displays.some(function (display) {
        return String(display.id) === String(state.selectedScreen);
      });
      if (!state.selectedScreen || !selectedExists) {
        state.selectedScreen = String(st.settings?.displayId || (state.displays.find(function (d) { return d.primary; }) || {}).id || '');
      }
      applyToggles(st.settings || {});
      renderMonitors();
      updateScreenChip();
      if ($('#desktopOnlyNote')) $('#desktopOnlyNote').hidden = true;
      if ($('#consoleExit')) $('#consoleExit').hidden = false;
      setText('#displayDetect', '检测到 ' + state.displays.length + ' 台显示器 · 当前中控台 ' + (st.open ? '已打开' : '未打开'));
      syncFsIcon(Boolean(st.fullscreen));
    } catch {
      setText('#displayDetect', '读取显示器失败');
    }
  }

  function openSheet() {
    if (state.browserOpen) closeBrowser();
    state.sheetOpen = true;
    overlay.classList.add('show');
    overlay.setAttribute('aria-hidden', 'false');
    renderOrbStylePicker();
    syncVoiceSettings();
    void refreshVoice().then(function () { void loadVoiceDevices(); });
    void refreshConsoleUI();
  }

  function closeSheet() {
    state.sheetOpen = false;
    overlay.classList.remove('show');
    overlay.setAttribute('aria-hidden', 'true');
  }

  $('#screenChip').addEventListener('click', openSheet);
  $('#settingsBtn').addEventListener('click', openSheet);
  $('#closeSheet').addEventListener('click', closeSheet);
  $('#cancelSheet').addEventListener('click', closeSheet);
  overlay.addEventListener('click', function (e) { if (e.target === overlay) closeSheet(); });

  $('#applyScreen').addEventListener('click', async function () {
    if (!desktop?.applyConsole) return toast('多屏控制需要桌面版');
    try {
      var st = await desktop.applyConsole({
        displayId: state.selectedScreen,
        fullscreen: Boolean($('#toggleFull')?.checked),
        alwaysOnTop: Boolean($('#toggleTop')?.checked),
      });
      if (st) {
        state.consoleState = st;
        state.displays = st.displays || state.displays;
        if (st.settings?.displayId) state.selectedScreen = String(st.settings.displayId);
        applyToggles(st.settings || {});
        updateScreenChip();
        syncFsIcon(Boolean(st.fullscreen));
      }
      toast('已应用 · 中控台屏幕设置');
      closeSheet();
    } catch (err) {
      toast(err.message || '应用失败');
    }
  });

  $('#fsPreview').addEventListener('click', async function () {
    if (desktop?.applyConsole) {
      try {
        var st = await desktop.applyConsole({
          displayId: state.selectedScreen,
          fullscreen: true,
          alwaysOnTop: Boolean($('#toggleTop')?.checked),
        });
        if (st) state.consoleState = st;
        closeSheet();
        syncFsIcon(true);
      } catch (err) {
        toast(err.message || '全屏失败');
      }
      return;
    }
    if (!document.fullscreenElement) {
      try { await document.documentElement.requestFullscreen(); } catch { toast('当前环境不支持全屏'); }
    } else {
      document.exitFullscreen().catch(function () {});
    }
  });

  $('#applyVoice').addEventListener('click', async function () {
    var enabled = Boolean($('#toggleVoiceEnabled')?.checked);
    var wakeWord = String($('#voiceWakeInput')?.value || '').trim() || '小坚果';
    var wakeReply = String($('#voiceWakeReplyInput')?.value ?? '').trim();
    var chatEnabled = Boolean($('#toggleVoiceChat')?.checked);
    var inputDevice = String($('#voiceDeviceSelect')?.value || '');
    try {
      var result = await api('/api/voice/config', {
        method: 'PUT',
        body: { enabled: enabled, wakeWord: wakeWord, wakeReply: wakeReply, chatEnabled: chatEnabled, directChat: false, continuous: false, inputDevice: inputDevice },
      });
      applyVoiceState(result);
      if (result.enabled && !result.running) {
        toast('语音已开启但未监听：' + (result.reason || result.lastError || '请检查麦克风权限'), true);
      } else {
        toast(result.enabled ? '语音已开启 · 唤醒词「' + result.wakeWord + '」' : '语音已关闭');
      }
      syncVoiceSettings();
    } catch (err) {
      toast('语音设置保存失败：' + (err.message || err), true);
    }
  });

  $('#testVoice')?.addEventListener('click', function () {
    var name = assistantLabel();
    toast('正在合成试听语音，请稍候…');
    void playConsoleSpeech('你好，我是' + name + '。现在的声音你听得清楚吗？', { test: true });
  });

  $('#consoleExit').addEventListener('click', function () {
    closeSheet();
    if (desktop?.closeConsole) desktop.closeConsole().catch(function () {});
    else window.close();
  });

  async function toggleConsoleFullscreen() {
    if (desktop?.applyConsole && state.consoleState) {
      try {
        var st = await desktop.applyConsole({ fullscreen: !state.consoleState.fullscreen });
        if (st) state.consoleState = st;
        syncFsIcon(Boolean(state.consoleState?.fullscreen));
      } catch (err) {
        toast(err.message || '切换全屏失败');
      }
      return;
    }
    if (!document.fullscreenElement) {
      try { await document.documentElement.requestFullscreen(); } catch { toast('当前环境不支持全屏'); }
    } else {
      document.exitFullscreen().catch(function () {});
    }
  }

  async function refreshServerHealth() {
    try {
      var h = await api('/api/health');
      state.server = h.server || null;
      if (h.mode === 'client') {
        if (h.server?.connected) {
          setText('#footerLink', '● 服务器已连接');
          setText('#footerStatus', '本地优先 · 已同步');
        } else {
          setText('#footerLink', '● 服务器离线 · 本地可用');
          setText('#footerStatus', '后台重连中');
        }
      } else {
        setText('#footerLink', '● 本地模式');
        setText('#footerStatus', '中控台');
      }
    } catch {
      setText('#footerLink', '● 本机内核不可达');
    }
  }

  async function init() {
    setPhase('idle');
    syncPermissionUI();
    syncPermissionBackend();
    renderActivity();
    renderOps();
    void ensureConsoleVoice().then(function () { void loadVoiceDevices(); });
    void reportConsolePresence(true, document.hasFocus());
    startPresenceHeartbeat();
    window.addEventListener('focus', function () { reportConsolePresence(true, true); });
    window.addEventListener('blur', function () { reportConsolePresence(true, false); });
    document.addEventListener('visibilitychange', function () {
      reportConsolePresence(true, !document.hidden && document.hasFocus());
    });
    document.addEventListener('pointerdown', function () {
      unlockAudio();
      reportConsolePresence(true, true);
    }, true);
    window.addEventListener('beforeunload', function () {
      if (presenceTimer) clearInterval(presenceTimer);
      presenceTimer = null;
      reportConsolePresence(false, false);
    });
    if (TOKEN) {
      connectEvents();
      await refreshAll(true);
      void loadChat();
      void loadIdentity();
    } else {
      setText('#footerLink', '● 未连接');
      setText('#footerStatus', '需要密码');
    }
    void refreshConsoleUI();
    void loadBrowser();
    void refreshServerHealth();
    setInterval(function () { if (TOKEN) void refreshServerHealth(); }, 8000);
    setInterval(function () {
      if (!TOKEN) return;
      void loadLive();
      void loadApprovals();
      void loadDevices();
    }, 12000);
    setInterval(function () {
      if (state.feedNote && state.feedNoteSince) renderFeed();
      if (state.opsRun && !state.opsRun.done) setText('#opsElapsed', elapsedText(state.opsRun.startedAt));
    }, 1000);
    setInterval(function () {
      if (!state.browserOpen) void loadBrowser();
    }, 3200);
    /* 浏览器画面：右栏信息卡和运行监控抽屉共用同一帧 */
    setInterval(function () { void refreshBrowserFrame(); }, 900);
    renderLiveCard();
  }

  init();

  if (localStorage.getItem('n0ts.deck.debug') === '1') {
    window.__n0tsDeckDebug = {
      pushOpStart: pushOpStart,
      pushOpResult: pushOpResult,
      renderOps: renderOps,
      openDrawer: openDrawer,
      setDrawerTab: setDrawerTab
    };
  }

/* ---------------- 语音小球 Canvas（默认「经纬点阵球」+ 自由切换内核，无边缘裁切） ---------------- */
  var ORB_KEY = 'n0ts.deck.orb';
  /* 小球配色跟着主题走：--text / --accent 变了就重取一次 */
  var dotTheme = { fg: '#eaf4fb', accent: '#38bdf8', at: 0 };
  function dotThemeRefresh() {
    var cs = getComputedStyle(document.documentElement);
    dotTheme.fg = (cs.getPropertyValue('--text') || '').trim() || '#eaf4fb';
    dotTheme.accent = (cs.getPropertyValue('--accent') || '').trim() || '#38bdf8';
    dotTheme.at = performance.now();
  }
  function dotThemeEnsure() {
    if (performance.now() - dotTheme.at > 1500) dotThemeRefresh();
  }

  var ORB_STYLES = [
    { id: 'dotgrid', name: '经纬点阵球',   desc: '默认 · 点是唯一的像素' },
    { id: 'swarm',   name: '蜂群动态连线球', desc: '粒子动态结网' },
    { id: 'neural',  name: '贾维斯神经蛛网', desc: '3D 突触脉冲核' },
    { id: 'reactor', name: '方舟反应堆',     desc: '旋转分段能量环' },
    { id: 'globe',   name: '全息经纬扫描球', desc: '激光切片扫描' },
    { id: 'ribbon',  name: '全息声浪丝带',   desc: 'F.R.I.D.A.Y 声纹' },
    { id: 'crt',     name: '琥珀线框球',     desc: '复古显像管 · 经纬线框' },
    { id: 'pearl',   name: '珍珠球',         desc: '北欧冷雾 · 磨砂珍珠' },
    { id: 'classic', name: '以太流光球',     desc: '经典流体光球' }
  ];
  var currentOrbStyle = localStorage.getItem(ORB_KEY) || 'dotgrid';
  if (!ORB_STYLES.some(function (o) { return o.id === currentOrbStyle; })) currentOrbStyle = 'dotgrid';

  function renderOrbStylePicker() {
    var box = $('#orbStyleGrid');
    if (!box) return;
    box.textContent = '';
    ORB_STYLES.forEach(function (item) {
      var btn = make('button', 'orb-opt' + (currentOrbStyle === item.id ? ' selected' : ''));
      btn.type = 'button';
      btn.dataset.orbId = item.id;
      var cvs = make('canvas');
      cvs.width = 168;
      cvs.height = 168;
      var mctx = cvs.getContext('2d');
      if (mctx) {
        mctx.setTransform(2, 0, 0, 2, 0, 0);
        renderOrbOn(mctx, 84, 84, item.id, performance.now(), state.phase, Math.max(0.32, state.amp || 0.32));
      }
      btn.appendChild(cvs);
      btn.appendChild(make('b', '', item.name));
      btn.appendChild(make('small', '', item.desc));
      btn.addEventListener('click', function () {
        currentOrbStyle = item.id;
        localStorage.setItem(ORB_KEY, item.id);
        localStorage.setItem('n0ts.deck.orb.auto', '0');   // 手动挑过就不再被主题改回去
        if (orbWrapEl) orbWrapEl.dataset.orb = item.id;
        scheduleResizeOrb();
        $$('#orbStyleGrid .orb-opt').forEach(function (opt) {
          opt.classList.toggle('selected', opt.dataset.orbId === item.id);
        });
        toast('已切换语音球：' + item.name);
      });
      box.appendChild(btn);
    });
  }

  /* 主题自带的小球内核：磷光终端 → 磷光线框球，北欧冷雾 → 珍珠球。
     用户在设置里手动挑过内核（n0ts.deck.orb.auto = 0）就不再自动改。 */
  var THEME_ORB = { amber: 'crt', frost: 'pearl' };
  function syncOrbWithTheme(themeId) {
    if (localStorage.getItem('n0ts.deck.orb.auto') === '0') return;
    var want = THEME_ORB[themeId] || 'dotgrid';
    if (currentOrbStyle === want) return;
    currentOrbStyle = want;
    localStorage.setItem(ORB_KEY, want);
    if (orbWrapEl) orbWrapEl.dataset.orb = want;
    scheduleResizeOrb();
    renderOrbStylePicker();
  }
  window.addEventListener('n0ts:theme', function (e) {
    syncOrbWithTheme(e.detail && e.detail.theme);
  });

  var eqBox = $('#orbEq');
  var eqBars = [];
  if (eqBox) {
    eqBox.textContent = '';
    for (var eqIdx = 0; eqIdx < 48; eqIdx++) {
      var b = document.createElement('i');
      eqBox.appendChild(b);
      eqBars.push(b);
    }
  }

  var SWARM_PTS = (function () {
    var pts = [], n = 82, g = Math.PI * (3 - Math.sqrt(5));
    for (var i = 0; i < n; i++) {
      var y = 1 - (i / (n - 1)) * 2;
      var r = Math.sqrt(1 - y * y);
      var th = g * i;
      pts.push([Math.cos(th) * r, y, Math.sin(th) * r, i]);
    }
    return pts;
  })();

  // 预计算邻近点连线，避免每帧做 82×82 的 O(n²) 循环。
  var SWARM_EDGES = (function () {
    var edges = [];
    for (var a = 0; a < SWARM_PTS.length; a++) {
      for (var b = a + 1; b < SWARM_PTS.length; b++) {
        var dx = SWARM_PTS[a][0] - SWARM_PTS[b][0];
        var dy = SWARM_PTS[a][1] - SWARM_PTS[b][1];
        var dz = SWARM_PTS[a][2] - SWARM_PTS[b][2];
        if (dx * dx + dy * dy + dz * dz < 0.36) edges.push([a, b]);
      }
    }
    return edges;
  })();

  var WEB_DATA = (function () {
    var nodes = [], count = 34;
    for (var i = 0; i < count; i++) {
      var phi = Math.acos(1 - 2 * (i + 0.5) / count);
      var th = Math.PI * (1 + Math.sqrt(5)) * i;
      var rad = 0.74 + ((i * 19) % 7) * 0.04;
      nodes.push([Math.sin(phi) * Math.cos(th) * rad, Math.cos(phi) * rad, Math.sin(phi) * Math.sin(th) * rad]);
    }
    var edges = [];
    for (var a = 0; a < nodes.length; a++) {
      for (var b = a + 1; b < nodes.length; b++) {
        var dx = nodes[a][0] - nodes[b][0], dy = nodes[a][1] - nodes[b][1], dz = nodes[a][2] - nodes[b][2];
        if (dx * dx + dy * dy + dz * dz < 0.56) edges.push([a, b]);
      }
    }
    return { nodes: nodes, edges: edges };
  })();

  function proj3(x, y, z, rx, ry, cx, cy, scale) {
    var x1 = x * Math.cos(ry) - z * Math.sin(ry);
    var z1 = x * Math.sin(ry) + z * Math.cos(ry);
    var y2 = y * Math.cos(rx) - z1 * Math.sin(rx);
    var z2 = y * Math.sin(rx) + z1 * Math.cos(rx);
    var p = 2.4 / (2.7 - z2);
    return [cx + x1 * scale * p, cy + y2 * scale * p, z2];
  }

  function rgbaRgb(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + clamp(a, 0, 1).toFixed(3) + ')';
  }

  var orbWrapEl = $('#orbWrap');
  var canvas = $('#orb');
  if (orbWrapEl) orbWrapEl.dataset.orb = currentOrbStyle;
  var ctx2d = canvas.getContext('2d', { alpha: true, desynchronized: true });
  var cw = 0, ch = 0, orbR = 0;

  var BLOBS = [
    { base: 0.0, speed: 0.36, orbit: 0.20, size: 0.46, color: '56,189,248' },
    { base: 2.1, speed: -0.24, orbit: 0.28, size: 0.38, color: '6,182,212' },
    { base: 4.2, speed: 0.18, orbit: 0.16, size: 0.34, color: '165,243,252' },
    { base: 1.2, speed: -0.31, orbit: 0.24, size: 0.30, color: '14,165,233' },
    { base: 3.4, speed: 0.22, orbit: 0.12, size: 0.30, color: '186,230,253' },
    { base: 5.1, speed: -0.14, orbit: 0.26, size: 0.26, color: '2,132,199' }
  ];

  var BAR_COUNT = 88;
  var levels = new Float32Array(BAR_COUNT);

  function resizeOrb() {
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var w = Math.round(rect.width);
    var h = Math.round(rect.height);
    if (Math.abs(w - cw) < 1 && Math.abs(h - ch) < 1) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    cw = w;
    ch = h;
  }

  var resizeScheduled = false;
  function scheduleResizeOrb() {
    if (resizeScheduled) return;
    resizeScheduled = true;
    requestAnimationFrame(function () {
      resizeScheduled = false;
      resizeOrb();
    });
  }

  /* 小球按舞台实测尺寸画：舞台多高，球就多大，永远不溢出、不压住下面的信息卡。
     占位框之外的东西（招呼语、状态字、声纹条、对话）连同它们的外边距和相互间距
     一起量出来，剩下的才是球能占的地方。 */
  var orbStageEl = $('#orbStage');
  var fitScheduled = false;

  /* flex 项的 margin-top 可能是 auto —— 浏览器会把解析值变成实际占用的 px，
     读不出「是不是 auto」。CSS 里用 --mt-top 标出来，这里据此还原：
     auto 的那部分不吃预算，剩下的空间该给谁给谁。 */
  function flexMarginTop(node) {
    var cs = getComputedStyle(node);
    var raw = (cs.getPropertyValue('--mt-top') || '').trim();
    if (raw) {
      var n = parseFloat(raw);
      return isNaN(n) ? 0 : n;
    }
    return parseFloat(cs.marginTop) || 0;
  }

  function fitOrb() {
    if (!orbWrapEl || !orbStageEl) return;
    var stage = orbStageEl.getBoundingClientRect();
    if (!stage.height || !stage.width) return;
    var cs = getComputedStyle(orbStageEl);
    var gap = parseFloat(cs.rowGap) || parseFloat(cs.gap) || 0;
    var pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    /* 参与布局的子元素：display:none 的不算 flex item，也不占间距 */
    var items = Array.prototype.slice.call(orbStageEl.children).filter(function (node) {
      return getComputedStyle(node).display !== 'none';
    }).sort(function (a, b) {
      return (parseInt(getComputedStyle(a).order, 10) || 0)
           - (parseInt(getComputedStyle(b).order, 10) || 0);
    });
    var k = items.indexOf(orbWrapEl);
    if (k < 0) return;
    /* 小球上方 / 下方的内容各占多少 */
    var above = 0, below = 0;
    items.forEach(function (node, i) {
      if (node === orbWrapEl) return;
      var ncs = getComputedStyle(node);
      var space = node.getBoundingClientRect().height
        + flexMarginTop(node)
        + (parseFloat(ncs.marginBottom) || 0);
      if (i < k) above += space; else below += space;
    });
    /* 相邻子元素之间的间距 */
    above += gap * k;
    below += gap * (items.length - 1 - k);
    var box = orbStageEl.clientHeight || stage.height;
    var avail = box - pad - above - below - 4;
    var fit = Math.max(72, Math.min(stage.width, avail));
    /* 上限照设计稿：球最多占 46vh / 34vw，别在超大屏上长成一个小月亮 */
    fit = Math.min(fit, 520, Math.min(window.innerHeight * 0.46, window.innerWidth * 0.34));
    var next = Math.round(fit) + 'px';
    if (orbWrapEl.style.getPropertyValue('--orb-fit') !== next) {
      orbWrapEl.style.setProperty('--orb-fit', next);
    }
    resizeOrb();
  }

  function scheduleFitOrb() {
    if (fitScheduled) return;
    fitScheduled = true;
    requestAnimationFrame(function () {
      fitScheduled = false;
      fitOrb();
    });
  }

  if (typeof ResizeObserver !== 'undefined') {
    if (orbWrapEl) new ResizeObserver(scheduleResizeOrb).observe(orbWrapEl);
    if (orbStageEl) new ResizeObserver(scheduleFitOrb).observe(orbStageEl);
  }
  window.addEventListener('resize', scheduleFitOrb);
  scheduleFitOrb();
  resizeOrb();

  /* ---------------- 经纬点阵球（方案 04 · 点阵） ----------------
     点是唯一的像素：球体、刻度环、轨道、涟漪全部落在同一套点阵里。 */
  var DOT_PTS = (function () {
    var pts = [];
    for (var lat = -81; lat <= 81; lat += 9) {
      var la = lat * Math.PI / 180;
      var y = Math.sin(la), r = Math.cos(la);
      var n = Math.max(1, Math.round(52 * r));
      for (var k = 0; k < n; k++) {
        var th = (k / n) * Math.PI * 2;
        pts.push([Math.cos(th) * r, y, Math.sin(th) * r]);
      }
    }
    return pts;
  })();

  var dotRot = 0, dotLast = null;

  function renderDotGridOrb(ctx, w, h, now, phase, ampVal) {
    dotThemeEnsure();
    var t = now / 1000;
    var cx = w / 2, cy = h / 2;
    var base = Math.min(w, h);
    var breathe = 1 + Math.sin(t * 1.1) * 0.014 + ampVal * 0.03;
    var R = base * 0.3 * breathe;

    ctx.clearRect(0, 0, w, h);

    var speed = phase === 'thinking' || phase === 'loading' ? 2.2
      : phase === 'speaking' ? 1.5
      : phase === 'listening' ? 1.4 : 0.55;
    dotRot += (dotLast == null ? 0 : Math.min(0.1, t - dotLast)) * speed;
    dotLast = t;

    var ry = dotRot * 0.5;
    var rx = 0.34 + Math.sin(t * 0.37) * 0.14;
    var cry = Math.cos(ry), sry = Math.sin(ry), crx = Math.cos(rx), srx = Math.sin(rx);
    var band = phase === 'thinking' ? Math.sin(t * 1.6) : null;
    var dot = Math.max(1, Math.round(base * 0.011));

    /* 球体：正面亮、背面暗，边缘一圈更实 */
    ctx.fillStyle = dotTheme.fg;
    for (var i = 0; i < DOT_PTS.length; i++) {
      var p = DOT_PTS[i];
      var x1 = p[0] * cry + p[2] * sry;
      var z1 = -p[0] * sry + p[2] * cry;
      var y2 = p[1] * crx - z1 * srx;
      var z2 = p[1] * srx + z1 * crx;
      var depth = (z2 + 1) / 2;
      var edge = Math.sqrt(x1 * x1 + y2 * y2);
      var a = 0.06 + 0.6 * depth * depth + 0.3 * Math.pow(edge, 8);
      if (band !== null) {
        var d = (y2 - band) / 0.12;
        a += 0.5 * Math.exp(-d * d);
      }
      ctx.globalAlpha = Math.max(0.05, Math.min(1, a));
      ctx.fillRect(Math.round(cx + x1 * R - dot / 2), Math.round(cy + y2 * R - dot / 2), dot, dot);
    }
    ctx.globalAlpha = 1;

    /* 刻度环：60 秒一圈，当前秒最亮 */
    var ringR = R * 1.42, N = 120;
    var secIdx = Math.round((new Date().getSeconds() / 60) * N) % N;
    ctx.fillStyle = dotTheme.fg;
    for (var j = 0; j < N; j++) {
      var ang = j / N * Math.PI * 2 - Math.PI / 2;
      var dd = Math.abs(j - secIdx);
      dd = Math.min(dd, N - dd);
      var a2 = dd === 0 ? 1 : dd < 3 ? 0.5 : (j % 2 === 0 ? 0.2 : 0.07);
      ctx.globalAlpha = a2;
      ctx.fillRect(Math.round(cx + Math.cos(ang) * ringR), Math.round(cy + Math.sin(ang) * ringR), 1, 1);
    }
    ctx.globalAlpha = 1;

    /* 外层弧段：两层轨道，各自缓慢反向旋转 */
    var ARCS = [[1.16, 3, 0.52, 0.11, 0.22], [1.58, 2, 1.05, -0.07, 0.13]];
    for (var s = 0; s < ARCS.length; s++) {
      var A = ARCS[s], rr = R * A[0], span = A[2];
      var start = dotRot * A[3] * 2 + s * 1.7;
      ctx.fillStyle = dotTheme.fg;
      ctx.globalAlpha = A[4];
      for (var q = 0; q < A[1]; q++) {
        var a0 = start + q * Math.PI * 2 / A[1];
        var n2 = Math.max(2, Math.round(span * rr));
        for (var m = 0; m < n2; m++) {
          var an = a0 + m / n2 * span;
          ctx.fillRect(Math.round(cx + Math.cos(an) * rr), Math.round(cy + Math.sin(an) * rr), 1, 1);
        }
      }
    }
    ctx.globalAlpha = 1;

    /* 聆听 / 说话：球外一圈圈外扩的涟漪 */
    if (phase === 'listening' || phase === 'speaking') {
      ctx.fillStyle = dotTheme.accent;
      for (var q2 = 0; q2 < 2; q2++) {
        var ph = (t * 0.45 + q2 * 0.5) % 1;
        var rrr = R * (1.12 + ph * 0.85);
        ctx.globalAlpha = (1 - ph) * (0.24 + ampVal * 0.5);
        for (var m2 = 0; m2 < 96; m2++) {
          var a3 = m2 / 96 * Math.PI * 2;
          ctx.fillRect(Math.round(cx + Math.cos(a3) * rrr), Math.round(cy + Math.sin(a3) * rrr), 1, 1);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  /* ------------------------------------------------------------------
     状态动效层：待机 / 聆听 / 思考 / 回复，四种状态一眼分得开。
     这一层画在球体之上，所以不管底下选的是哪种小球样式，
     状态提示都是同一套语言。
     ------------------------------------------------------------------ */
  function drawPhaseFx(ctx, cx, cy, R, t, phase, ampVal, C) {
    if (phase === 'idle') {
      /* 待机：一圈很慢的呼吸虚线 —— 亮一点点，说明「醒着，只是在等」 */
      var k = (t * 0.15) % 1;
      ctx.save();
      ctx.setLineDash([3, 10]);
      ctx.lineDashOffset = -t * 14;
      ctx.beginPath();
      ctx.arc(cx, cy, R * (1.22 + k * 0.18), 0, Math.PI * 2);
      ctx.strokeStyle = rgbaRgb(C.c2, 0.14 + (1 - k) * 0.16);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (phase === 'listening') {
      /* 聆听：声波一圈圈往外扩，扩多快跟着麦克风音量 */
      for (var i = 0; i < 3; i++) {
        var p = (t * (0.5 + ampVal * 0.6) + i / 3) % 1;
        var r = R * (1.05 + p * (0.44 + ampVal * 0.32));
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = rgbaRgb(C.c2, (1 - p) * (0.28 + ampVal * 0.46));
        ctx.lineWidth = 1.3 + (1 - p) * 1.3;
        ctx.stroke();
      }
      return;
    }
    if (phase === 'thinking' || phase === 'loading') {
      /* 思考：一段转动的弧 + 一条扫过球面的扫描线 */
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 1.6);
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.28, 0, Math.PI * 0.8);
      ctx.strokeStyle = rgbaRgb(C.c3, 0.7);
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.rotate(-t * 2.4);
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.42, Math.PI * 0.25, Math.PI * 0.75);
      ctx.strokeStyle = rgbaRgb(C.c1, 0.5);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
      var sy = Math.sin(t * 2.2) * R * 0.9;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2);
      ctx.clip();
      var lg = ctx.createLinearGradient(0, cy + sy - 14, 0, cy + sy + 14);
      lg.addColorStop(0, rgbaRgb(C.c3, 0));
      lg.addColorStop(0.5, rgbaRgb(C.c3, 0.46));
      lg.addColorStop(1, rgbaRgb(C.c3, 0));
      ctx.fillStyle = lg;
      ctx.fillRect(cx - R * 1.1, cy + sy - 14, R * 2.2, 28);
      ctx.restore();
      return;
    }
    if (phase === 'speaking') {
      /* 回复：随朗读节奏一张一合的声压环 */
      var sp = state.speakPulse || 0;
      for (var j = 0; j < 2; j++) {
        var k2 = (t * 0.9 + j * 0.5) % 1;
        var r2 = R * (1.04 + k2 * 0.36);
        ctx.beginPath();
        ctx.arc(cx, cy, r2, 0, Math.PI * 2);
        ctx.strokeStyle = rgbaRgb(C.c3, (1 - k2) * (0.24 + sp * 0.5));
        ctx.lineWidth = 1.5 + sp * 1.6;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, R * (1.02 + sp * 0.06), 0, Math.PI * 2);
      ctx.strokeStyle = rgbaRgb(C.c2, 0.28 + sp * 0.5);
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  /* 状态动效层的配色：跟着主题走 —— 琥珀用磷光绿，冷雾用冷蓝。 */
  function orbFxColors() {
    var theme = document.documentElement.dataset.theme;
    if (theme === 'amber') return { c1: [126, 242, 168], c2: [198, 255, 219], c3: [236, 255, 244] };
    if (theme === 'frost') return { c1: [2, 132, 199], c2: [14, 165, 233], c3: [3, 105, 161] };
    return { c1: [6, 182, 212], c2: [56, 189, 248], c3: [186, 230, 253] };
  }

  function renderOrbOn(ctx, w, h, styleId, now, phase, ampVal) {
    if (!w || !h) return;
    var fxT = now / 1000;
    var fxBase = Math.min(w, h);
    var fxR = fxBase * 0.24;
    var fxC = orbFxColors();
    if (styleId === 'dotgrid') {
      renderDotGridOrb(ctx, w, h, now, phase, ampVal);
      drawPhaseFx(ctx, w / 2, h / 2, fxR, fxT, phase, ampVal, fxC);
      return;
    }
    var t = now / 1000;
    var light = document.documentElement.dataset.theme === 'frost';
    var cx = w / 2, cy = h / 2;
    var base = Math.min(w, h);
    // 球体视觉半径控制在画布的 21.5%，确保最外层辉光在到达画布边界前已平滑归零，绝不裁切。
    var breathe = 1 + Math.sin(t * 1.1) * 0.014 + ampVal * 0.03;
    var R = base * 0.24 * breathe;
    var P = light
      ? { c1: [2, 132, 199], c2: [14, 165, 233], c3: [3, 105, 161], core: '#ffffff' }
      : { c1: [6, 182, 212], c2: [56, 189, 248], c3: [186, 230, 253], core: '#ffffff' };

    var speed = phase === 'thinking' || phase === 'loading' ? 2.25
      : phase === 'speaking' ? 1.55
      : phase === 'listening' ? 1.4
      : 0.62;

    ctx.clearRect(0, 0, w, h);

    // 4 阶无边框平滑渐隐辉光
    var maxHalo = base * 0.47;
    var halo = ctx.createRadialGradient(cx, cy, R * 0.22, cx, cy, maxHalo);
    halo.addColorStop(0, rgbaRgb(P.c2, 0.18 + ampVal * 0.22));
    halo.addColorStop(0.38, rgbaRgb(P.c1, 0.08 + ampVal * 0.08));
    halo.addColorStop(0.72, rgbaRgb(P.c1, 0.016));
    halo.addColorStop(1, rgbaRgb(P.c1, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, maxHalo, 0, Math.PI * 2);
    ctx.fill();

    var useMic = phase === 'listening' && state.micSpectrum.length && (Date.now() - state.lastMicAt < 700);
    var micBins = state.micSpectrum;

    if (styleId === 'swarm') {
      var spread = phase === 'thinking' || phase === 'loading' ? 0.74
        : phase === 'idle' ? 0.96
        : 1.0 + ampVal * 0.30;
      var ry = t * 0.52 * speed;
      var rx = Math.sin(t * 0.36) * 0.32;
      var pts = SWARM_PTS.map(function (p, idx) {
        var bin = useMic ? (micBins[idx % micBins.length] || 0) : ampVal;
        var ripple = (phase === 'listening' || phase === 'speaking')
          ? Math.sin(t * 6.5 + p[3] * 0.35) * (0.06 + bin * 0.16)
          : Math.sin(t * 2.5 + p[3]) * 0.04;
        var rad = spread + ripple;
        return proj3(p[0] * rad, p[1] * rad, p[2] * rad, rx, ry, cx, cy, R);
      });
      var maxDist = R * (phase === 'thinking' || phase === 'loading' ? 0.45 : 0.50);
      var maxD2 = maxDist * maxDist;
      for (var e = 0; e < SWARM_EDGES.length; e++) {
        var i = SWARM_EDGES[e][0], j = SWARM_EDGES[e][1];
        var dx = pts[i][0] - pts[j][0], dy = pts[i][1] - pts[j][1];
        var d2 = dx * dx + dy * dy;
        if (d2 < maxD2) {
          var strength = 1 - Math.sqrt(d2) / maxDist;
          ctx.beginPath();
          ctx.moveTo(pts[i][0], pts[i][1]);
          ctx.lineTo(pts[j][0], pts[j][1]);
          ctx.strokeStyle = rgbaRgb(phase === 'thinking' || phase === 'loading' ? P.c3 : P.c2, strength * (0.42 + ampVal * 0.36));
          ctx.lineWidth = 0.8 + strength * 0.95;
          ctx.stroke();
        }
      }
      pts.forEach(function (pt) {
        var zFade = Math.max(0.22, (pt[2] + 1.1) * 0.48);
        ctx.fillStyle = rgbaRgb(pt[2] > 0.25 ? P.c3 : P.c1, zFade);
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], (1.7 + (pt[2] + 1) * 1.15) * (1 + ampVal * 0.18), 0, Math.PI * 2);
        ctx.fill();
      });
      if (phase === 'thinking' || phase === 'loading') {
        ctx.save(); ctx.translate(cx, cy);
        ctx.rotate(t * 2.6);
        ctx.beginPath(); ctx.arc(0, 0, R * 1.24, 0, Math.PI * 0.65);
        ctx.strokeStyle = rgbaRgb(P.c3, 0.85); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.stroke();
        ctx.rotate(-t * 4.2);
        ctx.beginPath(); ctx.arc(0, 0, R * 1.38, Math.PI * 0.3, Math.PI * 0.9);
        ctx.strokeStyle = rgbaRgb(P.c1, 0.55); ctx.lineWidth = 1.6; ctx.stroke();
        ctx.restore();
      }
      if (phase === 'listening' || phase === 'speaking') {
        for (var rIdx = 0; rIdx < 2; rIdx++) {
          var prog = ((t * (phase === 'speaking' ? 1.1 : 0.8) + rIdx * 0.5) % 1);
          var rr = R * (1.06 + prog * (0.55 + ampVal * 0.22));
          ctx.beginPath();
          ctx.arc(cx, cy, rr, 0, Math.PI * 2);
          ctx.strokeStyle = rgbaRgb(P.c2, (1 - prog) * (0.34 + ampVal * 0.24));
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    } else if (styleId === 'neural') {
      var ry1 = t * 0.55 * speed, rx1 = Math.sin(t * 0.4) * 0.35;
      var pNodes = WEB_DATA.nodes.map(function (n) {
        var wv = 1 + Math.sin(n[1] * 5 + t * 5) * ampVal * 0.14;
        return proj3(n[0] * wv, n[1] * wv, n[2] * wv, rx1, ry1, cx, cy, R * 1.06);
      });
      WEB_DATA.edges.forEach(function (edge, idx) {
        var a = pNodes[edge[0]], b = pNodes[edge[1]];
        var pulse = Math.sin(t * 5.2 + idx * 0.55) > (1.05 - ampVal * 0.95);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        ctx.strokeStyle = pulse ? rgbaRgb(P.c3, 0.92) : rgbaRgb(P.c1, 0.28);
        ctx.lineWidth = pulse ? 2 : 1.1; ctx.stroke();
      });
      pNodes.forEach(function (pt) {
        ctx.fillStyle = rgbaRgb(P.c3, Math.max(0.25, (pt[2] + 1) * 0.45));
        ctx.beginPath(); ctx.arc(pt[0], pt[1], 2 + (pt[2] + 1) * 1.3, 0, Math.PI * 2); ctx.fill();
      });
    } else if (styleId === 'reactor') {
      var coreR = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.6);
      coreR.addColorStop(0, P.core); coreR.addColorStop(0.5, rgbaRgb(P.c2, 0.85)); coreR.addColorStop(1, rgbaRgb(P.c1, 0));
      ctx.fillStyle = coreR; ctx.beginPath(); ctx.arc(cx, cy, R * 0.6 * (1 + ampVal * 0.16), 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(cx, cy);
      [1.0, 1.18, 1.36].forEach(function (rr, idx) {
        ctx.save(); ctx.rotate(t * (idx % 2 ? -0.75 : 0.6) * speed);
        for (var s = 0; s < 3; s++) {
          ctx.beginPath();
          ctx.arc(0, 0, R * rr, s * (Math.PI * 2 / 3) + 0.18, (s + 1) * (Math.PI * 2 / 3) - 0.18);
          ctx.strokeStyle = rgbaRgb(idx === 1 ? P.c3 : P.c1, 0.45 + ampVal * 0.45);
          ctx.lineWidth = idx === 1 ? 3 : 1.8; ctx.stroke();
        }
        ctx.restore();
      });
      ctx.restore();
    } else if (styleId === 'globe') {
      var ry3 = t * 0.5 * speed;
      for (var lat = -3; lat <= 3; lat++) {
        var yy = lat * 0.28, rr3 = Math.sqrt(1 - yy * yy);
        ctx.beginPath();
        for (var s = 0; s <= 36; s++) {
          var a = (s / 36) * Math.PI * 2;
          var p = proj3(Math.cos(a) * rr3, yy, Math.sin(a) * rr3, 0.28, ry3, cx, cy, R * 1.12);
          if (s === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        }
        ctx.strokeStyle = rgbaRgb(P.c1, lat === 0 ? 0.72 : 0.3); ctx.lineWidth = 1.2; ctx.stroke();
      }
      var sy = Math.sin(t * 2.1 * speed) * 0.85, sr = Math.sqrt(Math.max(0.05, 1 - sy * sy));
      ctx.beginPath();
      for (var s2 = 0; s2 <= 36; s2++) {
        var a2 = (s2 / 36) * Math.PI * 2;
        var p2 = proj3(Math.cos(a2) * sr, sy, Math.sin(a2) * sr, 0.28, ry3, cx, cy, R * 1.15);
        if (s2 === 0) ctx.moveTo(p2[0], p2[1]); else ctx.lineTo(p2[0], p2[1]);
      }
      ctx.strokeStyle = rgbaRgb(P.c3, 0.95); ctx.lineWidth = 2.6; ctx.stroke();
    } else if (styleId === 'ribbon') {
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.22, 0, Math.PI * 2);
      ctx.strokeStyle = rgbaRgb(P.c1, 0.35); ctx.lineWidth = 1.6; ctx.stroke();
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R * 1.2, 0, Math.PI * 2); ctx.clip();
      for (var wv = 0; wv < 5; wv++) {
        ctx.beginPath();
        for (var x = -R * 1.2; x <= R * 1.2; x += 3) {
          var env = Math.pow(Math.cos((x / (R * 1.2)) * (Math.PI / 2)), 1.4);
          var y = Math.sin(x * (0.045 + wv * 0.012) + t * (3.6 + wv * 0.8) * speed + wv) * env * R * (0.2 + ampVal * 0.62);
          if (x === -R * 1.2) ctx.moveTo(cx + x, cy + y); else ctx.lineTo(cx + x, cy + y);
        }
        ctx.strokeStyle = rgbaRgb(wv === 0 ? P.c3 : P.c2, 0.85 - wv * 0.13); ctx.lineWidth = wv === 0 ? 3 : 1.5; ctx.stroke();
      }
      ctx.restore();
    } else if (styleId === 'crt') {
      /* 磷光线框球：显像管经纬线框 + 外圈刻度 + 炽核，磷光绿 */
      var A1 = [126, 242, 168], A2 = [198, 255, 219], A3 = [236, 255, 244];
      var ryC = t * 0.42 * speed, rxC = 0.3;
      var glowC = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.4);
      glowC.addColorStop(0, rgbaRgb(A1, 0.16 + ampVal * 0.16));
      glowC.addColorStop(1, rgbaRgb(A1, 0));
      ctx.fillStyle = glowC;
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.4, 0, Math.PI * 2); ctx.fill();
      for (var mc = 0; mc < 8; mc++) {
        var lonC = mc / 8 * Math.PI * 2;
        ctx.beginPath();
        for (var sc = 0; sc <= 40; sc++) {
          var ac = (sc / 40) * Math.PI * 2;
          var pc = proj3(Math.cos(ac) * Math.sin(lonC), Math.sin(ac), Math.cos(ac) * Math.cos(lonC), rxC, ryC, cx, cy, R);
          if (sc === 0) ctx.moveTo(pc[0], pc[1]); else ctx.lineTo(pc[0], pc[1]);
        }
        ctx.strokeStyle = rgbaRgb(A1, mc % 2 ? 0.32 : 0.5);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      for (var latC = -60; latC <= 60; latC += 30) {
        var yyC = Math.sin(latC * Math.PI / 180);
        var rrC = Math.sqrt(Math.max(0, 1 - yyC * yyC));
        ctx.beginPath();
        for (var sc2 = 0; sc2 <= 40; sc2++) {
          var ac2 = (sc2 / 40) * Math.PI * 2;
          var pc2 = proj3(Math.cos(ac2) * rrC, yyC, Math.sin(ac2) * rrC, rxC, ryC, cx, cy, R);
          if (sc2 === 0) ctx.moveTo(pc2[0], pc2[1]); else ctx.lineTo(pc2[0], pc2[1]);
        }
        ctx.strokeStyle = rgbaRgb(A2, latC === 0 ? 0.68 : 0.28);
        ctx.lineWidth = latC === 0 ? 1.6 : 1;
        ctx.stroke();
      }
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * 0.18);
      ctx.strokeStyle = rgbaRgb(A1, 0.4); ctx.lineWidth = 1;
      ctx.beginPath();
      for (var tc = 0; tc < 60; tc++) {
        var at = tc / 60 * Math.PI * 2;
        var tr1 = R * 1.16, tr2 = R * (tc % 5 === 0 ? 1.27 : 1.21);
        ctx.moveTo(Math.cos(at) * tr1, Math.sin(at) * tr1);
        ctx.lineTo(Math.cos(at) * tr2, Math.sin(at) * tr2);
      }
      ctx.stroke(); ctx.restore();
      var coreC = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.42);
      coreC.addColorStop(0, rgbaRgb(A3, 0.95));
      coreC.addColorStop(0.35, rgbaRgb(A1, 0.7));
      coreC.addColorStop(1, rgbaRgb(A1, 0));
      ctx.fillStyle = coreC;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.42 * (1 + ampVal * 0.18), 0, Math.PI * 2); ctx.fill();
    } else if (styleId === 'pearl') {
      /* 珍珠球：北欧冷雾，磨砂白球 + 冷蓝薄荷内核 + 细轨道 */
      var pr = R * (1 + Math.sin(t * 1.15) * 0.012 + ampVal * 0.03);
      ctx.save();
      ctx.translate(cx, cy + pr * 1.16); ctx.scale(1, 0.2); ctx.translate(-cx, -(cy + pr * 1.16));
      var shP = ctx.createRadialGradient(cx, cy + pr * 1.16, 0, cx, cy + pr * 1.16, pr * 0.95);
      shP.addColorStop(0, 'rgba(60,90,140,0.24)');
      shP.addColorStop(1, 'rgba(60,90,140,0)');
      ctx.fillStyle = shP;
      ctx.beginPath(); ctx.arc(cx, cy + pr * 1.16, pr * 0.95, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      var pg = ctx.createRadialGradient(cx - pr * 0.34, cy - pr * 0.38, pr * 0.05, cx, cy, pr);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.34, '#f1f5fc');
      pg.addColorStop(0.68, '#d3dff0');
      pg.addColorStop(1, '#a6bad8');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(cx, cy, pr, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-atop';
      var ic = ctx.createRadialGradient(cx - pr * 0.1, cy - pr * 0.12, 0, cx, cy, pr * 0.8);
      ic.addColorStop(0, 'rgba(122,168,255,0.9)');
      ic.addColorStop(0.45, 'rgba(183,164,255,0.5)');
      ic.addColorStop(1, 'rgba(143,227,217,0)');
      ctx.fillStyle = ic;
      ctx.beginPath(); ctx.arc(cx, cy, pr, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(120,150,200,0.32)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx, cy, pr - 0.6, 0, Math.PI * 2); ctx.stroke();
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.32);
      ctx.beginPath(); ctx.ellipse(0, 0, pr * 1.2, pr * 0.34, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(76,125,255,0.28)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.restore();
      var hg = ctx.createRadialGradient(cx - pr * 0.36, cy - pr * 0.42, 0, cx - pr * 0.36, cy - pr * 0.42, pr * 0.44);
      hg.addColorStop(0, 'rgba(255,255,255,0.8)');
      hg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(cx - pr * 0.36, cy - pr * 0.42, pr * 0.44, 0, Math.PI * 2); ctx.fill();
    } else {
      // classic 升级为浅蓝流光球
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
      var core = ctx.createRadialGradient(cx - R * 0.30, cy - R * 0.34, R * 0.06, cx, cy, R);
      core.addColorStop(0, '#ffffff');
      core.addColorStop(0.28, light ? '#7dd3fc' : '#bae6fd');
      core.addColorStop(0.66, light ? '#0284c7' : '#06b6d4');
      core.addColorStop(1, light ? '#0369a1' : '#0b141d');
      ctx.fillStyle = core;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      ctx.globalCompositeOperation = 'lighter';
      var boost = 0.10 + ampVal * 0.16;
      for (var b = 0; b < BLOBS.length; b++) {
        var blob = BLOBS[b];
        var spd = blob.speed * (phase === 'listening' ? 1.9 : phase === 'speaking' ? 1.5 : 1);
        var a = blob.base + t * spd;
        var bx = cx + Math.cos(a) * R * blob.orbit;
        var by = cy + Math.sin(a * 1.27 + blob.base) * R * blob.orbit * 0.82;
        var br = R * blob.size * (0.86 + ampVal * 0.26);
        var bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        bg.addColorStop(0, 'rgba(' + blob.color + ',' + (boost + 0.10).toFixed(3) + ')');
        bg.addColorStop(0.55, 'rgba(' + blob.color + ',' + (boost * 0.55).toFixed(3) + ')');
        bg.addColorStop(1, 'rgba(' + blob.color + ',0)');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    /* 状态动效画在球体之上：待机 / 聆听 / 思考 / 回复，四种状态一眼分得开 */
    drawPhaseFx(ctx, cx, cy, R, t, phase, ampVal, fxC);
  }

  function drawOrb(now) {
    if (!cw || !ch) return;
    // 待机也要有呼吸感：小球缓慢自转、光晕起伏，看上去是「醒着的，只是没在忙」。
    // （以前待机直接定格在 t=0，进中控台第一眼是一张死图。）
    var renderNow = now;
    var t = renderNow / 1000;
    var mic = clamp(state.micLevel || 0, 0, 1);
    var speak = clamp(state.speakPulse || 0, 0, 1);
    var target = state.phase === 'listening' ? Math.min(1, 0.35 + mic * 1.7)
      : state.phase === 'speaking' ? Math.min(1, 0.5 + speak * 1.1)
      : state.phase === 'thinking' || state.phase === 'loading' ? 0.36
      : 0.14;
    state.amp = lerp(state.amp, target, 0.1);
    state.speakPulse = lerp(speak, 0.08, 0.06);

    orbR = Math.min(cw, ch) * 0.24;
    if (orbWrapEl && orbWrapEl.dataset.orb !== currentOrbStyle) orbWrapEl.dataset.orb = currentOrbStyle;
    renderOrbOn(ctx2d, cw, ch, currentOrbStyle, renderNow, state.phase, state.amp);

    // 24 段实时语音 EQ 动效
    if (eqBars.length) {
      var micFresh = state.micSpectrum.length && (Date.now() - state.lastMicAt < 700);
      for (var i = 0; i < eqBars.length; i++) {
        var h = 4;
        if (state.phase === 'listening') {
          // 只用真实麦克风频谱；没有新数据时退回真实 RMS，绝不用假动画冒充收音。
          var v = micFresh
            ? (state.micSpectrum[i % state.micSpectrum.length] || 0)
            : (mic * (0.35 + 0.65 * Math.abs(Math.sin(t * 3.2 + i * 0.35))));
          h = 4 + clamp(v, 0, 1) * 28;
        }
        eqBars[i].style.height = h.toFixed(1) + 'px';
        eqBars[i].style.opacity = state.phase === 'listening' ? '1' : '0.45';
      }
    }

    if (state.sheetOpen) {
      $$('#orbStyleGrid canvas').forEach(function (mini) {
        var btn = mini.closest('[data-orb-id]');
        if (!btn) return;
        var mctx = mini.getContext('2d');
        if (!mctx) return;
        mctx.setTransform(2, 0, 0, 2, 0, 0);
        renderOrbOn(mctx, 84, 84, btn.dataset.orbId, renderNow, state.phase, Math.max(0.32, state.amp));
      });
    }
  }

  renderOrbStylePicker();

  var lastOrbFrame = 0;
  var orbFocused = document.hasFocus();
  window.addEventListener('focus', function () { orbFocused = true; });
  window.addEventListener('blur', function () { orbFocused = false; });
  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    // 中控台常驻副屏时窗口往往没有焦点：降到 10fps 继续画，别让小球停在那里。
    if (now - lastOrbFrame < (orbFocused ? 33 : 100)) return;
    lastOrbFrame = now;
    drawOrb(now);
  }
  requestAnimationFrame(loop);

  // 首屏就按主题选好小球内核（放在模块最后：那时点阵等常量都就绪了）
  syncOrbWithTheme(document.documentElement.dataset.theme);

})();
