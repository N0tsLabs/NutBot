<template>
  <aside class="sidebar" :class="{ collapsed }">
    <div class="sidebar-top">
      <div class="brand" @click="collapsed && $emit('toggle-collapse')">
        <BrandLogo :size="28" />
        <div v-if="!collapsed" class="brand-text">
          <strong>{{ assistantName }}</strong>
          <span class="mono">NUTBOT</span>
        </div>
      </div>
      <button
        class="btn ghost sm icon-btn"
        type="button"
        :title="collapsed ? '展开导航' : '收起导航'"
        @click="$emit('toggle-collapse')"
      >
        <PanelLeftClose v-if="!collapsed" :size="16" />
        <PanelLeftOpen v-else :size="16" />
      </button>
    </div>

    <nav class="nav-list" aria-label="主导航">
      <button
        v-for="item in navItems"
        :key="item.id"
        type="button"
        class="nav-item"
        :class="{ active: activeRoute === item.id }"
        :title="collapsed ? item.label : ''"
        @click="$emit('navigate', item.id)"
      >
        <component :is="item.icon" :size="17" class="nav-icon" />
        <template v-if="!collapsed">
          <span class="nav-label">{{ item.label }}</span>
          <span v-if="item.badge" class="nav-badge" :class="item.badgeTone">{{ item.badge }}</span>
        </template>
        <span v-else-if="item.badge" class="nav-dot" :class="item.badgeTone" />
      </button>
    </nav>

    <div class="sidebar-foot">
      <button
        type="button"
        class="foot-btn deck-btn"
        :title="collapsed ? '打开中控台' : ''"
        @click="$emit('open-deck')"
      >
        <Orbit :size="16" class="deck-ic" />
        <span v-if="!collapsed">中控台</span>
        <ChevronRight v-if="!collapsed" :size="14" class="faint" style="margin-left:auto;" />
      </button>

      <button
        type="button"
        class="foot-btn"
        :title="collapsed ? deviceSummary : '管理连接设备'"
        @click="$emit('navigate', 'connect')"
      >
        <span class="status-dot" :class="onlineCount > 0 ? 'online' : ''" />
        <span v-if="!collapsed" class="device-text">{{ deviceSummary }}</span>
      </button>

      <button
        type="button"
        class="foot-btn"
        :title="theme === 'dark' ? '切换浅色主题' : '切换深色主题'"
        @click="toggleTheme"
      >
        <Sun v-if="theme === 'dark'" :size="16" />
        <Moon v-else :size="16" />
        <span v-if="!collapsed">{{ theme === 'dark' ? '浅色主题' : '深色主题' }}</span>
      </button>
    </div>
  </aside>
</template>

<script setup>
import { computed } from 'vue';
import {
  PanelLeftClose, PanelLeftOpen, MessageSquare, FolderKanban, ShieldAlert, Workflow,
  Brain, Cpu, Clock, Link2, Settings, Orbit, ChevronRight, Sun, Moon,
} from 'lucide-vue-next';
import { store } from '../../composables/useAppStore.js';
import { useTheme } from '../../composables/useTheme.js';
import BrandLogo from '../../components/BrandLogo.vue';

defineProps({
  activeRoute: { type: String, default: 'assistant' },
  collapsed: { type: Boolean, default: false },
});

defineEmits(['navigate', 'toggle-collapse', 'open-deck']);

const { theme, toggleTheme } = useTheme();

const assistantName = computed(() => store.harness?.profile?.name || '坚果助手');
const approvalsCount = computed(() => (store.approvals || []).length);
const runningTasksCount = computed(() =>
  (store.liveTasks || []).filter((t) => ['running', 'waiting'].includes(t.status)).length
);
const onlineCount = computed(() => (store.devices || []).filter((d) => d.online !== false).length);
const deviceSummary = computed(() =>
  onlineCount.value ? `${onlineCount.value} 台设备在线` : '本机运行中'
);

const navItems = computed(() => [
  { id: 'assistant', label: '对话', icon: MessageSquare },
  { id: 'projects', label: '项目', icon: FolderKanban },
  {
    id: 'approvals',
    label: '审批',
    icon: ShieldAlert,
    badge: approvalsCount.value || 0,
    badgeTone: 'warn',
  },
  {
    id: 'tasks',
    label: '任务与执行',
    icon: Workflow,
    badge: runningTasksCount.value || 0,
    badgeTone: 'accent',
  },
  { id: 'memory', label: '记忆', icon: Brain },
  { id: 'models', label: '模型与员工', icon: Cpu },
  { id: 'automation', label: '自动化', icon: Clock },
  { id: 'connect', label: '连接', icon: Link2 },
  { id: 'settings', label: '设置', icon: Settings },
]);
</script>

<style scoped>
.sidebar {
  width: 232px;
  flex: none;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  padding: 14px 10px;
  gap: 14px;
  transition: width 0.2s var(--ease-out);
  overflow: hidden;
}
.sidebar.collapsed {
  width: 62px;
  align-items: center;
}
.sidebar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  cursor: pointer;
}
.brand-icon {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  flex: none;
}
.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
}
.brand-text strong {
  font-size: 14px;
  font-weight: 650;
}
.brand-text span {
  font-size: 9.5px;
  letter-spacing: 0.14em;
  color: var(--text-muted);
}
.icon-btn {
  width: 30px;
  height: 30px;
  padding: 0;
}
.nav-list {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
  overflow-y: auto;
}
.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 38px;
  padding: 0 11px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 13.5px;
  font-weight: 500;
  text-align: left;
  transition: background 0.14s ease, color 0.14s ease;
}
.collapsed .nav-item {
  justify-content: center;
  padding: 0;
}
.nav-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.nav-item.active {
  background: var(--bg-surface);
  color: var(--text-primary);
  box-shadow: var(--shadow-xs);
}
.nav-item.active .nav-icon {
  color: var(--accent);
}
.nav-icon {
  flex: none;
}
.nav-label {
  flex: 1;
}
.nav-badge {
  min-width: 19px;
  height: 19px;
  padding: 0 6px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 600;
}
.nav-badge.warn {
  background: var(--warning);
  color: #fff;
}
.nav-badge.accent {
  background: var(--accent-soft);
  color: var(--accent);
}
.nav-dot {
  position: absolute;
  top: 7px;
  right: 8px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.nav-dot.warn { background: var(--warning); }
.nav-dot.accent { background: var(--accent); }

.sidebar-foot {
  border-top: 1px solid var(--border-soft);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.foot-btn {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 12.5px;
  text-align: left;
  transition: background 0.14s ease, color 0.14s ease;
}
.collapsed .foot-btn {
  justify-content: center;
  padding: 0;
}
.foot-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.deck-btn {
  border: 1px solid var(--accent-border);
  background: var(--accent-soft);
  color: var(--text-primary);
  font-weight: 500;
}
.deck-ic {
  color: var(--accent);
  flex: none;
}
.device-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
