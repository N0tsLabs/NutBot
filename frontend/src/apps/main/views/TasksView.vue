<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>后台任务与归档</h2>
        <p class="muted small">集中管理、批量归档或清理助理派发给各设备与 CLI Agent 的后台任务会话（日常查看可直接在工作台右侧实况操作）</p>
      </div>
      <div class="page-actions">
        <button class="btn primary sm" type="button" @click="newTask = true">
          <Plus :size="14" /> 新建任务
        </button>
        <button class="btn ghost sm" type="button" @click="loadAll">
          <RefreshCw :size="14" /> 刷新
        </button>
      </div>
    </header>

    <SlideDrawer v-model="newTask" title="新建后台任务">
      <form class="task-fields" @submit.prevent="createTask">
        <label class="field">
          <span class="small muted">任务名称</span>
          <input class="input" v-model.trim="task.title" required maxlength="40" placeholder="例如：优化登录页样式" />
        </label>
        <label class="field">
          <span class="small muted">任务目标</span>
          <textarea class="input" v-model.trim="task.objective" required rows="4" placeholder="描述希望后台执行器完成的目标" />
        </label>
        <label class="field">
          <span class="small muted">验收标准（可选）</span>
          <textarea class="input" v-model.trim="task.acceptance" rows="2" />
        </label>
        <label class="field">
          <span class="small muted">工作目录（可选）</span>
          <div class="workdir-picker">
            <input
              class="input mono workdir-input"
              v-model.trim="task.workdir"
              placeholder="点击选择文件夹，留空将在工作区新建"
              @click="!task.workdir && isDesktop && pickWorkdir()"
            />
            <button v-if="task.workdir" class="btn ghost sm" type="button" title="清空" @click="task.workdir = ''">
              <X :size="13" />
            </button>
            <button v-if="isDesktop" class="btn sm" type="button" @click="pickWorkdir">
              <FolderOpen :size="14" /> 选择目录
            </button>
          </div>
        </label>
        <label class="field">
          <span class="small muted">指派员工</span>
          <UiSelect
            v-model="task.employee"
            :options="[
              { value: '', label: '自动分配' },
              ...(store.chat.sessions.employees || []).map((emp) => ({ value: emp.id, label: emp.name })),
            ]"
          />
        </label>
        <label class="field">
          <span class="small muted">执行引擎</span>
          <UiSelect
            v-model="task.worker"
            :options="[
              { value: '', label: '跟随员工或默认配置' },
              ...workers.map((w) => ({ value: w.id, label: w.name, disabled: !w.available })),
            ]"
          />
        </label>
        <label class="field">
          <span class="small muted">最大轮次</span>
          <input v-model.number="task.maxRounds" class="input" type="number" min="1" max="100" />
        </label>
        <button class="btn primary" :disabled="creating" type="submit">创建并启动</button>
      </form>
    </SlideDrawer>

    <div class="bulk-bar">
      <UiSwitch v-model="archived" size="sm" label="查看已归档" @change="selected = []" />
      <button class="btn ghost sm" type="button" @click="selected = selected.length === tasks.length ? [] : tasks.map(t => t.id)">
        全选 / 取消
      </button>
      <button class="btn ghost sm" type="button" :disabled="!selected.length" @click="bulk(archived ? 'unarchive' : 'archive')">
        {{ archived ? '还原' : '归档' }}所选 ({{ selected.length }})
      </button>
      <button v-if="archived" class="btn danger sm" type="button" :disabled="!selected.length" @click="bulk('delete')">
        永久删除
      </button>
    </div>

    <div class="cards-grid">
      <div v-if="!tasks.length" class="empty-card card muted">
        {{ archived ? '暂无已归档任务。' : '暂无后台任务。直接在工作台里给助理布置复杂工作或 @ 指定 Agent，它会自动派发执行。' }}
      </div>
      <div
        v-for="t in tasks"
        :key="t.id"
        class="task-card card"
        tabindex="0"
        @keydown.enter.self="$emit('open-task', t.id)"
        @click="$emit('open-task', t.id)"
      >
        <div class="task-card-top">
          <UiCheckbox v-model="selected" :value="t.id" @click.stop />
          <span v-if="['running', 'waiting'].includes(t.status)" class="orca-spinner sm" />
          <span v-else class="status-dot" :class="t.status || 'idle'" />
          <strong>{{ t.title || '未命名任务' }}</strong>
          <span class="badge">{{ sessionStatusLabel(t.status) }}</span>
        </div>
        <p v-if="t.objective" class="muted small task-obj">{{ t.objective }}</p>
        <div class="task-card-meta">
          <span class="engine-chip">
            <AgentIcon :name="t.worker || t.workerLabel || 'builtin'" :size="13" />
            <span>{{ t.workerLabel || t.worker || '内置执行器' }}</span>
          </span>
          <span v-if="t.device" class="badge">{{ t.device }}</span>
          <span class="faint small tabular" style="margin-left:auto;">{{ fmtTime(t.updatedAt || t.createdAt) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { RefreshCw, Plus, FolderOpen, X } from 'lucide-vue-next';
import SlideDrawer from '../../../components/SlideDrawer.vue';
import AgentIcon from '../../../components/AgentIcon.vue';
import UiSelect from '../../../components/ui/UiSelect.vue';
import UiSwitch from '../../../components/ui/UiSwitch.vue';
import UiCheckbox from '../../../components/ui/UiCheckbox.vue';
import { store, refreshSessions, refreshLive } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { desktop, isDesktop } from '../../../services/desktop.js';
import { toast } from '../../../composables/useToast.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import { sessionStatusLabel, fmtTime } from '../../../utils/format.js';

const emit = defineEmits(['open-task']);
const selected = ref([]);
const archived = ref(false);
const newTask = ref(false);
const creating = ref(false);
const workers = ref([]);
const emptyTask = () => ({ title: '', objective: '', workdir: '', acceptance: '', employee: '', worker: '', maxRounds: 5 });
const task = ref(emptyTask());

const tasks = computed(() =>
  (store.chat.sessions.tasks || []).filter((t) => (!t.parentId || t.parentId === 'main') && Boolean(t.archived) === archived.value)
);

async function pickWorkdir() {
  if (!desktop?.selectFolder) return;
  try {
    const dir = await desktop.selectFolder();
    if (dir) task.value.workdir = dir;
  } catch (err) {
    toast(err.message || '打开目录选择器失败', true);
  }
}

async function createTask() {
  if (creating.value || !task.value.title || !task.value.objective) return;
  creating.value = true;
  try {
    const { session } = await api('/api/sessions', {
      method: 'POST',
      body: { ...task.value, autoApprove: store.chat.approvalMode === 'auto' },
    });
    newTask.value = false;
    task.value = emptyTask();
    archived.value = false;
    selected.value = [];
    await refreshSessions();
    emit('open-task', session.id);
  } catch (err) {
    toast(err.message, true);
  } finally {
    creating.value = false;
  }
}

async function bulk(action) {
  const ids = tasks.value.filter((t) => selected.value.includes(t.id)).map((t) => t.id);
  if (!ids.length) return;
  if (action !== 'unarchive' && !await confirmDialog(action === 'delete' ? '永久删除所选任务及其会话？' : '停止并归档所选任务？', { danger: true })) return;
  try {
    await api('/api/sessions/bulk', { method: 'POST', body: { action, ids } });
    selected.value = [];
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function loadAll() {
  await Promise.all([refreshSessions(), refreshLive()]);
  const w = await api('/api/workers').catch(() => ({ workers: [] }));
  workers.value = w.workers || [];
}

onMounted(() => void loadAll());
</script>

<style scoped>
.task-fields { display: grid; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.workdir-picker { display: flex; align-items: center; gap: 6px; }
.workdir-input { flex: 1; min-width: 0; }
.page-view { flex: 1; overflow-y: auto; padding: 22px 28px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.page-actions { display: flex; gap: 8px; }
.bulk-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 12px; }
.empty-card { grid-column: 1 / -1; padding: 40px; text-align: center; }
.task-card { padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; cursor: pointer; transition: border-color 0.14s ease, background 0.14s ease; }
.task-card:hover { border-color: var(--border-strong); background: var(--bg-elevated); }
.task-card-top { display: flex; align-items: center; gap: 8px; }
.task-card-top strong { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.task-obj { margin: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.task-card-meta { display: flex; align-items: center; gap: 8px; margin-top: auto; padding-top: 4px; }
.engine-chip { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--text-secondary); padding: 2px 7px; border-radius: 5px; background: var(--bg-muted); border: 1px solid var(--border-soft); }
</style>
