<template>
  <div v-if="roundtable" class="rt-card card">
    <div class="rt-head">
      <Scale :size="15" class="rt-icon" />
      <strong>决策圆桌</strong>
      <span v-if="roundtable.memo?.needsUser" class="badge warning">需要你决定</span>
      <span v-else class="badge success">已收敛</span>
    </div>

    <div v-if="seats.length" class="rt-seats">
      <div v-for="(seat, idx) in seats" :key="idx" class="rt-seat">
        <div class="rt-seat-top">
          <span class="rt-seat-name">{{ seat.model || seat.name || `席位 ${idx + 1}` }}</span>
          <span v-if="seat.confidence != null" class="mono small muted">置信 {{ typeof seat.confidence === 'number' ? Math.round(seat.confidence * 100) + '%' : seat.confidence }}</span>
        </div>
        <div class="rt-seat-verdict">{{ seat.recommendation || seat.conclusion || seat.summary || seat.decision }}</div>
        <p v-if="seat.reason || seat.reasons" class="rt-seat-reason muted small">{{ seat.reason || seat.reasons?.join?.('、') || seat.reasons }}</p>
        <p v-if="seat.risk" class="rt-seat-risk small">风险：{{ seat.risk }}</p>
      </div>
    </div>

    <div v-if="refereeSummary" class="rt-referee">
      <div class="rt-referee-label">裁判汇总</div>
      <div class="rt-referee-text">{{ refereeSummary }}</div>
    </div>

    <div v-if="roundtable.memo?.needsUser" class="rt-actions">
      <button class="btn primary sm" type="button" @click="$emit('decide', '按推荐方案执行')">
        按推荐执行
      </button>
      <button class="btn sm" type="button" @click="$emit('decide', '这类决策以后你直接定')">
        以后这类你定
      </button>
      <button class="btn ghost sm" type="button" @click="$emit('decide', '先暂停，我来补充说明')">
        我来补充
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { Scale } from 'lucide-vue-next';

const props = defineProps({
  roundtable: { type: Object, default: null },
});

defineEmits(['decide']);

const seats = computed(() => {
  const rt = props.roundtable;
  if (!rt) return [];
  if (rt.rounds?.length) return rt.rounds.flatMap((round) => round.opinions || []);
  return Array.isArray(rt.seats) ? rt.seats : Array.isArray(rt.opinions) ? rt.opinions : [];
});

const refereeSummary = computed(() => {
  const rt = props.roundtable;
  return rt?.referee?.summary || rt?.summary || rt?.memo?.recommendation || '';
});
</script>

<style scoped>
.rt-card {
  padding: 14px;
  margin-top: 10px;
}
.rt-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.rt-icon {
  color: var(--accent);
}
.rt-seats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 10px;
}
.rt-seat {
  padding: 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  border: 1px solid var(--border-soft);
}
.rt-seat-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}
.rt-seat-name {
  font-size: 12px;
  font-weight: 600;
}
.rt-seat-verdict {
  font-size: 13px;
  font-weight: 500;
}
.rt-seat-reason {
  margin: 4px 0 0;
}
.rt-seat-risk {
  margin: 4px 0 0;
  color: var(--warning);
}
.rt-referee {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  border: 1px solid var(--accent-border);
}
.rt-referee-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--accent);
  margin-bottom: 3px;
}
.rt-referee-text {
  font-size: 13px;
}
.rt-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}
</style>
