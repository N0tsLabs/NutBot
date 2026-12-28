<template>
  <WindowBar />
  <ToastContainer />
  <UiConfirm />

  <div v-if="store.bootState === 'boot'" class="boot-screen desktop-shell-offset">
    <BrandLogo :size="58" />
    <p class="muted">正在启动坚果助手…</p>
  </div>

  <WizardView v-else-if="store.bootState === 'wizard'" />
  <LoginView v-else-if="store.bootState === 'login'" />

  <div v-else class="workspace desktop-shell-offset">
    <header class="mobile-nav">
      <button class="btn ghost" type="button" aria-label="打开导航" :aria-expanded="mobileOpen" @click="mobileOpen = true">
        <Menu :size="19" /> 导航
      </button>
      <strong>{{ store.harness?.profile?.name || '坚果助手' }}</strong>
      <button class="btn ghost" type="button" @click="openCommandDeck"><Orbit :size="18" /> 中控台</button>
    </header>
    <div v-if="mobileOpen" class="mobile-shade" @click="mobileOpen = false" />
    <NavSidebar
      :class="{ 'mobile-open': mobileOpen }"
      :active-route="activeRoute"
      :collapsed="sidebarCollapsed && !mobileOpen"
      @navigate="navigate"
      @toggle-collapse="mobileOpen ? mobileOpen = false : sidebarCollapsed = !sidebarCollapsed"
      @open-deck="openCommandDeck"
    />

    <main class="stage-container">
      <KeepAlive include="AssistantView">
        <AssistantView
          v-if="activeRoute === 'assistant'"
          @open-task="openTaskDrawer"
          @preview-image="(src) => (lightboxSrc = src)"
          @navigate="(r) => (activeRoute = r)"
        />
        <ApprovalsView v-else-if="activeRoute === 'approvals'" />
        <ProjectsView v-else-if="activeRoute === 'projects'" @open-task="openTaskDrawer" />
        <TasksView v-else-if="activeRoute === 'tasks'" @open-task="openTaskDrawer" />
        <MemoryView v-else-if="activeRoute === 'memory'" />
        <ModelsView v-else-if="activeRoute === 'models'" />
        <AutomationView v-else-if="activeRoute === 'automation'" />
        <ConnectView v-else-if="activeRoute === 'connect'" />
        <SettingsView v-else-if="activeRoute === 'settings'" />
      </KeepAlive>
    </main>
  </div>

  <!-- 后台任务详情抽屉：不离开主对话即可查看任务过程或插话 -->
  <TaskDetailDrawer v-model="taskDrawerOpen" :task-id="activeTaskId"
    @preview-image="src => lightboxSrc = src" @open-session="openTaskDrawer" />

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
import LoginView from './LoginView.vue';
import WizardView from './WizardView.vue';
import AssistantView from './views/AssistantView.vue';
import ApprovalsView from './views/ApprovalsView.vue';
import ProjectsView from './views/ProjectsView.vue';
import TasksView from './views/TasksView.vue';
import MemoryView from './views/MemoryView.vue';
import ModelsView from './views/ModelsView.vue';
import AutomationView from './views/AutomationView.vue';
import ConnectView from './views/ConnectView.vue';
import SettingsView from './views/SettingsView.vue';
import TaskDetailDrawer from '../../components/drawers/TaskDetailDrawer.vue';
import { store, bootApp } from '../../composables/useAppStore.js';
import { desktop } from '../../services/desktop.js';

const activeRoute = ref('assistant');
const mobileOpen = ref(false);

function navigate(route) {
  mobileOpen.value = false;
  activeRoute.value = route;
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
onUnmounted(() => {
  window.removeEventListener('keydown', escapeNav);
  for (const key of ['NutBotVoice','NutBotHandleBack','NutBotOpenSession','NutBotOpenSettings','NutBotOpenApprovals']) delete window[key];
});
const sidebarCollapsed = ref(false);
const taskDrawerOpen = ref(false);
const activeTaskId = ref('');
const lightboxSrc = ref('');

function openTaskDrawer(id) {
  if (!id || id === 'main') {
    activeRoute.value = 'assistant';
    return;
  }
  activeTaskId.value = id;
  taskDrawerOpen.value = true;
}

function openCommandDeck() {
  if (desktop?.openConsole) void desktop.openConsole();
  else window.open('/command-deck.html', '_blank');
}

onMounted(() => {
  window.addEventListener('keydown', escapeNav);
  window.NutBotHandleBack = handleBack;
  window.NutBotOpenSettings = () => navigate('settings');
  window.NutBotOpenApprovals = () => navigate('approvals');
  window.NutBotOpenSession = (sid) => { navigate('assistant'); openTaskDrawer(sid); };
  window.NutBotVoice = async (text) => {
    if (!String(text || '').trim() || store.bootState !== 'ready') return;
    navigate('assistant');
    await nextTick();
    const input = document.querySelector('.composer-input');
    if (!input) return;
    input.value = [input.value, text].filter(Boolean).join(' ');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    toast('已识别语音，确认后发送');
  };
  void bootApp();
  desktop?.onOpenSession?.((sid) => openTaskDrawer(sid));
  desktop?.onNavigate?.((route) => {
    const valid = ['assistant', 'projects', 'approvals', 'tasks', 'memory', 'models', 'automation', 'connect', 'settings'];
    if (valid.includes(route)) activeRoute.value = route;
    else if (route === 'flows') activeRoute.value = 'tasks';
  });
});
</script>

<style scoped>
.mobile-nav, .mobile-shade { display: none; }
@media (max-width: 760px) {
  .workspace { flex-direction: column; position: relative; }
  .mobile-nav { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px 8px; border-bottom: 1px solid var(--border); }
  .mobile-nav strong { min-width: 0; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  .workspace .sidebar { position: absolute; inset: 0 auto 0 0; z-index: 99; display: none; }
  .workspace .sidebar.mobile-open { display: flex; width: min(280px, 85vw); background: var(--bg-app); }
  .mobile-shade { display: block; position: absolute; inset: 0; z-index: 98; background: rgb(0 0 0 / .4); }
  .workspace .stage-container { min-height: 0; }
}
.boot-screen {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 12px;
}
.boot-logo {
  width: 56px;
  height: 56px;
  border-radius: 16px;
}
.workspace {
  display: flex;
  overflow: hidden;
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
  background: rgba(0, 0, 0, 0.82);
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
</style>
