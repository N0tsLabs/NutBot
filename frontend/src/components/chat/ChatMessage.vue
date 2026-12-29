<template>
  <!-- 独立工具调用消息：仅渲染极简单行轨迹，不渲染 AI 回复头 / 「完成」大字 / 操作栏 -->
  <div v-if="isToolMsg" class="msg-tool-only">
    <ToolCallCard
      :name="message.tool || message.name"
      :args="message.args"
      :result="message.result"
      :status="message.ok === false ? 'failed' : 'done'"
      :ok="message.ok !== false"
      :ms="message.ms"
    />
  </div>

  <article
    v-else
    class="msg-row"
    :class="[
      isUser ? 'is-user' : 'is-assistant',
      { 'grouped-prev': groupedPrev, 'grouped-next': isCompact },
    ]"
  >
    <div class="msg-body">
      <div v-if="message.replyTo" class="msg-reply-quote">
        <CornerDownRight :size="12" />
        <span>{{ message.replyTo.quote || message.replyTo.preview || message.replyTo.text || '引用消息' }}</span>
      </div>

      <!-- Orca 风格可点击展开的「耗时与执行详情」标题行（AI 回复专属，同一 runId 仅显示一次） -->
      <div v-if="!isUser && !groupedPrev && !hideTurnHeader && (blocks.length || toolList.length || thinkingText)" class="turn-header-wrap">
        <button
          type="button"
          class="turn-header-btn"
          @click="traceOpen = !traceOpen"
        >
          <span class="tabular">{{ turnDurationLabel }}</span>
          <span v-if="effectiveToolCount" class="turn-summary-tag">· 调用 {{ effectiveToolCount }} 个工具</span>
          <span v-else-if="thinkingText" class="turn-summary-tag">· 含思考过程</span>
          <ChevronRight :size="12" class="turn-chev" :class="{ open: traceOpen }" />
        </button>

        <div v-if="traceOpen" class="turn-trace-panel">
          <div class="trace-meta-row">
            <span v-if="modelName" class="trace-chip">
              <AgentIcon :name="modelName" :size="12" />
              <span class="mono">{{ modelName }}</span>
            </span>
            <span v-if="timeText" class="trace-chip tabular">完成于 {{ timeText }}</span>
            <span v-if="tokenText" class="trace-chip mono">{{ tokenText }}</span>
          </div>

          <ThinkingBlock v-if="thinkingText" :text="thinkingText" :default-open="true" />

          <div v-if="toolList.length" class="msg-tools">
            <ToolCallCard
              v-for="(t, i) in toolList"
              :key="t.id || i"
              :name="t.tool || t.name"
              :args="t.args"
              :result="t.result"
              :status="t.ok === false ? 'failed' : 'done'"
              :ok="t.ok !== false"
              :ms="t.ms"
            />
          </div>

          <div v-if="!thinkingText && !toolList.length" class="trace-direct-note">
            主助理直接生成了本轮回复，未调用外部工具。
          </div>
        </div>
      </div>

      <!-- 如果未展开明细但有工具调用，仍以 Orca 紧凑单行展示摘要 -->
      <div v-if="!traceOpen && toolList.length" class="msg-tools">
        <ToolCallCard
          v-for="(t, i) in toolList"
          :key="t.id || i"
          :name="t.tool || t.name"
          :args="t.args"
          :result="t.result"
          :status="t.ok === false ? 'failed' : 'done'"
          :ok="t.ok !== false"
          :ms="t.ms"
        />
      </div>

      <!-- 正文：用户消息使用右对齐炭黑气泡，AI 回复直接无框纯文本铺在画布上 -->
      <div v-if="blocks.length" class="msg-content" :class="{ 'user-bubble': isUser }">
        <template v-for="(block, idx) in blocks" :key="idx">
          <div v-if="block.type === 'code'" class="code-block">
            <div class="code-head">
              <span class="mono">{{ block.lang || 'text' }}</span>
              <button class="code-copy" type="button" @click="copyText(block.code)">
                <Copy :size="12" /> 复制
              </button>
            </div>
            <pre class="code-pre mono"><code v-html="highlightCode(block.code, block.lang)" /></pre>
          </div>
          <div v-else class="msg-rich">
            <template v-for="(line, li) in block.lines" :key="li">
              <hr v-if="line.kind === 'hr'" class="msg-hr" />
              <h4 v-else-if="line.kind === 'heading'" class="msg-heading">
                <template v-for="(tok, ti) in line.tokens" :key="ti">
                  <strong v-if="tok.type === 'bold'">{{ tok.value }}</strong>
                  <code v-else-if="tok.type === 'code'" class="inline-code mono">{{ tok.value }}</code>
                  <span v-else-if="tok.type === 'mention'" class="mention-tag">{{ tok.value }}</span>
                  <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noopener noreferrer">{{ tok.value }}</a>
                  <template v-else>{{ tok.value }}</template>
                </template>
              </h4>
              <div v-else-if="line.kind === 'ol' || line.kind === 'ul'" class="msg-list-item" :class="`is-${line.kind}`">
                <span class="msg-list-marker tabular">{{ line.marker }}</span>
                <span class="msg-list-body">
                  <template v-for="(tok, ti) in line.tokens" :key="ti">
                    <strong v-if="tok.type === 'bold'">{{ tok.value }}</strong>
                    <code v-else-if="tok.type === 'code'" class="inline-code mono">{{ tok.value }}</code>
                    <span v-else-if="tok.type === 'mention'" class="mention-tag">{{ tok.value }}</span>
                    <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noopener noreferrer">{{ tok.value }}</a>
                    <template v-else>{{ tok.value }}</template>
                  </template>
                </span>
              </div>
              <blockquote v-else-if="line.kind === 'quote'" class="msg-quote">
                <template v-for="(tok, ti) in line.tokens" :key="ti">
                  <strong v-if="tok.type === 'bold'">{{ tok.value }}</strong>
                  <code v-else-if="tok.type === 'code'" class="inline-code mono">{{ tok.value }}</code>
                  <span v-else-if="tok.type === 'mention'" class="mention-tag">{{ tok.value }}</span>
                  <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noopener noreferrer">{{ tok.value }}</a>
                  <template v-else>{{ tok.value }}</template>
                </template>
              </blockquote>
              <p v-else class="msg-paragraph">
                <template v-for="(tok, ti) in line.tokens" :key="ti">
                  <strong v-if="tok.type === 'bold'">{{ tok.value }}</strong>
                  <code v-else-if="tok.type === 'code'" class="inline-code mono">{{ tok.value }}</code>
                  <span v-else-if="tok.type === 'mention'" class="mention-tag">{{ tok.value }}</span>
                  <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noopener noreferrer">{{ tok.value }}</a>
                  <template v-else>{{ tok.value }}</template>
                </template>
              </p>
            </template>
          </div>
        </template>
      </div>

      <!-- 附件文件标签 -->
      <div v-if="(message.files || []).length" class="msg-files">
        <span v-for="(file, i) in message.files" :key="'file-' + i" class="file-pill">
          <Paperclip :size="11" /> {{ file.name }}
        </span>
      </div>

      <!-- 附件图片 -->
      <div v-if="images.length" class="msg-images">
        <button
          v-for="(img, idx) in images"
          :key="idx"
          type="button"
          class="msg-image-btn"
          @click="$emit('preview-image', img)"
        >
          <img :src="img" alt="附件图片" />
        </button>
      </div>

      <!-- 关联委托任务条（参考 Orca Started worker 行风格） -->
      <button
        v-if="taskCard"
        type="button"
        class="task-dispatch-row"
        @click="$emit('open-session', taskCard.id)"
      >
        <AgentIcon :name="taskCard.worker || taskCard.workerLabel || 'builtin'" :size="14" />
        <span class="td-verb">{{ ['running', 'waiting'].includes(taskCard.status) ? '正在执行' : '已派发' }}</span>
        <strong class="td-title">{{ taskCard.title || '后台任务' }}</strong>
        <span v-if="taskCard.summary" class="td-summary">{{ taskCard.summary }}</span>
        <span v-if="['running', 'waiting'].includes(taskCard.status)" class="orca-spinner sm" />
        <ChevronRight v-else :size="13" class="td-chev" />
      </button>

      <!-- 决策圆桌 -->
      <RoundtableCard
        v-if="message.roundtable"
        :roundtable="message.roundtable"
        @decide="(txt) => $emit('quick-send', txt)"
      />

      <!-- 极简底部操作栏（参考 Orca 弱化图标 + 时间） -->
      <div v-if="!isCompact || tokenText" class="msg-foot">
        <div class="msg-actions">
          <button v-if="cleanText" class="foot-icon-btn" type="button" title="复制" @click="copyText(cleanText)">
            <Copy :size="12" />
          </button>
          <button v-if="!isUser" class="foot-icon-btn" type="button" title="引用回复" @click="$emit('reply', message)">
            <Reply :size="12" />
          </button>
        </div>
        <span v-if="!isCompact && timeText" class="foot-meta tabular">{{ timeText }}</span>
        <span v-if="tokenText" class="foot-meta mono">{{ tokenText }}</span>
      </div>
    </div>
  </article>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { Copy, Reply, CornerDownRight, Paperclip, ChevronRight } from 'lucide-vue-next';
