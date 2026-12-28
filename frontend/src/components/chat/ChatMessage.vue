<template>
  <article
    class="msg-row"
    :class="[
      isUser ? 'is-user' : 'is-assistant',
      { 'grouped-prev': groupedPrev, 'grouped-next': isCompact },
    ]"
  >
    <div
      class="msg-avatar"
      :class="[isUser ? 'user' : 'assistant', { 'avatar-hidden': groupedPrev }]"
    >
      <User v-if="isUser" :size="15" />
      <Bot v-else :size="15" />
    </div>

    <div class="msg-body">
      <div v-if="message.replyTo" class="msg-reply-quote">
        <CornerDownRight :size="12" />
        <span class="muted small">{{ message.replyTo.quote || message.replyTo.preview || message.replyTo.text || '引用消息' }}</span>
      </div>

      <!-- 思考过程（Codex 风格可折叠块） -->
      <ThinkingBlock v-if="thinkingText" :text="thinkingText" />

      <!-- 工具调用轨迹 -->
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

      <!-- 文本与代码块（支持行内 Markdown） -->
      <div v-if="blocks.length" class="msg-bubble" :class="{ 'user-bubble': isUser }">
        <template v-for="(block, idx) in blocks" :key="idx">
          <div v-if="block.type === 'code'" class="code-block">
            <div class="code-head">
              <span class="mono small">{{ block.lang || 'text' }}</span>
              <button class="btn ghost sm" type="button" @click="copyText(block.code)">
                <Copy :size="12" /> 复制
              </button>
            </div>
            <pre class="code-pre mono"><code>{{ block.code }}</code></pre>
          </div>
          <div v-else class="msg-rich">
            <template v-for="(line, li) in block.lines" :key="li">
              <h4 v-if="line.heading" class="msg-heading">
                <template v-for="(tok, ti) in line.tokens" :key="ti">
                  <strong v-if="tok.type === 'bold'">{{ tok.value }}</strong>
                  <code v-else-if="tok.type === 'code'" class="inline-code mono">{{ tok.value }}</code>
                  <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noopener noreferrer">{{ tok.value }}</a>
                  <template v-else>{{ tok.value }}</template>
                </template>
              </h4>
              <p v-else class="msg-paragraph">
                <template v-for="(tok, ti) in line.tokens" :key="ti">
                  <strong v-if="tok.type === 'bold'">{{ tok.value }}</strong>
                  <code v-else-if="tok.type === 'code'" class="inline-code mono">{{ tok.value }}</code>
                  <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noopener noreferrer">{{ tok.value }}</a>
                  <template v-else>{{ tok.value }}</template>
                </template>
              </p>
            </template>
          </div>
        </template>
      </div>

      <!-- 附件图片 -->
      <div v-for="(file, i) in message.files || []" :key="'file-' + i" class="badge">{{ file.name }}</div>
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

      <!-- 关联任务卡片 -->
      <div v-if="taskCard" class="task-link card">
        <div class="task-link-info">
          <span class="status-dot" :class="taskCard.status || 'idle'" />
          <strong>{{ taskCard.title || '后台任务' }}</strong>
          <span v-if="taskCard.summary" class="muted small">{{ taskCard.summary }}</span>
        </div>
        <button class="btn sm" type="button" @click="$emit('open-session', taskCard.id)">
          查看任务
        </button>
      </div>

      <!-- 决策圆桌 -->
      <RoundtableCard
        v-if="message.roundtable"
        :roundtable="message.roundtable"
        @decide="(txt) => $emit('quick-send', txt)"
      />

      <!-- 页脚（紧凑分片不渲染底部操作栏，避免连续句子间出现大块空白） -->
      <div v-if="!isCompact || tokenText" class="msg-foot">
        <span v-if="!isCompact" class="faint small">{{ timeText }}</span>
        <span v-if="tokenText" class="faint small mono">{{ tokenText }}</span>
        <div class="msg-actions">
          <button v-if="!isUser" class="btn ghost sm" type="button" @click="$emit('reply', message)">
            <Reply :size="12" /> 回复
          </button>
          <button v-if="cleanText" class="btn ghost sm" type="button" @click="copyText(cleanText)">
            <Copy :size="12" /> 复制
          </button>
        </div>
      </div>
    </div>
  </article>
</template>

<script setup>
import { api } from '../../services/api.js';
import { computed, ref, watch } from 'vue';
import { User, Bot, Copy, Reply, CornerDownRight } from 'lucide-vue-next';
import ThinkingBlock from './ThinkingBlock.vue';
import ToolCallCard from './ToolCallCard.vue';
import RoundtableCard from './RoundtableCard.vue';
import { fmtTime } from '../../utils/format.js';
import { toast } from '../../composables/useToast.js';

