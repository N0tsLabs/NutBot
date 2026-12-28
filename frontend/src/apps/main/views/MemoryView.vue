<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>记忆管理</h2>
        <p class="muted small">个人偏好、事实、今日动态与情景记忆，通过 OpLog 在所有设备间自动同步</p>
      </div>
      <div class="page-actions">
        <button class="btn ghost sm" type="button" @click="changeDay('undo')">撤销今天记住的 ({{ todayItems.length }})</button>
        <button class="btn ghost sm" type="button" @click="changeDay('restore')">恢复今天撤销的记忆</button>
        <button class="btn ghost sm" type="button" @click="tidyMemory">整理记忆</button>
        <button class="btn ghost sm" type="button" @click="loadMemory">
          <RefreshCw :size="14" /> 刷新
        </button>
      </div>
    </header>

    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: tab === 'facts' }" @click="switchTab('facts')">
        长期记忆 ({{ items.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'today' }" @click="switchTab('today')">
        今日记忆 ({{ todayItems.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'episodes' }" @click="switchTab('episodes')">
        情景记忆 ({{ episodes.length }})
      </button>
    </div>

    <div v-if="tab === 'facts'" class="mem-toolbar">
      <div class="mem-box card">
        <input v-model="query" class="input" placeholder="搜索记忆…" @keyup.enter="loadMemory" />
        <button class="btn sm" type="button" @click="loadMemory">搜索</button>
      </div>
      <div class="mem-box card">
        <input v-model="newFact" class="input" placeholder="手动记住一条，例如：我习惯先看结论" @keyup.enter="remember" />
        <button class="btn primary sm" type="button" :disabled="!newFact.trim()" @click="remember">记住</button>
      </div>
    </div>

    <div v-if="loading" class="muted small" style="padding:24px;text-align:center;">读取中…</div>

    <div v-else-if="tab === 'facts'" class="mem-grid">
      <div v-if="!items.length" class="card empty-card muted">暂无匹配的记忆条目</div>
      <div v-for="(item, idx) in items" :key="item.key || item.id || idx" class="card mem-card">
        <div class="mem-text">{{ memoryText(item) }}</div>
        <span v-if="item.value?.validTo" class="badge">已归档</span>
        <div class="mem-meta">
          <span class="badge">{{ item.key === 'identity/profile' ? '个人资料' : item.kind || item.category || '记忆' }}</span>
          <span class="faint small">{{ fmtTime(item.updatedAt || item.createdAt) }}</span>
          <button
            v-if="item.key && item.key !== 'identity/profile'"
            type="button"
            class="btn ghost xs danger-text"
            @click="deleteItem(item)"
          >
            删除
          </button>
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'today'" class="mem-grid">
      <div v-if="!todayItems.length" class="card empty-card muted">今天还没有新增记忆</div>
      <div v-for="(item, idx) in todayItems" :key="idx" class="card mem-card">
        <div class="mem-text">{{ memoryText(item) }}</div>
        <div class="mem-meta">
          <span class="badge accent">今日</span>
          <span class="faint small">{{ fmtTime(item.at || item.updatedAt || item.createdAt) }}</span>
        </div>
      </div>
    </div>

    <div v-else class="mem-grid">
      <div v-if="!episodes.length" class="card empty-card muted">暂无情景记忆</div>
      <div v-for="(ep, idx) in episodes" :key="ep.id || idx" class="card mem-card">
        <div class="mem-text">{{ ep.summary || ep.text || ep.title || JSON.stringify(ep) }}</div>
        <div class="mem-meta">
          <span class="badge">{{ ep.kind || '情景' }}</span>
          <span class="faint small">{{ fmtTime(ep.at || ep.createdAt) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import { fmtTime } from '../../../utils/format.js';

const tab = ref('facts');
function memoryText(item) {
  let value = item.value ?? item;
  const profile = item.key === 'identity/profile' || item.key?.startsWith('profile/');
  if (profile && typeof value === 'string' && value.trim().startsWith('{')) {
    try { value = JSON.parse(value); } catch { /* 旧记录可能是纯文本 */ }
  }
  if (profile && typeof value === 'object' && value) {
    const parts = [value.userName, value.name, value.timezone, value.locale].filter(Boolean);
    if (parts.length) return parts.join(' · ');
  }
  return typeof value === 'string' ? value : value.text || value.content || value.fact || value.summary || JSON.stringify(value);
}
const query = ref('');
const newFact = ref('');
const items = ref([]);
const todayItems = ref([]);
const episodes = ref([]);
const loading = ref(false);

function switchTab(next) {
  tab.value = next;
  void loadMemory();
}

async function loadMemory() {
  loading.value = true;
  try {
    const q = query.value.trim();
    const [fRes, tRes, eRes] = await Promise.all([
      api(`/api/memory${q ? `?q=${encodeURIComponent(q)}` : ''}`),
      api('/api/memory/today'),
      api('/api/memory/episodes'),
    ]);
    items.value = fRes.facts || fRes.items || fRes.memories || [];
    todayItems.value = tRes.entries || tRes.items || tRes.facts || [];
    episodes.value = eRes.episodes || eRes.items || [];
  } catch (err) {
    toast(err.message, true);
  } finally {
    loading.value = false;
  }
}

async function remember() {
  const text = newFact.value.trim();
  if (!text) return;
  try {
    await api('/api/memory/remember', { method: 'POST', body: { text } });
    newFact.value = '';
    toast('已写入长期记忆');
    await loadMemory();
  } catch (err) {
    toast(err.message, true);
  }
}

async function deleteItem(item) {
  if (!await confirmDialog('确定删除这条记忆？此操作会同步至其他设备。', { danger: true, confirmText: '删除' })) return;
  try {
    await api(`/api/memory?key=${encodeURIComponent(item.key)}`, { method: 'DELETE' });
    toast('已删除记忆');
    await loadMemory();
  } catch (err) {
    toast(err.message, true);
  }
}

async function changeDay(action) {
  try {
    const undo = action === 'undo';
    const data = await api('/api/memory/today');
    if (undo && !data.items.length) return toast('今天没有可撤销的记忆');
    if (!await confirmDialog(undo ? '将撤销 ' + data.day + ' 记住的全部 ' + data.items.length + ' 条记忆，确定继续？'
      : '恢复 ' + data.day + ' 撤销的所有记忆？', { danger: undo })) return;
    const result = await api('/api/memory/' + action, { method: 'POST', body: { day: data.day } });
    toast(result.message);
    await loadMemory();
  } catch (err) {
    toast(err.message, true);
  }
}

async function tidyMemory() {
  if (!await confirmDialog('整理会归档过期或重复的记忆，确定继续？')) return;
  try {
    await api('/api/memory/tidy', { method: 'POST', body: {} });
    toast('记忆已整理');
    await loadMemory();
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => void loadMemory());
</script>

<style scoped>
.page-view { flex: 1; overflow-y: auto; padding: 22px 28px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.page-actions { display: flex; gap: 8px; }
.tabs { display: flex; gap: 6px; border-bottom: 1px solid var(--border-soft); padding-bottom: 10px; margin-bottom: 16px; }
.tab-btn { padding: 6px 13px; border-radius: var(--radius-sm); font-size: 13px; color: var(--text-secondary); }
.tab-btn.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.mem-toolbar { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; margin-bottom: 16px; }
.mem-box { padding: 10px; display: flex; gap: 8px; }
.mem-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 10px; }
.mem-card { padding: 13px 15px; display: flex; flex-direction: column; gap: 8px; }
.mem-text { font-size: 13.5px; line-height: 1.55; }
.mem-meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: auto; }
.danger-text { color: #ef4444; }
.empty-card { grid-column: 1 / -1; padding: 40px; text-align: center; }
</style>
