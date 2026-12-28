<template>
  <ToastContainer />
  <UiConfirm />

  <LoginView v-if="store.bootState === 'login'" />
  <WizardView v-else-if="store.bootState === 'wizard'" />
  <div v-else-if="store.bootState === 'ready'" class="deck-shell">
    <!-- 极简科幻网格与中心光晕 -->
    <div class="deck-bg" aria-hidden="true" />

    <!-- 顶栏 HUD -->
    <header class="deck-topbar">
      <div class="deck-brand">
        <BrandLogo :size="30" />
        <div>
          <strong>{{ deckTitle }}</strong>
          <span class="mono">N0TS COMMAND DECK</span>
        </div>
      </div>

      <div class="deck-chips">
        <span class="chip">
          <span class="status-dot" :class="store.connected ? 'online' : 'waiting'" />
          <span>{{ store.connLabel }}</span>
        </span>
        <span class="chip">
          <Activity :size="13" />
          <span>在办 {{ activeTasks.length }}</span>
        </span>
        <button
          class="chip clickable"
          type="button"
          :class="{ urgent: store.approvals.length > 0 }"
          @click="approvalDismissed = false"
        >
          <ShieldAlert :size="13" />
          <span>待确认 {{ store.approvals.length }}</span>
        </button>
        <button
          class="chip clickable"
          type="button"
          :class="{ active: browserOpen }"
          @click="browserOpen = !browserOpen"
        >
          <MonitorPlay :size="13" />
          <span>实时视窗</span>
        </button>
      </div>

      <div class="deck-right">
        <div class="clock mono">{{ clockText }}</div>
        <button class="btn ghost sm" type="button" title="语音设置" @click="voiceSettingsOpen = true">
          <Settings :size="15" />
        </button>
        <button class="btn ghost sm" type="button" title="切换主题" @click="toggleTheme">
          <Sun v-if="theme === 'dark'" :size="15" />
          <Moon v-else :size="15" />
        </button>
        <button class="btn ghost sm" type="button" title="关闭中控台" @click="closeDeck">
          <X :size="16" />
        </button>
      </div>
    </header>

    <!-- 悬浮式极简三栏 HUD：中央小球是绝对主角，左右精简辅助，无大块空白框 -->
    <div class="deck-stage">
      <!-- 左翼：后台任务 + 当前计划 + 最近工具流水 -->
      <aside class="wing left">
        <div class="wing-card card">
          <div class="hud-head">
            <span class="eyebrow mono">TASKS</span>
            <h3>后台任务</h3>
            <span class="badge accent mono">{{ activeTasks.length }}</span>
          </div>
          <div v-if="!activeTasks.length" class="muted small">队列空闲</div>
          <div v-else class="task-stack">
            <div v-for="t in activeTasks" :key="t.id" class="hud-task">
              <div class="hud-task-top">
                <span class="status-dot" :class="t.status || 'running'" />
                <strong>{{ t.title || '后台任务' }}</strong>
              </div>
              <div class="hud-task-meta">
                <span class="badge accent mono">{{ t.workerLabel || t.worker || '内置' }}</span>
                <span class="faint small">{{ sessionStatusLabel(t.status) }}</span>
              </div>
              <div class="hud-progress">
                <div class="hud-progress-bar" :class="{ indeterminate: t.status === 'running' }" />
              </div>
            </div>
          </div>
        </div>

        <div v-if="store.chat.todos.length" class="wing-card card">
          <div class="hud-head">
            <span class="eyebrow mono">PLAN</span>
            <h3>执行步骤</h3>
            <span class="badge mono">{{ store.chat.todos.length }}</span>
          </div>
          <div class="mini-list">
            <div v-for="(td, i) in store.chat.todos.slice(0, 5)" :key="i" class="mini-row">
              <span class="status-dot" :class="td.status === 'completed' ? 'online' : td.status === 'in_progress' ? 'waiting' : ''" />
              <span class="mini-text" :class="{ done: td.status === 'completed' }">{{ td.content }}</span>
            </div>
          </div>
        </div>

        <div class="wing-card card">
          <div class="hud-head">
            <span class="eyebrow mono">TOOLS</span>
            <h3>最近工具</h3>
            <span class="badge mono">{{ recentTools.length }}</span>
          </div>
          <div v-if="!recentTools.length" class="muted small">暂无近期工具调用</div>
          <div v-else class="mini-list">
            <div v-for="(tl, i) in recentTools" :key="i" class="mini-row">
              <span class="status-dot" :class="tl.ok === false ? 'error' : tl.status === 'running' ? 'waiting' : 'online'" />
              <span class="mini-text">{{ toolLabel(tl.name) }}</span>
              <span class="faint small mono">{{ tl.ms != null ? `${tl.ms}ms` : '' }}</span>
            </div>
          </div>
        </div>
      </aside>

      <!-- 正中央：J.A.R.V.I.S. 语音能量球 + 浮动实时遥测 -->
      <main class="center-hero">
        <VoiceOrb
          :phase="voicePhase"
          :engaged="Boolean(store.voice.engaged)"
          :tool-active="isToolRunning"
          :wake-word="store.voice.wakeWord"
          :level="store.voice.level"
          :spectrum="store.voice.spectrum"
          :partial="store.voice.partial"
          :last-heard="store.voice.lastHeard"
          @toggle="toggleVoicePtt"
        />

        <div class="voice-control">
          <button v-if="!store.voice.enabled" type="button" class="btn primary sm" @click="toggleVoicePtt">开启语音对话</button>
          <button v-else-if="store.voice.engaged" class="btn ghost sm" type="button" @click="toggleVoicePtt">结束对话</button>
          <span v-if="store.voice.lastError || store.voice.lastWarning" class="small" role="alert">{{ store.voice.lastError || store.voice.lastWarning }}</span>
        </div>

        <!-- 统一丝滑对话与执行流舞台：实时展示“你说的话 -> 思考/工具调用 -> 助理流式回复”，无突变跳动 -->
        <Transition name="telemetry-pop">
          <div v-if="showFlowStage" class="deck-flow-stage card" :class="{ active: hasTelemetry }" aria-live="polite">
            <Transition name="flow-item">
              <div v-if="activeUserUtterance" class="flow-user-row">
                <span class="flow-role user">你</span>
                <span class="flow-user-text">
                  {{ activeUserUtterance }}
                  <span v-if="isUserSpeakingLive" class="stream-cursor" aria-hidden="true" />
                </span>
              </div>
            </Transition>

            <Transition name="flow-item">
              <ThinkingBlock
                v-if="store.chat.thinkingText"
                :text="store.chat.thinkingText"
                :streaming="Boolean(store.chat.pending && !store.chat.streaming)"
                :default-open="true"
              />
            </Transition>

            <TransitionGroup v-if="liveSteps.length" name="step-flow" tag="div" class="telemetry-steps">
              <ToolCallCard
                v-for="step in liveSteps"
                :key="step.id"
                :name="step.name"
                :args="step.args"
                :result="step.result"
                :status="step.status"
                :ok="step.ok !== false"
                :ms="step.ms"
              />
            </TransitionGroup>

            <Transition name="flow-item">
              <div
                v-if="store.chat.pending && !displayAnswerText && !store.chat.thinkingText && !liveSteps.length"
                class="telemetry-thinking"
              >
                <span class="thinking-pulse" />
                <span>正在思考与组织回复…</span>
              </div>
            </Transition>

            <Transition name="flow-item">
              <div v-if="displayAnswerText" class="flow-assistant-row">
                <span class="flow-role ai">{{ assistantShortName }}</span>
                <div class="telemetry-reply">
                  <span>{{ displayAnswerText }}</span>
                  <span v-if="store.chat.pending" class="stream-cursor" aria-hidden="true" />
                </div>
              </div>
            </Transition>
          </div>
        </Transition>
      </main>

      <!-- 右翼：在线设备 + 语音识别流水 + 当前模型 + 待确认 -->
      <aside class="wing right">
        <div class="wing-card card">
          <div class="hud-head">
            <span class="eyebrow mono">NODES</span>
            <h3>在线设备</h3>
            <span class="badge mono">{{ store.devices.length }}</span>
          </div>
          <div class="node-list">
            <div v-for="d in store.devices" :key="d.id" class="node-item">
              <span class="status-dot" :class="d.online !== false ? 'online' : ''" />
              <span class="node-name">{{ d.name || d.id }}</span>
              <span class="faint small mono">{{ d.platform || 'desktop' }}</span>
            </div>
          </div>
        </div>

        <div class="wing-card card">
          <div class="hud-head">
            <span class="eyebrow mono">VOICE LOG</span>
            <h3>识别记录</h3>
            <span class="badge mono">{{ heardHistory.length }}</span>
          </div>
          <div v-if="!heardHistory.length" class="muted small">唤醒词：{{ store.voice.wakeWord || '小坚果' }}</div>
          <div v-else class="mini-list">
            <div v-for="(h, i) in heardHistory" :key="i" class="heard-row small">
              “{{ h.displayText || h.text || h }}”
            </div>
          </div>
        </div>

        <div class="wing-card card">
          <div class="hud-head">
            <span class="eyebrow mono">MODEL</span>
            <h3>当前引擎</h3>
          </div>
          <div class="small mono" style="color:var(--text-primary);">
            {{ currentModelLabel || '默认模型' }}
          </div>
          <div class="faint small" style="margin-top:3px;">
            权限：{{ store.chat.approvalMode === 'auto' ? '完全权限' : '需要确认' }}
          </div>
        </div>

        <div v-if="store.approvals.length" class="wing-card card urgent-card">
          <div class="hud-head">
            <span class="eyebrow mono">APPROVALS</span>
            <h3>待确认</h3>
            <span class="badge warning mono">{{ store.approvals.length }}</span>
          </div>
          <div class="ap-mini-list">
            <button
              v-for="ap in store.approvals"
              :key="ap.id"
              type="button"
              class="ap-mini-item"
              @click="approvalDismissed = false"
            >
              <ShieldAlert :size="14" />
              <span>{{ toolLabel(ap.tool) }}</span>
            </button>
          </div>
        </div>
      </aside>
    </div>

    <!-- 底部复用外层对话页面的 ChatComposer 组件 -->
    <div class="deck-composer-dock">
      <div class="deck-composer-inner">
        <ChatComposer
          :pending="store.chat.pending"
          :approval-mode="store.chat.approvalMode"
          :quick-models="store.chat.quickModels"
          :reply-to="store.chat.replyTo"
          :pending-files="store.chat.pendingFiles"
          placeholder="输入指令直接调度坚果，或按住空格说话…"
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

    <!-- 侧滑确认弹窗 -->
    <DeckApprovalSlide
      :approval="activeApproval"
      @resolved="onApprovalResolved"
      @dismiss="approvalDismissed = true"
    />

    <!-- 侧滑实时浏览器/执行预览窗 -->
    <DeckBrowserSlide
      :visible="browserOpen"
      :frame-url="browserFrame.dataUrl"
      :url="browserFrame.url"
      :active="browserFrame.active"
      :can-focus="Boolean(desktop?.focusConsoleBrowser)"
      @close="browserOpen = false"
      @focus-browser="focusBrowser"
    />

    <!-- 中控台语音设置抽屉 -->
    <DeckVoiceSettingsSlide v-model="voiceSettingsOpen" />
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue';
import { Activity, ShieldAlert, MonitorPlay, Sun, Moon, X, Settings } from 'lucide-vue-next';
import BrandLogo from '../../components/BrandLogo.vue';
import ToastContainer from '../../components/ToastContainer.vue';
import UiConfirm from '../../components/ui/UiConfirm.vue';
import ThinkingBlock from '../../components/chat/ThinkingBlock.vue';
import ToolCallCard from '../../components/chat/ToolCallCard.vue';
import ChatComposer from '../../components/chat/ChatComposer.vue';
import LoginView from '../main/LoginView.vue';
import WizardView from '../main/WizardView.vue';
import { createVoicePlayback } from '../../services/voicePlayback.js';
import { createAecMicCapture } from '../../services/aecMic.js';
import { addFiles, sendMessage, stopChat, toggleApprovalMode, changeModel, handleCommand } from '../../composables/useChatActions.js';
import VoiceOrb from './VoiceOrb.vue';
import DeckApprovalSlide from './DeckApprovalSlide.vue';
import DeckBrowserSlide from './DeckBrowserSlide.vue';
import DeckVoiceSettingsSlide from './DeckVoiceSettingsSlide.vue';

