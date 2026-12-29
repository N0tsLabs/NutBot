<template>
  <div v-if="pending || streaming || thinkingText || runningSteps.length" class="live-flow">
    <!-- 唯一统一的运行状态行：琥珀金旋转环 + 阶段与耗时 + 随机风趣语录（每 10 秒轮换） -->
    <div v-if="pending" class="live-status-bar">
      <span class="orca-spinner sm" />
      <span class="live-phase">{{ phaseLabel }}</span>
      <span v-if="elapsedText" class="live-elapsed tabular">{{ elapsedText }}</span>
      <span class="live-sep" aria-hidden="true">|</span>
      <Transition name="quip-fade" mode="out-in">
        <span :key="currentQuip" class="live-quip">{{ currentQuip }}</span>
      </Transition>
    </div>

    <!-- 正在执行的当前工具（统一使用极简时间线卡片） -->
    <ToolTimelineCard
      v-if="runningSteps.length"
      :steps="runningSteps"
      :live="true"
    />

    <!-- 思考流（默认折叠，不与状态行争抢注意力） -->
    <ThinkingBlock
      v-if="thinkingText"
      :text="thinkingText"
      :streaming="Boolean(pending && !streaming)"
      :default-open="false"
    />

    <!-- 魔法渐变浮现流式正文 -->
    <div v-if="streamTokens.length" class="live-stream">
      <div class="live-stream-text">
        <span
          v-for="tok in streamTokens"
          :key="tok.id"
          class="stream-token"
        >{{ tok.text }}</span><span v-if="pending" class="stream-cursor" aria-hidden="true" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch, onMounted, onUnmounted } from 'vue';
import ThinkingBlock from './ThinkingBlock.vue';
import ToolTimelineCard from './ToolTimelineCard.vue';
import { fmtElapsed } from '../../utils/format.js';
import { pickRandomQuip } from '../../utils/thinkingQuips.js';

const props = defineProps({
  liveRun: { type: Object, default: null },
  streaming: { type: String, default: '' },
  thinkingText: { type: String, default: '' },
  activity: { type: String, default: '' },
  pending: { type: Boolean, default: false },
});

const now = ref(Date.now());
const currentQuip = ref(pickRandomQuip());
const streamTokens = ref([]);
let consumedLen = 0;
let tokenSeq = 0;
let clockTimer = null;
let quipTimer = null;

// 每 10 秒随机切换一句风趣提示语；每次新一轮开始也换一句
watch(
  () => props.pending,
  (isPending) => {
    clearInterval(quipTimer);
    quipTimer = null;
    if (isPending) {
      currentQuip.value = pickRandomQuip(currentQuip.value);
      quipTimer = setInterval(() => {
        currentQuip.value = pickRandomQuip(currentQuip.value);
      }, 10_000);
    }
  },
  { immediate: true }
);

// 将流式增量切成细腻的 2~4 字片段，保持旧节点稳定不闪烁，新片段平滑淡入
watch(
  () => props.streaming,
  (val) => {
    const text = String(val || '');
    if (!text) {
      streamTokens.value = [];
      consumedLen = 0;
      return;
    }
    if (text.length < consumedLen) {
      streamTokens.value = [{ id: ++tokenSeq, text }];
      consumedLen = text.length;
      return;
    }
    const delta = text.slice(consumedLen);
    if (!delta) return;
    consumedLen = text.length;

    const pieces = delta.match(/(\s+|\S{1,3})/g) || [delta];
    const next = streamTokens.value.slice();
    for (const p of pieces) {
      next.push({ id: ++tokenSeq, text: p });
    }
    streamTokens.value = next;
  },
  { immediate: true }
);

onMounted(() => {
  clockTimer = setInterval(() => {
    if (props.pending) now.value = Date.now();
  }, 250);
});
onUnmounted(() => {
  clearInterval(clockTimer);
  clearInterval(quipTimer);
});

const runningSteps = computed(() =>
  (props.liveRun?.steps || []).filter((s) => s.status === 'running' || s.status === 'waiting')
);

const elapsedText = computed(() => {
  if (!props.liveRun?.startedAt) return '';
  return fmtElapsed(Math.max(0, now.value - props.liveRun.startedAt));
});

const phaseLabel = computed(() => {
  if (props.streaming) return '正在输出';
  if (runningSteps.value.length) return '正在执行工具';
  return '正在思考';
});
</script>

<style scoped>
.live-flow {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 6px 0 14px;
}

.live-status-bar {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--text-secondary);
  min-height: 22px;
  flex-wrap: wrap;
}
.live-phase {
  color: var(--text-primary);
  font-weight: 500;
}
.live-elapsed {
  font-size: 12px;
  color: var(--text-muted);
}
.live-sep {
  color: var(--border-strong);
  font-size: 11px;
}
.live-quip {
  font-size: 12px;
  color: var(--text-muted);
}

.quip-fade-enter-active,
.quip-fade-leave-active {
  transition: opacity 0.28s ease, transform 0.28s ease;
}
.quip-fade-enter-from {
  opacity: 0;
  transform: translateY(3px);
}
.quip-fade-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}

.live-steps {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.live-stream-text {
  margin: 0;
  font-family: var(--font-sans);
  font-size: 13.5px;
  line-height: 1.72;
  color: var(--text-body);
  white-space: pre-wrap;
  word-break: break-word;
}

/* 魔法流式渐变浮现动画 */
.stream-token {
  display: inline;
  animation: tokenMagicReveal 0.38s cubic-bezier(0.16, 1, 0.3, 1) both;
}

@keyframes tokenMagicReveal {
  0% {
    opacity: 0;
    filter: blur(4px);
    color: var(--text-primary);
  }
  55% {
    opacity: 0.85;
    filter: blur(0.6px);
  }
  100% {
    opacity: 1;
    filter: blur(0);
  }
}

.stream-cursor {
  display: inline-block;
  width: 6px;
  height: 14px;
  margin-left: 2px;
  vertical-align: -2px;
  border-radius: 2px;
  background: var(--working);
  box-shadow: 0 0 8px var(--working-track);
  animation: cursorGlow 1s ease-in-out infinite;
}

@keyframes cursorGlow {
  0%, 100% { opacity: 0.25; transform: scaleY(0.88); }
  50% { opacity: 1; transform: scaleY(1); }
}
</style>
