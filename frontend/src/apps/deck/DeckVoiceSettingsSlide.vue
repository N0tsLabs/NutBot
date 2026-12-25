<template>
  <SlideDrawer v-model="open" title="中控台语音设置" subtitle="唤醒词、唤醒回复词、语音播报与监听行为">
    <div class="voice-settings-stack">
      <section class="card vs-group">
        <label class="switch-row">
          <input type="checkbox" v-model="form.enabled" />
          <div>
            <strong>启用语音监听</strong>
            <div class="muted small">中控台打开时自动进入低功耗唤醒词待命</div>
          </div>
        </label>
      </section>

      <section class="card vs-group">
        <div class="field">
          <label class="small muted">唤醒词</label>
          <input v-model="form.wakeWord" class="input" placeholder="例如：小坚果、贾维斯" />
        </div>
        <div class="field">
          <label class="small muted">唤醒回复词（留空则静默进入聆听）</label>
          <input v-model="form.wakeReply" class="input" placeholder="例如：在的 / 我在" maxlength="40" />
        </div>
      </section>

      <section class="card vs-group">
        <label class="switch-row">
          <input type="checkbox" v-model="form.autoSpeak" />
          <span>自动语音播报回复</span>
        </label>
        <label class="switch-row">
          <input type="checkbox" v-model="form.continuous" />
          <span>连续对话窗口（说完一轮后保持聆听一会）</span>
        </label>
        <label class="switch-row">
          <input type="checkbox" v-model="form.bargeIn" />
          <span>允许说话打断播报</span>
        </label>
      </section>

      <section class="card vs-group">
        <div class="field">
          <label class="small muted">语音合成引擎</label>
          <select v-model="form.ttsProvider" class="select">
            <option value="edge">Edge 神经语音（推荐）</option>
            <option value="system">系统自带语音</option>
          </select>
        </div>
        <div v-if="form.ttsProvider === 'edge'" class="field">
          <label class="small muted">音色选择</label>
          <select v-model="form.edgeVoice" class="select">
            <option value="zh-CN-XiaoxiaoNeural">晓晓 · 温暖女声</option>
            <option value="zh-CN-XiaoyiNeural">晓伊 · 活泼女声</option>
            <option value="zh-CN-YunxiNeural">云希 · 阳光男声</option>
            <option value="zh-CN-YunyangNeural">云扬 · 专业男声</option>
          </select>
        </div>
        <div v-if="devices.length" class="field">
          <label class="small muted">麦克风输入设备</label>
          <select v-model="form.inputDevice" class="select">
            <option value="">系统默认麦克风</option>
            <option v-for="d in devices" :key="d" :value="d">{{ d }}</option>
          </select>
        </div>
      </section>
    </div>

    <template #footer>
      <button class="btn ghost sm" type="button" @click="open = false">取消</button>
      <button class="btn primary sm" type="button" :disabled="saving" @click="save">
        {{ saving ? '保存中…' : '保存语音配置' }}
      </button>
    </template>
  </SlideDrawer>
</template>

<script setup>
import { reactive, ref, computed, watch } from 'vue';
import SlideDrawer from '../../components/SlideDrawer.vue';
import { api } from '../../services/api.js';
import { store } from '../../composables/useAppStore.js';
import { toast } from '../../composables/useToast.js';

const props = defineProps({ modelValue: Boolean });
const emit = defineEmits(['update:modelValue']);

const open = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

const saving = ref(false);
const devices = ref([]);
const form = reactive({
  enabled: false,
  wakeWord: '小坚果',
  wakeReply: '在的',
  autoSpeak: true,
  continuous: true,
  bargeIn: true,
  ttsProvider: 'edge',
  edgeVoice: 'zh-CN-XiaoxiaoNeural',
  inputDevice: '',
});

async function load() {
  const [status, devRes] = await Promise.all([
    api('/api/voice/status').catch(() => null),
    api('/api/voice/devices').catch(() => ({ devices: [] })),
  ]);
  if (status) {
    form.enabled = Boolean(status.enabled);
    form.wakeWord = status.wakeWord || '小坚果';
    form.wakeReply = status.wakeReply ?? '在的';
    form.autoSpeak = status.autoSpeak !== false;
    form.continuous = status.continuous !== false;
    form.bargeIn = status.bargeIn !== false;
    form.ttsProvider = status.ttsProvider === 'system' ? 'system' : 'edge';
    form.edgeVoice = status.edgeVoice || 'zh-CN-XiaoxiaoNeural';
    form.inputDevice = status.inputDeviceSetting || '';
  }
  devices.value = Array.isArray(devRes?.devices) ? devRes.devices : [];
}

async function save() {
  saving.value = true;
  try {
    await api('/api/voice/config', {
      method: 'PUT',
      body: {
        enabled: form.enabled,
        wakeWord: form.wakeWord.trim() || '小坚果',
        wakeReply: form.wakeReply.trim(),
        autoSpeak: form.autoSpeak,
        continuous: form.continuous,
        bargeIn: form.bargeIn,
        ttsProvider: form.ttsProvider,
        edgeVoice: form.edgeVoice,
        inputDevice: form.inputDevice,
      },
    });
    const next = await api('/api/voice/status').catch(() => null);
    if (next) Object.assign(store.voice, next);
    toast('中控台语音设置已保存');
    open.value = false;
  } catch (err) {
    toast(err.message, true);
  } finally {
    saving.value = false;
  }
}

watch(open, (val) => {
  if (val) void load();
});
</script>

<style scoped>
.voice-settings-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.vs-group {
  padding: 13px 15px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.switch-row {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  cursor: pointer;
}
</style>
