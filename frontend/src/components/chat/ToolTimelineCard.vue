<template>
  <div class="tl-card" :class="{ 'is-live': live }">
    <!-- 卡片头：步骤数、总耗时、展开折叠按钮 -->
    <div v-if="steps.length > 1 || live" class="tl-head">
      <div class="tl-head-left">
        <span v-if="hasRunning" class="orca-spinner sm" />
        <span v-else class="tl-head-dot" :class="{ error: hasFailed }" />
        <span class="tl-head-title">{{ headerTitle }}</span>
        <span v-if="totalElapsedText" class="tl-head-ms mono tabular">{{ totalElapsedText }}</span>
      </div>
      <button
        v-if="hiddenCount > 0"
        type="button"
        class="tl-toggle-btn"
        @click="showAll = !showAll"
      >
        {{ showAll ? '收起早期步骤' : `展开其余 ${hiddenCount} 项` }}
      </button>
    </div>

    <!-- 竖向极简时间线列表 -->
    <div class="tl-list">
      <div
        v-for="(step, idx) in visibleSteps"
        :key="step.id || idx"
        class="tl-item"
        :class="[stepStatusClass(step), { expanded: Boolean(openMap[stepKey(step, idx)]) }]"
      >
        <!-- 左侧时间线竖轨 + 状态点 -->
        <div class="tl-rail" aria-hidden="true">
          <span class="tl-node">
            <span v-if="step.status === 'running'" class="tl-pulse" />
          </span>
          <span v-if="idx < visibleSteps.length - 1" class="tl-line" />
        </div>

        <!-- 右侧内容行 -->
        <div class="tl-body">
          <button
            type="button"
            class="tl-row"
            @click="toggleRow(stepKey(step, idx))"
          >
            <component :is="iconFor(step.name)" :size="13" class="tl-ic" />
            <span class="tl-label">{{ toolLabel(step.name, step.args) }}</span>
            <span v-if="summaryFor(step)" class="tl-summary">{{ summaryFor(step) }}</span>
            <span class="tl-right">
              <span v-if="step.ms != null" class="tl-ms mono tabular">{{ fmtElapsed(step.ms) }}</span>
              <ChevronRight
                :size="12"
                class="tl-caret"
                :class="{ rotated: Boolean(openMap[stepKey(step, idx)]) }"
              />
            </span>
          </button>

          <Transition name="tl-expand">
            <div v-if="openMap[stepKey(step, idx)]" class="tl-detail">
              <div v-if="hasArgs(step)" class="tl-sec">
                <div class="tl-sec-title">参数 / 命令</div>
                <pre class="tl-pre mono">{{ formatVal(step.args) }}</pre>
              </div>
              <div v-if="hasResult(step)" class="tl-sec">
                <div class="tl-sec-title">输出结果</div>
                <pre class="tl-pre mono">{{ formatVal(step.result) }}</pre>
              </div>
            </div>
          </Transition>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed } from 'vue';
import {
  Terminal, Globe, FileText, FolderOpen, Search, Bot, Clock, Wrench, ChevronRight,
} from 'lucide-vue-next';
import { toolLabel, toolHumanSummary, fmtElapsed } from '../../utils/format.js';

const props = defineProps({
  steps: { type: Array, default: () => [] },
  live: { type: Boolean, default: false },
  maxVisible: { type: Number, default: 3 },
});

const showAll = ref(false);
const openMap = reactive({});

const hiddenCount = computed(() => Math.max(0, props.steps.length - props.maxVisible));
const visibleSteps = computed(() => {
  if (showAll.value || props.steps.length <= props.maxVisible) return props.steps;
  return props.steps.slice(-props.maxVisible);
});

const hasRunning = computed(() => props.steps.some((s) => s.status === 'running' || s.status === 'waiting'));
const hasFailed = computed(() => props.steps.some((s) => s.ok === false || s.status === 'failed' || s.status === 'denied'));

const totalElapsedText = computed(() => {
  const total = props.steps.reduce((acc, s) => acc + (Number(s.ms) || 0), 0);
  return total > 0 ? fmtElapsed(total) : '';
});

const headerTitle = computed(() => {
  if (hasRunning.value) return `正在执行 · ${props.steps.length} 项步骤`;
  return `执行过程 · ${props.steps.length} 项`;
});

function stepKey(step, idx) {
  return step.id || `${step.name || 'tool'}-${idx}`;
}

function toggleRow(key) {
  openMap[key] = !openMap[key];
}

function stepStatusClass(step) {
  if (step.status === 'running') return 'is-running';
  if (step.status === 'waiting') return 'is-waiting';
  if (step.ok === false || step.status === 'failed' || step.status === 'denied') return 'is-failed';
  return 'is-done';
}

