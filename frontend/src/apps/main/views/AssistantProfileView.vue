<template>
  <div class="assistant-profile-shell">
    <!-- 左侧二级分类导航 -->
    <aside class="ap-nav">
      <div class="ap-nav-head">
        <h2>我的助理</h2>
        <p class="faint small">人设、行为规矩与语音交互</p>
      </div>
      <nav class="nav-list">
        <button
          v-for="item in NAV_ITEMS"
          :key="item.id"
          type="button"
          class="nav-item"
          :class="{ active: activeTab === item.id }"
          @click="activeTab = item.id"
        >
          <component :is="item.icon" :size="15" />
          <span>{{ item.label }}</span>
        </button>
      </nav>
    </aside>

    <!-- 右侧内容区 -->
    <div ref="scrollRef" class="ap-content">
      <div class="ap-container">
        <!-- 1. 人设与称呼 -->
        <section v-if="activeTab === 'persona'" class="ap-section">
          <header class="section-head">
            <h3>人设与称呼</h3>
            <p class="muted small">定制助理的名字、怎么称呼你、交流亲和度与说话风格</p>
          </header>

          <div class="card group-card">
            <div class="form-grid">
              <div class="field">
                <label class="field-label">助理名称</label>
                <input v-model="form.assistantName" class="input" placeholder="例如：小坚果 / 坚果助手" />
                <span class="faint small">保存后同步更新窗口标题、托盘提示与侧边栏</span>
              </div>
              <div class="field">
                <label class="field-label">如何称呼你</label>
                <input v-model="form.userName" class="input" placeholder="例如：主人 / 你的名字" />
              </div>
            </div>

            <div class="field">
              <label class="field-label">亲和度（切换时自动联动说话风格）</label>
              <UiRadioGroup
                :model-value="form.warmth"
                :options="[
                  { value: 'warm', label: '温暖亲切' },
                  { value: 'neutral', label: '中性客观' },
                  { value: 'professional', label: '专业严谨' },
                ]"
                @update:model-value="onWarmthChange"
              />
              <div class="prompt-preview-box">
                <div class="prompt-preview-head">
                  <span class="faint small">当前内置提示词</span>
                  <span class="badge">自动注入</span>
                </div>
                <p class="prompt-preview-text">{{ activeWarmthPreset.prompt }}</p>
              </div>
            </div>

            <div class="field">
              <label class="field-label">说话风格 / 性格（Persona）</label>
              <input v-model="form.tone" class="input" placeholder="例如：干练直接、先给结论再给理由" />
              <span class="faint small">已随亲和度自动填充，你也可以继续自由修改</span>
            </div>

            <div class="field">
              <label class="field-label">补充系统提示词（可选）</label>
              <textarea v-model="form.systemPrompt" class="input" rows="3" placeholder="追加在上方内置提示词之后的长期风格约定…" />
            </div>

            <div class="group-footer">
              <button class="btn primary sm" type="button" @click="saveProfile">保存助理人设</button>
            </div>
          </div>
        </section>

        <!-- 2. 行为规矩（profile/rules） -->
        <section v-else-if="activeTab === 'rules'" class="ap-section">
          <header class="section-head">
            <h3>助理行为规矩</h3>
            <p class="muted small">长期生效的沟通与执行红线，每轮对话都会带上并跨设备同步</p>
          </header>

          <div class="card group-card">
            <div class="field">
              <label class="field-label">它要记住的规矩</label>
              <textarea
                v-model="rulesText"
                class="input"
                rows="6"
                placeholder="例如：&#10;- 回答先给结论，不要多余铺垫&#10;- 涉及删除文件、推代码必须先问我&#10;- 不要擅自替我安排日程"
              />
              <span class="faint small">保存在长期记忆 profile/rules 中，和「关于你」的个人画像互不干扰</span>
            </div>
            <div class="group-footer">
              <button class="btn primary sm" type="button" :disabled="savingRules" @click="saveRules">
                {{ savingRules ? '保存中…' : '保存规矩' }}
              </button>
            </div>
          </div>
        </section>

        <!-- 3. 语音与中控台 -->
        <section v-else-if="activeTab === 'voice'" class="ap-section">
          <header class="section-head">
            <h3>语音与中控台</h3>
            <p class="muted small">与中控台共享全部配置：唤醒词、降噪等级、播报音色与麦克风设备</p>
          </header>

          <div class="card group-card">
            <div class="setting-row">
              <div class="row-info">
                <strong>启用语音监听</strong>
                <div class="muted small">打开中控台后自动进入低功耗唤醒词待命</div>
              </div>
              <UiSwitch v-model="voice.enabled" />
            </div>
            <div class="setting-row">
              <div class="row-info">
                <strong>自动语音播报回复</strong>
                <div class="muted small">助理回复后自动通过语音朗读出来</div>
              </div>
              <UiSwitch v-model="voice.autoSpeak" />
            </div>
            <div class="setting-row">
              <div class="row-info">
                <strong>连续对话窗口</strong>
                <div class="muted small">说完一轮后保持聆听一段时间，无需重复喊唤醒词；说「退下吧 / 没事了 / 闭嘴」可随时退出</div>
              </div>
              <UiSwitch v-model="voice.continuous" />
            </div>
            <div class="setting-row">
              <div class="row-info">
                <strong>允许说话打断播报</strong>
                <div class="muted small">助理播报时开口说话即可立即打断并切换聆听</div>
              </div>
              <UiSwitch v-model="voice.bargeIn" />
            </div>
          </div>

          <div class="card group-card">
            <div class="group-title">唤醒与采集</div>
            <div class="form-grid">
              <div class="field">
                <label class="field-label">唤醒词</label>
                <input v-model="voice.wakeWord" class="input" placeholder="小坚果" />
              </div>
              <div class="field">
                <label class="field-label">唤醒应答语（留空则静默进入聆听）</label>
                <input v-model="voice.wakeReply" class="input" placeholder="在的" maxlength="40" />
              </div>
            </div>

            <div class="form-grid">
              <div class="field">
                <label class="field-label">环境降噪等级</label>
                <UiSelect
                  v-model="voice.noiseSuppression"
                  :options="[
                    { value: 'off', label: '关闭降噪（保留原始拾音）' },
                    { value: 'standard', label: '标准降噪（推荐 · 滤除风扇/环境底噪）' },
                    { value: 'high', label: '强力降噪（嘈杂环境 · 人声带通 + 自适应门限）' },
                  ]"
                />
              </div>
              <div class="field">
                <label class="field-label">麦克风输入设备</label>
                <UiSelect
                  v-model="voice.inputDevice"
                  :options="voiceDeviceOptions"
                />
              </div>
            </div>

            <div class="form-grid">
              <div class="field">
                <label class="field-label">语音合成引擎</label>
                <UiSelect
                  v-model="voice.ttsProvider"
                  :options="[
                    { value: 'edge', label: 'Edge 神经语音（推荐）' },
                    { value: 'system', label: '系统自带语音' },
                  ]"
                />
              </div>
              <div v-if="voice.ttsProvider === 'edge'" class="field" style="grid-column: 1 / -1;">
                <label class="field-label">播报音色（点击选中，点右侧按钮试听）</label>
                <VoicePickerList v-model="voice.edgeVoice" />
              </div>
            </div>

            <div class="group-footer">
              <button class="btn ghost sm" type="button" @click="testVoice">语音测试</button>
              <button class="btn primary sm" type="button" @click="saveVoice">保存语音设置</button>
            </div>
          </div>

          <div class="card group-card">
            <div class="group-title">实验性文本匹配测试</div>
            <p class="muted small" style="margin:0;">可选的文本匹配测试仅使用识别文字，无法核验说话人身份。</p>
            <div class="inline-input-row">
              <input
                v-if="!voiceprintEnabled"
                v-model="sample"
                class="input"
                :placeholder="sampleHint || '请输入至少 6 个字的识别文本'"
              />
              <button
                class="btn sm"
                type="button"
                @click="voiceprintEnabled ? disableVoiceprint() : enrollVoiceprint()"
              >
                {{ voiceprintEnabled ? '关闭文本匹配' : '录入测试文本' }}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { Bot, ScrollText, Mic } from 'lucide-vue-next';
