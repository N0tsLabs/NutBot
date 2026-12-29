<template>
  <div ref="scrollRef" class="page-view">
    <header class="page-head">
      <div>
        <h2>设备与渠道连接</h2>
        <p class="muted small">接管的多台电脑与 Android 手机、加入密码配置以及 QQ / 飞书扫码接入 / 企业微信 / Telegram 渠道</p>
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
      <button type="button" class="tab-btn" :class="{ active: tab === 'phone' }" @click="tab = 'phone'">
        手机与浏览器
      </button>
    </div>

    <!-- 设备名册 -->
    <div v-if="tab === 'devices'" class="stack-gap">
      <div class="card p-card" style="max-width:560px;">
        <strong>{{ store.mode === 'client' ? '已加入其他主机' : '主机加入密码' }}</strong>
        <span class="small mono">{{ store.harness?.endpoint }}</span>
        <template v-if="store.mode !== 'client'">
        <p class="muted small" style="margin:0;">设置加入密码后，其他电脑或 Android 手机可接入同一份人格与记忆。</p>
        <div style="display:flex;gap:8px;">
          <input v-model="joinPass" class="input" type="password" placeholder="输入新的加入密码" />
          <button class="btn primary sm" type="button" @click="saveJoinPassword">更新</button>
        </div>
        </template>
        <template v-else>
          <p>脱离主机后，本机将独立运行，停止与原主机同步。</p>
          <input class="input" v-model="joinPass" type="password" placeholder="新主机加入密码（可选）" />
          <button type="button" class="btn sm" @click="detach">脱离主机</button>
        </template>
      </div>

      <div class="cards-grid">
        <div v-for="d in devices" :key="d.id" class="card p-card">
          <div class="p-head">
            <span class="status-dot" :class="d.online !== false ? 'online' : ''" />
            <strong style="flex:1;">{{ d.name || d.id }}</strong>
            <span class="badge">{{ d.platform || 'desktop' }}</span>
          </div>
          <div class="faint small mono">{{ d.endpoint || d.url || d.address || (d.self ? '当前设备' : '') }}</div>
          <div style="display:flex; align-items:center; gap:8px; margin-top:auto;">
            <button type="button" class="btn ghost sm" @click="editDevice(d)">编辑</button>
            <button v-if="!d.self" type="button" class="btn ghost sm" @click="removeDevice(d)">移除</button>
            <span class="faint small">角色</span>
            <UiSelect
              :model-value="roleFor(d.id)"
              size="sm"
              style="flex:1;"
              :options="[
                { value: 'full', label: '全能（允许执行）' },
                { value: 'read', label: '仅只读' },
                { value: 'member', label: '成员' },
              ]"
              @update:model-value="(val) => setDeviceRole(d.id, val)"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- 手机与内置浏览器 -->
    <div v-else-if="tab === 'phone'" class="cards-grid">
      <div class="card p-card">
        <div class="p-head">
          <strong>Android 手机配对</strong>
          <button class="btn primary sm" type="button" @click="startPhonePair">生成配对码</button>
        </div>
        <p class="muted small" style="margin:0;">一次性配对码仅供你自己的设备使用，过期后请重新生成。</p>
        <div v-if="phonePair?.code" class="pair-code">
          <strong class="mono">{{ phonePair.code }}</strong>
          <div>{{ phonePair.server }}</div>
          <small>有效期至 {{ new Date(phonePair.expiresAt).toLocaleString() }}</small>
        </div>
        <div v-if="phones.length" style="display:flex; flex-direction:column; gap:6px;">
          <div v-for="ph in phones" :key="ph.id" style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span class="small">{{ ph.name || ph.id }}</span>
            <button class="btn ghost xs danger-text" type="button" @click="forgetPhone(ph.id)">移除</button>
          </div>
        </div>
      </div>

      <div class="card p-card">
        <div class="p-head">
          <strong>OpenCode Browse · 真实浏览器控制</strong>
          <span class="badge" :class="browseBadgeClass">
            {{ browseBadgeText }}
          </span>
        </div>
        <p class="muted small" style="margin:0;">
          基于 OpenCode Browse 插件（MCP + 浏览器扩展），让助理直接操作你日常浏览器（复用已登录状态）。
        </p>

        <!-- 实时连接详情 -->
        <div v-if="browseStatus" class="browse-meta small">
          <div class="browse-row">
            <span class="muted">Browse CLI</span>
            <span :class="browseStatus.installed ? 'ok-text' : 'warn-text'">
              {{ browseStatus.installed ? '已安装' : '未安装' }}
            </span>
          </div>
          <div class="browse-row">
            <span class="muted">MCP 接入</span>
            <span :class="browseStatus.configured ? 'ok-text' : 'muted'">
              {{ browseStatus.configured ? '已启用' : '未启用（点下方连接）' }}
            </span>
          </div>
          <div v-if="browseStatus.browser" class="browse-row">
            <span class="muted">已连浏览器</span>
            <span class="mono">{{ browseStatus.browser.name }}（{{ browseStatus.browser.tabs || 0 }} 个标签）</span>
          </div>
          <div v-if="browseStatus.extension?.version" class="browse-row">
            <span class="muted">扩展版本</span>
            <span class="mono">v{{ browseStatus.extension.version }}</span>
          </div>
        </div>

        <div v-if="browseStatus?.warning" class="small warn-text">{{ browseStatus.warning }}</div>
        <div v-if="browseStatus?.error && !browseStatus?.connected" class="small danger-text">{{ browseStatus.error }}</div>
        <div v-if="browseStatus?.fix && !browseStatus?.connected" class="small muted">
          {{ browseStatus.fix }}
          <a
            v-if="browseStatus.installUrl"
            :href="browseStatus.installUrl"
            target="_blank"
            rel="noreferrer"
            class="qr-link"
            style="margin-left:4px;"
          >获取扩展</a>
        </div>

        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:auto; padding-top:4px;">
          <button
            class="btn sm"
            :class="{ primary: !browseStatus?.connected }"
            type="button"
            :disabled="browserBusy"
            @click="connectBrowser"
          >
            {{ browserBusy === 'connect' ? '连接中…' : (browseStatus?.connected ? '重新检测' : '连接浏览器') }}
          </button>
          <button
            class="btn ghost sm"
            type="button"
            :disabled="browserBusy"
            @click="repairBrowser"
          >
            {{ browserBusy === 'repair' ? '修复中…' : '修复环境' }}
          </button>
        </div>
      </div>
    </div>

    <!-- IM 渠道：左目录 + 右配置/扫码面板（与原版一致） -->
    <div v-else class="channel-layout">
      <div class="channel-list">
        <button
          v-for="item in CATALOG"
          :key="item.id"
          type="button"
          class="channel-nav card"
          :class="{ active: selectedPlatform === item.id }"
          @click="selectPlatform(item.id)"
        >
          <div class="ch-nav-top">
            <strong>{{ item.name }}</strong>
            <span v-if="configuredFor(item.id)" class="badge success">已接入</span>
            <span v-else-if="item.scan" class="badge accent">支持扫码</span>
          </div>
          <div class="muted small">{{ item.desc }}</div>
        </button>
      </div>

      <div class="channel-panel card">
        <div class="p-head" style="justify-content:space-between;">
          <div>
            <h3 style="margin:0; font-size:16px;">{{ activeCatalog.name }}</h3>
            <p class="muted small" style="margin:4px 0 0;">{{ activeCatalog.desc }}</p>
          </div>
          <div style="display:flex; gap:6px;">
            <button
              v-if="activeConfig"
              class="btn ghost sm"
              type="button"
              :disabled="testingChannel"
              @click="testChannel(activeConfig)"
            >
              {{ testingChannel ? '发送中…' : '发测试' }}
            </button>
            <button
              v-if="activeConfig"
              class="btn ghost sm danger-text"
              type="button"
              @click="deleteChannel(activeConfig)"
            >
              删除
            </button>
          </div>
        </div>

        <!-- 扫码接入区（QQ / 飞书） -->
        <div v-if="activeCatalog.scan" class="scan-box">
          <div v-if="activeConfig && !qrState.loading && !qrState.url" class="scan-connected">
            <span class="badge success">已接入：{{ activeConfig.name }}</span>
            <span class="faint small">如果需要更换机器人或重新绑定，可点击右侧重新扫码。</span>
            <button class="btn primary sm" type="button" @click="startQrRegister(activeCatalog.id)">
              重新扫码接入
            </button>
          </div>

          <div v-else-if="qrState.loading" class="muted small">正在向官方申请二维码…</div>

          <div v-else-if="qrState.url" class="qr-wrap">
            <img v-if="qrState.qr" :src="qrState.qr" alt="扫码接入" class="qr-img" />
            <div class="qr-info">
              <div class="small" style="font-weight:600;">{{ qrState.statusText || '请使用手机扫码确认，确认后自动接入' }}</div>
              <a :href="qrState.url" target="_blank" rel="noreferrer" class="qr-link">
                在{{ activeCatalog.id === 'qq' ? ' QQ ' : '飞书' }}中打开创建链接
              </a>
              <div v-if="qrState.error" class="small danger-text">{{ qrState.error }}</div>
              <button class="btn ghost sm" type="button" style="align-self:flex-start;" @click="startQrRegister(activeCatalog.id)">
                刷新二维码
              </button>
            </div>
          </div>

          <div v-else class="scan-start">
            <button class="btn primary sm" type="button" @click="startQrRegister(activeCatalog.id)">
              生成{{ activeCatalog.id === 'qq' ? ' QQ ' : '飞书' }}扫码接入二维码
            </button>
            <span v-if="qrState.error" class="small danger-text">{{ qrState.error }}</span>
          </div>
        </div>

        <!-- 手动凭据 / 通用配置表单 -->
        <details class="manual-details" :open="!activeCatalog.scan">
          <summary class="small muted" style="cursor:pointer;">
            {{ activeCatalog.scan ? '手动填写凭据（已有机器人/应用时使用）' : '填写渠道配置参数' }}
          </summary>

          <div class="manual-form">
            <label class="field">
              <span class="small muted">渠道名称</span>
              <input v-model="form.name" class="input" :placeholder="activeCatalog.id" />
            </label>

            <template v-if="activeCatalog.id === 'qq'">
              <label class="field">
                <span class="small muted">AppID</span>
                <input v-model="form.appId" class="input mono" placeholder="QQ 机器人 AppID" />
              </label>
              <label class="field">
                <span class="small muted">AppSecret / Token</span>
                <input v-model="form.secret" class="input mono" type="password" placeholder="AppSecret（留空保持不变）" />
              </label>
            </template>

            <template v-else-if="activeCatalog.id === 'feishu'">
              <label class="field">
                <span class="small muted">App ID</span>
                <input v-model="form.appId" class="input mono" placeholder="cli_..." />
              </label>
              <label class="field">
                <span class="small muted">App Secret</span>
                <input v-model="form.appSecret" class="input mono" type="password" placeholder="App Secret（留空保持不变）" />
              </label>
            </template>

            <template v-else-if="activeCatalog.id === 'wecom'">
              <div class="assign-grid">
                <label class="field">
                  <span class="small muted">Corp ID</span>
                  <input v-model="form.corpId" class="input mono" placeholder="ww..." />
                </label>
                <label class="field">
                  <span class="small muted">Agent ID</span>
                  <input v-model="form.agentId" class="input mono" placeholder="1000002" />
                </label>
              </div>
              <label class="field">
                <span class="small muted">Secret</span>
                <input v-model="form.secret" class="input mono" type="password" placeholder="应用 Secret" />
              </label>
              <div class="assign-grid">
                <label class="field">
                  <span class="small muted">Token</span>
                  <input v-model="form.token" class="input mono" placeholder="回调 Token" />
                </label>
                <label class="field">
                  <span class="small muted">EncodingAESKey</span>
                  <input v-model="form.aesKey" class="input mono" placeholder="43 位密钥" />
                </label>
              </div>
            </template>

            <template v-else-if="activeCatalog.id === 'telegram'">
              <label class="field">
                <span class="small muted">Bot Token（来自 @BotFather）</span>
                <input v-model="form.token" class="input mono" type="password" placeholder="123456:ABC-DEF..." />
              </label>
            </template>

            <template v-else>
              <label class="field">
                <span class="small muted">入站签名密钥（Secret，可选）</span>
                <input v-model="form.secret" class="input mono" type="password" placeholder="HMAC 签名密钥" />
              </label>
              <label class="field">
                <span class="small muted">出站回调 URL（留空保留已有值）</span>
                <input v-model="form.webhookUrl" class="input mono" placeholder="https://..." />
              </label>
            </template>

            <label class="field">
              <span class="small muted">绑定执行设备（可选）</span>
              <UiSelect
                v-model="form.deviceId"
                :options="[
                  { value: '', label: '默认（当前主机）' },
                  ...devices.map((d) => ({ value: d.id, label: d.name || d.id })),
                ]"
              />
            </label>

            <div style="display:flex; gap:14px; flex-wrap:wrap; padding:2px 0;">
              <UiSwitch v-model="form.enabled" size="sm" label="启用渠道" />
              <UiSwitch v-model="form.primary" size="sm" label="用于发送任务通知" />
              <UiSwitch v-model="form.open" size="sm" label="允许所有来源接入" />
            </div>
            <label class="field">允许的来源<input class="input" v-model="form.allow" placeholder="多个 ID 用逗号分隔" /></label>
            <label class="field">通知目标<input class="input" v-model="form.target" placeholder="频道 ID 或群号" /></label>
            <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
              <button v-if="activeCatalog.id === 'webhook' && form.name" class="btn ghost sm" type="button" @click="copyInbound">
                复制入站地址
              </button>
              <button class="btn primary sm" type="button" @click="saveChannel">保存渠道</button>
            </div>
          </div>
        </details>
      </div>
    </div>
    <SlideDrawer v-model="deviceOpen" title="编辑设备">
      <form class="stack-gap" @submit.prevent="saveDevice">
        <label class="field">设备名称<input required class="input" v-model.trim="draft.name" maxlength="64" /></label>
        <label v-if="!draft.self" class="field">设备地址<input class="input" v-model.trim="draft.endpoint" type="url" /></label>
        <button class="btn primary" type="submit">保存设备</button>
      </form>
    </SlideDrawer>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import SlideDrawer from '../../../components/SlideDrawer.vue';
