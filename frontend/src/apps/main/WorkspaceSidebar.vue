<template>
  <aside
    class="ws-sidebar"
    :class="{ collapsed: !open, dragging: isDragging }"
    :style="open ? { width: `${sidebarWidth}px` } : null"
  >
    <div class="ws-inner">
      <!-- 顶部搜索 -->
      <div class="ws-search-wrap">
        <Search :size="13" class="ws-search-ic" />
        <input
          v-model="query"
          class="ws-search-input"
          placeholder="搜索项目、设备或任务…"
        />
        <button
          v-if="query"
          type="button"
          class="ws-search-clear"
          title="清空搜索"
          @click="query = ''"
        >
          <X :size="12" />
        </button>
      </div>

      <div class="ws-scroll">
        <!-- 全局待审批直达条（有待批任务时置顶提醒） -->
        <button
          v-if="(store.approvals || []).length"
          type="button"
          class="ws-approval-banner"
          @click="jumpToPendingApproval"
        >
          <ShieldAlert :size="14" />
          <span>{{ store.approvals.length }} 项操作待你审批</span>
          <ChevronRight :size="13" style="margin-left:auto;" />
        </button>

        <!-- 回到全部对话（仅在选中了某个项目时显示，避免多余重复） -->
        <button
          v-if="store.activeProjectId"
          type="button"
          class="ws-all-btn"
          @click="selectMainAssistant"
        >
          <BrandLogo :size="15" />
          <span>回到全部对话</span>
          <span v-if="store.chat.pending" class="orca-spinner sm" style="margin-left:auto;" />
        </button>

        <!-- 设备与项目树（参考 Orca Projects -> Machine -> Repo -> Sessions） -->
        <section class="ws-section">
          <div class="ws-sec-head">
            <span>项目与设备</span>
            <button
              type="button"
              class="ws-add-btn"
              title="新建项目"
              @click="openCreateProject"
            >
              <Plus :size="13" />
            </button>
          </div>

          <!-- 按设备分组 -->
          <div v-for="group in deviceGroups" :key="group.id" class="ws-device-group">
            <button
              type="button"
              class="ws-device-pill"
              @click="toggleDevice(group.id)"
            >
              <Monitor v-if="group.isLocal" :size="13" class="ws-dev-ic" />
              <Server v-else :size="13" class="ws-dev-ic" />
              <span class="ws-dev-name">{{ group.name }}</span>
              <span class="ws-dev-count tabular">{{ group.projectCount }}</span>
              <span class="ws-dev-dot" :class="{ online: group.online }" />
            </button>

            <div v-show="!collapsedDevices[group.id]" class="ws-device-body">
              <!-- 设备下的项目 -->
              <div
                v-for="proj in group.projects"
                :key="proj.id"
                class="ws-project-block"
              >
                <div
                  class="ws-project-row"
                  :class="{ active: store.activeProjectId === proj.id && activeRoute === 'assistant' }"
                  role="button"
                  tabindex="0"
                  @click="selectProject(proj)"
                  @keydown.enter="selectProject(proj)"
                >
                  <Pin v-if="proj.pinned" :size="12" class="ws-pin-ic" />
                  <FolderGit2 v-else :size="13" class="ws-proj-ic" />
                  <span class="ws-proj-name">{{ proj.name }}</span>
                  <span v-if="proj.runningCount" class="orca-spinner sm" />
                  <span v-else-if="proj.agents?.length" class="ws-proj-agents">
                    <AgentIcon
                      v-for="ag in proj.agents.slice(0, 3)"
                      :key="ag.id || ag.worker"
                      :name="ag.worker || ag.workerName"
                      :size="12"
                    />
                  </span>
                  <span class="ws-proj-actions" @click.stop>
                    <button
                      type="button"
                      class="ws-mini-btn"
                      :title="proj.pinned ? '取消置顶' : '置顶项目'"
                      @click="toggleProjectPin(proj)"
                    >
                      <Pin :size="11" />
                    </button>
                    <button
                      type="button"
                      class="ws-mini-btn"
                      title="编辑项目"
                      @click="openEditProject(proj)"
                    >
                      <Pencil :size="11" />
                    </button>
                    <button
                      type="button"
                      class="ws-mini-btn danger"
                      title="归档项目"
                      @click="archiveProject(proj)"
                    >
                      <Archive :size="11" />
                    </button>
                  </span>
                </div>

                <!-- 项目下正在运行或最近的委托任务 -->
                <div v-if="proj.tasks.length" class="ws-task-list">
                  <button
                    v-for="task in proj.tasks"
                    :key="task.id"
                    type="button"
                    class="ws-task-row"
                    :class="{ active: store.focusedTaskId === task.id && activeRoute === 'assistant' }"
                    @click="selectTask(task, proj.id)"
                  >
                    <div class="ws-task-top">
                      <span class="ws-task-title">{{ task.title || '后台任务' }}</span>
                      <span v-if="isTaskRunning(task)" class="orca-spinner sm" />
                      <span v-else-if="task.status === 'review'" class="ws-need-dot" title="待验收" />
                      <span v-else class="ws-time">{{ fmtShortTime(task.updatedAt || task.createdAt) }}</span>
                    </div>
                    <div class="ws-task-badges">
                      <AgentIcon :name="task.worker || task.workerLabel || 'builtin'" :size="12" />
                      <span class="ws-task-engine">{{ task.workerLabel || task.worker || '内置' }}</span>
                      <span v-if="task.status === 'review'" class="ws-task-flag">待验收</span>
                    </div>
                  </button>
                </div>
              </div>

              <div v-if="!group.projects.length && group.isLocal" class="ws-empty-hint">
                暂无项目，可点右上角 + 创建，或直接让助理建项
              </div>
            </div>
          </div>

          <!-- 未绑定项目的后台任务 -->
          <div v-if="unassignedTasks.length || hasArchivedTasks" class="ws-unassigned">
            <div class="ws-sub-row">
              <span class="ws-sub-label">其他委托任务</span>
              <button
                v-if="hasArchivedTasks"
                type="button"
                class="ws-arch-toggle"
                @click="showArchived = !showArchived"
              >
                {{ showArchived ? '隐藏归档' : '看归档' }}
              </button>
            </div>
            <div class="ws-task-list">
              <button
                v-for="task in unassignedTasks"
                :key="task.id"
                type="button"
                class="ws-task-row"
                :class="{ active: store.focusedTaskId === task.id && activeRoute === 'assistant' }"
                @click="selectTask(task, '')"
              >
                <div class="ws-task-top">
                  <span class="ws-task-title">{{ task.title || '后台任务' }}</span>
                  <span v-if="isTaskRunning(task)" class="orca-spinner sm" />
                  <span v-else-if="task.status === 'review'" class="ws-need-dot" title="待验收" />
                  <span v-else class="ws-time">{{ fmtShortTime(task.updatedAt || task.createdAt) }}</span>
                </div>
                <div class="ws-task-badges">
                  <AgentIcon :name="task.worker || task.workerLabel || 'builtin'" :size="12" />
                  <span class="ws-task-engine">{{ task.workerLabel || task.worker || '内置' }}</span>
                  <span v-if="task.device" class="ws-task-device">{{ task.device }}</span>
                </div>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
    <div
      v-if="open"
      class="ws-resizer"
      :class="{ active: isDragging }"
      title="拖拽调整宽度（双击恢复默认）"
      role="separator"
      aria-orientation="vertical"
      @mousedown="startResize"
      @dblclick="resetWidth"
    />

    <!-- 新建 / 编辑项目弹窗（收拢到对话工作台，无需跳转单独项目页） -->
    <Teleport to="body">
      <div v-if="projectModalOpen" class="ws-modal-backdrop" @click.self="projectModalOpen = false">
        <div class="ws-modal card">
          <div class="ws-modal-head">
            <h3>{{ projectForm.id ? '编辑项目' : '新建项目' }}</h3>
            <button class="btn ghost sm" type="button" @click="projectModalOpen = false">关闭</button>
          </div>
          <div class="ws-modal-body">
            <label class="ws-field">
              <span class="small muted">项目名称</span>
              <input v-model="projectForm.name" class="input" placeholder="例如：N0tsBot 桌面端重构" />
            </label>
            <label class="ws-field">
              <span class="small muted">目标描述（可选）</span>
              <textarea v-model="projectForm.description" class="input" rows="2" placeholder="简述项目目标或背景" />
            </label>
            <label class="ws-field">
              <span class="small muted">本地工作目录（绑定后右侧可看 Git 变更与代码）</span>
              <div class="ws-dir-row">
                <input v-model="projectForm.workdir" class="input mono" placeholder="点击右侧选择文件夹，或粘贴路径…" />
                <button v-if="isDesktop" class="btn sm" type="button" @click="pickProjectWorkdir">
                  <FolderOpen :size="13" /> 选择
                </button>
              </div>
            </label>
            <div class="ws-switch-row">
              <UiSwitch v-model="projectForm.pinned" size="sm" label="置顶该项目" />
            </div>
          </div>
          <div class="ws-modal-foot">
            <button class="btn ghost sm" type="button" @click="projectModalOpen = false">取消</button>
            <button class="btn primary sm" type="button" :disabled="savingProject" @click="saveProjectModal">
              {{ savingProject ? '保存中…' : '保存项目' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </aside>
</template>

<script setup>
import { ref, reactive, computed, onUnmounted } from 'vue';
import {
  Search, X, Plus, Monitor, Server, FolderGit2, Pin, ChevronRight, RefreshCw,
  Pencil, Archive, FolderOpen, ShieldAlert,
} from 'lucide-vue-next';
import BrandLogo from '../../components/BrandLogo.vue';
import AgentIcon from '../../components/AgentIcon.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
import {
  store, setActiveProject, focusTask, refreshProjects, refreshWorkers, refreshLive, refreshDevices,
} from '../../composables/useAppStore.js';
import { api } from '../../services/api.js';
import { desktop, isDesktop } from '../../services/desktop.js';
import { toast } from '../../composables/useToast.js';
import { confirmDialog } from '../../composables/useConfirm.js';

const props = defineProps({
  open: { type: Boolean, default: true },
  activeRoute: { type: String, default: 'assistant' },
});

const emit = defineEmits(['navigate', 'select-project', 'select-task']);

const query = ref('');
const refreshing = ref(false);
const showArchived = ref(false);
const collapsedDevices = reactive({});
const projectModalOpen = ref(false);
const savingProject = ref(false);
const projectForm = reactive({
  id: '',
  name: '',
  description: '',
  workdir: '',
  pinned: false,
});

function openCreateProject() {
  projectForm.id = '';
  projectForm.name = '';
  projectForm.description = '';
  projectForm.workdir = '';
  projectForm.pinned = false;
  projectModalOpen.value = true;
}

function openEditProject(proj) {
  projectForm.id = proj.id;
  projectForm.name = proj.name || '';
  projectForm.description = proj.description || '';
  projectForm.workdir = proj.workdir || '';
  projectForm.pinned = Boolean(proj.pinned);
  projectModalOpen.value = true;
}

async function pickProjectWorkdir() {
  try {
    const dir = await desktop?.selectFolder?.();
    if (dir) projectForm.workdir = dir;
  } catch (err) {
    toast(err.message || '选择目录失败', true);
  }
}

async function saveProjectModal() {
  const name = projectForm.name.trim();
  if (!name) {
    toast('请填写项目名称', true);
    return;
  }
  savingProject.value = true;
  try {
    if (projectForm.id) {
      await api(`/api/projects/${encodeURIComponent(projectForm.id)}`, {
        method: 'PATCH',
        body: {
          name,
          description: projectForm.description.trim(),
          workdir: projectForm.workdir.trim(),
          pinned: projectForm.pinned,
        },
      });
      toast('项目已更新');
    } else {
      const res = await api('/api/projects', {
        method: 'POST',
        body: {
          name,
          description: projectForm.description.trim(),
          workdir: projectForm.workdir.trim(),
          pinned: projectForm.pinned,
        },
      });
      toast('项目已创建');
      if (res?.project?.id) setActiveProject(res.project.id);
    }
    projectModalOpen.value = false;
    await refreshProjects();
  } catch (err) {
    toast(err.message || '保存项目失败', true);
  } finally {
    savingProject.value = false;
  }
}

async function toggleProjectPin(proj) {
  try {
    await api(`/api/projects/${encodeURIComponent(proj.id)}`, {
      method: 'PATCH',
      body: { pinned: !proj.pinned },
    });
    await refreshProjects();
  } catch (err) {
    toast(err.message || '操作失败', true);
  }
}

async function archiveProject(proj) {
  if (!await confirmDialog(`确定归档项目「${proj.name}」吗？归档后不会删除本地文件。`, { danger: true, confirmText: '归档' })) return;
  try {
    await api(`/api/projects/${encodeURIComponent(proj.id)}`, {
      method: 'PATCH',
      body: { status: 'archived' },
    });
    if (store.activeProjectId === proj.id) setActiveProject('');
    toast('已归档项目');
    await refreshProjects();
  } catch (err) {
    toast(err.message || '归档失败', true);
  }
}

function jumpToPendingApproval() {
  const first = (store.approvals || [])[0];
  const sid = first?.sessionId || first?.sid || '';
  if (sid && sid !== 'main') {
    focusTask(sid);
    emit('select-task', sid);
  } else {
    focusTask('');
    emit('navigate', 'assistant');
  }
}

const SIDEBAR_WIDTH_KEY = 'n0ts:sidebarWidth';
const DEFAULT_SIDEBAR_W = 256;
const MIN_SIDEBAR_W = 200;
const MAX_SIDEBAR_W = 440;

function clampSidebarWidth(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_SIDEBAR_W;
  return Math.max(MIN_SIDEBAR_W, Math.min(MAX_SIDEBAR_W, Math.round(n)));
}

function readInitialSidebarWidth() {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return raw ? clampSidebarWidth(raw) : DEFAULT_SIDEBAR_W;
  } catch {
    return DEFAULT_SIDEBAR_W;
  }
}

const sidebarWidth = ref(readInitialSidebarWidth());
const isDragging = ref(false);
let dragStartX = 0;
let dragStartW = DEFAULT_SIDEBAR_W;

function onResizeMove(e) {
  if (!isDragging.value) return;
  sidebarWidth.value = clampSidebarWidth(dragStartW + (e.clientX - dragStartX));
}

function stopResize() {
  if (!isDragging.value) return;
  isDragging.value = false;
  window.removeEventListener('mousemove', onResizeMove);
  window.removeEventListener('mouseup', stopResize);
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  try {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth.value));
  } catch {}
}