import {
  store, bootApp, refreshApprovals, subscribeSpeech, setApprovalMode,
} from '../../composables/useAppStore.js';
import { useTheme } from '../../composables/useTheme.js';
import { api } from '../../services/api.js';
import { desktop } from '../../services/desktop.js';
import { toast } from '../../composables/useToast.js';
import { fmtClock, sessionStatusLabel, toolLabel } from '../../utils/format.js';

const { theme, toggleTheme } = useTheme();
const clockText = ref(fmtClock());
const deckTitle = computed(() => {
  const name = store.harness?.profile?.name;
  return name && name !== '坚果助手' ? `${name} · 中控台` : '坚果中控台';
});
const assistantShortName = computed(() => {
  const name = store.harness?.profile?.name || '坚果';
  return name.replace(/助手$/, '') || '坚果';
});
const approvalDismissed = ref(false);
const browserOpen = ref(false);
const voiceSettingsOpen = ref(false);
const browserFrame = reactive({ dataUrl: '', url: '', active: false });

let clockTimer = null;
let frameTimer = null;
let leaseTimer = null;
let pttActive = false;
const consoleClientId = desktop?.consoleWindowPresence ? 'desktop' : `deck-${Math.random().toString(36).slice(2, 10)}`;

const playback = createVoicePlayback(consoleClientId, store.voice, (msg) => toast(msg, true));
const aecMic = createAecMicCapture({
  noiseLevel: store.voice.noiseSuppression || 'standard',
  onSpectrum: (bins) => {
    store.voice.spectrum = bins;
  },
});
const unsubscribe = subscribeSpeech(playback.receive);
const voicePhase = computed(() => {
  const voice = store.voice;
  if (store.chat.pending) return 'thinking';
  if (voice.speaking || voice.phase === 'thinking' || voice.ptt) return voice.phase;
  if (!voice.enabled) return 'off';
  if (voice.phase === 'error') return 'error';
  if (voice.lastError && !voice.running) return 'error';
  if (!voice.consoleActive) return 'paused';
  if (!voice.running || voice.phase === 'loading') return 'loading';
  return voice.engaged ? 'listening' : 'idle';
});
function collectLatestAssistantTurn() {
  const msgs = store.chat.messages || [];
  const collected = [];
  let targetRunId = '';
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.internal) continue;
    if (m.role === 'user') break;
    if (m.role !== 'assistant' || m.kind !== 'text' || !m.text) continue;
    if (!targetRunId && m.runId) targetRunId = m.runId;
    else if (targetRunId && m.runId && m.runId !== targetRunId) break;
    collected.unshift(m.text.trim());
  }
  return collected.join('\n');
}
const lastAnswer = computed(() => {
  if (store.chat.pending) return '';
  return collectLatestAssistantTurn();
});
const liveAnswerText = computed(() => {
  const committed = store.chat.pending ? collectLatestAssistantTurn() : '';
  const stream = String(store.chat.streaming || '').trim();
  return [committed, stream].filter(Boolean).join('\n');
});
const displayAnswerText = computed(() => liveAnswerText.value || lastAnswer.value);
const isUserSpeakingLive = computed(() => Boolean(store.voice.engaged && voicePhase.value === 'listening' && String(store.voice.partial || '').trim()));
const latestUserMessage = computed(() => {
  const msgs = store.chat.messages || [];
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const m = msgs[i];
    if (m.role === 'user' && m.text) return String(m.text).trim();
  }
  return '';
});
const activeUserUtterance = computed(() => {
  if (isUserSpeakingLive.value) return String(store.voice.partial || '').trim();
  return latestUserMessage.value;
});
const showFlowStage = computed(() => Boolean(hasTelemetry.value || displayAnswerText.value || isUserSpeakingLive.value));
watch(() => [store.voice.enabled, store.voice.consoleOpen, store.voice.wakeReply, store.voice.edgeRate], playback.warm);
watch(
  () => store.voice.noiseSuppression,
  (level) => {
    if (level) void aecMic.setNoiseLevel(level);
  },
);
watch(
  () => store.voice.lastDismissedAt,
  (ts) => {
    if (!ts) return;
    playback.stop();
    toast('已退出监听，回到待命');
  },
);
watch(
  () => Boolean(store.voice.enabled && store.voice.consoleOpen && store.voice.consoleActive),
  (shouldCapture) => {
    if (shouldCapture) void aecMic.start(store.voice.noiseSuppression || 'standard');
    else aecMic.stop();
  },
  { immediate: true },
);
const activeTasks = computed(() =>
  (store.liveTasks.length ? store.liveTasks : (store.chat.sessions.tasks || [])).filter((t) =>
    ['running', 'waiting', 'idle'].includes(t.status)
  )
);

