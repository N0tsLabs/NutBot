<template>
  <Teleport to="body">
    <Transition name="confirm-fade">
      <div
        v-if="confirmState.open"
        class="ui-confirm-backdrop"
        role="dialog"
        aria-modal="true"
        @click.self="resolveConfirm(false)"
        @keydown.esc="resolveConfirm(false)"
      >
        <div class="ui-confirm-card">
          <div class="ui-confirm-head">
            <AlertTriangle v-if="confirmState.danger" :size="18" class="danger-ic" />
            <HelpCircle v-else :size="18" class="accent-ic" />
            <strong>{{ confirmState.title }}</strong>
          </div>
          <p class="ui-confirm-msg">{{ confirmState.message }}</p>
          <div class="ui-confirm-foot">
            <button class="btn ghost sm" type="button" @click="resolveConfirm(false)">
              {{ confirmState.cancelText }}
            </button>
            <button
              class="btn sm"
              :class="confirmState.danger ? 'danger' : 'primary'"
              type="button"
              @click="resolveConfirm(true)"
            >
              {{ confirmState.confirmText }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { AlertTriangle, HelpCircle } from 'lucide-vue-next';
import { confirmState, resolveConfirm } from '../../composables/useConfirm.js';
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
  max-width: 400px;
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
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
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