function iconFor(name) {
  const n = String(name || '');
  if (['run', 'shell', 'run_command'].includes(n)) return Terminal;
  if (['web_fetch', 'web_search', 'browser', 'builtin_browser', 'browser_open'].includes(n) || n.startsWith('mcp_browse_')) return Globe;
  if (['list_dir', 'glob', 'manage_project'].includes(n)) return FolderOpen;
  if (['read_file', 'write_file', 'edit_file', 'copy_file'].includes(n)) return FileText;
  if (['grep', 'search_files', 'memory_search'].includes(n)) return Search;
  if (['spawn_task', 'spawn_subagent', 'read_task', 'wait_tasks', 'review_task', 'cancel_task', 'list_tasks'].includes(n)) return Bot;
  if (['manage_schedule', 'schedule_task'].includes(n)) return Clock;
  return Wrench;
}

function summaryFor(step) {
  const args = typeof step.args === 'object' && step.args ? step.args : {};
  return toolHumanSummary(step.name, args);
}

function hasArgs(step) {
  if (!step.args) return false;
  if (typeof step.args === 'string') return step.args.trim().length > 0;
  return Object.keys(step.args).length > 0;
}

function hasResult(step) {
  return step.result !== undefined && step.result !== null && step.result !== '';
}

function formatVal(val) {
  if (typeof val === 'string') return val.slice(0, 4000);
  try {
    return JSON.stringify(val, null, 2).slice(0, 4000);
  } catch {
    return String(val);
  }
}
</script>

<style scoped>
.tl-card {
  margin: 6px 0 14px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tl-card.is-live {
  border-color: var(--border-strong);
}

.tl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 7px;
  border-bottom: 1px solid var(--border-soft);
}
.tl-head-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.tl-head-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success, #22c55e);
  flex: none;
}
.tl-head-dot.error {
  background: var(--danger, #ef4444);
}
.tl-head-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-secondary);
}
.tl-head-ms {
  font-size: 11px;
  color: var(--text-muted);
}
.tl-toggle-btn {
  font-size: 11.5px;
  color: var(--accent);
  padding: 2px 7px;
  border-radius: 6px;
  transition: background 0.14s ease;
}
.tl-toggle-btn:hover {
  background: var(--accent-soft);
}

.tl-list {
  display: flex;
  flex-direction: column;
}
.tl-item {
  display: flex;
  align-items: stretch;
  gap: 10px;
}

/* 左侧极细时间线轨道 */
.tl-rail {
  width: 12px;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: 9px;
}
.tl-node {
  position: relative;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--success, #22c55e);
  opacity: 0.85;
  flex: none;
}
.is-running .tl-node {
  background: var(--working, #f59e0b);
  opacity: 1;
}
.is-waiting .tl-node {
  background: var(--warning, #f59e0b);
}
.is-failed .tl-node {
  background: var(--danger, #ef4444);
  opacity: 1;
}
.tl-pulse {
  position: absolute;
  inset: -3px;
  border-radius: 50%;
  border: 1.5px solid var(--working, #f59e0b);
  animation: tlPing 1.3s cubic-bezier(0, 0, 0.2, 1) infinite;
}
@keyframes tlPing {
  75%, 100% { transform: scale(1.9); opacity: 0; }
}
.tl-line {
  width: 1px;
  flex: 1;
  min-height: 12px;
  margin-top: 4px;
  background: var(--border);
}

.tl-body {
  flex: 1;
  min-width: 0;
  padding-bottom: 4px;
}
.tl-item:last-child .tl-body {
  padding-bottom: 0;
}

.tl-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 7px;
  border-radius: 7px;
  font-size: 12.5px;
  color: var(--text-secondary);
  text-align: left;
  transition: background 0.12s ease, color 0.12s ease;
}
.tl-row:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.tl-ic {
  flex: none;
  color: var(--text-muted);
}
.is-failed .tl-ic {
  color: var(--danger, #ef4444);
}
.tl-label {
  flex: none;
  font-weight: 500;
  color: var(--text-primary);
}
.tl-summary {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-muted);
}
.tl-right {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.tl-ms {
  font-size: 11px;
  color: var(--text-muted);
}
.tl-caret {
  color: var(--text-muted);
  opacity: 0.55;
  transition: transform 0.16s var(--ease-out);
}
.tl-caret.rotated {
  transform: rotate(90deg);
}

.tl-detail {
  margin: 4px 0 4px 4px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--bg-code);
  border: 1px solid var(--border-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tl-sec-title {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 3px;
}
.tl-pre {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 220px;
  overflow-y: auto;
}

.tl-expand-enter-active,
.tl-expand-leave-active {
  transition: opacity 0.16s ease, transform 0.16s ease;
}
.tl-expand-enter-from,
.tl-expand-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}
</style>
