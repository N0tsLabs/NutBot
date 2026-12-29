<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>项目管理</h2>
        <p class="muted small">
          将长期开发或复杂目标建为项目，支持手动置顶、多 Agent 分工协作，主助理也可直接创建、置顶与分配 Agent。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary sm" type="button" @click="openCreateModal">
          <Plus :size="14" /> 新建项目
        </button>
        <button class="btn ghost sm" type="button" @click="loadAll">
          <RefreshCw :size="14" /> 刷新
        </button>
      </div>
    </header>

    <div class="toolbar">
      <div class="tabs" style="border-bottom:none; padding-bottom:0; margin-bottom:0;">
        <button type="button" class="tab-btn" :class="{ active: filter === 'all' }" @click="filter = 'all'">
          全部 ({{ activeProjects.length }})
        </button>
        <button type="button" class="tab-btn" :class="{ active: filter === 'pinned' }" @click="filter = 'pinned'">
          已置顶 ({{ pinnedProjects.length }})
        </button>
        <button type="button" class="tab-btn" :class="{ active: filter === 'archived' }" @click="switchToArchived">
          已归档
        </button>
      </div>
      <input
        v-model="search"
        class="input search-input"
        placeholder="搜索项目名、Agent 或标签…"
      />
    </div>

    <div v-if="!filteredProjects.length" class="empty-card card muted" style="margin-top:16px;">
      暂无符合条件的项目。你可以点击右上角「新建项目」，或直接在对话里让助理帮你建项目、置顶并分配多个 Agent。
    </div>

    <!-- 置顶项目区 -->
    <section v-if="pinnedInView.length" class="proj-section">
      <h3 class="section-title">
        <Pin :size="14" /> 置顶项目 ({{ pinnedInView.length }})
      </h3>
      <div class="cards-grid">
        <article v-for="p in pinnedInView" :key="p.id" class="card proj-card pinned">
          <div class="proj-top">
            <div class="proj-title-row">
              <button
                type="button"
                class="pin-btn active"
                title="取消置顶"
                @click="togglePin(p)"
              >
                <Pin :size="14" />
              </button>
              <strong>{{ p.name }}</strong>
            </div>
            <div class="proj-badges">
              <span v-if="p.createdBy === 'assistant'" class="badge accent">助理建项</span>
              <span class="badge" :class="statusTone(p.status)">{{ statusLabel(p.status) }}</span>
            </div>
          </div>

          <p v-if="p.description" class="muted small proj-desc">{{ p.description }}</p>
          <div v-if="p.workdir" class="faint small mono proj-dir">{{ p.workdir }}</div>

          <div class="agents-block">
            <div class="agents-head">
              <span class="small muted">负责 Agent ({{ p.agents?.length || 0 }})</span>
              <button class="btn ghost xs" type="button" @click="openAgentsModal(p)">
                <Users :size="12" /> 分配 / 管理
              </button>
            </div>
            <div v-if="p.agents?.length" class="agent-chips">
              <span v-for="a in p.agents" :key="a.id" class="agent-chip" :title="a.instructions || a.role">
                <AgentIcon :name="a.worker || a.workerName" :size="13" />
                <strong>{{ a.workerName || a.worker }}</strong>
                <span class="muted">· {{ a.role }}</span>
              </span>
            </div>
            <div v-else class="faint small">暂未分配 Agent，点击「分配 / 管理」添加</div>
          </div>

          <div v-if="p.sessions?.length" class="sessions-block">
            <span class="faint small">关联会话 ({{ p.sessions.length }})：</span>
            <button
              v-for="s in p.sessions.slice(0, 3)"
              :key="s.id"
              type="button"
              class="session-link"
              @click="$emit('open-task', s.id)"
            >
              {{ s.title || s.id }}
            </button>
          </div>

          <div class="proj-actions">
            <button class="btn ghost sm" type="button" @click="openEditModal(p)">编辑</button>
            <button class="btn ghost sm" type="button" @click="toggleArchive(p)">
              {{ p.status === 'archived' ? '恢复' : '归档' }}
            </button>
            <button class="btn ghost sm danger-text" type="button" @click="removeProject(p)">删除</button>
            <span class="faint small" style="margin-left:auto;">{{ fmtTime(p.updatedAt) }}</span>
          </div>
        </article>
      </div>
    </section>

    <!-- 常规项目区 -->
    <section v-if="regularInView.length" class="proj-section">
      <h3 v-if="pinnedInView.length" class="section-title">全部项目 ({{ regularInView.length }})</h3>
      <div class="cards-grid">
        <article v-for="p in regularInView" :key="p.id" class="card proj-card">
          <div class="proj-top">
            <div class="proj-title-row">
              <button
                type="button"
                class="pin-btn"
                title="置顶项目"
                @click="togglePin(p)"
              >
                <Pin :size="14" />
              </button>
              <strong>{{ p.name }}</strong>
            </div>
            <div class="proj-badges">
              <span v-if="p.createdBy === 'assistant'" class="badge accent">助理建项</span>
              <span class="badge" :class="statusTone(p.status)">{{ statusLabel(p.status) }}</span>
            </div>
          </div>

          <p v-if="p.description" class="muted small proj-desc">{{ p.description }}</p>
          <div v-if="p.workdir" class="faint small mono proj-dir">{{ p.workdir }}</div>

          <div class="agents-block">
            <div class="agents-head">
              <span class="small muted">负责 Agent ({{ p.agents?.length || 0 }})</span>
              <button class="btn ghost xs" type="button" @click="openAgentsModal(p)">
                <Users :size="12" /> 分配 / 管理
              </button>
            </div>
            <div v-if="p.agents?.length" class="agent-chips">
              <span v-for="a in p.agents" :key="a.id" class="agent-chip" :title="a.instructions || a.role">
                <AgentIcon :name="a.worker || a.workerName" :size="13" />
                <strong>{{ a.workerName || a.worker }}</strong>
                <span class="muted">· {{ a.role }}</span>
              </span>
            </div>
            <div v-else class="faint small">暂未分配 Agent，点击「分配 / 管理」添加</div>
          </div>

          <div v-if="p.sessions?.length" class="sessions-block">
            <span class="faint small">关联会话 ({{ p.sessions.length }})：</span>
            <button
              v-for="s in p.sessions.slice(0, 3)"
              :key="s.id"
              type="button"
              class="session-link"
              @click="$emit('open-task', s.id)"
            >
              {{ s.title || s.id }}
            </button>
          </div>

          <div class="proj-actions">
            <button class="btn ghost sm" type="button" @click="openEditModal(p)">编辑</button>
            <button class="btn ghost sm" type="button" @click="toggleArchive(p)">
              {{ p.status === 'archived' ? '恢复' : '归档' }}
            </button>
            <button class="btn ghost sm danger-text" type="button" @click="removeProject(p)">删除</button>
            <span class="faint small" style="margin-left:auto;">{{ fmtTime(p.updatedAt) }}</span>
          </div>
        </article>
      </div>
    </section>

    <!-- 新建/编辑项目弹窗 -->
    <div v-if="formOpen" class="modal-backdrop" @click.self="formOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>{{ form.id ? '编辑项目' : '新建项目' }}</h3>
          <button class="btn ghost sm" type="button" @click="formOpen = false">关闭</button>
        </div>
        <div class="modal-body">
          <label class="field">
            <span class="small muted">项目名称</span>
            <input v-model="form.name" class="input" placeholder="例如：N0tsBot 桌面端重构" />
          </label>
          <label class="field">
            <span class="small muted">目标描述</span>
            <textarea v-model="form.description" class="input" rows="3" placeholder="说明该项目要实现的目标或背景" />
          </label>
          <label class="field">
            <span class="small muted">工作目录（可选）</span>
            <div class="workdir-picker">
              <input
                v-model="form.workdir"
                class="input mono workdir-input"
                placeholder="点击右侧选择文件夹，或粘贴路径…"
                @click="!form.workdir && isDesktop && pickWorkdir()"
              />
              <button
                v-if="form.workdir"
                class="btn ghost sm"
                type="button"
                title="清空目录"
                @click="form.workdir = ''"
              >
                <X :size="13" />
              </button>
              <button
                v-if="isDesktop"
                class="btn sm"
                type="button"
                @click="pickWorkdir"
              >
                <FolderOpen :size="14" /> 选择目录
              </button>
            </div>
          </label>
          <div class="row-between">
            <UiSwitch v-model="form.pinned" label="置顶该项目" />
            <UiSelect
              v-model="form.status"
              style="width:130px;"
              :options="[
                { value: 'active', label: '进行中' },
                { value: 'paused', label: '已暂停' },
                { value: 'done', label: '已完成' },
                { value: 'archived', label: '已归档' },
              ]"
            />
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn ghost sm" type="button" @click="formOpen = false">取消</button>
          <button class="btn primary sm" type="button" @click="saveProject">保存项目</button>
        </div>
      </div>
    </div>

    <!-- 分配多 Agent 弹窗 -->
    <div v-if="agentsModalOpen && activeProject" class="modal-backdrop" @click.self="agentsModalOpen = false">
      <div class="modal card" style="max-width:580px;">
        <div class="modal-head">
          <h3>管理项目 Agent · {{ activeProject.name }}</h3>
          <button class="btn ghost sm" type="button" @click="agentsModalOpen = false">关闭</button>
        </div>
        <div class="modal-body">
          <div v-if="activeProject.agents?.length" class="assigned-list">
            <div v-for="a in activeProject.agents" :key="a.id" class="assigned-row">
              <div>
                <strong>{{ a.workerName || a.worker }}</strong>
                <span class="badge accent" style="margin-left:6px;">{{ a.role }}</span>
                <div v-if="a.instructions" class="faint small">{{ a.instructions }}</div>
              </div>
              <button class="btn ghost sm danger-text" type="button" @click="removeAssignedAgent(a)">移除</button>
            </div>
          </div>
          <div v-else class="faint small">当前项目还没有分配任何 Agent。</div>

          <hr class="sep" />
          <div class="small" style="font-weight:600;">新增负责 Agent</div>
          <div class="assign-grid">
            <UiSelect
              v-model="agentDraft.worker"
              searchable
              :options="workers.map((w) => ({
                value: w.id,
                label: `${w.name} (${w.builtin ? '内置' : w.installed ? (w.auth?.label || '已安装') : '未安装'})`,
              }))"
            />
            <input v-model="agentDraft.role" class="input" placeholder="职责（如：架构决策 / 前端 / 后端）" />
          </div>
          <input
            v-model="agentDraft.instructions"
            class="input"
            placeholder="补充该 Agent 在项目中的分工说明（可选）"
          />
          <button class="btn primary sm" type="button" @click="assignAgent">添加到项目</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { Plus, RefreshCw, Pin, Users, FolderOpen, X } from 'lucide-vue-next';
