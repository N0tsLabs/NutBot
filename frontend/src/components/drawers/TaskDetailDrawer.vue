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
      <button class="btn ghost sm" type="button" title="刷新任务" @click="loadTask()">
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

    <p v-if="taskInfo?.workerNote" class="small">{{ taskInfo.workerNote }}</p>
    <section v-if="reviewing" class="objective-box card task-review">
      <strong>验收任务</strong>
      <p v-if="taskInfo.lastLine" class="muted small">{{ taskInfo.lastLine }}</p>
      <UiCheckbox v-for="(item, i) in criteria" :key="i" v-model="checked" :value="i" :label="item" />
      <textarea class="input" rows="2" v-model.trim="note" placeholder="验收意见，打回时请填写原因" />
      <div class="meta-row">
        <button class="btn sm primary" :disabled="updating || checked.length !== criteria.length" @click="review('accept')">验收通过</button>
        <button class="btn sm" :disabled="updating || !note" @click="review('rework')">打回重做</button>
      </div>
    </section>
    <p v-else-if="taskInfo?.acceptance" class="muted small">验收标准 · {{ taskInfo.acceptance }}</p>
    <div class="meta-row" v-if="taskInfo">
      <button v-if="taskInfo.archived" class="btn sm" @click="updateTask('unarchive')">还原任务</button>
      <template v-else>
        <button v-if="['running','waiting'].includes(taskInfo.status)" class="btn sm" @click="updateTask('stop')">停止任务</button>
        <button v-else-if="!['done', 'review'].includes(taskInfo.status)" class="btn sm" @click="updateTask('start')">继续执行</button>
        <button class="btn ghost sm" @click="updateTask('archive')">归档任务</button>
      </template>
    </div>
    <details v-if="taskInfo && !taskInfo.archived" class="task-config">
      <summary>编辑任务</summary>
      <form class="meta-row" @submit.prevent="updateTask('update', { title })">
        <input class="input" required maxlength="40" v-model.trim="title" aria-label="任务名称" />
        <button class="btn sm" :disabled="!title || updating || title === taskInfo.title">重命名</button>
      </form>
      <template v-if="!['running','done','review'].includes(taskInfo.status)">
        <form class="meta-row" @submit.prevent="updateTask('reassign', { employee })">
          <UiSelect
            v-model="employee"
            size="sm"
            placeholder="选择员工"
            style="flex:1;"
            :options="(store.chat.sessions.employees || []).map((e) => ({ value: e.id, label: e.name }))"
          />
          <button class="btn sm" :disabled="updating || !employee || employee === taskInfo.employeeId">改派</button>
        </form>
        <form class="meta-row" @submit.prevent="updateTask('engine', { worker })">
          <UiSelect
            v-model="worker"
            size="sm"
            style="flex:1;"
            :options="[
              { value: 'builtin', label: '内置执行器' },
              ...externalWorkers.map((w) => ({
                value: w.id,
                label: `${w.name}${w.available ? '' : '（不可用）'}`,
                disabled: !w.available,
              })),
            ]"
          />
          <button class="btn sm" :disabled="updating || worker === (taskInfo.worker || 'builtin')">切换执行器</button>
        </form>
      </template>
    </details>
    <div v-if="taskInfo?.decision && !taskInfo.archived" class="objective-box card">
      <strong>{{ taskInfo.decision.question }}</strong>
      <p>{{ taskInfo.decision.detail }}</p>
      <button v-for="opt in taskInfo.decision.options" :key="opt.label || opt" class="btn sm" @click="interjectText = opt.label || opt">{{ opt.label || opt }}</button>
    </div>
    <div v-if="loading && !messages.length" class="muted small" style="padding:24px;text-align:center;">
      正在读取任务执行过程…
    </div>

    <button v-if="hasMore" class="btn ghost sm" :disabled="loading" @click="loadTask(true)">加载更早消息</button>
    <div class="task-stream">
      <ChatMessage
        v-for="(m, idx) in messages"
        :key="m.id || idx"
        :message="m"
        @reply="reply = $event"
        @preview-image="emit('preview-image', $event)"
        @open-session="emit('open-session', $event)"
        @quick-send="interjectText = $event"
      />
    </div>

    <template #footer>
      <div class="task-reply" v-if="taskInfo && !taskInfo.archived">
      <button v-if="reply && !taskInfo.decision" class="btn ghost sm quote" @click="reply = null">取消引用 · {{ String(reply.text || reply.content || '').slice(0, 48) }}</button>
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
      </div>
    </template>
  </SlideDrawer>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { RefreshCw, Send } from 'lucide-vue-next';
import SlideDrawer from '../SlideDrawer.vue';
import UiSelect from '../ui/UiSelect.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import ChatMessage from '../chat/ChatMessage.vue';
import { store, refreshSessions, refreshLive } from '../../composables/useAppStore.js';
import { api } from '../../services/api.js';
import { toast } from '../../composables/useToast.js';
import { confirmDialog } from '../../composables/useConfirm.js';
import { sessionStatusLabel } from '../../utils/format.js';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  taskId: { type: String, default: '' },
});

