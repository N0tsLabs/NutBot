<template>
  <div class="assistant-stage">
    <header class="stage-head">
      <div class="stage-title">
        <span class="status-dot" :class="store.connected ? 'online' : 'waiting'" />
        <h2>{{ assistantName }}</h2>
        <span class="badge">{{ store.connected ? '在线' : '重连中' }}</span>
        <span v-if="store.chat.goal" class="badge accent">
          <Target :size="11" /> {{ store.chat.goal.title || '长期目标' }}
        </span>
      </div>

      <div class="stage-tools">
        <span v-if="currentModelLabel" class="faint small mono">{{ currentModelLabel }}</span>
        <button class="btn ghost sm" type="button" @click="$emit('open-browser')">
          <Globe :size="15" />
          <span>内置浏览器</span>
        </button>
      </div>
    </header>

    <!-- 对话消息流（始终与唯一主助理沟通） -->
    <div ref="chatListRef" class="chat-stream" @scroll="onChatScroll">
      <div class="chat-inner">
        <div v-if="store.chat.hasMore" class="load-more">
          <button class="btn ghost sm" type="button" @click="loadOlderChat">加载更早消息</button>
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
          :plan-mode="store.chat.planMode"
          :approval-mode="store.chat.approvalMode"
          :quick-models="store.chat.quickModels"
          :reply-to="store.chat.replyTo"
          :pending-files="store.chat.pendingFiles"
          @send="sendMessage"
          @stop="stopChat"
          @add-files="addFiles"
          @remove-file="(i) => store.chat.pendingFiles.splice(i, 1)"
          @clear-reply="store.chat.replyTo = null"
          @toggle-plan="togglePlanMode"
          @toggle-approval-mode="toggleApprovalMode"
          @change-model="changeModel"
          @command="handleSlashCommand"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { Target, Globe, ShieldAlert } from 'lucide-vue-next';
import BrandLogo from '../../../components/BrandLogo.vue';
import ChatMessage from '../../../components/chat/ChatMessage.vue';
import LiveRunPanel from '../../../components/chat/LiveRunPanel.vue';
import TodoPlanCard from '../../../components/chat/TodoPlanCard.vue';
import ChatComposer from '../../../components/chat/ChatComposer.vue';
import {
  store, loadOlderChat, setApprovalMode, refreshApprovals,
} from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { toolLabel, approvalDetailText } from '../../../utils/format.js';

const emit = defineEmits(['open-task', 'open-browser', 'preview-image', 'navigate']);

const chatListRef = ref(null);
const assistantName = computed(() => store.harness?.profile?.name || '坚果助手');
const currentModelLabel = computed(() => {
  const d = store.chat.quickModels?.default;
  return d ? `${d.provider} / ${d.model}` : '';
});

const activeTasks = computed(() =>
  (store.liveTasks.length ? store.liveTasks : (store.chat.sessions.tasks || [])).filter(
    (t) => !t.parentId && ['running', 'waiting', 'review'].includes(t.status)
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
  if (a.roundtable || b.roundtable || a.taskCard || b.taskCard) return false;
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
  () => [store.chat.messages.length, store.chat.streaming, store.chat.liveRun?.steps?.length],
  () => scrollToBottom()
);

function onChatScroll(e) {
  if (e.target.scrollTop < 24 && store.chat.hasMore) {
    void loadOlderChat();
  }
}

function addFiles(files) {
  for (const file of files) {
    const reader = new FileReader();
    reader.onload = () => {
      store.chat.pendingFiles.push({
        name: file.name,
        type: file.type,
        dataUrl: reader.result,
      });
    };
    reader.readAsDataURL(file);
  }
}

async function sendMessage(text) {
  const content = String(text || '').trim();
  if (!content && !store.chat.pendingFiles.length) return;
  const files = [...store.chat.pendingFiles];
  const replyTo = store.chat.replyTo;
  store.chat.pendingFiles = [];
  store.chat.replyTo = null;
  store.chat.pending = true;
  try {
    await api('/api/chat/messages', {
      method: 'POST',
      body: {
        sessionId: 'main',
        text: content,
        approvalMode: store.chat.approvalMode,
        ...(replyTo?.id ? { replyTo: replyTo.id } : {}),
        ...(files.length ? { attachments: files } : {}),
      },
    });
  } catch (err) {
    store.chat.pending = false;
    toast(err.message, true);
  }
}

async function stopChat() {
  try {
    await api('/api/chat/stop', { method: 'POST', body: { sessionId: 'main' } });
    toast('已请求停止当前回合');
  } catch (err) {
    toast(err.message, true);
  }
}

async function togglePlanMode() {
  const next = !store.chat.planMode;
  try {
    await api('/api/plan', { method: 'POST', body: { sessionId: 'main', planMode: next } });
    store.chat.planMode = next;
    toast(next ? '已开启计划模式' : '已退出计划模式');
  } catch (err) {
    toast(err.message, true);
  }
}

function toggleApprovalMode() {
  const next = store.chat.approvalMode === 'auto' ? 'ask' : 'auto';
  setApprovalMode(next);
  api('/api/voice/permission', { method: 'POST', body: { autoApprove: next === 'auto' } }).catch(() => {});
  toast(next === 'auto' ? '本轮工具调用将自动批准' : '工具调用会先询问你');
}

async function changeModel({ provider, model }) {
  try {
    await api('/api/models/default', { method: 'POST', body: { provider, model } });
    if (store.chat.quickModels) store.chat.quickModels.default = { provider, model };
    toast(`已切换到 ${model}`);
  } catch (err) {
    toast(err.message, true);
  }
}

async function handleSlashCommand(cmd) {
  if (cmd === 'plan') return togglePlanMode();
  if (cmd === 'permission') return toggleApprovalMode();
  if (cmd === 'stop') return stopChat();
  if (cmd === 'goal') return emit('navigate', 'tasks');
  if (cmd === 'compact') {
    try {
      await api('/api/chat/compact', { method: 'POST', body: { sessionId: 'main' } });
      toast('对话上下文已压缩');
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }
  if (cmd === 'clear') {
    try {
      await api('/api/chat/clear', { method: 'POST', body: { sessionId: 'main' } });
      store.chat.messages = [];
      toast('对话已清空（记忆保留）');
    } catch (err) {
      toast(err.message, true);
    }
  }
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
.assistant-stage {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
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
