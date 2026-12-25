<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>自动化与扩展</h2>
        <p class="muted small">早晚简报复盘、定时任务、SKILL.md 技能与 MCP 服务注册表</p>
      </div>
      <button class="btn ghost sm" type="button" @click="loadAll">
        <RefreshCw :size="14" /> 刷新
      </button>
    </header>

    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: tab === 'schedules' }" @click="tab = 'schedules'">定时与简报</button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'skills' }" @click="tab = 'skills'">技能 ({{ skills.length }})</button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'mcp' }" @click="tab = 'mcp'">MCP ({{ mcps.length }})</button>
    </div>

    <div v-if="tab === 'schedules'" class="cards-grid">
      <div class="card p-card">
        <div class="p-head">
          <strong>每日简报与复盘</strong>
          <button class="btn sm" type="button" @click="runBrief('morning')">生成早报</button>
        </div>
        <p class="muted small" style="margin:0;">08:30 早晨简报 · 21:00 每日复盘 · 周日 18:00 每周复盘。</p>
      </div>
      <div v-for="s in schedules" :key="s.id" class="card p-card">
        <div class="p-head">
          <strong>{{ s.name || s.id }}</strong>
          <span class="badge mono">{{ s.cron || s.expr || '定时' }}</span>
        </div>
        <p class="muted small" style="margin:0;">{{ s.prompt || s.description }}</p>
      </div>
    </div>

    <div v-else-if="tab === 'skills'" class="cards-grid">
      <div v-if="!skills.length" class="card empty-card muted">暂无已安装技能</div>
      <div v-for="sk in skills" :key="sk.id || sk.name" class="card p-card">
        <div class="p-head">
          <strong>{{ sk.name }}</strong>
          <span class="badge" :class="sk.enabled !== false ? 'success' : ''">{{ sk.enabled !== false ? '已启用' : '已停用' }}</span>
        </div>
        <p class="muted small" style="margin:0;">{{ sk.description }}</p>
      </div>
    </div>

    <div v-else class="cards-grid">
      <div v-if="!mcps.length" class="card empty-card muted">暂无 MCP 服务</div>
      <div v-for="m in mcps" :key="m.id || m.name" class="card p-card">
        <div class="p-head">
          <strong>{{ m.name || m.id }}</strong>
          <span class="badge accent">{{ m.transport || 'stdio' }}</span>
        </div>
        <div class="faint small mono">{{ m.command || m.url }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';

const tab = ref('schedules');
const schedules = ref([]);
const skills = ref([]);
const mcps = ref([]);

async function loadAll() {
  const [sc, sk, mc] = await Promise.all([
    api('/api/schedules').catch(() => ({ schedules: [] })),
    api('/api/skills').catch(() => ({ skills: [] })),
    api('/api/mcp').catch(() => ({ servers: [] })),
  ]);
  schedules.value = sc.schedules || [];
  skills.value = sk.skills || [];
  mcps.value = mc.servers || mc.mcp || [];
}

async function runBrief(kind) {
  try {
    await api('/api/briefs/run', { method: 'POST', body: { kind } });
    toast('已触发简报生成');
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
.cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.p-card { padding: 15px; display: flex; flex-direction: column; gap: 8px; }
.p-head { display: flex; justify-content: space-between; align-items: center; }
.empty-card { grid-column: 1 / -1; padding: 40px; text-align: center; }
</style>
