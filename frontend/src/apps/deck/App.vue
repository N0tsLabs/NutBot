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
      <!-- 左翼：活跃项目 + CLI 引擎矩阵 + 后台任务 + 最近工具 -->
      <aside class="wing left">
        <div class="wing-card card hud-frame">
          <div class="hud-head">
            <span class="eyebrow mono">PROJECTS</span>
            <h3>活跃项目</h3>
            <span class="badge mono">{{ activeProjects.length }}</span>
          </div>
          <div v-if="!activeProjects.length" class="muted small">暂无项目 · 可口述建项</div>
          <div v-else class="mini-list">
            <div v-for="p in activeProjects.slice(0, 4)" :key="p.id" class="proj-hud-row">
              <span v-if="projectRunningCount(p)" class="orca-spinner sm" />
              <span v-else class="status-dot online" />
              <span class="mini-text">{{ p.name }}</span>
              <span v-if="p.agents?.length" class="hud-agent-icons">
                <AgentIcon v-for="ag in p.agents.slice(0, 3)" :key="ag.id || ag.worker" :name="ag.worker || ag.workerName" :size="12" />
              </span>
            </div>
          </div>
        </div>

        <div class="wing-card card hud-frame">
          <div class="hud-head">
            <span class="eyebrow mono">AGENTS</span>
            <h3>引擎矩阵</h3>
            <span class="badge mono">{{ installedWorkers.length }}</span>
          </div>
          <div v-if="!installedWorkers.length" class="muted small">仅内置执行器就绪</div>
          <div v-else class="agent-matrix">
            <div
              v-for="w in installedWorkers.slice(0, 8)"
              :key="w.id"
              class="agent-cell"
              :class="{ busy: busyWorkerIds.has(w.id) }"
              :title="`${w.name}${w.version ? ' ' + w.version : ''}`"
            >
              <AgentIcon :name="w.id" :size="13" />
              <span class="agent-cell-name">{{ shortAgentName(w.name) }}</span>
              <span v-if="busyWorkerIds.has(w.id)" class="orca-spinner sm" />
            </div>
          </div>
        </div>

        <div class="wing-card card hud-frame">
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

        <div v-if="!store.voice.enabled || store.voice.engaged || store.voice.lastError || store.voice.lastWarning" class="voice-control">
          <button v-if="!store.voice.enabled" type="button" class="btn primary sm" @click="toggleVoicePtt">开启语音对话</button>
          <button v-else-if="store.voice.engaged" class="btn ghost sm end-btn" type="button" @click="toggleVoicePtt">结束对话</button>
          <span v-if="store.voice.lastError || store.voice.lastWarning" class="small" role="alert">{{ store.voice.lastError || store.voice.lastWarning }}</span>
        </div>

        <!-- 极简四态悬浮字幕流：刚打开空白 → 唤醒听你说 → 正在处理 → AI 回复 -->
        <Transition name="telemetry-pop">
          <div v-if="showFlowStage" class="deck-flow-stage" aria-live="polite">
            <Transition name="flow-item">
              <div v-if="activeUserUtterance" class="flow-user-row">
                <span class="flow-role user">你</span>
                <span class="flow-user-text">
                  {{ activeUserUtterance }}<span v-if="isUserSpeakingLive" class="stream-cursor" aria-hidden="true" />
                </span>
              </div>
            </Transition>

            <Transition name="flow-item">
              <div
                v-if="store.chat.pending && !deckStreamTokens.length"
                class="telemetry-thinking"
              >
                <span class="orca-spinner sm" />
                <span>正在处理…</span>
              </div>
            </Transition>

            <Transition name="flow-item">
              <div v-if="deckStreamTokens.length" class="flow-assistant-row">
                <span class="flow-role ai">{{ assistantShortName }}</span>
                <div class="telemetry-reply">
                  <span
                    v-for="tok in deckStreamTokens"
                    :key="tok.id"
                    class="deck-stream-token"
                  >{{ tok.text }}</span><span v-if="store.chat.pending" class="stream-cursor" aria-hidden="true" />
                </div>
              </div>
            </Transition>
          </div>
        </Transition>
      </main>

      <!-- 右翼：实时算力遥测 + 多端互联 + 日程/目标 + 声学与识别 -->
      <aside class="wing right">
        <div class="wing-card card hud-frame">
          <div class="hud-head">
            <span class="eyebrow mono">TELEMETRY</span>
            <h3>算力遥测</h3>
            <span class="badge mono tabular">{{ metrics.pingMs }}ms</span>
          </div>
          <div class="telemetry-grid">
            <div class="tel-metric">
              <div class="tel-row">
                <span class="faint small mono">CPU</span>
                <strong class="mono tabular">{{ metrics.cpuPct }}%</strong>
              </div>
              <svg class="sparkline" viewBox="0 0 120 26" preserveAspectRatio="none" aria-hidden="true">
                <polyline class="spark-area" :points="cpuAreaPoints" />
                <polyline class="spark-line" :points="cpuLinePoints" />
              </svg>
            </div>
            <div class="tel-metric">
              <div class="tel-row">
                <span class="faint small mono">MEM</span>
                <strong class="mono tabular">{{ metrics.memUsedGb }}/{{ metrics.memTotalGb }}G</strong>
              </div>
              <div class="tel-bar">
                <div class="tel-bar-fill" :style="{ width: `${metrics.memPct}%` }" />
              </div>
            </div>
          </div>
        </div>

        <div class="wing-card card hud-frame">
          <div class="hud-head">
            <span class="eyebrow mono">NODES</span>
            <h3>多端互联</h3>
            <span class="badge mono">{{ store.devices.length }}</span>
          </div>
          <div class="node-list">
            <div v-for="d in store.devices" :key="d.id" class="node-item">
              <span class="status-dot" :class="d.online !== false ? 'online' : ''" />
              <span class="node-name">{{ d.name || d.id }}</span>
              <span class="faint small mono">{{ d.platform || 'desktop' }}</span>
            </div>
            <div v-for="ch in metrics.channels" :key="ch.id" class="node-item">
              <span class="status-dot" :class="ch.connected ? 'online' : ''" />
              <span class="node-name">{{ ch.name }}</span>
              <span class="faint small mono">IM</span>
            </div>
          </div>
        </div>

        <div class="wing-card card hud-frame">
          <div class="hud-head">
            <span class="eyebrow mono">STATUS</span>
            <h3>管家与声学</h3>
            <span class="badge mono tabular">{{ micDbText }}</span>
          </div>
          <div class="mini-list">
            <div class="mini-row">
              <span class="status-dot" :class="store.voice.engaged ? 'online' : ''" />
              <span class="mini-text">声纹锁人 · 3D-Speaker</span>
              <span class="faint small">{{ store.voice.engaged ? '已锁定' : '待命' }}</span>
            </div>
            <div v-if="store.chat.goal" class="mini-row">
              <span class="status-dot waiting" />
              <span class="mini-text">目标：{{ store.chat.goal.title || '进行中' }}</span>
            </div>
            <div v-else-if="metrics.nextSchedule" class="mini-row">
              <span class="status-dot online" />
              <span class="mini-text">定时：{{ metrics.nextSchedule.name }}</span>
              <span class="faint small mono">{{ metrics.nextSchedule.cron }}</span>
            </div>
            <div v-if="heardHistory.length" class="heard-row small">
              最近：“{{ heardHistory[0].displayText || heardHistory[0].text || heardHistory[0] }}”
            </div>
          </div>
        </div>

        <div v-if="store.approvals.length" class="wing-card card hud-frame urgent-card">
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
import AgentIcon from '../../components/AgentIcon.vue';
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
const deckOpenedAt = Date.now();
function isSessionMsg(m) {
  const ts = new Date(m?.at || m?.createdAt || 0).getTime();
  return Number.isFinite(ts) && ts >= deckOpenedAt;
}

