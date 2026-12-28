<template>
  <GoalDialog v-if="store.chat.showGoal" />
  <div
    class="composer card"
    :class="{ dragging }"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <!-- 斜杠命令面板 -->
    <div v-if="slashVisible" class="slash-menu card">
      <button
        v-for="(cmd, idx) in filteredCommands"
        :key="cmd.name"
        type="button"
        class="slash-item"
        :class="{ active: idx === slashIndex }"
        @click="runCommand(cmd)"
      >
        <span class="mono slash-name">/{{ cmd.name }}</span>
        <span class="muted small">{{ cmd.hint }}</span>
      </button>
    </div>

    <!-- 引用回复条 -->
    <div v-if="replyTo" class="reply-bar">
      <CornerDownRight :size="13" />
      <span class="muted small">回复：{{ replyTo.text?.slice(0, 80) || '消息' }}</span>
      <button class="btn ghost sm" type="button" @click="$emit('clear-reply')">
        <X :size="13" />
      </button>
    </div>

    <!-- 待发送附件预览 -->
    <div v-if="pendingFiles.length" class="attach-bar">
      <div v-for="(file, i) in pendingFiles" :key="i" class="attach-chip">
        <Paperclip :size="12" />
        <span class="small">{{ file.name || '附件' }}</span>
        <button type="button" @click="$emit('remove-file', i)"><X :size="12" /></button>
      </div>
    </div>

    <textarea
      ref="textareaRef"
      v-model="draft"
      class="composer-input"
      rows="1"
      :placeholder="placeholder"
      @input="onInput"
      @keydown="onKeydown"
      @paste="onPaste"
    />

    <div class="composer-toolbar">
      <div class="toolbar-left">
        <input ref="fileInputRef" type="file" multiple hidden @change="onFileSelect" />
        <button class="btn ghost sm" type="button" title="添加附件" @click="fileInputRef?.click()">
          <Paperclip :size="14" /> 附件
        </button>

        <button
          class="btn ghost sm"
          type="button"
          :class="{ 'is-warn': approvalMode === 'auto' }"
          title="切换工具权限"
          @click="$emit('toggle-approval-mode')"
        >
          <ShieldCheck :size="14" /> {{ approvalMode === 'auto' ? '完全权限' : '需要确认' }}
        </button>
      </div>

      <div class="toolbar-right">
        <UiSelect
          v-if="modelOptions.length"
          size="sm"
          style="width:220px;"
          searchable
          :menu-min-width="320"
          align="right"
          :model-value="currentModelKey"
          :options="modelOptions"
          @update:model-value="onModelValueChange"
        />

        <button v-if="pending" class="btn danger sm" type="button" @click="$emit('stop')">
          <Square :size="12" /> 停止
        </button>

        <button
          class="btn primary sm send-btn"
          type="button"
          :disabled="!canSubmit"
          :title="pending ? '打断并发送' : '发送（Enter）'"
          @click="submit"
        >
          <ArrowUp :size="15" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { store } from '../../composables/useAppStore.js';
import GoalDialog from './GoalDialog.vue';
import { ref, computed, nextTick } from 'vue';
import {
  Paperclip, ShieldCheck, Square, ArrowUp, X, CornerDownRight,
} from 'lucide-vue-next';
import UiSelect from '../ui/UiSelect.vue';

const props = defineProps({
  pending: { type: Boolean, default: false },
  approvalMode: { type: String, default: 'ask' },
  quickModels: { type: Object, default: null },
  replyTo: { type: Object, default: null },
  pendingFiles: { type: Array, default: () => [] },
  placeholder: { type: String, default: '和坚果说点什么…（输入 / 查看快捷指令）' },
});

const emit = defineEmits([
  'send', 'stop', 'add-files', 'remove-file', 'clear-reply',
  'toggle-approval-mode', 'change-model', 'command',
]);

const draft = ref('');
const dragging = ref(false);
const slashIndex = ref(0);
const textareaRef = ref(null);
const fileInputRef = ref(null);

const COMMANDS = [
  { name: 'model', hint: '选择当前模型' },
  { name: 'export', hint: '导出当前对话记录' },
  { name: 'goal', hint: '设置或查看长期目标' },
  { name: 'compact', hint: '压缩以上对话内容' },
  { name: 'permission', hint: '切换工具权限（确认/完全权限）' },
  { name: 'clear', hint: '清空当前对话（记忆保留）' },
  { name: 'stop', hint: '停止当前回合' },
];