import { api } from '../../services/api.js';
import AgentIcon from '../AgentIcon.vue';
import ThinkingBlock from './ThinkingBlock.vue';
import ToolCallCard from './ToolCallCard.vue';
import RoundtableCard from './RoundtableCard.vue';
import { fmtTime, fmtElapsed } from '../../utils/format.js';
import { highlightCode } from '../../utils/highlight.js';
import { toast } from '../../composables/useToast.js';

const props = defineProps({
  message: { type: Object, required: true },
  turnMeta: { type: Object, default: null },
  groupedPrev: { type: Boolean, default: false },
  groupedNext: { type: Boolean, default: false },
  hideTurnHeader: { type: Boolean, default: false },
});

defineEmits(['reply', 'preview-image', 'open-session', 'quick-send']);

const isUser = computed(() => props.message.role === 'user');
const isToolMsg = computed(() => props.message.role === 'tool' || props.message.kind === 'tool');
const isCompact = computed(() => Boolean(props.message.compact || props.groupedNext));
const traceOpen = ref(false);

const modelName = computed(() =>
  props.message.model || props.message.meta?.model || props.turnMeta?.model || ''
);

const effectiveToolCount = computed(() =>
  Math.max(toolList.value.length, Number(props.message.toolCount || 0), Number(props.turnMeta?.toolCount || 0))
);