const emit = defineEmits(['update:modelValue', 'preview-image', 'open-session']);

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
    (store.chat.sessions.tasks || []).find((t) => t.id === props.taskId) ||
    (store.liveTasks || []).find((t) => t.id === props.taskId) ||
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

const title = ref('');
const employee = ref('');
const worker = ref('builtin');
const externalWorkers = computed(() => (store.chat.sessions.workers || []).filter(w => w.id !== 'builtin'));
const reply = ref(null);
const hasMore = ref(false);
const updating = ref(false);
const note = ref('');
const checked = ref([]);
const reviewing = computed(() => taskInfo.value?.status === 'review' && !taskInfo.value.archived);
const criteria = computed(() => taskInfo.value?.acceptanceItems || []);
watch(() => [props.taskId, taskInfo.value?.status, taskInfo.value?.acceptance, open.value],
  ([id, status, acceptance, visible], last) => {
    if (last && [id, status, acceptance, visible].every((v, i) => v === last[i])) return;
    note.value = '';
    checked.value = [];
    title.value = taskInfo.value?.title || '';
    employee.value = taskInfo.value?.employeeId || '';
    worker.value = taskInfo.value?.worker || 'builtin';
  }, { immediate: true });
function review(decision) {
  const checks = criteria.value.map((item, i) => ({ item, ok: checked.value.includes(i) }));
  void updateTask('review', { decision, note: note.value, checks });
}

async function updateTask(action, data = {}) {
  if (updating.value) return;
  if (action === 'archive' && !await confirmDialog('停止并归档此任务？', { danger: true, confirmText: '归档' })) return;
  updating.value = true;
  try {
    const res = await api('/api/sessions/update', { method: 'POST', body: { sid: props.taskId, action, ...data } });
    if (res.started === false) toast('任务当前无法启动', true);
    await Promise.all([refreshSessions(), refreshLive()]);
    if (res.session?.id === props.taskId && action === 'reassign') worker.value = res.session.worker || 'builtin';
    await loadTask();
  } catch (err) { toast(err.message, true); }
  finally { updating.value = false; }
}

let sequence = 0;
async function loadTask(older = false) {
  if (!props.taskId) return;
  const request = ++sequence;
  loading.value = true;
  try {
    const first = messages.value[0];
    const before = older && first?.at ? '&before=' + encodeURIComponent(first.at) + '&beforeId=' + encodeURIComponent(first.id) : '';
    const data = await api(`/api/chat/messages?sid=${encodeURIComponent(props.taskId)}&limit=60${before}`);
    if (request !== sequence) return;
    const page = data.messages || [];
    const overlap = page.length ? messages.value.findIndex(m => m.id === page[0].id) : -1;
    if (before) messages.value = [...page, ...messages.value];
    else if (data.hasMore && overlap > 0) {
      messages.value = [...messages.value.slice(0, overlap), ...page];
      return;
    } else messages.value = page;
    hasMore.value = Boolean(page.length && data.hasMore);
  } catch (err) {
    toast(err.message, true);
  } finally {
    if (request === sequence) loading.value = false;
  }
}

async function sendInterjection() {
  const text = interjectText.value.trim();
  const sid = props.taskId;
  if (!text || !sid || sid === "main" || sending.value) return;
  sending.value = true;
  try {
    const decision = taskInfo.value?.decision;
    const quoted = reply.value;
    const replyTo = !decision && quoted?.id ? {
      messageId: quoted.id, targetSessionId: sid, quote: String(quoted.text || quoted.content || '').slice(0, 500),
    } : undefined;
    await api(decision ? '/api/sessions/update' : '/api/chat/messages', {
      method: 'POST',
      body: {
        sid, ...(decision ? { action: 'reply' } : {}),
        text, replyTo,
        autoApprove: store.chat.approvalMode === 'auto',
      },
    });
    if (props.taskId !== sid) return;
    if (interjectText.value.trim() === text) interjectText.value = '';
    if (reply.value === quoted) reply.value = null;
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
    sequence++;
    messages.value = [];
    interjectText.value = '';
    reply.value = null;
    hasMore.value = false;
    if (isOpen && id) {
      void loadTask();
      if (taskInfo.value?.unread) {
        void api('/api/sessions/update', { method: 'POST', body: { sid: id, action: 'read' } })
          .then(() => refreshSessions()).catch(err => toast(err.message, true));
      }
    }
  }, { immediate: true }
);
watch(() => [store.chat.taskRevision[props.taskId], store.chat.remoteRevision], () => {
  if (open.value) void loadTask();
});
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
.task-config { margin: 12px 0; }
.task-config summary { cursor: pointer; font-size: 13px; }
.task-config form { margin-top: 8px; }
.task-config .input, .interject-form input { min-width: 0; flex: 1; }
.quote { max-width: 100%; overflow: hidden; white-space: nowrap; margin-bottom: 6px; }
.task-stream {
  display: flex;
  flex-direction: column;
}
.task-reply { flex: 1; min-width: 0; }
.interject-form {
  width: 100%;
  display: flex;
  gap: 8px;
}
</style>