function collectLatestAssistantTurn() {
  const msgs = store.chat.messages || [];
  const collected = [];
  let targetRunId = '';
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.internal) continue;
    if (!isSessionMsg(m)) break;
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
const deckStreamTokens = ref([]);
let deckConsumedLen = 0;
let deckTokenSeq = 0;
watch(
  displayAnswerText,
  (val) => {
    const text = String(val || '');
    if (!text) {
      deckStreamTokens.value = [];
      deckConsumedLen = 0;
      return;
    }
    if (text.length < deckConsumedLen || !text.startsWith(deckStreamTokens.value.map((t) => t.text).join(''))) {
      const pieces = text.match(/(\s+|\S{1,3})/g) || [text];
      deckStreamTokens.value = pieces.map((p) => ({ id: ++deckTokenSeq, text: p }));
      deckConsumedLen = text.length;
      return;
    }
    const delta = text.slice(deckConsumedLen);
    if (!delta) return;
    deckConsumedLen = text.length;
    const pieces = delta.match(/(\s+|\S{1,3})/g) || [delta];
    deckStreamTokens.value = [...deckStreamTokens.value, ...pieces.map((p) => ({ id: ++deckTokenSeq, text: p }))];
  },
  { immediate: true },
);
const isUserSpeakingLive = computed(() => Boolean(store.voice.engaged && voicePhase.value === 'listening' && String(store.voice.partial || '').trim()));
const latestUserMessage = computed(() => {
  const msgs = store.chat.messages || [];
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const m = msgs[i];
    if (!isSessionMsg(m)) break;
    if (m.role === 'user' && m.text) return String(m.text).trim();
  }
  return '';
});
const activeUserUtterance = computed(() => {
  if (isUserSpeakingLive.value) return String(store.voice.partial || '').trim();
  return latestUserMessage.value;
});
const showFlowStage = computed(() => Boolean(store.chat.pending || displayAnswerText.value || activeUserUtterance.value));
watch(
  () => [store.voice.enabled, store.voice.consoleOpen, store.voice.wakeReply, store.voice.ttsProvider, store.voice.edgeVoice, store.voice.edgeRate],
  playback.warm,
  { immediate: true },
);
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
const activeProjects = computed(() =>
  (store.projects || []).filter((p) => p.status !== 'archived').sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
);
const installedWorkers = computed(() =>
  (store.workers || []).filter((w) => !w.builtin && w.installed)
);
const busyWorkerIds = computed(() => {
  const set = new Set();
  for (const t of activeTasks.value) {
    if (['running', 'waiting'].includes(t.status) && t.worker) set.add(t.worker);
  }
  return set;
});
function projectRunningCount(p) {
  const ids = new Set((p.sessions || []).map((s) => s.id));
  return activeTasks.value.filter((t) => ['running', 'waiting'].includes(t.status) && (ids.has(t.id) || t.projectId === p.id)).length;
}
function shortAgentName(name) {
  return String(name || '').replace(/\s+(Code|CLI|Harness)$/i, '').slice(0, 10);
}