import { store, refreshDevices } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { useKeepScroll } from '../../../composables/useKeepScroll.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import UiSelect from '../../../components/ui/UiSelect.vue';
import UiSwitch from '../../../components/ui/UiSwitch.vue';

const deviceOpen = ref(false);
const draft = ref({});
function editDevice(d) {
  draft.value = { id: d.id, self: d.self, name: d.name, endpoint: d.endpoint };
  deviceOpen.value = true;
}
async function saveDevice() {
  const { name, endpoint, id, self } = draft.value;
  try {
    await api('/api/devices/' + encodeURIComponent(id), { method: 'PATCH', body: { name, ...(!self ? { endpoint } : {}) } });
    await refreshDevices();
    deviceOpen.value = false;
  } catch (err) { toast(err.message, true); }
}
async function removeDevice(d) {
  if (!await confirmDialog('确定移除 ' + d.name + '？这台设备将需要重新加入。', { danger: true, confirmText: '移除' })) return;
  try {
    await api('/api/devices/' + encodeURIComponent(d.id), { method: 'DELETE' });
    await refreshDevices();
  } catch (err) { toast(err.message, true); }
}
async function detach() {
  if (!await confirmDialog('确认脱离原主机并保留本机数据？', { danger: true, confirmText: '脱离' })) return;
  try {
    await api('/api/server/detach', { method: 'POST', body: { password: joinPass.value } });
    location.reload();
  } catch (err) { toast(err.message, true); }
}
const CATALOG = [
  { id: 'qq', name: 'QQ 官方机器人', desc: '扫码一键创建接入，或手填 AppID / Secret', scan: true, transport: 'koishi' },
  { id: 'feishu', name: '飞书', desc: '扫码自动创建应用接入，或手填凭据', scan: true, transport: 'koishi' },
  { id: 'wecom', name: '企业微信', desc: '自建应用：corpId / secret / agentId / token / aesKey', scan: false, transport: 'koishi' },
  { id: 'telegram', name: 'Telegram', desc: 'BotFather 的 token，出站长轮询，无需公网', scan: false, transport: 'koishi' },
  { id: 'webhook', name: '通用 Webhook', desc: '给 LangBot / n8n 等网关用，支持 HMAC 签名', scan: false, transport: 'webhook' },
];

