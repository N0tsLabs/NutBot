/**
 * 执行引擎 / 模型供应商图标。
 *
 * 全部是内联 SVG，不请求外部 favicon：离线、手机、CSP 都稳。
 * 图标是简化的品牌标记，不直接打包第三方位图；颜色只做识别，不做官方复刻。
 */
(function () {
  'use strict';

  function svg(body, stroke) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true" ${stroke === false
      ? 'fill="currentColor"'
      : 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'}>${body}</svg>`;
  }

  const ENGINE = {
    builtin: {
      label: '内置', color: '#38bdf8',
      svg: svg('<path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4L12 2.8Z"/><path d="M9 9.2h6M9 12h6M9 14.8h3.5"/>'),
    },
    opencode: {
      label: 'OpenCode', color: '#06b6d4',
      svg: svg('<rect x="3.2" y="4.2" width="17.6" height="15.6" rx="4"/><path d="M7.8 9.2 10.8 12l-3 2.8M12.6 15h4"/>'),
    },
    claude: {
      label: 'Claude Code', color: '#d97757',
      svg: svg('<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/>'),
    },
    codex: {
      label: 'Codex', color: '#10a37f',
      svg: svg('<path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4L12 2.8Z"/><path d="M8.8 9.4 11.4 12l-2.6 2.6M13 15h3.2"/>'),
    },
    gemini: {
      label: 'Gemini CLI', color: '#4285f4',
      svg: svg('<path d="M12 2.5c.8 4.9 4.6 8.7 9.5 9.5-4.9.8-8.7 4.6-9.5 9.5-.8-4.9-4.6-8.7-9.5-9.5 4.9-.8 8.7-4.6 9.5-9.5Z"/>'),
    },
    qwen: {
      label: 'Qwen Code', color: '#6366f1',
      svg: svg('<circle cx="11" cy="12" r="7.2"/><path d="M15.2 16.2 19 20M8 12h6M11 9v6"/>'),
    },
    kimi: {
      label: 'Kimi Code', color: '#0ea5e9',
      svg: svg('<path d="M17.5 4.5A8.5 8.5 0 1 0 20 13a6.8 6.8 0 0 1-8.5-8.5 8.4 8.4 0 0 0 6 0Z"/>'),
    },
    minimax: {
      label: 'MiniMax Code', color: '#ec4899',
      svg: svg('<rect x="3" y="3.5" width="18" height="17" rx="4.5"/><path d="M7 16V8.5l5 4 5-4V16"/>'),
    },
    deepseek: {
      label: 'DeepSeek Harness', color: '#3b82f6',
      svg: svg('<path d="M3.2 13.2c2.4-4.8 6.1-6.8 10.1-5.4 2.7.9 4.2 3.1 4.5 5.6"/><path d="M5.2 17.2c2.6 1.4 5.4 1.5 8.2.3"/><path d="M14 8.2c1.8-1.8 4-2.4 6.4-1.8-.4 2.7-1.9 4.5-4.4 5.3"/>'),
    },
    cursor: {
      label: 'Cursor CLI', color: '#22d3ee',
      svg: svg('<path d="M5 3.8 19 12l-6.2 1.9L10 20 5 3.8Z"/>'),
    },
    grok: {
      label: 'Grok CLI', color: '#94a3b8',
      svg: svg('<path d="M5 5l14 14M19 5 5 19"/>'),
    },
    copilot: {
      label: 'Copilot CLI', color: '#60a5fa',
      svg: svg('<rect x="3.2" y="4.2" width="17.6" height="15.6" rx="4"/><path d="M9 9 6.8 12 9 15M15 9l2.2 3L15 15"/>'),
    },
    goose: {
      label: 'Goose', color: '#f59e0b',
      svg: svg('<path d="M5 15c0-5 3.5-8.5 8.2-8.5H19l-3 3.2c1.1 1 1.6 2.2 1.6 3.6 0 4.1-3.2 6.6-7 6.6H5V15Z"/><path d="M9 9.5 7 7M14 18.5 12.5 21"/>'),
    },
    amp: {
      label: 'Amp', color: '#f43f5e',
      svg: svg('<path d="M13.5 2 5.5 13h5.3L9 22l9-12h-5.2L13.5 2Z"/>'),
    },
    custom: {
      label: '自定义引擎', color: '#38bdf8',
      svg: svg('<path d="M9 7V4.5M15 7V4.5M7 7h10v4.5a5 5 0 0 1-10 0V7Z"/><path d="M12 16.5V21"/>'),
    },
  };

  const PROVIDER = {
    anthropic: { label: 'Anthropic', color: '#d97757', letter: 'A' },
    openai: { label: 'OpenAI', color: '#10a37f', letter: 'O' },
    deepseek: { label: 'DeepSeek', color: '#3b82f6', letter: 'D' },
    moonshotai: { label: 'Moonshot', color: '#0ea5e9', letter: 'K' },
    'moonshotai-cn': { label: 'Moonshot', color: '#0ea5e9', letter: 'K' },
    moonshot: { label: 'Moonshot', color: '#0ea5e9', letter: 'K' },
    minimax: { label: 'MiniMax', color: '#ec4899', letter: 'M' },
    'minimax-cn': { label: 'MiniMax', color: '#ec4899', letter: 'M' },
    google: { label: 'Google', color: '#4285f4', letter: 'G' },
    xai: { label: 'xAI', color: '#94a3b8', letter: 'X' },
    alibaba: { label: '通义', color: '#6366f1', letter: 'Q' },
    zhipuai: { label: '智谱', color: '#2563eb', letter: 'Z' },
    siliconflow: { label: 'SiliconFlow', color: '#8b5cf6', letter: 'S' },
    openrouter: { label: 'OpenRouter', color: '#a855f7', letter: 'R' },
    opencode: { label: 'OpenCode', color: '#06b6d4', letter: 'O' },
    'opencode-go': { label: 'OpenCode Go', color: '#06b6d4', letter: 'O' },
    mistral: { label: 'Mistral', color: '#f59e0b', letter: 'M' },
    meta: { label: 'Meta', color: '#3b82f6', letter: 'M' },
    groq: { label: 'Groq', color: '#f97316', letter: 'G' },
    ollama: { label: 'Ollama', color: '#64748b', letter: 'O' },
  };

  function normalizeProvider(id) {
    const key = String(id || '').toLowerCase();
    return PROVIDER[key] || { label: String(id || '模型'), color: '#959595', letter: String(id || '?').slice(0, 1).toUpperCase() };
  }

  function engineIcon(id, size = 18, className = '') {
    const key = String(id || 'builtin').toLowerCase();
    const meta = ENGINE[key] || ENGINE.custom;
    const node = document.createElement('span');
    node.className = `brand-icon engine-icon ${className}`.trim();
    node.style.setProperty('--brand', meta.color);
    node.style.width = `${size}px`;
    node.style.height = `${size}px`;
    node.title = meta.label;
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', meta.label);
    node.innerHTML = meta.svg;
    return node;
  }

  function providerIcon(id, size = 12, className = '') {
    const meta = normalizeProvider(id);
    const node = document.createElement('span');
    node.className = `brand-icon provider-icon ${className}`.trim();
    node.style.setProperty('--brand', meta.color);
    node.style.width = `${size}px`;
    node.style.height = `${size}px`;
    node.style.fontSize = `${Math.max(8, Math.round(size * 0.58))}px`;
    node.title = meta.label;
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', meta.label);
    node.textContent = meta.letter;
    return node;
  }

  function engineMeta(id) {
    return ENGINE[String(id || 'builtin').toLowerCase()] || ENGINE.custom;
  }

  function engineSvgHtml(id) {
    return engineMeta(id).svg;
  }

  function engineColor(id) {
    return engineMeta(id).color;
  }

  function providerMeta(id) {
    return normalizeProvider(id);
  }

  window.NutBrand = {
    engines: ENGINE,
    providers: PROVIDER,
    engineIcon,
    providerIcon,
    engineMeta,
    engineSvgHtml,
    engineColor,
    providerMeta,
  };
})();