const metrics = reactive({
  cpuPct: 0,
  memPct: 0,
  memUsedGb: 0,
  memTotalGb: 0,
  pingMs: 0,
  nextSchedule: null,
  channels: [],
});
const cpuHistory = ref(Array(20).fill(0));
const cpuLinePoints = computed(() =>
  cpuHistory.value.map((v, i) => `${(i / 19) * 120},${24 - (Math.min(100, Math.max(0, v)) / 100) * 22}`).join(' ')
);
const cpuAreaPoints = computed(() => `0,26 ${cpuLinePoints.value} 120,26`);
const micDbText = computed(() => {
  const rms = Number(store.voice.level?.rms || 0);
  if (rms <= 0.0005) return '-∞ dB';
  const db = Math.max(-60, Math.min(0, Math.round(20 * Math.log10(rms))));
  return `${db} dB`;
});
let metricsTimer = null;
async function pollMetrics() {
  if (store.bootState !== 'ready') return;
  const t0 = performance.now();
  try {
    const res = await api('/api/system/metrics');
    if (!res?.ok) return;
    metrics.pingMs = Math.max(1, Math.round(performance.now() - t0));
    metrics.cpuPct = res.cpuPct || 0;
    metrics.memPct = res.memPct || 0;
    metrics.memUsedGb = res.memUsedGb || 0;
    metrics.memTotalGb = res.memTotalGb || 0;
    metrics.nextSchedule = res.nextSchedule || null;
    metrics.channels = Array.isArray(res.channels) ? res.channels : [];
    cpuHistory.value = [...cpuHistory.value.slice(1), metrics.cpuPct];
  } catch { /* ignore */ }
}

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
  metricsTimer = setInterval(() => { void pollMetrics(); }, 2200);
  setTimeout(() => { void pollMetrics(); }, 800);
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
  clearInterval(metricsTimer);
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
  width: min(680px, 100%);
  max-height: 240px;
  overflow-y: auto;
  padding: 6px 14px 10px;
  background: transparent;
  border: none;
  box-shadow: none;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}
