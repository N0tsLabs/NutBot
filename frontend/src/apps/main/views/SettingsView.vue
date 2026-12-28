<template>
  <div class="settings-shell">
    <!-- 左侧分类导航 -->
    <aside class="settings-nav">
      <div class="settings-nav-head">
        <h2>系统设置</h2>
        <p class="muted small">外观、助理、语音与系统维护</p>
      </div>
      <nav class="nav-list">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="nav-item"
          :class="{ active: activeTab === tab.id }"
          @click="activeTab = tab.id"
        >
          <component :is="tab.icon" :size="16" />
          <span>{{ tab.label }}</span>
        </button>
      </nav>
    </aside>

    <!-- 右侧单栏精排内容区 -->
    <main class="settings-body">
      <div class="settings-container">
        <!-- 1. 常规与外观 -->
        <section v-if="activeTab === 'general'" class="settings-section">
          <header class="section-head">
            <h3>常规与外观</h3>
            <p class="muted small">切换工作台视觉风格与桌面端启动行为</p>
          </header>

          <div class="card group-card">
            <div class="group-title">工作台主题</div>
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
          </div>

          <div v-if="desktop?.setAutoLaunch || desktop?.checkUpdate" class="card group-card">
            <div class="group-title">桌面应用</div>
            <div v-if="desktop?.setAutoLaunch" class="setting-row">
              <div class="row-info">
                <strong>开机自动启动</strong>
                <div class="muted small">登录系统后自动在后台启动并常驻托盘</div>
              </div>
              <UiSwitch :model-value="autoLaunch" @update:model-value="toggleLaunch" />
            </div>
            <div v-if="desktop?.checkUpdate" class="setting-row">
              <div class="row-info">
                <strong>软件版本更新</strong>
                <div class="muted small">{{ update?.message || '检查是否有新的桌面端版本可用' }}</div>
              </div>
              <div class="row-actions">
                <button class="btn sm" type="button" @click="handleUpdate('checkUpdate')">检查更新</button>
                <button v-if="update?.status === 'available'" class="btn primary sm" type="button" @click="handleUpdate('downloadUpdate')">下载更新</button>
                <button v-if="update?.status === 'downloaded'" class="btn primary sm" type="button" @click="handleUpdate('installUpdate')">安装更新</button>
              </div>
            </div>
          </div>
        </section>

        <!-- 2. 助理与人设 -->
        <section v-else-if="activeTab === 'assistant'" class="settings-section">
          <header class="section-head">
            <h3>助理与人设</h3>
            <p class="muted small">定制助理的称呼、语气性格与长期行为约定</p>
          </header>

          <div class="card group-card">
            <div class="form-grid">
              <div class="field">
                <label class="field-label">助理名称</label>
                <input v-model="form.assistantName" class="input" placeholder="例如：小克助手 / 坚果助手" />
                <span class="faint small">保存后同步更新窗口标题、托盘提示与侧边栏</span>
              </div>
              <div class="field">
                <label class="field-label">如何称呼你</label>
                <input v-model="form.userName" class="input" placeholder="例如：主人 / 你的名字" />
              </div>
            </div>

            <div class="field">
              <label class="field-label">说话风格 / 性格（Persona）</label>
              <input v-model="form.tone" class="input" placeholder="例如：干练直接、先给结论再给理由" />
            </div>

            <div class="field">
              <label class="field-label">亲和度</label>
              <UiRadioGroup
                v-model="form.warmth"
                :options="[
                  { value: 'warm', label: '温暖亲切' },
                  { value: 'neutral', label: '中性客观' },
                  { value: 'professional', label: '专业严谨' },
                ]"
              />
            </div>

            <div class="field">
              <label class="field-label">补充系统提示词（可选）</label>
              <textarea v-model="form.systemPrompt" class="input" rows="3" placeholder="给助理的长期行为约定…" />
            </div>

            <div class="group-footer">
              <button class="btn primary sm" type="button" @click="saveProfile">保存助理信息</button>
            </div>
          </div>
        </section>

        <!-- 3. 语音与中控台（与中控台设置完全同步） -->
        <section v-else-if="activeTab === 'voice'" class="settings-section">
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
              <div v-if="voice.ttsProvider === 'edge'" class="field">
                <label class="field-label">播报音色</label>
                <UiSelect
                  v-model="voice.edgeVoice"
                  :options="[
                    { value: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 温暖女声' },
                    { value: 'zh-CN-XiaoyiNeural', label: '晓伊 · 活泼女声' },
                    { value: 'zh-CN-YunxiNeural', label: '云希 · 阳光男声' },
                    { value: 'zh-CN-YunyangNeural', label: '云扬 · 专业男声' },
                  ]"
                />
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

        <!-- 4. 工作区与权限 -->
        <section v-else-if="activeTab === 'workspace'" class="settings-section">
          <header class="section-head">
            <h3>工作区与执行权限</h3>
            <p class="muted small">配置默认文件根目录、自动批准策略与文件变更历史</p>
          </header>

          <div class="card group-card">
            <div class="field">
              <label class="field-label">默认工作区根目录</label>
              <div class="inline-input-row">
                <input v-model="cfg.workspace" class="input mono" placeholder="默认使用软件 work/ 目录" />
                <button v-if="desktop?.selectFolder" class="btn sm" type="button" @click="selectFolder">选择文件夹</button>
              </div>
            </div>

            <div class="setting-row">
              <div class="row-info">
                <strong>后台任务自动批准（完全权限）</strong>
                <div class="muted small">开启后后台任务执行工具时不再弹出人工审批</div>
              </div>
              <UiSwitch v-model="cfg.autoApprove" />
            </div>

            <div v-if="permissions" class="perm-summary small muted">
              <span>工作区外写入：<strong>{{ permissions.outsideWorkspace }}</strong></span>
              <span>跨设备操作：<strong>{{ permissions.crossDevice }}</strong></span>
            </div>

            <div class="group-footer">
              <button class="btn ghost sm" type="button" @click="loadHistory">查看文件历史</button>
              <button class="btn primary sm" type="button" @click="saveConfig">保存工作区设置</button>
            </div>
          </div>
        </section>

        <!-- 5. 备份与诊断 -->
        <section v-else-if="activeTab === 'backup'" class="settings-section">
          <header class="section-head">
            <h3>备份、安全与诊断</h3>
            <p class="muted small">
              所有记忆与配置均保存在本地数据目录
              <span v-if="usageSummary"> · 累计用量：{{ usageSummary }}</span>
            </p>
          </header>

          <div class="card group-card">
            <div class="setting-row">
              <div class="row-info">
                <strong>开启自动定时备份</strong>
                <div class="muted small">定期在本地生成配置与记忆快照</div>
              </div>
              <UiSwitch v-model="backupCfg.autoBackup" @change="saveBackupSettings" />
            </div>

            <div class="form-grid">
              <div class="field">
                <label class="field-label">备份间隔（小时）</label>
                <input v-model.number="backupCfg.intervalHours" class="input" type="number" min="1" max="720" />
              </div>
              <div class="field">
                <label class="field-label">最多保留份数</label>
                <input v-model.number="backupCfg.maxBackups" class="input" type="number" min="1" max="50" />
              </div>
            </div>

            <div class="group-footer">
              <button class="btn sm" type="button" @click="exportBackup">立即导出备份</button>
              <button class="btn primary sm" type="button" @click="saveBackupSettings">保存备份计划</button>
            </div>

            <div v-if="backups.length" class="backup-list">
              <div class="small muted">历史备份（{{ backups.length }}）</div>
              <div v-for="item in backups" :key="item.path" class="backup-item">
                <span class="mono small backup-path">{{ item.path }}</span>
                <button class="btn ghost sm" type="button" @click="restoreBackup(item)">恢复</button>
              </div>
            </div>
          </div>

          <div class="card group-card">
            <div class="group-title">系统诊断与安全</div>
            <div class="action-bar">
              <button class="btn sm" type="button" @click="runDiagnose">运行健康诊断</button>
              <button class="btn ghost sm" type="button" @click="rotateClusterKey">轮换共享密钥</button>
              <button class="btn ghost sm" type="button" @click="openAuditModal">查看审计日志</button>
              <button class="btn ghost sm danger-text" type="button" @click="logout">退出登录</button>
            </div>

            <div v-if="checks.length" class="check-list">
              <div v-for="check in checks" :key="check.name" class="check-row small">
                <span class="badge" :class="check.warn ? 'warning' : check.ok ? 'accent' : 'danger'">
                  {{ check.warn ? '提醒' : check.ok ? '正常' : '异常' }}
                </span>
                <strong>{{ check.name }}</strong>
                <span class="muted">{{ check.detail }}</span>
              </div>
            </div>

            <details v-if="logs.length" class="log-box">
              <summary class="small muted">最近日志（{{ logs.length }} 行）</summary>
              <pre class="log-preview">{{ logs.join('\n') }}</pre>
            </details>
          </div>
        </section>
      </div>
    </main>

    <SlideDrawer v-model="historyOpen" title="文件历史">
      <p v-if="!records.length" class="muted small">暂无文件变更记录</p>
      <div class="history-list">
        <button
          v-for="item in records"
          :key="item.id"
          class="btn ghost sm history-item"
          type="button"
          @click="inspectFile(item)"
        >
          {{ item.path }} · {{ new Date(item.at).toLocaleString() }}
        </button>
      </div>
      <div v-if="selectedFile" class="file-diff-box">
        <h4>{{ selectedFile.path }}</h4>
        <pre class="log-preview">{{ selectedFile.diff }}</pre>
        <button class="btn sm" type="button" @click="restoreFile">恢复到改动前</button>
      </div>
    </SlideDrawer>

    <div v-if="auditOpen" class="modal-backdrop" @click.self="auditOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>最近操作审计日志 ({{ auditRows.length }})</h3>
          <button class="btn ghost sm" type="button" @click="auditOpen = false">关闭</button>
        </div>
        <div class="audit-list">
          <div v-for="(row, idx) in auditRows" :key="idx" class="audit-row small mono">
            <span>{{ row.at || '' }}</span>
            <strong>{{ row.action }}</strong>
            <span class="muted">{{ row.target || '' }}</span>
          </div>
          <div v-if="!auditRows.length" class="muted small">暂无审计记录</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { Palette, Bot, Mic, FolderCog, ShieldCheck } from 'lucide-vue-next';
