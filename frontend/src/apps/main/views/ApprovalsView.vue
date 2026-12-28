<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>审批与决策</h2>
        <p class="muted small">所有设备与外部执行引擎触发的高风险动作确认，以及多模型圆桌决策历史</p>
      </div>
      <button class="btn ghost sm" type="button" @click="loadAll">
        <RefreshCw :size="14" /> 刷新
      </button>
    </header>

    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: tab === 'approvals' }" @click="tab = 'approvals'">
        待审批 ({{ approvals.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'decisions' }" @click="tab = 'decisions'">
        圆桌决策历史 ({{ decisions.length }})
      </button>
    </div>

    <template v-if="tab === 'approvals'">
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
    </template>

    <template v-else>
      <div v-if="!decisions.length" class="empty-card card">
        <p class="muted">暂无圆桌决策记录</p>
      </div>
      <div v-else class="ap-grid">
        <div v-for="(d, idx) in decisions" :key="d.id || idx" class="ap-card card">
          <div class="ap-head">
            <strong>{{ d.question || '决策讨论' }}</strong>
            <span class="badge accent">{{ d.stakes || 'medium' }}</span>
          </div>
          <p class="muted small" style="margin:0;">{{ d.summary || d.recommendation }}</p>
          <div class="faint small">{{ fmtTime(d.at || d.createdAt) }}</div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { RefreshCw, ShieldCheck } from 'lucide-vue-next';
import { store, refreshApprovals } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { toolLabel, approvalDetailText, fmtTime } from '../../../utils/format.js';

const tab = ref('approvals');
const decisions = ref([]);
const approvals = computed(() => store.approvals || []);

async function loadAll() {
  await refreshApprovals();
  const rt = await api('/api/roundtable').catch(() => null);
  decisions.value = rt?.recent || rt?.history || rt?.decisions || [];
}

async function decide(id, approve, scope = 'once') {
  try {
    await api('/api/chat/approve', { method: 'POST', body: { id, approve, scope } });
    toast(approve ? '已允许执行' : '已拒绝');
    await refreshApprovals();
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => void loadAll());
</script>

<style scoped>
.page-view { flex: 1; overflow-y: auto; padding: 22px 28px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 18px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.tabs { display: flex; gap: 6px; border-bottom: 1px solid var(--border-soft); padding-bottom: 10px; margin-bottom: 16px; }
.tab-btn { padding: 6px 13px; border-radius: var(--radius-sm); font-size: 13px; color: var(--text-secondary); }
.tab-btn.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.empty-card { padding: 56px 20px; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.ap-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 12px; }
.ap-card { padding: 15px; display: flex; flex-direction: column; gap: 10px; }
.ap-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.ap-detail { margin: 0; padding: 10px; border-radius: var(--radius-xs); background: var(--bg-code); white-space: pre-wrap; word-break: break-all; }
.ap-actions { display: flex; justify-content: flex-end; gap: 8px; }
</style>
