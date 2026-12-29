<template>
  <aside class="right-panel" :style="{ width: `${width}px` }">
    <div class="rp-resizer" title="拖拽调整宽度" @mousedown="startResize" />

    <!-- 顶栏 Tab（实况监控 / 文件 / 内置浏览器） -->
    <header class="rp-header">
      <div class="rp-tabs">
        <button
          v-if="hasProjectContext"
          type="button"
          class="rp-tab"
          :class="{ active: activeTab === 'diff' }"
          @click="$emit('update:activeTab', 'diff')"
        >
          <GitBranch :size="13" />
          <span>变更</span>
          <span v-if="diffFiles.length" class="rp-count tabular">{{ diffFiles.length }}</span>
        </button>
        <button
          v-if="hasProjectContext"
          type="button"
          class="rp-tab"
          :class="{ active: activeTab === 'files' }"
          @click="$emit('update:activeTab', 'files')"
        >
          <FolderCode :size="13" />
          <span>文件</span>
        </button>
        <button
          v-if="isDesktop"
          type="button"
          class="rp-tab"
          :class="{ active: activeTab === 'browser' }"
          @click="$emit('update:activeTab', 'browser')"
        >
          <Globe :size="13" />
          <span>浏览器</span>
        </button>
      </div>

      <button class="rp-ic-btn" type="button" title="收起右侧面板" @click="$emit('close')">
        <PanelRightClose :size="14" />
      </button>
    </header>

    <!-- Tab 1：项目与模型实时监控（参考 Orca 右侧 Worker 分屏） -->
    <div v-if="activeTab === 'monitor'" class="rp-monitor">
      <!-- 任务切换标签条（有多个任务时可快速切换） -->
      <div v-if="scopedTasks.length" class="rp-task-tabs">
        <button
          type="button"
          class="rp-task-chip"
          :class="{ active: !selectedTask }"
          @click="selectTask('')"
        >
          总览 ({{ scopedTasks.length }})
        </button>
        <button
          v-for="t in scopedTasks.slice(0, 6)"
          :key="t.id"
          type="button"
          class="rp-task-chip"
          :class="{ active: selectedTask?.id === t.id }"
          @click="selectTask(t.id)"
        >
          <AgentIcon :name="t.worker || t.workerLabel || 'builtin'" :size="12" />
          <span class="rp-chip-title">{{ t.title || '任务' }}</span>
          <span v-if="isRunning(t)" class="orca-spinner sm" />
        </button>
      </div>

      <!-- 模式 A：聚焦某个运行中/已选中的 Worker 任务（Orca Worker Pane 风格） -->
      <div v-if="selectedTask" class="worker-pane">
        <div class="wp-head">
          <div class="wp-head-left">
            <span class="wp-badge">Worker</span>
            <AgentIcon :name="selectedTask.worker || selectedTask.workerLabel || 'builtin'" :size="14" />
            <strong class="wp-name">{{ selectedTask.workerLabel || selectedTask.worker || '内置执行器' }}</strong>
            <span v-if="selectedTask.device" class="wp-device">{{ selectedTask.device }}</span>
          </div>
          <div class="wp-head-actions">
            <button
              v-if="isRunning(selectedTask)"
              class="wp-btn danger"
              type="button"
              title="停止任务"
              @click="stopFocusedTask"
            >
              <Square :size="10" fill="currentColor" /> 停止
            </button>
            <button class="rp-ic-btn" type="button" title="刷新实况" @click="loadTaskMessages">
              <RefreshCw :size="12" :class="{ spinning: loadingMsgs }" />
            </button>
            <button class="rp-ic-btn" type="button" title="返回总览" @click="selectTask('')">
              <X :size="13" />
            </button>
          </div>
        </div>

        <div class="wp-objective">
          <span class="wp-obj-label">Task</span>
          <span class="wp-obj-title">{{ selectedTask.title || '后台任务' }}</span>
          <span v-if="isRunning(selectedTask)" class="orca-spinner sm" />
          <span v-else class="wp-status-tag">{{ sessionStatusLabel(selectedTask.status) }}</span>
        </div>

        <div v-if="selectedTask.objective" class="wp-obj-desc">
          {{ selectedTask.objective }}
        </div>

        <!-- Worker 实时对话与工具流 -->
        <div ref="workerStreamRef" class="wp-stream">
          <div v-if="loadingMsgs && !taskMessages.length" class="wp-empty">
            <span class="orca-spinner" />
            <span>正在读取执行实况…</span>
          </div>
          <div v-else-if="!taskMessages.length" class="wp-empty">
            等待该执行器输出进度…
          </div>
          <ChatMessage
            v-for="(m, idx) in taskMessages"
            :key="m.id || idx"
            :message="m"
            @preview-image="(src) => $emit('preview-image', src)"
            @open-session="(id) => selectTask(id)"
            @quick-send="(txt) => (interject = txt)"
          />
          <div v-if="isRunning(selectedTask)" class="wp-live-working">
            <span class="orca-spinner sm" />
            <span>{{ selectedTask.lastLine || '正在执行中…' }}</span>
          </div>
        </div>

        <!-- Worker 独立插话输入框（参考 Orca 右侧 Worker 独立 composer） -->
        <form v-if="!selectedTask.archived" class="wp-composer" @submit.prevent="sendInterjection">
          <input
            v-model="interject"
            class="wp-input"
            placeholder="向该执行器补充要求或插话…"
          />
          <button class="wp-send" type="submit" :disabled="!interject.trim() || sendingInterject" title="发送">
            <ArrowUp :size="13" :stroke-width="2.2" />
          </button>
        </form>
      </div>

      <!-- 模式 B：项目/全局实时运行总览 -->
      <div v-else class="rp-overview">
        <!-- 当前选中项目信息卡片 -->
        <div v-if="activeProject" class="ov-project-card">
          <div class="ov-proj-top">
            <FolderGit2 :size="14" class="ov-proj-ic" />
            <strong>{{ activeProject.name }}</strong>
            <span class="ov-badge">{{ activeProject.status || 'active' }}</span>
          </div>
          <p v-if="activeProject.description" class="ov-proj-desc">{{ activeProject.description }}</p>
          <div v-if="activeProject.workdir" class="ov-proj-dir mono">{{ activeProject.workdir }}</div>
          <div v-if="activeProject.agents?.length" class="ov-agent-row">
            <span v-for="ag in activeProject.agents" :key="ag.id || ag.worker" class="ov-agent-chip">
              <AgentIcon :name="ag.worker || ag.workerName" :size="12" />
              <span>{{ ag.workerName || ag.worker }}</span>
              <span v-if="ag.role" class="ov-agent-role">· {{ ag.role }}</span>
            </span>
          </div>
        </div>

        <!-- 实时运行中的任务卡片列表 -->
        <section class="ov-section">
          <div class="ov-sec-head">
            <span>{{ activeProject ? '该项目执行实况' : '全项目实时执行监控' }}</span>
            <span class="ov-sec-count tabular">{{ runningCount }} 运行中</span>
          </div>

          <div v-if="scopedTasks.length" class="ov-task-cards">
            <button
              v-for="task in scopedTasks"
              :key="task.id"
              type="button"
              class="ov-task-card"
              :class="{ running: isRunning(task) }"
              @click="selectTask(task.id)"
            >
              <div class="ov-tc-top">
                <AgentIcon :name="task.worker || task.workerLabel || 'builtin'" :size="15" />
                <strong class="ov-tc-title">{{ task.title || '后台任务' }}</strong>
                <span v-if="isRunning(task)" class="orca-spinner sm" />
                <span v-else class="ov-tc-status">{{ sessionStatusLabel(task.status) }}</span>
              </div>
              <div class="ov-tc-meta">
                <span>{{ task.workerLabel || task.worker || '内置执行器' }}</span>
                <span v-if="task.device">· {{ task.device }}</span>
                <span class="ov-tc-time tabular">{{ fmtTime(task.updatedAt || task.createdAt) }}</span>
              </div>
              <div v-if="task.lastLine || task.objective" class="ov-tc-preview">
                {{ task.lastLine || task.objective }}
              </div>
            </button>
          </div>

        <div v-else class="ov-empty">
            <Activity :size="20" class="ov-empty-ic" />
            <div class="ov-empty-title">当前没有正在执行的后台任务</div>
            <div class="ov-empty-desc">
              在中间向助理下达任务，或输入 @ 指定本机已安装的 CLI Agent 执行后，实况会实时展示在这里。
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- Tab 2：Git 变更 Diff 视图（参考 Orca Git integration） -->
    <div v-else-if="activeTab === 'diff'" class="rp-diff">
      <div class="diff-head">
        <div class="diff-branch">
          <GitBranch :size="13" class="diff-ic" />
          <span class="mono">{{ diffBranch || '工作区' }}</span>
        </div>
        <button class="rp-ic-btn" type="button" title="刷新变更" @click="loadDiff">
          <RefreshCw :size="12" :class="{ spinning: diffLoading }" />
        </button>
      </div>

      <div v-if="!hasProjectContext" class="ov-empty" style="margin:12px;">
        <GitBranch :size="18" class="ov-empty-ic" />
        <div class="ov-empty-title">尚未关联项目仓库</div>
        <div class="ov-empty-desc">新建或选择一个绑定本地目录的项目后，可在此查看该项目的 Git 变更与文件 Diff。</div>
      </div>

      <div v-else-if="!diffIsGit && !diffLoading" class="ov-empty" style="margin:12px;">
        <GitBranch :size="18" class="ov-empty-ic" />
        <div class="ov-empty-title">当前项目目录尚未初始化 Git 仓库</div>
        <div class="ov-empty-desc">初始化后即可追踪每个文件的代码改动与分支状态。</div>
        <button class="btn primary sm" type="button" :disabled="initingGit" style="margin-top:6px;" @click="initGitRepo">
          {{ initingGit ? '初始化中…' : '初始化 Git 仓库' }}
        </button>
      </div>

      <div v-else-if="!diffFiles.length && !diffLoading" class="ov-empty" style="margin:12px;">
        <GitBranch :size="18" class="ov-empty-ic" />
        <div class="ov-empty-title">工作区很干净，暂无未提交变更</div>
      </div>

      <div v-else class="diff-body">
        <div class="diff-file-list">
          <button
            v-for="f in diffFiles"
            :key="f.path"
            type="button"
            class="diff-file-row"
            :class="{ active: selectedDiffFile === f.path }"
            @click="selectDiffFile(f.path)"
          >
            <span class="diff-status" :class="`st-${f.status === '?' ? 'U' : f.status}`">{{ f.status }}</span>
            <span class="diff-fname mono" :title="f.path">{{ f.path.split('/').pop() }}</span>
            <span class="diff-stats mono tabular">
              <span v-if="f.added" class="st-add">+{{ f.added }}</span>
              <span v-if="f.deleted" class="st-del">-{{ f.deleted }}</span>
            </span>
          </button>
        </div>

        <div v-if="selectedDiffFile" class="diff-code-wrap">
          <div class="diff-code-bar mono">{{ selectedDiffFile }}</div>
          <div class="diff-code-scroll mono">
            <div
              v-for="(line, i) in diffLines"
              :key="i"
              class="diff-line"
              :class="diffLineClass(line)"
            >{{ line || ' ' }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Tab 3 & 4：复用现有的文件树 / 内置浏览器组件 -->
    <AssistantWorkbench
      v-else
      class="embedded-workbench"
      :visible="true"
      :active-tab="activeTab"
      :width="width"
      embedded
      @update:active-tab="(t) => $emit('update:activeTab', t)"
      @update:width="(w) => $emit('update:width', w)"
      @close="$emit('close')"
    />
  </aside>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import {
  Activity, FolderCode, Globe, PanelRightClose, RefreshCw, Square, X, ArrowUp, FolderGit2, GitBranch,
} from 'lucide-vue-next';
import AgentIcon from '../AgentIcon.vue';
import ChatMessage from './ChatMessage.vue';
import AssistantWorkbench from './AssistantWorkbench.vue';
import { store, focusTask, refreshLive, refreshSessions } from '../../composables/useAppStore.js';
import { isDesktop } from '../../services/desktop.js';
import { api } from '../../services/api.js';
import { toast } from '../../composables/useToast.js';
import { fmtTime, sessionStatusLabel } from '../../utils/format.js';

const props = defineProps({
  activeTab: { type: String, default: 'browser' },
  width: { type: Number, default: 420 },
  projectWorkdir: { type: String, default: '' },
});

const emit = defineEmits(['update:activeTab', 'update:width', 'close', 'preview-image']);
const initingGit = ref(false);
const effectiveWorkdir = computed(() => String(props.projectWorkdir || activeProject.value?.workdir || '').trim());
const hasProjectContext = computed(() => Boolean(effectiveWorkdir.value));

async function initGitRepo() {
  if (!effectiveWorkdir.value || initingGit.value) return;
  initingGit.value = true;
  try {
    await api('/api/workspace/git-init', { method: 'POST', body: { workdir: effectiveWorkdir.value } });
    toast('已初始化 Git 仓库');
    await loadDiff('');
  } catch (err) {
    toast(err.message || '初始化失败', true);
  } finally {
    initingGit.value = false;
  }
}

const taskMessages = ref([]);
const loadingMsgs = ref(false);
const interject = ref('');
const sendingInterject = ref(false);
const workerStreamRef = ref(null);

/* ---------------- Git 变更 Diff ---------------- */
const diffLoading = ref(false);
const diffIsGit = ref(true);
const diffBranch = ref('');
const diffFiles = ref([]);
const selectedDiffFile = ref('');
const diffText = ref('');

const diffLines = computed(() => (diffText.value ? diffText.value.split(/\r?\n/) : []));

function diffLineClass(line) {
  if (line.startsWith('+++') || line.startsWith('---')) return 'is-meta';
  if (line.startsWith('@@')) return 'is-hunk';
  if (line.startsWith('+')) return 'is-add';
  if (line.startsWith('-')) return 'is-del';
  return '';
}

async function loadDiff(file = selectedDiffFile.value) {
  if (!effectiveWorkdir.value) {
    diffIsGit.value = false;
    diffBranch.value = '';
    diffFiles.value = [];
    diffText.value = '';
    return;
  }
  diffLoading.value = true;
  try {
    const params = new URLSearchParams();
    params.set('workdir', effectiveWorkdir.value);
    if (file) params.set('file', file);
    const res = await api(`/api/workspace/diff?${params.toString()}`);
    diffIsGit.value = Boolean(res?.isGit);
    diffBranch.value = res?.branch || '';
    diffFiles.value = Array.isArray(res?.files) ? res.files : [];
    if (file && diffFiles.value.some((f) => f.path === file)) {
      diffText.value = res?.diff || '';
    } else if (diffFiles.value.length && !file) {
      selectedDiffFile.value = diffFiles.value[0].path;
      const first = await api(`/api/workspace/diff?${new URLSearchParams({
        workdir: effectiveWorkdir.value,
        file: selectedDiffFile.value,
      }).toString()}`);
      diffText.value = first?.diff || '';
    } else {
      diffText.value = '';
    }
  } catch {
    diffFiles.value = [];
    diffText.value = '';
  } finally {
    diffLoading.value = false;
  }
}

function selectDiffFile(path) {
  selectedDiffFile.value = path;
  void loadDiff(path);
}

watch(
  () => [props.activeTab, effectiveWorkdir.value],
  ([tab]) => {
    if (tab === 'diff') void loadDiff(selectedDiffFile.value);
  },
  { immediate: true }
);

const activeProject = computed(() =>
  (store.projects || []).find((p) => p.id === store.activeProjectId) || null
);

const installedWorkers = computed(() =>
  (store.workers || []).filter((w) => !w.builtin && w.installed)
);

const allTasks = computed(() => {
  const map = new Map();
  for (const t of store.chat.sessions.tasks || []) map.set(t.id, t);
  for (const t of store.liveTasks || []) map.set(t.id, { ...(map.get(t.id) || {}), ...t });
  return [...map.values()]
    .filter((t) => t.id !== 'main' && !t.archived)
    .sort((a, b) => {
      const ra = isRunning(a) ? 1 : 0;
      const rb = isRunning(b) ? 1 : 0;
      if (ra !== rb) return rb - ra;
      return new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
    });
});

const scopedTasks = computed(() => {
  if (!activeProject.value) return allTasks.value.slice(0, 12);
  const linked = new Set((activeProject.value.sessions || []).map((s) => s.id));
  return allTasks.value.filter((t) => linked.has(t.id) || t.projectId === activeProject.value.id);
});

const runningCount = computed(() => scopedTasks.value.filter(isRunning).length);

const selectedTask = computed(() => {
  if (!store.focusedTaskId) return null;
  return allTasks.value.find((t) => t.id === store.focusedTaskId) || null;
});

function isRunning(t) {
  return ['running', 'waiting'].includes(t?.status);
}

function selectTask(id) {
  focusTask(id || '');
}

async function loadTaskMessages() {
  const sid = store.focusedTaskId;
  if (!sid) {
    taskMessages.value = [];
    return;
  }
  loadingMsgs.value = true;
  try {
    const data = await api(`/api/chat/messages?sid=${encodeURIComponent(sid)}&limit=50`);
    if (store.focusedTaskId !== sid) return;
    taskMessages.value = Array.isArray(data.messages) ? data.messages : [];
    await nextTick();
    if (workerStreamRef.value) {
      workerStreamRef.value.scrollTop = workerStreamRef.value.scrollHeight;
    }
  } catch {
    /* ignore */
  } finally {
    loadingMsgs.value = false;
  }
}

watch(
  () => [store.focusedTaskId, store.chat.taskRevision[store.focusedTaskId]],
  ([sid]) => {
    if (sid) void loadTaskMessages();
    else taskMessages.value = [];
  },
  { immediate: true }
);

async function sendInterjection() {
  const sid = store.focusedTaskId;
  const text = interject.value.trim();
  if (!sid || !text || sendingInterject.value) return;
  sendingInterject.value = true;
  try {
    await api('/api/chat/messages', {
      method: 'POST',
      body: { sid, text, interrupt: false, autoApprove: store.chat.approvalMode === 'auto' },
    });
    interject.value = '';
    await loadTaskMessages();
    void refreshLive();
  } catch (err) {
    toast(err.message || '发送失败', true);
  } finally {
    sendingInterject.value = false;
  }
}

async function stopFocusedTask() {
  const sid = store.focusedTaskId;
  if (!sid) return;
  try {
    await api('/api/chat/stop', { method: 'POST', body: { sid } });
    toast('已请求停止该任务');
    void refreshLive();
    void refreshSessions();
  } catch (err) {
    toast(err.message || '停止失败', true);
  }
}

function startResize(e) {
  const startX = e.clientX;
  const startW = props.width;
  const onMove = (ev) => {
    const next = Math.min(920, Math.max(320, startW + (startX - ev.clientX)));
    emit('update:width', next);
  };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}
</script>

<style scoped>
.right-panel {
  position: relative;
  flex: none;
  min-width: 280px;
  max-width: min(780px, 52vw);
  height: 100%;
  background: var(--bg-sidebar);
  border-left: 1px solid var(--border-soft);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.rp-resizer {
  position: absolute;
  left: -3px;
  top: 0;
  bottom: 0;
  width: 6px;
  cursor: col-resize;
  z-index: 15;
}
.rp-resizer:hover {
  background: var(--border-strong);
}

.rp-header {
  height: 40px;
  flex: none;
  padding: 0 10px;
  border-bottom: 1px solid var(--border-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.rp-tabs {
  display: flex;
  align-items: center;
  gap: 3px;
}
.rp-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-muted);
  transition: background 0.12s ease, color 0.12s ease;
}
.rp-tab:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.rp-tab.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
  font-weight: 500;
}
.rp-count {
  padding: 0 5px;
  border-radius: 999px;
  background: var(--working-soft);
  color: var(--working);
  font-size: 10.5px;
  font-weight: 600;
}

.rp-ic-btn {
  width: 24px;
  height: 24px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  color: var(--text-muted);
}
.rp-ic-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.rp-monitor {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.rp-task-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--border-soft);
  overflow-x: auto;
  flex: none;
}
.rp-task-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 25px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 11.5px;
  flex: none;
  max-width: 148px;
}
.rp-task-chip:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.rp-task-chip.active {
  background: var(--bg-elevated);
  border-color: var(--border);
  color: var(--text-primary);
  font-weight: 500;
}
.rp-chip-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Worker 实况分屏（Orca Worker Pane 风格） */
.worker-pane {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.wp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-soft);
  background: var(--bg-surface);
}
.wp-head-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.wp-badge {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--accent);
  color: var(--accent-fg);
}
.wp-name {
  font-size: 12.5px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wp-device {
  font-size: 10.5px;
  color: var(--text-muted);
  padding: 0 5px;
  border-radius: 4px;
  background: var(--bg-muted);
}
.wp-head-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.wp-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: 5px;
  font-size: 11px;
}
.wp-btn.danger {
  background: var(--danger-soft);
  color: var(--danger);
}

