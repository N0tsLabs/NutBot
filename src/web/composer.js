/* ============================================================================
   composer.js · 共用输入框组件
   ---------------------------------------------------------------------------
   主窗口「对话」页和中控台用的是同一个输入框：同一套骨架、同一套交互。
   以前两边各写一套 DOM 和一套行为，结果总是对不上 ——
   光标样式、回车发送、附件粘贴、自动长高、发送键的形态，各走各的。

   组件只管「长什么样 + 基础交互」，业务（发消息、选模型、走语音）由页面自己接：

     const c = NutComposer.create({
       layout: 'stack',                // 'stack' = 上面输入、下面一排选项；'row' = 全部一行
       prompt: 'NUT>',                 // 提示符文本；null / '' 表示不显示
       placeholder: '和坚果说点什么…',
       inputId: 'chat-input',
       sendId: 'chat-send',
       sendClass: 'primary',          // 发送键额外的 class
       sendText: '↑',                 // 发送键文字（sendHTML 优先）
       mic: false,                    // 是否要麦克风键
       attach: false,                 // 是否要附件键
       tools: [node, node],           // 插在发送键前面的额外控件
       toolsClass: 'composer-row',    // 工具行额外的 class（可选）
       onSend(text),                  // 回车 / 点发送
       onMic(),                       // 点麦克风
       onAttach(files),               // 粘贴 / 拖放 / 选文件
       onInput(text),                 // 输入变化
     });
     host.appendChild(c.root);

     addTool(node, 'left' | 'right')  // stack 布局下决定控件排在左边还是右边

   注意：这是普通脚本（不是 ES module），中控台和主窗口都能直接用。
   约定：页面改输入框内容后调 c.setText() / c.clear()，高度才会跟着重算。
   ========================================================================== */
