<template>
  <span
    class="agent-icon"
    :class="[`kind-${resolvedKind}`, { badge: boxed }]"
    :style="boxStyle"
    :title="title || name || resolvedKind"
    aria-hidden="true"
  >
    <!-- Claude / Anthropic -->
    <svg v-if="resolvedKind === 'claude'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path
        d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4M18.7 5.3L5.3 18.7M8.3 3.2l7.4 17.6M20.8 8.3L3.2 15.7"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      />
    </svg>

    <!-- OpenAI / Codex / GPT -->
    <svg v-else-if="resolvedKind === 'codex'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path
        d="M12 3.2a4.4 4.4 0 0 1 4.1 2.8 4.4 4.4 0 0 1 3.7 6.1 4.4 4.4 0 0 1-1.9 6 4.4 4.4 0 0 1-5.9 2.7 4.4 4.4 0 0 1-4.1-2.8 4.4 4.4 0 0 1-3.7-6.1 4.4 4.4 0 0 1 1.9-6A4.4 4.4 0 0 1 12 3.2Z"
        stroke="currentColor"
        stroke-width="1.8"
      />
      <path d="M12 8.2L15.3 10.1v3.8L12 15.8l-3.3-1.9v-3.8L12 8.2Z" stroke="currentColor" stroke-width="1.6" />
    </svg>

    <!-- DeepSeek -->
    <svg v-else-if="resolvedKind === 'deepseek'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path
        d="M4.2 13.8c.5-4.3 4-7.3 8.4-7.3 3.7 0 6.2 1.9 7.2 4.8.4 1.2-.2 2.4-1.4 2.8-1.4.4-2.5-.3-3.1-1.2-.8 2.4-2.8 4.4-6.2 4.6-2.9.2-5.2-1.2-4.9-3.7Z"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linejoin="round"
      />
      <circle cx="14.2" cy="10.5" r="1.2" fill="currentColor" />
    </svg>

    <!-- Gemini / Google -->
    <svg v-else-if="resolvedKind === 'gemini'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path
        d="M12 2.5C12.7 7.6 16.4 11.3 21.5 12c-5.1.7-8.8 4.4-9.5 9.5-.7-5.1-4.4-8.8-9.5-9.5 5.1-.7 8.8-4.4 9.5-9.5Z"
        fill="currentColor"
      />
    </svg>

    <!-- Grok / xAI -->
    <svg v-else-if="resolvedKind === 'grok'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.9" />
      <path d="M5.5 18.5L19.5 4.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" />
    </svg>

    <!-- OpenCode -->
    <svg v-else-if="resolvedKind === 'opencode'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" stroke="currentColor" stroke-width="1.8" />
      <path d="M8 9.5L11 12l-3 2.5M12.5 14.5H16" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
    </svg>

    <!-- Qwen / Alibaba -->
    <svg v-else-if="resolvedKind === 'qwen'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <polygon points="12,2.8 20,7.4 20,16.6 12,21.2 4,16.6 4,7.4" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
      <circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.7" />
      <path d="M14.3 14.3L18 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>

    <!-- Kimi / Moonshot -->
    <svg v-else-if="resolvedKind === 'kimi'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path
        d="M15.8 4.4A8 8 0 1 0 19.6 15.8 6.4 6.4 0 0 1 15.8 4.4Z"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linejoin="round"
      />
      <circle cx="17.5" cy="7.5" r="1.4" fill="currentColor" />
    </svg>

    <!-- MiniMax -->
    <svg v-else-if="resolvedKind === 'minimax'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path d="M4 16V8l4.5 5L12 8l3.5 5L20 8v8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>

    <!-- Cursor -->
    <svg v-else-if="resolvedKind === 'cursor'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path d="M12 2.8L20 7.4v9.2l-8 4.6-8-4.6V7.4l8-4.6Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
      <path d="M12 12l8-4.6M12 12v9.2M12 12L4 7.4" stroke="currentColor" stroke-width="1.6" />
    </svg>

    <!-- GitHub Copilot -->
    <svg v-else-if="resolvedKind === 'copilot'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path d="M4.5 14.5C4.5 9.8 7.8 6.5 12 6.5s7.5 3.3 7.5 8v2a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-2Z" stroke="currentColor" stroke-width="1.8" />
      <circle cx="9.5" cy="13.5" r="1.5" fill="currentColor" />
      <circle cx="14.5" cy="13.5" r="1.5" fill="currentColor" />
    </svg>

    <!-- GLM / Zhipu -->
    <svg v-else-if="resolvedKind === 'glm'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path d="M6 6h12L6 18h12" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
    </svg>

    <!-- Trae / ByteDance -->
    <svg v-else-if="resolvedKind === 'trae'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <path d="M5 6h14M12 6v12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
      <circle cx="17.5" cy="16.5" r="2" fill="currentColor" />
    </svg>

    <!-- Ollama / Local -->
    <svg v-else-if="resolvedKind === 'ollama'" :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <rect x="6" y="7" width="12" height="12" rx="6" stroke="currentColor" stroke-width="1.8" />
      <path d="M8.5 7V4.5M15.5 7V4.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <circle cx="10" cy="12.5" r="1.2" fill="currentColor" />
      <circle cx="14" cy="12.5" r="1.2" fill="currentColor" />
    </svg>

    <!-- NutBot Builtin (Logo E) -->
    <svg v-else-if="resolvedKind === 'builtin'" :width="iconPx" :height="iconPx" viewBox="0 0 64 64" fill="none">
      <path d="M32 8l3.5 5.5h-7L32 8Z" fill="currentColor" />
      <path d="M15 24.5L23.5 16h17L49 24.5 46.5 29h-29L15 24.5Z" fill="currentColor" />
      <path d="M19 33h26l-3.2 14.5L32 56l-9.8-8.5L19 33Z" fill="currentColor" />
    </svg>

    <!-- Generic CLI / Agent fallback -->
    <svg v-else :width="iconPx" :height="iconPx" viewBox="0 0 24 24" fill="none">
      <rect x="4" y="5" width="16" height="14" rx="3" stroke="currentColor" stroke-width="1.8" />
      <path d="M8.5 10l2.5 2-2.5 2M12.5 14h3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </span>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  name: { type: String, default: '' },
  kind: { type: String, default: '' },
  size: { type: Number, default: 15 },
  boxed: { type: Boolean, default: false },
  title: { type: String, default: '' },
});