const liveSteps = computed(() => store.chat.liveRun?.steps || []);
const isToolRunning = computed(() => liveSteps.value.some((s) => s.status === 'running'));
const hasTelemetry = computed(() =>
  Boolean(store.chat.pending || store.chat.thinkingText || liveSteps.value.length || store.chat.streaming)
);
const recentTools = computed(() => {
  if (liveSteps.value.length) return liveSteps.value.slice(-5).reverse();
  const list = [];
  for (let i = store.chat.messages.length - 1; i >= 0 && list.length < 5; i--) {
    const message = store.chat.messages[i];
    const tools = message?.role === 'tool' ? [message] : message?.tools || [];
    for (let j = tools.length - 1; j >= 0 && list.length < 5; j--) {
      list.push({ name: tools[j].tool || tools[j].name, ok: tools[j].ok, ms: tools[j].ms });
    }
  }
  return list;
});
const heardHistory = computed(() => (store.voice.heardHistory || []).slice(-4).reverse());
const currentModelLabel = computed(() => {
  const d = store.chat.quickModels?.default;
  return d ? `${d.provider} / ${d.model}` : '';
});

const activeApproval = computed(() => {
  if (approvalDismissed.value) return null;
  return store.approvals[0] || null;
});

watch(
  () => store.approvals.length,
  (len, prev) => {
    if (len > (prev || 0)) approvalDismissed.value = false;
  }
);

