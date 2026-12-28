<template>
  <button
    type="button"
    role="switch"
    class="ui-switch-wrap"
    :class="[size, { checked: modelValue, disabled }]"
    :aria-checked="Boolean(modelValue)"
    :disabled="disabled"
    @click="toggle"
  >
    <span class="ui-switch-track">
      <span class="ui-switch-thumb" />
    </span>
    <span v-if="label || $slots.default" class="ui-switch-label">
      <slot>{{ label }}</slot>
    </span>
  </button>
</template>

<script setup>
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  label: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  size: { type: String, default: 'md' },
});

const emit = defineEmits(['update:modelValue', 'change']);

function toggle() {
  if (props.disabled) return;
  const next = !props.modelValue;
  emit('update:modelValue', next);
  emit('change', next);
}
</script>

<style scoped>
.ui-switch-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
  color: var(--text-primary);
  font-size: 13px;
}
.ui-switch-wrap.disabled {
  opacity: 0.52;
  cursor: not-allowed;
}
.ui-switch-track {
  position: relative;
  width: 34px;
  height: 19px;
  border-radius: 999px;
  background: var(--border-strong);
  transition: background 0.18s ease;
  flex: none;
}
.ui-switch-wrap.sm .ui-switch-track {
  width: 28px;
  height: 16px;
}
.ui-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: var(--shadow-xs);
  transition: transform 0.18s var(--ease-out);
}
.ui-switch-wrap.sm .ui-switch-thumb {
  width: 12px;
  height: 12px;
}
.ui-switch-wrap.checked .ui-switch-track {
  background: var(--accent);
}
.ui-switch-wrap.checked .ui-switch-thumb {
  transform: translateX(15px);
}
.ui-switch-wrap.sm.checked .ui-switch-thumb {
  transform: translateX(12px);
}
.ui-switch-label {
  text-align: left;
  line-height: 1.35;
}
</style>
