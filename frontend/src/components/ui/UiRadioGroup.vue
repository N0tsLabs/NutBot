<template>
  <div class="ui-radio-group" :class="direction" role="radiogroup">
    <button
      v-for="opt in normalizedOptions"
      :key="String(opt.value)"
      type="button"
      role="radio"
      class="ui-radio-item"
      :class="{ checked: modelValue === opt.value, disabled: disabled || opt.disabled }"
      :aria-checked="modelValue === opt.value"
      :disabled="disabled || opt.disabled"
      @click="select(opt)"
    >
      <span class="ui-radio-dot"><i /></span>
      <span class="ui-radio-label">{{ opt.label }}</span>
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  modelValue: { type: [String, Number, Boolean, null], default: '' },
  options: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  direction: { type: String, default: 'row' },
});

const emit = defineEmits(['update:modelValue', 'change']);

const normalizedOptions = computed(() =>
  (props.options || []).map((item) =>
    item && typeof item === 'object'
      ? { value: item.value, label: String(item.label ?? item.value ?? ''), disabled: Boolean(item.disabled) }
      : { value: item, label: String(item ?? ''), disabled: false }
  )
);

function select(opt) {
  if (props.disabled || opt.disabled) return;
  emit('update:modelValue', opt.value);
  emit('change', opt.value);
}
</script>

<style scoped>
.ui-radio-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.ui-radio-group.col {
  flex-direction: column;
}
.ui-radio-item {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 13px;
  transition: border-color 0.14s ease, background 0.14s ease, color 0.14s ease;
}
.ui-radio-item:hover:not(:disabled) {
  border-color: var(--border-strong);
  color: var(--text-primary);
}
.ui-radio-item.checked {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 500;
}
.ui-radio-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1.5px solid var(--border-strong);
  display: grid;
  place-items: center;
  flex: none;
}
.ui-radio-item.checked .ui-radio-dot {
  border-color: var(--accent);
}
.ui-radio-dot i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: transparent;
  transition: background 0.14s ease;
}
.ui-radio-item.checked .ui-radio-dot i {
  background: var(--accent);
}
</style>