async function pollBrowserFrame() {
  try {
    if (desktop?.consoleBrowserFrame) {
      const res = await desktop.consoleBrowserFrame();
      if (res?.dataUrl) {
        browserFrame.dataUrl = res.dataUrl;
        browserFrame.url = res.status?.url || '';
        browserFrame.active = Boolean(res.status?.visible);
        if (browserFrame.active) browserOpen.value = true;
      }
    } else {
      const status = await api('/api/builtin-browser/status').catch(() => null);
      if (status?.visible) {
        browserFrame.url = status.url || '';
        browserFrame.active = true;
      }
    }
  } catch {
    /* ignore */
  }
}

let leaving = false;
let leaseSeq = 0;
async function pingConsoleLease() {
  if (store.bootState !== 'ready') return;
  const seq = ++leaseSeq;
  const native = desktop?.consoleWindowPresence?.();
  const open = !leaving && (native ? native.open === true : !document.hidden);
  const focused = open && (native ? native.focused === true : document.hasFocus());
  if (!focused) void stopPushToTalk();
  if (!open) {
    playback.stop();
    aecMic.stop();
  }
  try {
    const res = await api('/api/voice/console', {
      method: 'POST', keepalive: !open, body: { clientId: consoleClientId, open, focused },
    });
    if (seq === leaseSeq) Object.assign(store.voice, res);
  } catch (err) {
    if (open) store.voice.lastError = err.message;
  }
}
function leaveDeck() {
  leaving = true;
  void pingConsoleLease();
}
function enterDeck() {
  leaving = false;
  void pingConsoleLease();
}
watch(() => store.connected, async (connected) => {
  if (!connected) return;
  try {
    const voice = await api('/api/voice/status');
    if (voice.autoApprove !== (store.chat.approvalMode === 'auto')) {
      // 不自动增加权限，跨窗口展示本次语音服务的实际选择。
      if (voice.autoApprove) await api('/api/voice/permission', { method: 'POST', body: { autoApprove: false } });
      else setApprovalMode('ask');
    }
    if (!voice.chatEnabled || voice.directChat) {
      await api('/api/voice/config', { method: 'PUT', body: { chatEnabled: true, directChat: false } });
    }
    await pingConsoleLease();
  } catch (err) {
    toast(err.message, true);
  }
});