function startResize(e) {
  if (e.button !== 0) return;
  e.preventDefault();
  isDragging.value = true;
  dragStartX = e.clientX;
  dragStartW = sidebarWidth.value;
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
  window.addEventListener('mousemove', onResizeMove);
  window.addEventListener('mouseup', stopResize);
}

function resetWidth() {
  sidebarWidth.value = DEFAULT_SIDEBAR_W;
  try {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(DEFAULT_SIDEBAR_W));
  } catch {}
}

onUnmounted(() => {
  stopResize();
});

const assistantName = computed(() => store.harness?.profile?.name || '坚果助手');

const lastMainMsg = computed(() => {
  const msgs = store.chat.messages || [];
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const t = String(msgs[i]?.text || msgs[i]?.content || '').trim();
    if (t) return msgs[i];
  }
  return null;
});

const lastMainPreview = computed(() => {
  if (store.chat.pending) return store.chat.activity || '正在工作中…';
  const text = String(lastMainMsg.value?.text || lastMainMsg.value?.content || '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 42) : '随时安排任务，我来分配执行';
});

const lastMainTime = computed(() => fmtShortTime(lastMainMsg.value?.at || lastMainMsg.value?.createdAt));

const allTasksMap = computed(() => {
  const map = new Map();
  for (const t of store.chat.sessions.tasks || []) map.set(t.id, t);
  for (const t of store.liveTasks || []) map.set(t.id, { ...(map.get(t.id) || {}), ...t });
  return map;
});

const installedWorkers = computed(() =>
  (store.workers || []).filter((w) => !w.builtin && w.installed)
);

function isTaskRunning(task) {
  return ['running', 'waiting'].includes(task?.status);
}

function fmtShortTime(ts) {
  if (!ts) return '';
  const ms = Date.now() - new Date(ts).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const m = Math.floor(ms / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function toggleDevice(id) {
  collapsedDevices[id] = !collapsedDevices[id];
}

const deviceGroups = computed(() => {
  const q = query.value.trim().toLowerCase();
  const projects = (store.projects || []).filter((p) => p.status !== 'archived');
  const devices = store.devices || [];

  const localDevice = devices.find((d) => d.self || d.local || d.isSelf);
  const localId = localDevice?.id || 'local';
  const localName = localDevice?.name || '本机设备';

  const remoteDevices = devices.filter((d) => d.id !== localId && !d.self && !d.local && !d.isSelf);

  const enrichProject = (p) => {
    const linkedIds = new Set((p.sessions || []).map((s) => s.id));
    const tasks = [];
    for (const s of p.sessions || []) {
      const full = allTasksMap.value.get(s.id) || s;
      tasks.push(full);
    }
    // Also match tasks carrying projectId
    for (const t of allTasksMap.value.values()) {
      if (t.projectId === p.id && !linkedIds.has(t.id)) {
        tasks.push(t);
        linkedIds.add(t.id);
      }
    }
    const sortedTasks = tasks
      .filter((t) => !t.archived)
      .sort((a, b) => {
        const ra = isTaskRunning(a) ? 1 : 0;
        const rb = isTaskRunning(b) ? 1 : 0;
        if (ra !== rb) return rb - ra;
        return new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
      })
      .slice(0, 5);

    const runningCount = sortedTasks.filter(isTaskRunning).length;
    return { ...p, tasks: sortedTasks, runningCount };
  };

  const matchesQuery = (proj) => {
    if (!q) return true;
    if (String(proj.name || '').toLowerCase().includes(q)) return true;
    if ((proj.agents || []).some((a) => String(a.workerName || a.worker || '').toLowerCase().includes(q))) return true;
    if (proj.tasks.some((t) => String(t.title || '').toLowerCase().includes(q))) return true;
    return false;
  };

  const enrichedAll = projects
    .map(enrichProject)
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      if (a.runningCount !== b.runningCount) return b.runningCount - a.runningCount;
      return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
    });

  const groups = [
    {
      id: localId,
      name: localName,
      isLocal: true,
      online: true,
      projects: enrichedAll
        .filter((p) => !p.deviceId || p.deviceId === localId)
        .filter(matchesQuery),
    },
  ];

  for (const dev of remoteDevices) {
    const devProjects = enrichedAll
      .filter((p) => p.deviceId === dev.id)
      .filter(matchesQuery);
    groups.push({
      id: dev.id,
      name: dev.name || dev.id,
      isLocal: false,
      online: dev.online !== false,
      projects: devProjects,
    });
  }

  return groups.map((g) => ({ ...g, projectCount: g.projects.length }));
});

const assignedTaskIds = computed(() => {
  const ids = new Set();
  for (const g of deviceGroups.value) {
    for (const p of g.projects) {
      for (const t of p.tasks) ids.add(t.id);
    }
  }
  return ids;
});

const hasArchivedTasks = computed(() =>
  [...allTasksMap.value.values()].some((t) => t.id !== 'main' && t.archived)
);

const unassignedTasks = computed(() => {
  const q = query.value.trim().toLowerCase();
  return [...allTasksMap.value.values()]
    .filter((t) => t.id !== 'main' && (showArchived.value || !t.archived) && (!t.parentId || t.parentId === 'main'))
    .filter((t) => !assignedTaskIds.value.has(t.id))
    .filter((t) => !q || String(t.title || '').toLowerCase().includes(q) || String(t.workerLabel || t.worker || '').toLowerCase().includes(q))
    .sort((a, b) => {
      const ra = isTaskRunning(a) ? 1 : 0;
      const rb = isTaskRunning(b) ? 1 : 0;
      if (ra !== rb) return rb - ra;
      return new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
    })
    .slice(0, showArchived.value ? 24 : 10);
});

function selectMainAssistant() {
  setActiveProject('');
  focusTask('');
  emit('navigate', 'assistant');
}

function selectProject(proj) {
  setActiveProject(proj.id);
  emit('navigate', 'assistant');
  emit('select-project', proj);
}

function selectTask(task, projectId) {
  if (projectId) setActiveProject(projectId);
  focusTask(task.id);
  emit('navigate', 'assistant');
  emit('select-task', task.id);
}

async function refreshSidebar() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await Promise.all([
      refreshProjects(),
      refreshDevices(),
      refreshLive(),
      refreshWorkers(true),
    ]);
  } finally {
    refreshing.value = false;
  }
}
</script>

