'use strict';

/**
 * 注入到桌面端内置浏览器（WebContentsView）页面中的 Shadow DOM 舞台脚本：
 * 1. 只读观察保护罩（observe 模式拦截误触，悬停平滑显示「接管操作」按钮；takeover 模式放行全部交互）
 * 2. AI 虚拟鼠标 + 丝滑轨迹移动 + 目标高亮框 + 点击波纹 + 逐字输入 + 页面扫描光效
 *
 * 通过 console.debug('__N0TS_BROWSER_CTRL__:<action>') 与 Electron main 进程通信，
 * 在 sandbox: true / contextIsolation: true / nodeIntegration: false 下 100% 可用。
 */
const BUILTIN_STAGE_BOOTSTRAP = `(() => {
  if (window.__n0tsAiStage) return true;
  const HOST_ID = '__n0ts_ai_stage_host__';
  const old = document.getElementById(HOST_ID);
  if (old) old.remove();

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;user-select:none;';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = \`
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
    .shield {
      position: fixed;
      inset: 0;
      pointer-events: auto;
      background: transparent;
      cursor: default;
    }
    .shield.takeover {
      pointer-events: none;
    }
    .frame-glow {
      position: fixed;
      inset: 0;
      pointer-events: none;
      border: 2px solid rgba(59, 130, 246, 0.35);
      box-shadow: inset 0 0 22px rgba(59, 130, 246, 0.12);
      opacity: 0;
      transition: opacity 0.25s ease;
    }
    .frame-glow.active {
      opacity: 1;
    }
    .target-box {
      position: fixed;
      left: 0;
      top: 0;
      width: 0;
      height: 0;
      border-radius: 6px;
      border: 2px solid #3b82f6;
      background: rgba(59, 130, 246, 0.10);
      box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.16);
      pointer-events: none;
      opacity: 0;
      transition: left 0.22s cubic-bezier(0.22, 1, 0.36, 1),
                  top 0.22s cubic-bezier(0.22, 1, 0.36, 1),
                  width 0.22s cubic-bezier(0.22, 1, 0.36, 1),
                  height 0.22s cubic-bezier(0.22, 1, 0.36, 1),
                  opacity 0.18s ease;
    }
    .target-box.show {
      opacity: 1;
    }
    .cursor-wrap {
      position: fixed;
      left: 0;
      top: 0;
      pointer-events: none;
      opacity: 0;
      transform: translate3d(40px, 40px, 0);
      transition: transform 0.38s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease;
      will-change: transform, opacity;
      z-index: 5;
    }
    .cursor-wrap.visible {
      opacity: 1;
    }
    .cursor-svg {
      display: block;
      width: 22px;
      height: 22px;
      filter: drop-shadow(0 2px 6px rgba(15, 23, 42, 0.42));
      transform-origin: 2px 2px;
      transition: transform 0.12s ease;
    }
    .cursor-wrap.pressing .cursor-svg {
      transform: scale(0.82);
    }
    .cursor-tag {
      position: absolute;
      left: 18px;
      top: 16px;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.88);
      color: #f8fafc;
      border: 1px solid rgba(96, 165, 250, 0.42);
      font-size: 11.5px;
      font-weight: 500;
      line-height: 1.35;
      white-space: nowrap;
      max-width: 220px;
      overflow: hidden;
      text-overflow: ellipsis;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
      backdrop-filter: blur(8px);
      opacity: 0;
      transform: translateY(3px);
      transition: opacity 0.16s ease, transform 0.16s ease;
    }
    .cursor-tag.show {
      opacity: 1;
      transform: translateY(0);
    }
    .ripple {
      position: fixed;
      width: 14px;
      height: 14px;
      margin-left: -7px;
      margin-top: -7px;
      border-radius: 50%;
      border: 2px solid #3b82f6;
      background: rgba(59, 130, 246, 0.25);
      pointer-events: none;
      animation: n0ts-ripple 0.52s cubic-bezier(0.16, 1, 0.3, 1) forwards;
      z-index: 4;
    }
    @keyframes n0ts-ripple {
      0%   { transform: scale(0.5); opacity: 0.95; }
      100% { transform: scale(3.4); opacity: 0; }
    }
    .scan-beam {
      position: fixed;
      left: 0;
      right: 0;
      top: -6px;
      height: 3px;
      background: linear-gradient(90deg, transparent, #3b82f6, #60a5fa, #3b82f6, transparent);
      box-shadow: 0 0 18px 3px rgba(59, 130, 246, 0.45);
      pointer-events: none;
      opacity: 0;
      z-index: 3;
    }
    .scan-beam.run {
      animation: n0ts-scan 0.65s ease-in-out forwards;
    }
    @keyframes n0ts-scan {
      0%   { top: 0%; opacity: 0; }
      15%  { opacity: 0.95; }
      85%  { opacity: 0.95; }
      100% { top: 100%; opacity: 0; }
    }
    .hover-pill {
      position: fixed;
      left: 50%;
      bottom: 18px;
      transform: translateX(-50%) translateY(10px);
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 8px 6px 13px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.86);
      color: #f1f5f9;
      border: 1px solid rgba(148, 163, 184, 0.28);
      box-shadow: 0 8px 26px rgba(0, 0, 0, 0.34);
      backdrop-filter: blur(10px);
      font-size: 12px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.18s ease, transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      z-index: 10;
    }
    .hover-pill.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
      pointer-events: auto;
    }
    .pill-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #3b82f6;
      box-shadow: 0 0 8px #3b82f6;
      flex: none;
    }
    .pill-btn {
      border: none;
      outline: none;
      cursor: pointer;
      padding: 4px 11px;
      border-radius: 999px;
      background: #3b82f6;
      color: #fff;
      font-size: 11.5px;
      font-weight: 600;
      transition: background 0.14s ease, transform 0.1s ease;
    }
    .pill-btn:hover {
      background: #2563eb;
    }
    .pill-btn:active {
      transform: scale(0.96);
    }
    .takeover-corner {
      position: fixed;
      right: 14px;
      bottom: 14px;
      display: none;
      align-items: center;
      gap: 8px;
      padding: 5px 7px 5px 11px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.84);
      color: #f8fafc;
      border: 1px solid rgba(34, 197, 94, 0.45);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28);
      backdrop-filter: blur(8px);
      font-size: 11.5px;
      pointer-events: auto;
      z-index: 10;
    }
    .takeover-corner.show {
      display: flex;
    }
    .takeover-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #22c55e;
      flex: none;
    }
    .release-btn {
      border: none;
      outline: none;
      cursor: pointer;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.14);
      color: #f8fafc;
      font-size: 11px;
      font-weight: 500;
      transition: background 0.14s ease;
    }
    .release-btn:hover {
      background: rgba(255, 255, 255, 0.24);
    }
  \`;

  const shield = document.createElement('div');
  shield.className = 'shield';

  const frameGlow = document.createElement('div');
  frameGlow.className = 'frame-glow';

  const targetBox = document.createElement('div');
  targetBox.className = 'target-box';

  const scanBeam = document.createElement('div');
  scanBeam.className = 'scan-beam';

  const cursorWrap = document.createElement('div');
  cursorWrap.className = 'cursor-wrap';
  cursorWrap.innerHTML = \`
    <svg class="cursor-svg" viewBox="0 0 24 24" fill="none">
      <path d="M4 3L19.5 11.2L12.6 13.1L9.8 20L4 3Z" fill="#3b82f6" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>
    <div class="cursor-tag"></div>
  \`;
  const cursorTag = cursorWrap.querySelector('.cursor-tag');

  const hoverPill = document.createElement('div');
  hoverPill.className = 'hover-pill';
  hoverPill.innerHTML = \`
    <span class="pill-dot"></span>
    <span>仅展示 AI 操作</span>
    <button type="button" class="pill-btn">接管操作</button>
  \`;
  const takeoverBtn = hoverPill.querySelector('.pill-btn');

  const takeoverCorner = document.createElement('div');
  takeoverCorner.className = 'takeover-corner';
  takeoverCorner.innerHTML = \`
    <span class="takeover-dot"></span>
    <span>已接管</span>
    <button type="button" class="release-btn">交还 AI</button>
  \`;
  const releaseBtn = takeoverCorner.querySelector('.release-btn');

  shadow.append(style, frameGlow, targetBox, scanBeam, cursorWrap, shield, hoverPill, takeoverCorner);
  (document.documentElement || document.body).appendChild(host);

  let mode = 'observe';
  let hoverTimer = null;
  let pillHovered = false;
  let idleTimer = null;
  let boxTimer = null;
  let curX = Math.round(window.innerWidth * 0.45);
  let curY = Math.round(window.innerHeight * 0.35);

  function showHoverPill() {
    if (mode !== 'observe') return;
    hoverPill.classList.add('show');
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (!pillHovered) hoverPill.classList.remove('show');
    }, 2000);
  }

  for (const evName of ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel', 'pointerdown']) {
    shield.addEventListener(evName, (e) => {
      if (mode !== 'observe') return;
      e.preventDefault();
      e.stopPropagation();
      showHoverPill();
    }, { passive: false });
  }
  shield.addEventListener('mousemove', () => showHoverPill());
  shield.addEventListener('mouseleave', () => {
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (!pillHovered) hoverPill.classList.remove('show');
    }, 260);
  });

  hoverPill.addEventListener('mouseenter', () => {
    pillHovered = true;
    if (hoverTimer) clearTimeout(hoverTimer);
  });
  hoverPill.addEventListener('mouseleave', () => {
    pillHovered = false;
    hoverTimer = setTimeout(() => {
      if (!pillHovered) hoverPill.classList.remove('show');
    }, 600);
  });

  takeoverBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    console.debug('__N0TS_BROWSER_CTRL__:takeover');
  });

  releaseBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    console.debug('__N0TS_BROWSER_CTRL__:observe');
  });

  function setMode(next) {
    mode = next === 'takeover' ? 'takeover' : 'observe';
    if (mode === 'takeover') {
      shield.classList.add('takeover');
      hoverPill.classList.remove('show');
      takeoverCorner.classList.add('show');
    } else {
      shield.classList.remove('takeover');
      takeoverCorner.classList.remove('show');
    }
    return mode;
  }

  function setLabel(text) {
    const label = String(text || '').trim();
    if (label) {
      cursorTag.textContent = label;
      cursorTag.classList.add('show');
    } else {
      cursorTag.classList.remove('show');
    }
  }

  function bumpActive(ms = 3600) {
    frameGlow.classList.add('active');
    cursorWrap.classList.add('visible');
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      frameGlow.classList.remove('active');
      cursorTag.classList.remove('show');
    }, ms);
  }

  function moveTo(x, y, label = '', durationMs = 380) {
    const vw = window.innerWidth || 600;
    const vh = window.innerHeight || 500;
    curX = Math.max(8, Math.min(vw - 12, Math.round(x)));
    curY = Math.max(8, Math.min(vh - 12, Math.round(y)));
    cursorWrap.style.transitionDuration = durationMs + 'ms, 220ms';
    cursorWrap.style.transform = \`translate3d(\${curX}px, \${curY}px, 0)\`;
    setLabel(label);
    bumpActive(4500);
    return new Promise((resolve) => setTimeout(resolve, Math.max(60, durationMs)));
  }

  function highlightRect(rect, holdMs = 950) {
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    targetBox.style.left = Math.max(0, rect.left - 3) + 'px';
    targetBox.style.top = Math.max(0, rect.top - 3) + 'px';
    targetBox.style.width = (rect.width + 6) + 'px';
    targetBox.style.height = (rect.height + 6) + 'px';
    targetBox.classList.add('show');
    if (boxTimer) clearTimeout(boxTimer);
    boxTimer = setTimeout(() => targetBox.classList.remove('show'), holdMs);
  }

  function clickRipple(x, y) {
    cursorWrap.classList.add('pressing');
    setTimeout(() => cursorWrap.classList.remove('pressing'), 150);
    const rip = document.createElement('div');
    rip.className = 'ripple';
    rip.style.left = Math.round(x) + 'px';
    rip.style.top = Math.round(y) + 'px';
    shadow.appendChild(rip);
    setTimeout(() => rip.remove(), 560);
  }

  function scanPage(label = 'AI 正在阅读页面…') {
    bumpActive(3200);
    setLabel(label);
    scanBeam.classList.remove('run');
    void scanBeam.offsetWidth;
    scanBeam.classList.add('run');
    return new Promise((resolve) => setTimeout(resolve, 420));
  }

  function setPosition(x, y) {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      curX = x;
      curY = y;
      cursorWrap.style.transitionDuration = '0ms, 220ms';
      cursorWrap.style.transform = \`translate3d(\${curX}px, \${curY}px, 0)\`;
    }
  }

  window.__n0tsAiStage = {
    setMode,
    getMode: () => mode,
    setPosition,
    getPosition: () => ({ x: curX, y: curY }),
    moveTo,
    highlightRect,
    clickRipple,
    scanPage,
    setLabel,
    bumpActive,
  };
  return true;
})()`;

module.exports = { BUILTIN_STAGE_BOOTSTRAP };
