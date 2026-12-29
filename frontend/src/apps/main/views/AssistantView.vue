<template>
  <div class="assistant-split">
    <div class="assistant-stage">
      <!-- 顶部多会话标签栏：第一个标签固定为主助理，左侧点选的任务/会话自动作为标签页在主界面打开 -->
      <header class="stage-head">
        <div class="stage-tabs">
          <button
            type="button"
            class="stage-tab"
            :class="{ active: activeTabId === 'main' }"
            @click="switchSessionTab('main')"
          >
            <span class="status-dot" :class="store.connected ? 'online' : 'waiting'" />
            <span>{{ assistantName }}</span>
            <span v-if="activeProject" class="stage-tab-project">· {{ activeProject.name }}</span>
          </button>

          <div
            v-for="tab in openTaskTabItems"
            :key="tab.id"
            class="stage-tab"
            :class="{ active: activeTabId === tab.id }"
            @click="switchSessionTab(tab.id)"
          >
            <AgentIcon :name="tab.worker || tab.workerLabel || 'builtin'" :size="13" />
            <span class="stage-tab-title">{{ tab.title || '后台会话' }}</span>
            <span v-if="isTaskRunning(tab)" class="orca-spinner sm" />
            <button
              type="button"
              class="tab-clear"
              title="关闭标签"
              @click.stop="closeSessionTab(tab.id)"
            >
              <X :size="11" />
            </button>
          </div>

          <button
            v-if="activeProject && activeTabId === 'main'"
            type="button"
            class="stage-goal-pill"
            title="退出当前项目上下文"
            @click="setActiveProject('')"
          >
            <FolderGit2 :size="11" />
            <span>退出项目</span>
          </button>

          <button
            v-if="store.chat.goal && activeTabId === 'main'"
            type="button"
            class="stage-goal-pill"
            @click="store.chat.showGoal = true"
          >
            <Target :size="11" />
            <span>{{ store.chat.goal.status === 'paused' ? '目标已暂停' : '长期目标' }}</span>
          </button>
        </div>

        <div class="stage-tools">
          <button
            v-if="store.chat.quickModels && !store.chat.quickModels.default"
            class="stage-tool-btn warn"
            type="button"
            @click="$emit('navigate', 'models')"
          >
            配置模型
          </button>

          <button
            v-if="projectWorkdir"
            class="stage-tool-btn"
            type="button"
            :class="{ active: rightOpen && rightTab === 'diff' }"
            title="项目 Git 代码变更"
            @click="toggleRight('diff')"
          >
            <GitBranch :size="14" />
          </button>

          <button
            v-if="projectWorkdir"
            class="stage-tool-btn"
            type="button"
            :class="{ active: rightOpen && rightTab === 'files' }"
            title="项目文件树与代码"
            @click="toggleRight('files')"
          >
            <FolderCode :size="14" />
          </button>

          <button
            v-if="isDesktop"
            class="stage-tool-btn"
            type="button"
            :class="{ active: rightOpen && rightTab === 'browser' }"
            title="侧边内置浏览器"
            @click="toggleRight('browser')"
          >
            <Globe :size="14" />
          </button>
        </div>
      </header>

      <!-- 主助理对话流（activeTabId === 'main'） -->
      <template v-if="activeTabId === 'main'">
      <div ref="chatListRef" class="chat-stream" @scroll="onChatScroll">
        <div class="chat-inner">
          <div v-if="store.chat.hasMore" class="load-more">
            <button class="btn ghost sm" type="button" @click="loadOlder">加载更早消息</button>
          </div>

          <div v-if="!store.chat.messages.length && !store.chat.pending" class="chat-empty">
            <div class="empty-logo">
              <BrandLogo :size="40" />
            </div>
            <h3>随时下达指令，我来统筹分配</h3>
            <p class="empty-desc">
              告诉我目标，或直接指定本机已安装的 CLI Agent（Claude Code、Codex、DeepSeek 等）去执行，右侧可实时查看各项目运行实况。
            </p>

            <!-- 本机已检测到的 CLI Agent 快捷展示 -->
            <div v-if="installedWorkers.length" class="empty-agents">
              <span class="empty-agents-label">本机已就绪：</span>
              <span v-for="w in installedWorkers.slice(0, 6)" :key="w.id" class="empty-agent-chip">
                <AgentIcon :name="w.id" :size="13" />
                <span>{{ w.name }}</span>
              </span>
            </div>

            <div class="quick-prompts">
              <button
                v-for="q in quickPrompts"
                :key="q"
                type="button"
                class="prompt-chip"
                @click="sendMessage(q)"
              >
                {{ q }}
              </button>
            </div>
          </div>

          <template v-for="item in displayItems" :key="item.key">
            <ToolTimelineCard
              v-if="item.type === 'tool-group'"
              :steps="item.steps"
            />
            <ChatMessage
              v-else
              :message="item.msg"
              :turn-meta="turnMetaFor(item.msg)"
              :grouped-prev="isGroupedWith(item.idx - 1, item.idx)"
              :grouped-next="isGroupedWith(item.idx, item.idx + 1)"
              :hide-turn-header="hasEarlierBubbleInRun(item.idx)"
              @reply="(m) => (store.chat.replyTo = m)"
              @preview-image="(src) => $emit('preview-image', src)"
              @open-session="(id) => openInMonitor(id)"
              @quick-send="sendMessage"
            />
          </template>

          <TodoPlanCard :todos="store.chat.todos" />

          <LiveRunPanel
            :live-run="store.chat.liveRun"
            :streaming="store.chat.streaming"
            :thinking-text="store.chat.thinkingText"
            :activity="store.chat.activity"
            :pending="store.chat.pending"
          />

          <!-- 内联审批卡片 -->
          <div v-for="ap in store.chat.sessionApprovals" :key="ap.id" class="inline-approval">
            <div class="inline-ap-head">
              <ShieldAlert :size="15" class="warn-ic" />
              <strong>{{ toolLabel(ap.tool) }} 需要你的允许</strong>
            </div>
            <div class="mono small muted">{{ approvalDetailText(ap) }}</div>
            <div class="inline-ap-actions">
              <button class="btn ghost sm" type="button" @click="decideApproval(ap.id, false)">拒绝</button>
              <button class="btn sm" type="button" @click="decideApproval(ap.id, true, 'session')">本对话都允许</button>
              <button class="btn primary sm" type="button" @click="decideApproval(ap.id, true, 'once')">仅这次</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 浮动运行中任务胶囊（参考 Orca Composer 上方 `≡ 2 running ^`） -->
      <div v-if="activeTasks.length" class="floating-running-wrap">
        <button
          type="button"
          class="floating-running-pill"
          @click="openRunningMonitor"
        >
          <span class="orca-spinner sm" />
          <span class="tabular">{{ activeTasks.length }} 个任务运行中</span>
          <ChevronUp :size="12" />
        </button>
      </div>

      <!-- 底部输入区 -->
      <div class="composer-wrap">
        <div class="composer-inner">
          <ChatComposer
            :pending="store.chat.pending"
            :approval-mode="store.chat.approvalMode"
            :quick-models="store.chat.quickModels"
            :reply-to="store.chat.replyTo"
            :pending-files="store.chat.pendingFiles"
            @send="sendMessage"
            @stop="stopChat"
            @add-files="addFiles"
            @remove-file="(i) => store.chat.pendingFiles.splice(i, 1)"
            @clear-reply="store.chat.replyTo = null"
            @toggle-approval-mode="toggleApprovalMode"
            @change-model="changeModel"
            @command="handleCommand"
          />
        </div>
      </div>
      </template>

      <!-- 任务 / Agent 独立标签页视图（宽敞主舞台直连该执行器，支持实时插话） -->
      <template v-else-if="activeTaskObj">
        <div class="task-tab-banner">
          <div class="task-tab-meta">
            <AgentIcon :name="activeTaskObj.worker || activeTaskObj.workerLabel || 'builtin'" :size="15" />
            <strong>{{ activeTaskObj.workerLabel || activeTaskObj.worker || '内置执行器' }}</strong>
            <span class="badge">{{ sessionStatusLabel(activeTaskObj.status) }}</span>
            <span v-if="activeTaskObj.device" class="muted small mono">{{ activeTaskObj.device }}</span>
          </div>
          <div class="task-tab-actions">
            <button
              v-if="activeTaskObj.status === 'review'"
              class="btn primary sm"
              type="button"
              @click="acceptCurrentTask"
            >
              确认完成
            </button>
            <button
              v-if="isTaskRunning(activeTaskObj)"
              class="btn danger sm"
              type="button"
              @click="stopCurrentTask"
            >
              停止任务
            </button>
            <button class="btn ghost sm" type="button" @click="loadActiveTaskMessages">刷新</button>
          </div>
        </div>

        <div ref="taskStreamRef" class="chat-stream">
          <div class="chat-inner">
            <div v-if="activeTaskObj.objective" class="task-objective-card">
              <div class="task-obj-label">任务目标</div>
              <div class="task-obj-text">{{ activeTaskObj.objective }}</div>
            </div>

            <div v-if="taskMsgsLoading && !taskDisplayItems.length" class="muted small" style="padding:20px 0;text-align:center;">
              正在加载会话记录…
            </div>

            <template v-for="item in taskDisplayItems" :key="item.key">
              <ToolTimelineCard
                v-if="item.type === 'tool-group'"
                :steps="item.steps"
              />
              <ChatMessage
                v-else
                :message="item.msg"
                @preview-image="(src) => $emit('preview-image', src)"
                @open-session="(id) => openInMonitor(id)"
              />
            </template>

            <div v-if="isTaskRunning(activeTaskObj)" class="task-live-row">
              <span class="orca-spinner sm" />
              <span class="muted small">{{ activeTaskObj.lastLine || '正在执行中…' }}</span>
            </div>
          </div>
        </div>

        <div class="composer-wrap">
          <div class="composer-inner">
            <div class="task-interject-box card">
              <input
                v-model="taskInterject"
                class="task-interject-input"
                placeholder="向该执行器补充要求或直接接管对话（Enter 发送）…"
                @keydown.enter.exact.prevent="sendTaskInterject"
              />
              <button
                class="btn primary sm"
                type="button"
                :disabled="taskSending || !taskInterject.trim()"
                @click="sendTaskInterject"
              >
                发送
              </button>
            </div>
          </div>
        </div>
      </template>
    </div>

    <!-- 右侧按项目上下文动态展示：文件 / Git 变更 / 内置浏览器（支持自动平滑滑出） -->
    <Transition name="rp-slide">
      <RightMonitorPanel
        v-if="rightOpen"
        v-model:active-tab="rightTab"
        v-model:width="rightWidth"
        :project-workdir="projectWorkdir"
        @close="rightOpen = false"
        @preview-image="(src) => $emit('preview-image', src)"
      />
    </Transition>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted, onActivated, onDeactivated } from 'vue';