async function startPushToTalk() {
  if (pttActive) return;
  pttActive = true;
  try {
    await api('/api/voice/ptt', { method: 'POST', body: { action: 'start' } });
  } catch (err) {
    pttActive = false;
    toast(err.message, true);
  }
}

async function stopPushToTalk() {
  if (!pttActive) return;
  pttActive = false;
  try {
    await api('/api/voice/ptt', { method: 'POST', body: { action: 'stop' } });
  } catch {
    /* ignore */
  }
}

function onSpaceDown(e) {
  if (e.code !== 'Space' || e.repeat) return;
  if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || store.bootState !== 'ready'
    || document.activeElement?.closest('input,textarea,button,select,[contenteditable]')) return;
  e.preventDefault();
  void startPushToTalk();
}

function onSpaceUp(e) {
  if (e.code !== 'Space') return;
  if (pttActive) {
    e.preventDefault();
    void stopPushToTalk();
  }
}

async function toggleVoicePtt() {
  try {
    if (store.voice.engaged) {
      playback.stop();
      await api('/api/voice/interrupt', { method: 'POST', body: { endConversation: true } });
    } else {
      if (!store.voice.enabled) {
        await api('/api/voice/config', {
          method: 'PUT', body: { enabled: true, chatEnabled: true, directChat: false },
        });
      }
      await pingConsoleLease();
      await api('/api/voice/arm', { method: 'POST', body: { standby: true } });
    }
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => {
  void bootApp();
  clockTimer = setInterval(() => { clockText.value = fmtClock(); }, 1000);
  frameTimer = setInterval(() => { void pollBrowserFrame(); }, 1400);
  leaseTimer = setInterval(() => { void pingConsoleLease(); }, 3000);
  window.addEventListener('keydown', onSpaceDown);
  window.addEventListener('keyup', onSpaceUp);
  window.addEventListener('focus', enterDeck);
  window.addEventListener('blur', pingConsoleLease);
  window.addEventListener('pagehide', leaveDeck);
  window.addEventListener('pageshow', enterDeck);
  document.addEventListener('visibilitychange', pingConsoleLease);
});

onUnmounted(() => {
  clearInterval(clockTimer);
  clearInterval(frameTimer);
  clearInterval(leaseTimer);
  window.removeEventListener('keydown', onSpaceDown);
  window.removeEventListener('keyup', onSpaceUp);
  leaveDeck();
  unsubscribe();
  window.removeEventListener('focus', enterDeck);
  window.removeEventListener('blur', pingConsoleLease);
  window.removeEventListener('pagehide', leaveDeck);
  window.removeEventListener('pageshow', enterDeck);
  document.removeEventListener('visibilitychange', pingConsoleLease);
});

function onApprovalResolved() {
  void refreshApprovals();
}

function focusBrowser() {
  desktop?.focusConsoleBrowser?.();
}

function closeDeck() {
  leaveDeck();
  if (desktop?.closeConsole) void desktop.closeConsole();
  else window.close();
}
</script>

<style scoped>
.deck-shell {
  position: relative;
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-app);
}
.deck-bg {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background-image:
    radial-gradient(52% 52% at 50% 45%, var(--deck-glow), transparent 72%),
    linear-gradient(var(--deck-grid) 1px, transparent 1px),
    linear-gradient(90deg, var(--deck-grid) 1px, transparent 1px);
  background-size: 100% 100%, 48px 48px, 48px 48px;
}
.deck-topbar {
  position: relative;
  z-index: 10;
  height: 56px;
  flex: none;
  padding: 0 22px;
  display: flex;
  align-items: center;
  gap: 16px;
  border-bottom: 1px solid var(--border-soft);
  background: var(--bg-glass);
  backdrop-filter: blur(18px);
  -webkit-app-region: drag;
}
.deck-topbar button { -webkit-app-region: no-drag; }
.deck-topbar .deck-brand, .deck-brand > div { min-width: 0; }
.deck-brand strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.deck-right, .deck-chips { flex: none; }
@media (max-width: 880px) { .deck-topbar .clock, .deck-topbar .deck-chips > span { display: none; } }
@media (max-height: 640px) {
  .deck-shell .deck-stage { overflow-y: auto; align-items: start; }
  .deck-stage .center-hero { max-height: none; gap: 6px; }
}
.deck-brand { display: flex; align-items: center; gap: 10px; }
.deck-logo { width: 28px; height: 28px; border-radius: 8px; }
.deck-brand strong { display: block; font-size: 13.5px; line-height: 1.1; }
.deck-brand span { font-size: 9px; letter-spacing: 0.14em; color: var(--text-muted); }
.deck-chips { display: flex; align-items: center; gap: 8px; margin-left: 14px; }
.chip {
  display: inline-flex; align-items: center; gap: 6px;
  height: 27px; padding: 0 11px; border-radius: var(--radius-full);
  border: 1px solid var(--border); background: var(--bg-surface);
  font-size: 12px; color: var(--text-secondary);
}
.chip.clickable:hover { border-color: var(--accent-border); color: var(--text-primary); }
.chip.active { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }
.chip.urgent { background: var(--warning-soft); border-color: var(--warning); color: var(--warning); }
.deck-right { margin-left: auto; display: flex; align-items: center; gap: 8px; }
.clock { font-size: 13px; color: var(--text-secondary); margin-right: 6px; }

