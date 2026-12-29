<template>
  <GoalDialog v-if="store.chat.showGoal" />
  <div class="composer-shell">
    <div
      class="composer-box"
      :class="{ dragging }"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent="onDrop"
    >
      <!-- @ 提及本机已安装 Agent 浮层 -->
      <div v-if="mentionVisible" class="pop-menu">
        <div class="pop-head">选择本机已安装的 Agent</div>
        <button
          v-for="(w, idx) in filteredMentions"
          :key="w.id"
          type="button"
          class="pop-item"
          :class="{ active: idx === mentionIndex }"
          @mousedown.prevent="selectMention(w)"
        >
          <AgentIcon :name="w.id" :size="15" />
          <span class="pop-title">{{ w.name }}</span>
          <span class="pop-sub mono">{{ w.command }}</span>
        </button>
        <div v-if="!filteredMentions.length" class="pop-empty">
          本机暂无匹配的已安装 CLI Agent
        </div>
      </div>

      <!-- 输入 / 触发的斜杠命令浮层 -->
      <div v-else-if="slashVisible" class="pop-menu">
        <button
          v-for="(cmd, idx) in filteredCommands"
          :key="cmd.name"
          type="button"
          class="pop-item"
          :class="{ active: idx === slashIndex }"
          @mousedown.prevent="runCommand(cmd)"
        >
          <span class="mono pop-cmd">/{{ cmd.name }}</span>
          <span class="pop-sub">{{ cmd.hint }}</span>
        </button>
      </div>

      <!-- 点击 + 唤起的整合二级菜单（顶部附件选择 + 下方全部斜杠指令） -->
      <div v-else-if="plusMenuOpen" ref="plusMenuRef" class="pop-menu plus-menu">
        <div class="pop-head">附件</div>
        <button type="button" class="pop-item" @click="triggerFilePicker">
          <Paperclip :size="14" class="pop-ic" />
          <span class="pop-title">添加文件或图片</span>
          <span class="pop-sub">支持拖拽 / 粘贴</span>
        </button>
        <div class="pop-sep" />
        <div class="pop-head">快捷指令</div>
        <button
          v-for="cmd in COMMANDS"
          :key="cmd.name"
          type="button"
          class="pop-item"
          @click="runCommand(cmd)"
        >
          <span class="mono pop-cmd">/{{ cmd.name }}</span>
          <span class="pop-sub">{{ cmd.hint }}</span>
        </button>
      </div>

      <!-- 引用回复条 -->
      <div v-if="replyTo" class="reply-bar">
        <CornerDownRight :size="12" />
        <span class="reply-text">回复：{{ replyTo.text?.slice(0, 80) || '消息' }}</span>
        <button class="bar-close" type="button" @click="$emit('clear-reply')">
          <X :size="12" />
        </button>
      </div>

      <!-- 当前绑定的项目上下文条 / 附件预览 -->
      <div v-if="activeProject || pendingFiles.length" class="context-bar">
        <span v-if="activeProject" class="ctx-pill project">
          <FolderGit2 :size="11" />
          <span>项目：{{ activeProject.name }}</span>
          <button type="button" title="取消绑定项目上下文" @click="clearProject">
            <X :size="11" />
          </button>
        </span>
        <span v-for="(file, i) in pendingFiles" :key="i" class="ctx-pill">
          <Paperclip :size="11" />
          <span>{{ file.name || '附件' }}</span>
          <button type="button" @click="$emit('remove-file', i)"><X :size="11" /></button>
        </span>
      </div>

      <!-- 富文本输入区（支持原子级 @Agent 高亮徽标，一次退格整块删除） -->
      <div
        ref="editorRef"
        class="composer-input"
        contenteditable="true"
        role="textbox"
        aria-multiline="true"
        :data-placeholder="computedPlaceholder"
        :class="{ empty: !hasText }"
        @input="onEditorInput"
        @keydown="onKeydown"
        @paste="onPaste"
        @click="onEditorClick"
      />

      <div class="composer-toolbar">
        <div class="toolbar-left">
          <input ref="fileInputRef" type="file" multiple hidden @change="onFileSelect" />
          <button
            ref="plusBtnRef"
            class="tool-ic-btn"
            :class="{ active: plusMenuOpen }"
            type="button"
            title="附件与快捷指令"
            @click.stop="togglePlusMenu"
          >
            <Plus :size="15" />
          </button>

          <button
            class="tool-pill-btn"
            type="button"
            :class="{ 'is-warn': approvalMode === 'auto' }"
            :title="approvalMode === 'auto' ? '完全权限：工具自动执行（点击切换）' : '安全模式：高风险操作需确认（点击切换）'"
            @click="$emit('toggle-approval-mode')"
          >
            <ShieldCheck v-if="approvalMode === 'ask'" :size="13" />
            <ShieldAlert v-else :size="13" />
            <span>{{ approvalMode === 'auto' ? '完全权限' : '需确认权限' }}</span>
          </button>
        </div>

        <div class="toolbar-right">
          <!-- 极简模型选择器（参考主流软件：无多余图标、轻量化下拉） -->
          <UiSelect
            v-if="modelOptions.length"
            size="sm"
            class="model-select minimal-model-select"
            searchable
            :menu-min-width="280"
            align="right"
            :model-value="currentModelKey"
            :options="modelOptions"
            @update:model-value="onModelValueChange"
          />

          <button
            v-if="pending"
            class="circle-action stop"
            type="button"
            title="停止当前回合"
            @click="$emit('stop')"
          >
            <Square :size="11" fill="currentColor" />
          </button>

          <button
            v-else
            class="circle-action send"
            type="button"
            :disabled="!canSubmit"
            title="发送（Enter）"
            @click="submit"
          >
            <ArrowUp :size="15" :stroke-width="2.2" />
          </button>
        </div>
      </div>
    </div>

    <!-- 输入框下方极简元信息条 -->
    <div class="composer-meta">
      <span class="meta-chip">
        <Monitor :size="11" />
        <span>{{ localDeviceName }}</span>
      </span>
      <span v-if="activeProject" class="meta-chip">
        <FolderGit2 :size="11" />
        <span>{{ activeProject.name }}</span>
      </span>
      <span v-if="currentModelName" class="meta-chip mono">{{ currentModelName }}</span>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import {
  Plus, ShieldCheck, ShieldAlert, Square, ArrowUp, X, CornerDownRight,
  Paperclip, FolderGit2, Monitor,
} from 'lucide-vue-next';
import { store, setActiveProject } from '../../composables/useAppStore.js';
import AgentIcon from '../AgentIcon.vue';
import GoalDialog from './GoalDialog.vue';
import UiSelect from '../ui/UiSelect.vue';