const props = defineProps({
  message: { type: Object, required: true },
  groupedPrev: { type: Boolean, default: false },
  groupedNext: { type: Boolean, default: false },
});

defineEmits(['reply', 'preview-image', 'open-session', 'quick-send']);

const isUser = computed(() => props.message.role === 'user');
const isCompact = computed(() => Boolean(props.message.compact || props.groupedNext));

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
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\[([^\]]+)\]\((https?:\/\/[^)]+)\))/g;
  let last = 0;
  let m;
  while ((m = re.exec(str)) !== null) {
    if (m.index > last) tokens.push({ type: 'text', value: str.slice(last, m.index) });
    const raw = m[0];
    if (raw.startsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else {
      tokens.push({ type: 'link', value: m[2], href: m[3] });
    }
    last = m.index + raw.length;
  }
  if (last < str.length) tokens.push({ type: 'text', value: str.slice(last) });
  return tokens.length ? tokens : [{ type: 'text', value: str }];
}

function parseTextLines(text) {
  return text.split(/\n/).map((rawLine) => {
    const headingMatch = rawLine.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      return { heading: true, tokens: tokenizeInline(headingMatch[1]) };
    }
    return { heading: false, tokens: tokenizeInline(rawLine) };
  });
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
  const usage = props.message.usage;
  if (!usage) return '';
  const total = Number(usage.input || 0) + Number(usage.output || 0);
  return total ? `${(total / 1000).toFixed(1)}k tokens` : '';
});

async function copyText(str) {
  try {
    await navigator.clipboard.writeText(str || '');
    toast('已复制到剪贴板');
  } catch {
    toast('复制失败', true);
  }
}
</script>

<style scoped>
.msg-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 10px 0;
}
.msg-row.grouped-prev {
  padding-top: 1px;
}
.msg-row.grouped-next {
  padding-bottom: 1px;
}
.msg-row.grouped-next .msg-paragraph:last-child {
  margin-bottom: 0;
}
.msg-row.is-user {
  flex-direction: row-reverse;
}
.msg-avatar {
  width: 30px;
  height: 30px;
  border-radius: var(--radius-sm);
  display: grid;
  place-items: center;
  flex: none;
  margin-top: 2px;
}
.msg-avatar.avatar-hidden {
  visibility: hidden;
}
.msg-avatar.assistant {
  background: var(--accent-soft);
  color: var(--accent);
  border: 1px solid var(--accent-border);
}
.msg-avatar.user {
  background: var(--bg-muted);
  color: var(--text-secondary);
  border: 1px solid var(--border);
}
.msg-body {
  flex: 1;
  min-width: 0;
  max-width: 780px;
}
.is-user .msg-body {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
.msg-reply-quote {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  margin-bottom: 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  border-left: 2px solid var(--accent);
}
.msg-tools {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 8px;
}
.msg-bubble {
  font-size: 14px;
  line-height: 1.65;
  color: var(--text-primary);
}
.msg-bubble.user-bubble {
  background: var(--user-bubble);
  border: 1px solid var(--user-border);
  padding: 10px 14px;
  border-radius: var(--radius-md);
}
.msg-rich {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.msg-heading {
  margin: 4px 0 2px;
  font-size: 15px;
  font-weight: 650;
}
.msg-paragraph {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
}
.inline-code {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--bg-code);
  border: 1px solid var(--border-soft);
  font-size: 12.5px;
}
.msg-rich + .code-block,
.code-block + .msg-rich {
  margin-top: 10px;
}
.code-block {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-code);
  overflow: hidden;
}
.code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 10px;
  border-bottom: 1px solid var(--border-soft);
  background: var(--bg-muted);
}
.code-pre {
  margin: 0;
  padding: 12px;
  font-size: 12.5px;
  line-height: 1.55;
  overflow-x: auto;
}
.msg-images {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.msg-image-btn {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  overflow: hidden;
  max-width: 240px;
  max-height: 180px;
}
.msg-image-btn img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.task-link {
  margin-top: 8px;
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.task-link-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.msg-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
  min-height: 24px;
}
.msg-actions {
  display: inline-flex;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.task-link > button { flex-shrink: 0; }
.task-link-info { flex-wrap: wrap; }
.task-link-info .small { flex-basis: 100%; overflow-wrap: anywhere; }
.msg-foot { flex-wrap: wrap; }
@media (max-width: 760px), (hover: none) {
  .msg-row .msg-actions { opacity: 1; }
  .task-link { flex-wrap: wrap; }
}
.msg-row:focus-within .msg-actions, .msg-row:hover .msg-actions {
  opacity: 1;
}
</style>
