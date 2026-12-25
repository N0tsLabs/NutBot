<template>
  <div v-if="liveRun || streaming || thinkingText" class="live-run card">
    <div class="live-run-head">
      <span class="live-pulse" :class="{ done: liveRun?.done }" />
      <strong>{{ statusTitle }}</strong>
      <span v-if="activity" class="muted small">{{ activity }}</span>
      <span class="spacer" />
      <span v-if="elapsedText" class="mono small muted">{{ elapsedText }}</span>
    </div>

    <ThinkingBlock
      v-if="thinkingText"
      :text="thinkingText"
      :streaming="Boolean(pending && !streaming)"
      :default-open="true"
    />

    <div v-if="steps.length" class="live-steps">
      <ToolCallCard
        v-for="step in steps"
        :key="step.id"
        :name="step.name"
        :args="step.args"
        :result="step.result"
        :status="step.status"
        :ok="step.ok !== false"
        :ms="step.ms"
      />
    </div>

    <div v-if="streaming" class="live-stream">
      <pre class="live-stream-text">{{ streaming }}</pre>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, onMounted, onUnmounted } from 'vue';
import ThinkingBlock from './ThinkingBlock.vue';
import ToolCallCard from './ToolCallCard.vue';
import { fmtElapsed } from '../../utils/format.js';

const props = defineProps({
  liveRun: { type: Object, default: null },
  streaming: { type: String, default: '' },
  thinkingText: { type: String, default: '' },
  activity: { type: String, default: '' },
  pending: { type: Boolean, default: false },
});

const now = ref(Date.now());
let timer = null;

onMounted(() => {
  timer = setInterval(() => {
    if (props.pending) now.value = Date.now();
  }, 500);
});
onUnmounted(() => clearInterval(timer));

const steps = computed(() => props.liveRun?.steps || []);
const statusTitle = computed(() => {
  if (props.liveRun?.done) return '本轮已完成';
  if (props.streaming) return '正在生成回复';
  if (steps.value.some((s) => s.status === 'running')) return '正在调用工具';
  return '正在深度思考';
});
const elapsedText = computed(() => {
  if (!props.liveRun?.startedAt) return '';
  return fmtElapsed(now.value - props.liveRun.startedAt);
});
</script>

<style scoped>
.live-run {
  padding: 12px 14px;
  margin-top: 8px;
  border-color: var(--accent-border);
  background: var(--bg-elevated);
}
.live-run-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 13px;
}
.live-pulse {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--accent-soft);
  animation: liveBlink 1.3s ease-in-out infinite;
}
.live-pulse.done {
  background: var(--success);
  box-shadow: none;
  animation: none;
}
@keyframes liveBlink {
  0%, 100% { opacity: 0.45; }
  50% { opacity: 1; }
}
.spacer { flex: 1; }
.live-steps {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 8px;
}
.live-stream {
  padding-top: 6px;
}
.live-stream-text {
  margin: 0;
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
