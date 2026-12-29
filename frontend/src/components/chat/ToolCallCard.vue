<template>
  <div class="tool-line" :class="[statusClass, { open: expanded }]">
    <button class="tool-trigger" type="button" @click="expanded = !expanded">
      <span class="tool-ic">
        <span v-if="status === 'running'" class="orca-spinner sm" />
        <Wrench v-else-if="isOk" :size="12" />
        <Clock v-else-if="status === 'waiting'" :size="12" />
        <AlertCircle v-else :size="12" />
      </span>
      <span class="tool-label">{{ label }}</span>
      <span v-if="digest" class="tool-digest mono">{{ digest }}</span>
      <Check v-if="status !== 'running' && status !== 'waiting' && isOk" :size="12" class="tool-ok-mark" />
      <span v-if="durationText" class="tool-ms mono tabular">{{ durationText }}</span>
      <ChevronRight :size="12" class="tool-caret" :class="{ rotated: expanded }" />
    </button>

    <div v-if="expanded" class="tool-detail">
      <div v-if="hasArgs" class="tool-sec">
        <div class="tool-sec-title">参数</div>
        <pre class="tool-pre mono">{{ formattedArgs }}</pre>
      </div>
      <div v-if="hasResult" class="tool-sec">
        <div class="tool-sec-title">输出</div>
        <pre class="tool-pre mono">{{ formattedResult }}</pre>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { Wrench, Check, AlertCircle, Clock, ChevronRight } from 'lucide-vue-next';
import { toolLabel, toolDigest, fmtElapsed } from '../../utils/format.js';

const props = defineProps({
  name: { type: String, required: true },
  args: { type: [Object, String], default: () => ({}) },
  result: { type: [Object, String, Number, Boolean], default: undefined },
  status: { type: String, default: 'done' },
  ok: { type: Boolean, default: true },
  ms: { type: Number, default: undefined },
  defaultOpen: { type: Boolean, default: false },
});

const expanded = ref(props.defaultOpen);

const label = computed(() => toolLabel(props.name, typeof props.args === 'object' ? props.args : null));
const digest = computed(() => toolDigest(props.name, typeof props.args === 'object' ? props.args : {}));
const isOk = computed(() => props.status === 'done' || props.status === 'approved' || (props.status !== 'failed' && props.status !== 'denied' && props.ok !== false));

const statusClass = computed(() => {
  if (props.status === 'running') return 'is-running';
  if (props.status === 'waiting') return 'is-waiting';
  if (!isOk.value) return 'is-failed';
  return 'is-done';
});

const durationText = computed(() => (props.ms != null ? fmtElapsed(props.ms) : ''));

const hasArgs = computed(() => {
  if (!props.args) return false;
  if (typeof props.args === 'string') return props.args.trim().length > 0;
  return Object.keys(props.args).length > 0;
});

const hasResult = computed(() => props.result !== undefined && props.result !== null && props.result !== '');

const formattedArgs = computed(() => {
  if (typeof props.args === 'string') return props.args;
  try {
    return JSON.stringify(props.args, null, 2);
  } catch {
    return String(props.args);
  }
});

const formattedResult = computed(() => {
  if (typeof props.result === 'string') return props.result.slice(0, 4000);
  try {
    return JSON.stringify(props.result, null, 2).slice(0, 4000);
  } catch {
    return String(props.result);
  }
});
</script>

<style scoped>
.tool-line {
  border-radius: 7px;
  transition: background 0.14s ease;
}
.tool-line.open {
  background: var(--bg-surface);
  border: 1px solid var(--border);
}

.tool-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 6px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-secondary);
  text-align: left;
  transition: background 0.12s ease, color 0.12s ease;
}
.tool-trigger:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.tool-ic {
  display: grid;
  place-items: center;
  flex: none;
  color: var(--text-muted);
}
.is-waiting .tool-ic { color: var(--warning); }
.is-failed .tool-ic { color: var(--danger); }

.tool-label {
  color: var(--text-secondary);
  font-weight: 500;
  flex: none;
}
.is-running .tool-label {
  color: var(--text-primary);
}
.tool-digest {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--text-muted);
}
.tool-ok-mark {
  color: var(--text-muted);
  flex: none;
  opacity: 0.7;
}
.tool-ms {
  font-size: 11px;
  color: var(--text-muted);
  flex: none;
}
.tool-caret {
  color: var(--text-muted);
  opacity: 0.55;
  flex: none;
  transition: transform 0.16s var(--ease-out);
}
.tool-caret.rotated {
  transform: rotate(90deg);
}

.tool-detail {
  padding: 8px 10px 10px;
  border-top: 1px solid var(--border-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tool-sec-title {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 3px;
}
.tool-pre {
  margin: 0;
  padding: 7px 9px;
  border-radius: 6px;
  background: var(--bg-code);
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 220px;
  overflow-y: auto;
}
</style>
