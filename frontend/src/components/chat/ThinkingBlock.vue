<template>
  <div v-if="text" class="thinking-wrap" :class="{ open: expanded }">
    <button class="thinking-trigger" type="button" @click="expanded = !expanded">
      <span v-if="streaming" class="orca-spinner sm" />
      <ChevronRight v-else :size="12" class="thinking-caret" :class="{ rotated: expanded }" />
      <span class="thinking-title">{{ streaming ? '正在思考…' : '思考过程' }}</span>
      <span class="thinking-meta tabular">{{ text.length }} 字</span>
    </button>
    <div v-if="expanded" class="thinking-body">
      <pre class="thinking-text">{{ text }}</pre>
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import { ChevronRight } from 'lucide-vue-next';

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
.thinking-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.thinking-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-muted);
  width: fit-content;
  transition: background 0.12s ease, color 0.12s ease;
}
.thinking-trigger:hover {
  background: var(--bg-hover);
  color: var(--text-secondary);
}
.thinking-caret {
  transition: transform 0.16s var(--ease-out);
}
.thinking-caret.rotated {
  transform: rotate(90deg);
}
.thinking-title {
  font-weight: 500;
}
.thinking-meta {
  font-size: 11px;
  opacity: 0.7;
}
.thinking-body {
  margin-left: 8px;
  padding: 2px 0 4px 12px;
  border-left: 1.5px solid var(--border-strong);
}
.thinking-text {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--font-sans);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-muted);
  max-height: 240px;
  overflow-y: auto;
}
</style>
