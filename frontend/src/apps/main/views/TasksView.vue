<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>任务与执行</h2>
        <p class="muted small">助理拆出并外包给本机、远端设备或外部执行引擎（Codex / OpenCode 等）的后台任务与流程</p>
      </div>
      <div class="page-actions">
        <button v-if="tab === 'tasks'" class="btn primary sm" @click="newTask = true">新建任务</button>
        <button v-if="tab === 'flows'" class="btn primary sm" type="button" @click="openCreateFlow">
          <Plus :size="14" /> 新建流程
        </button>
        <button v-if="tab === 'tasks'" class="btn ghost sm" type="button" @click="syncOpenCode">
          同步 OpenCode
        </button>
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

    <SlideDrawer v-model="newTask" title="新建后台任务">
      <form class="task-fields" @submit.prevent="createTask">
        <label>任务名称<input class="input" v-model.trim="task.title" required maxlength="40" /></label>
        <label>任务目标<textarea class="input" v-model.trim="task.objective" required rows="4" /></label>
        <label>验收标准<textarea class="input" v-model.trim="task.acceptance" rows="2" /></label>
        <label>工作目录<input class="input" v-model.trim="task.workdir" placeholder="留空将在工作区新建文件夹" /></label>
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
          <span class="small muted">执行器</span>
          <UiSelect
            v-model="task.worker"
            :options="[
              { value: '', label: '跟随员工配置' },
              ...workers.map((w) => ({ value: w.id, label: w.name, disabled: !w.available })),
            ]"
          />
        </label>
        <label>最大轮次<input v-model.number="task.maxRounds" class="input" type="number" min="1" max="100" /></label>
        <button class="btn primary" :disabled="creating" type="submit">创建并启动</button>
      </form>
    </SlideDrawer>
    <div v-if="tab === 'tasks'" class="page-actions">
      <UiSwitch v-model="archived" size="sm" label="查看已归档" @change="selected = []" />
      <button class="btn ghost sm" @click="selected = selected.length === tasks.length ? [] : tasks.map(t => t.id)">全选 / 取消</button>
      <button class="btn ghost sm" :disabled="!selected.length" @click="bulk(archived ? 'unarchive' : 'archive')">{{ archived ? '还原' : '归档' }}所选 ({{ selected.length }})</button>
      <button v-if="archived" class="btn danger sm" :disabled="!selected.length" @click="bulk('delete')">永久删除</button>
    </div>
    <div v-if="tab === 'tasks'" class="cards-grid">
      <div v-if="!tasks.length" class="empty-card card muted">
        暂无后台任务。当你在对话里给助理布置复杂工作时，它会自动拆出后台任务。
      </div>
      <div
        v-for="t in tasks"
        :key="t.id"
        class="task-card card" tabindex="0" @keydown.enter.self="$emit('open-task', t.id)"
        @click="$emit('open-task', t.id)"
      >
        <div class="task-card-top">
          <UiCheckbox v-model="selected" :value="t.id" />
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
      <div v-if="!defs.length" class="empty-card card muted">暂无流程模板，点击右上角「新建流程」创建。</div>
      <div v-for="f in defs" :key="f.id" class="task-card card">
        <div class="task-card-top">
          <strong>{{ f.name || f.id }}</strong>
          <div style="display:flex; gap:6px; margin-left:auto;">
            <button class="btn primary sm" type="button" @click="runFlow(f.id)">
              <Play :size="12" /> 运行
            </button>
            <button class="btn ghost sm" type="button" @click="openEditFlow(f)">编辑</button>
            <button class="btn ghost sm danger-text" type="button" @click="deleteFlow(f.id)">删除</button>
          </div>
        </div>
        <p v-if="f.description" class="muted small">{{ f.description }}</p>
        <div class="faint small">步骤数：{{ (f.steps || []).length }}</div>
      </div>
    </div>

    <div v-else class="cards-grid">
      <div v-if="!runs.length" class="empty-card card muted">暂无流程运行记录</div>
      <div v-for="r in runs" :key="r.id" class="task-card card">
        <div class="task-card-top">
          <strong>{{ r.flowName || r.flowId || r.id }}</strong>
          <span class="badge">{{ r.status }} · {{ r.percent ?? 0 }}%</span>
        </div>
        <div class="faint small">{{ fmtTime(r.startedAt || r.createdAt) }}</div>
        <div v-if="r.steps?.length" class="steps-mini">
          <div v-for="st in r.steps" :key="st.id" class="step-mini-row">
            <span class="status-dot" :class="st.status === 'done' ? 'online' : st.status === 'in_progress' ? 'waiting' : ''" />
            <span class="small" style="flex:1;">{{ st.title }}</span>
            <span class="faint small">{{ st.status }}</span>
          </div>
        </div>
        <div style="display:flex; gap:6px; justify-content:flex-end; margin-top:4px; flex-wrap:wrap;">
          <button
            v-if="r.status === 'running' && currentStepIsManual(r)"
            class="btn primary sm"
            type="button"
            @click="completeManualStep(r.id)"
          >
            完成当前人工步
          </button>
          <button
            v-if="['failed', 'cancelled', 'interrupted'].includes(r.status)"
            class="btn ghost sm"
            type="button"
            @click="retryRun(r.id)"
          >
            重跑当前步
          </button>
          <button
            v-if="['running', 'awaiting_task'].includes(r.status)"
            class="btn ghost sm danger-text"
            type="button"
            @click="cancelRun(r.id)"
          >
            取消
          </button>
        </div>
      </div>
    </div>

    <!-- 新建/编辑流程弹窗 -->
    <div v-if="flowModalOpen" class="modal-backdrop" @click.self="flowModalOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>{{ flowForm.editing ? `编辑流程：${flowForm.name}` : '新建流程模板' }}</h3>
          <button class="btn ghost sm" type="button" @click="flowModalOpen = false">关闭</button>
        </div>
        <div class="modal-body">
          <div class="assign-grid">
            <label class="field">
              <span class="small muted">流程 ID（英文/数字）</span>
              <input v-model="flowForm.id" class="input mono" :disabled="flowForm.editing" placeholder="project-dev" />
            </label>
            <label class="field">
              <span class="small muted">流程名称</span>
              <input v-model="flowForm.name" class="input" placeholder="项目标准开发流" />
            </label>
          </div>
          <label class="field">
            <span class="small muted">描述（可选）</span>
            <input v-model="flowForm.description" class="input" placeholder="说明流程适用场景" />
          </label>
          <div class="steps-editor">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="small" style="font-weight:600;">流程步骤 ({{ flowForm.steps.length }})</span>
              <button class="btn ghost sm" type="button" @click="addFlowStep">+ 加一步</button>
            </div>
            <div v-for="(st, idx) in flowForm.steps" :key="idx" class="step-edit-card">
              <div style="display:flex; gap:6px; align-items:center;">
                <input v-model="st.title" class="input" placeholder="步骤标题" style="flex:1;" />
                <UiSelect
                  v-model="st.kind"
                  size="sm"
                  style="width:110px;"
                  :options="[
                    { value: 'task', label: '任务会话' },
                    { value: 'agent', label: '助理回合' },
                    { value: 'manual', label: '人工确认' },
                  ]"
                />
                <UiSelect
                  v-if="st.kind === 'task'"
                  v-model="st.worker"
                  size="sm"
                  style="width:130px;"
                  :options="[
                    { value: '', label: '默认引擎' },
                    ...workers.map((w) => ({ value: w.id, label: w.name })),
                  ]"
                />
                <button class="btn ghost sm danger-text" type="button" @click="flowForm.steps.splice(idx, 1)">删</button>
              </div>
              <input v-model="st.instructions" class="input" placeholder="该步骤执行说明 / 提示词" />
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn ghost sm" type="button" @click="flowModalOpen = false">取消</button>
          <button class="btn primary sm" type="button" @click="saveFlow">保存流程</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import SlideDrawer from '../../../components/SlideDrawer.vue';
