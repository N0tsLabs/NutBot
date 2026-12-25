<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>任务与执行</h2>
        <p class="muted small">助理拆出并外包给本机、远端设备或外部执行引擎（Codex / OpenCode 等）的后台任务与流程</p>
      </div>
      <div class="page-actions">
        <button class="btn ghost sm" type="button" @click="loadAll">
          <RefreshCw :size="14" /> 刷新
        </button>
      </div>
    </header>

    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: tab === 'tasks' }" @click="tab = 'tasks'">
        后台任务 ({{ tasks.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'flows' }" @click="tab = 'flows'">
        流程模板 ({{ defs.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'runs' }" @click="tab = 'runs'">
        流程运行 ({{ runs.length }})
      </button>
    </div>

    <div v-if="tab === 'tasks'" class="cards-grid">
      <div v-if="!tasks.length" class="empty-card card muted">
        暂无后台任务。当你在对话里给助理布置复杂工作时，它会自动拆出后台任务。
      </div>
      <div
        v-for="t in tasks"
        :key="t.id"
        class="task-card card"
        @click="$emit('open-task', t.id)"
      >
        <div class="task-card-top">
          <span class="status-dot" :class="t.status || 'idle'" />
          <strong>{{ t.title || '未命名任务' }}</strong>
          <span class="badge" :class="t.status === 'running' ? 'accent' : ''">
            {{ sessionStatusLabel(t.status) }}
          </span>
        </div>
        <p v-if="t.objective" class="muted small task-obj">{{ t.objective }}</p>
        <div class="task-card-meta">
          <span class="badge accent mono">{{ t.workerLabel || t.worker || '内置执行器' }}</span>
          <span v-if="t.device" class="badge">{{ t.device }}</span>
          <span class="faint small" style="margin-left:auto;">{{ fmtTime(t.updatedAt || t.createdAt) }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'flows'" class="cards-grid">
      <div v-if="!defs.length" class="empty-card card muted">暂无流程模板</div>
      <div v-for="f in defs" :key="f.id" class="task-card card">
        <div class="task-card-top">
          <strong>{{ f.name || f.id }}</strong>
          <button class="btn primary sm" type="button" @click="runFlow(f.id)">
            <Play :size="12" /> 运行
          </button>
        </div>
        <p v-if="f.description" class="muted small">{{ f.description }}</p>
      </div>
    </div>

    <div v-else class="cards-grid">
      <div v-if="!runs.length" class="empty-card card muted">暂无流程运行记录</div>
      <div v-for="r in runs" :key="r.id" class="task-card card">
        <div class="task-card-top">
          <strong>{{ r.flowName || r.flowId || r.id }}</strong>
          <span class="badge">{{ r.status }}</span>
        </div>
        <div class="faint small">{{ fmtTime(r.startedAt || r.createdAt) }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { RefreshCw, Play } from 'lucide-vue-next';
import { store, refreshSessions, refreshLive } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { sessionStatusLabel, fmtTime } from '../../../utils/format.js';

defineEmits(['open-task']);

const tab = ref('tasks');
const defs = ref([]);
const runs = ref([]);
const tasks = computed(() =>
  (store.chat.sessions.tasks || []).filter((t) => !t.parentId)
);

async function loadAll() {
  await Promise.all([refreshSessions(), refreshLive()]);
  const [d, r] = await Promise.all([
    api('/api/flows').catch(() => ({ flows: [] })),
    api('/api/flow-runs').catch(() => ({ runs: [] })),
  ]);
  defs.value = d.flows || [];
  runs.value = r.runs || [];
}

async function runFlow(id) {
  try {
    await api(`/api/flows/${encodeURIComponent(id)}/run`, { method: 'POST', body: {} });
    toast('流程已启动');
    tab.value = 'runs';
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => void loadAll());
</script>

<style scoped>
.page-view {
  flex: 1;
  overflow-y: auto;
  padding: 22px 28px;
}
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
}
.page-head h2 {
  margin: 0;
  font-size: 19px;
}
.page-head p {
  margin: 4px 0 0;
}
.tabs {
  display: flex;
  gap: 6px;
  border-bottom: 1px solid var(--border-soft);
  padding-bottom: 10px;
  margin-bottom: 16px;
}
.tab-btn {
  padding: 6px 13px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--text-secondary);
}
.tab-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}
.cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 12px;
}
.empty-card {
  grid-column: 1 / -1;
  padding: 40px;
  text-align: center;
}
.task-card {
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.12s ease;
}
.task-card:hover {
  border-color: var(--accent-border);
  transform: translateY(-1px);
}
.task-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.task-card-top strong {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.task-obj {
  margin: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.task-card-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: auto;
  padding-top: 4px;
}
</style>
