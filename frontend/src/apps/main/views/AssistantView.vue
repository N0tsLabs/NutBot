<template>
  <div class="assistant-split">
    <div class="assistant-stage">
      <header class="stage-head">
        <div class="stage-title">
          <span class="status-dot" :class="store.connected ? 'online' : 'waiting'" />
          <h2>{{ assistantName }}</h2>
          <span class="badge">{{ store.connected ? '在线' : '重连中' }}</span>
          <button v-if="store.chat.goal" class="badge accent" @click="store.chat.showGoal = true">
            <Target :size="11" /> {{ store.chat.goal.status === 'paused' ? '目标已暂停' : '长期目标' }}
          </button>
        </div>

        <div class="stage-tools">
          <button v-if="store.chat.quickModels && !store.chat.quickModels.default" class="btn ghost sm" @click="$emit('navigate', 'models')">配置模型</button>
          <span v-if="currentModelLabel" class="faint small mono stage-model">{{ currentModelLabel }}</span>
          <button
            class="btn ghost sm"
            type="button"
            :class="{ 'tool-active': workbenchOpen && workbenchTab === 'files' }"
            title="文件树与代码查看"
            @click="toggleWorkbench('files')"
          >
            <FolderCode :size="15" />
            <span>文件</span>
          </button>
          <button
            v-if="isDesktop"
            class="btn ghost sm"
            type="button"
            :class="{ 'tool-active': workbenchOpen && workbenchTab === 'browser' }"
            title="侧边内置浏览器"
            @click="toggleWorkbench('browser')"
          >
            <Globe :size="15" />
            <span>内置浏览器</span>
          </button>
        </div>
      </header>

    <!-- 对话消息流（始终与唯一主助理沟通） -->
    <div ref="chatListRef" class="chat-stream" @scroll="onChatScroll">
      <div class="chat-inner">
        <div v-if="store.chat.hasMore" class="load-more">
          <button class="btn ghost sm" type="button" @click="loadOlder">加载更早消息</button>
        </div>

        <div v-if="!store.chat.messages.length && !store.chat.pending" class="chat-empty">
          <BrandLogo :size="60" />
          <h3>随时和我说任何事</h3>
          <p class="muted small">
            我是你的个人助理，所有设备共享同一份记忆。复杂任务我会自己拆出去给合适的设备或引擎执行，再向你汇报结果。
          </p>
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

        <ChatMessage
          v-for="(msg, idx) in store.chat.messages"
          :key="msg.id || idx"
          :message="msg"
          :grouped-prev="isGroupedWith(idx - 1, idx)"
          :grouped-next="isGroupedWith(idx, idx + 1)"
          @reply="(m) => (store.chat.replyTo = m)"
          @preview-image="(src) => $emit('preview-image', src)"
          @open-session="(id) => $emit('open-task', id)"
          @quick-send="sendMessage"
        />

        <TodoPlanCard :todos="store.chat.todos" />

        <LiveRunPanel
          :live-run="store.chat.liveRun"
          :streaming="store.chat.streaming"
          :thinking-text="store.chat.thinkingText"
          :activity="store.chat.activity"
          :pending="store.chat.pending"
        />

        <!-- 内联审批卡片 -->
        <div v-for="ap in store.chat.sessionApprovals" :key="ap.id" class="inline-approval card">
          <div class="inline-ap-head">
            <ShieldAlert :size="16" class="warn-ic" />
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

    <!-- 后台正在执行的委托任务条（不离开主对话，点开即用抽屉查看） -->
    <div v-if="activeTasks.length" class="delegated-bar">
      <div class="delegated-inner">
        <span class="faint small">后台执行中：</span>
        <button
          v-for="t in activeTasks"
          :key="t.id"
          type="button"
          class="delegated-pill"
          @click="$emit('open-task', t.id)"
        >
          <span class="status-dot" :class="t.status || 'running'" />
          <span class="delegated-title">{{ t.title || '后台任务' }}</span>
          <span class="delegated-engine mono">{{ t.workerLabel || t.worker || '内置' }}</span>
        </button>
      </div>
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
    </div>

    <!-- 右侧可挤压式工作侧边栏：文件树、代码查看器、内置浏览器 -->
    <AssistantWorkbench
      v-if="workbenchOpen"
      :visible="workbenchOpen"
      v-model:active-tab="workbenchTab"
      v-model:width="workbenchWidth"
      @close="workbenchOpen = false"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { addFiles, sendMessage, stopChat, toggleApprovalMode, changeModel, handleCommand } from '../../../composables/useChatActions.js';
