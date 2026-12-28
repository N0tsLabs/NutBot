<template>
  <div class="orb-stage" :class="[`phase-${phase}`, { 'tool-active': toolActive }]">
    <button
      type="button"
      class="orb-trigger"
      :title="hintText"
      @click="$emit('toggle')"
    >
      <!-- 外层精密 HUD 刻度环 -->
      <svg class="orb-hud-svg" viewBox="0 0 360 360" aria-hidden="true">
        <g class="hud-ticks">
          <line
            v-for="n in 60"
            :key="n"
            x1="180"
            :y1="n % 5 === 0 ? 10 : 15"
            x2="180"
            y2="22"
            :transform="`rotate(${n * 6} 180 180)`"
            :class="{ major: n % 15 === 0 }"
          />
        </g>
        <circle class="hud-arc arc-a" cx="180" cy="180" r="150" />
        <circle class="hud-arc arc-b" cx="180" cy="180" r="136" />
        <circle class="hud-arc arc-c" cx="180" cy="180" r="122" />
      </svg>

      <canvas ref="canvasRef" class="orb-canvas" width="320" height="320" />
    </button>

    <!-- 极简无底色实时方块音频频谱条（透明悬浮，直接来源于实时录制的麦克风音频） -->
    <div class="live-eq-strip" :class="{ active: phase === 'listening' || phase === 'speaking' }" aria-hidden="true">
      <div
        v-for="(val, idx) in eqBlocks"
        :key="idx"
        class="eq-col"
      >
        <i
          v-for="seg in 6"
          :key="seg"
          class="eq-cell"
          :class="{ lit: seg <= val, hot: seg >= 5 && seg <= val }"
        />
      </div>
    </div>

    <!-- 状态标签 + 实时识别字幕 -->
    <div class="orb-readout">
      <Transition name="fade-up" mode="out-in">
        <div :key="phaseLabel" class="orb-phase-pill mono">
          <span class="phase-dot" />
          <span>{{ phaseLabel }}</span>
        </div>
      </Transition>

      <div class="orb-speech-slot">
        <Transition name="fade-up" mode="out-in">
          <div v-if="liveSpeechText" key="live" class="live-speech">
            <span>“{{ liveSpeechText }}”</span>
            <span v-if="phase === 'listening'" class="speech-caret" aria-hidden="true" />
          </div>
          <div v-else key="hint" class="orb-sub">{{ hintText }}</div>
        </Transition>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';

const props = defineProps({
  phase: { type: String, default: 'idle' },
  engaged: { type: Boolean, default: false },
  toolActive: { type: Boolean, default: false },
  wakeWord: { type: String, default: '小坚果' },
  level: { type: Object, default: () => ({ rms: 0, peak: 0 }) },
  spectrum: { type: Array, default: () => [] },
  partial: { type: String, default: '' },
  lastHeard: { type: String, default: '' },
});

defineEmits(['toggle']);

const canvasRef = ref(null);
let rafId = 0;

const PHASE_META = computed(() => ({
  off: { label: '语音已关闭', hint: '点击开启语音对话，开启后仅在中控台接收语音' },
  paused: { label: '语音已暂停', hint: '回到中控台窗口后即可唤醒' },
  idle: { label: 'STANDBY · 待命', hint: `唤醒词「${props.wakeWord}」· 可连着说需求，也可按住空格说话` },
  loading: { label: 'BOOTING · 启动中', hint: '语音引擎加载中…' },
  listening: { label: 'LISTENING · 聆听中', hint: '请说话，正在实时拾音识别…' },
  thinking: { label: 'REASONING · 思考中', hint: '正在推演与调用工具…' },
  speaking: { label: 'SPEAKING · 回应中', hint: '正在语音播报（按空格可打断）' },
  error: { label: 'OFFLINE · 语音未就绪', hint: '检查麦克风权限或语音设置' },
}));