import { useTheme } from '../../../composables/useTheme.js';
import { store, refreshAll } from '../../../composables/useAppStore.js';
import { desktop } from '../../../services/desktop.js';
import SlideDrawer from '../../../components/SlideDrawer.vue';
import { api, setToken } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import UiSelect from '../../../components/ui/UiSelect.vue';
import UiSwitch from '../../../components/ui/UiSwitch.vue';
import UiRadioGroup from '../../../components/ui/UiRadioGroup.vue';

const tabs = [
  { id: 'general', label: '常规与外观', icon: Palette },
  { id: 'assistant', label: '助理与人设', icon: Bot },
  { id: 'voice', label: '语音与中控台', icon: Mic },
  { id: 'workspace', label: '工作区与权限', icon: FolderCog },
  { id: 'backup', label: '备份与诊断', icon: ShieldCheck },
];
const activeTab = ref('general');

const { theme, themes, setTheme } = useTheme();
const voiceDevices = ref([]);
const voiceDeviceOptions = computed(() => [
  { value: '', label: '系统默认麦克风' },
  ...voiceDevices.value
    .map((dev) => {
      const name = typeof dev === 'string' ? dev : (dev?.name || dev?.label || dev?.alt || '');
      return { value: name, label: name };
    })
    .filter((opt) => opt.value),
]);

