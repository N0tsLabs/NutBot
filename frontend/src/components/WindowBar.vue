<template>
  <header v-if="isDesktop" class="window-bar" aria-label="窗口标题栏">
    <div class="window-bar-title">
      <BrandLogo :size="18" />
      <strong>{{ assistantTitle }}</strong>
      <span class="mono">NUTBOT</span>
    </div>
    <div class="window-bar-drag" aria-hidden="true"></div>
    <div class="window-controls" role="group" aria-label="窗口控制">
      <button class="window-btn" type="button" title="最小化" aria-label="最小化" @click="minimize">
        <Minus :size="14" />
      </button>
      <button
        class="window-btn"
        type="button"
        :title="maximized ? '还原' : '最大化'"
        :aria-label="maximized ? '还原' : '最大化'"
        @click="toggleMaximize"
      >
        <Copy v-if="maximized" :size="12" />
        <Square v-else :size="12" />
      </button>
      <button class="window-btn close" type="button" title="关闭" aria-label="关闭" @click="close">
        <X :size="14" />
      </button>
    </div>
  </header>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { Minus, Square, Copy, X } from 'lucide-vue-next';
import BrandLogo from './BrandLogo.vue';
import { desktop, isDesktop } from '../services/desktop.js';
import { store } from '../composables/useAppStore.js';

const maximized = ref(false);
const assistantTitle = computed(() => store.harness?.profile?.name || '坚果助手');

onMounted(() => {
  if (!isDesktop) return;
  desktop.windowState?.().then((s) => {
    maximized.value = Boolean(s?.maximized);
  }).catch(() => {});
  desktop.onWindowState?.((s) => {
    maximized.value = Boolean(s?.maximized);
  });
});

const minimize = () => desktop?.windowControl?.('minimize');
const toggleMaximize = async () => {
  const s = await desktop?.windowControl?.('toggle-maximize');
  if (s) maximized.value = Boolean(s.maximized);
};
const close = () => desktop?.windowControl?.('close');
</script>

<style scoped>
.window-bar {
  position: fixed;
  inset: 0 0 auto 0;
  z-index: 1200;
  height: var(--window-bar-h);
  display: flex;
  align-items: stretch;
  background: var(--bg-glass);
  border-bottom: 1px solid var(--border-soft);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  user-select: none;
  -webkit-app-region: drag;
}
.window-bar-title {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  pointer-events: none;
}
.window-bar-icon {
  width: 17px;
  height: 17px;
  border-radius: 5px;
}
.window-bar-title strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}
.window-bar-title span {
  font-size: 9.5px;
  letter-spacing: 0.14em;
  color: var(--text-muted);
}
.window-bar-drag {
  flex: 1;
}
.window-controls {
  display: flex;
  -webkit-app-region: no-drag;
}
.window-btn {
  width: 44px;
  height: 100%;
  display: grid;
  place-items: center;
  color: var(--text-secondary);
  transition: background 0.12s ease, color 0.12s ease;
}
.window-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.window-btn.close:hover {
  background: #e81123;
  color: #fff;
}
</style>
