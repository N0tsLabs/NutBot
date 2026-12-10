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
  var desktop = window.n0tsDesktop || null;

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
      throw new Error(data.error || data.message || ('请求失败（HTTP ' + response.status + '）'));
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
    voiceMode: 'idle',
    lastUserText: '',
    lastAiText: '',
    stream: '',
    micLevel: 0,
    micPeak: 0,
    micSpectrum: [],
    speakPulse: 0,
    lastMicAt: 0,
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
    ops: [],
    opsRun: null,
    opsSuppressed: false,
    drawerTab: 'ops'
  };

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

  if (!TOKEN) {
    setTimeout(function () {
      toast('请从坚果助手软件内打开中控台');
    }, 300);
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

  /* ---------------- 主题（复用 n0ts.theme） ---------------- */
  var THEME_KEY = 'n0ts.theme';
  function applyTheme(theme, persist) {
    var next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'light' ? '#f1f1f3' : '#0a0a0c');
    var icon = document.getElementById('themeIcon');
    if (icon) icon.innerHTML = '<use href="#' + (next === 'light' ? 'i-sun' : 'i-moon') + '"/>';
    if (persist) {
      localStorage.setItem(THEME_KEY, next);
      api('/api/config', { method: 'PUT', body: { ui: { theme: next } } }).catch(function () {});
    }
  }
  applyTheme(document.documentElement.dataset.theme || localStorage.getItem(THEME_KEY) || 'dark', false);
  document.getElementById('themeBtn').addEventListener('click', function () {
    var next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(next, true);
    toast(next === 'light' ? '已切换为浅色主题' : '已切换为深色主题');
  });
  window.addEventListener('storage', function (event) {
    if (event.key === 'n0ts.theme' && (event.newValue === 'light' || event.newValue === 'dark')) {
      applyTheme(event.newValue, false);
    }
  });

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
    els.label.textContent = PHASES[phase].label;
    els.sub.textContent = PHASES[phase].sub;
    els.mic.classList.toggle('listening', phase === 'listening');
    els.mic.setAttribute('aria-pressed', phase === 'listening' ? 'true' : 'false');
    els.speech.classList.toggle('active', phase === 'speaking' || phase === 'thinking');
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
  function latestFeed(role) {
    for (var i = state.feed.length - 1; i >= 0; i -= 1) {
      if (state.feed[i].role === role) return state.feed[i].text;
    }
    return '';
  }

  function renderFocus() {
    var userText = state.feedLive || latestFeed('user') || '';
    var aiText = state.feedStreaming || latestFeed('assistant') || '我在。';
    var userEl = $('#focusUser');
    var aiEl = $('#focusAi');
    var dots = $('#thinkingDots');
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
    if (aiEl) aiEl.classList.toggle('active', Boolean(aiActive));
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
      var row = make('div', 'history-msg' + (message.role === 'user' ? ' me' : ''), message.text);
      var who = make('span', 'who', message.role === 'user' ? '你' : assistantLabel());
      row.prepend(who);
      return row;
    });
    list.replaceChildren.apply(list, nodes);
    list.scrollTop = list.scrollHeight;
  }

  function renderFeed() {
    renderFocus();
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
    if (!bootEl) return;
    if (bootHideTimer) {
      clearTimeout(bootHideTimer);
      bootHideTimer = null;
    }
    bootEl.classList.remove('done');
    setBootText(text, tip);
  }

  function hideBoot(delay) {
    if (!bootEl) return;
    if (bootHideTimer) clearTimeout(bootHideTimer);
    bootHideTimer = setTimeout(function () {
      bootEl.classList.add('done');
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
    setPhase('idle');
  }

  function applyVoiceState(voice) {
    if (!voice || typeof voice !== 'object') return;
    state.voice = voice;
    var capabilities = voice.capabilities || {};
    var phase = voice.phase || (voice.running ? 'listening' : 'idle');
    if (phase === 'error') phase = 'idle';
    if (voice.ptt) phase = 'listening';
    if (phase === 'loading') {
      showBoot('正在加载本地语音模型…', '首次启动约 15–20 秒，请稍等');
    } else if (phase === 'listening') {
      hideBoot(600);
    } else if (phase === 'thinking' || phase === 'speaking') {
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
      setPhase('listening');
    } else if (state.phase !== 'speaking' || !state.typing) {
      setPhase('idle');
    }
    if (!voice.enabled) {
      setPhase('idle');
      els.sub.textContent = '监听已暂停，点一下小球恢复';
    } else if (phase === 'listening') {
      els.sub.textContent = voice.ptt
        ? '正在听，说完自动发送；再点一下取消'
        : '说「小坚果」或点小球说话';
    }
    var stt = voice.engine && voice.engine !== 'none'
      ? (voice.engine === 'system' ? 'System.Speech' : voice.engine)
      : (capabilities.ptt ? '可用' : '不可用');
    var tts = voice.ttsProvider === 'system' ? '系统朗读' : ('Edge · ' + (voice.edgeVoice || '晓晓').replace(/^zh-CN-/, '').replace(/Neural$/, ''));
    setText('#voiceStt', stt);
    setText('#voiceTts', tts);
    setText('#voiceWake', '“' + (voice.wakeWord || '坚果') + '”');
    setText('#voiceLatency', voice.ptt ? 'PTT' : (voice.phase === 'listening' ? 'LIVE' : '—'));
    setText('#orbCaptionText', 'STT ' + (capabilities.ptt ? 'READY' : 'OFF') + ' · TTS ' + (voice.ttsProvider === 'system' ? 'SYSTEM' : 'EDGE') + ' · WAKE ' + (voice.wakeWord || '—'));
    var dot = $('#voiceDot');
    if (dot) dot.classList.toggle('on', Boolean(capabilities.ptt || voice.running));
    var label = $('#voiceStateLabel');
    if (label) label.textContent = voice.ptt ? 'PTT' : (voice.phase || 'IDLE').toUpperCase();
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
  }

  function syncVoiceSettings() {
    var voice = state.voice;
    var toggle = $('#toggleVoiceEnabled');
    if (toggle && document.activeElement !== toggle) toggle.checked = Boolean(voice?.enabled);
    var input = $('#voiceWakeInput');
    if (input && document.activeElement !== input) input.value = voice?.wakeWord || assistantLabel();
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
        hint.textContent = '已开启，正在监听唤醒词「' + (voice.wakeWord || '—') + '」' + mic + heard;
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

  function reportConsolePresence(open, focused) {
    if (!TOKEN) return;
    api('/api/voice/console', {
      method: 'POST',
      body: { open: open, focused: focused },
    }).catch(function () {});
  }

  async function ensureConsoleVoice() {
    try {
      var status = await api('/api/voice/status');
      // 中控台默认：点小球/按空格说话，或说唤醒词；不自动把背景声发进对话。
      if (status.chatEnabled !== true || status.directChat === true || status.continuous === true) {
        var result = await api('/api/voice/config', {
          method: 'PUT',
          body: { chatEnabled: true, directChat: false, continuous: false },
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
    if (state.voice?.ptt) {
      await stopVoice();
      return;
    }
    if (state.phase === 'speaking') await stopConversation();
    state.feedLive = '正在听，请说…';
    renderFeed();
    setUserLine('正在聆听…', true);
    setPhase('listening');
    try {
      applyVoiceState(await api('/api/voice/arm', { method: 'POST' }));
    } catch (err) {
      state.feedLive = '';
      renderFeed();
      setPhase('idle');
      setUserLine(state.lastUserText, false);
      toast(err.message || '语音识别不可用');
    }
  }

  async function stopVoice() {
    // 松开/再点一下后等 VAD 把最后一句收尾，否则最后一句会被截掉。
    await new Promise(function (resolve) { setTimeout(resolve, 800); });
    try {
      applyVoiceState(await api('/api/voice/ptt', { method: 'POST', body: { action: 'stop' } }));
    } catch {
      setPhase('idle');
    }
  }

  var consoleTtsAudio = null;

  function speakLocalTest(text) {
    if (!('speechSynthesis' in window)) {
      toast('浏览器不能播放语音，请在坚果助手客户端内试听');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      var utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'zh-CN';
      utterance.rate = 1;
      utterance.onend = function () { toast('系统语音试听结束（浏览器预览）'); };
      window.speechSynthesis.speak(utterance);
      toast('浏览器预览：已使用系统语音试听');
    } catch {
      toast('试听失败，请在客户端内重试');
    }
  }

  async function playConsoleSpeech(text, options) {
    var value = String(text || '').trim();
    var test = Boolean(options && options.test);
    if (!value) return;
    if (!TOKEN) {
      if (test) speakLocalTest(value);
      return;
    }
    var controller = new AbortController();
    var watchdog = setTimeout(function () { controller.abort(); }, 20000);
    try {
      stopConsoleSpeech();
      var response = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + TOKEN,
          'content-type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          text: value,
          voice: state.voice?.edgeVoice || 'zh-CN-XiaoxiaoNeural',
          rate: state.voice?.edgeRate ?? 8,
        }),
      });
      if (!response.ok) throw new Error('语音合成失败（HTTP ' + response.status + '）');
      var blob = await response.blob();
      var url = URL.createObjectURL(blob);
      consoleTtsAudio = new Audio(url);
      consoleTtsAudio.onplaying = function () { if (test) toast('正在播放试听语音…'); };
      consoleTtsAudio.onended = function () {
        stopConsoleSpeech();
        if (state.phase === 'speaking') setPhase(state.voice?.running ? 'listening' : 'idle');
      };
      consoleTtsAudio.onerror = function () {
        stopConsoleSpeech();
        if (test) toast('语音播放失败');
      };
      await consoleTtsAudio.play();
      if (test) toast('正在播放试听语音…');
    } catch (err) {
      stopConsoleSpeech();
      if (test) toast(err.name === 'AbortError' ? '语音合成超时，请检查网络或 TTS 服务' : (err.message || '语音播放失败'));
      if (state.phase === 'speaking') setPhase(state.voice?.running ? 'listening' : 'idle');
    } finally {
      clearTimeout(watchdog);
    }
  }

  function stopConsoleSpeech() {
    if (!consoleTtsAudio) return;
    try { consoleTtsAudio.pause(); } catch { /* ignore */ }
    try { URL.revokeObjectURL(consoleTtsAudio.src); } catch { /* ignore */ }
    consoleTtsAudio = null;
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
    if (state.phase === 'speaking' || state.phase === 'thinking') {
      stopConversation();
      return;
    }
    if (state.voice?.ptt) {
      stopVoice();
      return;
    }
    // 默认按键说话：点一下开始听，说完自动发送；再点一下取消。
    startVoice();
  }
  els.orbBtn.addEventListener('click', onOrb);
  els.mic.addEventListener('click', onOrb);

  /* ---------------- 文字输入（默认隐藏；悬停/点击浮出） ---------------- */
  var composerWrap = document.querySelector('.composer-wrap');
  var composerHideTimer = null;
  var composerPinned = false;
  var attachmentsBox = $('#composerAttachments');
  var filePicker = $('#composerFile');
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
  }

  function hideComposer(force) {
    if (!composerWrap) return;
    if (!force && composerPinned) return;
    composerPinned = false;
    composerWrap.classList.remove('peek');
    document.body.classList.remove('composer-open');
    if (force && document.activeElement === els.input) els.input.blur();
    if (slashMenu) slashMenu.classList.add('hidden');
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
    if (overComposer || window.innerHeight - event.clientY < 160) showComposer(false);
    else hideComposerSoon(1100);
  });
  document.addEventListener('mouseleave', function () { hideComposerSoon(500); });
  window.addEventListener('blur', function () { hideComposerSoon(400); });
  els.input.addEventListener('focus', function () { showComposer(false); });
  els.input.addEventListener('blur', function () {
    hideComposerSoon(600);
    if (slashMenu) slashMenu.classList.add('hidden');
  });
  composerWrap?.addEventListener('pointerdown', function () { showComposer(true); });
  document.addEventListener('pointerdown', function (event) {
    var toggle = event.target && event.target.closest ? event.target.closest('#composerToggle') : null;
    if (toggle) return;
    if (composerWrap && composerWrap.contains(event.target)) return;
    if (document.activeElement === els.input) els.input.blur();
    if (composerPinned) hideComposer(true);
  }, true);
  $('#composerToggle')?.addEventListener('click', function () {
    if (composerPinned && composerWrap?.classList.contains('peek')) {
      hideComposer(true);
      return;
    }
    showComposer(true);
    els.input.focus();
  });

  function autosizeComposer() {
    if (!els.input || els.input.tagName !== 'TEXTAREA') return;
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(els.input.scrollHeight, 132) + 'px';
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

  els.input.addEventListener('paste', function (event) {
    var files = filesFromClipboard(event);
    if (!files.length) return;
    event.preventDefault();
    files.forEach(function (file) { void addFile(file); });
    showComposer(true);
  });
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
  $('#attachBtn')?.addEventListener('click', function () { filePicker?.click(); });
  filePicker?.addEventListener('change', function () {
    collectFiles(filePicker.files);
    filePicker.value = '';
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

  function toggleConsolePermission() {
    state.autoApprove = !state.autoApprove;
    toast(state.autoApprove ? '本轮工具调用将自动批准' : '工具调用会先询问你');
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

  $('#sendBtn').addEventListener('click', sendText);
  els.input.addEventListener('input', function () {
    autosizeComposer();
    renderSlash();
  });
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
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendText();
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
    if (e.code === 'Space' && !isTypingTarget(document.activeElement) && !state.sheetOpen) {
      e.preventDefault();
      if (e.repeat) return;
      if (!state.voice?.ptt) startVoice();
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

  function renderActivity() {
    var box = $('#deckActivity');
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

  async function loadChat() {
    // 加载/思考/流式/打字时，历史刷新不能覆盖屏幕上的实时状态。
    if (state.phase === 'loading' || state.phase === 'thinking' || state.phase === 'speaking' || state.typing || state.stream) return;
    try {
      var data = await api('/api/chat/messages?limit=10');
      var messages = data.messages || [];
      var lastUser = null;
      var lastAssistant = null;
      messages.forEach(function (message) {
        if (message.kind !== 'text') return;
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
      }
      state.feed = messages
        .filter(function (message) { return message.kind === 'text'; })
        .slice(-12)
        .map(function (message) {
          var fallback = message.images?.length ? '（图片）' : (message.files?.length ? '（文件）' : '');
          return {
            id: message.id,
            role: message.role === 'user' ? 'user' : 'assistant',
            text: String(message.text || fallback || ''),
          };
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
  }

  function handleChatEvent(payload) {
    if (!payload || !payload.type) return;
    if (payload.type === 'voice.state') {
      applyVoiceState(payload.voice || {});
      return;
    }
    if (payload.type === 'voice.speak') {
      clearInterval(typeTimer);
      state.typing = false;
      els.speech.classList.remove('typing');
      state.lastAiText = payload.text || '';
      els.aiLine.textContent = state.lastAiText;
      state.speakPulse = 0.8;
      state.feedNote = '';
      state.feedNoteSince = 0;
      renderFeed();
      void playConsoleSpeech(payload.text || '');
      setPhase('speaking');
      return;
    }
    if (payload.type === 'voice.stop') {
      stopConsoleSpeech();
      if (state.phase === 'speaking') setPhase('idle');
      return;
    }
    if (payload.type === 'voice.partial') {
      if (payload.text) {
        setUserLine(payload.text, true);
        state.feedLive = payload.text;
        renderFeed();
      }
      return;
    }
    if (payload.type === 'voice.heard') {
      if (payload.text) {
        setUserLine(payload.text, true);
        state.feedLive = payload.text;
        renderFeed();
      }
      return;
    }
    if (payload.type === 'voice.level') {
      updateVoiceLevel(payload);
      return;
    }
    if (payload.type === 'voice.spectrum') {
      updateVoiceSpectrum(payload.bins);
      return;
    }
    var sid = payload.sessionId || 'main';
    if (payload.type === 'run.start' && sid === 'main') {
      state.stream = '';
      state.lastAiText = '';
      state.feedLive = '';
      state.feedStreaming = '';
      state.feedNote = 'AI 正在思考…';
      state.feedNoteSince = Date.now();
      state.opsRun = { runId: payload.runId || 'run', startedAt: Date.now(), steps: 0, done: false };
      state.opsSuppressed = false;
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
      }
      return;
    }
    if (payload.type === 'tool') {
      pushOpResult(payload);
      addActivity((payload.ok === false ? '操作失败 · ' : '操作完成 · ') + (payload.name || 'tool'), payload.ms ? payload.ms + 'ms' : '', payload.ok === false ? 'warn' : 'on');
      if (/browser|navigate|web|click|scroll|snapshot/i.test(String(payload.name || ''))) {
        pushBrowserLog(payload.ok === false ? 'ERROR' : 'DONE', String(payload.name || 'browser'));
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
      if (message.kind !== 'text') return;
      if (message.role === 'user' && sid === 'main') {
        state.lastUserText = message.text || '';
        setUserLine(state.lastUserText, false);
        state.feedLive = '';
        feedPush(message);
        renderFeed();
      }
      if (message.role === 'assistant' && sid === 'main') {
        feedPush(message);
        state.feedNote = '';
        state.feedNoteSince = 0;
        state.feedStreaming = '';
        renderFeed();
        var streamed = state.stream;
        var alreadyStreamed = Boolean(streamed && streamed.trim());
        state.lastAiText = message.text || '';
        state.stream = '';
        if (state.voice?.speaking) {
          clearInterval(typeTimer);
          state.typing = false;
          els.speech.classList.remove('typing');
          els.aiLine.textContent = state.lastAiText;
          setPhase('speaking');
          return;
        }
        if (alreadyStreamed && streamed.trim() === state.lastAiText.trim()) {
          clearInterval(typeTimer);
          state.typing = false;
          els.speech.classList.remove('typing');
          els.aiLine.textContent = state.lastAiText;
          setPhase('speaking');
          state.idleTimer = setTimeout(function () {
            if (!state.voice?.speaking && state.phase === 'speaking') {
              setPhase(state.voice?.running ? 'listening' : 'idle');
            }
          }, 1200);
          return;
        }
        typeOut(state.lastAiText, function () {
          state.idleTimer = setTimeout(function () {
            if (!state.voice?.speaking && (state.phase === 'speaking' || state.phase === 'thinking')) {
              setPhase(state.voice?.running ? 'listening' : 'idle');
            }
          }, 900);
        });
      }
      return;
    }
    if (payload.type === 'run.end' && sid === 'main') {
      if (state.opsRun) {
        state.opsRun.done = true;
        state.opsRun.endedAt = Date.now();
        state.opsRun.steps = Number(payload.steps) || state.opsRun.steps || state.ops.length;
      }
      state.ops.forEach(function (op) {
        if (op.status !== 'running') return;
        op.status = payload.ok === false ? 'failed' : 'done';
        op.ms = op.ms || Math.max(0, Date.now() - op.startedAt);
      });
      renderOps();
      updateDrawerLabel();
      setText('#orbCaptionText', 'VOICE LINK');
      state.feedNote = '';
      state.feedNoteSince = 0;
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
    await Promise.allSettled([loadLive(), loadApprovals(), loadDevices(), loadAutomations(), loadConfig()]);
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
      if (!state.opsSuppressed && !state.browserOpen) openDrawer('ops');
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

  function renderBrowser(status) {
    DECK.browser = status || {};
    var active = Boolean(status?.url) && status.url !== 'about:blank';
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
    if (!state.browserOpen) return;
    var img = $('#browserFrame');
    var empty = $('#browserEmpty');
    if (!desktop?.consoleBrowserFrame) {
      if (img) { img.removeAttribute('src'); img.classList.remove('show'); }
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
      if (result?.status) renderBrowser(result.status);
    } catch { /* ignore frame errors */ }
  }

  var opsView = $('#opsView');
  var browserView = $('#browserView');

  function startBrowserPolling() {
    clearInterval(browserInterval);
    clearInterval(browserFrameInterval);
    browserInterval = setInterval(loadBrowser, 3000);
    browserFrameInterval = setInterval(refreshBrowserFrame, 900);
  }

  function stopBrowserPolling() {
    clearInterval(browserInterval);
    clearInterval(browserFrameInterval);
    browserInterval = null;
    browserFrameInterval = null;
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

  /* ---------------- Transmission 汇报 ---------------- */
  function dismissTx(el) {
    if (!el || el.classList.contains('leaving')) return;
    clearTimeout(el._txTimer);
    el.classList.add('leaving');
    setTimeout(function () { el.remove(); }, 340);
  }

  function showTransmission(data) {
    if (!data) return;
    var el = document.createElement('article');
    el.className = 'transmission' + (data.approval ? ' tx-card-approval' : '');
    el.innerHTML =
      '<div class="tx-head">' +
        '<span class="tx-signal"><i></i><i></i><i></i><i></i></span>' +
        '<span class="eyebrow"></span><time></time>' +
        '<button class="tx-close" aria-label="关闭汇报"><svg class="ic"><use href="#i-x"/></svg></button>' +
      '</div>' +
      '<div class="tx-body">' +
        '<span class="eyebrow tx-tag"></span><h3></h3><p></p><div class="tx-meta"></div>' +
      '</div>' +
      '<div class="tx-foot">' +
        '<button class="btn primary sm tx-primary"></button>' +
        '<button class="btn ghost sm tx-secondary" hidden></button>' +
        '<span class="tx-info"></span>' +
      '</div>' +
      (data.approval ? '' : '<span class="tx-progress"></span>');

    $('.tx-head .eyebrow', el).textContent = data.channel || 'TRANSMISSION';
    $('.tx-head time', el).textContent = timeText();
    $('.tx-tag', el).textContent = data.tag || '';
    $('.tx-body h3', el).textContent = data.title || '通知';
    $('.tx-body p', el).textContent = data.body || '';
    (data.meta || []).forEach(function (item) { $('.tx-meta', el).appendChild(make('span', '', item)); });
    $('.tx-primary', el).textContent = data.action || '知道了';
    var secondary = $('.tx-secondary', el);
    if (data.secondary) {
      secondary.hidden = false;
      secondary.textContent = data.secondary;
    }
    $('.tx-info', el).textContent = data.info || 'TRANSMISSION';

    var list = $('#transmissions');
    list.insertBefore(el, list.firstChild);
    while (list.children.length > 3) dismissTx(list.lastElementChild);

    $('.tx-close', el).addEventListener('click', function () { dismissTx(el); });
    $('.tx-primary', el).addEventListener('click', function () {
      try { data.onPrimary?.(); } catch { /* ignore */ }
      dismissTx(el);
    });
    secondary.addEventListener('click', function () {
      try { data.onSecondary?.(); } catch { /* ignore */ }
      dismissTx(el);
    });
    if (!data.approval && data.autoDismiss !== false) {
      el._txTimer = setTimeout(function () { dismissTx(el); }, data.dismissMs || 12000);
    }
  }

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
    var wakeWord = String($('#voiceWakeInput')?.value || '').trim() || '坚果';
    var chatEnabled = Boolean($('#toggleVoiceChat')?.checked);
    var inputDevice = String($('#voiceDeviceSelect')?.value || '');
    try {
      var result = await api('/api/voice/config', {
        method: 'PUT',
        body: { enabled: enabled, wakeWord: wakeWord, chatEnabled: chatEnabled, directChat: false, continuous: false, inputDevice: inputDevice },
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

  async function init() {
    setPhase('idle');
    renderActivity();
    renderOps();
    void ensureConsoleVoice().then(function () { void loadVoiceDevices(); });
    void reportConsolePresence(true, document.hasFocus());
    window.addEventListener('focus', function () { reportConsolePresence(true, true); });
    window.addEventListener('blur', function () { reportConsolePresence(true, false); });
    window.addEventListener('beforeunload', function () { reportConsolePresence(false, false); });
    if (TOKEN) {
      connectEvents();
      await refreshAll(true);
      void loadChat();
      void loadIdentity();
    } else {
      setText('#footerLink', '● 未连接');
      setText('#footerStatus', '请从软件内打开');
    }
    void refreshConsoleUI();
    void loadBrowser();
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

/* ---------------- 语音小球 Canvas ---------------- */
  var canvas = $('#orb');
  var ctx2d = canvas.getContext('2d');
  var cw = 0, ch = 0, orbR = 0;

  var BLOBS = [
    { base: 0.0, speed: 0.36, orbit: 0.20, size: 0.46, color: '255,255,255' },
    { base: 2.1, speed: -0.24, orbit: 0.28, size: 0.38, color: '208,208,214' },
    { base: 4.2, speed: 0.18, orbit: 0.16, size: 0.34, color: '242,242,246' },
    { base: 1.2, speed: -0.31, orbit: 0.24, size: 0.30, color: '150,150,158' },
    { base: 3.4, speed: 0.22, orbit: 0.12, size: 0.30, color: '226,226,232' },
    { base: 5.1, speed: -0.14, orbit: 0.26, size: 0.26, color: '108,108,116' }
  ];

  var BAR_COUNT = 88;
  var levels = new Float32Array(BAR_COUNT);

  function resizeOrb() {
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    cw = rect.width;
    ch = rect.height;
  }

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeOrb).observe(canvas);
  }
  window.addEventListener('resize', resizeOrb);
  resizeOrb();

  function drawOrb(now) {
    if (!cw || !ch) return;
    var t = now / 1000;
    var light = document.documentElement.dataset.theme === 'light';
    var cx = cw / 2;
    var cy = ch / 2;
    var base = Math.min(cw, ch);

    var mic = Math.max(0, Math.min(1, state.micLevel || 0));
    var speak = Math.max(0, Math.min(1, state.speakPulse || 0));
    var target = state.phase === 'listening' ? Math.min(1, 0.35 + mic * 1.7)
      : state.phase === 'speaking' ? Math.min(1, 0.5 + speak * 1.1)
      : state.phase === 'thinking' || state.phase === 'loading' ? 0.34
      : 0.14;
    state.amp = lerp(state.amp, target, 0.09);
    state.speakPulse = lerp(speak, 0.08, 0.06);

    var breathe = 1 + Math.sin(t * 1.05) * 0.012 + state.amp * 0.025;
    var R = base * 0.295 * breathe;
    orbR = R;

    ctx2d.clearRect(0, 0, cw, ch);

    /* 外发光 */
    var glow = ctx2d.createRadialGradient(cx, cy, R * 0.55, cx, cy, R * 2.15);
    glow.addColorStop(0, 'rgba(255,255,255,' + (0.16 + state.amp * 0.20).toFixed(3) + ')');
    glow.addColorStop(0.45, 'rgba(255,255,255,0.045)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx2d.fillStyle = glow;
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, R * 2.15, 0, Math.PI * 2);
    ctx2d.fill();

    /* 球体 */
    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, R, 0, Math.PI * 2);
    ctx2d.clip();

    var core = ctx2d.createRadialGradient(cx - R * 0.30, cy - R * 0.34, R * 0.06, cx, cy, R);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.20, light ? '#f4f4f6' : '#ececef');
    core.addColorStop(0.48, light ? '#c9c9cf' : '#c2c2c9');
    core.addColorStop(0.78, light ? '#86868f' : '#74747d');
    core.addColorStop(1, light ? '#313136' : '#18181d');
    ctx2d.fillStyle = core;
    ctx2d.fillRect(cx - R, cy - R, R * 2, R * 2);

    ctx2d.globalCompositeOperation = 'lighter';
    var boost = 0.10 + state.amp * 0.16;
    for (var b = 0; b < BLOBS.length; b++) {
      var blob = BLOBS[b];
      var speed = blob.speed * (state.phase === 'listening' ? 1.9 : state.phase === 'speaking' ? 1.5 : 1);
      var a = blob.base + t * speed;
      var bx = cx + Math.cos(a) * R * blob.orbit;
      var by = cy + Math.sin(a * 1.27 + blob.base) * R * blob.orbit * 0.82;
      var br = R * blob.size * (0.86 + state.amp * 0.26);
      var bg = ctx2d.createRadialGradient(bx, by, 0, bx, by, br);
      bg.addColorStop(0, 'rgba(' + blob.color + ',' + (boost + 0.10).toFixed(3) + ')');
      bg.addColorStop(0.55, 'rgba(' + blob.color + ',' + (boost * 0.55).toFixed(3) + ')');
      bg.addColorStop(1, 'rgba(' + blob.color + ',0)');
      ctx2d.fillStyle = bg;
      ctx2d.beginPath();
      ctx2d.arc(bx, by, br, 0, Math.PI * 2);
      ctx2d.fill();
    }
    ctx2d.globalCompositeOperation = 'source-over';

    /* 球体边缘暗角 */
    var edge = ctx2d.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(0.82, light ? 'rgba(0,0,0,0.05)' : 'rgba(0,0,0,0.10)');
    edge.addColorStop(1, light ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.55)');
    ctx2d.fillStyle = edge;
    ctx2d.fillRect(cx - R, cy - R, R * 2, R * 2);
    ctx2d.restore();

    /* 高光 */
    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, R, 0, Math.PI * 2);
    ctx2d.clip();
    var spec = ctx2d.createRadialGradient(cx - R * 0.34, cy - R * 0.42, 0, cx - R * 0.34, cy - R * 0.42, R * 0.92);
    spec.addColorStop(0, 'rgba(255,255,255,0.46)');
    spec.addColorStop(0.30, 'rgba(255,255,255,0.07)');
    spec.addColorStop(1, 'rgba(255,255,255,0)');
    ctx2d.fillStyle = spec;
    ctx2d.fillRect(cx - R, cy - R, R * 2, R * 2);
    ctx2d.restore();

    /* 环形频谱：监听时用真实麦克风频谱，回复时用打字/朗读脉冲 */
    var inner = R * 1.10;
    var hotspot = (t * 1.7) % (Math.PI * 2);
    var useMic = state.phase === 'listening' && state.micSpectrum.length && (Date.now() - state.lastMicAt < 700);
    var micBins = state.micSpectrum;
    var pulse = 0.35 + (state.speakPulse || 0) * 0.75;
    for (var i = 0; i < BAR_COUNT; i++) {
      var tgt;
      if (state.phase === 'listening') {
        if (useMic) {
          var pos = (i / BAR_COUNT) * micBins.length;
          var idx = Math.floor(pos) % micBins.length;
          var nextIdx = (idx + 1) % micBins.length;
          var frac = pos - Math.floor(pos);
          var binVal = (micBins[idx] || 0) * (1 - frac) + (micBins[nextIdx] || 0) * frac;
          tgt = 0.10 + binVal * 0.95;
        } else {
          tgt = 0.08 + mic * 0.85;
        }
      } else if (state.phase === 'speaking') {
        tgt = (0.14 + Math.abs(Math.sin(t * 5.4 + i * 0.52)) * 0.55 + Math.abs(Math.sin(t * 9.1 - i * 0.27)) * 0.27) * pulse;
      } else if (state.phase === 'thinking') {
        var ang = (i / BAR_COUNT) * Math.PI * 2;
        var d = Math.abs(((ang - hotspot + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        tgt = Math.exp(-d * d * 2.0) * 0.9 + 0.05;
      } else {
        tgt = 0.06 + Math.abs(Math.sin(t * 1.1 + i * 0.33)) * 0.05;
      }
      levels[i] = lerp(levels[i], clamp(tgt, 0, 1), 0.22);

      var level = levels[i];
      var angle = (i / BAR_COUNT) * Math.PI * 2 - Math.PI / 2 + t * 0.045;
      var len = 1.4 + level * state.amp * R * 0.52;
      var x1 = cx + Math.cos(angle) * inner;
      var y1 = cy + Math.sin(angle) * inner;
      var x2 = cx + Math.cos(angle) * (inner + len);
      var y2 = cy + Math.sin(angle) * (inner + len);
      var alpha = 0.16 + level * 0.68;
      ctx2d.strokeStyle = light
        ? 'rgba(40,40,46,' + alpha.toFixed(3) + ')'
        : 'rgba(238,238,243,' + alpha.toFixed(3) + ')';
      ctx2d.lineWidth = 1.5;
      ctx2d.lineCap = 'round';
      ctx2d.beginPath();
      ctx2d.moveTo(x1, y1);
      ctx2d.lineTo(x2, y2);
      ctx2d.stroke();
    }

    /* 思考/加载：旋转弧光 */
    if (state.phase === 'thinking' || state.phase === 'loading') {
      var spin = t * 2.2;
      ctx2d.save();
      ctx2d.lineCap = 'round';
      ctx2d.beginPath();
      ctx2d.arc(cx, cy, R * 1.30, spin, spin + Math.PI * 0.62);
      ctx2d.strokeStyle = light ? 'rgba(40,40,46,0.5)' : 'rgba(255,255,255,0.6)';
      ctx2d.lineWidth = 2.4;
      ctx2d.stroke();
      ctx2d.beginPath();
      ctx2d.arc(cx, cy, R * 1.39, spin + Math.PI, spin + Math.PI + Math.PI * 0.36);
      ctx2d.strokeStyle = light ? 'rgba(40,40,46,0.22)' : 'rgba(255,255,255,0.26)';
      ctx2d.lineWidth = 1.6;
      ctx2d.stroke();
      ctx2d.restore();
    }

    /* 内圈细环 */
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, R * 1.03, 0, Math.PI * 2);
    ctx2d.strokeStyle = light ? 'rgba(40,40,46,0.16)' : 'rgba(255,255,255,0.18)';
    ctx2d.lineWidth = 1;
    ctx2d.stroke();
  }

  function loop(now) {
    drawOrb(now);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

})();