const props = defineProps({
  pending: { type: Boolean, default: false },
  approvalMode: { type: String, default: 'ask' },
  quickModels: { type: Object, default: null },
  replyTo: { type: Object, default: null },
  pendingFiles: { type: Array, default: () => [] },
  placeholder: { type: String, default: '输入任何任务，@ 指定已安装的 Agent，/ 查看指令…' },
});

const emit = defineEmits([
  'send', 'stop', 'add-files', 'remove-file', 'clear-reply',
  'toggle-approval-mode', 'change-model', 'command',
]);

const plainText = ref('');
const dragging = ref(false);
const plusMenuOpen = ref(false);
const slashIndex = ref(0);
const mentionIndex = ref(0);
const mentionQuery = ref(null);
const editorRef = ref(null);
const fileInputRef = ref(null);
const plusMenuRef = ref(null);
const plusBtnRef = ref(null);

const COMMANDS = [
  { name: 'model', hint: '选择当前对话模型' },
  { name: 'goal', hint: '设置或查看长期目标' },
  { name: 'compact', hint: '压缩以上对话上下文' },
  { name: 'permission', hint: '切换工具权限（确认 / 完全权限）' },
  { name: 'export', hint: '导出当前对话记录' },
  { name: 'clear', hint: '清空当前对话（记忆保留）' },
  { name: 'stop', hint: '停止当前回合' },
];

const activeProject = computed(() =>
  (store.projects || []).find((p) => p.id === store.activeProjectId) || null
);

const installedWorkers = computed(() =>
  (store.workers || []).filter((w) => !w.builtin && w.installed)
);

const localDeviceName = computed(() => {
  const local = (store.devices || []).find((d) => d.self || d.local || d.isSelf);
  return local?.name || '本机设备';
});

const computedPlaceholder = computed(() =>
  activeProject.value
    ? `在项目「${activeProject.value.name}」中安排任务，@ 指定 Agent…`
    : props.placeholder
);

const hasText = computed(() => plainText.value.trim().length > 0);

const filteredMentions = computed(() => {
  if (mentionQuery.value === null) return [];
  const q = mentionQuery.value.toLowerCase();
  return installedWorkers.value.filter((w) =>
    !q || `${w.name} ${w.id} ${w.command || ''}`.toLowerCase().includes(q)
  );
});

