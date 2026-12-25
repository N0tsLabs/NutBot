<template>
  <div class="toast-stack" aria-live="polite">
    <TransitionGroup name="toast-fade">
      <div
        v-for="item in toasts"
        :key="item.id"
        class="toast-item"
        :class="{ bad: item.bad }"
      >
        <AlertCircle v-if="item.bad" :size="15" />
        <CheckCircle2 v-else :size="15" />
        <span>{{ item.message }}</span>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup>
import { AlertCircle, CheckCircle2 } from 'lucide-vue-next';
import { useToast } from '../composables/useToast.js';

const { toasts } = useToast();
</script>

<style scoped>
.toast-stack {
  position: fixed;
  top: 52px;
  right: 20px;
  z-index: 2000;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}
.toast-item {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-md);
  color: var(--text-primary);
  font-size: 13px;
  max-width: 340px;
}
.toast-item.bad {
  border-color: var(--danger);
  color: var(--danger);
}
.toast-fade-enter-active,
.toast-fade-leave-active {
  transition: all 0.22s var(--ease-out);
}
.toast-fade-enter-from {
  opacity: 0;
  transform: translateY(-8px) scale(0.96);
}
.toast-fade-leave-to {
  opacity: 0;
  transform: translateX(14px);
}
</style>