<style scoped>
.ws-sidebar {
  position: relative;
  width: var(--sidebar-w, 256px);
  flex: none;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-soft);
  transition: width 0.2s var(--ease-out), border-color 0.2s ease;
  overflow: visible;
  user-select: none;
}
.ws-sidebar.dragging {
  transition: none;
}
.ws-sidebar.collapsed {
  width: 0;
  border-right-color: transparent;
  overflow: hidden;
}

.ws-inner {
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

/* 右侧拖拽调宽分隔条 */
.ws-resizer {
  position: absolute;
  top: 0;
  right: -4px;
  bottom: 0;
  width: 8px;
  cursor: col-resize;
  z-index: 30;
}
.ws-resizer::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 3px;
  width: 2px;
  background: transparent;
  transition: background 0.14s ease;
}
.ws-resizer:hover::after,
.ws-resizer.active::after {
  background: var(--accent, #5b8cff);
}

.ws-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  padding: 10px 10px 6px;
}
.ws-search-ic {
  position: absolute;
  left: 20px;
  color: var(--text-muted);
  pointer-events: none;
}
.ws-search-input {
  width: 100%;
  height: 30px;
  padding: 0 26px 0 28px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12.5px;
  transition: border-color 0.14s ease, background 0.14s ease;
}
.ws-search-input::placeholder {
  color: var(--text-muted);
}
.ws-search-input:focus {
  outline: none;
  border-color: var(--border-strong);
  background: var(--bg-elevated);
}
.ws-search-clear {
  position: absolute;
  right: 16px;
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  color: var(--text-muted);
  border-radius: 4px;
}
.ws-search-clear:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.ws-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 4px 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ws-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ws-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 4px;
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  letter-spacing: 0.02em;
}
.ws-sec-meta {
  font-size: 10.5px;
  color: var(--text-muted);
}
.ws-sec-meta.online {
  color: var(--success);
}
.ws-add-btn {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  color: var(--text-muted);
  transition: background 0.12s ease, color 0.12s ease;
}
.ws-add-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