const mentionVisible = computed(() => mentionQuery.value !== null && installedWorkers.value.length > 0);

const slashQuery = computed(() => {
  if (mentionVisible.value) return null;
  const val = plainText.value;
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

const currentModelName = computed(() => props.quickModels?.default?.model || '');

const canSubmit = computed(() => !store.chat.sending && Boolean(hasText.value || props.pendingFiles.length));

function clearProject() {
  setActiveProject('');
}

function serializeEditor() {
  const el = editorRef.value;
  if (!el) return '';
  let out = '';
  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent.replace(/\u200B/g, '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.dataset?.mention) {
      out += node.dataset.mention;
      return;
    }
    if (node.tagName === 'BR') {
      out += '\n';
      return;
    }
    if (node.tagName === 'DIV' && out && !out.endsWith('\n')) {
      out += '\n';
    }
    for (const child of node.childNodes) walk(child);
  };
  walk(el);
  return out.replace(/\u00A0/g, ' ');
}

function clearEditor() {
  if (editorRef.value) editorRef.value.innerHTML = '';
  plainText.value = '';
  mentionQuery.value = null;
}

function detectMentionTrigger() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) {
    mentionQuery.value = null;
    return;
  }
  const range = sel.getRangeAt(0);
  const node = range.startContainer;
  if (node.nodeType !== Node.TEXT_NODE || !editorRef.value?.contains(node)) {
    mentionQuery.value = null;
    return;
  }
  const before = node.textContent.slice(0, range.startOffset);
  const m = before.match(/(?:^|[^a-zA-Z0-9._-])@([^\s@]*)$/);
  if (m) {
    mentionQuery.value = m[1];
    mentionIndex.value = 0;
    plusMenuOpen.value = false;
  } else {
    mentionQuery.value = null;
  }
}

function onEditorInput() {
  plainText.value = serializeEditor();
  // 清理 Chromium 在 contenteditable 全删后残留的幽灵 <br>
  if (!plainText.value.trim() && editorRef.value && !editorRef.value.querySelector('.mention-chip')) {
    if (editorRef.value.innerHTML !== '') editorRef.value.innerHTML = '';
  }
  slashIndex.value = 0;
  detectMentionTrigger();
}

function onEditorClick(e) {
  // 点击芯片本体上的 × 或直接点中芯片时，若点中删除图标则整块删除
  const chip = e.target?.closest?.('.mention-chip');
  if (chip && e.target?.closest?.('.chip-x')) {
    chip.remove();
    plainText.value = serializeEditor();
    editorRef.value?.focus();
    return;
  }
  detectMentionTrigger();
}

function selectMention(worker) {
  const el = editorRef.value;
  if (!el) return;
  el.focus();
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const node = range.startContainer;

  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent;
    const before = text.slice(0, range.startOffset);
    const match = before.match(/(?:^|[^a-zA-Z0-9._-])(@[^\s@]*)$/);
    if (match) {
      const startPos = range.startOffset - match[1].length;
      range.setStart(node, startPos);
      range.deleteContents();
    }
  }

  // 创建原子级高亮芯片（contenteditable="false"，按一次 Backspace 即可整块删除）
  const chip = document.createElement('span');
  chip.className = 'mention-chip';
  chip.contentEditable = 'false';
  chip.dataset.mention = `@${worker.name}`;
  chip.textContent = `@${worker.name}`;

  const space = document.createTextNode('\u00A0');
  range.insertNode(space);
  range.insertNode(chip);

  // 光标放到空格之后
  const after = document.createRange();
  after.setStartAfter(space);
  after.collapse(true);
  sel.removeAllRanges();
  sel.addRange(after);

  mentionQuery.value = null;
  plainText.value = serializeEditor();
}

