<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>长期记忆</h2>
        <p class="muted small">个人偏好、事实与经历，通过 OpLog 在所有设备间自动同步</p>
      </div>
      <button class="btn ghost sm" type="button" @click="tidyMemory">整理记忆</button>
    </header>

    <div class="mem-toolbar">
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
    <div v-else class="mem-grid">
      <div v-if="!items.length" class="card empty-card muted">暂无匹配的记忆条目</div>
      <div v-for="(item, idx) in items" :key="item.id || idx" class="card mem-card">
        <div class="mem-text">{{ item.text || item.content || item.fact }}</div>
        <div class="mem-meta">
          <span class="badge">{{ item.kind || item.category || '记忆' }}</span>
          <span class="faint small">{{ fmtTime(item.updatedAt || item.createdAt) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { fmtTime } from '../../../utils/format.js';

const query = ref('');
const newFact = ref('');
const items = ref([]);
const loading = ref(false);

async function loadMemory() {
  loading.value = true;
  try {
    const q = query.value.trim();
    const res = await api(`/api/memory${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    items.value = res.facts || res.items || res.memories || [];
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

async function tidyMemory() {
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
.page-head { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 18px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.mem-toolbar { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; margin-bottom: 16px; }
.mem-box { padding: 10px; display: flex; gap: 8px; }
.mem-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 10px; }
.mem-card { padding: 13px 15px; display: flex; flex-direction: column; gap: 8px; }
.mem-text { font-size: 13.5px; line-height: 1.55; }
.mem-meta { display: flex; justify-content: space-between; align-items: center; margin-top: auto; }
.empty-card { grid-column: 1 / -1; padding: 40px; text-align: center; }
</style>
