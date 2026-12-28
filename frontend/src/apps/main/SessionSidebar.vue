<template>
  <aside class="sidebar" :class="{ collapsed }">
    <div class="sidebar-top">
      <div class="brand" @click="collapsed && $emit('toggle-collapse')">
        <img class="brand-icon" src="/icon.png" alt="" />
        <div v-if="!collapsed" class="brand-text">
          <strong>{{ assistantName }}</strong>
          <span class="mono">NUTBOT</span>
        </div>
      </div>
      <button
        class="btn ghost sm icon-btn"
        type="button"
        :title="collapsed ? '展开侧边栏' : '收起侧边栏'"
        @click="$emit('toggle-collapse')"
      >
        <PanelLeftClose v-if="!collapsed" :size="16" />
        <PanelLeftOpen v-else :size="16" />
      </button>
    </div>

    <div v-if="!collapsed" class="sidebar-actions">
      <button class="btn primary new-btn" type="button" @click="$emit('new-task')">
        <Plus :size="15" /> 新建任务
      </button>
      <div class="search-box">
        <Search :size="14" class="search-icon" />
        <input v-model="query" class="search-input" placeholder="筛选会话…" />
      </div>
    </div>
    <div v-else class="sidebar-actions-collapsed">
      <button class="btn primary icon-btn" type="button" title="新建任务" @click="$emit('new-task')">
        <Plus :size="16" />
      </button>
    </div>

    <div class="session-list">
      <!-- 主会话 -->
      <button
        type="button"
        class="session-item"
        :class="{ active: currentId === 'main' }"
        :title="collapsed ? '主会话' : ''"
        @click="$emit('select', 'main')"
      >
        <MessageSquare :size="15" class="session-icon" />
        <template v-if="!collapsed">
          <span class="session-title">{{ mainSession?.title || '主会话' }}</span>
          <span class="status-dot" :class="mainSession?.status || 'idle'" />
        </template>
      </button>

      <div v-if="!collapsed && filteredTasks.length" class="list-divider">
        <span class="faint small">任务会话 ({{ filteredTasks.length }})</span>
        <button
          class="btn ghost sm"
          type="button"
          style="height:20px;padding:0 6px;font-size:11px;"
          @click="batchMode = !batchMode"
        >
          {{ batchMode ? '完成' : '管理' }}
        </button>
      </div>

      <div v-if="batchMode && !collapsed" class="batch-bar">
        <span class="small muted">已选 {{ selectedIds.length }} 项</span>
        <button
          class="btn danger sm"
          type="button"
          :disabled="!selectedIds.length"
          @click="deleteSelected"
        >
          删除所选
        </button>
      </div>

      <button
        v-for="task in filteredTasks"
        :key="task.id"
        type="button"
        class="session-item"
        :class="{ active: currentId === task.id }"
        :title="collapsed ? (task.title || '任务') : ''"
        @click="onTaskClick(task)"
      >
        <UiCheckbox
          v-if="batchMode && !collapsed"
          :model-value="selectedIds.includes(task.id)"
          @update:model-value="() => toggleSelect(task.id)"
        />
        <span v-else class="status-dot" :class="task.status || 'idle'" />
        <template v-if="!collapsed">
          <span class="session-title">{{ task.title || '未命名任务' }}</span>
          <span class="faint small">{{ fmtTime(task.updatedAt || task.createdAt) }}</span>
        </template>
      </button>
    </div>

    <div class="sidebar-foot">
      <button
        type="button"
        class="foot-item"
        :title="collapsed ? '打开科幻中控台' : ''"
        @click="$emit('open-deck')"
      >
        <Orbit :size="16" class="accent-ic" />
        <span v-if="!collapsed">中控台</span>
      </button>

      <button
        type="button"
        class="foot-item"
        :title="theme === 'dark' ? '切换浅色主题' : '切换深色主题'"
        @click="toggleTheme"
      >
        <Sun v-if="theme === 'dark'" :size="16" />
        <Moon v-else :size="16" />
        <span v-if="!collapsed">{{ theme === 'dark' ? '浅色模式' : '深色模式' }}</span>
      </button>

      <button
        type="button"
        class="foot-item"
        title="系统设置"
        @click="$emit('open-settings')"
      >
        <Settings :size="16" />
        <span v-if="!collapsed">设置</span>
      </button>
    </div>
  </aside>
