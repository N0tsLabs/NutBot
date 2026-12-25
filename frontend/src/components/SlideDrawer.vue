<template>
  <Teleport to="body">
    <Transition name="drawer-fade">
      <div v-if="modelValue" class="drawer-backdrop" @click="close">
        <aside
          class="drawer-panel"
          :style="{ width: width }"
          role="dialog"
          aria-modal="true"
          @click.stop
        >
          <header class="drawer-head">
            <div class="drawer-title-group">
              <h3>{{ title }}</h3>
              <p v-if="subtitle" class="muted small">{{ subtitle }}</p>
            </div>
            <div class="drawer-head-actions">
              <slot name="actions" />
              <button class="btn ghost sm icon-only" type="button" title="关闭" @click="close">
                <X :size="16" />
              </button>
            </div>
          </header>
          <div class="drawer-body">
            <slot />
          </div>
          <footer v-if="$slots.footer" class="drawer-foot">
            <slot name="footer" />
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { onMounted, onUnmounted } from 'vue';
import { X } from 'lucide-vue-next';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  width: { type: String, default: 'min(580px, 94vw)' },
});

const emit = defineEmits(['update:modelValue']);
const close = () => emit('update:modelValue', false);

const onKey = (e) => {
  if (e.key === 'Escape' && props.modelValue) close();
};
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped>
.drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(2, 6, 23, 0.42);
  backdrop-filter: blur(4px);
  display: flex;
  justify-content: flex-end;
}
.drawer-panel {
  height: 100%;
  background: var(--bg-surface);
  border-left: 1px solid var(--border);
  box-shadow: var(--shadow-lg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-soft);
  flex: none;
}
.drawer-title-group h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.drawer-title-group p {
  margin: 2px 0 0;
}
.drawer-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.icon-only {
  width: 30px;
  padding: 0;
}
.drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 20px;
}
.drawer-foot {
  padding: 12px 20px;
  border-top: 1px solid var(--border-soft);
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.drawer-fade-enter-active,
.drawer-fade-leave-active {
  transition: opacity 0.22s var(--ease-out);
}
.drawer-fade-enter-active .drawer-panel,
.drawer-fade-leave-active .drawer-panel {
  transition: transform 0.26s var(--ease-out);
}
.drawer-fade-enter-from,
.drawer-fade-leave-to {
  opacity: 0;
}
.drawer-fade-enter-from .drawer-panel,
.drawer-fade-leave-to .drawer-panel {
  transform: translateX(36px);
}
</style>
