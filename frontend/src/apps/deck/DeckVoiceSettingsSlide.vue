<template>
  <SlideDrawer v-model="open" title="中控台语音设置" subtitle="唤醒词、唤醒回复词、语音播报与监听行为">
    <div class="voice-settings-stack">
      <section class="card vs-group">
        <UiSwitch v-model="form.enabled">
          <div>
            <strong>启用语音监听</strong>
            <div class="muted small">中控台打开时自动进入低功耗唤醒词待命</div>
          </div>
        </UiSwitch>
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
        <UiSwitch v-model="form.autoSpeak" label="自动语音播报回复" />
        <UiSwitch v-model="form.continuous" label="连续对话窗口（说完一轮后保持聆听一会）" />
        <UiSwitch v-model="form.bargeIn" label="允许说话打断播报" />
      </section>

      <section class="card vs-group">
        <div class="field">
          <label class="small muted">语音合成引擎</label>
          <UiSelect
            v-model="form.ttsProvider"
            :options="[
              { value: 'edge', label: 'Edge 神经语音（推荐）' },
              { value: 'system', label: '系统自带语音' },
            ]"
          />
        </div>
        <div v-if="form.ttsProvider === 'edge'" class="field">
          <label class="small muted">音色选择</label>
          <UiSelect
            v-model="form.edgeVoice"
            :options="[
              { value: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 温暖女声' },
              { value: 'zh-CN-XiaoyiNeural', label: '晓伊 · 活泼女声' },
              { value: 'zh-CN-YunxiNeural', label: '云希 · 阳光男声' },
              { value: 'zh-CN-YunyangNeural', label: '云扬 · 专业男声' },
            ]"
          />
        </div>
        <div class="field">
          <label class="small muted">环境降噪等级</label>
          <UiSelect
            v-model="form.noiseSuppression"
            :options="[
              { value: 'off', label: '关闭降噪（保留原始拾音）' },
              { value: 'standard', label: '标准降噪（推荐 · 滤除风扇/环境底噪）' },
              { value: 'high', label: '强力降噪（嘈杂环境 · 人声带通 + 自适应门限）' },
            ]"
          />
        </div>
        <div v-if="deviceOptions.length > 1" class="field">
          <label class="small muted">麦克风输入设备</label>
          <UiSelect
            v-model="form.inputDevice"
            :options="deviceOptions"
          />
        </div>
        <div class="faint small">
          提示：唤醒后说出「退下吧 / 没事了 / 先这样 / 闭嘴」等口令即可立刻退出监听回到待命。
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
import UiSelect from '../../components/ui/UiSelect.vue';
import UiSwitch from '../../components/ui/UiSwitch.vue';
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
const deviceOptions = computed(() => [
  { value: '', label: '系统默认麦克风' },
  ...devices.value
    .map((d) => {
      const name = typeof d === 'string' ? d : (d?.name || d?.label || d?.alt || '');
      return { value: name, label: name };
    })
    .filter((o) => o.value),
]);
const form = reactive({
  enabled: false,
  wakeWord: '小坚果',
  wakeReply: '在的',
  autoSpeak: true,
  continuous: true,
  bargeIn: true,
  ttsProvider: 'edge',
  edgeVoice: 'zh-CN-XiaoxiaoNeural',
  noiseSuppression: 'standard',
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
    form.noiseSuppression = status.noiseSuppression || 'standard';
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
        enabled: form.enabled, chatEnabled: true, directChat: false,
        wakeWord: form.wakeWord.trim() || '小坚果',
        wakeReply: form.wakeReply.trim(),
        autoSpeak: form.autoSpeak,
        continuous: form.continuous,
        bargeIn: form.bargeIn,
        ttsProvider: form.ttsProvider,
        edgeVoice: form.edgeVoice,
        noiseSuppression: form.noiseSuppression,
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