import { store, refreshAll } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { desktop } from '../../../services/desktop.js';
import { toast } from '../../../composables/useToast.js';
import { useKeepScroll } from '../../../composables/useKeepScroll.js';
import VoicePickerList from '../../../components/VoicePickerList.vue';
import UiSelect from '../../../components/ui/UiSelect.vue';
import UiSwitch from '../../../components/ui/UiSwitch.vue';
import UiRadioGroup from '../../../components/ui/UiRadioGroup.vue';

const NAV_ITEMS = [
  { id: 'persona', label: '人设与称呼', icon: Bot },
  { id: 'rules', label: '行为规矩', icon: ScrollText },
  { id: 'voice', label: '语音与中控台', icon: Mic },
];

const activeTab = ref('persona');
const scrollRef = ref(null);
useKeepScroll(scrollRef);

const WARMTH_PRESETS = {
  warm: {
    label: '温暖亲切',
    tone: '温和、耐心，像熟悉的朋友一样说话',
    prompt: '像熟悉的朋友一样交流：先接住对方的情绪或意图，再给结论；自然、不客套，不用“作为 AI”“很高兴为您服务”这类客服腔；用户严肃时少开玩笑。好消息可以真心替对方高兴，坏消息先说实话再一起想办法。',
  },
  neutral: {
    label: '中性客观',
    tone: '简洁、直接，先给结论再给理由',
    prompt: '交流自然、礼貌，不客套；先回应对方，再给结论。',
  },
  professional: {
    label: '专业严谨',
    tone: '专业、严谨，给依据、边界和下一步',
    prompt: '交流专业、清楚、尊重对方；少用套话，不假装亲密。',
  },
};

