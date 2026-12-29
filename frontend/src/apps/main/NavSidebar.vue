<template>
  <aside
    class="icon-rail"
    :class="{ expanded: railExpanded }"
    aria-label="主导航"
  >
    <nav class="rail-nav">
      <button
        v-for="item in navItems"
        :key="item.id"
        type="button"
        class="rail-btn"
        :class="{ active: activeRoute === item.id }"
        :data-tip="railExpanded ? null : item.label"
        :aria-label="item.label"
        @click="$emit('navigate', item.id)"
      >
        <span class="rail-ic-wrap">
          <component :is="item.icon" :size="17" :stroke-width="1.8" />
          <span v-if="item.badge" class="rail-dot" :class="item.badgeTone" />
        </span>
        <span v-if="railExpanded" class="rail-label">{{ item.shortLabel }}</span>
      </button>
    </nav>

    <div class="rail-foot">
      <button
        v-if="activeRoute === 'assistant'"
        type="button"
        class="rail-btn foot-btn"
        :data-tip="railExpanded ? null : (sidebarOpen ? '收起项目栏' : '展开项目栏')"
        :aria-label="sidebarOpen ? '收起项目栏' : '展开项目栏'"
        @click="$emit('toggle-sidebar')"
      >
        <PanelLeftClose v-if="sidebarOpen" :size="16" :stroke-width="1.8" />
        <PanelLeftOpen v-else :size="16" :stroke-width="1.8" />
        <span v-if="railExpanded" class="rail-label">项目栏</span>
      </button>

      <button
        type="button"
        class="rail-btn foot-btn"
        :data-tip="railExpanded ? null : '中控台'"
        aria-label="中控台"
        @click="$emit('open-deck')"
      >
        <Orbit :size="16" :stroke-width="1.8" />
        <span v-if="railExpanded" class="rail-label">中控</span>
      </button>

      <button
        type="button"
        class="rail-btn foot-btn"
        :data-tip="railExpanded ? null : (theme === 'dark' ? '切换浅色主题' : '切换深色主题')"
        :aria-label="theme === 'dark' ? '切换浅色主题' : '切换深色主题'"
        @click="toggleTheme"
      >
        <Sun v-if="theme === 'dark'" :size="16" :stroke-width="1.8" />
        <Moon v-else :size="16" :stroke-width="1.8" />
        <span v-if="railExpanded" class="rail-label">{{ theme === 'dark' ? '浅色' : '深色' }}</span>
      </button>

      <button
        type="button"
        class="rail-btn foot-btn"
        :class="{ active: activeRoute === 'settings' }"
        :data-tip="railExpanded ? null : '设置'"
        aria-label="设置"
        @click="$emit('navigate', 'settings')"
      >
        <Settings :size="16" :stroke-width="1.8" />
        <span v-if="railExpanded" class="rail-label">设置</span>
      </button>

      <button
        type="button"
        class="rail-btn foot-btn rail-collapse-btn"
        :data-tip="railExpanded ? null : '展开导航栏'"
        :aria-label="railExpanded ? '收起导航栏' : '展开导航栏'"
        @click="toggleRail"
      >
        <ChevronsLeft v-if="railExpanded" :size="15" :stroke-width="1.8" />
        <ChevronsRight v-else :size="15" :stroke-width="1.8" />
        <span v-if="railExpanded" class="rail-label">收起</span>
      </button>
    </div>
  </aside>
</template>

<script setup>
import { ref, computed } from 'vue';
import {
  Layers, Bot, Brain, Clock, Cpu, Laptop,
  Orbit, Sun, Moon, Settings, PanelLeftClose, PanelLeftOpen,
  ChevronsLeft, ChevronsRight,
} from 'lucide-vue-next';
import { store } from '../../composables/useAppStore.js';
import { useTheme } from '../../composables/useTheme.js';

defineProps({
  activeRoute: { type: String, default: 'assistant' },
  sidebarOpen: { type: Boolean, default: true },
});

defineEmits(['navigate', 'toggle-sidebar', 'open-deck']);

