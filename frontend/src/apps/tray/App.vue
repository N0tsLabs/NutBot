<template>
  <div class="tray-box card">
    <header class="tray-head">
      <BrandLogo :size="30" />
      <div class="tray-title">
        <strong>{{ data.name || '坚果助手' }}</strong>
        <span class="status-line small muted">
          <span class="status-dot" :class="dotClass" />
          <span>{{ statusText }}</span>
        </span>
      </div>
      <button class="btn ghost sm icon-btn" type="button" title="刷新" @click="load(true)">
        <RefreshCw :size="14" />
      </button>
    </header>

    <div class="tray-menu">
      <button class="tray-item" type="button" @click="act('open-main')">
        <MessageSquare :size="15" />
        <span>打开主窗口</span>
        <span class="faint small mono">Enter</span>
      </button>
      <button class="tray-item" type="button" @click="act('open-console')">
        <Orbit :size="15" />
        <span>打开科幻中控台</span>
        <span class="faint small mono">C</span>
      </button>
      <button class="tray-item" type="button" @click="act('open-settings')">
        <Settings :size="15" />
        <span>系统设置</span>
        <span class="faint small mono">S</span>
      </button>
      <button class="tray-item danger" type="button" @click="act('quit')">
        <Power :size="15" />
        <span>退出坚果助手</span>
        <span class="faint small mono">Q</span>
      </button>
    </div>

    <footer class="tray-foot">
      <label class="notify-toggle small">
        <input type="checkbox" :checked="notifyEnabled" @change="toggleNotify" />
        <span>桌面通知</span>
      </label>
      <span class="faint small">{{ statusText }}</span>
    </footer>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { RefreshCw, MessageSquare, Orbit, Settings, Power } from 'lucide-vue-next';
import BrandLogo from '../../components/BrandLogo.vue';
import { desktop } from '../../services/desktop.js';

const data = ref({ name: '坚果助手', sessions: [], config: { notify: true } });

const activeCount = computed(() =>
  (data.value.sessions || []).filter((s) => ['running', 'waiting'].includes(s.status)).length
);
const reviewCount = computed(() =>
  (data.value.sessions || []).filter((s) => s.status === 'review').length
);
const statusText = computed(() => {
  const parts = [];
  if (activeCount.value) parts.push(`${activeCount.value} 个任务运行中`);
  if (reviewCount.value) parts.push(`${reviewCount.value} 个待验收`);
  return parts.length ? parts.join(' · ') : '待命';
});
const dotClass = computed(() => {
  if (activeCount.value > 0) return 'online';
  if (reviewCount.value > 0) return 'waiting';
  return '';
});
const notifyEnabled = computed(() => data.value.config?.notify !== false);

async function load(force = false) {
  if (!desktop?.getTrayState) return;
  try {
    data.value = force && desktop.trayAction
      ? await desktop.trayAction('refresh-balance')
      : await desktop.getTrayState();
    fitWindow();
  } catch {
    /* ignore */
  }
}

function fitWindow() {
  if (!desktop?.trayAction) return;
  requestAnimationFrame(() => {
    const el = document.querySelector('.tray-box');
    const height = Math.ceil((el?.scrollHeight || 260) + 16);
    void desktop.trayAction('resize', { height: Math.max(300, height) });
  });
}

async function act(action, payload) {
  return desktop?.trayAction?.(action, payload);
}

async function toggleNotify(e) {
  const next = await act('toggle-notify', { enabled: e.target.checked });
  if (next && typeof next === 'object') {
    data.value = next;
  }
}

function onKey(e) {
  if (e.key === 'Escape') void act('close');
  if (e.key === 'Enter') void act('open-main');
  if (e.key.toLowerCase() === 'c') void act('open-console');
  if (e.key.toLowerCase() === 's') void act('open-settings');
  if (e.key.toLowerCase() === 'q') void act('quit');
}

let timer = null;
onMounted(() => {
  void load();
  desktop?.onTrayRefresh?.(() => void load());
  window.addEventListener('keydown', onKey);
  timer = setInterval(() => { if (!document.hidden) void load(); }, 15000);
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKey);
  clearInterval(timer);
});
</script>

<style scoped>
.tray-box {
  height: 100%;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-radius: var(--radius-lg);
}
.tray-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.tray-logo {
  width: 28px;
  height: 28px;
  border-radius: 7px;
}
.tray-title {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.tray-title strong {
  font-size: 13.5px;
}
.status-line {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.icon-btn {
  width: 28px;
  padding: 0;
}
.tray-menu {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tray-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--text-primary);
  text-align: left;
  transition: background 0.14s ease;
}
.tray-item:hover {
  background: var(--bg-hover);
}
.tray-item span:nth-child(2) {
  flex: 1;
}
.tray-item.danger {
  color: var(--danger);
}
.tray-foot {
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--border-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.notify-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
</style>