const tab = ref('devices');
const scrollRef = ref(null);
useKeepScroll(scrollRef);
const channels = ref([]);
const joinPass = ref('');
const selectedPlatform = ref('qq');
const testingChannel = ref(false);
const devices = computed(() => store.devices || []);
const deviceRoles = ref([]);
const phones = ref([]);
const phonePair = ref(null);
const browseStatus = ref(null);
const browserBusy = ref('');

const browseBadgeText = computed(() => {
  const s = browseStatus.value;
  if (!s) return '检测中';
  if (s.connected) return '已连接';
  if (!s.installed) return '未安装 CLI';
  if (!s.configured) return '未接入 MCP';
  return '未连接扩展';
});

const browseBadgeClass = computed(() => {
  const s = browseStatus.value;
  if (s?.connected) return 'success';
  if (s?.installed && !s?.connected) return 'warn';
  return '';
});

const form = ref({
  name: 'qq',
  appId: '',
  appSecret: '',
  secret: '',
  corpId: '',
  agentId: '',
  token: '',
  aesKey: '',
  webhookUrl: '',
  deviceId: '',
});

const qrState = ref({
  loading: false,
  id: '',
  url: '',
  qr: '',
  statusText: '',
  error: '',
});
let pollTimer = null;

const activeCatalog = computed(() => CATALOG.find((c) => c.id === selectedPlatform.value) || CATALOG[0]);
const activeConfig = computed(() => configuredFor(selectedPlatform.value));