.wp-objective {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-soft);
  font-size: 12px;
}
.wp-obj-label {
  font-size: 10.5px;
  color: var(--text-muted);
  flex: none;
}
.wp-obj-title {
  flex: 1;
  min-width: 0;
  color: var(--text-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wp-status-tag {
  font-size: 10.5px;
  color: var(--text-muted);
  flex: none;
}
.wp-obj-desc {
  padding: 6px 12px;
  font-size: 11.5px;
  color: var(--text-muted);
  border-bottom: 1px solid var(--border-soft);
  line-height: 1.5;
}

.wp-stream {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  background: var(--bg-app);
}
.wp-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 36px 12px;
  font-size: 12px;
  color: var(--text-muted);
}
.wp-live-working {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 4px 0 8px;
}

.wp-composer {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-top: 1px solid var(--border-soft);
  background: var(--bg-sidebar);
}
.wp-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12.5px;
}
.wp-input:focus {
  outline: none;
  border-color: var(--border-strong);
}
.wp-send {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--accent-fg);
  display: grid;
  place-items: center;
  flex: none;
}
.wp-send:disabled {
  opacity: 0.3;
}

/* 总览模式 */
.rp-overview {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.ov-project-card {
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ov-proj-top {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}
.ov-proj-ic { color: var(--text-muted); }
.ov-badge {
  margin-left: auto;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--bg-elevated);
  color: var(--text-muted);
}
.ov-proj-desc {
  margin: 0;
  font-size: 12px;
  color: var(--text-secondary);
}
.ov-proj-dir {
  font-size: 11px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ov-agent-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding-top: 2px;
}
.ov-agent-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-soft);
  font-size: 11px;
  color: var(--text-body);
}
.ov-agent-role {
  color: var(--text-muted);
}

