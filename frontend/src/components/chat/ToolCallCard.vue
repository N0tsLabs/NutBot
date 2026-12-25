<template>
  <div class="tool-card" :class="[statusClass, { open: expanded }]">
    <button class="tool-head" type="button" @click="expanded = !expanded">
      <span class="tool-status-icon">
        <Loader2 v-if="status === 'running'" :size="14" class="spin" />
        <CheckCircle2 v-else-if="isOk" :size="14" />
        <Clock v-else-if="status === 'waiting'" :size="14" />
        <XCircle v-else :size="14" />
      </span>
      <span class="tool-name">{{ label }}</span>
      <span v-if="digest" class="tool-digest mono">{{ digest }}</span>
      <span v-if="durationText" class="tool-ms mono">{{ durationText }}</span>
      <span class="tool-state-badge">{{ stateText }}</span>
      <ChevronRight :size="14" class="tool-caret" :class="{ rotated: expanded }" />
    </button>

    <div v-if="expanded" class="tool-body">
      <div v-if="hasArgs" class="tool-section">
        <div class="tool-section-label">参数输入</div>
        <pre class="tool-pre mono">{{ formattedArgs }}</pre>
      </div>
      <div v-if="hasResult" class="tool-section">
        <div class="tool-section-label">执行输出</div>
        <pre class="tool-pre mono">{{ formattedResult }}</pre>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { Loader2, CheckCircle2, XCircle, Clock, ChevronRight } from 'lucide-vue-next';
import { toolLabel, toolDigest, fmtElapsed } from '../../utils/format.js';

const props = defineProps({
  name: { type: String, required: true },
  args: { type: [Object, String], default: () => ({}) },
  result: { type: [Object, String, Number, Boolean], default: undefined },
  status: { type: String, default: 'done' }, // running | done | failed | waiting | approved | denied
  ok: { type: Boolean, default: true },
  ms: { type: Number, default: undefined },
  defaultOpen: { type: Boolean, default: false },
});

const expanded = ref(props.defaultOpen);

const label = computed(() => toolLabel(props.name));
const digest = computed(() => toolDigest(props.name, typeof props.args === 'object' ? props.args : {}));
const isOk = computed(() => props.status === 'done' || props.status === 'approved' || (props.status !== 'failed' && props.status !== 'denied' && props.ok !== false));

const statusClass = computed(() => {
  if (props.status === 'running') return 'is-running';
  if (props.status === 'waiting') return 'is-waiting';
  if (!isOk.value) return 'is-failed';
  return 'is-done';
});

const stateText = computed(() => {
  if (props.status === 'running') return '执行中';
  if (props.status === 'waiting') return '待确认';
  if (props.status === 'approved') return '已允许';
  if (props.status === 'denied') return '已拒绝';
  return isOk.value ? '完成' : '失败';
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
.tool-card {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-surface);
  overflow: hidden;
  transition: border-color 0.15s ease;
}
.tool-card.is-running {
  border-color: var(--accent-border);
}
.tool-card.is-failed {
  border-color: rgba(220, 38, 38, 0.32);
}
.tool-head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 11px;
  font-size: 12.5px;
  text-align: left;
  transition: background 0.15s ease;
}
.tool-head:hover {
  background: var(--bg-hover);
}
.tool-status-icon {
  display: grid;
  place-items: center;
  flex: none;
}
.is-running .tool-status-icon { color: var(--accent); }
.is-done .tool-status-icon { color: var(--success); }
.is-waiting .tool-status-icon { color: var(--warning); }
.is-failed .tool-status-icon { color: var(--danger); }

.spin {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
.tool-name {
  font-weight: 600;
  color: var(--text-primary);
  flex: none;
}
.tool-digest {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--text-secondary);
}
.tool-ms {
  font-size: 11px;
  color: var(--text-muted);
  flex: none;
}
.tool-state-badge {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: var(--radius-full);
  background: var(--bg-muted);
  color: var(--text-secondary);
  flex: none;
}
.is-running .tool-state-badge {
  background: var(--accent-soft);
  color: var(--accent);
}
.is-failed .tool-state-badge {
  background: var(--danger-soft);
  color: var(--danger);
}
.tool-caret {
  color: var(--text-muted);
  transition: transform 0.18s var(--ease-out);
  flex: none;
}
.tool-caret.rotated {
  transform: rotate(90deg);
}
.tool-body {
  border-top: 1px solid var(--border-soft);
  padding: 10px 12px;
  background: var(--bg-code);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tool-section-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 4px;
}
.tool-pre {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 220px;
  overflow-y: auto;
}
</style>