import { Activity, Target, Globe, ShieldAlert, FolderCode, ChevronUp, FolderGit2, X, GitBranch } from 'lucide-vue-next';
import { addFiles, sendMessage, stopChat, toggleApprovalMode, changeModel, handleCommand } from '../../../composables/useChatActions.js';
import { desktop, isDesktop } from '../../../services/desktop.js';
import { useKeepScroll } from '../../../composables/useKeepScroll.js';
import BrandLogo from '../../../components/BrandLogo.vue';
import AgentIcon from '../../../components/AgentIcon.vue';
import ChatMessage from '../../../components/chat/ChatMessage.vue';
import ToolTimelineCard from '../../../components/chat/ToolTimelineCard.vue';
import LiveRunPanel from '../../../components/chat/LiveRunPanel.vue';
import TodoPlanCard from '../../../components/chat/TodoPlanCard.vue';
import ChatComposer from '../../../components/chat/ChatComposer.vue';
import RightMonitorPanel from '../../../components/chat/RightMonitorPanel.vue';
import {
  store, loadOlderChat, refreshApprovals, focusTask, setActiveProject, setApprovalMode, refreshLive, refreshSessions,
} from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { toolLabel, approvalDetailText, sessionStatusLabel } from '../../../utils/format.js';

defineEmits(['open-task', 'preview-image', 'navigate']);