import { ref, computed, onMounted } from 'vue';
import { RefreshCw, Play, Plus } from 'lucide-vue-next';
import { store, refreshSessions, refreshLive } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import { sessionStatusLabel, fmtTime } from '../../../utils/format.js';
import UiSelect from '../../../components/ui/UiSelect.vue';
import UiSwitch from '../../../components/ui/UiSwitch.vue';
import UiCheckbox from '../../../components/ui/UiCheckbox.vue';

const emit = defineEmits(['open-task']);
const selected = ref([]);
const archived = ref(false);
const newTask = ref(false);
const creating = ref(false);
const emptyTask = () => ({ title: '', objective: '', workdir: '', acceptance: '', employee: '', worker: '', maxRounds: 5 });
const task = ref(emptyTask());
async function createTask() {
  if (creating.value || !task.value.title || !task.value.objective) return;
  creating.value = true;
  try {
    const { session } = await api('/api/sessions', { method: 'POST', body: {
      ...task.value, autoApprove: store.chat.approvalMode === 'auto',
    } });
    newTask.value = false;
    task.value = emptyTask();
    archived.value = false;
    selected.value = [];
    await refreshSessions();
    emit('open-task', session.id);
  } catch (err) { toast(err.message, true); }
  finally { creating.value = false; }
}
async function bulk(action) {
  const ids = tasks.value.filter((t) => selected.value.includes(t.id)).map((t) => t.id);
  if (!ids.length) return;
  if (action !== 'unarchive' && !await confirmDialog(action === 'delete' ? '永久删除所选任务及其会话？' : '停止并归档所选任务？', { danger: true })) return;
  try {
    await api('/api/sessions/bulk', { method: 'POST', body: { action, ids } });
    selected.value = [];
    await loadAll();
  } catch (err) { toast(err.message, true); }
}

const tab = ref('tasks');
const defs = ref([]);
const runs = ref([]);
const workers = ref([]);
const flowModalOpen = ref(false);
const flowForm = ref({ editing: false, id: '', name: '', description: '', steps: [] });

const tasks = computed(() =>
  (store.chat.sessions.tasks || []).filter((t) => (!t.parentId || t.parentId === 'main') && Boolean(t.archived) === archived.value)
);