/* 返回全部对话快捷条 */
.ws-all-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border-radius: 7px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  transition: background 0.12s ease;
}
.ws-all-btn:hover {
  background: var(--bg-hover);
}

/* 主助理卡片 */
.ws-bot-card {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 9px;
  border-radius: 8px;
  border: 1px solid transparent;
  text-align: left;
  transition: background 0.14s ease, border-color 0.14s ease;
}
.ws-bot-card:hover {
  background: var(--bg-hover);
}
.ws-bot-card.active {
  background: var(--bg-elevated);
  border-color: var(--border);
}
.ws-bot-avatar {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: var(--bg-muted);
  border: 1px solid var(--border);
  display: grid;
  place-items: center;
  flex: none;
}
.ws-bot-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ws-bot-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.ws-bot-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ws-bot-preview {
  font-size: 11.5px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ws-bot-chev {
  color: var(--text-muted);
  flex: none;
  opacity: 0.6;
}

/* 设备胶囊头（参考 Orca Local Mac / Linux server） */
.ws-device-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ws-device-pill {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  height: 28px;
  padding: 0 9px;
  border-radius: 7px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  transition: background 0.12s ease, color 0.12s ease;
}
.ws-device-pill:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.ws-dev-ic {
  color: var(--text-muted);
  flex: none;
}
.ws-dev-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ws-dev-count {
  font-size: 10.5px;
  color: var(--text-muted);
  padding: 0 5px;
  border-radius: 4px;
  background: var(--bg-muted);
}
.ws-dev-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-muted);
  flex: none;
}
.ws-dev-dot.online {
  background: var(--success);
}