const chatListRef = ref(null);
const taskStreamRef = ref(null);
const rightOpen = ref(false);
const rightTab = ref('browser');
const rightWidth = ref(480);

// 主舞台多会话标签页状态：'main' 固定为第 1 个标签，左侧点击任务时作为可关闭标签页打开
const activeTabId = ref('main');
const openTaskTabIds = ref([]);
const taskMessages = ref([]);
const taskMsgsLoading = ref(false);
const taskInterject = ref('');
const taskSending = ref(false);

const allTasksMap = computed(() => {
  const map = new Map();
  for (const t of store.chat.sessions.tasks || []) map.set(t.id, t);
  for (const t of store.liveTasks || []) map.set(t.id, { ...(map.get(t.id) || {}), ...t });
  return map;
});

const openTaskTabItems = computed(() =>
  openTaskTabIds.value
    .map((id) => allTasksMap.value.get(id) || { id, title: '后台会话', status: 'idle', worker: 'builtin' })
);

const activeTaskObj = computed(() =>
  activeTabId.value === 'main' ? null : (allTasksMap.value.get(activeTabId.value) || null)
);

function isTaskRunning(t) {
  return ['running', 'waiting'].includes(t?.status);
}

function switchSessionTab(id) {
  activeTabId.value = id || 'main';
  focusTask(activeTabId.value === 'main' ? '' : activeTabId.value);
}

