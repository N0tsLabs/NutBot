<template>
  <div class="flows-panel">
    <div class="flows-bar">
      <div class="flows-subtabs">
        <button type="button" class="sub-tab" :class="{ active: subTab === 'defs' }" @click="subTab = 'defs'">
          流程模板 ({{ defs.length }})
        </button>
        <button type="button" class="sub-tab" :class="{ active: subTab === 'runs' }" @click="subTab = 'runs'">
          运行记录 ({{ runs.length }})
        </button>
      </div>
      <div style="display:flex; gap:6px;">
        <button class="btn primary sm" type="button" @click="openCreateFlow">
          <Plus :size="13" /> 新建流程
        </button>
        <button class="btn ghost sm" type="button" @click="loadAll">
          <RefreshCw :size="13" /> 刷新
        </button>
      </div>
    </div>

    <div v-if="subTab === 'defs'" class="cards-grid">
      <div v-if="!defs.length" class="empty-card card muted">暂无流程模板，点击右上角「新建流程」创建。</div>
      <div v-for="f in defs" :key="f.id" class="flow-card card">
        <div class="flow-card-top">
          <strong>{{ f.name || f.id }}</strong>
          <div style="display:flex; gap:6px; margin-left:auto;">
            <button class="btn primary sm" type="button" @click="runFlow(f.id)">
              <Play :size="12" /> 运行
            </button>
            <button class="btn ghost sm" type="button" @click="openEditFlow(f)">编辑</button>
            <button class="btn ghost sm danger-text" type="button" @click="deleteFlow(f.id)">删除</button>
          </div>
        </div>
        <p v-if="f.description" class="muted small" style="margin:0;">{{ f.description }}</p>
        <div class="faint small">步骤数：{{ (f.steps || []).length }}</div>
      </div>
    </div>

    <div v-else class="cards-grid">
      <div v-if="!runs.length" class="empty-card card muted">暂无流程运行记录</div>
      <div v-for="r in runs" :key="r.id" class="flow-card card">
        <div class="flow-card-top">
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
import { ref, onMounted } from 'vue';
import { RefreshCw, Play, Plus } from 'lucide-vue-next';
import { api } from '../../services/api.js';
import { toast } from '../../composables/useToast.js';
import { confirmDialog } from '../../composables/useConfirm.js';
import { fmtTime } from '../../utils/format.js';
import UiSelect from '../ui/UiSelect.vue';

const subTab = ref('defs');
const defs = ref([]);
const runs = ref([]);
const workers = ref([]);
const flowModalOpen = ref(false);
const flowForm = ref({ editing: false, id: '', name: '', description: '', steps: [] });

async function loadAll() {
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
    subTab.value = 'runs';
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

onMounted(() => void loadAll());
</script>

<style scoped>
.flows-panel { display: flex; flex-direction: column; gap: 14px; }
.flows-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.flows-subtabs { display: flex; gap: 6px; }
.sub-tab { padding: 5px 11px; border-radius: var(--radius-sm); font-size: 12.5px; color: var(--text-secondary); }
.sub-tab.active { background: var(--bg-elevated); color: var(--text-primary); font-weight: 500; }
.cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 12px; }
.empty-card { grid-column: 1 / -1; padding: 36px; text-align: center; }
.flow-card { padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
.flow-card-top { display: flex; align-items: center; gap: 8px; }
.flow-card-top strong { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.steps-mini { display: flex; flex-direction: column; gap: 4px; background: var(--bg-muted); border-radius: 8px; padding: 6px 8px; }
.step-mini-row { display: flex; align-items: center; gap: 6px; }
.danger-text { color: var(--danger); }
.modal-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.55); display: grid; place-items: center; z-index: 60; padding: 16px; }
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