import { api } from '../../../services/api.js';
import { desktop, isDesktop } from '../../../services/desktop.js';
import { toast } from '../../../composables/useToast.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import { fmtTime } from '../../../utils/format.js';
import UiSelect from '../../../components/ui/UiSelect.vue';
import UiSwitch from '../../../components/ui/UiSwitch.vue';
import AgentIcon from '../../../components/AgentIcon.vue';

defineEmits(['open-task']);

const projects = ref([]);
const workers = ref([]);
const filter = ref('all');
const search = ref('');
const includeArchived = ref(false);

const formOpen = ref(false);
const form = ref({ id: '', name: '', description: '', workdir: '', pinned: false, status: 'active' });

async function pickWorkdir() {
  if (!desktop?.selectFolder) return;
  try {
    const dir = await desktop.selectFolder();
    if (dir) form.value.workdir = dir;
  } catch (err) {
    toast(err.message || '打开文件夹选择器失败', true);
  }
}

const agentsModalOpen = ref(false);
const activeProject = ref(null);
const agentDraft = ref({ worker: 'codex', role: '主责开发', instructions: '' });

const activeProjects = computed(() => projects.value.filter((p) => p.status !== 'archived'));
const pinnedProjects = computed(() => activeProjects.value.filter((p) => p.pinned));