function openSessionTab(taskId) {
  if (!taskId || taskId === 'main') {
    switchSessionTab('main');
    return;
  }
  if (!openTaskTabIds.value.includes(taskId)) {
    openTaskTabIds.value = [...openTaskTabIds.value, taskId];
  }
  activeTabId.value = taskId;
}

function closeSessionTab(taskId) {
  const idx = openTaskTabIds.value.indexOf(taskId);
  openTaskTabIds.value = openTaskTabIds.value.filter((id) => id !== taskId);
  if (activeTabId.value === taskId) {
    const next = openTaskTabIds.value[Math.max(0, idx - 1)] || 'main';
    switchSessionTab(next);
  }
}

async function loadActiveTaskMessages() {
  const sid = activeTabId.value;
  if (!sid || sid === 'main') {
    taskMessages.value = [];
    return;
  }
  taskMsgsLoading.value = true;
  try {
    const data = await api(`/api/chat/messages?sid=${encodeURIComponent(sid)}&limit=60`);
    if (activeTabId.value !== sid) return;
    taskMessages.value = Array.isArray(data.messages) ? data.messages : [];
    await nextTick();
    if (taskStreamRef.value) taskStreamRef.value.scrollTop = taskStreamRef.value.scrollHeight;
  } catch { /* ignore */ }
  finally { taskMsgsLoading.value = false; }
}

async function sendTaskInterject() {
  const sid = activeTabId.value;
  const text = taskInterject.value.trim();
  if (!sid || sid === 'main' || !text || taskSending.value) return;
  taskSending.value = true;
  try {
    await api('/api/chat/messages', {
      method: 'POST',
      body: { sid, text, interrupt: false, autoApprove: store.chat.approvalMode === 'auto' },
    });
    taskInterject.value = '';
    await loadActiveTaskMessages();
    void refreshLive();
  } catch (err) {
    toast(err.message || '发送失败', true);
  } finally {
    taskSending.value = false;
  }
}

async function acceptCurrentTask() {
  const sid = activeTabId.value;
  if (!sid || sid === 'main') return;
  try {
    await api(`/api/sessions/${encodeURIComponent(sid)}/review`, {
      method: 'POST',
      body: { decision: 'accept', note: '用户确认完成' },
    });
    toast('已确认完成');
    void refreshLive();
    void refreshSessions();
  } catch (err) {
    toast(err.message || '操作失败', true);
  }
}

async function stopCurrentTask() {
  const sid = activeTabId.value;
  if (!sid || sid === 'main') return;
  try {
    await api(`/api/sessions/${encodeURIComponent(sid)}/cancel`, { method: 'POST', body: {} });
    toast('已发送停止指令');
    void refreshLive();
    void refreshSessions();
  } catch (err) {
    toast(err.message || '停止失败', true);
  }
}

const taskDisplayItems = computed(() => {
  const list = taskMessages.value || [];
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const msg = list[i];
    const isToolOnly = msg && (msg.role === 'tool' || msg.kind === 'tool');
    if (isToolOnly) {
      const step = {
        id: msg.id || `ttool-${i}`,
        name: msg.tool || msg.name || 'tool',
        args: msg.args || {},
        result: msg.result ?? msg.text,
        status: msg.ok === false ? 'failed' : 'done',
        ok: msg.ok !== false,
        ms: msg.ms,
      };
      const prev = out[out.length - 1];
      if (prev && prev.type === 'tool-group') prev.steps.push(step);
      else out.push({ type: 'tool-group', key: `ttg-${step.id}`, steps: [step] });
    } else {
      out.push({ type: 'msg', key: msg.id || `tm-${i}`, msg, idx: i });
    }
  }
  return out;
});

