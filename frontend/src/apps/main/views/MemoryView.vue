<template>
  <div ref="scrollRef" class="page-view">
    <header class="page-head">
      <div>
        <h2>记忆管理</h2>
        <p class="muted small">个人偏好、事实、今日动态与情景记忆，通过 OpLog 在所有设备间自动同步</p>
      </div>
      <div class="page-actions">
        <button class="btn ghost sm" type="button" @click="changeDay('undo')">撤销今天记住的 ({{ todayItems.length }})</button>
        <button class="btn ghost sm" type="button" @click="changeDay('restore')">恢复今天撤销的记忆</button>
        <button class="btn ghost sm" type="button" @click="tidyMemory">整理记忆</button>
        <button class="btn ghost sm" type="button" @click="loadMemory">
          <RefreshCw :size="14" /> 刷新
        </button>
      </div>
    </header>

    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: tab === 'you' }" @click="switchTab('you')">
        关于你 ({{ knownProfileCount }}/{{ totalProfileCount }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'facts' }" @click="switchTab('facts')">
        长期记忆 ({{ items.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'today' }" @click="switchTab('today')">
        今日记忆 ({{ todayItems.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'episodes' }" @click="switchTab('episodes')">
        情景记忆 ({{ episodes.length }})
      </button>
    </div>

    <!-- Tab 0：关于你（标准化个人画像卡片，对话中自动维护） -->
    <div v-if="tab === 'you'" class="you-section">
      <div class="you-banner card">
        <div>
          <strong>助理对你的基础了解</strong>
          <div class="muted small" style="margin-top:2px;">
            {{ missingProfileCount ? `还有 ${missingProfileCount} 项待了解` : '已经很了解你了' }} ·
            随着日常对话推进，助理会自动提取并持续更新这些画像，也可以随时手动补充或修改。
          </div>
        </div>
      </div>

      <div class="profile-grid">
        <div
          v-for="field in profileCards"
          :key="field.key"
          class="card profile-card"
          :class="{ known: Boolean(field.value) }"
        >
          <div class="profile-top">
            <span class="profile-label">{{ field.label }}</span>
            <span v-if="field.value" class="badge success">已了解</span>
            <span v-else class="badge">待了解</span>
          </div>
          <div class="profile-value" :class="{ empty: !field.value }">
            {{ field.value || '还不知道' }}
          </div>
          <div class="profile-foot">
            <button class="btn ghost sm" type="button" @click="openProfileEdit(field)">
              {{ field.value ? '修改' : '补充' }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="tab === 'facts'" class="mem-toolbar">
      <div class="mem-box card">
        <input v-model="query" class="input" placeholder="搜索记忆…" @keyup.enter="loadMemory" />
        <button class="btn sm" type="button" @click="loadMemory">搜索</button>
      </div>
      <div class="mem-box card">
        <input v-model="newFact" class="input" placeholder="手动记住一条，例如：我习惯先看结论" @keyup.enter="remember" />
        <button class="btn primary sm" type="button" :disabled="!newFact.trim()" @click="remember">记住</button>
      </div>
    </div>

    <div v-if="loading && tab !== 'you'" class="muted small" style="padding:24px;text-align:center;">读取中…</div>

    <div v-else-if="tab === 'facts'" class="mem-grid">
      <div v-if="!items.length" class="card empty-card muted">暂无匹配的记忆条目</div>
      <div v-for="(item, idx) in items" :key="item.key || item.id || idx" class="card mem-card">
        <div class="mem-text">{{ memoryText(item) }}</div>
        <span v-if="item.value?.validTo" class="badge">已归档</span>
        <div class="mem-meta">
          <span class="badge">{{ item.key === 'identity/profile' ? '个人资料' : item.kind || item.category || '记忆' }}</span>
          <span class="faint small">{{ fmtTime(item.updatedAt || item.createdAt) }}</span>
          <button
            v-if="item.key && item.key !== 'identity/profile'"
            type="button"
            class="btn ghost xs danger-text"
            @click="deleteItem(item)"
          >
            删除
          </button>
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'today'" class="mem-grid">
      <div v-if="!todayItems.length" class="card empty-card muted">今天还没有新增记忆</div>
      <div v-for="(item, idx) in todayItems" :key="idx" class="card mem-card">
        <div class="mem-text">{{ memoryText(item) }}</div>
        <div class="mem-meta">
          <span class="badge accent">今日</span>
          <span class="faint small">{{ fmtTime(item.at || item.updatedAt || item.createdAt) }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'episodes'" class="mem-grid">
      <div v-if="!episodes.length" class="card empty-card muted">暂无情景记忆</div>
      <div v-for="(ep, idx) in episodes" :key="ep.id || idx" class="card mem-card">
        <div class="mem-text">{{ ep.summary || ep.text || ep.title || JSON.stringify(ep) }}</div>
        <div class="mem-meta">
          <span class="badge">{{ ep.kind || '情景' }}</span>
          <span class="faint small">{{ fmtTime(ep.at || ep.createdAt) }}</span>
        </div>
      </div>
    </div>

    <!-- 编辑个人画像弹窗 -->
    <Teleport to="body">
      <div v-if="profileEdit.open" class="mem-modal-backdrop" @click.self="profileEdit.open = false">
        <div class="mem-modal card">
          <div class="mem-modal-head">
            <h3>{{ profileEdit.value ? '修改' : '补充' }}「{{ profileEdit.label }}」</h3>
            <button class="btn ghost sm" type="button" @click="profileEdit.open = false">关闭</button>
          </div>
          <textarea
            v-model="profileEdit.draft"
            class="input"
            rows="3"
            :placeholder="profileEdit.placeholder"
            @keydown.ctrl.enter="saveProfileField"
          />
          <div class="mem-modal-foot">
            <button class="btn ghost sm" type="button" @click="profileEdit.open = false">取消</button>
            <button class="btn primary sm" type="button" :disabled="profileEdit.saving" @click="saveProfileField">
              {{ profileEdit.saving ? '保存中…' : '保存' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import { api } from '../../../services/api.js';
import { store, refreshAll } from '../../../composables/useAppStore.js';
import { toast } from '../../../composables/useToast.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import { fmtTime } from '../../../utils/format.js';
import { useKeepScroll } from '../../../composables/useKeepScroll.js';

const PROFILE_SCHEMA = [
  { key: '__userName', label: '称呼', placeholder: '例如：小明 / 老板 / 你的名字' },
  { key: 'gender', label: '性别', placeholder: '例如：男 / 女' },
  { key: 'work', label: '工作', placeholder: '例如：全栈开发工程师 / 独立开发者' },
  { key: 'city', label: '城市', placeholder: '例如：上海 / 北京 / 深圳' },
  { key: 'habits', label: '习惯', placeholder: '例如：习惯先看结论、喜欢用深色主题' },
  { key: 'preferences', label: '偏好', placeholder: '例如：偏好简洁直接的回复，代码用 Vue 3' },
  { key: 'routines', label: '作息', placeholder: '例如：早上 9 点开工，晚上 11 点后不打扰' },
  { key: 'interests', label: '兴趣', placeholder: '例如：AI Agent、效率工具、科技产品' },
  { key: 'hobbies', label: '爱好', placeholder: '例如：摄影、跑步、游戏' },
  { key: 'goals', label: '目标', placeholder: '例如：打造全自动个人助理工作台' },
  { key: 'important_people', label: '重要的人', placeholder: '例如：家人、合作伙伴等' },
];

const tab = ref('you');
const scrollRef = ref(null);
useKeepScroll(scrollRef);
const userNameVal = ref('');
const profileMap = reactive({});
const profileEdit = reactive({
  open: false,
  key: '',
  label: '',
  placeholder: '',
  value: '',
  draft: '',
  saving: false,
});

const profileCards = computed(() =>
  PROFILE_SCHEMA.map((f) => ({
    ...f,
    value: f.key === '__userName' ? userNameVal.value : (profileMap[f.key] || ''),
  }))
);
const totalProfileCount = computed(() => PROFILE_SCHEMA.length);
const knownProfileCount = computed(() => profileCards.value.filter((c) => Boolean(c.value)).length);
const missingProfileCount = computed(() => totalProfileCount.value - knownProfileCount.value);

function openProfileEdit(field) {
  profileEdit.key = field.key;
  profileEdit.label = field.label;
  profileEdit.placeholder = field.placeholder;
  profileEdit.value = field.value;
  profileEdit.draft = field.value;
  profileEdit.open = true;
}

async function saveProfileField() {
  profileEdit.saving = true;
  const val = profileEdit.draft.trim();
  try {
    if (profileEdit.key === '__userName') {
      await api('/api/harness', {
        method: 'PUT',
        body: { identity: { userName: val } },
      });
      userNameVal.value = val;
      await refreshAll();
    } else if (!val) {
      await api(`/api/memory?key=${encodeURIComponent(`profile/${profileEdit.key}`)}`, { method: 'DELETE' });
      delete profileMap[profileEdit.key];
    } else {
      await api('/api/memory', {
        method: 'POST',
        body: { key: `profile/${profileEdit.key}`, value: val, tags: ['profile'] },
      });
      profileMap[profileEdit.key] = val;
    }
    profileEdit.open = false;
    toast('已更新个人画像');
    await loadMemory();
  } catch (err) {
    toast(err.message || '保存失败', true);
  } finally {
    profileEdit.saving = false;
  }
}
function memoryText(item) {
  let value = item.value ?? item;
  const profile = item.key === 'identity/profile' || item.key?.startsWith('profile/');
  if (profile && typeof value === 'string' && value.trim().startsWith('{')) {
    try { value = JSON.parse(value); } catch { /* 旧记录可能是纯文本 */ }
  }
  if (profile && typeof value === 'object' && value) {
    const parts = [value.userName, value.name, value.timezone, value.locale].filter(Boolean);
    if (parts.length) return parts.join(' · ');
  }
  return typeof value === 'string' ? value : value.text || value.content || value.fact || value.summary || JSON.stringify(value);
}
const query = ref('');
const newFact = ref('');
const items = ref([]);
const todayItems = ref([]);
const episodes = ref([]);
const loading = ref(false);

function switchTab(next) {
  tab.value = next;
  void loadMemory();
}

async function loadMemory() {
  loading.value = true;
  try {
    const q = query.value.trim();
    const [fRes, pRes, hRes, tRes, eRes] = await Promise.all([
      api(`/api/memory${q ? `?q=${encodeURIComponent(q)}` : ''}`),
      api('/api/memory?prefix=profile%2F&limit=50').catch(() => ({ items: [] })),
      api('/api/harness').catch(() => null),
      api('/api/memory/today'),
      api('/api/memory/episodes'),
    ]);
    items.value = fRes.facts || fRes.items || fRes.memories || [];
    todayItems.value = tRes.entries || tRes.items || tRes.facts || [];
    episodes.value = eRes.episodes || eRes.items || [];

    userNameVal.value = hRes?.identity?.userName || store.identity?.userName || '';
    for (const k of Object.keys(profileMap)) delete profileMap[k];
    for (const entry of (pRes?.items || pRes?.facts || [])) {
      const k = String(entry?.key || '').replace(/^profile\//, '');
      if (!k || k === 'rules') continue;
      const v = entry?.value;
      const text = typeof v === 'string' ? v : (v?.text || v?.content || '');
      if (text) profileMap[k] = String(text);
    }
  } catch (err) {
    toast(err.message, true);
  } finally {
    loading.value = false;
  }
}

async function remember() {
  const text = newFact.value.trim();
  if (!text) return;
  try {
    await api('/api/memory/remember', { method: 'POST', body: { text } });
    newFact.value = '';
    toast('已写入长期记忆');
    await loadMemory();
  } catch (err) {
    toast(err.message, true);
  }
}

async function deleteItem(item) {
  if (!await confirmDialog('确定删除这条记忆？此操作会同步至其他设备。', { danger: true, confirmText: '删除' })) return;
  try {
    await api(`/api/memory?key=${encodeURIComponent(item.key)}`, { method: 'DELETE' });
    toast('已删除记忆');
    await loadMemory();
  } catch (err) {
    toast(err.message, true);
  }
}

async function changeDay(action) {
  try {
    const undo = action === 'undo';
    const data = await api('/api/memory/today');
    if (undo && !data.items.length) return toast('今天没有可撤销的记忆');
    if (!await confirmDialog(undo ? '将撤销 ' + data.day + ' 记住的全部 ' + data.items.length + ' 条记忆，确定继续？'
      : '恢复 ' + data.day + ' 撤销的所有记忆？', { danger: undo })) return;
    const result = await api('/api/memory/' + action, { method: 'POST', body: { day: data.day } });
    toast(result.message);
    await loadMemory();
  } catch (err) {
    toast(err.message, true);
  }
}

async function tidyMemory() {
  if (!await confirmDialog('整理会归档过期或重复的记忆，确定继续？')) return;
  try {
    await api('/api/memory/tidy', { method: 'POST', body: {} });
    toast('记忆已整理');
    await loadMemory();
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => void loadMemory());
</script>

<style scoped>
.page-view { flex: 1; overflow-y: auto; padding: 22px 28px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.page-actions { display: flex; gap: 8px; }
.tabs { display: flex; gap: 6px; border-bottom: 1px solid var(--border-soft); padding-bottom: 10px; margin-bottom: 16px; }
.tab-btn { padding: 6px 13px; border-radius: var(--radius-sm); font-size: 13px; color: var(--text-secondary); }
.tab-btn.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.mem-toolbar { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; margin-bottom: 16px; }
.mem-box { padding: 10px; display: flex; gap: 8px; }
.mem-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 10px; }
.mem-card { padding: 13px 15px; display: flex; flex-direction: column; gap: 8px; }
.mem-text { font-size: 13.5px; line-height: 1.55; }
.mem-meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: auto; }
.danger-text { color: #ef4444; }
.empty-card { grid-column: 1 / -1; padding: 40px; text-align: center; }
.you-section { display: flex; flex-direction: column; gap: 14px; }
.you-banner { padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.profile-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
.profile-card { padding: 13px 14px; display: flex; flex-direction: column; gap: 8px; }
.profile-card.known { border-color: var(--border-strong); }
.profile-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.profile-label { font-size: 13px; font-weight: 600; color: var(--text-primary); }
.profile-value { font-size: 13px; line-height: 1.5; color: var(--text-secondary); word-break: break-word; min-height: 22px; }
.profile-value.empty { color: var(--text-muted); font-style: italic; }
.profile-foot { display: flex; justify-content: flex-end; margin-top: auto; }
.mem-modal-backdrop { position: fixed; inset: 0; z-index: 3500; background: rgba(9, 13, 22, 0.52); backdrop-filter: blur(4px); display: grid; place-items: center; padding: 16px; }
.mem-modal { width: 100%; max-width: 440px; padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; }
.mem-modal-head { display: flex; align-items: center; justify-content: space-between; }
.mem-modal-head h3 { margin: 0; font-size: 15.5px; }
.mem-modal-foot { display: flex; justify-content: flex-end; gap: 8px; }
</style>
