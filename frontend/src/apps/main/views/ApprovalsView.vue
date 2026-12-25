<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>审批收件箱</h2>
        <p class="muted small">所有设备与外部执行引擎触发的高风险动作统一在此确认</p>
      </div>
      <button class="btn ghost sm" type="button" @click="refreshApprovals">
        <RefreshCw :size="14" /> 刷新
      </button>
    </header>

    <div v-if="!approvals.length" class="empty-card card">
      <ShieldCheck :size="36" class="faint" />
      <p class="muted">暂无待审批操作，所有设备安全运行中</p>
    </div>

    <div v-else class="ap-grid">
      <div v-for="item in approvals" :key="item.id" class="ap-card card">
        <div class="ap-head">
          <span class="badge warning">{{ toolLabel(item.tool) }}</span>
          <span class="faint small">{{ fmtTime(item.createdAt) }}</span>
        </div>
        <pre class="ap-detail mono small">{{ approvalDetailText(item) }}</pre>
        <div class="ap-actions">
          <button class="btn ghost sm" type="button" @click="decide(item.id, false)">拒绝</button>
          <button class="btn sm" type="button" @click="decide(item.id, true, 'session')">本对话都允许</button>
          <button class="btn primary sm" type="button" @click="decide(item.id, true, 'once')">仅这次允许</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { RefreshCw, ShieldCheck } from 'lucide-vue-next';
import { store, refreshApprovals } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { toolLabel, approvalDetailText, fmtTime } from '../../../utils/format.js';

const approvals = computed(() => store.approvals || []);

async function decide(id, approve, scope = 'once') {
  try {
    await api('/api/chat/approve', { method: 'POST', body: { id, approve, scope } });
    toast(approve ? '已允许执行' : '已拒绝');
    await refreshApprovals();
  } catch (err) {
    toast(err.message, true);
  }
}
</script>

<style scoped>
.page-view { flex: 1; overflow-y: auto; padding: 22px 28px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 18px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.empty-card { padding: 56px 20px; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.ap-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 12px; }
.ap-card { padding: 15px; display: flex; flex-direction: column; gap: 10px; }
.ap-head { display: flex; justify-content: space-between; align-items: center; }
.ap-detail { margin: 0; padding: 10px; border-radius: var(--radius-xs); background: var(--bg-code); white-space: pre-wrap; word-break: break-all; }
.ap-actions { display: flex; justify-content: flex-end; gap: 8px; }
</style>