function toggleRight(tab) {
  if (rightOpen.value && rightTab.value === tab) {
    rightOpen.value = false;
  } else {
    rightTab.value = tab;
    if ((tab === 'files' || tab === 'diff') && rightWidth.value < 540) rightWidth.value = 560;
    rightOpen.value = true;
  }
}

function openInMonitor(taskId) {
  openSessionTab(taskId || '');
  focusTask(taskId || '');
}

function openRunningMonitor() {
  if (activeTasks.value.length) openInMonitor(activeTasks.value[0].id);
}

// 从左侧边栏点击任意任务/会话时，直接在主舞台顶部作为标签页打开，不再挤到右侧窄栏
watch(
  () => store.focusedTaskId,
  (id) => {
    if (id) openSessionTab(id);
    else activeTabId.value = 'main';
  }
);

watch(
  () => [activeTabId.value, store.chat.taskRevision[activeTabId.value]],
  ([sid]) => {
    if (sid && sid !== 'main') void loadActiveTaskMessages();
    else taskMessages.value = [];
  },
  { immediate: true }
);

const assistantName = computed(() => store.harness?.profile?.name || '坚果助手');
const currentModelName = computed(() => store.chat.quickModels?.default?.model || '');
const activeProject = computed(() =>
  (store.projects || []).find((p) => p.id === store.activeProjectId) || null
);
// 只有绑定了真实项目工作目录时，才在右侧展示「文件」和「Git 变更」
const projectWorkdir = computed(() => String(activeProject.value?.workdir || '').trim());
watch(projectWorkdir, (dir) => {
  if (!dir && rightOpen.value && (rightTab.value === 'diff' || rightTab.value === 'files')) {
    rightOpen.value = false;
  }
});
const installedWorkers = computed(() =>
  (store.workers || []).filter((w) => !w.builtin && w.installed)
);

const activeTasks = computed(() =>
  (store.liveTasks.length ? store.liveTasks : (store.chat.sessions.tasks || [])).filter(
    (t) => (!t.parentId || t.parentId === 'main') && ['running', 'waiting'].includes(t.status)
  )
);

const quickPrompts = [
  '帮我看看当前工作区有哪些项目和待办',
  '检查一下当前在线设备和可用的 CLI Agent',
  '帮我拆解一个开发任务并分配给合适的模型执行',
];

const runMetaMap = computed(() => {
  const map = new Map();
  for (const m of store.chat.messages || []) {
    if (!m?.runId) continue;
    const prev = map.get(m.runId) || { runMs: 0, model: '', toolCount: 0, usage: null };
    if (m.runMs || m.elapsedMs) prev.runMs = Math.max(prev.runMs, Number(m.runMs || m.elapsedMs || 0));
    if (m.model) prev.model = m.model;
    if (m.toolCount) prev.toolCount = Math.max(prev.toolCount, Number(m.toolCount));
    if (m.role === 'tool' || m.kind === 'tool') prev.toolCount = Math.max(prev.toolCount, (prev._countedTools || 0) + 1), prev._countedTools = (prev._countedTools || 0) + 1;
    if (m.usage) prev.usage = m.usage;
    map.set(m.runId, prev);
  }
  return map;
});

function turnMetaFor(msg) {
  if (!msg?.runId) return null;
  return runMetaMap.value.get(msg.runId) || null;
}

// 将连续的独立工具调用消息聚合成「极简时间线卡片」，避免满屏散落裸命令
const displayItems = computed(() => {
  const list = store.chat.messages || [];
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const msg = list[i];
    const isToolOnly = msg && (msg.role === 'tool' || msg.kind === 'tool');
    if (isToolOnly) {
      const step = {
        id: msg.id || `tool-${i}`,
        name: msg.tool || msg.name || 'tool',
        args: msg.args || {},
        result: msg.result ?? msg.text,
        status: msg.ok === false ? 'failed' : 'done',
        ok: msg.ok !== false,
        ms: msg.ms,
      };
      const prev = out[out.length - 1];
      if (prev && prev.type === 'tool-group') {
        prev.steps.push(step);
      } else {
        out.push({ type: 'tool-group', key: `tg-${step.id}`, steps: [step] });
      }
    } else {
      out.push({ type: 'msg', key: msg.id || `m-${i}`, msg, idx: i });
    }
  }
  return out;
});

