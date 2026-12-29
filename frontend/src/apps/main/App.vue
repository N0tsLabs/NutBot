<template>
  <WindowBar />
  <ToastContainer />
  <UiConfirm />

  <div v-if="store.bootState === 'boot'" class="boot-screen desktop-shell-offset">
    <BrandLogo :size="52" />
    <p class="muted small">正在启动坚果助手…</p>
  </div>

  <WizardView v-else-if="store.bootState === 'wizard'" />
  <LoginView v-else-if="store.bootState === 'login'" />

  <div v-else class="workspace desktop-shell-offset">
    <header class="mobile-nav">
      <button class="btn ghost sm" type="button" aria-label="打开导航" :aria-expanded="mobileOpen" @click="mobileOpen = true">
        <Menu :size="18" />
      </button>
      <strong>{{ store.harness?.profile?.name || '坚果助手' }}</strong>
      <button class="btn ghost sm" type="button" @click="openCommandDeck">
        <Orbit :size="16" />
      </button>
    </header>
    <div v-if="mobileOpen" class="mobile-shade" @click="mobileOpen = false" />

    <!-- 最左侧可折叠极简图标栏 + 设备/项目工作区侧边栏 -->
    <div class="left-dock" :class="{ 'mobile-open': mobileOpen }">
      <NavSidebar
        :active-route="activeRoute"
        :sidebar-open="sidebarOpen"
        @navigate="navigate"
        @toggle-sidebar="toggleSidebar"
        @open-deck="openCommandDeck"
      />
      <WorkspaceSidebar
        v-if="activeRoute === 'assistant'"
        :open="sidebarOpen || mobileOpen"
        :active-route="activeRoute"
        @navigate="navigate"
        @select-project="onSelectProject"
        @select-task="onSelectTask"
      />
    </div>

    <!-- 中间与右侧主舞台：所有访问过的页面均通过 KeepAlive 保留状态与滚动位置 -->
    <main class="stage-container">
      <KeepAlive>
        <AssistantView
          v-if="activeRoute === 'assistant'"
          @open-task="onSelectTask"
          @preview-image="(src) => (lightboxSrc = src)"
          @navigate="(r) => (activeRoute = r)"
        />
        <AssistantProfileView v-else-if="activeRoute === 'assistant-profile'" />
        <MemoryView v-else-if="activeRoute === 'memory'" />
        <ModelsView v-else-if="activeRoute === 'models'" />
        <AutomationView v-else-if="activeRoute === 'automation'" />
        <ConnectView v-else-if="activeRoute === 'connect'" />
        <SettingsView v-else-if="activeRoute === 'settings'" />
      </KeepAlive>
    </main>
  </div>

  <!-- 非工作台页面点击任务时仍可使用详情抽屉 -->
  <TaskDetailDrawer
    v-model="taskDrawerOpen"
    :task-id="activeTaskId"
    @preview-image="src => lightboxSrc = src"
    @open-session="openTaskDrawer"
  />

  <!-- 图片灯箱 -->
  <div v-if="lightboxSrc" class="lightbox" @click="lightboxSrc = ''">
    <img :src="lightboxSrc" alt="预览" />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, nextTick } from 'vue';
import { Menu, Orbit } from 'lucide-vue-next';
import { toast } from '../../composables/useToast.js';
import WindowBar from '../../components/WindowBar.vue';
import BrandLogo from '../../components/BrandLogo.vue';
import ToastContainer from '../../components/ToastContainer.vue';
import UiConfirm from '../../components/ui/UiConfirm.vue';
import NavSidebar from './NavSidebar.vue';
import WorkspaceSidebar from './WorkspaceSidebar.vue';
import LoginView from './LoginView.vue';
import WizardView from './WizardView.vue';
import AssistantView from './views/AssistantView.vue';
import AssistantProfileView from './views/AssistantProfileView.vue';
import MemoryView from './views/MemoryView.vue';
import ModelsView from './views/ModelsView.vue';
import AutomationView from './views/AutomationView.vue';
import ConnectView from './views/ConnectView.vue';
import SettingsView from './views/SettingsView.vue';
import TaskDetailDrawer from '../../components/drawers/TaskDetailDrawer.vue';
import { store, bootApp, focusTask } from '../../composables/useAppStore.js';
import { desktop } from '../../services/desktop.js';

const activeRoute = ref('assistant');
const mobileOpen = ref(false);
const sidebarOpen = ref(true);
const taskDrawerOpen = ref(false);
const activeTaskId = ref('');
const lightboxSrc = ref('');