.ws-device-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 2px 0 4px;
}

/* 项目行 */
.ws-project-block {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ws-project-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  height: 29px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid transparent;
  color: var(--text-body);
  font-size: 12.5px;
  font-weight: 500;
  text-align: left;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.ws-project-row:hover {
  background: var(--bg-hover);
}
.ws-project-row.active {
  background: var(--bg-elevated);
  border-color: var(--border);
  color: var(--text-primary);
}
.ws-proj-ic {
  color: var(--text-muted);
  flex: none;
}
.ws-pin-ic {
  color: var(--working);
  flex: none;
}
.ws-proj-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ws-proj-agents {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
}

/* 项目下的任务行 */
.ws-task-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-left: 10px;
}
.ws-task-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid transparent;
  text-align: left;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.ws-task-row:hover {
  background: var(--bg-hover);
}
.ws-task-row.active {
  background: var(--bg-elevated);
  border-color: var(--border);
}
.ws-task-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.ws-task-title {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--text-body);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ws-task-row.active .ws-task-title {
  color: var(--text-primary);
  font-weight: 500;
}
.ws-task-badges {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.ws-task-engine {
  font-size: 11px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ws-task-device {
  font-size: 10.5px;
  color: var(--text-muted);
  padding: 0 4px;
  border-radius: 4px;
  background: var(--bg-muted);
}
.ws-task-flag {
  margin-left: auto;
  font-size: 10px;
  color: var(--warning);
}
.ws-need-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warning);
  flex: none;
}
.ws-time {
  font-size: 11px;
  color: var(--text-muted);
  flex: none;
  font-variant-numeric: tabular-nums;
}

