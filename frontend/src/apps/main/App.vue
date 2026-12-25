<template>
  <WindowBar />
  <ToastContainer />

  <div v-if="store.bootState === 'boot'" class="boot-screen desktop-shell-offset">
    <BrandLogo :size="58" />
    <p class="muted">正在启动坚果助手…</p>
  </div>

  <WizardView v-else-if="store.bootState === 'wizard'" />
  <LoginView v-else-if="store.bootState === 'login'" />

  <div v-else class="workspace desktop-shell-offset">
    <NavSidebar
      :active-route="activeRoute"
      :collapsed="sidebarCollapsed"
      @navigate="(r) => (activeRoute = r)"
      @toggle-collapse="sidebarCollapsed = !sidebarCollapsed"
      @open-deck="openCommandDeck"
    />

    <main class="stage-container">
      <KeepAlive include="AssistantView">
        <AssistantView
          v-if="activeRoute === 'assistant'"
          @open-task="openTaskDrawer"
          @open-browser="browserModalOpen = true"
          @preview-image="(src) => (lightboxSrc = src)"
          @navigate="(r) => (activeRoute = r)"
        />
        <ApprovalsView v-else-if="activeRoute === 'approvals'" />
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
  <TaskDetailDrawer v-model="taskDrawerOpen" :task-id="activeTaskId" />

  <!-- 内置浏览器弹窗 -->
  <BuiltinBrowserModal v-model="browserModalOpen" />

  <!-- 图片灯箱 -->
  <div v-if="lightboxSrc" class="lightbox" @click="lightboxSrc = ''">
    <img :src="lightboxSrc" alt="预览" />
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import WindowBar from '../../components/WindowBar.vue';
import BrandLogo from '../../components/BrandLogo.vue';
import ToastContainer from '../../components/ToastContainer.vue';
import NavSidebar from './NavSidebar.vue';
import LoginView from './LoginView.vue';
import WizardView from './WizardView.vue';
import AssistantView from './views/AssistantView.vue';
import ApprovalsView from './views/ApprovalsView.vue';
import TasksView from './views/TasksView.vue';
import MemoryView from './views/MemoryView.vue';
import ModelsView from './views/ModelsView.vue';
import AutomationView from './views/AutomationView.vue';
import ConnectView from './views/ConnectView.vue';
import SettingsView from './views/SettingsView.vue';
import TaskDetailDrawer from '../../components/drawers/TaskDetailDrawer.vue';
import BuiltinBrowserModal from '../../components/BuiltinBrowserModal.vue';
import { store, bootApp } from '../../composables/useAppStore.js';
import { desktop } from '../../services/desktop.js';

const activeRoute = ref('assistant');
const sidebarCollapsed = ref(false);
const taskDrawerOpen = ref(false);
const activeTaskId = ref('');
const browserModalOpen = ref(false);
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
  void bootApp();
  desktop?.onOpenSession?.((sid) => openTaskDrawer(sid));
  desktop?.onNavigate?.((route) => {
    const valid = ['assistant', 'approvals', 'tasks', 'memory', 'models', 'automation', 'connect', 'settings'];
    if (valid.includes(route)) activeRoute.value = route;
    else if (route === 'flows') activeRoute.value = 'tasks';
  });
});
</script>

<style scoped>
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