function handleAtomicBackspace(e) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) return false;
  const range = sel.getRangeAt(0);
  const { startContainer, startOffset } = range;

  // 情况 1：光标紧跟在芯片后的文本节点开头（或只有一个空格后）
  if (startContainer.nodeType === Node.TEXT_NODE) {
    if (startOffset === 0) {
      const prev = startContainer.previousSibling;
      if (prev?.classList?.contains('mention-chip')) {
        e.preventDefault();
        prev.remove();
        plainText.value = serializeEditor();
        return true;
      }
    }
    if (startOffset === 1 && /^[\s\u00A0]$/.test(startContainer.textContent[0])) {
      const prev = startContainer.previousSibling;
      if (prev?.classList?.contains('mention-chip')) {
        e.preventDefault();
        startContainer.textContent = startContainer.textContent.slice(1);
        prev.remove();
        plainText.value = serializeEditor();
        return true;
      }
    }
  }

  // 情况 2：光标直接在容器元素内、紧跟在芯片之后
  if (startContainer.nodeType === Node.ELEMENT_NODE && startOffset > 0) {
    const prev = startContainer.childNodes[startOffset - 1];
    if (prev?.classList?.contains('mention-chip')) {
      e.preventDefault();
      prev.remove();
      plainText.value = serializeEditor();
      return true;
    }
  }
  return false;
}

function togglePlusMenu() {
  mentionQuery.value = null;
  plusMenuOpen.value = !plusMenuOpen.value;
}

function triggerFilePicker() {
  plusMenuOpen.value = false;
  fileInputRef.value?.click();
}

function runCommand(cmd) {
  plusMenuOpen.value = false;
  clearEditor();
  emit('command', cmd.name);
}

function submit() {
  if (!canSubmit.value) return;
  const raw = serializeEditor().trim();
  if (raw.startsWith('/') && COMMANDS.some((c) => `/${c.name}` === raw)) {
    emit('command', raw.slice(1));
    clearEditor();
    return;
  }
  const finalText = activeProject.value && raw && !raw.includes(activeProject.value.name)
    ? `[项目：${activeProject.value.name}] ${raw}`
    : raw;
  const snapshot = raw;
  emit('send', finalText, () => {
    if (serializeEditor().trim() === snapshot) clearEditor();
  });
}

function onKeydown(e) {
  if (mentionVisible.value) {
    const len = filteredMentions.value.length;
    if (e.key === 'ArrowDown' && len) {
      e.preventDefault();
      mentionIndex.value = (mentionIndex.value + 1) % len;
      return;
    }
    if (e.key === 'ArrowUp' && len) {
      e.preventDefault();
      mentionIndex.value = (mentionIndex.value - 1 + len) % len;
      return;
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && len) {
      e.preventDefault();
      selectMention(filteredMentions.value[mentionIndex.value]);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      mentionQuery.value = null;
      return;
    }
  }

  if (slashVisible.value) {
    const len = filteredCommands.value.length;
    if (e.key === 'ArrowDown' && len) {
      e.preventDefault();
      slashIndex.value = (slashIndex.value + 1) % len;
      return;
    }
    if (e.key === 'ArrowUp' && len) {
      e.preventDefault();
      slashIndex.value = (slashIndex.value - 1 + len) % len;
      return;
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && len) {
      e.preventDefault();
      runCommand(filteredCommands.value[slashIndex.value]);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      clearEditor();
      return;
    }
  }

  if (e.key === 'Backspace') {
    if (handleAtomicBackspace(e)) return;
  }

  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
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
  const items = Array.from(e.clipboardData?.items || []);
  const files = items.map((i) => i.getAsFile()).filter(Boolean);
  if (files.length) {
    e.preventDefault();
    emit('add-files', files);
    return;
  }
  // 粘贴纯文本，避免带入外部 HTML 样式
  const text = e.clipboardData?.getData('text/plain');
  if (text != null) {
    e.preventDefault();
    document.execCommand('insertText', false, text);
    onEditorInput();
  }
}

function onModelValueChange(val) {
  const [provider, model] = String(val || '').split('::');
  if (provider && model) emit('change-model', { provider, model });
}

function handleOutsideClick(e) {
  if (
    plusMenuOpen.value &&
    plusMenuRef.value &&
    !plusMenuRef.value.contains(e.target) &&
    !plusBtnRef.value?.contains(e.target)
  ) {
    plusMenuOpen.value = false;
  }
}

onMounted(() => document.addEventListener('click', handleOutsideClick));
onUnmounted(() => document.removeEventListener('click', handleOutsideClick));
</script>