.ws-unassigned {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 4px;
}
.ws-sub-label {
  font-size: 11px;
  color: var(--text-muted);
  padding: 2px 4px;
}
.ws-empty-hint {
  font-size: 11.5px;
  color: var(--text-muted);
  padding: 6px 8px;
  line-height: 1.5;
}

/* 底部已安装 Agent 状态栏 */
.ws-footer {
  height: 34px;
  flex: none;
  padding: 0 10px;
  border-top: 1px solid var(--border-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  background: var(--bg-rail);
}
.ws-foot-agents {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--text-muted);
  font-size: 11px;
}
.ws-foot-agents:hover {
  color: var(--text-primary);
}
.ws-foot-label {
  flex: none;
}
.ws-foot-icons {
  display: flex;
  align-items: center;
  gap: 4px;
}
.ws-foot-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  background: var(--bg-surface);
  border: 1px solid var(--border-soft);
}
.ws-foot-more {
  font-size: 10.5px;
  color: var(--text-muted);
}
.ws-foot-none {
  font-size: 11px;
  color: var(--text-muted);
}
.ws-foot-refresh {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  color: var(--text-muted);
}
.ws-foot-refresh:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.spinning {
  animation: orcaSpin 0.8s linear infinite;
}

/* 全局待审批直达条 */
.ws-approval-banner {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 7px 10px;
  border-radius: 8px;
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.28);
  color: var(--warning, #f59e0b);
  font-size: 12px;
  font-weight: 500;
  transition: background 0.14s ease;
}
.ws-approval-banner:hover {
  background: rgba(245, 158, 11, 0.2);
}