const voiceprintEnabled = ref(false);
const backupCfg = reactive({ autoBackup: false, intervalHours: 24, maxBackups: 5 });
const backups = ref([]);
const checks = ref([]);
const sample = ref('');
const sampleHint = ref('');
const logs = ref([]);
const records = ref([]);
const selectedFile = ref(null);
const historyOpen = ref(false);
const permissions = ref(null);
const autoLaunch = ref(false);
const update = ref({});
const usageSummary = ref('');
const auditOpen = ref(false);
const auditRows = ref([]);

const form = reactive({
  assistantName: '坚果助手',
  userName: '',
  tone: '',
  warmth: 'warm',
  systemPrompt: '',
});
const cfg = reactive({
  workspace: '',
  autoApprove: false,
});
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

async function loadHistory() {
  try {
    records.value = (await api('/api/history')).items;
    selectedFile.value = null;
    historyOpen.value = true;
  } catch (err) { toast(err.message, true); }
}
async function inspectFile(item) {
  try {
    const res = await api('/api/history/' + encodeURIComponent(item.id));
    selectedFile.value = { ...item, diff: res.diff };
  } catch (err) { toast(err.message, true); }
}
async function restoreFile() {
  const item = selectedFile.value;
  if (!item || !await confirmDialog('确定将 ' + item.path + ' 还原到这次改动之前？', { danger: true, confirmText: '还原' })) return;
  try {
    await api('/api/history/' + encodeURIComponent(item.id) + '/restore', { method: 'POST', body: {} });
    toast('文件已恢复');
    await loadHistory();
  } catch (err) { toast(err.message, true); }
}
async function restoreBackup(item) {
  if (!await confirmDialog('将用 ' + item.path + ' 覆盖当前数据。未备份的更改将丢失，确定恢复？', { danger: true, confirmText: '恢复' })) return;
  try {
    await api('/api/backup/restore', { method: 'POST', body: { path: item.path } });
    toast('备份已恢复，请重启服务后使用');
  } catch (err) { toast(err.message, true); }
}
async function toggleLaunch() {
  try {
    const result = await desktop.setAutoLaunch(!autoLaunch.value);
    autoLaunch.value = Boolean(result?.enabled ?? result);
  } catch (err) { toast(err.message, true); }
}
async function handleUpdate(action) {
  if (action === 'installUpdate' && !await confirmDialog('确定退出应用并安装更新？')) return;
  try {
    await desktop[action]();
    update.value = await desktop.getUpdateStatus();
  } catch (err) { toast(err.message, true); }
}