<style scoped>
.composer-shell {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.composer-box {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px 8px;
  border-radius: 12px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  transition: border-color 0.16s ease, background 0.16s ease;
}
.composer-box:focus-within {
  border-color: var(--border-strong);
}
.composer-box.dragging {
  border-color: var(--working);
  background: var(--bg-elevated);
}

/* 统一二级弹出菜单（@ 提及 / 斜杠命令 / + 整合菜单） */
.pop-menu {
  position: absolute;
  left: 0;
  bottom: calc(100% + 8px);
  width: min(320px, 100%);
  max-height: 320px;
  overflow-y: auto;
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  box-shadow: var(--shadow-md);
  z-index: 50;
}
.pop-head {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-muted);
  padding: 4px 8px 3px;
}
.pop-sep {
  height: 1px;
  background: var(--border-soft);
  margin: 4px 4px;
}
.pop-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 7px;
  text-align: left;
  font-size: 12.5px;
  color: var(--text-primary);
  transition: background 0.12s ease;
}
.pop-item:hover,
.pop-item.active {
  background: var(--bg-hover);
}
.pop-ic {
  color: var(--text-secondary);
  flex: none;
}
.pop-title {
  font-weight: 500;
  color: var(--text-primary);
}
.pop-cmd {
  font-weight: 600;
  color: var(--text-primary);
  min-width: 82px;
}
.pop-sub {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pop-empty {
  padding: 10px 8px;
  font-size: 12px;
  color: var(--text-muted);
  text-align: center;
}

.reply-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 7px;
  background: var(--bg-elevated);
  color: var(--text-secondary);
  font-size: 12px;
}
.reply-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar-close {
  color: var(--text-muted);
  display: grid;
  place-items: center;
}
.bar-close:hover { color: var(--text-primary); }

.context-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ctx-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  font-size: 11.5px;
  color: var(--text-secondary);
}
.ctx-pill.project {
  color: var(--text-primary);
  border-color: var(--border-strong);
}
.ctx-pill button {
  display: grid;
  place-items: center;
  color: var(--text-muted);
}
.ctx-pill button:hover { color: var(--text-primary); }

/* 富文本输入区 */
.composer-input {
  width: 100%;
  min-height: 24px;
  max-height: 180px;
  overflow-y: auto;
  padding: 2px 2px 4px;
  color: var(--text-primary);
  font-size: 13.5px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  outline: none;
}
.composer-input.empty::before {
  content: attr(data-placeholder);
  color: var(--text-muted);
  pointer-events: none;
}
/* 原子级 @Agent 高亮芯片 */
.composer-input :deep(.mention-chip) {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  margin: 0 1px;
  border-radius: 5px;
  background: var(--info-soft);
  border: 1px solid rgba(59, 130, 246, 0.28);
  color: var(--link);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.5;
  user-select: all;
  vertical-align: baseline;
}

.composer-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
  padding-top: 2px;
  min-width: 0;
}
.toolbar-left {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: none;
}
.toolbar-right {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 0 1 auto;
  margin-left: auto;
}

.tool-ic-btn {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  flex: none;
  color: var(--text-secondary);
  transition: background 0.12s ease, color 0.12s ease;
}
.tool-ic-btn:hover,
.tool-ic-btn.active {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.tool-ic-btn.is-warn {
  color: var(--warning);
}
.tool-pill-btn {
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary);
  border: 1px solid transparent;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
.tool-pill-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.tool-pill-btn.is-warn {
  color: var(--warning);
  background: rgba(245, 158, 11, 0.1);
  border-color: rgba(245, 158, 11, 0.24);
}
.tool-pill-btn.is-warn:hover {
  background: rgba(245, 158, 11, 0.16);
}

/* 极简无边框风格模型下拉（参考 Claude / Cursor / Orca） */
.minimal-model-select {
  width: auto !important;
  min-width: 0;
  max-width: min(195px, 40vw);
  flex: 0 1 auto;
}
.minimal-model-select :deep(.ui-select-trigger) {
  border-color: transparent !important;
  background: transparent !important;
  color: var(--text-secondary);
  padding: 0 6px;
  height: 28px;
  min-width: 0;
}
.minimal-model-select :deep(.ui-select-trigger:hover) {
  background: var(--bg-hover) !important;
  color: var(--text-primary);
}

.circle-action {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  flex: none;
  display: grid;
  place-items: center;
  background: var(--accent);
  color: var(--accent-fg);
  transition: opacity 0.14s ease, transform 0.1s ease;
}
.circle-action:hover:not(:disabled) {
  opacity: 0.9;
}
.circle-action:active:not(:disabled) {
  transform: scale(0.94);
}
.circle-action:disabled {
  opacity: 0.28;
}

.composer-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 4px;
  font-size: 11px;
  color: var(--text-muted);
}
.meta-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.meta-right {
  margin-left: auto;
  flex: none;
}
</style>
