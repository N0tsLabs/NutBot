<template>
  <button
    type="button"
    role="checkbox"
    class="ui-checkbox"
    :class="{ checked: isChecked, disabled }"
    :aria-checked="isChecked"
    :disabled="disabled"
    @click.stop="toggle"
  >
    <span class="ui-checkbox-box">
      <Check v-if="isChecked" :size="12" stroke-width="3" />
    </span>
    <span v-if="label || $slots.default" class="ui-checkbox-label">
      <slot>{{ label }}</slot>
    </span>
  </button>
</template>

<script setup>
import { computed } from 'vue';
import { Check } from 'lucide-vue-next';

const props = defineProps({
  modelValue: { type: [Boolean, Array], default: false },
  value: { type: [String, Number, Boolean, Object], default: undefined },
  label: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
});

const emit = defineEmits(['update:modelValue', 'change']);

const isChecked = computed(() => {
  if (Array.isArray(props.modelValue)) {
    return props.modelValue.includes(props.value);
  }
  return Boolean(props.modelValue);
});

function toggle() {
  if (props.disabled) return;
  if (Array.isArray(props.modelValue)) {
    const next = props.modelValue.slice();
    const idx = next.indexOf(props.value);
    if (idx >= 0) next.splice(idx, 1);
    else next.push(props.value);
    emit('update:modelValue', next);
    emit('change', next);
  } else {
    const next = !props.modelValue;
    emit('update:modelValue', next);
    emit('change', next);
  }
}
</script>

<style scoped>
.ui-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
  color: var(--text-primary);
  font-size: 13px;
  min-width: 0;
}
.ui-checkbox.disabled {
  opacity: 0.52;
  cursor: not-allowed;
}
.ui-checkbox-box {
  width: 16px;
  height: 16px;
  border-radius: 5px;
  border: 1.5px solid var(--border-strong);
  background: var(--bg-surface);
  display: grid;
  place-items: center;
  color: var(--accent-fg);
  flex: none;
  transition: background 0.14s ease, border-color 0.14s ease;
}
.ui-checkbox:hover:not(.disabled) .ui-checkbox-box {
  border-color: var(--accent);
}
.ui-checkbox.checked .ui-checkbox-box {
  background: var(--accent);
  border-color: var(--accent);
}
.ui-checkbox-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
</style>