.ov-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ov-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
}
.ov-sec-count {
  font-size: 11px;
}

.ov-task-cards {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ov-task-card {
  width: 100%;
  padding: 9px 11px;
  border-radius: 9px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.ov-task-card:hover {
  background: var(--bg-hover);
  border-color: var(--border-strong);
}
.ov-task-card.running {
  border-color: var(--working-track);
}
.ov-tc-top {
  display: flex;
  align-items: center;
  gap: 7px;
}
.ov-tc-title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ov-tc-status {
  font-size: 10.5px;
  color: var(--text-muted);
}
.ov-tc-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--text-muted);
}
.ov-tc-time {
  margin-left: auto;
}
.ov-tc-preview {
  font-size: 11.5px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ov-empty {
  padding: 28px 14px;
  border-radius: 9px;
  border: 1px dashed var(--border);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
}
.ov-empty-ic {
  color: var(--text-muted);
  opacity: 0.6;
}
.ov-empty-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-secondary);
}
.ov-empty-desc {
  font-size: 11.5px;
  color: var(--text-muted);
  line-height: 1.55;
}

.ov-workers-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.ov-worker-pill {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 9px;
  border-radius: 7px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
}
.ov-wp-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.ov-wp-info strong {
  font-size: 11.5px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ov-wp-info span {
  font-size: 10px;
  color: var(--text-muted);
}
.ov-wp-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warning);
  flex: none;
}
.ov-wp-dot.ready {
  background: var(--success);
}