function configuredFor(platformId) {
  return channels.value.find((ch) => (ch.platform || ch.transport || ch.name) === platformId || ch.name === platformId) || null;
}

function stopPoll() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function syncFormFromConfig(platformId) {
  const cfg = configuredFor(platformId);
  const opts = cfg?.options || {};
  form.value = {
    name: cfg?.name || platformId,
    enabled: cfg?.enabled !== false, primary: Boolean(cfg?.primary), open: Boolean(cfg?.open),
    allow: (cfg?.allow || []).join(', '), target: cfg?.target || '',
    appId: opts.appId || opts.id || '',
    appSecret: '',
    secret: '',
    corpId: opts.corpId || '',
    agentId: opts.agentId || '',
    token: '',
    aesKey: '',
    webhookUrl: opts.webhookUrl || cfg?.url || '',
    deviceId: cfg?.deviceId || '',
  };
}

function selectPlatform(id) {
  stopPoll();
  selectedPlatform.value = id;
  qrState.value = { loading: false, id: '', url: '', qr: '', statusText: '', error: '' };
  syncFormFromConfig(id);
}

async function loadAll() {
  await refreshDevices();
  const [ch, roles, ph, br] = await Promise.all([
    api('/api/channels').catch(() => ({ channels: [] })),
    api('/api/device-roles').catch(() => ({ roles: [] })),
    api('/api/phone/status').catch(() => ({ phones: [] })),
    api('/api/browse/status').catch(() => null),
  ]);
  channels.value = ch.channels || [];
  deviceRoles.value = roles.roles || [];
  phones.value = ph.phones || ph.devices || [];
  browseStatus.value = br;
  syncFormFromConfig(selectedPlatform.value);
}

