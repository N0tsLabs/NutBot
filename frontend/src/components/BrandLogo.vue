<template>
  <svg
    class="brand-svg"
    viewBox="0 0 256 256"
    :width="size"
    :height="size"
    aria-hidden="true"
  >
    <defs>
      <radialGradient :id="`${uid}-bg-dark`" cx="50%" cy="45%" r="65%">
        <stop offset="0%" stop-color="#111c33" />
        <stop offset="100%" stop-color="#070b14" />
      </radialGradient>
      <radialGradient :id="`${uid}-bg-light`" cx="50%" cy="45%" r="65%">
        <stop offset="0%" stop-color="#ffffff" />
        <stop offset="100%" stop-color="#e8eff8" />
      </radialGradient>
      <linearGradient :id="`${uid}-cap`" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="var(--accent, #38bdf8)" />
        <stop offset="100%" stop-color="var(--orb-ring, #6366f1)" />
      </linearGradient>
    </defs>

    <!-- 背景圆角底板 -->
    <rect
      width="256"
      height="256"
      rx="58"
      :fill="isDark ? `url(#${uid}-bg-dark)` : `url(#${uid}-bg-light)`"
      :stroke="isDark ? 'rgba(56,189,248,0.22)' : 'rgba(15,23,42,0.12)'"
      stroke-width="3"
    />

    <!-- 外层 HUD 刻度光环 -->
    <circle
      cx="128"
      cy="128"
      r="104"
      fill="none"
      stroke="var(--accent, #38bdf8)"
      stroke-width="2"
      stroke-dasharray="5 9"
      :opacity="isDark ? 0.45 : 0.32"
    />
    <circle
      cx="128"
      cy="128"
      r="94"
      fill="none"
      stroke="var(--orb-ring, #818cf8)"
      stroke-width="2.5"
      stroke-dasharray="44 24 14 24"
      :opacity="isDark ? 0.65 : 0.48"
    />

    <!-- 坚果顶部果柄（使用实体圆角矩形，避免 0 宽度路径在滤镜下消失） -->
    <rect
      x="122"
      y="34"
      width="12"
      height="28"
      rx="6"
      fill="var(--accent, #38bdf8)"
    />

    <!-- 几何装甲坚果壳冠 -->
    <path
      d="M68 94 L88 64 L168 64 L188 94 L176 108 L80 108 Z"
      :fill="isDark ? '#1e293b' : '#e2e8f0'"
      :stroke="`url(#${uid}-cap)`"
      stroke-width="4"
      stroke-linejoin="round"
    />
    <line
      x1="86"
      y1="84"
      x2="170"
      y2="84"
      stroke="var(--accent, #38bdf8)"
      stroke-width="2.5"
      opacity="0.6"
    />

    <!-- 坚果轮廓下壳体（纯轮廓，无内部核） -->
    <path
      d="M78 115 L178 115 L166 176 L128 208 L90 176 Z"
      :fill="isDark ? '#0b1324' : '#ffffff'"
      stroke="var(--accent, #38bdf8)"
      stroke-width="4"
      stroke-linejoin="round"
    />
  </svg>
</template>

<script setup>
import { computed } from 'vue';
import { useTheme } from '../composables/useTheme.js';

defineProps({
  size: { type: [Number, String], default: 28 },
});

const { theme } = useTheme();
const isDark = computed(() => theme.value === 'dark');
const uid = `nb-${Math.random().toString(36).slice(2, 7)}`;
</script>

<style scoped>
.brand-svg {
  display: block;
  flex: none;
}
</style>