async function loadSettings() {
  const [h, c, v, vd, vp, bk, us] = await Promise.all([
    api('/api/harness').catch(() => null),
    api('/api/config').catch(() => null),
    api('/api/voice/status').catch(() => null),
    api('/api/voice/devices').catch(() => ({ devices: [] })),
    api('/api/voice/voiceprint').catch(() => null),
    api('/api/backup/settings').catch(() => null),
    api('/api/usage').catch(() => null),
  ]);
  if (h) {
    const harness = h.harness || h;
    form.assistantName = harness?.profile?.name || '坚果助手';
    form.userName = h.identity?.userName || '';
    form.tone = harness?.persona?.tone || '';
    form.warmth = harness?.persona?.warmth || 'warm';
    form.systemPrompt = harness?.persona?.systemPrompt || '';
  }
  if (c) {
    cfg.workspace = c.workspace || '';
    cfg.autoApprove = Boolean(c.autoApprove);
  }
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
  if (bk?.settings) {
    backupCfg.autoBackup = bk.settings.enabled;
    backupCfg.intervalHours = bk.settings.intervalHours;
    backupCfg.maxBackups = bk.settings.maxBackups;
    backups.value = bk.backups || [];
  }
  permissions.value = (await api('/api/permissions').catch(() => null))?.summary;
  if (us) usageSummary.value = `${Number(us.input || 0) + Number(us.output || 0)} tokens`;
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
    toast('助理信息已保存');
  } catch (err) {
    toast(err.message, true);
  }
}

async function selectFolder() {
  try { cfg.workspace = await desktop.selectFolder() || cfg.workspace; }
  catch (err) { toast(err.message, true); }
}

async function saveConfig() {
  try {
    await api('/api/config', {
      method: 'PUT',
      body: {
        workspace: cfg.workspace.trim(),
        autoApprove: cfg.autoApprove,
      },
    });
    await refreshAll();
    toast('工作区设置已保存');
  } catch (err) {
    toast(err.message, true);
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
    if (sample.value.trim().length < 6) return toast('请先输入至少 6 个字的识别文本', true);
    await api('/api/voice/voiceprint/enroll', { method: 'POST', body: { text: sample.value.trim() } });
    voiceprintEnabled.value = true;
    toast('已录入测试文本');
  } catch (err) {
    toast(err.message, true);
  }
}

async function disableVoiceprint() {
  try {
    await api('/api/voice/voiceprint/disable', { method: 'POST', body: {} });
    voiceprintEnabled.value = false;
    toast('已关闭文本匹配');
  } catch (err) {
    toast(err.message, true);
  }
}

async function saveBackupSettings() {
  try {
    const res = await api('/api/backup/settings', { method: 'PUT', body: {
      enabled: backupCfg.autoBackup, intervalHours: backupCfg.intervalHours, maxBackups: backupCfg.maxBackups,
    } });
    backupCfg.autoBackup = res.settings.enabled;
    backupCfg.intervalHours = res.settings.intervalHours;
    backupCfg.maxBackups = res.settings.maxBackups;
    toast(backupCfg.autoBackup ? '备份计划已保存' : '已关闭自动备份');
  } catch (err) {
    toast(err.message, true);
  }
}

async function rotateClusterKey() {
  if (!await confirmDialog('共享密钥变更可能影响其他设备连接，确定轮换？', { danger: true, confirmText: '轮换' })) return;
  try {
    await api('/api/security/rotate', { method: 'POST', body: {} });
    toast('集群共享密钥已轮换');
  } catch (err) {
    toast(err.message, true);
  }
}