const turnDurationLabel = computed(() => {
  const ms = Number(
    props.message.runMs ||
    props.message.elapsedMs ||
    props.message.ms ||
    props.message.durationMs ||
    props.turnMeta?.runMs ||
    0
  );
  if (ms > 0) return `已工作 ${fmtElapsed(ms)}`;
  const toolMs = toolList.value.reduce((sum, t) => sum + (Number(t.ms) || 0), 0);
  if (toolMs > 0) return `已工作 ${fmtElapsed(toolMs)}`;
  return timeText.value ? `回复于 ${timeText.value}` : '执行详情';
});

const extracted = computed(() => {
  const raw = String(props.message.text || props.message.content || '');
  const explicitThinking = String(props.message.thinking || props.message.reasoning || '').trim();
  const thinkMatches = [];
  const stripped = raw.replace(/<think>([\s\S]*?)<\/think>/gi, (_m, inner) => {
    if (inner.trim()) thinkMatches.push(inner.trim());
    return '';
  }).trim();
  const thinking = [explicitThinking, ...thinkMatches].filter(Boolean).join('\n\n');
  return { thinking, text: stripped };
});

const thinkingText = computed(() => extracted.value.thinking);
const cleanText = computed(() => extracted.value.text);

function tokenizeInline(str) {
  const tokens = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\[([^\]]+)\]\((https?:\/\/[^)]+)\)|@(?:Claude Code|DeepSeek Harness|Gemini CLI|GitHub Copilot CLI|Qwen Code|Kimi Code|MiniMax Code|CodeBuddy Code|GLM Code CLI|Trae CLI|Cursor CLI|Grok CLI|Cline CLI|Kilo Code CLI|Auggie CLI|Factory Droid|OpenHands CLI|OpenCode|Codex|Aider|Goose|Amp|Crush|[\w\u4e00-\u9fa5.-]+))/g;
  let last = 0;
  let m;
  while ((m = re.exec(str)) !== null) {
    if (m.index > last) tokens.push({ type: 'text', value: str.slice(last, m.index) });
    const raw = m[0];
    if (raw.startsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('@')) {
      tokens.push({ type: 'mention', value: raw });
    } else {
      tokens.push({ type: 'link', value: m[2], href: m[3] });
    }
    last = m.index + raw.length;
  }
  if (last < str.length) tokens.push({ type: 'text', value: str.slice(last) });
  return tokens.length ? tokens : [{ type: 'text', value: str }];
}

