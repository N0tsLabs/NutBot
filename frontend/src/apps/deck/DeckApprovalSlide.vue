<template>
  <Transition name="slide-right">
    <aside v-if="approval" class="deck-slide-card card" role="alertdialog">
      <div class="slide-head">
        <div class="slide-badge mono">
          <ShieldAlert :size="15" />
          <span>APPROVAL REQUIRED · 需要你确认</span>
        </div>
        <button class="btn ghost sm" type="button" @click="$emit('dismiss')">
          <X :size="15" />
        </button>
      </div>

      <div class="slide-body">
        <h4>{{ toolLabel(approval.tool) }}</h4>
        <pre class="slide-detail mono">{{ approvalDetailText(approval) }}</pre>
        <p class="muted small">
          仅这次：只放行当前动作；本对话都允许：当前会话内同工具自动放行。
        </p>
      </div>

      <div class="slide-actions">
        <button class="btn danger sm" type="button" :disabled="busy" @click="decide(false)">
          拒绝
        </button>
        <button class="btn sm" type="button" :disabled="busy" @click="decide(true, 'session')">
          本对话都允许
        </button>
        <button class="btn primary sm" type="button" :disabled="busy" @click="decide(true, 'once')">
          允许执行
        </button>
      </div>
    </aside>
  </Transition>
</template>

<script setup>
import { ref } from 'vue';
import { ShieldAlert, X } from 'lucide-vue-next';
import { api } from '../../services/api.js';
import { toast } from '../../composables/useToast.js';
import { toolLabel, approvalDetailText } from '../../utils/format.js';

const props = defineProps({
  approval: { type: Object, default: null },
});

const emit = defineEmits(['resolved', 'dismiss']);
const busy = ref(false);

async function decide(approve, scope = 'once') {
  if (!props.approval) return;
  busy.value = true;
  try {
    await api('/api/chat/approve', {
      method: 'POST',
      body: { id: props.approval.id, approve, scope },
    });
    toast(approve ? '已放行' : '已拒绝');
    emit('resolved');
  } catch (err) {
    toast(err.message, true);
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.deck-slide-card {
  position: fixed;
  top: 76px;
  right: 22px;
  z-index: 900;
  width: min(400px, calc(100vw - 44px));
  padding: 16px;
  border-color: var(--warning);
  background: var(--bg-glass);
  backdrop-filter: blur(20px);
  box-shadow: var(--shadow-lg), 0 0 24px var(--warning-soft);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.slide-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.slide-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--warning);
}
.slide-body h4 {
  margin: 0 0 8px;
  font-size: 15px;
}
.slide-detail {
  margin: 0 0 8px;
  padding: 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-code);
  border: 1px solid var(--border);
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 150px;
  overflow-y: auto;
}
.slide-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.slide-right-enter-active,
.slide-right-leave-active {
  transition: all 0.28s var(--ease-out);
}
.slide-right-enter-from,
.slide-right-leave-to {
  opacity: 0;
  transform: translateX(48px);
}
</style>
