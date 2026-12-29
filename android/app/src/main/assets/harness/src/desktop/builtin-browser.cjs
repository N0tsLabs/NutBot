'use strict';

const { BUILTIN_STAGE_BOOTSTRAP } = require('./builtin-browser-overlay.cjs');

const BUILTIN_SNAPSHOT_SCRIPT = `(() => {
  const nodes = [...document.querySelectorAll('a,button,input,textarea,select,[role="button"],[contenteditable="true"]')].slice(0, 120);
  nodes.forEach((el, index) => el.setAttribute('data-n0ts-ref', 'e' + (index + 1)));
  return {
    title: document.title,
    url: location.href,
    text: (document.body?.innerText || '').slice(0, 6000),
    elements: nodes.slice(0, 80).map((el, index) => ({
      ref: 'e' + (index + 1),
      tag: el.tagName.toLowerCase(),
      text: String(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 120),
      type: el.getAttribute('type') || '',
      href: el.href || '',
    })),
  };
})()`;

/**
 * 桌面端内置浏览器控制器（WebContentsView 贴合侧边栏 + 观察/接管模式 + AI 虚拟光标与动作可视化）。
 * @param {{
 *   WebContentsView: any,
 *   ipcMain: any,
 *   builtinPickRuntime: string,
 *   getMainWindow: () => any,
 *   getCoreProcess: () => any,
 * }} deps
 */