const slashQuery = computed(() => {
  const val = draft.value;
  if (!val.startsWith('/') || val.includes('\n') || val.includes(' ')) return null;
  return val.slice(1).toLowerCase();
});

const filteredCommands = computed(() => {
  if (slashQuery.value === null) return [];
  return COMMANDS.filter((c) => c.name.includes(slashQuery.value));
});

const slashVisible = computed(() => filteredCommands.value.length > 0);

const modelOptions = computed(() => {
  const opts = props.quickModels?.options || [];
  return opts.map((o) => ({
    value: `${o.provider}::${o.model}`,
    label: o.name || o.model,
    meta: o.providerName || o.provider,
  }));
});

const currentModelKey = computed(() => {
  const d = props.quickModels?.default;
  return d ? `${d.provider}::${d.model}` : '';
});

const canSubmit = computed(() => !store.chat.sending && Boolean(draft.value.trim() || props.pendingFiles.length));

function autoResize() {
  const el = textareaRef.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(180, Math.max(24, el.scrollHeight))}px`;
}

function onInput() {
  slashIndex.value = 0;
  autoResize();
}

function runCommand(cmd) {
  draft.value = '';
  nextTick(autoResize);
  emit('command', cmd.name);
}

function submit() {
  if (!canSubmit.value) return;
  const text = draft.value.trim();
  if (text.startsWith('/') && COMMANDS.some((c) => `/${c.name}` === text)) {
    emit('command', text.slice(1));
    draft.value = '';
    nextTick(autoResize);
    return;
  }
  const snapshot = draft.value;
  emit('send', text, () => {
    if (draft.value === snapshot) draft.value = '';
    nextTick(autoResize);
  });
}

function onKeydown(e) {
  if (e.isComposing || e.keyCode === 229) return;
  if (slashVisible.value && !e.shiftKey) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      slashIndex.value = (slashIndex.value + 1) % filteredCommands.value.length;
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      slashIndex.value = (slashIndex.value - 1 + filteredCommands.value.length) % filteredCommands.value.length;
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      runCommand(filteredCommands.value[slashIndex.value]);
      return;
    }
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    submit();
  }
}

function onFileSelect(e) {
  const files = Array.from(e.target.files || []);
  if (files.length) emit('add-files', files);
  e.target.value = '';
}

function onDrop(e) {
  dragging.value = false;
  const files = Array.from(e.dataTransfer?.files || []);
  if (files.length) emit('add-files', files);
}

function onPaste(e) {
  const files = Array.from(e.clipboardData?.files || []);
  if (files.length) emit('add-files', files);
}

function onModelValueChange(val) {
  const [provider, model] = String(val || '').split('::');
  if (provider && model) emit('change-model', { provider, model });
}

defineExpose({
  focus: () => textareaRef.value?.focus(),
});
</script>

<style scoped>
.composer {
  position: relative;
  padding: 12px 14px 10px;
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.composer:focus-within {
  border-color: var(--accent-border);
  box-shadow: 0 0 0 3px var(--accent-soft), var(--shadow-sm);
}
.composer.dragging {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.slash-menu {
  position: absolute;
  left: 12px;
  bottom: calc(100% + 8px);
  width: min(340px, 90vw);
  padding: 6px;
  z-index: 50;
  box-shadow: var(--shadow-md);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.slash-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: var(--radius-xs);
  text-align: left;
}
.slash-item:hover,
.slash-item.active {
  background: var(--bg-hover);
}
.slash-name {
  font-weight: 600;
  color: var(--accent);
  font-size: 12.5px;
}
.reply-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  margin-bottom: 6px;
  border-radius: var(--radius-xs);
  background: var(--bg-muted);
}
.reply-bar span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.attach-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}
.attach-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: var(--radius-full);
  background: var(--bg-muted);
  border: 1px solid var(--border);
}
.composer-input {
  width: 100%;
  border: none;
  background: transparent;
  resize: none;
  outline: none;
  font-size: 14px;
  line-height: 1.55;
  max-height: 180px;
}
.composer-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border-soft);
}
.toolbar-left,
.toolbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.is-active {
  background: var(--accent-soft) !important;
  color: var(--accent) !important;
}
.is-warn {
  background: var(--warning-soft) !important;
  color: var(--warning) !important;
}
.model-select {
  height: 28px;
  max-width: 190px;
  padding: 0 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  font-size: 12px;
  color: var(--text-secondary);
}
.send-btn {
  width: 30px;
  padding: 0;
  border-radius: var(--radius-full);
}
</style>
