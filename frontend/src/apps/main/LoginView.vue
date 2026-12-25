<template>
  <div class="auth-page desktop-shell-offset">
    <form class="auth-card card" @submit.prevent="submit">
      <BrandLogo :size="54" />
      <h1>坚果助手</h1>
      <p class="muted small">输入管理密码进入你的个人助理</p>

      <div class="field">
        <label class="small muted">密码</label>
        <input
          v-model="password"
          class="input"
          type="password"
          placeholder="输入 uiToken 密码"
          autocomplete="current-password"
          required
        />
      </div>

      <p v-if="error" class="err-text small">{{ error }}</p>

      <button class="btn primary lg" type="submit" :disabled="loading" style="width:100%;">
        {{ loading ? '验证中…' : '进入工作台' }}
      </button>

      <details class="help-box">
        <summary class="small muted">忘了密码？</summary>
        <p class="small muted">打开软件数据目录下的 <code>harness.json</code>，查找 <code>uiToken</code> 字段即可。</p>
      </details>
    </form>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import BrandLogo from '../../components/BrandLogo.vue';
import { apiPublic, setToken } from '../../services/api.js';
import { bootApp } from '../../composables/useAppStore.js';

const password = ref('');
const error = ref('');
const loading = ref(false);

async function submit() {
  if (!password.value.trim()) return;
  loading.value = true;
  error.value = '';
  try {
    const res = await apiPublic('/api/login', {
      method: 'POST',
      body: { token: password.value.trim() },
    });
    setToken(res.token || password.value.trim());
    await bootApp();
  } catch (err) {
    error.value = err.message || '密码错误';
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.auth-page {
  display: grid;
  place-items: center;
  padding: 20px;
}
.auth-card {
  width: min(380px, 100%);
  padding: 28px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  box-shadow: var(--shadow-md);
}
.auth-logo {
  width: 52px;
  height: 52px;
  border-radius: 14px;
}
.auth-card h1 {
  margin: 0;
  font-size: 20px;
}
.field {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.err-text {
  margin: 0;
  color: var(--danger);
  align-self: flex-start;
}
.help-box {
  width: 100%;
  margin-top: 4px;
}
.help-box summary {
  cursor: pointer;
}
</style>