const COLOR_MAP = {
  claude: '#d97757',
  codex: '#10a37f',
  deepseek: '#5b7cfa',
  gemini: '#60a5fa',
  grok: '#e5e5e5',
  opencode: '#a3a3a3',
  qwen: '#7c6ff7',
  kimi: '#38bdf8',
  minimax: '#f472b6',
  cursor: '#d4d4d4',
  copilot: '#7dd3fc',
  glm: '#60a5fa',
  trae: '#4ade80',
  ollama: '#d4d4d4',
  builtin: '#fdc700',
  custom: '#a3a3a3',
};

const resolvedKind = computed(() => {
  const raw = String(props.kind || props.name || '').toLowerCase();
  if (!raw || raw === 'builtin' || raw === 'internal' || raw.includes('nutbot') || raw.includes('坚果')) return 'builtin';
  if (raw.includes('claude') || raw.includes('anthropic') || raw.includes('opus') || raw.includes('sonnet') || raw.includes('haiku')) return 'claude';
  if (raw.includes('codex') || raw.includes('openai') || raw.includes('gpt') || /\bo[134]\b/.test(raw)) return 'codex';
  if (raw.includes('deepseek') || raw === 'dsh') return 'deepseek';
  if (raw.includes('gemini') || raw.includes('google')) return 'gemini';
  if (raw.includes('grok') || raw.includes('xai')) return 'grok';
  if (raw.includes('opencode')) return 'opencode';
  if (raw.includes('qwen') || raw.includes('dashscope') || raw.includes('tongyi') || raw.includes('通义')) return 'qwen';
  if (raw.includes('kimi') || raw.includes('moonshot')) return 'kimi';
  if (raw.includes('minimax') || raw === 'mcode') return 'minimax';
  if (raw.includes('cursor')) return 'cursor';
  if (raw.includes('copilot') || raw.includes('github')) return 'copilot';
  if (raw.includes('glm') || raw.includes('zhipu') || raw.includes('chatglm')) return 'glm';
  if (raw.includes('trae') || raw.includes('doubao') || raw.includes('bytedance') || raw.includes('ark')) return 'trae';
  if (raw.includes('ollama') || raw.includes('lmstudio') || raw.includes('local')) return 'ollama';
  return 'custom';
});

const iconPx = computed(() => (props.boxed ? Math.max(11, Math.round(props.size * 0.68)) : props.size));

const boxStyle = computed(() => {
  const color = COLOR_MAP[resolvedKind.value] || COLOR_MAP.custom;
  if (!props.boxed) {
    return {
      width: `${props.size}px`,
      height: `${props.size}px`,
      color,
    };
  }
  return {
    width: `${props.size}px`,
    height: `${props.size}px`,
    color,
    background: `color-mix(in srgb, ${color} 14%, transparent)`,
    borderColor: `color-mix(in srgb, ${color} 28%, transparent)`,
  };
});
</script>

<style scoped>
.agent-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  line-height: 1;
}
.agent-icon.badge {
  border-radius: 5px;
  border: 1px solid transparent;
  padding: 0;
  height: auto;
}
</style>
