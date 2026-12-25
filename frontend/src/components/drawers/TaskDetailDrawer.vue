<template>
  <SlideDrawer
    v-model="open"
    :title="taskInfo?.title || '后台任务详情'"
    :subtitle="taskSubtitle"
    width="min(640px, 95vw)"
  >
    <template #actions>
      <span v-if="taskInfo?.status" class="badge" :class="statusTone">
        {{ sessionStatusLabel(taskInfo.status) }}
      </span>
      <button class="btn ghost sm" type="button" @click="loadTask">
        <RefreshCw :size="14" />
      </button>
    </template>

    <div v-if="taskInfo?.objective" class="objective-box card">
      <div class="faint small">任务目标</div>
      <div>{{ taskInfo.objective }}</div>
      <div class="meta-row">
        <span class="badge accent">{{ engineName }}</span>
        <span v-if="taskInfo.device" class="badge">{{ taskInfo.device }}</span>
        <span v-if="taskInfo.employeeName" class="badge">{{ taskInfo.employeeName }}</span>
      </div>
    </div>

    <div v-if="loading && !messages.length" class="muted small" style="padding:24px;text-align:center;">
      正在读取任务执行过程…
    </div>

    <div class="task-stream">
      <ChatMessage
        v-for="(m, idx) in messages"
        :key="m.id || idx"
        :message="m"
      />
    </div>

    <template #footer>
      <form class="interject-form" @submit.prevent="sendInterjection">
        <input
          v-model="interjectText"
          class="input"
          placeholder="向该后台任务插一句话或补充要求…"
        />
        <button class="btn primary sm" type="submit" :disabled="!interjectText.trim() || sending">
          <Send :size="13" /> 发送
        </button>
      </form>
    </template>
  </SlideDrawer>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { RefreshCw, Send } from 'lucide-vue-next';
import SlideDrawer from '../SlideDrawer.vue';
import ChatMessage from '../chat/ChatMessage.vue';
import { store } from '../../composables/useAppStore.js';
import { api } from '../../services/api.js';
import { toast } from '../../composables/useToast.js';
import { sessionStatusLabel } from '../../utils/format.js';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  taskId: { type: String, default: '' },
});

const emit = defineEmits(['update:modelValue']);

const open = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

const messages = ref([]);
const loading = ref(false);
const interjectText = ref('');
const sending = ref(false);

const taskInfo = computed(() => {
  if (!props.taskId) return null;
  return (
    (store.liveTasks || []).find((t) => t.id === props.taskId) ||
    (store.chat.sessions.tasks || []).find((t) => t.id === props.taskId) ||
    null
  );
});

const engineName = computed(() =>
  taskInfo.value?.workerLabel || taskInfo.value?.worker || taskInfo.value?.engine || '内置执行器'
);

const taskSubtitle = computed(() => `执行引擎：${engineName.value}`);

const statusTone = computed(() => {
  const s = taskInfo.value?.status;
  if (s === 'running') return 'accent';
  if (s === 'done') return 'success';
  if (s === 'waiting' || s === 'review') return 'warning';
  if (s === 'blocked') return 'danger';
  return '';
});

async function loadTask() {
  if (!props.taskId) return;
  loading.value = true;
  try {
    const data = await api(`/api/chat/messages?sessionId=${encodeURIComponent(props.taskId)}&limit=60`);
    messages.value = Array.isArray(data.messages) ? data.messages : [];
  } catch (err) {
    toast(err.message, true);
  } finally {
    loading.value = false;
  }
}

async function sendInterjection() {
  const text = interjectText.value.trim();
  if (!text || !props.taskId) return;
  sending.value = true;
  try {
    await api('/api/chat/messages', {
      method: 'POST',
      body: {
        sessionId: props.taskId,
        text,
        approvalMode: store.chat.approvalMode,
      },
    });
    interjectText.value = '';
    await loadTask();
  } catch (err) {
    toast(err.message, true);
  } finally {
    sending.value = false;
  }
}

watch(
  () => [open.value, props.taskId],
  ([isOpen, id]) => {
    if (isOpen && id) void loadTask();
  }
);
</script>

<style scoped>
.objective-box {
  padding: 12px 14px;
  margin-bottom: 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}
.task-stream {
  display: flex;
  flex-direction: column;
}
.interject-form {
  width: 100%;
  display: flex;
  gap: 8px;
}
</style>
