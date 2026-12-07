/**
 * Android 8.1 等旧 WebView（Chrome 61）需要的少量 polyfill。
 * 桌面/新浏览器会直接跳过；不引入第三方依赖。
 */
(function () {
  if (typeof globalThis === 'undefined') {
    // eslint-disable-next-line no-undef
    window.globalThis = window;
  }

  if (!Array.prototype.flat) {
    Object.defineProperty(Array.prototype, 'flat', {
      configurable: true,
      writable: true,
      value: function flat(depth) {
        var d = depth === undefined ? 1 : Number(depth);
        var out = [];
        (function walk(list, level) {
          for (var i = 0; i < list.length; i += 1) {
            var item = list[i];
            if (Array.isArray(item) && level > 0) walk(item, level - 1);
            else out.push(item);
          }
        })(this, d === Infinity ? 999 : d);
        return out;
      },
    });
  }

  if (!Array.prototype.flatMap) {
    Object.defineProperty(Array.prototype, 'flatMap', {
      configurable: true,
      writable: true,
      value: function flatMap(fn, thisArg) {
        return this.map(fn, thisArg).flat(1);
      },
    });
  }

  if (!Object.fromEntries) {
    Object.defineProperty(Object, 'fromEntries', {
      configurable: true,
      writable: true,
      value: function fromEntries(entries) {
        var out = {};
        for (var i = 0; i < entries.length; i += 1) out[entries[i][0]] = entries[i][1];
        return out;
      },
    });
  }

  if (!Promise.allSettled) {
    Promise.allSettled = function allSettled(list) {
      return Promise.all(list.map(function (item) {
        return Promise.resolve(item).then(
          function (value) { return { status: 'fulfilled', value: value }; },
          function (reason) { return { status: 'rejected', reason: reason }; },
        );
      }));
    };
  }

  if (!Promise.prototype.finally) {
    Object.defineProperty(Promise.prototype, 'finally', {
      configurable: true,
      writable: true,
      value: function (fn) {
        var run = function () { fn(); };
        return this.then(
          function (value) { run(); return value; },
          function (reason) { run(); throw reason; },
        );
      },
    });
  }

  if (!window.queueMicrotask) {
    window.queueMicrotask = function queueMicrotask(fn) {
      Promise.resolve().then(fn);
    };
  }

  function replaceChildren() {
    while (this.firstChild) this.removeChild(this.firstChild);
    for (var i = 0; i < arguments.length; i += 1) {
      var node = arguments[i];
      if (node === null || node === undefined) continue;
      this.appendChild(node instanceof Node ? node : document.createTextNode(String(node)));
    }
  }
  if (typeof Element !== 'undefined' && !Element.prototype.replaceChildren) {
    Element.prototype.replaceChildren = replaceChildren;
  }
  if (typeof Document !== 'undefined' && !Document.prototype.replaceChildren) {
    Document.prototype.replaceChildren = replaceChildren;
  }
  if (typeof DocumentFragment !== 'undefined' && !DocumentFragment.prototype.replaceChildren) {
    DocumentFragment.prototype.replaceChildren = replaceChildren;
  }

  if (!window.AbortController) {
    window.AbortController = function AbortController() {
      var listeners = [];
      this.signal = {
        aborted: false,
        addEventListener: function (type, fn) { if (type === 'abort') listeners.push(fn); },
        removeEventListener: function (type, fn) {
          if (type !== 'abort') return;
          var index = listeners.indexOf(fn);
          if (index >= 0) listeners.splice(index, 1);
        },
      };
      this.abort = function () {
        if (this.signal.aborted) return;
        this.signal.aborted = true;
        for (var i = 0; i < listeners.length; i += 1) listeners[i]();
      };
    };
  }

  function timeoutSignal(ms) {
    var controller = new AbortController();
    setTimeout(function () { controller.abort(); }, Math.max(0, Number(ms) || 0));
    return controller.signal;
  }
  if (!window.AbortSignal) window.AbortSignal = {};
  if (!window.AbortSignal.timeout) window.AbortSignal.timeout = timeoutSignal;
  if (!window.AbortSignal.any) {
    window.AbortSignal.any = function any(signals) {
      var controller = new AbortController();
      for (var i = 0; i < signals.length; i += 1) {
        if (signals[i] && signals[i].aborted) controller.abort();
        else if (signals[i] && signals[i].addEventListener) {
          signals[i].addEventListener('abort', function () { controller.abort(); });
        }
      }
      return controller.signal;
    };
  }
})();
