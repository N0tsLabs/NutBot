<template>
  <Teleport to="body">
    <Transition name="confirm-fade">
      <div
        v-if="confirmState.open"
        class="ui-confirm-backdrop"
        role="dialog"
        aria-modal="true"
        :aria-label="confirmState.title"
        @click.self="resolveConfirm(false)"
      >
        <div class="ui-confirm-card">
          <div class="ui-confirm-head">
            <AlertTriangle v-if="confirmState.danger" :size="18" class="danger-ic" />
            <HelpCircle v-else :size="18" class="accent-ic" />
            <strong>{{ confirmState.title }}</strong>
          </div>
          <p class="ui-confirm-msg">{{ confirmState.message }}</p>
          <div class="ui-confirm-foot">
            <span class="ui-confirm-hint">← → 选择 · Enter 确认 · Esc 取消</span>
            <div class="ui-confirm-actions">
              <button
                ref="cancelBtn"
                class="btn ghost sm"
                :class="{ 'kbd-selected': selected === 'cancel' }"
                type="button"
                @mouseenter="selected = 'cancel'"
                @focus="selected = 'cancel'"
                @click="resolveConfirm(false)"
              >
                {{ confirmState.cancelText }}
              </button>
              <button
                ref="confirmBtn"
                class="btn sm"
                :class="[
                  confirmState.danger ? 'danger' : 'primary',
                  { 'kbd-selected': selected === 'confirm' },
                ]"
                type="button"
                @mouseenter="selected = 'confirm'"
                @focus="selected = 'confirm'"
                @click="resolveConfirm(true)"
              >
                {{ confirmState.confirmText }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { ref, watch, nextTick, onUnmounted } from 'vue';
import { AlertTriangle, HelpCircle } from 'lucide-vue-next';
import { confirmState, resolveConfirm } from '../../composables/useConfirm.js';

const cancelBtn = ref(null);
const confirmBtn = ref(null);
const selected = ref('confirm');
let prevFocused = null;

function focusSelected() {
  const el = selected.value === 'cancel' ? cancelBtn.value : confirmBtn.value;
  el?.focus?.();
}

function onKeydown(e) {
  if (!confirmState.open) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    resolveConfirm(false);
    return;
  }
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    e.stopPropagation();
    selected.value = 'cancel';
    focusSelected();
    return;
  }
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    e.stopPropagation();
    selected.value = 'confirm';
    focusSelected();
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    e.stopPropagation();
    selected.value = selected.value === 'cancel' ? 'confirm' : 'cancel';
    focusSelected();
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.stopPropagation();
    resolveConfirm(selected.value === 'confirm');
  }
}

watch(
  () => confirmState.open,
  async (open) => {
    if (open) {
      prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      selected.value = confirmState.defaultAction || (confirmState.danger ? 'cancel' : 'confirm');
      window.addEventListener('keydown', onKeydown, true);
      await nextTick();
      focusSelected();
    } else {
      window.removeEventListener('keydown', onKeydown, true);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        prevFocused.focus();
      }
      prevFocused = null;
    }
  },
  { immediate: true },
);

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown, true);
});
</script>

<style scoped>
.ui-confirm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 4000;
  background: rgba(9, 13, 22, 0.52);
  backdrop-filter: blur(4px);
  display: grid;
  place-items: center;
  padding: 16px;
}
.ui-confirm-card {
  width: 100%;
  max-width: 420px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ui-confirm-head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  color: var(--text-primary);
}
.accent-ic {
  color: var(--accent);
  flex: none;
}
.danger-ic {
  color: var(--danger);
  flex: none;
}
.ui-confirm-msg {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--text-secondary);
}
.ui-confirm-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 6px;
}
.ui-confirm-hint {
  font-size: 11px;
  color: var(--text-muted);
  user-select: none;
  white-space: nowrap;
}
.ui-confirm-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.ui-confirm-actions .btn {
  outline: none;
  transition: box-shadow 0.14s ease, background 0.14s ease, border-color 0.14s ease;
}
.ui-confirm-actions .btn.ghost.kbd-selected {
  background: var(--bg-hover);
  color: var(--text-primary);
  box-shadow: 0 0 0 2px var(--bg-elevated), 0 0 0 3.5px var(--border-strong);
}
.ui-confirm-actions .btn.primary.kbd-selected {
  box-shadow: 0 0 0 2px var(--bg-elevated), 0 0 0 3.5px var(--accent);
}
.ui-confirm-actions .btn.danger.kbd-selected {
  box-shadow: 0 0 0 2px var(--bg-elevated), 0 0 0 3.5px var(--danger);
}
.confirm-fade-enter-active,
.confirm-fade-leave-active {
  transition: opacity 0.14s ease;
}
.confirm-fade-enter-from,
.confirm-fade-leave-to {
  opacity: 0;
}
</style>
