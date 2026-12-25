<template>
  <ToastContainer />

  <div class="deck-shell">
    <!-- 极简科幻网格与中心光晕 -->
    <div class="deck-bg" aria-hidden="true" />

    <!-- 顶栏 HUD -->
    <header class="deck-topbar">
      <div class="deck-brand">
        <BrandLogo :size="30" />
        <div>
          <strong>坚果中控台</strong>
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
          :phase="store.voice.phase"
          :tool-active="isToolRunning"
          :wake-word="store.voice.wakeWord"
          :level="store.voice.level"
          :spectrum="store.voice.spectrum"
          :partial="store.voice.partial"
          :last-heard="store.voice.lastHeard"
          @toggle="toggleVoicePtt"
        />

        <!-- 仅在 AI 思考、调用工具或流式回复时才浮现，平时不留大块空白 -->
        <Transition name="telemetry-pop">
          <div v-if="hasTelemetry" class="floating-telemetry card">
            <ThinkingBlock
              v-if="store.chat.thinkingText"
              :text="store.chat.thinkingText"
              :streaming="Boolean(store.chat.pending && !store.chat.streaming)"
              :default-open="true"
            />
            <div v-if="liveSteps.length" class="telemetry-steps">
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
            </div>
            <div v-if="store.chat.streaming" class="telemetry-reply">
              {{ store.chat.streaming }}
            </div>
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
          :plan-mode="store.chat.planMode"
          :approval-mode="store.chat.approvalMode"
          :quick-models="store.chat.quickModels"
          :reply-to="store.chat.replyTo"
          :pending-files="store.chat.pendingFiles"
          placeholder="输入指令直接调度坚果，或按住空格说话…"
          @send="sendQuick"
          @stop="stopChat"
          @add-files="addFiles"
          @remove-file="(i) => store.chat.pendingFiles.splice(i, 1)"
          @clear-reply="store.chat.replyTo = null"
          @toggle-plan="togglePlanMode"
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
import ThinkingBlock from '../../components/chat/ThinkingBlock.vue';
import ToolCallCard from '../../components/chat/ToolCallCard.vue';
import ChatComposer from '../../components/chat/ChatComposer.vue';
import VoiceOrb from './VoiceOrb.vue';
import DeckApprovalSlide from './DeckApprovalSlide.vue';
import DeckBrowserSlide from './DeckBrowserSlide.vue';
import DeckVoiceSettingsSlide from './DeckVoiceSettingsSlide.vue';

import {
  store, bootApp, refreshApprovals, setApprovalMode,
} from '../../composables/useAppStore.js';
import { useTheme } from '../../composables/useTheme.js';
import { api } from '../../services/api.js';
import { desktop } from '../../services/desktop.js';
import { toast } from '../../composables/useToast.js';
import { fmtClock, sessionStatusLabel, toolLabel } from '../../utils/format.js';

const { theme, toggleTheme } = useTheme();
const clockText = ref(fmtClock());
const approvalDismissed = ref(false);
const browserOpen = ref(false);
const voiceSettingsOpen = ref(false);
const browserFrame = reactive({ dataUrl: '', url: '', active: false });

let clockTimer = null;
let frameTimer = null;
let leaseTimer = null;
let pttActive = false;
const consoleClientId = `deck-${Math.random().toString(36).slice(2, 10)}`;

const activeTasks = computed(() =>
  (store.liveTasks.length ? store.liveTasks : (store.chat.sessions.tasks || [])).filter((t) =>
    ['running', 'waiting', 'idle'].includes(t.status)
  )
);

const liveSteps = computed(() => store.chat.liveRun?.steps || []);
const isToolRunning = computed(() => liveSteps.value.some((s) => s.status === 'running'));
const hasTelemetry = computed(() =>
  Boolean(store.chat.thinkingText || liveSteps.value.length || store.chat.streaming)
);
const recentTools = computed(() => {
  if (liveSteps.value.length) return liveSteps.value.slice(-5).reverse();
  const list = [];
  for (let i = store.chat.messages.length - 1; i >= 0 && list.length < 5; i--) {
    const tools = store.chat.messages[i]?.tools || [];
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

async function pingConsoleLease() {
  try {
    const native = desktop?.consoleWindowPresence?.();
    const open = native ? native.open === true : true;
    const focused = native ? native.focused === true : document.hasFocus();
    const res = await api('/api/voice/console', {
      method: 'POST',
      body: { clientId: consoleClientId, open, focused },
    });
    if (res && typeof res === 'object') Object.assign(store.voice, res);
  } catch {
    /* ignore */
  }
}

async function refreshVoiceStatus() {
  try {
    const status = await api('/api/voice/status');
    if (status && typeof status === 'object') Object.assign(store.voice, status);
  } catch {
    /* ignore */
  }
}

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
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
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
    await api('/api/voice/arm', { method: 'POST', body: { armed: true } });
    toast('已进入语音唤醒待命');
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => {
  void bootApp();
  void refreshVoiceStatus();
  clockTimer = setInterval(() => { clockText.value = fmtClock(); }, 1000);
  frameTimer = setInterval(() => { void pollBrowserFrame(); }, 1400);
  leaseTimer = setInterval(() => { void pingConsoleLease(); }, 3000);
  window.addEventListener('keydown', onSpaceDown);
  window.addEventListener('keyup', onSpaceUp);
  window.addEventListener('focus', pingConsoleLease);
  void pingConsoleLease();
});

onUnmounted(() => {
  clearInterval(clockTimer);
  clearInterval(frameTimer);
  clearInterval(leaseTimer);
  window.removeEventListener('keydown', onSpaceDown);
  window.removeEventListener('keyup', onSpaceUp);
  window.removeEventListener('focus', pingConsoleLease);
});

function addFiles(files) {
  for (const file of files) {
    const reader = new FileReader();
    reader.onload = () => {
      store.chat.pendingFiles.push({ name: file.name, type: file.type, dataUrl: reader.result });
    };
    reader.readAsDataURL(file);
  }
}

async function sendQuick(text) {
  const content = String(text || '').trim();
  if (!content && !store.chat.pendingFiles.length) return;
  const files = [...store.chat.pendingFiles];
  store.chat.pendingFiles = [];
  store.chat.pending = true;
  try {
    await api('/api/chat/messages', {
      method: 'POST',
      body: {
        sessionId: 'main',
        text: content,
        approvalMode: store.chat.approvalMode,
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

async function handleCommand(cmd) {
  if (cmd === 'plan') return togglePlanMode();
  if (cmd === 'permission') return toggleApprovalMode();
  if (cmd === 'stop') return stopChat();
}

function onApprovalResolved() {
  void refreshApprovals();
}

function focusBrowser() {
  desktop?.focusConsoleBrowser?.();
}

function closeDeck() {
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
.floating-telemetry {
  width: min(640px, 100%);
  max-height: 220px;
  overflow-y: auto;
  padding: 12px 14px;
  background: var(--bg-glass);
  backdrop-filter: blur(20px);
  border-color: var(--accent-border);
  box-shadow: var(--shadow-md);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.telemetry-steps {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.telemetry-reply {
  font-size: 13.5px;
  line-height: 1.6;
  white-space: pre-wrap;
}
.telemetry-pop-enter-active,
.telemetry-pop-leave-active {
  transition: all 0.25s var(--ease-out);
}
.telemetry-pop-enter-from,
.telemetry-pop-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.98);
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
  .deck-stage { grid-template-columns: 1fr; overflow-y: auto; }
  .wing { display: none; }
}
</style>