function parseTextLines(text) {
  // 合并模型偶尔把有序/无序列表编号与正文拆成两行的情况（如 "2.\n**标题**" -> "2. **标题**"）
  const normalized = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/^([ \t]*(?:\d+[.)]|[-*•]))[ \t]*\n+[ \t]*(?=\S)/gm, '$1 ');

  const out = [];
  for (const rawLine of normalized.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      out.push({ kind: 'hr', tokens: [] });
      continue;
    }
    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      out.push({ kind: 'heading', tokens: tokenizeInline(headingMatch[1]) });
      continue;
    }
    const olMatch = rawLine.match(/^\s*(\d+[.)])\s+(.+)$/);
    if (olMatch) {
      out.push({ kind: 'ol', marker: olMatch[1], tokens: tokenizeInline(olMatch[2]) });
      continue;
    }
    const ulMatch = rawLine.match(/^\s*[-*•]\s+(.+)$/);
    if (ulMatch) {
      out.push({ kind: 'ul', marker: '•', tokens: tokenizeInline(ulMatch[1]) });
      continue;
    }
    const quoteMatch = rawLine.match(/^\s*>\s?(.*)$/);
    if (quoteMatch) {
      out.push({ kind: 'quote', tokens: tokenizeInline(quoteMatch[1]) });
      continue;
    }
    out.push({ kind: 'p', tokens: tokenizeInline(rawLine) });
  }
  return out;
}

const blocks = computed(() => {
  const text = cleanText.value;
  if (!text) return [];
  const out = [];
  const regex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let match;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      const before = text.slice(last, match.index).trim();
      if (before) out.push({ type: 'text', lines: parseTextLines(before) });
    }
    out.push({ type: 'code', lang: match[1] || 'text', code: match[2].replace(/\n$/, '') });
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    const rest = text.slice(last).trim();
    if (rest) out.push({ type: 'text', lines: parseTextLines(rest) });
  }
  return out;
});

const toolList = computed(() => {
  if (props.message.role === 'tool') return [props.message];
  const tools = props.message.tools || props.message.toolCalls || [];
  return Array.isArray(tools) ? tools : [];
});

const images = ref([]);
watch(() => props.message.images || props.message.attachments, async (list, _, invalidate) => {
  const urls = [];
  let active = true;
  invalidate(() => {
    active = false;
    urls.forEach((url) => URL.revokeObjectURL(url));
  });
  images.value = [];
  if (!Array.isArray(list)) return;
  const results = await Promise.all(list.map(async (item) => {
    const source = typeof item === 'string' ? item : item?.sha || item?.url || '';
    if (/^(data:image\/|blob:)/.test(source)) return source;
    const sha = source.replace(/^\/api\/blobs\//, '');
    if (!/^[a-f0-9]{64}$/i.test(sha)) return '';
    const blob = await api('/api/blobs/' + sha, { binary: true }).catch(() => null);
    if (!blob || !active) return '';
    const url = URL.createObjectURL(blob);
    urls.push(url);
    return url;
  }));
  if (active) images.value = results.filter(Boolean);
}, { immediate: true });

const taskCard = computed(() => props.message.taskCard || props.message.task || null);
const timeText = computed(() => fmtTime(props.message.at || props.message.createdAt));
const tokenText = computed(() => {
  const usage = props.message.usage || props.turnMeta?.usage;
  if (!usage) return '';
  const total = Number(usage.input || 0) + Number(usage.output || 0);
  return total ? `${(total / 1000).toFixed(1)}k tok` : '';
});

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制到剪贴板');
  } catch {
    toast('复制失败', true);
  }
}
</script>

<style scoped>
.msg-tool-only {
  margin-bottom: 8px;
}
.msg-row {
  display: flex;
  flex-direction: column;
  margin-bottom: 22px;
}
.msg-row.is-user {
  margin-top: 12px;
  margin-bottom: 24px;
}
.msg-row.is-user:first-child {
  margin-top: 0;
}
.msg-row.grouped-prev {
  margin-top: 0;
}
.msg-row.grouped-next {
  margin-bottom: 10px;
}

.msg-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.is-user .msg-body {
  align-items: flex-end;
}
.is-assistant .msg-body {
  align-items: stretch;
}