const phaseLabel = computed(() => PHASE_META.value[props.phase]?.label || PHASE_META.value.idle.label);
const hintText = computed(() => PHASE_META.value[props.phase]?.hint || `唤醒词「${props.wakeWord}」`);
const liveSpeechText = computed(() => (props.engaged && props.phase === 'listening' ? (props.partial || '') : '').trim());

const miniBars = computed(() => {
  const bins = Array.isArray(props.spectrum) && props.spectrum.length ? props.spectrum : null;
  const peak = Math.min(1, Math.max(0, Number(props.level?.peak || props.level?.rms || 0) * 2.2));
  return Array.from({ length: 7 }, (_, i) => {
    const b = bins ? Number(bins[i % bins.length] || 0) : peak * (0.55 + Math.sin(Date.now() * 0.015 + i) * 0.35);
    return Math.round(4 + Math.min(1, Math.max(0.08, b)) * 12);
  });
});

// 32 列 × 6 格极简悬浮小方块实时音频频谱（低频居中、高频向两侧自然衰减）
const eqBlocks = computed(() => {
  const cols = 32;
  const bins = Array.isArray(props.spectrum) && props.spectrum.length ? props.spectrum : null;
  const fallback = Math.min(1, Math.max(0, Number(props.level?.peak || props.level?.rms || 0) * 2.5));
  const half = cols / 2;
  return Array.from({ length: cols }, (_, i) => {
    const dist = Math.abs(i - (half - 0.5)) / half;
    const taper = 1 - dist * 0.35;
    let energy = fallback * taper;
    if (bins) {
      const binIdx = Math.min(bins.length - 1, Math.floor(dist * (bins.length * 0.78)));
      const neighbor = bins[Math.min(bins.length - 1, binIdx + 1)] || 0;
      energy = Math.max(Number(bins[binIdx] || 0), Number(neighbor) * 0.85) * taper;
    }
    return Math.max(1, Math.min(6, Math.round(energy * 6.4)));
  });
});

