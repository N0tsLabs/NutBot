<template>
  <div class="wizard-page desktop-shell-offset">
    <div class="wizard-card card">
      <div class="wizard-head">
        <BrandLogo :size="48" />
        <div>
          <h1>欢迎使用坚果助手</h1>
          <p class="muted small">选择这台设备的运行方式，1 分钟完成初始化</p>
        </div>
      </div>

      <div class="mode-grid">
        <button
          v-for="m in modes"
          :key="m.id"
          type="button"
          class="mode-card"
          :class="{ active: form.mode === m.id }"
          @click="form.mode = m.id"
        >
          <strong>{{ m.title }}</strong>
          <span class="muted small">{{ m.desc }}</span>
        </button>
      </div>

      <div v-if="form.mode === 'join'" class="form-stack">
        <div class="field">
          <label class="small muted">主机地址</label>
          <input v-model="form.serverUrl" class="input" placeholder="例如 https://192.168.1.10:3847" />
        </div>
        <div class="field">
          <label class="small muted">加入密码</label>
          <input v-model="form.password" class="input" type="password" placeholder="输入主机设置的加入密码" />
        </div>
      </div>

      <div v-else class="form-stack">
        <div class="field">
          <label class="small muted">设备名称</label>
          <input v-model="form.deviceName" class="input" placeholder="例如 我的主力电脑" />
        </div>
        <div class="field">
          <label class="small muted">如何称呼你（可选）</label>
          <input class="input" v-model.trim="form.userName" placeholder="你的名字" />
        </div>
        <div v-if="form.mode === 'server'" class="field">
          <label class="small muted">主机加入密码（其他设备连接时使用）</label>
          <input v-model="form.password" class="input" type="password" placeholder="设置一个加入密码" />
        </div>
      </div>

      <details v-if="form.mode !== 'join'" class="setup-model">
        <summary>对话模型 · {{ chosen ? chosen.name : '可稍后配置' }}</summary>
        <p class="small muted">语音问答和任务执行需要模型。未配置时仍可唤醒和本地报时。</p>
        <div class="form-stack">
          <button type="button" class="btn sm" @click="detect">检测本机 Ollama / LM Studio</button>
          <UiSelect
            v-model="provider"
            searchable
            :options="[
              { value: '', label: '稍后配置' },
              ...providers.map((p) => ({ value: p.id, label: p.name })),
              { value: 'custom', label: '自定义 OpenAI 兼容服务' },
            ]"
            @change="choose"
          />
          <template v-if="chosen">
            <input v-if="provider === 'custom'" v-model.trim="chosen.api" class="input" placeholder="接口地址，含 /v1" />
            <UiSelect
              v-if="chosen.models?.length"
              v-model="modelId"
              searchable
              :options="chosen.models.map((m) => ({ value: m.id, label: m.name || m.id }))"
            />
            <input v-else v-model.trim="modelId" class="input" placeholder="模型 ID" />
            <input v-if="!chosen.local" class="input" v-model.trim="apiKey" type="password" autocomplete="off" placeholder="API Key" />
            <button type="button" class="btn sm" @click="testModel">测试模型连接</button>
          </template>
          <span class="small">{{ hint }}</span>
        </div>
      </details>
      <p v-if="error" class="err-text small">{{ error }}</p>

      <div class="wizard-foot">
        <button class="btn primary lg" type="button" :disabled="submitting" @click="finish">
          {{ submitting ? '初始化中…' : '完成并进入' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { reactive, ref } from 'vue';
import BrandLogo from '../../components/BrandLogo.vue';
import { apiPublic, setToken } from '../../services/api.js';
import UiSelect from '../../components/ui/UiSelect.vue';
import { bootApp } from '../../composables/useAppStore.js';

const modes = [
  { id: 'local', title: '仅本机使用', desc: '数据只保存在这台电脑，即开即用' },
  { id: 'server', title: '创建主机', desc: '本机保存数据，允许手机/其他电脑加入' },
  { id: 'join', title: '加入另一台设备', desc: '连接到已有主机，共享同一份记忆与会话' },
];

const form = reactive({
  mode: 'local',
  deviceName: '我的电脑',
  password: '',
  serverUrl: '',
});

const provider = ref('');
const providers = ref(['deepseek', 'openai', 'anthropic', 'moonshotai', 'zhipuai'].map((id) => ({ id, name: id })));
const chosen = ref(null);
const modelId = ref('');
const apiKey = ref('');
const hint = ref('');
async function detect() {
  try {
    const res = await apiPublic('/api/setup/local');
    const local = res.providers.filter((p) => p.models.length).map((p) => ({ ...p, local: true, api: p.baseURL }));
    providers.value = [...local, ...providers.value.filter((p) => !p.local)];
    if (!local.length) { hint.value = '未发现已加载模型的本机服务'; return; }
    provider.value = local[0].id;
    await choose();
  } catch (err) { hint.value = err.message; }
}
async function choose() {
  chosen.value = null;
  apiKey.value = '';
  hint.value = '';
  modelId.value = '';
  const id = provider.value;
  if (!id) return;
  try {
    let item = providers.value.find((p) => p.id === id);
    if (id === 'custom') item = { id, name: '自定义', kind: 'openai', api: '' };
    else if (!item?.local) {
      hint.value = '正在加载模型…';
      item = (await apiPublic('/api/setup/catalog?provider=' + encodeURIComponent(id))).provider;
    }
    if (provider.value !== id) return;
    chosen.value = item;
    modelId.value = item.models?.[0]?.id || '';
    hint.value = '';
  } catch (err) { if (provider.value === id) hint.value = err.message; }
}
function modelConfig() {
  const p = chosen.value;
  if (!provider.value) return undefined;
  if (!p || !modelId.value || (!p.local && !apiKey.value)) throw new Error('请填好模型配置，或选择稍后配置');
  if (p.id === 'custom' && !/^https?:\/\//i.test(p.api)) throw new Error('请填写模型接口地址');
  return { providerId: p.id, providerName: p.name, apiKey: p.local ? 'local' : apiKey.value,
    baseURL: p.api, kind: p.kind, custom: Boolean(p.local || p.id === 'custom'), model: modelId.value, models: p.models };
}
async function testModel() {
  hint.value = '正在测试连接…';
  try {
    const body = modelConfig();
    if (body.custom) body.providerId = 'custom';
    const res = await apiPublic('/api/setup/test', { method: 'POST', body });
    hint.value = res.ok ? '模型连接成功' : res.error || '连接失败';
  } catch (err) { hint.value = err.message; }
}
const error = ref('');
const submitting = ref(false);

async function finish() {
  submitting.value = true;
  error.value = '';
  try {
    if (form.mode === 'server' && !form.password.trim()) throw new Error('请设置加入主机的口令');
    let res;
    if (form.mode === 'join') {
      res = await apiPublic('/api/join', {
        method: 'POST',
        body: {
          serverUrl: form.serverUrl.trim(),
          password: form.password,
          deviceName: form.deviceName.trim() || '我的电脑',
        },
      });
    } else {
      res = await apiPublic('/api/harness/init', {
        method: 'POST',
        body: {
          deviceName: form.deviceName.trim() || '我的电脑',
          userName: form.userName,
          model: modelConfig(),
          ...(form.mode === 'server' ? { joinPassword: form.password } : {}),
        },
      });
    }
    if (res?.uiToken) setToken(res.uiToken);
    await bootApp();
  } catch (err) {
    error.value = err.message || '初始化失败';
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.wizard-page {
  display: grid;
  place-items: safe center;
  overflow-y: auto;
  grid-template-columns: minmax(0, 1fr);
  padding: 20px;
}
.setup-model summary { cursor: pointer; }
.setup-model .input { min-width: 0; max-width: 100%; }
.wizard-card {
  width: min(560px, 100%);
  padding: 26px;
  display: flex;
  flex-direction: column;
  gap: 18px;
  box-shadow: var(--shadow-md);
}
.wizard-head {
  display: flex;
  align-items: center;
  gap: 14px;
}
.wizard-logo {
  width: 44px;
  height: 44px;
  border-radius: 12px;
}
.wizard-head h1 {
  margin: 0;
  font-size: 19px;
}
.wizard-head p {
  margin: 2px 0 0;
}
.mode-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
}
.mode-card {
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-muted);
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.mode-card.active {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.form-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.err-text {
  margin: 0;
  color: var(--danger);
}
.wizard-foot {
  display: flex;
  justify-content: flex-end;
}
</style>
