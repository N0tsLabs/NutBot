<template>
  <div v-if="modelValue" class="bb-backdrop" @click="close">
    <div class="bb-window card" @click.stop>
      <header class="bb-head">
        <button class="btn ghost sm" type="button" title="后退" @click="action('back')">‹</button>
        <button class="btn ghost sm" type="button" title="前进" @click="action('forward')">›</button>
        <button class="btn ghost sm" type="button" title="刷新" @click="action('reload')">⟳</button>
        <button
          class="btn ghost sm"
          type="button"
          :class="{ 'is-active': picking }"
          title="选择页面元素（设计模式）"
          @click="togglePick"
        >
          <Crosshair :size="14" /> 元素拾取
        </button>
        <input
          v-model="address"
          class="input bb-addr"
          placeholder="输入网址，回车打开"
          @keyup.enter="navigate"
        />
        <button class="btn ghost sm" type="button" @click="close">关闭</button>
      </header>
      <div ref="bodyRef" class="bb-body">
        <span v-if="!isDesktop" class="muted small">内置浏览器仅在桌面端可用</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, nextTick, onUnmounted } from 'vue';
import { Crosshair } from 'lucide-vue-next';
import { desktop, isDesktop } from '../services/desktop.js';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
});

const emit = defineEmits(['update:modelValue']);
const address = ref('');
const picking = ref(false);
const bodyRef = ref(null);

function syncBounds() {
  if (!isDesktop || !props.modelValue || !bodyRef.value) return;
  const rect = bodyRef.value.getBoundingClientRect();
  void desktop.builtinBrowser?.show({
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.max(200, Math.round(rect.width)),
    height: Math.max(150, Math.round(rect.height)),
  });
}

watch(
  () => props.modelValue,
  (val) => {
    if (val) {
      nextTick(() => syncBounds());
    } else if (isDesktop) {
      void desktop.builtinBrowser?.hide();
    }
  }
);

onUnmounted(() => {
  if (isDesktop && props.modelValue) {
    void desktop.builtinBrowser?.hide();
  }
});

function action(name, args) {
  void desktop?.builtinBrowser?.action(name, args);
}

function navigate() {
  const url = address.value.trim();
  if (!url) return;
  action('navigate', { url });
}

function togglePick() {
  picking.value = !picking.value;
  action('pick', { enabled: picking.value });
}

function close() {
  emit('update:modelValue', false);
}
</script>

<style scoped>
.bb-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1400;
  background: rgba(2, 6, 23, 0.5);
  display: grid;
  place-items: center;
  padding: 24px;
}
.bb-window {
  width: min(1040px, 94vw);
  height: min(740px, 88vh);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.bb-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-soft);
}
.bb-addr {
  flex: 1;
  height: 30px;
}
.bb-body {
  flex: 1;
  display: grid;
  place-items: center;
  background: var(--bg-app);
}
.is-active {
  background: var(--accent-soft) !important;
  color: var(--accent) !important;
}
</style>