function roleFor(deviceId) {
  return deviceRoles.value.find((r) => r.id === deviceId)?.role || 'full';
}

async function setDeviceRole(deviceId, role) {
  try {
    await api('/api/device-roles', { method: 'POST', body: { id: deviceId, role } });
    toast('设备角色已更新');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function startPhonePair() {
  try {
    phonePair.value = await api('/api/phone/pair/start', { method: 'POST', body: {} });
  } catch (err) {
    toast(err.message, true);
  }
}

async function forgetPhone(id) {
  if (!await confirmDialog('移除手机后需重新配对，继续吗？', { danger: true, confirmText: '移除' })) return;
  try {
    await api(`/api/phone/${encodeURIComponent(id)}`, { method: 'DELETE' });
    toast('已移除手机');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function connectBrowser() {
  if (browserBusy.value) return;
  browserBusy.value = 'connect';
  try {
    const res = await api('/api/browse/connect', { method: 'POST', body: {} });
    browseStatus.value = res;
    if (res?.connected) {
      toast(`已连接浏览器：${res.browser?.name || 'OpenCode Browse'}`);
    } else {
      toast(res?.error || res?.fix || 'Browse MCP 已启用，但未检测到浏览器扩展连接', true);
    }
  } catch (err) {
    toast(err.message, true);
  } finally {
    browserBusy.value = '';
  }
}

async function repairBrowser() {
  if (browserBusy.value) return;
  browserBusy.value = 'repair';
  try {
    const res = await api('/api/browse/repair', { method: 'POST', body: {} });
    browseStatus.value = res;
    if (res?.connected) {
      toast(`修复完成，已连接：${res.browser?.name || 'OpenCode Browse'}`);
    } else {
      toast(res?.error || res?.fix || '已尝试修复，仍未检测到浏览器扩展', true);
    }
  } catch (err) {
    toast(err.message, true);
  } finally {
    browserBusy.value = '';
  }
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

async function startQrRegister(platform) {
  stopPoll();
  qrState.value = { loading: true, id: '', url: '', qr: '', statusText: '', error: '' };
  try {
    const started = await api(`/api/channels/${encodeURIComponent(platform)}/register`, { method: 'POST' });
    if (!started.ok || !started.url) {
      qrState.value = { loading: false, id: '', url: '', qr: '', statusText: '', error: started.error?.message || '未返回二维码' };
      return;
    }
    qrState.value = {
      loading: false,
      id: started.id,
      url: started.url,
      qr: started.qr || '',
      statusText: '用手机扫码确认，确认后自动接入',
      error: '',
    };
    pollTimer = setInterval(async () => {
      try {
        const res = await api(`/api/channels/${encodeURIComponent(platform)}/register/${encodeURIComponent(started.id)}`);
        if (res.status === 'done') {
          stopPoll();
          qrState.value.statusText = res.saved ? '已创建并接入' : '已创建，正在接入…';
          toast(`${activeCatalog.value.name} 已创建并接入`);
          await loadAll();
        } else if (res.status === 'expired' || res.status === 'error') {
          stopPoll();
          qrState.value.error = res.error || '二维码已过期，请重新生成';
        }
      } catch {
        /* 轮询单次失败忽略 */
      }
    }, 2000);
  } catch (err) {
    qrState.value = { loading: false, id: '', url: '', qr: '', statusText: '', error: err.message };
  }
}

async function saveChannel() {
  const cat = activeCatalog.value;
  const name = (form.value.name || cat.id).trim();
  const options = {};
  if (cat.id === 'qq') {
    if (form.value.appId.trim()) options.id = form.value.appId.trim();
    if (form.value.secret.trim()) options.secret = form.value.secret.trim();
  } else if (cat.id === 'feishu') {
    if (form.value.appId.trim()) options.appId = form.value.appId.trim();
    if (form.value.appSecret.trim()) options.appSecret = form.value.appSecret.trim();
  } else if (cat.id === 'wecom') {
    if (form.value.corpId.trim()) options.corpId = form.value.corpId.trim();
    if (form.value.agentId.trim()) options.agentId = form.value.agentId.trim();
    if (form.value.secret.trim()) options.secret = form.value.secret.trim();
    if (form.value.token.trim()) options.token = form.value.token.trim();
    if (form.value.aesKey.trim()) options.aesKey = form.value.aesKey.trim();
  } else if (cat.id === 'telegram') {
    if (form.value.token.trim()) options.token = form.value.token.trim();
  } else {
    if (form.value.webhookUrl.trim()) options.outboundUrl = form.value.webhookUrl.trim();
  }
  try {
    await api('/api/channels', {
      method: 'PUT',
      body: {
        name,
        transport: cat.transport,
        platform: cat.id,
        enabled: form.value.enabled, primary: form.value.primary, open: form.value.open,
        deviceId: form.value.deviceId, target: form.value.target.trim(),
        allow: form.value.allow.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean),
        ...(cat.transport === 'webhook' && form.value.secret.trim() ? { secret: form.value.secret.trim() } : {}),
        options,
      },
    });
    toast(`已保存渠道：${name}`);
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function testChannel(ch) {
  if (!await confirmDialog('将向 ' + ch.name + ' 实际发送一条测试消息，继续吗？')) return;
  testingChannel.value = true;
  try {
    const res = await api(`/api/channels/${encodeURIComponent(ch.name)}/test`, {
      method: 'POST',
      body: { text: `NutBot 渠道测试：${ch.name}` },
    });
    toast(res.ok ? '测试消息已发送' : `发送失败：${res.reason || '未知错误'}`, !res.ok);
  } catch (err) {
    toast(err.message, true);
  } finally {
    testingChannel.value = false;
  }
}

async function deleteChannel(ch) {
  if (!await confirmDialog('确定移除渠道 ' + ch.name + ' 的配置和凭据？', { danger: true, confirmText: '移除' })) return;
  try {
    await api(`/api/channels?name=${encodeURIComponent(ch.name)}`, { method: 'DELETE' });
    toast(`已删除 ${ch.name}`);
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function copyInbound() {
  const url = `${location.origin}/api/channels/${encodeURIComponent(form.value.name || 'webhook')}/inbound`;
  try {
    await navigator.clipboard.writeText(url);
    toast(`已复制：${url}`);
  } catch {
    toast(url);
  }
}

onMounted(() => void loadAll());
onUnmounted(() => stopPoll());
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
.channel-layout { display: grid; grid-template-columns: 270px 1fr; gap: 14px; align-items: start; }
@media (max-width: 820px) { .channel-layout { grid-template-columns: 1fr; } }
.channel-list { display: flex; flex-direction: column; gap: 8px; }
.channel-nav { text-align: left; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; border: 1px solid var(--border); }
.channel-nav.active { border-color: var(--accent); background: var(--accent-soft); }
.ch-nav-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.channel-panel { padding: 18px; display: flex; flex-direction: column; gap: 16px; }
.scan-box { padding: 14px; border-radius: 10px; border: 1px dashed var(--border); background: var(--bg-soft, rgba(128,128,128,0.04)); }
.scan-connected, .scan-start { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.qr-wrap { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.qr-img { width: 180px; height: 180px; border-radius: 12px; background: #fff; padding: 8px; border: 1px solid var(--border); }
.qr-info { display: flex; flex-direction: column; gap: 8px; flex: 1; min-width: 200px; }
.qr-link { color: var(--accent); font-size: 13px; text-decoration: underline; }
.manual-details { border-top: 1px solid var(--border-soft); padding-top: 12px; }
.manual-form { display: flex; flex-direction: column; gap: 10px; margin-top: 12px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.assign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.danger-text { color: #ef4444; }
.ok-text { color: var(--success, #22c55e); font-weight: 500; }
.warn-text { color: var(--warning, #f59e0b); }
.browse-meta {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--bg-soft, rgba(128, 128, 128, 0.06));
  border: 1px solid var(--border-soft);
}
.browse-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
</style>