onMounted(() => {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = 320;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  ctx.scale(dpr, dpr);

  const particles = Array.from({ length: 96 }, (_, i) => ({
    angle: (i / 96) * Math.PI * 2,
    radius: 62 + (i % 6) * 8.5,
    speed: (0.003 + (i % 7) * 0.001) * (i % 2 === 0 ? 1 : -1),
    size: 1.0 + (i % 3) * 0.55,
    offset: i * 0.4,
  }));

  let t = 0;
  let smoothEnergy = 0.25;
  let smoothAudio = 0;

  const draw = () => {
    const styles = getComputedStyle(document.documentElement);
    const coreColor = styles.getPropertyValue('--orb-core').trim() || '#38bdf8';
    const ringColor = styles.getPropertyValue('--orb-ring').trim() || '#818cf8';
    const pulseColor = styles.getPropertyValue('--orb-pulse').trim() || '#2dd4bf';

    const rawPeak = Math.min(1, Math.max(0, Number(props.level?.peak || props.level?.rms || 0) * 2.5));
    smoothAudio += (rawPeak - smoothAudio) * 0.22;

    const targetEnergy =
      props.phase === 'thinking' || props.toolActive ? 1.0 :
      props.phase === 'speaking' ? 0.85 + smoothAudio * 0.25 :
      props.phase === 'listening' ? 0.6 + smoothAudio * 0.65 : 0.26;
    smoothEnergy += (targetEnergy - smoothEnergy) * 0.08;

    t += 0.018 + smoothEnergy * 0.03;
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;

    // 1. 全息星云光晕
    const haloR = 88 + Math.sin(t * 1.2) * (3 + smoothEnergy * 9) + smoothAudio * 18;
    const halo = ctx.createRadialGradient(cx, cy, haloR * 0.1, cx, cy, haloR * 1.48);
    halo.addColorStop(0, `${coreColor}66`);
    halo.addColorStop(0.5, `${ringColor}28`);
    halo.addColorStop(1, 'transparent');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, haloR * 1.48, 0, Math.PI * 2);
    ctx.fill();

    // 2. 径向实时音频波峰柱（聆听 / 播报时随真实音频跳动）
    if (props.phase === 'listening' || props.phase === 'speaking' || smoothAudio > 0.04) {
      const barCount = 48;
      const bins = Array.isArray(props.spectrum) && props.spectrum.length ? props.spectrum : null;
      for (let i = 0; i < barCount; i++) {
        const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
        const binVal = bins
          ? Math.min(1, Number(bins[i % bins.length] || 0) * 1.4)
          : Math.max(0.06, smoothAudio * (0.55 + 0.45 * Math.sin(t * 4.5 + i * 0.55)));
        const barLen = 5 + binVal * 26;
        const rIn = 96;
        const rOut = rIn + barLen;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * rIn, cy + Math.sin(angle) * rIn);
        ctx.lineTo(cx + Math.cos(angle) * rOut, cy + Math.sin(angle) * rOut);
        ctx.strokeStyle = i % 2 === 0 ? coreColor : pulseColor;
        ctx.globalAlpha = 0.35 + binVal * 0.65;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 3. 三层有机流体能量波环
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      const baseR = 58 + layer * 10.5 + smoothAudio * (6 - layer * 1.5);
      for (let a = 0; a <= Math.PI * 2 + 0.06; a += 0.06) {
        const w1 = Math.sin(a * (3 + layer) + t * (1.15 + layer * 0.3)) * (2.0 + smoothEnergy * 5.8);
        const w2 = Math.cos(a * (5 - layer) - t * 1.7) * (1.0 + smoothEnergy * 3.2);
        const r = baseR + w1 + w2;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (a === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = layer === 0 ? coreColor : layer === 1 ? ringColor : pulseColor;
      ctx.globalAlpha = layer === 0 ? 0.92 : layer === 1 ? 0.48 : 0.26;
      ctx.lineWidth = layer === 0 ? 2.1 : 1.15;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 4. 轨道微粒星尘
    for (const p of particles) {
      p.angle += p.speed * (0.65 + smoothEnergy * 2.3);
      const breathe = Math.sin(t * 1.8 + p.offset) * (2.5 + smoothEnergy * 7.5);
      const r = p.radius + breathe + smoothAudio * 8;
      const x = cx + Math.cos(p.angle) * r;
      const y = cy + Math.sin(p.angle) * r;
      ctx.fillStyle = p.offset % 2 > 1 ? coreColor : pulseColor;
      ctx.globalAlpha = 0.28 + 0.58 * (0.5 + 0.5 * Math.sin(t * 1.4 + p.offset));
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 5. 晶核球体
    const coreR = 28 + Math.sin(t * 2.1) * (1.5 + smoothEnergy * 2.5) + smoothAudio * 6;
    const coreGrad = ctx.createRadialGradient(cx - 8, cy - 8, 2, cx, cy, coreR);
    coreGrad.addColorStop(0, '#ffffff');
    coreGrad.addColorStop(0.42, coreColor);
    coreGrad.addColorStop(1, ringColor);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.fill();

    rafId = requestAnimationFrame(draw);
  };

  rafId = requestAnimationFrame(draw);
});

onUnmounted(() => cancelAnimationFrame(rafId));
</script>

<style scoped>
.orb-stage {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}
.orb-trigger {
  position: relative;
  width: clamp(108px, min(34dvh, 63vw), 310px);
  aspect-ratio: 1;
  flex: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  transition: transform 0.35s var(--ease-spring);
}
.orb-trigger:hover {
  transform: scale(1.03);
}
.orb-trigger:active {
  transform: scale(0.97);
}
.orb-hud-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.hud-ticks {
  transform-origin: 180px 180px;
  animation: hudRotate 50s linear infinite;
}
.hud-ticks line {
  stroke: var(--accent);
  stroke-width: 1;
  opacity: 0.22;
}
.hud-ticks line.major {
  stroke-width: 1.8;
  opacity: 0.58;
}
.hud-arc {
  fill: none;
  stroke-linecap: round;
  transform-origin: 180px 180px;
}
.arc-a {
  stroke: var(--accent);
  stroke-width: 1.3;
  stroke-dasharray: 64 36 22 48;
  opacity: 0.52;
  animation: hudRotate 22s linear infinite reverse;
}
.arc-b {
  stroke: var(--orb-ring);
  stroke-width: 1;
  stroke-dasharray: 32 28 92 26;
  opacity: 0.4;
  animation: hudRotate 15s linear infinite;
}
.arc-c {
  stroke: var(--orb-pulse);
  stroke-width: 0.9;
  stroke-dasharray: 16 44;
  opacity: 0.32;
  animation: hudRotate 11s linear infinite reverse;
}
.phase-thinking .hud-ticks,
.tool-active .hud-ticks {
  animation-duration: 12s;
}
.phase-thinking .arc-a,
.tool-active .arc-a {
  animation-duration: 5s;
  opacity: 0.88;
}
@keyframes hudRotate {
  to { transform: rotate(360deg); }
}
.orb-canvas {
  position: absolute;
  width: 90%;
  height: 90%;
  display: block;
}
.orb-readout {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  min-height: 58px;
}
.live-eq-strip {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 3.5px;
  padding: 2px 10px;
  background: transparent;
  border: none;
  -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 10%, #000 90%, transparent 100%);
  mask-image: linear-gradient(90deg, transparent 0%, #000 10%, #000 90%, transparent 100%);
  transition: opacity 0.3s ease, transform 0.3s ease;
  opacity: 0.78;
}
.live-eq-strip.active {
  opacity: 1;
}
.eq-col {
  display: flex;
  flex-direction: column-reverse;
  gap: 2.5px;
}
.eq-cell {
  display: block;
  width: 4.5px;
  height: 3px;
  border-radius: 1.5px;
  background: var(--text-muted);
  opacity: 0.14;
  transform: scaleX(0.92);
  transition: background 0.11s ease, opacity 0.11s ease, transform 0.11s ease, box-shadow 0.11s ease;
}
.eq-cell.lit {
  background: var(--accent);
  opacity: 0.88;
  transform: scaleX(1);
  box-shadow: 0 0 8px var(--accent-soft);
}
.eq-cell.hot {
  background: var(--orb-core, #38bdf8);
  opacity: 1;
  box-shadow: 0 0 10px var(--accent-soft);
}
.orb-phase-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 14px;
  border-radius: var(--radius-full);
  background: var(--accent-soft);
  border: 1px solid var(--accent-border);
  color: var(--accent);
  font-size: 11.5px;
  letter-spacing: 0.1em;
}
.phase-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 10px var(--accent);
}
.peak-bars {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 16px;
}
.peak-bars i {
  display: block;
  width: 2.5px;
  border-radius: 2px;
  background: var(--accent);
  transition: height 0.08s ease;
}
.live-speech {
  font-size: 16px;
  font-weight: 500;
  color: var(--text-primary);
  max-width: 560px;
  line-height: 1.5;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  animation: speechSlideIn 0.2s var(--ease-out);
}
.speech-caret {
  display: inline-block;
  width: 2px;
  height: 16px;
  margin-left: 3px;
  background: var(--accent);
  border-radius: 1px;
  animation: caretBlink 0.9s steps(2, start) infinite;
}
@keyframes speechSlideIn {
  from { opacity: 0.4; transform: translateY(3px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes caretBlink {
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0; }
}
.orb-sub {
  font-size: 12.5px;
  color: var(--text-secondary);
}
.fade-up-enter-active,
.fade-up-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.fade-up-enter-from,
.fade-up-leave-to {
  opacity: 0;
  transform: translateY(4px);
}
</style>
