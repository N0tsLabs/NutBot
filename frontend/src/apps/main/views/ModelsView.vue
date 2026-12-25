<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>模型、外部执行引擎与员工</h2>
        <p class="muted small">配置对话模型供应商、查看可外包调度的外部 Agent（Codex / OpenCode / Claude Code 等）与固定员工</p>
      </div>
      <button class="btn ghost sm" type="button" @click="loadAll">
        <RefreshCw :size="14" /> 刷新
      </button>
    </header>

    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: tab === 'models' }" @click="tab = 'models'">
        对话模型 ({{ providers.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'workers' }" @click="tab = 'workers'">
        外部执行引擎 ({{ workers.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'team' }" @click="tab = 'team'">
        固定员工 ({{ employees.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'roundtable' }" @click="tab = 'roundtable'">
        决策圆桌
      </button>
    </div>

    <!-- 对话模型供应商 -->
    <div v-if="tab === 'models'" class="cards-grid">
      <div v-for="p in providers" :key="p.id" class="card p-card">
        <div class="p-head">
          <strong>{{ p.name || p.id }}</strong>
          <span class="badge" :class="p.configured ? 'success' : ''">{{ p.configured ? '已配置' : '未配置' }}</span>
        </div>
        <input
          v-model="p._apiKey"
          class="input"
          type="password"
          :placeholder="p.configured ? '已保存密钥（留空保持不变）' : '输入 API Key'"
        />
        <input
          v-if="p.baseUrl !== undefined"
          v-model="p._baseUrl"
          class="input"
          placeholder="Base URL（可选）"
        />
        <div class="p-actions">
          <button class="btn sm" type="button" @click="testProvider(p)">测试连通</button>
          <button class="btn primary sm" type="button" @click="saveProvider(p)">保存</button>
        </div>
      </div>
    </div>

    <!-- 外部执行引擎 -->
    <div v-else-if="tab === 'workers'" class="cards-grid">
      <div v-for="w in workers" :key="w.id" class="card p-card">
        <div class="p-head">
          <strong>{{ w.name }}</strong>
          <span class="badge" :class="w.available || w.builtin ? 'success' : ''">
            {{ w.builtin ? '内置' : w.available ? '已安装可用' : '未检测到' }}
          </span>
        </div>
        <p class="muted small" style="margin:0;">{{ w.description }}</p>
        <div v-if="w.command" class="faint small mono">CLI: {{ w.command }}</div>
      </div>
    </div>

    <!-- 固定员工 -->
    <div v-else-if="tab === 'team'" class="cards-grid">
      <div v-for="emp in employees" :key="emp.id" class="card p-card">
        <div class="p-head">
          <strong>{{ emp.name }}</strong>
          <span class="badge accent">{{ emp.role || emp.id }}</span>
        </div>
        <p class="muted small" style="margin:0;">{{ emp.description || emp.prompt?.slice(0, 100) }}</p>
        <div class="faint small mono">模型：{{ emp.model || '跟随默认' }}</div>
      </div>
    </div>

    <!-- 决策圆桌 -->
    <div v-else class="card p-card" style="max-width:540px;">
      <div class="p-head">
        <strong>多模型决策圆桌</strong>
        <label class="switch-row">
          <input type="checkbox" v-model="rtEnabled" @change="saveRoundtable" />
          <span class="small">启用</span>
        </label>
      </div>
      <p class="muted small" style="margin:0;">
        遇到高风险或方案冲突的决策时，让多个模型独立判断、互相质疑，再由裁判收敛结论。
      </p>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import { refreshQuickModels } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';

const tab = ref('models');
const providers = ref([]);
const workers = ref([]);
const employees = ref([]);
const rtEnabled = ref(false);

async function loadAll() {
  const [mRes, wRes, tRes, rRes] = await Promise.all([
    api('/api/models').catch(() => ({ providers: [] })),
    api('/api/workers').catch(() => ({ workers: [] })),
    api('/api/team').catch(() => ({ employees: [] })),
    api('/api/roundtable').catch(() => ({ enabled: false })),
  ]);
  providers.value = (mRes.providers || []).map((p) => ({
    ...p,
    _apiKey: '',
    _baseUrl: p.baseUrl || '',
  }));
  workers.value = wRes.workers || [];
  employees.value = tRes.employees || tRes.team || [];
  rtEnabled.value = Boolean(rRes.enabled);
}

async function saveProvider(p) {
  try {
    const body = { provider: p.id };
    if (p._apiKey) body.apiKey = p._apiKey;
    if (p._baseUrl) body.baseUrl = p._baseUrl;
    await api('/api/models', { method: 'POST', body });
    toast(`${p.name || p.id} 已保存`);
    p._apiKey = '';
    await Promise.all([loadAll(), refreshQuickModels()]);
  } catch (err) {
    toast(err.message, true);
  }
}

async function testProvider(p) {
  try {
    const res = await api('/api/models/test', {
      method: 'POST',
      body: { provider: p.id, ...(p._apiKey ? { apiKey: p._apiKey } : {}) },
    });
    toast(res.ok ? '连接正常' : (res.error || '测试失败'), !res.ok);
  } catch (err) {
    toast(err.message, true);
  }
}

async function saveRoundtable() {
  try {
    await api('/api/roundtable', { method: 'POST', body: { enabled: rtEnabled.value } });
    toast(rtEnabled.value ? '已启用决策圆桌' : '已关闭决策圆桌');
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => void loadAll());
</script>

<style scoped>
.page-view {
  flex: 1;
  overflow-y: auto;
  padding: 22px 28px;
}
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
}
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.tabs {
  display: flex;
  gap: 6px;
  border-bottom: 1px solid var(--border-soft);
  padding-bottom: 10px;
  margin-bottom: 16px;
}
.tab-btn {
  padding: 6px 13px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--text-secondary);
}
.tab-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}
.cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
  gap: 12px;
}
.p-card {
  padding: 15px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.p-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.p-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.switch-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
</style>