async function openAuditModal() {
  auditOpen.value = true;
  try {
    const res = await api('/api/audit?limit=40');
    auditRows.value = res.entries || res.items || res.audit || [];
  } catch {
    auditRows.value = [];
  }
}

async function exportBackup() {
  try {
    const res = await api('/api/backup', { method: 'POST', body: {} });
    backups.value = (await api('/api/backup/settings')).backups;
    toast(res.path ? `已导出至 ${res.path}` : '备份已导出');
  } catch (err) {
    toast(err.message, true);
  }
}

async function runDiagnose() {
  try {
    const res = await api('/api/diagnose');
    checks.value = res.checks || [];
    const count = checks.value.filter((c) => c.warn || !c.ok).length;
    toast(count ? '有 ' + count + ' 项需要关注，请查看检查结果' : '系统健康检查通过', !!count);
    logs.value = (await api('/api/diagnose/log?lines=80')).lines || [];
  } catch (err) {
    toast(err.message, true);
  }
}

function logout() {
  setToken('');
  location.reload();
}

onMounted(() => {
  void loadSettings();
  desktop?.getAutoLaunch?.().then((v) => { autoLaunch.value = Boolean(v?.enabled ?? v); }).catch(() => {});
  desktop?.getUpdateStatus?.().then((v) => { update.value = v; }).catch(() => {});
});
</script>

<style scoped>
.settings-shell {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  background: var(--bg-app);
}
.settings-nav {
  width: 224px;
  flex: none;
  padding: 24px 14px;
  border-right: 1px solid var(--border-soft);
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.settings-nav-head {
  padding: 0 10px;
}
.settings-nav-head h2 {
  margin: 0;
  font-size: 18px;
}
.settings-nav-head p {
  margin: 4px 0 0;
}
.nav-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 10px;
  font-size: 13.5px;
  color: var(--text-secondary);
  text-align: left;
  transition: background 0.16s ease, color 0.16s ease;
}
.nav-item:hover {
  background: var(--bg-muted);
  color: var(--text-primary);
}
.nav-item.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 500;
}
.settings-body {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 26px 32px 48px;
}
.settings-container {
  max-width: 740px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.settings-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.section-head h3 {
  margin: 0;
  font-size: 17px;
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
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border-soft);
}
.setting-row:last-child {
  padding-bottom: 0;
  border-bottom: none;
}
.row-info {
  flex: 1;
  min-width: 0;
}
.row-info strong {
  display: block;
  font-size: 13.5px;
  margin-bottom: 2px;
}
.row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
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
.inline-input-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.inline-input-row .input {
  flex: 1;
  min-width: 0;
}
.theme-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.theme-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 12px;
  text-align: left;
  transition: border-color 0.16s ease, background 0.16s ease;
}
.theme-card:hover {
  border-color: var(--accent-border);
}
.theme-card.active {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.theme-swatch {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  border: 1px solid var(--border);
  flex: none;
}
.theme-swatch.light { background: linear-gradient(135deg, #ffffff 50%, #e2e8f0 50%); }
.theme-swatch.dark { background: linear-gradient(135deg, #0f172a 50%, #1e293b 50%); }
.perm-summary {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--bg-muted);
}
.group-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 6px;
  border-top: 1px solid var(--border-soft);
}
.action-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.backup-list,
.check-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--border-soft);
}
.backup-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--bg-muted);
}
.backup-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.check-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.log-box summary {
  cursor: pointer;
}
.log-preview {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 42vh;
  overflow: auto;
  margin-top: 8px;
}
.history-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.history-item {
  justify-content: flex-start;
  text-align: left;
}
.file-diff-box {
  margin-top: 14px;
}
.danger-text {
  color: var(--danger, #ef4444);
}
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: grid;
  place-items: center;
  z-index: 60;
  padding: 16px;
}
.modal {
  width: 100%;
  max-width: 620px;
  max-height: 82vh;
  overflow-y: auto;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.modal-head h3 {
  margin: 0;
  font-size: 16px;
}
.audit-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.audit-row {
  display: flex;
  gap: 10px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--border-soft);
  flex-wrap: wrap;
}
@media (max-width: 780px) {
  .settings-shell {
    flex-direction: column;
  }
  .settings-nav {
    width: 100%;
    border-right: none;
    border-bottom: 1px solid var(--border-soft);
    padding: 14px 16px;
  }
  .nav-list {
    flex-direction: row;
    overflow-x: auto;
  }
  .form-grid,
  .theme-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
