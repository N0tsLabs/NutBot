<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>设备与渠道连接</h2>
        <p class="muted small">接管的多台电脑与 Android 手机、加入密码配置以及 QQ / 飞书 / 企业微信 / Telegram 渠道</p>
      </div>
      <button class="btn ghost sm" type="button" @click="loadAll">
        <RefreshCw :size="14" /> 刷新
      </button>
    </header>

    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: tab === 'devices' }" @click="tab = 'devices'">
        设备名册 ({{ devices.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'channels' }" @click="tab = 'channels'">
        IM 渠道 ({{ channels.length }})
      </button>
    </div>

    <div v-if="tab === 'devices'" class="stack-gap">
      <div class="card p-card" style="max-width:560px;">
        <strong>主机加入密码</strong>
        <p class="muted small" style="margin:0;">设置加入密码后，其他电脑或 Android 手机可接入同一份人格与记忆。</p>
        <div style="display:flex;gap:8px;">
          <input v-model="joinPass" class="input" type="password" placeholder="输入新的加入密码" />
          <button class="btn primary sm" type="button" @click="saveJoinPassword">更新</button>
        </div>
      </div>

      <div class="cards-grid">
        <div v-for="d in devices" :key="d.id" class="card p-card">
          <div class="p-head">
            <span class="status-dot" :class="d.online !== false ? 'online' : ''" />
            <strong style="flex:1;">{{ d.name || d.id }}</strong>
            <span class="badge">{{ d.platform || 'desktop' }}</span>
          </div>
          <div class="faint small mono">{{ d.url || d.address || (d.self ? '当前设备' : '') }}</div>
        </div>
      </div>
    </div>

    <div v-else class="cards-grid">
      <div v-if="!channels.length" class="card empty-card muted">暂未配置 QQ / 飞书 / 企业微信 / Telegram 渠道</div>
      <div v-for="ch in channels" :key="ch.id || ch.name" class="card p-card">
        <div class="p-head">
          <strong>{{ ch.name }}</strong>
          <span class="badge accent">{{ ch.platform || ch.transport }}</span>
        </div>
        <div class="faint small">{{ ch.enabled !== false ? '已启用' : '已停用' }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import { store, refreshDevices } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';

const tab = ref('devices');
const channels = ref([]);
const joinPass = ref('');
const devices = computed(() => store.devices || []);

async function loadAll() {
  await refreshDevices();
  const ch = await api('/api/channels').catch(() => ({ channels: [] }));
  channels.value = ch.channels || [];
}

async function saveJoinPassword() {
  if (!joinPass.value.trim()) return;
  try {
    await api('/api/security/join-password', { method: 'POST', body: { password: joinPass.value.trim() } });
    joinPass.value = '';
    toast('加入密码已更新');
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
.stack-gap { display: flex; flex-direction: column; gap: 14px; }
.cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.p-card { padding: 15px; display: flex; flex-direction: column; gap: 8px; }
.p-head { display: flex; align-items: center; gap: 8px; }
.empty-card { grid-column: 1 / -1; padding: 40px; text-align: center; }
</style>