function hasEarlierBubbleInRun(idx) {
  const list = store.chat.messages;
  const cur = list[idx];
  if (!cur || cur.role !== 'assistant' || !cur.runId) return false;
  for (let i = idx - 1; i >= 0; i -= 1) {
    const prev = list[i];
    if (prev && prev.role === 'assistant' && prev.kind !== 'tool' && prev.runId === cur.runId) {
      return true;
    }
  }
  return false;
}

function isGroupedWith(aIdx, bIdx) {
  const list = store.chat.messages;
  const a = list[aIdx];
  const b = list[bIdx];
  if (!a || !b) return false;
  if (a.role !== 'assistant' || b.role !== 'assistant') return false;
  if (a.runId !== b.runId || a.roundtable || b.roundtable || a.taskCard || b.taskCard) return false;
  const ta = new Date(a.at || a.createdAt || 0).getTime();
  const tb = new Date(b.at || b.createdAt || 0).getTime();
  return Math.abs(tb - ta) <= 120_000;
}

function scrollToBottom() {
  nextTick(() => {
    const el = chatListRef.value;
    if (el) el.scrollTop = el.scrollHeight;
  });
}

// 切换页面再切回「对话」时，精准保留主对话流与任务对话流的滚动条位置
useKeepScroll(chatListRef);
useKeepScroll(taskStreamRef);

watch(
  () => [store.chat.messages.at(-1)?.id, store.chat.streaming, store.chat.liveRun?.steps?.length],
  (_, old) => {
    const el = chatListRef.value;
    if (!old?.[0] || !el || el.scrollHeight - el.scrollTop - el.clientHeight < 110) scrollToBottom();
  }
);

async function loadOlder() {
  const el = chatListRef.value;
  if (!el || store.chat.loadingOlder) return;
  const offset = el.scrollHeight - el.scrollTop;
  try {
    await loadOlderChat();
    await nextTick();
    el.scrollTop = el.scrollHeight - offset;
  } catch (err) { toast(err.message, true); }
}

function onChatScroll(e) {
  if (e.target.scrollTop < 24 && store.chat.hasMore) void loadOlder();
}

async function decideApproval(id, approve, scope = 'once') {
  try {
    await api('/api/chat/approve', { method: 'POST', body: { id, approve, scope } });
    if (approve && scope === 'session') {
      setApprovalMode('auto');
    }
    await refreshApprovals();
  } catch (err) {
    toast(err.message, true);
  }
}

let unsubBuiltinBrowser = null;
onMounted(() => {
  // 初次进入软件若有历史消息，默认滚动到最底部
  if (store.chat.messages.length) {
    scrollToBottom();
    requestAnimationFrame(() => scrollToBottom());
  }
  if (isDesktop && desktop?.onBuiltinBrowser) {
    unsubBuiltinBrowser = desktop.onBuiltinBrowser((ev) => {
      if (!ev) return;
      // AI 调用内置浏览器时，自动平滑滑出右侧边栏并切到浏览器标签页
      if (ev.type === 'open' || ev.type === 'ai-action') {
        rightTab.value = 'browser';
        if (!rightOpen.value) rightOpen.value = true;
      }
    });
  }
});

onDeactivated(() => {
  // 切去其他页面时隐藏原生内置浏览器视图，避免遮挡其他页面
  if (isDesktop) void desktop?.builtinBrowser?.hide?.();
});

onActivated(() => {
  // 切回对话页时，若右侧浏览器栏原本开着，通知窗口重新校准贴合
  if (isDesktop && rightOpen.value && rightTab.value === 'browser') {
    nextTick(() => window.dispatchEvent(new Event('resize')));
  }
});

onUnmounted(() => {
  if (typeof unsubBuiltinBrowser === 'function') {
    unsubBuiltinBrowser();
    unsubBuiltinBrowser = null;
  }
});
</script>

<style scoped>
.assistant-split {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  overflow: hidden;
}
.rp-slide-enter-active,
.rp-slide-leave-active {
  transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.18s ease;
}
.rp-slide-enter-from,
.rp-slide-leave-to {
  transform: translateX(36px);
  opacity: 0;
}
.assistant-stage {
  flex: 1;
  min-width: 280px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg-app);
  position: relative;
  overflow: hidden;
}