.msg-reply-quote {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 7px;
  background: var(--bg-surface);
  border: 1px solid var(--border-soft);
  color: var(--text-muted);
  font-size: 12px;
  max-width: 82%;
}
.msg-reply-quote span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.msg-tools {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.turn-header-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.turn-header-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  width: fit-content;
  padding: 2px 6px 2px 0;
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-muted);
  transition: color 0.14s ease, background 0.14s ease;
}
.turn-header-btn:hover {
  color: var(--text-secondary);
}
.turn-summary-tag {
  font-size: 11.5px;
  color: var(--text-muted);
}
.turn-chev {
  opacity: 0.65;
  transition: transform 0.16s var(--ease-out);
}
.turn-chev.open {
  transform: rotate(90deg);
}
.turn-trace-panel {
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.trace-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.trace-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-soft);
  font-size: 11px;
  color: var(--text-secondary);
}
.trace-direct-note {
  font-size: 11.5px;
  color: var(--text-muted);
}

/* 用户气泡（Orca 风格：右对齐、炭黑卡片、14px 圆角、极细边框） */
.msg-content {
  min-width: 0;
  color: var(--text-body);
  font-size: 13.5px;
  line-height: 1.68;
}
.msg-content.user-bubble {
  width: fit-content;
  max-width: 78%;
  padding: 12px 16px;
  border-radius: 16px;
  background: var(--user-bubble);
  border: 1px solid var(--user-border);
  color: var(--text-primary);
  line-height: 1.65;
}

.msg-rich {
  display: flex;
  flex-direction: column;
  gap: 6px;
  word-break: break-word;
}
.msg-heading {
  margin: 4px 0 2px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}
.msg-hr {
  border: none;
  border-top: 1px solid var(--border-soft);
  margin: 6px 0;
}
.msg-list-item {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 7px;
  align-items: baseline;
  padding-left: 2px;
}
.msg-list-marker {
  color: var(--text-muted);
  font-weight: 500;
  white-space: nowrap;
  user-select: none;
}
.msg-list-item.is-ol .msg-list-marker {
  min-width: 18px;
}
.msg-list-body {
  min-width: 0;
  white-space: pre-wrap;
  word-break: break-word;
}
.msg-quote {
  margin: 2px 0;
  padding: 2px 0 2px 10px;
  border-left: 2px solid var(--border-strong);
  color: var(--text-secondary);
  white-space: pre-wrap;
}
.msg-paragraph {
  margin: 0;
  white-space: pre-wrap;
}
.inline-code {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-soft);
  font-size: 12px;
  color: var(--text-primary);
}
.mention-tag {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  margin: 0 1px;
  border-radius: 5px;
  background: var(--info-soft);
  color: var(--link);
  font-weight: 500;
  font-size: 12.5px;
  line-height: 1.5;
}

.code-block {
  margin: 6px 0;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg-code);
  overflow: hidden;
}
.code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 10px;
  border-bottom: 1px solid var(--border-soft);
  font-size: 11px;
  color: var(--text-muted);
}
.code-copy {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--text-secondary);
  padding: 2px 6px;
  border-radius: 5px;
}
.code-copy:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.code-pre {
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  line-height: 1.55;
  overflow-x: auto;
  color: var(--text-primary);
}

.msg-files {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.file-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  font-size: 11.5px;
  color: var(--text-secondary);
}

.msg-images {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.msg-image-btn {
  border-radius: 9px;
  overflow: hidden;
  border: 1px solid var(--border);
  max-width: 240px;
  max-height: 180px;
}
.msg-image-btn img {
  display: block;
  max-width: 240px;
  max-height: 180px;
  object-fit: cover;
}

/* 委托任务行（参考 Orca Started worker 行） */
.task-dispatch-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 12.5px;
  text-align: left;
  transition: background 0.14s ease, border-color 0.14s ease;
}
.task-dispatch-row:hover {
  background: var(--bg-hover);
  border-color: var(--border-strong);
}
.td-verb {
  color: var(--text-muted);
  flex: none;
}
.td-title {
  color: var(--text-primary);
  font-weight: 600;
  flex: none;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.td-summary {
  flex: 1;
  min-width: 0;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.td-chev {
  margin-left: auto;
  color: var(--text-muted);
  flex: none;
}

/* 极简弱化页脚 */
.msg-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 20px;
  opacity: 0.65;
  transition: opacity 0.15s ease;
}
.msg-row:hover .msg-foot {
  opacity: 1;
}
.is-user .msg-foot {
  flex-direction: row-reverse;
}
.msg-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.foot-icon-btn {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  color: var(--text-muted);
  transition: background 0.12s ease, color 0.12s ease;
}
.foot-icon-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.foot-meta {
  font-size: 11px;
  color: var(--text-muted);
}
</style>
