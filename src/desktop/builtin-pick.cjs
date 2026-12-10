/**
 * 内置浏览器的「设计模式」页面脚本。
 *
 * 这个文件同时被两处使用：
 *   1. Electron 主进程 require 后，把 createRuntime() 的源码注入页面执行；
 *   2. 单独作为 <script> 加载时，挂到 window.N0tsBuiltinPick，便于浏览器里直接调试。
 *
 * 只依赖 DOM，不依赖 Node / Electron。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else /** @type {any} */ (root).N0tsBuiltinPick = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  /**
   * 所有页面侧逻辑都放在这个函数里，保证 toString() 注入时是自包含的，
   * 不会引用主进程模块作用域里的变量。
   */
  function createRuntime() {
    const STYLE_KEYS = [
      'display', 'position', 'flexDirection', 'justifyContent', 'alignItems', 'gap',
      'gridTemplateColumns', 'padding', 'margin', 'width', 'height',
      'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
      'textAlign', 'color', 'backgroundColor', 'backgroundImage',
      'border', 'borderRadius', 'boxShadow', 'opacity', 'overflow', 'zIndex', 'transform',
    ];

    function escapeIdent(value) {
      const text = String(value || '');
      if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(text);
      return text.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
    }

    function isUnique(selector) {
      try {
        return document.querySelectorAll(selector).length === 1;
      } catch {
        return false;
      }
    }

    /** 尽量短、尽量稳定的 CSS 路径。 */
    function cssPath(element) {
      if (!(element instanceof Element)) return '';
      if (element.id) {
        const byId = '#' + escapeIdent(element.id);
        if (isUnique(byId)) return byId;
      }
      const parts = [];
      let node = element;
      while (node && node.nodeType === 1 && parts.length < 6) {
        let part = node.tagName.toLowerCase();
        if (node.id) {
          const byId = '#' + escapeIdent(node.id);
          if (isUnique(byId)) {
            parts.unshift(byId);
            break;
          }
        }
        const parent = node.parentElement;
        if (parent) {
          const sameTag = [...parent.children].filter((child) => child.tagName === node.tagName);
          if (sameTag.length > 1) part += ':nth-of-type(' + (sameTag.indexOf(node) + 1) + ')';
        }
        parts.unshift(part);
        if (node === document.body) break;
        node = parent;
      }
      return parts.join(' > ');
    }

    function readStyles(element) {
      const computed = getComputedStyle(element);
      const styles = {};
      for (const key of STYLE_KEYS) {
        const value = computed[key];
        if (value) styles[key] = String(value).slice(0, 240);
      }
      return styles;
    }

    function describeElement(element) {
      const rect = element.getBoundingClientRect();
      const parent = element.parentElement;
      const formField = element instanceof HTMLInputElement
        || element instanceof HTMLTextAreaElement
        || element instanceof HTMLSelectElement;
      const password = element instanceof HTMLInputElement && element.type === 'password';
      // 输入框只取占位/标签，绝不把 value（可能是密码、验证码、聊天内容）带进模型。
      const text = password
        ? ''
        : String(
          formField
            ? (element.getAttribute('placeholder') || element.getAttribute('aria-label') || element.getAttribute('alt') || '')
            : (element.innerText || element.textContent || element.getAttribute('aria-label') || ''),
        ).trim().slice(0, 500);
      let html = String(element.outerHTML || '');
      if (formField) {
        html = html
          .replace(/\svalue="[^"]*"/gi, '')
          .replace(/\svalue='[^']*'/gi, '');
      }
      if (password) html = '<input type="password">';
      return {
        selector: cssPath(element),
        tag: element.tagName.toLowerCase(),
        id: element.id || '',
        classes: [...element.classList].slice(0, 12),
        sensitive: password,
        text,
        html: html.slice(0, 6000),
        rect: {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
        styles: readStyles(element),
        page: {
          title: document.title,
          url: location.href,
          viewport: { width: window.innerWidth, height: window.innerHeight },
          dpr: window.devicePixelRatio || 1,
        },
        parent: parent ? { tag: parent.tagName.toLowerCase(), selector: cssPath(parent) } : null,
        attrs: {
          role: element.getAttribute('role') || '',
          ariaLabel: element.getAttribute('aria-label') || '',
          href: element.getAttribute('href') || '',
          src: element.getAttribute('src') || '',
          alt: element.getAttribute('alt') || '',
        },
      };
    }

    /** 按选择器抓取元素信息；供 AI 的 browser inspect 动作使用。 */
    function builtinDescribeInPage(selector) {
      try {
        const element = document.querySelector(String(selector || ''));
        if (!element) return { ok: false, error: '找不到元素：' + selector };
        try {
          element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        } catch {
          element.scrollIntoView();
        }
        return { ok: true, element: describeElement(element) };
      } catch (error) {
        return { ok: false, error: error && error.message ? error.message : String(error) };
      }
    }

    /**
     * 进入点选模式：悬停高亮，点击后返回元素信息。
     * 返回的 Promise 在点击、Esc 或 120 秒后 resolve。
     */
    function builtinPickInPage() {
      const pickerHost = /** @type {any} */ (window);
      return new Promise((resolve) => {
        try {
          if (pickerHost.__n0tsPicker && pickerHost.__n0tsPicker.cancel) pickerHost.__n0tsPicker.cancel();
        } catch {
          /* ignore */
        }

        let done = false;
        let hovered = null;
        let timer = null;

        const banner = document.createElement('div');
        banner.setAttribute('data-n0ts-pick-ui', '1');
        banner.textContent = 'AI 设计模式 · 点击选择元素 · Esc 取消';
        Object.assign(banner.style, {
          position: 'fixed',
          top: '12px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: '2147483647',
          padding: '8px 14px',
          borderRadius: '999px',
          background: 'rgba(17, 17, 19, 0.92)',
          color: '#fff',
          font: '13px/1.4 -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
        });

        const box = document.createElement('div');
        box.setAttribute('data-n0ts-pick-ui', '1');
        Object.assign(box.style, {
          position: 'fixed',
          zIndex: '2147483647',
          border: '2px solid #878787',
          background: 'rgba(135, 135, 135, 0.12)',
          borderRadius: '4px',
          pointerEvents: 'none',
          display: 'none',
          boxSizing: 'border-box',
        });

        const label = document.createElement('div');
        label.setAttribute('data-n0ts-pick-ui', '1');
        Object.assign(label.style, {
          position: 'fixed',
          zIndex: '2147483647',
          padding: '2px 6px',
          borderRadius: '4px',
          background: '#878787',
          color: '#fff',
          font: '12px/1.4 ui-monospace, SFMono-Regular, Consolas, monospace',
          pointerEvents: 'none',
          display: 'none',
          whiteSpace: 'nowrap',
          maxWidth: '70vw',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        });

        const style = document.createElement('style');
        style.setAttribute('data-n0ts-pick-ui', '1');
        style.textContent = 'html.n0ts-picking, html.n0ts-picking * { cursor: crosshair !important; }';

        document.documentElement.append(style, banner, box, label);
        document.documentElement.classList.add('n0ts-picking');

        function cleanup() {
          if (timer) clearTimeout(timer);
          timer = null;
          window.removeEventListener('mousemove', onMove, true);
          window.removeEventListener('mousedown', onDown, true);
          window.removeEventListener('keydown', onKey, true);
          window.removeEventListener('scroll', onScroll, true);
          window.removeEventListener('resize', onScroll, true);
          document.documentElement.classList.remove('n0ts-picking');
          banner.remove();
          box.remove();
          label.remove();
          style.remove();
          try {
            if (pickerHost.__n0tsPicker && pickerHost.__n0tsPicker.cancel === cancel) delete pickerHost.__n0tsPicker;
          } catch {
            /* ignore */
          }
        }

        function finish(value) {
          if (done) return;
          done = true;
          cleanup();
          resolve(value);
        }

        function cancel() {
          finish({ cancelled: true });
        }

        function paint(element) {
          if (!element || !(element instanceof Element)) return;
          const rect = element.getBoundingClientRect();
          if (rect.width < 1 && rect.height < 1) return;
          box.style.display = 'block';
          box.style.left = rect.left + 'px';
          box.style.top = rect.top + 'px';
          box.style.width = Math.max(1, rect.width) + 'px';
          box.style.height = Math.max(1, rect.height) + 'px';
          const name = element.tagName.toLowerCase()
            + (element.id ? '#' + element.id : '')
            + (element.classList.length ? '.' + [...element.classList].slice(0, 2).join('.') : '');
          label.textContent = name;
          label.style.display = 'block';
          const labelTop = rect.top > 26 ? rect.top - 24 : rect.bottom + 4;
          label.style.left = Math.max(4, Math.min(rect.left, window.innerWidth - 120)) + 'px';
          label.style.top = Math.max(4, labelTop) + 'px';
        }

        function onMove(event) {
          const element = event.target;
          if (!(element instanceof Element) || element.closest('[data-n0ts-pick-ui]')) return;
          hovered = element;
          paint(element);
        }

        function onScroll() {
          if (hovered) paint(hovered);
        }

        async function onDown(event) {
          if (event.button !== 0) return;
          const element = event.target;
          if (!(element instanceof Element) || element.closest('[data-n0ts-pick-ui]')) return;
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          hovered = element;
          try {
            element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          } catch {
            element.scrollIntoView();
          }
          // 让页面完成滚动，再取最终位置；截图由主进程按这个 rect 裁剪。
          await new Promise((next) => setTimeout(next, 120));
          paint(element);
          const info = describeElement(element);
          // 防止页面把这次 mousedown 之后补发的 click 当成真实点击（例如链接跳转）。
          const blockClick = (clickEvent) => {
            clickEvent.preventDefault();
            clickEvent.stopPropagation();
            clickEvent.stopImmediatePropagation();
          };
          window.addEventListener('click', blockClick, true);
          setTimeout(() => window.removeEventListener('click', blockClick, true), 400);
          finish({ element: info });
        }

        function onKey(event) {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }

        timer = setTimeout(cancel, 120000);
        pickerHost.__n0tsPicker = { cancel };
        window.addEventListener('mousemove', onMove, true);
        window.addEventListener('mousedown', onDown, true);
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onScroll, true);
      });
    }

    return { builtinPickInPage, builtinDescribeInPage, describeElement, cssPath };
  }

  const runtime = createRuntime();
  return {
    ...runtime,
    /** 注入页面时使用：自包含，不引用模块作用域。 */
    runtimeSource: `(${createRuntime.toString()})()`,
  };
});