const form = reactive({
  assistantName: '坚果助手',
  userName: '',
  tone: '',
  warmth: 'warm',
  systemPrompt: '',
});

const rulesText = ref('');
const savingRules = ref(false);

const voice = reactive({
  enabled: false,
  autoSpeak: true,
  continuous: true,
  bargeIn: true,
  wakeWord: '小坚果',
  wakeReply: '在的',
  ttsProvider: 'edge',
  edgeVoice: 'zh-CN-XiaoxiaoNeural',
  noiseSuppression: 'standard',
  inputDevice: '',
});

const voiceDevices = ref([]);
const voiceprintEnabled = ref(false);
const sample = ref('');
const sampleHint = ref('');

const warmthPresets = reactive({ ...WARMTH_PRESETS });

const activeWarmthPreset = computed(() => warmthPresets[form.warmth] || warmthPresets.neutral);

const voiceDeviceOptions = computed(() => [
  { value: '', label: '系统默认麦克风' },
  ...(voiceDevices.value || []).map((d) => {
    const name = typeof d === 'string' ? d : (d?.name || d?.label || d?.id || '');
    return { value: name, label: name };
  }).filter((o) => o.value),
]);

function onWarmthChange(nextWarmth) {
  form.warmth = nextWarmth;
  const preset = warmthPresets[nextWarmth];
  if (preset?.tone) form.tone = preset.tone;
}

async function loadData() {
  const [h, prof, v, vd, vp] = await Promise.all([
    api('/api/harness').catch(() => null),
    api('/api/memory?prefix=profile%2F&limit=50').catch(() => ({ items: [] })),
    api('/api/voice/status').catch(() => null),
    api('/api/voice/devices').catch(() => ({ devices: [] })),
    api('/api/voice/voiceprint').catch(() => null),
  ]);
  if (h) {
    if (h.warmthPresets && typeof h.warmthPresets === 'object') {
      Object.assign(warmthPresets, h.warmthPresets);
    }
    const harness = h.harness || h;
    form.assistantName = harness?.profile?.name || '坚果助手';
    form.userName = h.identity?.userName || '';
    form.tone = harness?.persona?.tone || '';
    form.warmth = harness?.persona?.warmth || 'warm';
    form.systemPrompt = harness?.persona?.systemPrompt || '';
  }
  const items = prof?.items || prof?.facts || [];
  const rulesEntry = items.find((item) => item.key === 'profile/rules');
  const rawRules = rulesEntry?.value;
  rulesText.value = typeof rawRules === 'string' ? rawRules : (rawRules?.text || '');

  if (v) {
    Object.assign(store.voice, v);
    voice.enabled = Boolean(v.enabled);
    voice.autoSpeak = v.autoSpeak !== false;
    voice.continuous = v.continuous !== false;
    voice.bargeIn = v.bargeIn !== false;
    voice.wakeWord = v.wakeWord || '小坚果';
    voice.wakeReply = v.wakeReply ?? '在的';
    voice.ttsProvider = v.ttsProvider === 'system' ? 'system' : 'edge';
    voice.edgeVoice = v.edgeVoice || 'zh-CN-XiaoxiaoNeural';
    voice.noiseSuppression = v.noiseSuppression || 'standard';
    voice.inputDevice = v.inputDeviceSetting || '';
  }
  voiceDevices.value = vd?.devices || [];
  voiceprintEnabled.value = Boolean(vp?.enabled);
  sampleHint.value = vp?.sampleText || '';
}

