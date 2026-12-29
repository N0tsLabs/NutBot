<template>
  <div class="voice-list">
    <div
      v-for="v in VOICES"
      :key="v.id"
      class="voice-item"
      :class="{ active: modelValue === v.id }"
      @click="$emit('update:modelValue', v.id)"
    >
      <span class="voice-radio" :class="{ checked: modelValue === v.id }" />
      <div class="voice-info">
        <strong>{{ v.name }}</strong>
        <span class="faint small">{{ v.desc }}</span>
      </div>
      <button
        type="button"
        class="btn ghost sm preview-btn"
        :class="{ playing: playingId === v.id }"
        :disabled="loadingId === v.id"
        @click.stop="togglePreview(v)"
      >
        <Loader2 v-if="loadingId === v.id" :size="13" class="spin" />
        <Square v-else-if="playingId === v.id" :size="11" fill="currentColor" />
        <Volume2 v-else :size="13" />
        <span>{{ loadingId === v.id ? '合成中' : playingId === v.id ? '停止' : '试听' }}</span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, onUnmounted } from 'vue';
import { Volume2, Square, Loader2 } from 'lucide-vue-next';
import { api } from '../services/api.js';
import { toast } from '../composables/useToast.js';

defineProps({
  modelValue: { type: String, default: 'zh-CN-XiaoxiaoNeural' },
});

defineEmits(['update:modelValue']);

const VOICES = [
  { id: 'zh-CN-XiaoxiaoNeural', name: '晓晓', desc: '温暖自然女声 · 推荐' },
  { id: 'zh-CN-XiaoyiNeural', name: '晓伊', desc: '活泼轻快女声' },
  { id: 'zh-CN-YunxiNeural', name: '云希', desc: '阳光清朗男声' },
  { id: 'zh-CN-YunyangNeural', name: '云扬', desc: '专业沉稳男声' },
  { id: 'zh-CN-XiaochenNeural', name: '晓辰', desc: '温柔知性女声' },
  { id: 'zh-CN-YunjianNeural', name: '云健', desc: '大气稳重男声' },
];

const loadingId = ref('');
const playingId = ref('');
let activeAudio = null;
let activeUrl = '';

function stopPreview() {
  if (activeAudio) {
    activeAudio.onended = null;
    activeAudio.onerror = null;
    activeAudio.pause();
    activeAudio = null;
  }
  if (activeUrl) {
    URL.revokeObjectURL(activeUrl);
    activeUrl = '';
  }
  playingId.value = '';
}

async function togglePreview(v) {
  if (playingId.value === v.id) {
    stopPreview();
    return;
  }
  stopPreview();
  loadingId.value = v.id;
  try {
    const blob = await api('/api/voice/tts', {
      method: 'POST',
      binary: true,
      timeoutMs: 10000,
      body: {
        text: `你好，我是${v.name}，很高兴为你服务。`,
        local: false,
        voice: v.id,
        rate: 0,
      },
    });
    if (!blob) throw new Error('语音合成返回为空');
    activeUrl = URL.createObjectURL(blob);
    activeAudio = new Audio(activeUrl);
    playingId.value = v.id;
    activeAudio.onended = () => stopPreview();
    activeAudio.onerror = () => {
      stopPreview();
      toast('试听播放失败', true);
    };
    await activeAudio.play();
  } catch (err) {
    stopPreview();
    toast(err.message || '试听合成失败，请检查网络连接', true);
  } finally {
    if (loadingId.value === v.id) loadingId.value = '';
  }
}

onUnmounted(stopPreview);
</script>

<style scoped>
.voice-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 8px;
}
.voice-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-surface);
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
}
.voice-item:hover {
  background: var(--bg-hover);
  border-color: var(--border-strong);
}
.voice-item.active {
  background: var(--bg-elevated);
  border-color: var(--success);
}
.voice-radio {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1.5px solid var(--border-strong);
  flex: none;
  position: relative;
}
.voice-radio.checked {
  border-color: var(--success);
  background: var(--success);
  box-shadow: inset 0 0 0 3px var(--bg-elevated);
}
.voice-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.voice-info strong {
  font-size: 12.5px;
  color: var(--text-primary);
}
.voice-info span {
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.preview-btn {
  flex: none;
  height: 24px;
  padding: 0 8px;
  font-size: 11.5px;
}
.preview-btn.playing {
  color: var(--working);
}
.spin {
  animation: orcaSpin 0.8s linear infinite;
}
</style>
