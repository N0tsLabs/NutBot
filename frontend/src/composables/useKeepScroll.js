import { watch, onActivated, onMounted, onUnmounted, nextTick } from 'vue';

/**
 * 配合 <KeepAlive> 在页面切换时记住并恢复容器滚动位置。
 * 注意：Vue 3 的 onDeactivated 在节点移出 DOM 后才触发，此时浏览器已把 scrollTop 清零，
 * 因此必须通过 passive scroll 监听实时记录位置，在 onActivated 时恢复。
 * @param {import('vue').Ref<HTMLElement | null> | (() => HTMLElement | null)} target
 */
export function useKeepScroll(target) {
  let savedTop = 0;
  let savedLeft = 0;
  let hasScrolled = false;
  let boundEl = null;

  const getEl = () => (typeof target === 'function' ? target() : target?.value);

  function onScroll(e) {
    const el = e.currentTarget;
    if (!el) return;
    savedTop = el.scrollTop;
    savedLeft = el.scrollLeft;
    hasScrolled = true;
  }

  function bind(el) {
    if (boundEl === el) return;
    if (boundEl) boundEl.removeEventListener('scroll', onScroll);
    boundEl = el || null;
    if (boundEl) boundEl.addEventListener('scroll', onScroll, { passive: true });
  }

  function restore() {
    if (!hasScrolled) return;
    const apply = () => {
      const el = getEl();
      if (!el) return;
      el.scrollTop = savedTop;
      el.scrollLeft = savedLeft;
    };
    nextTick(() => {
      apply();
      requestAnimationFrame(apply);
    });
  }

  onMounted(() => bind(getEl()));
  if (typeof target !== 'function' && target) {
    watch(target, (el) => bind(el), { flush: 'post' });
  }
  onActivated(() => {
    bind(getEl());
    restore();
  });
  onUnmounted(() => bind(null));
}