const { theme, toggleTheme } = useTheme();

const RAIL_STORAGE_KEY = 'n0ts:railExpanded';
function readInitialRailExpanded() {
  try {
    const raw = localStorage.getItem(RAIL_STORAGE_KEY);
    if (raw === null) return true; // 默认展开
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

const railExpanded = ref(readInitialRailExpanded());

function toggleRail() {
  railExpanded.value = !railExpanded.value;
  try {
    localStorage.setItem(RAIL_STORAGE_KEY, railExpanded.value ? '1' : '0');
  } catch {}
}

const approvalsCount = computed(() => (store.approvals || []).length);
const runningTasksCount = computed(() =>
  (store.liveTasks || []).filter((t) => ['running', 'waiting'].includes(t.status)).length
);

const navItems = computed(() => [
  {
    id: 'assistant',
    label: '工作台',
    shortLabel: '对话',
    icon: Layers,
    badge: approvalsCount.value || runningTasksCount.value || 0,
    badgeTone: approvalsCount.value ? 'warn' : 'working',
  },
  { id: 'assistant-profile', label: '我的助理', shortLabel: '助理', icon: Bot },
  { id: 'memory', label: '长期记忆', shortLabel: '记忆', icon: Brain },
  { id: 'automation', label: '自动化与定时', shortLabel: '定时', icon: Clock },
  { id: 'models', label: '模型与引擎', shortLabel: '引擎', icon: Cpu },
  { id: 'connect', label: '多设备与渠道', shortLabel: '设备', icon: Laptop },
]);
</script>

<style scoped>
.icon-rail {
  width: var(--rail-w, 46px);
  flex: none;
  background: var(--bg-rail);
  border-right: 1px solid var(--border-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 0;
  gap: 6px;
  z-index: 20;
  user-select: none;
  transition: width 0.18s var(--ease-out);
}
.icon-rail.expanded {
  width: 62px;
}

.rail-nav {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  width: 100%;
  padding: 0 5px;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: none;
}
.rail-nav::-webkit-scrollbar {
  display: none;
}

.rail-foot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  width: 100%;
  padding: 7px 5px 0;
  border-top: 1px solid var(--border-soft);
}

.rail-btn {
  position: relative;
  width: 34px;
  height: 34px;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  color: var(--text-muted);
  flex: none;
  transition: background 0.14s ease, color 0.14s ease, width 0.18s var(--ease-out), height 0.18s var(--ease-out);
}
.icon-rail.expanded .rail-btn {
  width: 50px;
  height: 44px;
  padding: 4px 2px;
}
.icon-rail.expanded .rail-btn.foot-btn {
  height: 38px;
  gap: 2px;
}
.rail-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.rail-btn.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.rail-ic-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}

.rail-label {
  font-size: 10px;
  line-height: 1.1;
  font-weight: 500;
  letter-spacing: 0.02em;
  white-space: nowrap;
  opacity: 0.88;
}
.rail-btn.active .rail-label,
.rail-btn:hover .rail-label {
  opacity: 1;
}

.rail-collapse-btn {
  margin-top: 2px;
  opacity: 0.78;
}
.rail-collapse-btn:hover {
  opacity: 1;
}

/* 仅在收起状态显示悬停提示标签 */
.rail-btn[data-tip]::after {
  content: attr(data-tip);
  position: absolute;
  left: calc(100% + 10px);
  top: 50%;
  transform: translateY(-50%) translateX(-4px);
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  color: var(--text-primary);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.12s ease, transform 0.12s ease;
  box-shadow: var(--shadow-sm);
  z-index: 200;
}
.rail-btn[data-tip]:hover::after {
  opacity: 1;
  transform: translateY(-50%) translateX(0);
}

.rail-dot {
  position: absolute;
  top: -2px;
  right: -3px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.rail-dot.working {
  background: var(--working);
  box-shadow: 0 0 0 2px var(--bg-rail);
}
.rail-dot.warn {
  background: var(--warning);
  box-shadow: 0 0 0 2px var(--bg-rail);
}
</style>