/* 项目行悬停快捷操作 */
.ws-project-row {
  position: relative;
  cursor: pointer;
}
.ws-proj-actions {
  display: none;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  flex: none;
}
.ws-project-row:hover .ws-proj-agents {
  display: none;
}
.ws-project-row:hover .ws-proj-actions {
  display: inline-flex;
}
.ws-mini-btn {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  color: var(--text-muted);
}
.ws-mini-btn:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}
.ws-mini-btn.danger:hover {
  color: var(--danger, #ef4444);
}

/* 已归档任务筛选 */
.ws-sub-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.ws-arch-toggle {
  font-size: 11px;
  color: var(--text-muted);
  padding: 1px 6px;
  border-radius: 5px;
}
.ws-arch-toggle:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

/* 新建 / 编辑项目弹窗 */
.ws-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 3500;
  background: rgba(9, 13, 22, 0.52);
  backdrop-filter: blur(4px);
  display: grid;
  place-items: center;
  padding: 16px;
}
.ws-modal {
  width: 100%;
  max-width: 460px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.ws-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.ws-modal-head h3 {
  margin: 0;
  font-size: 16px;
}
.ws-modal-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ws-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.ws-dir-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ws-switch-row {
  padding-top: 2px;
}
.ws-modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--border-soft);
}
</style>