function navigate(route) {
  mobileOpen.value = false;
  activeRoute.value = route;
}

function toggleSidebar() {
  if (mobileOpen.value) {
    mobileOpen.value = false;
    return;
  }
  sidebarOpen.value = !sidebarOpen.value;
}

function onSelectProject() {
  mobileOpen.value = false;
  activeRoute.value = 'assistant';
}

function onSelectTask(id) {
  mobileOpen.value = false;
  if (!id || id === 'main') {
    focusTask('');
    activeRoute.value = 'assistant';
    return;
  }
  focusTask(id);
  activeRoute.value = 'assistant';
}

function openTaskDrawer(id) {
  if (!id || id === 'main') {
    activeRoute.value = 'assistant';
    return;
  }
  activeTaskId.value = id;
  taskDrawerOpen.value = true;
}

function handleBack() {
  if (lightboxSrc.value) { lightboxSrc.value = ''; return true; }
  const overlay = [...document.querySelectorAll('.drawer-backdrop,.modal-backdrop,.bb-backdrop')].at(-1);
  if (overlay) { overlay.click(); return true; }
  if (mobileOpen.value) { mobileOpen.value = false; return true; }
  if (activeRoute.value !== 'assistant') { navigate('assistant'); return true; }
  return false;
}

function escapeNav(e) {
  if (e.key === 'Escape' && mobileOpen.value) mobileOpen.value = false;
}

function openCommandDeck() {
  if (desktop?.openConsole) void desktop.openConsole();
  else window.open('/command-deck.html', '_blank');
}

onUnmounted(() => {
  window.removeEventListener('keydown', escapeNav);
  for (const key of ['NutBotVoice', 'NutBotHandleBack', 'NutBotOpenSession', 'NutBotOpenSettings', 'NutBotOpenApprovals']) {
    delete window[key];
  }
});

onMounted(() => {
  window.addEventListener('keydown', escapeNav);
  window.NutBotHandleBack = handleBack;
  window.NutBotOpenSettings = () => navigate('settings');
  window.NutBotOpenApprovals = () => navigate('assistant');
  window.NutBotOpenSession = (sid) => onSelectTask(sid);
  window.NutBotVoice = async (text) => {
    if (!String(text || '').trim() || store.bootState !== 'ready') return;
    navigate('assistant');
    await nextTick();
    const input = document.querySelector('.composer-input');
    if (!input) return;
    if (input.isContentEditable) {
      input.textContent = [input.textContent, text].filter(Boolean).join(' ');
    } else {
      input.value = [input.value, text].filter(Boolean).join(' ');
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    toast('已识别语音，确认后发送');
  };
  void bootApp();
  desktop?.onOpenSession?.((sid) => onSelectTask(sid));
  desktop?.onNavigate?.((route) => {
    const valid = ['assistant', 'assistant-profile', 'memory', 'models', 'automation', 'connect', 'settings'];
    if (valid.includes(route)) activeRoute.value = route;
    else if (route === 'flows') activeRoute.value = 'automation';
    else if (['projects', 'tasks', 'approvals'].includes(route)) activeRoute.value = 'assistant';
  });
});
</script>

<style scoped>
.mobile-nav, .mobile-shade { display: none; }
.boot-screen {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 12px;
  background: var(--bg-app);
}
.workspace {
  display: flex;
  overflow: hidden;
  background: var(--bg-app);
}
.left-dock {
  display: flex;
  flex: none;
  height: 100%;
  overflow: visible;
  z-index: 15;
}
.stage-container {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-app);
  overflow: hidden;
}
.lightbox {
  position: fixed;
  inset: 0;
  z-index: 2100;
  background: rgba(0, 0, 0, 0.85);
  display: grid;
  place-items: center;
  padding: 24px;
  cursor: zoom-out;
}
.lightbox img {
  max-width: 92vw;
  max-height: 90vh;
  border-radius: var(--radius-md);
}

@media (max-width: 760px) {
  .workspace { flex-direction: column; position: relative; }
  .mobile-nav {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 10px;
    background: var(--bg-rail);
    border-bottom: 1px solid var(--border-soft);
  }
  .mobile-nav strong {
    font-size: 13px;
    min-width: 0;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }
  .left-dock {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 99;
    display: none;
    box-shadow: var(--shadow-lg);
  }
  .left-dock.mobile-open {
    display: flex;
  }
  .mobile-shade {
    display: block;
    position: absolute;
    inset: 0;
    z-index: 98;
    background: rgba(0, 0, 0, 0.55);
  }
  .workspace .stage-container { min-height: 0; }
}
</style>