async function loadAll() {
  await Promise.all([refreshSessions(), refreshLive()]);
  const [d, r, w] = await Promise.all([
    api('/api/flows').catch(() => ({ flows: [] })),
    api('/api/flow-runs').catch(() => ({ runs: [] })),
    api('/api/workers').catch(() => ({ workers: [] })),
  ]);
  defs.value = d.flows || [];
  runs.value = r.runs || [];
  workers.value = w.workers || [];
}

function currentStepIsManual(run) {
  const step = (run.steps || []).find((s) => s.id === run.currentStepId);
  return step?.kind === 'manual';
}

function openCreateFlow() {
  flowForm.value = {
    editing: false,
    id: `flow-${Date.now().toString(36).slice(-4)}`,
    name: '',
    description: '',
    steps: [{ title: '需求分析', kind: 'agent', worker: '', instructions: '' }],
  };
  flowModalOpen.value = true;
}

function openEditFlow(f) {
  flowForm.value = {
    editing: true,
    id: f.id,
    name: f.name || f.id,
    description: f.description || '',
    steps: (f.steps || []).map((s) => ({
      ...s,
      id: s.id,
      title: s.title || '',
      kind: s.kind || 'task',
      worker: s.worker || '',
      instructions: s.instructions || '',
    })),
  };
  flowModalOpen.value = true;
}

function addFlowStep() {
  flowForm.value.steps.push({ title: `步骤 ${flowForm.value.steps.length + 1}`, kind: 'task', worker: '', instructions: '' });
}

async function saveFlow() {
  if (!flowForm.value.id.trim() || !flowForm.value.name.trim()) return toast('请填写流程 ID 与名称', true);
  if (!flowForm.value.steps.length) return toast('至少添加一个步骤', true);
  try {
    await api('/api/flows', {
      method: 'POST',
      body: {
        id: flowForm.value.id.trim(),
        name: flowForm.value.name.trim(),
        description: flowForm.value.description.trim(),
        steps: flowForm.value.steps,
      },
    });
    toast('流程模板已保存');
    flowModalOpen.value = false;
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function runFlow(id) {
  try {
    await api('/api/flow-runs', { method: 'POST', body: { flowId: id } });
    toast('流程已启动');
    tab.value = 'runs';
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function deleteFlow(id) {
  if (!await confirmDialog('确定删除这个流程模板？', { danger: true, confirmText: '删除' })) return;
  try {
    await api(`/api/flows/${encodeURIComponent(id)}`, { method: 'DELETE' });
    toast('流程模板已删除');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function completeManualStep(id) {
  try {
    await api(`/api/flow-runs/${encodeURIComponent(id)}/complete`, { method: 'POST', body: {} });
    toast('已完成当前人工步骤');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function retryRun(id) {
  try {
    await api(`/api/flow-runs/${encodeURIComponent(id)}/retry`, { method: 'POST', body: {} });
    toast('已重跑当前步骤');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function cancelRun(id) {
  try {
    await api(`/api/flow-runs/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} });
    toast('已取消流程运行');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function syncOpenCode() {
  try {
    await api('/api/opencode/sync', { method: 'POST', body: {} });
    toast('已同步 OpenCode 会话');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => void loadAll());
</script>

<style scoped>
.task-fields { display: grid; gap: 14px; }
.task-fields .input { width: 100%; display: block; margin-top: 6px; }
.page-view { flex: 1; overflow-y: auto; padding: 22px 28px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.page-actions { display: flex; gap: 8px; }
.tabs { display: flex; gap: 6px; border-bottom: 1px solid var(--border-soft); padding-bottom: 10px; margin-bottom: 16px; }
.tab-btn { padding: 6px 13px; border-radius: var(--radius-sm); font-size: 13px; color: var(--text-secondary); }
.tab-btn.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 12px; }
.danger-text { color: #ef4444; }
.empty-card { grid-column: 1 / -1; padding: 40px; text-align: center; }
.task-card { padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
.task-card-top { display: flex; align-items: center; gap: 8px; }
.task-card-top strong { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.task-obj { margin: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.task-card-meta { display: flex; align-items: center; gap: 6px; margin-top: auto; padding-top: 4px; }
.steps-mini { display: flex; flex-direction: column; gap: 4px; background: var(--bg-soft, rgba(128,128,128,0.05)); border-radius: 8px; padding: 6px 8px; }
.step-mini-row { display: flex; align-items: center; gap: 6px; }
.modal-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); display: grid; place-items: center; z-index: 60; padding: 16px; }
.modal { width: 100%; max-width: 580px; max-height: 86vh; overflow-y: auto; padding: 18px; display: flex; flex-direction: column; gap: 14px; }
.modal-head { display: flex; align-items: center; justify-content: space-between; }
.modal-head h3 { margin: 0; font-size: 16px; }
.modal-body { display: flex; flex-direction: column; gap: 10px; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.assign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.steps-editor { display: flex; flex-direction: column; gap: 8px; }
.step-edit-card { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--border); border-radius: 8px; }
</style>
