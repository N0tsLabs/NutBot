<template>
  <Transition name="slide-left">
    <aside v-if="visible" class="preview-slide card">
      <div class="preview-head">
        <div class="preview-title">
          <MonitorPlay :size="15" class="accent-ic" />
          <span class="mono small">LIVE VIEWPORT · 实时执行视窗</span>
        </div>
        <div class="preview-actions">
          <button v-if="canFocus" class="btn sm" type="button" @click="$emit('focus-browser')">
            <ExternalLink :size="12" /> 接管窗口
          </button>
          <button class="btn ghost sm" type="button" @click="$emit('close')">
            <X :size="14" />
          </button>
        </div>
      </div>

      <div class="preview-url mono small">
        <span class="status-dot" :class="active ? 'online' : ''" />
        <span>{{ url || '等待内置浏览器或桌面操作画面…' }}</span>
      </div>

      <div class="preview-frame">
        <img v-if="frameUrl" :src="frameUrl" alt="实时画面" />
        <div v-else class="preview-empty muted small">
          当 AI 操作内置浏览器或界面时，这里会实时同步画面
        </div>
      </div>
    </aside>
  </Transition>
</template>

<script setup>
import { MonitorPlay, ExternalLink, X } from 'lucide-vue-next';

defineProps({
  visible: { type: Boolean, default: false },
  frameUrl: { type: String, default: '' },
  url: { type: String, default: '' },
  active: { type: Boolean, default: false },
  canFocus: { type: Boolean, default: false },
});

defineEmits(['close', 'focus-browser']);
</script>

<style scoped>
.preview-slide {
  position: fixed;
  left: 22px;
  bottom: 20px;
  z-index: 880;
  width: min(460px, calc(100vw - 44px));
  padding: 12px;
  background: var(--bg-glass);
  backdrop-filter: blur(20px);
  border-color: var(--accent-border);
  box-shadow: var(--shadow-lg), 0 0 28px var(--deck-glow);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.preview-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
}
.accent-ic {
  color: var(--accent);
}
.preview-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.preview-url {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 9px;
  border-radius: var(--radius-xs);
  background: var(--bg-code);
  border: 1px solid var(--border-soft);
  overflow: hidden;
}
.preview-url span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.preview-frame {
  width: 100%;
  aspect-ratio: 16 / 10;
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-code);
  border: 1px solid var(--border);
  display: grid;
  place-items: center;
}
.preview-frame img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.preview-empty {
  padding: 20px;
  text-align: center;
}
.slide-left-enter-active,
.slide-left-leave-active {
  transition: all 0.28s var(--ease-out);
}
.slide-left-enter-from,
.slide-left-leave-to {
  opacity: 0;
  transform: translateX(-48px);
}
</style>
