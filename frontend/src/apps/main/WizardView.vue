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
        <div v-if="form.mode === 'server'" class="field">
          <label class="small muted">主机加入密码（其他设备连接时使用）</label>
          <input v-model="form.password" class="input" type="password" placeholder="设置一个加入密码" />
        </div>
      </div>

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

const error = ref('');
const submitting = ref(false);

async function finish() {
  submitting.value = true;
  error.value = '';
  try {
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
          mode: form.mode,
          deviceName: form.deviceName.trim() || '我的电脑',
          ...(form.password ? { password: form.password } : {}),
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
  place-items: center;
  padding: 20px;
}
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