/* 主舞台：中央小球绝对居中，左右悬浮轻量辅助卡片 */
.deck-stage {
  position: relative;
  z-index: 1;
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr) 260px;
  align-items: center;
  gap: 18px;
  padding: 16px 24px 8px;
}
.wing {
  align-self: start;
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 100%;
  overflow-y: auto;
}
.wing-card {
  padding: 13px 14px;
  background: var(--bg-glass);
  backdrop-filter: blur(18px);
}
.urgent-card {
  border-color: var(--warning);
}
.center-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  min-height: 0;
  max-height: 100%;
}
.voice-control { display: flex; align-items: center; gap: 8px; overflow-wrap: anywhere; }
.voice-control:empty { display: none; }
.deck-flow-stage {
  width: min(650px, 100%);
  max-height: 240px;
  overflow-y: auto;
  padding: 13px 16px;
  background: var(--bg-glass);
  backdrop-filter: blur(20px);
  border: 1px solid var(--border-soft);
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color 0.28s ease, box-shadow 0.28s ease, transform 0.28s var(--ease-out);
}
.deck-flow-stage.active {
  border-color: var(--accent-border);
  box-shadow: var(--shadow-md);
}
.flow-user-row,
.flow-assistant-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.flow-user-row {
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-soft);
}
.flow-role {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  line-height: 1.5;
  margin-top: 1px;
}
.flow-role.user {
  background: var(--bg-muted);
  color: var(--text-secondary);
}
.flow-role.ai {
  background: var(--accent-soft);
  color: var(--accent);
}
.flow-user-text {
  font-size: 13.5px;
  color: var(--text-secondary);
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.telemetry-steps {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.telemetry-thinking {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-secondary);
}
.thinking-pulse {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  animation: pulseDot 1.1s ease-in-out infinite;
}
.stream-cursor {
  display: inline-block;
  width: 6px;
  height: 14px;
  margin-left: 4px;
  vertical-align: -2px;
  border-radius: 2px;
  background: var(--accent);
  animation: pulseDot 0.85s ease-in-out infinite;
}
@keyframes pulseDot {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.15); }
}
.telemetry-reply {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  line-height: 1.65;
  color: var(--text-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.telemetry-pop-enter-active,
.telemetry-pop-leave-active {
  transition: opacity 0.32s var(--ease-out), transform 0.32s var(--ease-out);
}
.telemetry-pop-enter-from,
.telemetry-pop-leave-to {
  opacity: 0;
  transform: translateY(12px) scale(0.985);
}
.flow-item-enter-active,
.flow-item-leave-active,
.step-flow-enter-active,
.step-flow-leave-active {
  transition: opacity 0.26s var(--ease-out), transform 0.26s var(--ease-out);
}
.flow-item-enter-from,
.flow-item-leave-to,
.step-flow-enter-from,
.step-flow-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
.step-flow-move {
  transition: transform 0.26s var(--ease-out);
}

.hud-head {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 10px;
}
.eyebrow { font-size: 9.5px; letter-spacing: 0.16em; color: var(--accent); }
.hud-head h3 { margin: 0; font-size: 13px; font-weight: 600; flex: 1; }
.task-stack, .node-list, .ap-mini-list { display: flex; flex-direction: column; gap: 8px; }
.hud-task { padding: 9px 10px; border-radius: var(--radius-sm); background: var(--bg-muted); border: 1px solid var(--border-soft); }
.hud-task-top { display: flex; align-items: center; gap: 7px; }
.hud-task-top strong { flex: 1; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hud-task-meta { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
.hud-progress { height: 2.5px; border-radius: 999px; background: var(--border); overflow: hidden; margin-top: 7px; }
.hud-progress-bar { width: 65%; height: 100%; background: var(--accent); }
.hud-progress-bar.indeterminate { animation: slideBar 1.6s ease-in-out infinite; }
@keyframes slideBar {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(180%); }
}
.node-item { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: var(--radius-xs); background: var(--bg-muted); }
.node-name { flex: 1; font-size: 12.5px; }
.mini-list { display: flex; flex-direction: column; gap: 6px; }
.mini-row { display: flex; align-items: center; gap: 7px; font-size: 12px; }
.mini-text { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini-text.done { text-decoration: line-through; color: var(--text-muted); }
.heard-row { padding: 5px 8px; border-radius: var(--radius-xs); background: var(--bg-muted); color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ap-mini-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: var(--radius-sm); background: var(--warning-soft); color: var(--warning); font-size: 12.5px; text-align: left; }

.deck-composer-dock {
  position: relative;
  z-index: 10;
  flex: none;
  padding: 6px 24px 16px;
}
.deck-composer-inner {
  max-width: 720px;
  margin: 0 auto;
}
@media (max-width: 960px) {
  .deck-stage { grid-template-columns: minmax(0, 1fr); overflow-y: auto; }
  .wing { display: none; }
}
</style>