/* 顶部极简 Tab 栏（40px） */
.stage-head {
  height: 40px;
  flex: none;
  padding: 0 12px;
  border-bottom: 1px solid var(--border-soft);
  background: var(--bg-app);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.stage-tabs {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.stage-tabs::-webkit-scrollbar {
  display: none;
}
.stage-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 27px;
  padding: 0 10px;
  border-radius: 7px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-primary);
  font-weight: 500;
  flex: none;
  white-space: nowrap;
}
.stage-tab-title {
  white-space: nowrap;
}
.stage-tab-ctx {
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 220px;
}
.tab-clear {
  display: grid;
  place-items: center;
  color: var(--text-muted);
  margin-left: 2px;
}
.tab-clear:hover {
  color: var(--text-primary);
}
.stage-goal-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--working-soft);
  color: var(--working);
  font-size: 11px;
  font-weight: 500;
}

.stage-tools {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.stage-tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  color: var(--text-muted);
  font-size: 12px;
  white-space: nowrap;
  flex: none;
  transition: background 0.12s ease, color 0.12s ease;
}
.stage-tool-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.stage-tool-btn.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
}
.stage-tool-btn.warn {
  color: var(--warning);
  background: var(--warning-soft);
}
.tool-badge {
  font-size: 10.5px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--working-soft);
  color: var(--working);
  font-weight: 600;
}

/* 对话消息流 */
.chat-stream {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable both-edges;
  padding: 22px clamp(12px, 3vw, 36px) 20px;
}
.chat-inner {
  max-width: 760px;
  min-height: 100%;
  margin: 0 auto;
  width: 100%;
  display: flex;
  flex-direction: column;
}
.load-more {
  display: flex;
  justify-content: center;
  margin-bottom: 16px;
}

.chat-empty {
  margin: auto 0;
  padding: 16px 16px 36px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
}
.empty-logo {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  display: grid;
  place-items: center;
  margin-bottom: 4px;
}
.chat-empty h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  color: var(--text-primary);
}
.empty-desc {
  margin: 0;
  max-width: 480px;
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.6;
}
.empty-agents {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 6px;
}
.empty-agents-label {
  font-size: 11.5px;
  color: var(--text-muted);
}
.empty-agent-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  font-size: 11.5px;
  color: var(--text-secondary);
}

.quick-prompts {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  margin-top: 10px;
}
.prompt-chip {
  padding: 7px 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 12.5px;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.prompt-chip:hover {
  background: var(--bg-hover);
  border-color: var(--border-strong);
  color: var(--text-primary);
}

/* 内联审批卡片 */
.inline-approval {
  margin: 10px 0 14px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--bg-surface);
  border: 1px solid var(--warning-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.inline-ap-head {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
}
.warn-ic { color: var(--warning); }
.inline-ap-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

/* 浮动运行中任务胶囊 */
.floating-running-wrap {
  display: flex;
  justify-content: center;
  padding: 4px 16px 0;
}
.floating-running-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 26px;
  padding: 0 11px;
  border-radius: 999px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  color: var(--text-primary);
  font-size: 11.5px;
  font-weight: 500;
  transition: background 0.14s ease, border-color 0.14s ease;
}
.floating-running-pill:hover {
  background: var(--bg-hover);
  border-color: var(--border-strong);
}

/* 底部输入区 */
.composer-wrap {
  flex: none;
  padding: 10px 36px 18px;
  background: var(--bg-app);
}
.composer-inner {
  max-width: 760px;
  margin: 0 auto;
  width: 100%;
}
.stage-tab-title {
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.stage-tab-project {
  font-size: 11px;
  color: var(--text-muted);
}
.task-tab-banner {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 36px;
  border-bottom: 1px solid var(--border-soft);
  background: var(--bg-surface);
}
.task-tab-meta,
.task-tab-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.task-objective-card {
  margin-bottom: 18px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--bg-surface);
  border: 1px solid var(--border-soft);
}
.task-obj-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 4px;
}
.task-obj-text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-secondary);
}
.task-live-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 0;
}
.task-interject-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 14px;
}
.task-interject-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  outline: none;
  color: var(--text-primary);
  font-size: 13.5px;
}

@media (max-width: 900px) {
  .chat-stream { padding: 18px 16px 12px; }
  .composer-wrap { padding: 8px 16px 14px; }
}
</style>