function createBuiltinBrowserController(deps) {
  const { WebContentsView, ipcMain, builtinPickRuntime, getMainWindow, getCoreProcess } = deps;

  /** @type {any} */
  let builtinView = null;
  let builtinBounds = null;
  let builtinAttached = false;
  let builtinPicking = false;
  /** 内置浏览器是否已贴合到右侧边栏（未贴合时不弹出右下角浮窗） */
  let builtinDocked = false;
  let builtinDockWaiters = [];
  /** 'observe'（默认只读观察，悬停可接管）| 'takeover'（用户主动接管） */
  let builtinControlMode = 'observe';
  let builtinCursorPos = { x: 180, y: 140 };

  function builtinSend(type, payload = {}) {
    try {
      getMainWindow()?.webContents.send('n0ts:builtin-browser', { type, ...payload });
    } catch {
      /* 窗口可能正在关闭 */
    }
  }

  function clampBuiltinBounds(bounds) {
    const win = getMainWindow();
    if (!win) return null;
    const [width, height] = win.getContentSize();
    const preferred = bounds || builtinBounds || {
      x: width - 492,
      y: height - 420,
      width: 480,
      height: 380,
    };
    const w = Math.max(240, Math.min(Number(preferred.width) || 480, Math.max(240, width - 24)));
    const h = Math.max(180, Math.min(Number(preferred.height) || 380, Math.max(180, height - 24)));
    const x = Math.max(0, Math.min(Number(preferred.x) || 0, Math.max(0, width - w)));
    const y = Math.max(0, Math.min(Number(preferred.y) || 0, Math.max(0, height - h)));
    return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
  }

  async function execJsTimeout(wc, code, timeoutMs = 10_000) {
    if (!wc || wc.isDestroyed()) throw new Error('内置浏览器已关闭');
    let timer = null;
    try {
      return await Promise.race([
        wc.executeJavaScript(code, true),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('页面脚本执行超时')), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function syncBuiltinStage(wc, opts = {}) {
    if (!wc || wc.isDestroyed()) return false;
    const url = String(wc.getURL() || '');
    if (!url || url === 'about:blank') return false;
    try {
      await execJsTimeout(wc, BUILTIN_STAGE_BOOTSTRAP, 4000);
      await execJsTimeout(wc, `(() => {
        const s = window.__n0tsAiStage;
        if (!s) return;
        s.setMode(${JSON.stringify(builtinControlMode)});
        s.setPosition(${Number(builtinCursorPos.x) || 180}, ${Number(builtinCursorPos.y) || 140});
        ${opts.label ? `s.setLabel(${JSON.stringify(String(opts.label))}); s.bumpActive(3500);` : ''}
      })()`, 3000);
      return true;
    } catch {
      return false;
    }
  }

  async function setControlMode(mode) {
    builtinControlMode = mode === 'takeover' ? 'takeover' : 'observe';
    const wc = builtinView?.webContents;
    if (wc && !wc.isDestroyed()) {
      await syncBuiltinStage(wc);
    }
    builtinSend('mode', { mode: builtinControlMode });
    return { ok: true, controlMode: builtinControlMode };
  }

  function resolveBuiltinDockWaiters() {
    const waiters = builtinDockWaiters.splice(0);
    for (const fn of waiters) {
      try { fn(); } catch {}
    }
  }

  function waitForBuiltinDock(timeoutMs = 550) {
    if (builtinDocked) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => {
        builtinDockWaiters = builtinDockWaiters.filter((fn) => fn !== onDock);
        done(false);
      }, timeoutMs);
      const onDock = () => done(true);
      builtinDockWaiters.push(onDock);
    });
  }

  function ensureView() {
    const win = getMainWindow();
    if (!win) return null;
    if (builtinView && !builtinView.webContents.isDestroyed()) return builtinView;
    builtinView = new WebContentsView({
      webPreferences: {
        partition: 'persist:n0ts-builtin-browser',
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    builtinView.setBackgroundColor('#ffffff');
    const wc = builtinView.webContents;
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) wc.loadURL(url).catch(() => {});
      return { action: 'deny' };
    });
    wc.on('page-title-updated', () => builtinSend('updated', { title: wc.getTitle(), url: wc.getURL() }));
    wc.on('did-navigate', (_event, url) => builtinSend('updated', { title: wc.getTitle(), url }));
    wc.on('did-start-loading', () => builtinSend('loading', { loading: true }));
    wc.on('did-stop-loading', () => {
      builtinSend('loading', { loading: false, title: wc.getTitle(), url: wc.getURL() });
      void syncBuiltinStage(wc);
    });
    wc.on('dom-ready', () => { void syncBuiltinStage(wc); });
    wc.on('did-navigate-in-page', () => { void syncBuiltinStage(wc); });
    wc.on('console-message', (_event, _level, message) => {
      const msg = String(message || '');
      if (msg === '__N0TS_BROWSER_CTRL__:takeover') void setControlMode('takeover');
      else if (msg === '__N0TS_BROWSER_CTRL__:observe') void setControlMode('observe');
    });
    wc.on('did-fail-load', (_event, code, description, validatedURL) => {
      if (code !== -3) builtinSend('error', { error: `${description || '加载失败'} (${code})`, url: validatedURL });
    });
    if (!builtinAttached) {
      win.contentView.addChildView(builtinView);
      builtinAttached = true;
    }
    builtinView.setVisible(false);
    return builtinView;
  }

  function status() {
    const view = builtinView;
    if (!view || view.webContents.isDestroyed()) {
      return {
        ok: true,
        available: true,
        visible: false,
        url: '',
        title: '',
        canGoBack: false,
        canGoForward: false,
        controlMode: builtinControlMode,
      };
    }
    const wc = view.webContents;
    const history = wc.navigationHistory;
    return {
      ok: true,
      available: true,
      visible: Boolean(view.getVisible?.()),
      url: wc.getURL(),
      title: wc.getTitle(),
      loading: wc.isLoading(),
      canGoBack: Boolean(history?.canGoBack?.() ?? wc.canGoBack?.()),
      canGoForward: Boolean(history?.canGoForward?.() ?? wc.canGoForward?.()),
      controlMode: builtinControlMode,
    };
  }

  async function cancelPick() {
    if (!builtinPicking) return;
    const wc = builtinView?.webContents;
    if (!wc || wc.isDestroyed()) return;
    try {
      await Promise.race([
        wc.executeJavaScript(
          'window.__n0tsPicker && window.__n0tsPicker.cancel && window.__n0tsPicker.cancel()',
          true,
        ),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch {
      /* 页面已经跳走或销毁 */
    }
  }

  async function clipScreenshot(rect, viewport) {
    const view = builtinView;
    if (!view || view.webContents.isDestroyed()) return '';
    const wc = view.webContents;
    const vw = Number(viewport?.width) || 0;
    const vh = Number(viewport?.height) || 0;
    let x = Math.max(0, Number(rect?.x) || 0);
    let y = Math.max(0, Number(rect?.y) || 0);
    let width = Math.max(1, Number(rect?.width) || 1);
    let height = Math.max(1, Number(rect?.height) || 1);
    if (vw > 0) {
      x = Math.min(x, vw - 1);
      width = Math.min(width, vw - x);
    }
    if (vh > 0) {
      y = Math.min(y, vh - 1);
      height = Math.min(height, vh - y);
    }
    const clip = { x, y, width, height, scale: 1 };
    try {
      if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
      const shot = await wc.debugger.sendCommand('Page.captureScreenshot', { format: 'png', clip });
      return String(shot?.data || '');
    } catch {
      try {
        const image = await wc.capturePage({ x, y, width, height });
        return image.toPNG().toString('base64');
      } catch {
        return '';
      }
    }
  }

  function show(bounds, notify = true) {
    if (!getMainWindow()) return status();
    const view = ensureView();
    if (!view) return status();
    if (!notify && bounds) {
      builtinBounds = clampBuiltinBounds(bounds);
      builtinDocked = true;
      view.setBounds(builtinBounds);
      view.setVisible(true);
      resolveBuiltinDockWaiters();
      return status();
    }
    if (bounds) {
      builtinBounds = clampBuiltinBounds(bounds);
      view.setBounds(builtinBounds);
      view.setVisible(true);
    } else if (builtinDocked && builtinBounds) {
      view.setBounds(builtinBounds);
      view.setVisible(true);
    }
    if (notify) builtinSend('open', { ...status(), bounds: builtinBounds });
    return status();
  }

  function hide() {
    void cancelPick();
    builtinDocked = false;
    try { builtinView?.setVisible(false); } catch {}
    builtinSend('close', {});
    return status();
  }

  function destroy() {
    void cancelPick();
    builtinDocked = false;
    try {
      builtinView?.setVisible(false);
      if (builtinView && builtinAttached) getMainWindow()?.contentView.removeChildView(builtinView);
      builtinView?.webContents.close();
    } catch {}
    builtinView = null;
    builtinAttached = false;
    builtinBounds = null;
  }

  async function action(actName, args = {}) {
    const view = ensureView();
    if (!view) throw new Error('内置浏览器只能在桌面版使用');
    const wc = view.webContents;
    const act = String(actName || '').toLowerCase();

    if (act === 'status') return status();
    if (act === 'close' || act === 'hide') return hide();
    if (act === 'pickcancel') {
      await cancelPick();
      return { ok: true, cancelled: true };
    }

    show(args?.bounds, true);
    if (!args?.bounds && !builtinDocked) {
      await waitForBuiltinDock(520);
    }

    if (act === 'navigate') {
      await cancelPick();
      const url = String(args?.url || '').trim();
      if (!/^(https?:|about:blank)/i.test(url)) throw new Error('只支持 http/https 网址');
      builtinSend('ai-action', { action: 'navigate', label: `正在打开 ${url}`, url });
      try {
        await Promise.race([
          wc.loadURL(url),
          new Promise((_, reject) => setTimeout(() => reject(new Error('页面加载超时')), 30_000)),
        ]);
        await new Promise((resolve) => setTimeout(resolve, 250));
        await syncBuiltinStage(wc, { label: '页面已加载' });
      } finally {
        builtinSend('ai-action', { action: 'idle', label: '', url: wc.getURL() });
      }
      return status();
    }
    if (act === 'pick') {
      if (builtinPicking) return { ok: true, picking: true };
      builtinPicking = true;
      const prevMode = builtinControlMode;
      try {
        await wc.executeJavaScript('window.__n0tsAiStage && window.__n0tsAiStage.setMode("takeover")', true).catch(() => {});
        const picked = await wc.executeJavaScript(
          `(() => { const api = ${builtinPickRuntime}; return api.builtinPickInPage(); })()`,
          true,
        );
        if (!picked || picked.cancelled) return { ok: true, cancelled: true };
        const data = await clipScreenshot(picked.element?.rect, picked.element?.page?.viewport);
        return {
          ok: true,
          element: picked.element,
          dataUrl: data ? `data:image/png;base64,${data}` : '',
        };
      } finally {
        builtinPicking = false;
        await wc.executeJavaScript(`window.__n0tsAiStage && window.__n0tsAiStage.setMode(${JSON.stringify(prevMode)})`, true).catch(() => {});
      }
    }
    if (act === 'inspect') {
      const selector = String(args?.selector || args?.ref || '').trim();
      if (!selector) throw new Error('inspect 需要 selector');
      const described = await execJsTimeout(
        wc,
        `(() => { const api = ${builtinPickRuntime}; return api.builtinDescribeInPage(${JSON.stringify(selector)}); })()`,
        10_000,
      );
      if (!described?.ok) throw new Error(described?.error || '找不到元素');
      const data = await clipScreenshot(described.element?.rect, described.element?.page?.viewport);
      return {
        ok: true,
        element: described.element,
        dataUrl: data ? `data:image/png;base64,${data}` : '',
      };
    }
    if (act === 'snapshot') {
      const curUrl = String(wc.getURL() || '');
      if (!curUrl || curUrl === 'about:blank') {
        builtinSend('ai-action', { action: 'idle', label: '' });
        return {
          ok: false,
          title: '',
          url: '',
          text: '',
          elements: [],
          error: '内置浏览器当前为空白页，请先用 mode="builtin" 调用 navigate 打开目标网址。',
        };
      }
      builtinSend('ai-action', { action: 'snapshot', label: 'AI 正在阅读页面内容…' });
      try {
        await syncBuiltinStage(wc);
        await execJsTimeout(wc, 'window.__n0tsAiStage && window.__n0tsAiStage.scanPage("AI 正在阅读页面…")', 2500).catch(() => {});
        return await execJsTimeout(wc, BUILTIN_SNAPSHOT_SCRIPT, 10_000);
      } finally {
        builtinSend('ai-action', { action: 'idle', label: '' });
      }
    }
    if (act === 'screenshot') {
      const curUrl = String(wc.getURL() || '');
      if (!curUrl || curUrl === 'about:blank') {
        builtinSend('ai-action', { action: 'idle', label: '' });
        return {
          ...status(),
          ok: false,
          dataUrl: '',
          error: '内置浏览器当前为空白页，请先用 mode="builtin" 调用 navigate 打开目标网址。',
        };
      }
      builtinSend('ai-action', { action: 'screenshot', label: 'AI 正在截取页面…' });
      try {
        await syncBuiltinStage(wc, { label: 'AI 正在截取页面…' });
        let data = '';
        try {
          if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
          const shot = await Promise.race([
            wc.debugger.sendCommand('Page.captureScreenshot', { format: 'png' }),
            new Promise((_, reject) => setTimeout(() => reject(new Error('截屏超时')), 10_000)),
          ]);
          data = String(shot?.data || '');
        } catch {
          const image = await Promise.race([
            wc.capturePage(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('截屏超时')), 8_000)),
          ]);
          data = image.toPNG().toString('base64');
        }
        return {
          ...status(),
          dataUrl: data ? `data:image/png;base64,${data}` : '',
        };
      } finally {
        builtinSend('ai-action', { action: 'idle', label: '' });
      }
    }
    if (act === 'back') {
      const history = wc.navigationHistory;
      if (history?.canGoBack?.() ?? wc.canGoBack?.()) {
        if (history?.goBack) history.goBack(); else wc.goBack();
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      return status();
    }
    if (act === 'forward') {
      const history = wc.navigationHistory;
      if (history?.canGoForward?.() ?? wc.canGoForward?.()) {
        if (history?.goForward) history.goForward(); else wc.goForward();
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      return status();
    }
    if (act === 'reload') {
      wc.reload();
      await new Promise((resolve) => setTimeout(resolve, 500));
      return status();
    }
    if (act === 'click' || act === 'fill') {
      const curUrl = String(wc.getURL() || '');
      if (!curUrl || curUrl === 'about:blank') {
        return { ok: false, error: '内置浏览器当前为空白页，请先调用 navigate 打开目标网址。', ...status() };
      }
      const ref = String(args?.ref || '').replace(/["\\]/g, '');
      const selector = ref ? `[data-n0ts-ref="${ref}"]` : String(args?.selector || '');
      if (!selector) throw new Error('click/fill 需要 ref 或 selector');
      const value = String(args?.value ?? '');
      await syncBuiltinStage(wc);
      builtinSend('ai-action', {
        action: act,
        label: act === 'click' ? 'AI 正在点击元素…' : `AI 正在输入「${value.slice(0, 18)}」…`,
      });
      let result;
      try {
        result = await execJsTimeout(wc, `(async () => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return { ok: false, error: '找不到元素' };
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
          await new Promise((r) => setTimeout(r, 240));
          const rect = el.getBoundingClientRect();
          const cx = rect.left + Math.max(4, Math.min(rect.width - 4, rect.width * 0.5));
          const cy = rect.top + Math.max(4, Math.min(rect.height - 4, rect.height * 0.5));
          const stage = window.__n0tsAiStage;
          const hintText = String(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.tagName).trim().slice(0, 16);
          if (stage) {
            stage.highlightRect(rect, 1100);
            await stage.moveTo(cx, cy, ${act === 'click'
              ? "`点击「${hintText || '元素'}」`"
              : "`输入「${String(value).slice(0, 14)}」`"}, 380);
            stage.clickRipple(cx, cy);
            await new Promise((r) => setTimeout(r, 160));
          }
          ${act === 'click'
            ? `el.click();
          return { ok: true, tag: el.tagName.toLowerCase(), text: String(el.innerText || el.value || '').slice(0, 120), cursor: { x: cx, y: cy } };`
            : `el.focus?.();
          const targetVal = ${JSON.stringify(value)};
          const setVal = (v) => {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
            if (setter && el instanceof HTMLInputElement) setter.call(el, v);
            else if (setter && el instanceof HTMLTextAreaElement) setter.call(el, v);
            else if (el.isContentEditable) el.textContent = v;
            else el.value = v;
            el.dispatchEvent(new Event('input', { bubbles: true }));
          };
          const step = Math.max(1, Math.ceil(targetVal.length / 18));
          for (let i = step; i < targetVal.length; i += step) {
            setVal(targetVal.slice(0, i));
            await new Promise((r) => setTimeout(r, 26));
          }
          setVal(targetVal);
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: true, tag: el.tagName.toLowerCase(), value: String(el.value ?? el.textContent ?? '').slice(0, 120), cursor: { x: cx, y: cy } };`}
        })()`, 12_000);
      } finally {
        builtinSend('ai-action', { action: 'idle', label: '' });
      }
      if (result?.cursor) builtinCursorPos = result.cursor;
      return { ...result, ...status() };
    }
    throw new Error(`不支持的浏览器动作：${actName}`);
  }

  async function handleMessage(message) {
    try {
      const result = await action(message.action, message.args || {});
      getCoreProcess()?.postMessage({ type: 'builtin-browser-result', id: message.id, ok: true, result });
    } catch (error) {
      getCoreProcess()?.postMessage({ type: 'builtin-browser-result', id: message.id, ok: false, error: error?.message || String(error) });
    }
  }

  function registerIpc() {
    ipcMain.handle('n0ts:builtin-browser:show', (_event, bounds) => show(bounds, false));
    ipcMain.handle('n0ts:builtin-browser:hide', () => hide());
    ipcMain.handle('n0ts:builtin-browser:status', () => status());
    ipcMain.handle('n0ts:builtin-browser:set-mode', (_event, mode) => setControlMode(mode));
    ipcMain.handle('n0ts:builtin-browser:action', async (_event, act, args) => action(act, args));
    ipcMain.handle('n0ts:builtin-browser:close', () => {
      destroy();
      builtinSend('close', {});
      return { ok: true };
    });
  }

  return {
    getView: () => builtinView,
    status,
    show,
    hide,
    destroy,
    action,
    handleMessage,
    registerIpc,
  };
}

module.exports = { createBuiltinBrowserController };
