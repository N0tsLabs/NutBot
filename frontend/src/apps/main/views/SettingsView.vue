<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>系统设置</h2>
        <p class="muted small">外观主题、助理信息、语音交互、备份与健康诊断</p>
      </div>
    </header>

    <div class="settings-grid">
      <section class="card s-card">
        <h3>外观主题</h3>
        <div class="theme-grid">
          <button
            v-for="t in themes"
            :key="t.id"
            type="button"
            class="theme-card"
            :class="{ active: theme === t.id }"
            @click="setTheme(t.id)"
          >
            <div class="theme-swatch" :class="t.id" />
            <div>
              <strong>{{ t.name }}</strong>
              <div class="muted small">{{ t.desc }}</div>
            </div>
          </button>
        </div>
      </section>

      <section class="card s-card">
        <h3>助理与称呼</h3>
        <div class="field">
          <label class="small muted">助理名称</label>
          <input v-model="form.assistantName" class="input" />
        </div>
        <div class="field">
          <label class="small muted">如何称呼你</label>
          <input v-model="form.userName" class="input" placeholder="例如：主人 / 你的名字" />
        </div>
        <div class="s-actions">
          <button class="btn primary sm" type="button" @click="saveProfile">保存信息</button>
        </div>
      </section>

      <section class="card s-card">
        <h3>语音唤醒与播报</h3>
        <label class="switch-line">
          <input type="checkbox" v-model="voice.enabled" />
          <span>启用语音监听</span>
        </label>
        <label class="switch-line">
          <input type="checkbox" v-model="voice.autoSpeak" />
          <span>自动语音播报回复</span>
        </label>
        <div class="field">
          <label class="small muted">唤醒词</label>
          <input v-model="voice.wakeWord" class="input" placeholder="小坚果" />
        </div>
        <div class="s-actions">
          <button class="btn primary sm" type="button" @click="saveVoice">保存语音设置</button>
        </div>
      </section>

      <section class="card s-card">
        <h3>备份与诊断</h3>
        <p class="muted small" style="margin:0;">所有记忆、配置均保存在本地数据目录，可随时导出或诊断。</p>
        <div class="s-actions" style="justify-content:flex-start;">
          <button class="btn sm" type="button" @click="exportBackup">导出备份</button>
          <button class="btn sm" type="button" @click="runDiagnose">健康诊断</button>
          <button class="btn ghost sm" type="button" @click="logout">退出登录</button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { reactive, onMounted } from 'vue';
import { useTheme } from '../../../composables/useTheme.js';
import { bootApp } from '../../../composables/useAppStore.js';
import { api, setToken } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';

const { theme, themes, setTheme } = useTheme();
const form = reactive({ assistantName: '坚果助手', userName: '' });
const voice = reactive({ enabled: false, autoSpeak: true, wakeWord: '小坚果' });

async function loadSettings() {
  const [h, v] = await Promise.all([
    api('/api/harness').catch(() => null),
    api('/api/voice/status').catch(() => null),
  ]);
  if (h) {
    form.assistantName = h.harness?.profile?.name || '坚果助手';
    form.userName = h.identity?.userName || '';
  }
  if (v) {
    voice.enabled = Boolean(v.enabled);
    voice.autoSpeak = v.autoSpeak !== false;
    voice.wakeWord = v.wakeWord || '小坚果';
  }
}

async function saveProfile() {
  try {
    await api('/api/harness', { method: 'POST', body: { name: form.assistantName, userName: form.userName } });
    toast('助理信息已保存');
  } catch (err) {
    toast(err.message, true);
  }
}

async function saveVoice() {
  try {
    await api('/api/voice/config', {
      method: 'PUT',
      body: { enabled: voice.enabled, autoSpeak: voice.autoSpeak, wakeWord: voice.wakeWord },
    });
    toast('语音设置已保存');
  } catch (err) {
    toast(err.message, true);
  }
}

async function exportBackup() {
  try {
    const res = await api('/api/backup', { method: 'POST', body: {} });
    toast(res.path ? `已导出至 ${res.path}` : '备份已导出');
  } catch (err) {
    toast(err.message, true);
  }
}

async function runDiagnose() {
  try {
    const res = await api('/api/diagnose');
    toast(res.ok ? '系统健康检查通过' : '发现潜在问题，请查看日志', !res.ok);
  } catch (err) {
    toast(err.message, true);
  }
}

function logout() {
  setToken('');
  void bootApp();
}

onMounted(() => void loadSettings());
</script>

<style scoped>
.page-view { flex: 1; overflow-y: auto; padding: 22px 28px; }
.page-head { margin-bottom: 18px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.settings-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 14px; }
.s-card { padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
.s-card h3 { margin: 0; font-size: 15px; }
.theme-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.theme-card { display: flex; align-items: center; gap: 10px; padding: 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-muted); text-align: left; }
.theme-card.active { border-color: var(--accent); background: var(--accent-soft); }
.theme-swatch { width: 28px; height: 28px; border-radius: 8px; border: 1px solid var(--border-strong); flex: none; }
.theme-swatch.light { background: linear-gradient(135deg, #ffffff 50%, #2563eb 50%); }
.theme-swatch.dark { background: linear-gradient(135deg, #090d16 50%, #38bdf8 50%); }
.field { display: flex; flex-direction: column; gap: 4px; }
.switch-line { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.s-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: auto; }
</style>