.embedded-workbench {
  flex: 1;
  width: 100% !important;
  border-left: none !important;
}
.embedded-workbench :deep(.wb-resizer),
.embedded-workbench :deep(.wb-header) {
  display: none;
}

.spinning {
  animation: orcaSpin 0.8s linear infinite;
}

/* Git 变更 Diff 视图 */
.rp-diff {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.diff-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 12px;
  border-bottom: 1px solid var(--border-soft);
  background: var(--bg-surface);
  font-size: 12px;
}
.diff-branch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-primary);
}
.diff-ic { color: var(--text-muted); }
.diff-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.diff-file-list {
  max-height: 36%;
  overflow-y: auto;
  padding: 6px 8px;
  border-bottom: 1px solid var(--border-soft);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.diff-file-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 8px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-secondary);
  text-align: left;
}
.diff-file-row:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.diff-file-row.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
}
.diff-status {
  width: 15px;
  font-size: 11px;
  font-weight: 700;
  text-align: center;
  flex: none;
}
.st-M { color: var(--warning); }
.st-A, .st-U { color: var(--success); }
.st-D { color: var(--danger); }
.diff-fname {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.diff-stats {
  display: inline-flex;
  gap: 5px;
  font-size: 11px;
  flex: none;
}
.st-add { color: var(--success); }
.st-del { color: var(--danger); }
.diff-code-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-app);
}
.diff-code-bar {
  padding: 5px 12px;
  font-size: 11px;
  color: var(--text-muted);
  border-bottom: 1px solid var(--border-soft);
  background: var(--bg-surface);
}
.diff-code-scroll {
  flex: 1;
  overflow: auto;
  padding: 6px 0;
  font-size: 11.5px;
  line-height: 1.55;
}
.diff-line {
  padding: 0 12px;
  white-space: pre;
  color: var(--text-secondary);
}
.diff-line.is-add {
  background: rgba(43, 172, 118, 0.14);
  color: #8ee5be;
}
.diff-line.is-del {
  background: rgba(224, 86, 91, 0.14);
  color: #f59da1;
}
.diff-line.is-hunk {
  color: var(--link);
  background: var(--bg-surface);
}
.diff-line.is-meta {
  color: var(--text-muted);
}
</style>