const filteredProjects = computed(() => {
  const q = search.value.trim().toLowerCase();
  return projects.value.filter((p) => {
    if (filter.value === 'all' && p.status === 'archived') return false;
    if (filter.value === 'pinned' && (!p.pinned || p.status === 'archived')) return false;
    if (filter.value === 'archived' && p.status !== 'archived') return false;
    if (!q) return true;
    const hay = `${p.name} ${p.description} ${(p.agents || []).map((a) => `${a.workerName} ${a.worker} ${a.role}`).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
});

const pinnedInView = computed(() => filteredProjects.value.filter((p) => p.pinned));
const regularInView = computed(() => filteredProjects.value.filter((p) => !p.pinned));

function statusLabel(s) {
  return { active: '进行中', paused: '已暂停', done: '已完成', archived: '已归档' }[s] || s;
}

function statusTone(s) {
  return { active: 'success', paused: 'warn', done: 'accent', archived: '' }[s] || '';
}

async function loadAll() {
  const [pRes, wRes] = await Promise.all([
    api(`/api/projects?archived=${includeArchived.value ? '1' : '0'}`).catch(() => ({ projects: [] })),
    api('/api/workers').catch(() => ({ workers: [] })),
  ]);
  projects.value = pRes.projects || [];
  workers.value = wRes.workers || [];
  if (activeProject.value) {
    activeProject.value = projects.value.find((p) => p.id === activeProject.value.id) || null;
  }
}

function switchToArchived() {
  filter.value = 'archived';
  if (!includeArchived.value) {
    includeArchived.value = true;
    void loadAll();
  }
}

function openCreateModal() {
  form.value = { id: '', name: '', description: '', workdir: '', pinned: false, status: 'active' };
  formOpen.value = true;
}

function openEditModal(p) {
  form.value = {
    id: p.id,
    name: p.name || '',
    description: p.description || '',
    workdir: p.workdir || '',
    pinned: Boolean(p.pinned),
    status: p.status || 'active',
  };
  formOpen.value = true;
}

async function saveProject() {
  if (!form.value.name.trim()) {
    toast('请输入项目名称', true);
    return;
  }
  try {
    await api('/api/projects', { method: 'POST', body: form.value });
    toast(form.value.id ? '项目已更新' : '项目已创建');
    formOpen.value = false;
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function togglePin(p) {
  try {
    await api(`/api/projects/${encodeURIComponent(p.id)}/pin`, {
      method: 'POST',
      body: { pinned: !p.pinned },
    });
    toast(!p.pinned ? '已置顶项目' : '已取消置顶');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function toggleArchive(p) {
  try {
    const nextStatus = p.status === 'archived' ? 'active' : 'archived';
    await api(`/api/projects/${encodeURIComponent(p.id)}`, {
      method: 'PATCH',
      body: { status: nextStatus, ...(nextStatus === 'archived' ? { pinned: false } : {}) },
    });
    toast(nextStatus === 'archived' ? '项目已归档' : '项目已恢复');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeProject(p) {
  if (!await confirmDialog('删除项目 ' + p.name + '？关联的任务将保留。', { danger: true, confirmText: '删除' })) return;
  try {
    await api(`/api/projects/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    toast('项目已删除');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

function openAgentsModal(p) {
  activeProject.value = p;
  const firstAvailable = workers.value.find((w) => w.available && !w.builtin) || workers.value[0];
  agentDraft.value = { worker: firstAvailable?.id || 'builtin', role: '主责开发', instructions: '' };
  agentsModalOpen.value = true;
}

async function assignAgent() {
  if (!activeProject.value) return;
  try {
    await api(`/api/projects/${encodeURIComponent(activeProject.value.id)}/agents`, {
      method: 'POST',
      body: { action: 'assign', ...agentDraft.value },
    });
    toast('已分配 Agent');
    agentDraft.value.instructions = '';
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeAssignedAgent(a) {
  if (!await confirmDialog('从该项目移除 ' + (a.role || a.worker) + '？', { danger: true, confirmText: '移除' })) return;
  if (!activeProject.value) return;
  try {
    await api(`/api/projects/${encodeURIComponent(activeProject.value.id)}/agents`, {
      method: 'POST',
      body: { action: 'remove', agentId: a.id },
    });
    toast('已移除 Agent');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => void loadAll());
</script>

<style scoped>
.page-view { flex: 1; overflow-y: auto; padding: 22px 28px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.page-actions { display: flex; gap: 8px; }
.toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 1px solid var(--border-soft); padding-bottom: 10px; flex-wrap: wrap; }
.tabs { display: flex; gap: 6px; }
.tab-btn { padding: 6px 13px; border-radius: var(--radius-sm); font-size: 13px; color: var(--text-secondary); }
.tab-btn.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.search-input { max-width: 240px; }
.proj-section { margin-top: 18px; }
.section-title { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-secondary); margin: 0 0 10px; }
.cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 12px; }
.proj-card { padding: 15px 16px; display: flex; flex-direction: column; gap: 10px; }
.proj-card.pinned { border-color: var(--accent); }
.proj-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.proj-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.proj-badges { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.pin-btn { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 6px; color: var(--text-muted); }
.pin-btn:hover, .pin-btn.active { background: var(--accent-soft); color: var(--accent); }
.proj-desc { margin: 0; line-height: 1.5; }
.proj-dir { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.agents-block { background: var(--bg-soft, rgba(128, 128, 128, 0.06)); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; }
.agents-head { display: flex; align-items: center; justify-content: space-between; }
.agent-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.agent-chip { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--border); background: var(--bg-card, transparent); }
.sessions-block { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.session-link { font-size: 12px; color: var(--accent); text-decoration: underline; }
.proj-actions { display: flex; align-items: center; gap: 6px; margin-top: auto; padding-top: 4px; }
.danger-text { color: #ef4444; }
.modal-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); display: grid; place-items: center; z-index: 60; padding: 16px; }
.modal { width: 100%; max-width: 480px; padding: 18px; display: flex; flex-direction: column; gap: 14px; }
.modal-head { display: flex; align-items: center; justify-content: space-between; }
.modal-head h3 { margin: 0; font-size: 16px; }
.modal-body { display: flex; flex-direction: column; gap: 10px; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.workdir-picker { display: flex; align-items: center; gap: 6px; }
.workdir-input { flex: 1; min-width: 0; }
.row-between { display: flex; align-items: center; justify-content: space-between; }
.assigned-list { display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; }
.assigned-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; }
.assign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.sep { border: none; border-top: 1px solid var(--border-soft); margin: 4px 0; }
.empty-card { padding: 24px; text-align: center; }
</style>