import { isDesktop } from '../../../services/desktop.js';
import { Target, Globe, ShieldAlert, FolderCode } from 'lucide-vue-next';
import BrandLogo from '../../../components/BrandLogo.vue';
import ChatMessage from '../../../components/chat/ChatMessage.vue';
import LiveRunPanel from '../../../components/chat/LiveRunPanel.vue';
import TodoPlanCard from '../../../components/chat/TodoPlanCard.vue';
import ChatComposer from '../../../components/chat/ChatComposer.vue';
import AssistantWorkbench from '../../../components/chat/AssistantWorkbench.vue';
import {
  store, loadOlderChat, refreshApprovals,
} from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { toolLabel, approvalDetailText } from '../../../utils/format.js';

const emit = defineEmits(['open-task', 'preview-image', 'navigate']);

const chatListRef = ref(null);
const workbenchOpen = ref(false);
const workbenchTab = ref('files');
const workbenchWidth = ref(480);

function toggleWorkbench(tab) {
  if (workbenchOpen.value && workbenchTab.value === tab) {
    workbenchOpen.value = false;
  } else {
    workbenchTab.value = tab;
    workbenchOpen.value = true;
  }
}

const assistantName = computed(() => store.harness?.profile?.name || '坚果助手');
const currentModelLabel = computed(() => {
  const d = store.chat.quickModels?.default;
  return d ? `${d.model} · ${d.provider}` : '';
});

const activeTasks = computed(() =>
  (store.liveTasks.length ? store.liveTasks : (store.chat.sessions.tasks || [])).filter(
    (t) => (!t.parentId || t.parentId === 'main') && ['running', 'waiting', 'review'].includes(t.status)
  )
);

const quickPrompts = [
  '帮我看看当前工作区有什么文件',
  '记住我以后代码都优先用 TypeScript',
  '帮我检查一下当前有哪些在线设备和可用模型',
];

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
    await refreshApprovals();
  } catch (err) {
    toast(err.message, true);
  }
}
</script>

<style scoped>
.assistant-split {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  overflow: hidden;
}
.assistant-stage {
  flex: 1;
  min-width: 360px;
  height: 100%;
  display: flex;
  flex-direction: column;
}
.stage-model {
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tool-active {
  background: var(--accent-soft) !important;
  color: var(--accent) !important;
}
.stage-head {
  height: 52px;
  flex: none;
  padding: 0 22px;
  border-bottom: 1px solid var(--border-soft);
  background: var(--bg-glass);
  backdrop-filter: blur(12px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.stage-title {
  display: flex;
  align-items: center;
  gap: 9px;
}
.stage-title h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}
.stage-tools {
  display: flex;
  align-items: center;
  gap: 10px;
}
.chat-stream {
  flex: 1;
  overflow-y: auto;
  padding: 16px 22px;
}
.chat-inner {
  max-width: 820px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
}
.load-more {
  text-align: center;
  margin-bottom: 10px;
}
.chat-empty {
  padding: 72px 20px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
}
.empty-logo {
  width: 54px;
  height: 54px;
  border-radius: 15px;
}
.chat-empty h3 {
  margin: 4px 0 0;
  font-size: 18px;
}
.chat-empty p {
  max-width: 460px;
  margin: 0;
}
.quick-prompts {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 12px;
}
.prompt-chip {
  padding: 7px 14px;
  border-radius: var(--radius-full);
  border: 1px solid var(--border);
  background: var(--bg-surface);
  font-size: 12.5px;
  color: var(--text-secondary);
  transition: border-color 0.15s ease, color 0.15s ease;
}
.prompt-chip:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.inline-approval {
  padding: 12px 14px;
  margin-top: 10px;
  border-color: var(--warning);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.inline-ap-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.warn-ic { color: var(--warning); }
.inline-ap-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.delegated-bar {
  flex: none;
  padding: 4px 22px 0;
}
.delegated-inner {
  max-width: 820px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.delegated-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: var(--radius-full);
  border: 1px solid var(--accent-border);
  background: var(--accent-soft);
  font-size: 12px;
  color: var(--text-primary);
}
.delegated-pill:hover {
  filter: brightness(1.05);
}
.delegated-engine {
  font-size: 10.5px;
  color: var(--accent);
}
.composer-wrap {
  flex: none;
  padding: 10px 22px 16px;
}
.composer-inner {
  max-width: 820px;
  margin: 0 auto;
}
</style>