</template>

<script setup>
import { ref, computed } from 'vue';
import {
  PanelLeftClose, PanelLeftOpen, Plus, Search, MessageSquare,
  Orbit, Sun, Moon, Settings,
} from 'lucide-vue-next';
import { store, refreshSessions, switchSession } from '../../composables/useAppStore.js';
import { useTheme } from '../../composables/useTheme.js';
import { api } from '../../services/api.js';
import { toast } from '../../composables/useToast.js';
import { fmtTime } from '../../utils/format.js';
import UiCheckbox from '../../components/ui/UiCheckbox.vue';

defineProps({
  collapsed: { type: Boolean, default: false },
});

const emit = defineEmits(['toggle-collapse', 'new-task', 'select', 'open-deck', 'open-settings']);

const { theme, toggleTheme } = useTheme();
const query = ref('');
const batchMode = ref(false);
const selectedIds = ref([]);

const assistantName = computed(() => store.harness?.profile?.name || '坚果助手');
const currentId = computed(() => store.chat.sessionId || 'main');
const mainSession = computed(() => store.chat.sessions.main);
const filteredTasks = computed(() => {
  const list = (store.chat.sessions.tasks || []).filter((t) => !t.parentId || t.parentId === 'main');
  const q = query.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((t) => String(t.title || '').toLowerCase().includes(q));
});

function toggleSelect(id) {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((x) => x !== id);
  } else {
    selectedIds.value.push(id);
  }
}

function onTaskClick(task) {
  if (batchMode.value) {
    toggleSelect(task.id);
    return;
  }
  emit('select', task.id);
}

async function deleteSelected() {
  if (!selectedIds.value.length) return;
  try {
    await api('/api/sessions/bulk', {
      method: 'POST',
      body: { action: 'delete', ids: selectedIds.value },
    });
    if (selectedIds.value.includes(currentId.value)) {
      await switchSession('main');
    }
    selectedIds.value = [];
    batchMode.value = false;
    await refreshSessions();
    toast('已删除所选会话');
  } catch (err) {
    toast(err.message, true);
  }
}
</script>

<style scoped>
.sidebar {
  width: 260px;
  flex: none;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  padding: 12px 10px;
  gap: 10px;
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
.sidebar-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sidebar-actions-collapsed {
  display: flex;
  justify-content: center;
}
.new-btn {
  width: 100%;
}
.search-box {
  position: relative;
  display: flex;
  align-items: center;
}
.search-icon {
  position: absolute;
  left: 10px;
  color: var(--text-muted);
  pointer-events: none;
}
.search-input {
  width: 100%;
  height: 32px;
  padding: 0 10px 0 30px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-surface);
  font-size: 12.5px;
}
.search-input:focus {
  outline: none;
  border-color: var(--accent);
}
.session-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.list-divider {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 6px 4px;
}
.batch-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 8px;
  background: var(--bg-surface);
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  margin-bottom: 4px;
}
.session-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  text-align: left;
  transition: background 0.14s ease, color 0.14s ease;
}
.collapsed .session-item {
  justify-content: center;
  padding: 8px 0;
}
.session-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.session-item.active {
  background: var(--bg-surface);
  color: var(--text-primary);
  font-weight: 500;
  box-shadow: var(--shadow-xs);
}
.session-icon {
  flex: none;
  color: var(--accent);
}
.session-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}
.sidebar-foot {
  border-top: 1px solid var(--border-soft);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.foot-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 13px;
  transition: background 0.14s ease, color 0.14s ease;
}
.collapsed .foot-item {
  justify-content: center;
  padding: 0;
}
.foot-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.accent-ic {
  color: var(--accent);
}
</style>