async function saveProfile() {
  const name = form.assistantName.trim();
  if (!name) {
    toast('助理名称不能为空', true);
    return;
  }
  try {
    const res = await api('/api/harness', {
      method: 'PUT',
      body: {
        name,
        identity: { userName: form.userName.trim() },
        persona: {
          name,
          tone: form.tone.trim(),
          warmth: form.warmth,
          systemPrompt: form.systemPrompt.trim(),
        },
      },
    });
    if (res?.harness) store.harness = res.harness;
    if (res?.identity) store.identity = res.identity;
    if (typeof document !== 'undefined') document.title = name;
    await refreshAll();
    toast('助理人设已保存');
  } catch (err) {
    toast(err.message, true);
  }
}

async function saveRules() {
  savingRules.value = true;
  try {
    await api('/api/memory', {
      method: 'POST',
      body: { key: 'profile/rules', value: rulesText.value.trim(), tags: ['rules'] },
    });
    toast('行为规矩已保存，以后每轮都会遵守');
  } catch (err) {
    toast(err.message, true);
  } finally {
    savingRules.value = false;
  }
}

async function saveVoice() {
  try {
    await api('/api/voice/config', {
      method: 'PUT',
      body: {
        enabled: voice.enabled,
        chatEnabled: true,
        directChat: false,
        autoSpeak: voice.autoSpeak,
        continuous: voice.continuous,
        bargeIn: voice.bargeIn,
        wakeWord: voice.wakeWord.trim() || '小坚果',
        wakeReply: voice.wakeReply.trim(),
        ttsProvider: voice.ttsProvider,
        edgeVoice: voice.edgeVoice,
        noiseSuppression: voice.noiseSuppression,
        inputDevice: voice.inputDevice,
      },
    });
    const next = await api('/api/voice/status').catch(() => null);
    if (next) Object.assign(store.voice, next);
    toast('语音设置已保存并同步至中控台');
  } catch (err) {
    toast(err.message, true);
  }
}

async function testVoice() {
  try {
    if (!store.voice.sttCommand) {
      if (desktop?.openConsole) await desktop.openConsole();
      else window.open('/command-deck.html', '_blank');
      toast('在中控台开启语音，说出唤醒词和问题即可测试');
      return;
    }
    const result = await api('/api/voice/test', { method: 'POST', body: {} });
    toast(result.ok ? '识别器测试通过' : result.reason || '未识别到语音', !result.ok);
  } catch (err) {
    toast(err.message, true);
  }
}

async function enrollVoiceprint() {
  try {
    const res = await api('/api/voice/voiceprint/enroll', { method: 'POST', body: { sample: sample.value.trim() } });
    if (res.enabled) {
      voiceprintEnabled.value = true;
      sample.value = '';
      toast('已开启实验性文本匹配');
    }
  } catch (err) {
    toast(err.message, true);
  }
}

async function disableVoiceprint() {
  try {
    await api('/api/voice/voiceprint/disable', { method: 'POST', body: {} });
    voiceprintEnabled.value = false;
    toast('已关闭实验性文本匹配');
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => void loadData());
</script>

<style scoped>
.assistant-profile-shell {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  background: var(--bg-app);
}
.ap-nav {
  width: 210px;
  flex: none;
  border-right: 1px solid var(--border-soft);
  padding: 22px 14px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  background: var(--bg-sidebar);
}
.ap-nav-head h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}
.ap-nav-head p {
  margin: 4px 0 0;
}
.nav-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 36px;
  padding: 0 11px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 13.5px;
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
  transition: background 0.14s ease, color 0.14s ease;
}
.nav-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.nav-item.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
}
.ap-content {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 26px clamp(16px, 3vw, 36px) 48px;
}
.ap-container {
  max-width: 720px;
  margin: 0 auto;
}
.ap-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.section-head h3 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.section-head p {
  margin: 4px 0 0;
}
.group-card {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.group-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-secondary);
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.field-label {
  font-size: 12.5px;
  color: var(--text-secondary);
  font-weight: 500;
}
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 4px 0;
}
.setting-row + .setting-row {
  border-top: 1px solid var(--border-soft);
  padding-top: 14px;
}
.row-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.row-info strong {
  font-size: 13.5px;
  font-weight: 500;
}
.group-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--border-soft);
}
.inline-input-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.prompt-preview-box {
  margin-top: 6px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  border: 1px dashed var(--border);
  background: var(--bg-soft, rgba(128, 128, 128, 0.05));
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.prompt-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.prompt-preview-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text-secondary);
}
@media (max-width: 780px) {
  .assistant-profile-shell {
    flex-direction: column;
  }
  .ap-nav {
    width: 100%;
    border-right: none;
    border-bottom: 1px solid var(--border-soft);
    padding: 14px 16px;
  }
  .nav-list {
    flex-direction: row;
    overflow-x: auto;
  }
  .form-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