(function () {
  'use strict';

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
  }

  function filesFromDataTransfer(dataTransfer) {
    if (!dataTransfer) return [];
    if (dataTransfer.files && dataTransfer.files.length) {
      return Array.prototype.slice.call(dataTransfer.files);
    }
    if (!dataTransfer.items) return [];
    return Array.prototype.slice.call(dataTransfer.items || [])
      .filter(function (item) { return item.kind === 'file'; })
      .map(function (item) { return item.getAsFile(); })
      .filter(Boolean);
  }

  /**
   * @param {object} options
   * @returns {{root:HTMLElement,input:HTMLTextAreaElement,promptEl:HTMLElement|null,
   *            toolsEl:HTMLElement,sendBtn:HTMLButtonElement,micBtn:HTMLButtonElement|null,
   *            attachBtn:HTMLButtonElement|null,fileInput:HTMLInputElement|null,
   *            focus:function,setText:function,clear:function,getText:function,
   *            setBusy:function,refresh:function}}
   */
  function create(options) {
    var opt = options || {};

    var root = el('div', 'nut-composer' + (opt.className ? ' ' + opt.className : ''));
    /* stack：上面一整行输入，下面一整行选项（左右分两组）。
       row：中控台那种紧凑的一行排布。 */
    var stacked = opt.layout === 'stack';
    if (stacked) root.classList.add('nut-stack');

    /* ---- 提示符：固定成一列，正文才对得齐 ---- */
    var promptEl = null;
    var inputRow = null;
    if (stacked) {
      inputRow = el('div', 'nut-input-row');
      root.appendChild(inputRow);
    }
    var inputHost = stacked ? inputRow : root;
    if (opt.prompt) {
      promptEl = el('span', 'nut-prompt', opt.prompt);
      inputHost.appendChild(promptEl);
    }

    /* ---- 输入框 ---- */
    var input = el('textarea', 'nut-input' + (opt.inputClass ? ' ' + opt.inputClass : ''));
    input.rows = opt.rows || 1;
    if (opt.inputId) input.id = opt.inputId;
    if (opt.placeholder) input.placeholder = opt.placeholder;
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('spellcheck', 'false');
    inputHost.appendChild(input);

    /* ---- 工具行：麦克风 / 附件 / 页面自己的控件 / 发送 ---- */
    var toolsEl = el('div', 'nut-tools' + (opt.toolsClass ? ' ' + opt.toolsClass : ''));
    var toolsLeft = null;
    var toolsRight = null;
    if (stacked) {
      /* 左右两组：左边放「＋/批准」这类入口，右边放状态、模型、发送。 */
      toolsLeft = el('div', 'nut-tools-side nut-tools-left');
      toolsRight = el('div', 'nut-tools-side nut-tools-right');
      toolsEl.appendChild(toolsLeft);
      toolsEl.appendChild(el('span', 'nut-tools-spacer'));
      toolsEl.appendChild(toolsRight);
    }
    var toolHost = stacked ? toolsLeft : toolsEl;

    var micBtn = null;
    if (opt.mic) {
      micBtn = el('button', 'nut-btn nut-mic' + (opt.micClass ? ' ' + opt.micClass : ''));
      micBtn.type = 'button';
      if (opt.micId) micBtn.id = opt.micId;
      micBtn.setAttribute('aria-label', opt.micLabel || '语音');
      if (opt.micTitle) micBtn.title = opt.micTitle;
      if (opt.micHTML) micBtn.innerHTML = opt.micHTML;
      toolHost.appendChild(micBtn);
    }

    var attachBtn = null;
    var fileInput = null;
    if (opt.attach) {
      attachBtn = el('button', 'nut-btn nut-attach' + (opt.attachClass ? ' ' + opt.attachClass : ''));
      attachBtn.type = 'button';
      if (opt.attachId) attachBtn.id = opt.attachId;
      attachBtn.setAttribute('aria-label', '添加附件');
      if (opt.attachTitle) attachBtn.title = opt.attachTitle;
      attachBtn.textContent = opt.attachText || '＋';
      toolHost.appendChild(attachBtn);
      fileInput = el('input', 'nut-file');
      fileInput.type = 'file';
      fileInput.multiple = true;
      fileInput.hidden = true;
      if (opt.fileId) fileInput.id = opt.fileId;
    }

    (opt.tools || []).forEach(function (node) {
      if (node) toolHost.appendChild(node);
    });

    var sendBtn = el('button', 'nut-btn nut-send' + (opt.sendClass ? ' ' + opt.sendClass : ''));
    sendBtn.type = 'button';
    if (opt.sendId) sendBtn.id = opt.sendId;
    sendBtn.setAttribute('aria-label', '发送');
    if (opt.sendTitle) sendBtn.title = opt.sendTitle;
    if (opt.sendHTML) sendBtn.innerHTML = opt.sendHTML;
    else sendBtn.textContent = opt.sendText || '↑';
    (stacked ? toolsRight : toolsEl).appendChild(sendBtn);

    root.appendChild(toolsEl);
    if (fileInput) root.appendChild(fileInput);

    /* ------------------------------------------------------------------ 交互 */

    var maxHeight = opt.maxHeight || 132;

    function refresh() {
      if (opt.autoGrow === false) return;
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, maxHeight) + 'px';
    }

    function getText() {
      return input.value;
    }

    function setText(text) {
      input.value = text === null || text === undefined ? '' : String(text);
      refresh();
      if (opt.onInput) opt.onInput(input.value);
    }

    function clear() {
      setText('');
    }

    function focus() {
      try { input.focus(); } catch (err) { /* ignore */ }
    }

    function setBusy(busy) {
      sendBtn.disabled = Boolean(busy);
      root.classList.toggle('is-busy', Boolean(busy));
    }

    /* 往工具行里塞控件：永远插在发送键前面，发送键留在最后。
       stack 布局下还能指定左右：'left' 靠左，'right' 靠右（发送键之前）。 */
    function addTool(node, side) {
      if (!node) return null;
      if (stacked) {
        if (side === 'right') toolsRight.insertBefore(node, sendBtn);
        else toolsLeft.appendChild(node);
        return node;
      }
      toolsEl.insertBefore(node, sendBtn);
      return node;
    }

    function submit() {
      if (typeof opt.onSend === 'function') opt.onSend(input.value, api);
    }

    input.addEventListener('keydown', function (event) {
      /* 中文输入法组字中、回车换行（Shift+Enter）都不触发发送 */
      if (event.key !== 'Enter') return;
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.isComposing || event.keyCode === 229) return;
      /* 页面可以拦下发送（比如斜杠命令面板开着的时候） */
      if (typeof opt.canSend === 'function' && !opt.canSend()) return;
      event.preventDefault();
      submit();
    });

    input.addEventListener('input', function () {
      refresh();
      if (opt.onInput) opt.onInput(input.value);
    });

    input.addEventListener('paste', function (event) {
      var files = filesFromDataTransfer(event.clipboardData);
      if (!files.length || typeof opt.onAttach !== 'function') return;
      event.preventDefault();
      opt.onAttach(files);
    });

    root.addEventListener('dragover', function (event) {
      if (typeof opt.onAttach !== 'function') return;
      event.preventDefault();
    });

    root.addEventListener('drop', function (event) {
      if (typeof opt.onAttach !== 'function') return;
      var files = filesFromDataTransfer(event.dataTransfer);
      if (!files.length) return;
      event.preventDefault();
      /* 别再冒泡给外层 —— 外层一般也挂了同一套附件处理，会加两遍。 */
      event.stopPropagation();
      opt.onAttach(files);
    });

    sendBtn.addEventListener('click', function (event) {
      event.preventDefault();
      submit();
    });

    if (micBtn) {
      micBtn.addEventListener('click', function (event) {
        event.preventDefault();
        if (typeof opt.onMic === 'function') opt.onMic();
      });
    }

    if (attachBtn) {
      attachBtn.addEventListener('click', function (event) {
        event.preventDefault();
        fileInput.click();
      });
      fileInput.addEventListener('change', function () {
        var files = Array.prototype.slice.call(fileInput.files || []);
        fileInput.value = '';
        if (files.length && typeof opt.onAttach === 'function') opt.onAttach(files);
      });
    }

    var api = {
      root: root,
      input: input,
      promptEl: promptEl,
      toolsEl: toolsEl,
      toolsLeft: toolsLeft,
      toolsRight: toolsRight,
      sendBtn: sendBtn,
      micBtn: micBtn,
      attachBtn: attachBtn,
      fileInput: fileInput,
      focus: focus,
      getText: getText,
      setText: setText,
      clear: clear,
      setBusy: setBusy,
      addTool: addTool,
      refresh: refresh,
    };

    refresh();
    return api;
  }

  window.NutComposer = { create: create };
})();
