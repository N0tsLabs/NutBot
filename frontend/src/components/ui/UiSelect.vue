<template>
  <div ref="rootRef" class="ui-select" :class="[size, { open, disabled }]">
    <button
      ref="triggerRef"
      type="button"
      class="ui-select-trigger"
      :disabled="disabled"
      :aria-expanded="open"
      @click="toggle"
      @keydown.esc="open = false"
    >
      <span class="ui-select-value" :class="{ placeholder: !selectedOption }">
        {{ selectedOption ? selectedOption.label : placeholder }}
      </span>
      <ChevronDown :size="14" class="ui-select-arrow" />
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="menuRef"
        class="ui-select-menu"
        :style="menuStyle"
        @keydown.esc="open = false"
      >
        <div v-if="searchable && normalizedOptions.length > 6" class="ui-select-search">
          <input
            ref="searchRef"
            v-model="query"
            class="ui-select-search-input"
            placeholder="搜索选项…"
            @click.stop
          />
        </div>
        <div class="ui-select-list">
          <button
            v-for="opt in filteredOptions"
            :key="String(opt.value)"
            type="button"
            class="ui-select-option"
            :class="{ selected: isSelected(opt.value), disabled: opt.disabled }"
            :disabled="opt.disabled"
            @click="select(opt)"
          >
            <span class="ui-select-opt-main">
              <span class="ui-select-opt-label">{{ opt.label }}</span>
              <span v-if="opt.meta" class="ui-select-opt-meta">{{ opt.meta }}</span>
            </span>
            <Check v-if="isSelected(opt.value)" :size="13" class="ui-select-check" />
          </button>
          <div v-if="!filteredOptions.length" class="ui-select-empty">无匹配选项</div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue';
import { ChevronDown, Check } from 'lucide-vue-next';

const props = defineProps({
  modelValue: { type: [String, Number, Boolean, null], default: '' },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '请选择' },
  disabled: { type: Boolean, default: false },
  size: { type: String, default: 'md' },
  searchable: { type: Boolean, default: false },
  menuMinWidth: { type: Number, default: 0 },
  align: { type: String, default: 'left' },
});

const emit = defineEmits(['update:modelValue', 'change']);

const rootRef = ref(null);
const triggerRef = ref(null);
const menuRef = ref(null);
const searchRef = ref(null);
const open = ref(false);
const query = ref('');
const menuStyle = ref({});

const normalizedOptions = computed(() =>
  (props.options || []).map((item) => {
    if (item && typeof item === 'object') {
      return {
        value: item.value,
        label: String(item.label ?? item.value ?? ''),
        meta: item.meta ? String(item.meta) : '',
        disabled: Boolean(item.disabled),
      };
    }
    return { value: item, label: String(item ?? ''), meta: '', disabled: false };
  })
);

const filteredOptions = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return normalizedOptions.value;
  return normalizedOptions.value.filter(
    (o) => o.label.toLowerCase().includes(q) || (o.meta && o.meta.toLowerCase().includes(q))
  );
});

const selectedOption = computed(() =>
  normalizedOptions.value.find((o) => isSelected(o.value)) || null
);

function isSelected(val) {
  return props.modelValue === val;
}

function updatePosition() {
  const el = triggerRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const openAbove = spaceBelow < 240 && rect.top > spaceBelow;
  const targetWidth = Math.min(window.innerWidth - 16, Math.max(rect.width, props.menuMinWidth || 140));
  let left = props.align === 'right' ? rect.right - targetWidth : rect.left;
  left = Math.max(8, Math.min(left, window.innerWidth - targetWidth - 8));
  menuStyle.value = {
    position: 'fixed',
    left: `${left}px`,
    width: `${targetWidth}px`,
    zIndex: 3000,
    ...(openAbove
      ? { bottom: `${window.innerHeight - rect.top + 4}px` }
      : { top: `${rect.bottom + 4}px` }),
  };
}

async function toggle() {
  if (props.disabled) return;
  open.value = !open.value;
  if (open.value) {
    query.value = '';
    updatePosition();
    await nextTick();
    searchRef.value?.focus();
  }
}

function select(opt) {
  if (opt.disabled) return;
  emit('update:modelValue', opt.value);
  emit('change', opt.value);
  open.value = false;
}

function onDocClick(event) {
  if (!open.value) return;
  const t = event.target;
  if (rootRef.value?.contains(t) || menuRef.value?.contains(t)) return;
  open.value = false;
}

onMounted(() => {
  document.addEventListener('mousedown', onDocClick);
  window.addEventListener('resize', updatePosition);
  window.addEventListener('scroll', updatePosition, true);
});

onUnmounted(() => {
  document.removeEventListener('mousedown', onDocClick);
  window.removeEventListener('resize', updatePosition);
  window.removeEventListener('scroll', updatePosition, true);
});
</script>

<style scoped>
.ui-select {
  position: relative;
  display: inline-block;
  width: 100%;
  min-width: 0;
}
.ui-select-trigger {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-primary);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.ui-select.sm .ui-select-trigger {
  height: 29px;
  padding: 0 8px;
  font-size: 12px;
}
.ui-select-trigger:hover:not(:disabled) {
  border-color: var(--border-strong);
}
.ui-select.open .ui-select-trigger,
.ui-select-trigger:focus-visible {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft);
}
.ui-select-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.ui-select-value.placeholder {
  color: var(--text-muted);
}
.ui-select-arrow {
  flex: none;
  color: var(--text-muted);
  transition: transform 0.16s ease;
}
.ui-select.open .ui-select-arrow {
  transform: rotate(180deg);
  color: var(--accent);
}
</style>

<style>
.ui-select-menu {
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-md);
  padding: 4px;
  max-height: 260px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ui-select-search {
  padding: 2px 2px 4px;
  border-bottom: 1px solid var(--border-soft);
}
.ui-select-search-input {
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--border);
  background: var(--bg-muted);
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}
.ui-select-search-input:focus {
  border-color: var(--accent);
}
.ui-select-list {
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ui-select-option {
  width: 100%;
  padding: 6px 8px;
  border-radius: var(--radius-xs);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  color: var(--text-primary);
  text-align: left;
  transition: background 0.12s ease;
}
.ui-select-option:hover:not(:disabled) {
  background: var(--bg-hover);
}
.ui-select-option.selected {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 500;
}
.ui-select-opt-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.ui-select-opt-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ui-select-opt-meta {
  flex: none;
  font-size: 11px;
  color: var(--text-muted);
  background: var(--bg-muted);
  padding: 1px 6px;
  border-radius: 999px;
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ui-select-check {
  flex: none;
}
.ui-select-empty {
  padding: 10px;
  text-align: center;
  font-size: 12px;
  color: var(--text-muted);
}
</style>
