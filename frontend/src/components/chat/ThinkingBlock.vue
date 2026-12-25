<template>
  <div v-if="text" class="thinking-block" :class="{ open: expanded, streaming }">
    <button class="thinking-head" type="button" @click="expanded = !expanded">
      <Sparkles :size="14" class="thinking-icon" :class="{ pulse: streaming }" />
      <span class="thinking-title">{{ streaming ? '正在深度思考…' : '思考过程' }}</span>
      <span class="thinking-meta mono">{{ text.length }} 字</span>
      <ChevronDown :size="14" class="thinking-caret" :class="{ rotated: expanded }" />
    </button>
    <div v-if="expanded" class="thinking-body">
      <pre class="thinking-text">{{ text }}</pre>
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import { Sparkles, ChevronDown } from 'lucide-vue-next';

const props = defineProps({
  text: { type: String, default: '' },
  streaming: { type: Boolean, default: false },
  defaultOpen: { type: Boolean, default: false },
});

const expanded = ref(props.defaultOpen || props.streaming);

watch(
  () => props.streaming,
  (val) => {
    if (val) expanded.value = true;
  }
);
</script>

<style scoped>
.thinking-block {
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-md);
  background: var(--bg-muted);
  overflow: hidden;
  margin-bottom: 8px;
}
.thinking-head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--text-secondary);
  text-align: left;
  transition: background 0.15s ease;
}
.thinking-head:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.thinking-icon {
  color: var(--accent);
  flex: none;
}
.thinking-icon.pulse {
  animation: pulseGlow 1.4s ease-in-out infinite;
}
@keyframes pulseGlow {
  0%, 100% { opacity: 0.45; transform: scale(0.95); }
  50% { opacity: 1; transform: scale(1.08); }
}
.thinking-title {
  font-weight: 500;
}
.thinking-meta {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-muted);
}
.thinking-caret {
  transition: transform 0.2s var(--ease-out);
  color: var(--text-muted);
}
.thinking-caret.rotated {
  transform: rotate(180deg);
}
.thinking-body {
  padding: 0 12px 10px;
  border-top: 1px solid var(--border-soft);
}
.thinking-text {
  margin: 8px 0 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
  max-height: 280px;
  overflow-y: auto;
}
</style>