.deck-flow-stage.active {
  border-color: transparent;
  box-shadow: none;
}
.flow-role {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  line-height: 1.5;
  letter-spacing: 0.04em;
}
.flow-role.user {
  background: rgba(148, 163, 184, 0.16);
  color: var(--text-secondary);
  border: 1px solid var(--border-soft);
}
.flow-role.ai {
  background: var(--accent-soft);
  color: var(--accent);
  border: 1px solid var(--accent-border);
}
.flow-user-row {
  align-self: flex-end;
  max-width: 86%;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px 6px 8px;
  border-radius: 12px;
  background: var(--bg-muted);
  border: 1px solid var(--border-soft);
  font-size: 13px;
  color: var(--text-secondary);
  text-align: left;
}
.flow-user-text {
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.flow-assistant-row {
  align-self: flex-start;
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 12px;
  background: var(--bg-glass);
  border: 1px solid var(--border-soft);
  border-left: 2.5px solid var(--accent);
  backdrop-filter: blur(14px);
  text-align: left;
}
.flow-assistant-row .telemetry-reply {
  flex: 1;
  min-width: 0;
  font-size: 14.5px;
  line-height: 1.68;
  color: var(--text-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  letter-spacing: 0.015em;
}
.deck-stream-token {
  display: inline;
  animation: deckTokenReveal 0.36s cubic-bezier(0.16, 1, 0.3, 1) both;
}

/* J.A.R.V.I.S. 工业仪表盘四角准星与炫酷遥测样式 */
.hud-frame {
  position: relative;
  background: rgba(22, 22, 22, 0.68);
  backdrop-filter: blur(12px);
}
.hud-frame::before,
.hud-frame::after {
  content: '';
  position: absolute;
  width: 8px;
  height: 8px;
  pointer-events: none;
  border-color: var(--working);
  opacity: 0.45;
}
.hud-frame::before {
  top: -1px;
  left: -1px;
  border-top: 1.5px solid;
  border-left: 1.5px solid;
  border-top-left-radius: 4px;
}
.hud-frame::after {
  bottom: -1px;
  right: -1px;
  border-bottom: 1.5px solid;
  border-right: 1.5px solid;
  border-bottom-right-radius: 4px;
}
.proj-hud-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
}
.hud-agent-icons {
  margin-left: auto;
  display: inline-flex;
  gap: 3px;
}
.agent-matrix {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.agent-cell {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 7px;
  border-radius: 6px;
  background: var(--bg-surface);
  border: 1px solid var(--border-soft);
  font-size: 11px;
  color: var(--text-secondary);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.agent-cell.busy {
  border-color: var(--working);
  color: var(--text-primary);
  box-shadow: 0 0 10px var(--working-soft);
}
.agent-cell-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.telemetry-grid {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.tel-metric {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
}
.sparkline {
  width: 100%;
  height: 26px;
  display: block;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.025);
}
.spark-line {
  fill: none;
  stroke: var(--working);
  stroke-width: 1.6;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.spark-area {
  fill: var(--working-soft);
  stroke: none;
}
.tel-bar {
  height: 5px;
  border-radius: 999px;
  background: var(--bg-elevated);
  overflow: hidden;
}
.tel-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--working), var(--success));
  transition: width 0.4s var(--ease-out);
}
@keyframes deckTokenReveal {
  0% {
    opacity: 0;
    filter: blur(4px);
  }
  100% {
    opacity: 1;
    filter: blur(0);
  }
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
