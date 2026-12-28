<template>
  <div class="page-view">
    <header class="page-head">
      <div>
        <h2>模型、外部执行引擎与员工</h2>
        <p class="muted small">管理对话模型服务商、可调度的本机外部 Agent CLI（Codex / OpenCode / Claude Code 等）与固定员工</p>
      </div>
      <button class="btn ghost sm" type="button" @click="loadAll">
        <RefreshCw :size="14" /> 刷新
      </button>
    </header>

    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: tab === 'models' }" @click="tab = 'models'">
        对话模型 ({{ configuredProviders.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'workers' }" @click="tab = 'workers'">
        外部执行引擎 ({{ workers.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'team' }" @click="tab = 'team'">
        固定员工 ({{ employees.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'roundtable' }" @click="tab = 'roundtable'">
        决策圆桌
      </button>
    </div>

    <!-- 对话模型服务商（常规配置流：已配置列表 + 添加/选模型弹窗） -->
    <div v-if="tab === 'models'">
      <div class="worker-toolbar">
        <button class="btn sm" @click="detectLocal">检测本机模型</button>
        <button v-for="p in locals" :key="p.id" class="btn sm" @click="pickLocal(p)">配置 {{ p.name }} ({{ p.models.length }})</button>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span v-if="defaultModel?.provider" class="badge accent mono">
            当前默认：{{ defaultModel.provider }} / {{ defaultModel.model }}
          </span>
          <span v-else class="badge warn">暂未设置默认模型</span>
          <span v-if="gatewayInfo?.running" class="badge success mono" title="供外部 CLI 复用的本地模型网关">
            本地网关 :{{ gatewayInfo.port || 15722 }}
          </span>
          <span v-for="b in balances" :key="b.provider" class="badge mono">
            {{ b.provider }}: {{ b.currency === 'CNY' ? '¥' : '$' }}{{ b.balance }}
          </span>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <input
            v-if="configuredProviders.length > 2"
            v-model="providerSearch"
            class="input"
            style="width:190px;"
            placeholder="筛选已配置服务商…"
          />
          <button class="btn ghost sm" type="button" @click="refreshBalances">查余额</button>
          <button class="btn primary sm" type="button" @click="openAddProviderModal">
            <Plus :size="14" /> 添加服务商
          </button>
        </div>
      </div>

      <div v-if="!filteredConfigured.length" class="empty-card card muted">
        还没有配置任何对话模型服务商。点击右上角「添加服务商」，填入 Key 并获取/选择模型即可使用。
      </div>

      <div v-else class="cards-grid">
        <div v-for="p in filteredConfigured" :key="p.id" class="card p-card">
          <div class="p-head">
            <div class="p-title-wrap">
              <strong class="p-title">{{ p.name || p.id }}</strong>
              <span v-if="defaultModel?.provider === p.id" class="badge accent">默认</span>
            </div>
            <span class="badge success">已配置</span>
          </div>

          <div v-if="p.baseURL" class="faint small mono" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" :title="p.baseURL">
            {{ p.baseURL }}
          </div>

          <div class="model-chips">
            <button
              v-for="m in (p.models || []).slice(0, 8)"
              :key="m.id"
              type="button"
              class="model-chip"
              :class="{ active: defaultModel?.provider === p.id && defaultModel?.model === m.id }"
              :title="`点击设为默认模型：${m.id}`"
              @click="setDefaultModel(p.id, m.id)"
            >
              {{ m.name || m.id }}
            </button>
            <span v-if="(p.models || []).length > 8" class="faint small">
              +{{ p.models.length - 8 }} 个模型
            </span>
          </div>

          <div class="p-actions" style="margin-top:auto;">
            <button class="btn ghost sm" type="button" @click="testProvider(p)">测试</button>
            <button class="btn ghost sm" type="button" @click="openEditProviderModal(p)">配置 / 选模型</button>
            <button class="btn ghost sm danger-text" type="button" @click="removeProvider(p)">删除</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 外部执行引擎 -->
    <div v-else-if="tab === 'workers'">
      <div class="worker-toolbar">
        <div class="worker-filters">
          <button type="button" class="tab-btn" :class="{ active: workerFilter === 'all' }" @click="workerFilter = 'all'">
            全部 ({{ workers.length }})
          </button>
          <button type="button" class="tab-btn" :class="{ active: workerFilter === 'installed' }" @click="workerFilter = 'installed'">
            已安装 ({{ workers.filter((w) => w.installed).length }})
          </button>
          <button type="button" class="tab-btn" :class="{ active: workerFilter === 'domestic' }" @click="workerFilter = 'domestic'">
            国内 CLI ({{ workers.filter((w) => w.region === 'domestic').length }})
          </button>
          <button type="button" class="tab-btn" :class="{ active: workerFilter === 'international' }" @click="workerFilter = 'international'">
            海外 CLI ({{ workers.filter((w) => w.region === 'international').length }})
          </button>
        </div>
        <button class="btn ghost sm" type="button" @click="refreshWorkers">
          <RefreshCw :size="13" /> 重新检测本机
        </button>
      </div>

      <div class="cards-grid">
        <div v-for="w in filteredWorkers" :key="w.id" class="card p-card">
          <div class="p-head">
            <div class="p-title-wrap">
              <strong class="p-title">{{ w.name }}</strong>
              <span v-if="w.region === 'domestic'" class="badge">国产</span>
              <span v-else-if="w.region === 'international'" class="badge">海外</span>
              <span v-if="w.isDefault" class="badge accent">默认</span>
            </div>
            <span
              class="badge version-badge"
              :class="w.available || w.builtin ? 'success' : ''"
              :title="w.version ? `已安装 ${w.version}` : (w.builtin ? '内置' : (w.installed ? '已安装' : '未安装'))"
            >
              {{ w.builtin ? '内置' : w.installed ? (w.version ? `已安装 ${shortVersion(w.version)}` : '已安装') : '未安装' }}
            </span>
          </div>

          <p class="muted small" style="margin:0;">{{ w.description }}</p>

          <div v-if="!w.builtin" class="worker-meta">
            <div v-if="w.command" class="faint small mono">CLI: {{ w.command }} · {{ w.vendor }}</div>
            <div v-if="w.installed && w.auth" class="auth-row">
              <span
                class="badge"
                :class="['logged_in', 'api_key', 'gateway', 'ready'].includes(w.auth.status) ? 'success' : 'warn'"
              >
                {{ w.auth.label }}
              </span>
              <span class="faint small" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" :title="w.auth.detail">
                {{ w.auth.detail }}
              </span>
            </div>
            <div v-else-if="!w.installed && w.installHint" class="faint small mono" style="word-break:break-all;">
              安装: {{ w.installHint }}
            </div>
          </div>

          <div v-if="!w.builtin" class="p-actions" style="flex-wrap:wrap; margin-top:auto;">
            <template v-if="!w.installed">
              <button
                v-if="w.canInstall"
                class="btn primary sm"
                type="button"
                :disabled="installingId === w.id"
                @click="installWorker(w)"
              >
                {{ installingId === w.id ? '安装中…' : '一键安装' }}
              </button>
              <button v-if="w.installHint" class="btn ghost sm" type="button" @click="copyInstallCmd(w)">
                复制命令
              </button>
              <a
                v-if="w.install?.url"
                class="btn ghost sm"
                :href="w.install.url"
                target="_blank"
                rel="noreferrer"
              >
                官网文档
              </a>
            </template>
            <template v-else>
              <button
                v-if="w.auth?.canLogin"
                class="btn sm"
                :class="w.auth?.status === 'not_logged_in' ? 'primary' : 'ghost'"
                type="button"
                @click="loginWorker(w)"
              >
                {{ w.auth?.status === 'not_logged_in' ? '去登录' : '重新登录' }}
              </button>
              <button
                v-if="w.available && !w.isDefault"
                class="btn ghost sm"
                type="button"
                @click="setDefaultWorker(w)"
              >
                设为默认
              </button>
              <button class="btn ghost sm" type="button" @click="toggleWorkerEnabled(w)">
                {{ w.enabled ? '停用' : '启用' }}
              </button>
            </template>
          </div>
        </div>
      </div>
    </div>

    <!-- 固定员工 -->
    <div v-else-if="tab === 'team'">
      <div class="worker-toolbar">
        <span class="muted small">可为不同岗位员工绑定专属对话模型或外部 CLI 执行引擎</span>
        <button class="btn primary sm" type="button" @click="openCreateEmployee">
          <Plus :size="14" /> 聘用员工
        </button>
      </div>
      <div class="cards-grid">
        <div v-for="emp in employees" :key="emp.id" class="card p-card">
          <div class="p-head">
            <strong>{{ emp.name }}</strong>
            <span class="badge accent">{{ emp.role || emp.id }}</span>
          </div>
          <p class="muted small" style="margin:0;">{{ emp.description || emp.instructions?.slice(0, 100) }}</p>
          <div class="field" style="margin-top:auto;">
            <span class="faint small">绑定执行引擎</span>
            <UiSelect
              :model-value="emp.engine || 'auto'"
              size="sm"
              :options="[
                { value: 'auto', label: '跟随默认' },
                { value: 'builtin', label: '内置执行器' },
                ...workers.filter((x) => !x.builtin).map((w) => ({
                  value: w.id,
                  label: `${w.name} (${w.installed ? '已安装' : '未安装'})`,
                })),
              ]"
              @update:model-value="(val) => updateEmployeeEngine(emp, val)"
            />
          </div>
          <div class="faint small mono">模型：{{ emp.modelLabel || emp.model?.model || '跟随默认' }}</div>
          <div class="p-actions">
            <button class="btn ghost sm" type="button" @click="openEditEmployee(emp)">编辑</button>
            <button class="btn ghost sm danger-text" type="button" @click="removeEmployee(emp)">解雇</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 决策圆桌 -->
    <div v-else class="card p-card" style="max-width:540px;">
      <div class="p-head">
        <strong>多模型决策圆桌</strong>
        <UiSwitch v-model="rtEnabled" label="启用" @change="saveRoundtable" />
      </div>
      <p class="muted small" style="margin:0;">
        遇到高风险或方案冲突的决策时，让多个模型独立判断、互相质疑，再由裁判收敛结论。
      </p>
      <div class="small muted">今日已运行 {{ rtUsage.runs || 0 }} 次，使用 {{ rtUsage.tokens || 0 }} tokens</div>
      <label class="field">
        <span class="small muted">自动召集</span>
        <UiSelect
          v-model="roundtable.auto"
          :options="[
            { value: 'off', label: '关闭' },
            { value: 'ask', label: '先询问' },
            { value: 'high', label: '高风险时' },
          ]"
        />
      </label>
      <UiSwitch v-model="roundtable.requireApproval" label="召集前需要确认" />
      <label>席位数 <input class="input" type="number" min="2" max="4" v-model.number="roundtable.seats" /></label>
      <label>讨论轮次 <input class="input" type="number" min="1" max="2" v-model.number="roundtable.rounds" /></label>
      <label>每天的 token 预算 <input class="input" type="number" min="0" v-model.number="roundtable.dailyBudget" /></label>
      <div class="field">
        <span class="small muted">参会模型（最多 6 个，留空自动选择）</span>
        <div class="models-checklist" style="max-height:140px;">
          <UiCheckbox
            v-for="opt in rtOptions"
            :key="opt.provider + opt.model"
            v-model="roundtable.models"
            :value="opt"
            :label="opt.label"
          />
          <div v-if="!rtOptions.length" class="faint small">暂无可选模型</div>
        </div>
      </div>
      <label class="field">
        <span class="small muted">裁判</span>
        <UiSelect
          :model-value="roundtable.judge ? `${roundtable.judge.provider}::${roundtable.judge.model}` : ''"
          :options="[
            { value: '', label: '自动选择' },
            ...rtOptions.map((opt) => ({ value: `${opt.provider}::${opt.model}`, label: opt.label })),
          ]"
          @update:model-value="(val) => { roundtable.judge = rtOptions.find((o) => `${o.provider}::${o.model}` === val) || null; }"
        />
      </label>
      <button class="btn primary sm" @click="saveRoundtable">保存圆桌配置</button>
    </div>

    <!-- 添加 / 配置服务商弹窗 -->
    <div v-if="modalOpen" class="modal-backdrop" @click.self="modalOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>{{ modalMode === 'edit' ? `配置 ${modalForm.name}` : '添加对话模型服务商' }}</h3>
          <button class="btn ghost sm" type="button" @click="modalOpen = false">关闭</button>
        </div>

        <div class="modal-body">
          <!-- 新增模式：搜索选择服务商或自定义 -->
          <template v-if="modalMode === 'add'">
            <div class="field">
              <span class="small muted">搜索服务商（支持 OpenAI / DeepSeek / Anthropic / Google / OpenRouter 等）</span>
              <input
                v-model="catalogQuery"
                class="input"
                placeholder="输入服务商名称或 ID 搜索…"
                @input="searchCatalog"
              />
            </div>

            <div class="catalog-picks">
              <button
                v-for="item in catalogResults.slice(0, 10)"
                :key="item.id"
                type="button"
                class="catalog-pill"
                :class="{ active: modalForm.id === item.id }"
                @click="pickCatalogProvider(item)"
              >
                {{ item.name || item.id }}
              </button>
              <button
                type="button"
                class="catalog-pill"
                :class="{ active: modalForm.custom }"
                @click="pickCustomProvider"
              >
                + 自定义 OpenAI 接口
              </button>
            </div>
          </template>

          <div v-if="modalForm.id || modalForm.custom" class="provider-form">
            <div v-if="modalForm.custom" class="assign-grid">
              <label class="field">
                <span class="small muted">服务商 ID</span>
                <input v-model="modalForm.id" class="input mono" placeholder="如 custom_myapi" />
              </label>
              <label class="field">
                <span class="small muted">显示名称</span>
                <input v-model="modalForm.name" class="input" placeholder="如 我的中转站" />
              </label>
            </div>

            <label class="field">
              <span class="small muted">API Key</span>
              <input
                v-model="modalForm.apiKey"
                class="input"
                type="password"
                :placeholder="modalMode === 'edit' ? '留空表示保持当前密钥不变' : '输入 API Key'"
              />
            </label>

            <label class="field">
              <span class="small muted">接口地址 Base URL（可选，自定义服务商必填）</span>
              <input v-model="modalForm.baseURL" class="input mono" placeholder="https://api.openai.com/v1" />
            </label>

            <div class="fetch-row">
              <button class="btn sm" type="button" :disabled="fetchingModels" @click="fetchModelsForModal">
                {{ fetchingModels ? '获取中…' : '获取模型列表' }}
              </button>
              <input
                v-if="modalModels.length > 6"
                v-model="modelFilter"
                class="input"
                style="flex:1;"
                placeholder="筛选模型…"
              />
            </div>

            <div v-if="filteredModalModels.length" class="models-checklist">
              <div
                v-for="m in filteredModalModels"
                :key="m.id"
                class="model-check-row"
              >
                <UiCheckbox v-model="selectedModelIds" :value="m.id" :label="m.id" style="flex:1; min-width:0;" />
                <button
                  type="button"
                  class="btn ghost xs"
                  :class="{ accentText: modalDefaultModel === m.id }"
                  @click="setModalDefault(m.id)"
                >
                  {{ modalDefaultModel === m.id ? '默认模型' : '设为默认' }}
                </button>
              </div>
            </div>
            <div v-else class="faint small">
              点击「获取模型列表」拉取可用模型，或直接输入模型 ID：
              <input v-model="modalDefaultModel" class="input mono" style="margin-top:6px;" placeholder="例如 gpt-4o / deepseek-chat" />
            </div>
          </div>
        </div>

        <div class="modal-foot">
          <button class="btn ghost sm" type="button" @click="modalOpen = false">取消</button>
          <button class="btn primary sm" type="button" :disabled="!modalForm.id" @click="saveModalProvider">
            保存配置
          </button>
        </div>
      </div>
    </div>

    <!-- 聘用/编辑员工弹窗 -->
    <div v-if="empModalOpen" class="modal-backdrop" @click.self="empModalOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>{{ empForm.id ? `编辑员工：${empForm.name}` : '聘用新员工' }}</h3>
          <button class="btn ghost sm" type="button" @click="empModalOpen = false">关闭</button>
        </div>
        <div class="modal-body">
          <div class="assign-grid">
            <label class="field">
              <span class="small muted">员工姓名</span>
              <input v-model="empForm.name" class="input" placeholder="如：小码" />
            </label>
            <label class="field">
              <span class="small muted">岗位角色</span>
              <input v-model="empForm.role" class="input" placeholder="如：前端工程师" />
            </label>
          </div>
          <label class="field">
            <span class="small muted">绑定外部执行引擎</span>
            <UiSelect
              v-model="empForm.engine"
              :options="[
                { value: 'auto', label: '跟随默认' },
                { value: 'builtin', label: '内置执行器' },
                ...workers.filter((x) => !x.builtin).map((w) => ({ value: w.id, label: w.name })),
              ]"
            />
          </label>
          <label class="field">
            <span class="small muted">内置执行模型</span>
            <UiSelect
              :model-value="empForm.model ? `${empForm.model.provider}::${empForm.model.model}` : ''"
              :options="[
                { value: '', label: '按默认策略' },
                ...rtOptions.map((opt) => ({ value: `${opt.provider}::${opt.model}`, label: opt.label })),
              ]"
              @update:model-value="(val) => { empForm.model = rtOptions.find((o) => `${o.provider}::${o.model}` === val) || null; }"
            />
          </label>
          <details>
            <summary>工具权限 · {{ empForm.tools === null ? '默认范围' : '已选 ' + empForm.tools.length + ' 项' }}</summary>
            <UiSwitch
              :model-value="empForm.tools !== null"
              size="sm"
              label="限制可用工具"
              @update:model-value="(val) => { empForm.tools = val ? [] : null; }"
            />
            <div v-if="empForm.tools !== null" class="assign-grid" style="margin-top:8px;">
              <UiCheckbox
                v-for="tool in toolOptions"
                :key="tool.name"
                v-model="empForm.tools"
                :value="tool.name"
                :label="tool.label"
              />
            </div>
          </details>
          <label class="field">
            <span class="small muted">专属提示词（Prompt）</span>
            <textarea v-model="empForm.instructions" class="input" rows="4" placeholder="描述该员工的专业职责与输出标准…" />
          </label>
        </div>
        <div class="modal-foot">
          <button class="btn ghost sm" type="button" @click="empModalOpen = false">取消</button>
          <button class="btn primary sm" type="button" @click="saveEmployee">保存员工</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { RefreshCw, Plus } from 'lucide-vue-next';
import { refreshQuickModels } from '../../../composables/useAppStore.js';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import UiSelect from '../../../components/ui/UiSelect.vue';
import UiSwitch from '../../../components/ui/UiSwitch.vue';
import UiCheckbox from '../../../components/ui/UiCheckbox.vue';

const tab = ref('models');
const allProviders = ref([]);
const defaultModel = ref(null);
const providerSearch = ref('');
const balances = ref([]);
const gatewayInfo = ref(null);

const workers = ref([]);
const workerFilter = ref('all');
const installingId = ref('');
const employees = ref([]);
const toolOptions = ref([]);
const rtEnabled = ref(false);
const roundtable = ref({ models: [] });
const rtOptions = ref([]);
const rtUsage = ref({});
const useCatalog = ref(false);
const initialModels = ref([]);
const explicitDefault = ref(false);
const empModalOpen = ref(false);
const empForm = ref({ id: '', name: '', role: '', engine: 'auto', instructions: '', model: null, tools: null });

// 添加/配置服务商弹窗状态
const modalOpen = ref(false);
const modalMode = ref('add');
const catalogQuery = ref('');
const catalogResults = ref([]);
const modalForm = ref({ id: '', name: '', baseURL: '', kind: 'openai', custom: false, apiKey: '' });
const modalModels = ref([]);
const selectedModelIds = ref([]);
const modalDefaultModel = ref('');
const modelFilter = ref('');
const fetchingModels = ref(false);

const configuredProviders = computed(() => allProviders.value.filter((p) => p.configured));
const filteredConfigured = computed(() => {
  const q = providerSearch.value.trim().toLowerCase();
  if (!q) return configuredProviders.value;
  return configuredProviders.value.filter((p) =>
    `${p.id} ${p.name || ''}`.toLowerCase().includes(q)
  );
});

const filteredWorkers = computed(() => {
  if (workerFilter.value === 'installed') return workers.value.filter((w) => w.installed);
  if (workerFilter.value === 'domestic') return workers.value.filter((w) => w.region === 'domestic');
  if (workerFilter.value === 'international') return workers.value.filter((w) => w.region === 'international');
  return workers.value;
});

const filteredModalModels = computed(() => {
  const q = modelFilter.value.trim().toLowerCase();
  if (!q) return modalModels.value.slice(0, 80);
  return modalModels.value.filter((m) => `${m.id} ${m.name || ''}`.toLowerCase().includes(q)).slice(0, 80);
});

function shortVersion(ver) {
  const raw = String(ver || '').trim();
  const semver = raw.match(/\d+\.\d+\.\d+(?:-[a-z0-9.]+)?/i);
  if (semver) return semver[0].slice(0, 18);
  return raw.split(/\s+/)[0].slice(0, 18);
}

async function loadAll() {
  const [mRes, wRes, tRes, rRes, gRes] = await Promise.all([
    api('/api/models').catch(() => ({ providers: [], default: null })),
    api('/api/workers').catch(() => ({ workers: [] })),
    api('/api/team').catch(() => ({ employees: [] })),
    api('/api/roundtable').catch(() => ({ enabled: false })),
    api('/api/gateway').catch(() => null),
  ]);
  allProviders.value = mRes.providers || [];
  defaultModel.value = mRes.default || null;
  workers.value = wRes.workers || [];
  toolOptions.value = tRes.tools || [];
  employees.value = tRes.employees || tRes.team || [];
  rtEnabled.value = Boolean(rRes.config?.enabled);
  roundtable.value = rRes.config || { models: [] };
  rtOptions.value = (rRes.models || []).map(({ provider, model, label }) => ({ provider, model, label: label || model }));
  rtUsage.value = rRes.usage || {};
  gatewayInfo.value = gRes;
}

async function refreshBalances() {
  try {
    const res = await api('/api/models/balance');
    balances.value = (res.providers || []).filter((b) => b.kind === 'balance' && b.balance !== undefined);
    toast(balances.value.length ? '余额已刷新' : '当前已配置服务商暂无可查询余额接口');
  } catch (err) {
    toast(err.message, true);
  }
}

async function searchCatalog() {
  try {
    const q = catalogQuery.value.trim();
    const res = await api(`/api/models/catalog?q=${encodeURIComponent(q)}&limit=12`);
    catalogResults.value = res.providers || [];
  } catch {
    catalogResults.value = allProviders.value.slice(0, 10);
  }
}

const locals = ref([]);
async function detectLocal() {
  try {
    const res = await api('/api/models/local');
    locals.value = res.providers.filter((p) => p.models?.length);
    if (!locals.value.length) toast('未检测到已加载模型的 Ollama 或 LM Studio');
  } catch (err) { toast(err.message, true); }
}
function pickLocal(p) {
  openAddProviderModal();
  modalForm.value = { id: p.id, name: p.name, baseURL: p.baseURL, kind: 'openai', custom: true, apiKey: 'local' };
  modalModels.value = p.models;
  selectedModelIds.value = p.models.map((m) => m.id);
  modalDefaultModel.value = selectedModelIds.value[0];
}
function openAddProviderModal() {
  modalMode.value = 'add';
  catalogQuery.value = '';
  modelFilter.value = '';
  modalForm.value = { id: '', name: '', baseURL: '', kind: 'openai', custom: false, apiKey: '' };
  modalModels.value = [];
  selectedModelIds.value = [];
  modalDefaultModel.value = '';
  catalogResults.value = allProviders.value.filter((p) => !p.configured).slice(0, 10);
  modalOpen.value = true;
}

async function openEditProviderModal(p) {
  useCatalog.value = Boolean(p.usesCatalog);
  explicitDefault.value = false;
  modalMode.value = 'edit';
  modelFilter.value = '';
  modalForm.value = {
    id: p.id,
    name: p.name || p.id,
    baseURL: p.baseURL || '',
    kind: p.kind || 'openai',
    custom: Boolean(p.custom),
    apiKey: '',
  };
  const existingModels = p.models || [];
  initialModels.value = existingModels.map((m) => m.id);
  modalModels.value = existingModels;
  selectedModelIds.value = existingModels.map((m) => m.id);
  modalDefaultModel.value = defaultModel.value?.provider === p.id
    ? defaultModel.value.model
    : (existingModels[0]?.id || '');
  modalOpen.value = true;
}

async function pickCatalogProvider(item) {
  modalForm.value = {
    id: item.id,
    name: item.name || item.id,
    baseURL: item.baseURL || '',
    kind: item.kind || 'openai',
    custom: false,
    apiKey: '',
  };
  try {
    const res = await api(`/api/models/catalog?id=${encodeURIComponent(item.id)}`);
    const full = res.providers?.[0] || item;
    modalForm.value.baseURL = full.baseURL || modalForm.value.baseURL;
    modalModels.value = full.models || [];
    selectedModelIds.value = (full.models || []).slice(0, 6).map((m) => m.id);
    modalDefaultModel.value = selectedModelIds.value[0] || '';
  } catch {
    modalModels.value = item.models || [];
    selectedModelIds.value = modalModels.value.slice(0, 6).map((m) => m.id);
    modalDefaultModel.value = selectedModelIds.value[0] || '';
  }
}

function pickCustomProvider() {
  modalForm.value = {
    id: `custom_${Date.now().toString(36).slice(-4)}`,
    name: '自定义服务商',
    baseURL: '',
    kind: 'openai',
    custom: true,
    apiKey: '',
  };
  modalModels.value = [];
  selectedModelIds.value = [];
  modalDefaultModel.value = '';
}

async function fetchModelsForModal() {
  fetchingModels.value = true;
  try {
    const res = await api('/api/models/fetch', {
      method: 'POST',
      body: {
        providerId: modalForm.value.id,
        apiKey: modalForm.value.apiKey,
        baseURL: modalForm.value.baseURL,
        kind: modalForm.value.kind,
      },
    });
    const list = res.models || [];
    const selected = modalModels.value.filter((m) => selectedModelIds.value.includes(m.id));
    modalModels.value = [...list, ...selected.filter((m) => !list.some((next) => next.id === m.id))];
    if (list.length) {
      if (!selectedModelIds.value.length) {
        selectedModelIds.value = list.slice(0, 8).map((m) => m.id);
      }
      if (!modalDefaultModel.value) {
        modalDefaultModel.value = selectedModelIds.value[0] || list[0].id;
      }
      toast(`已获取 ${list.length} 个模型（${res.source === 'remote' ? '实时接口' : '内置目录'}）`);
    } else {
      toast('未获取到模型列表，可手动输入模型 ID', true);
    }
  } catch (err) {
    toast(err.message, true);
  } finally {
    fetchingModels.value = false;
  }
}

function setModalDefault(modelId) {
  explicitDefault.value = true;
  modalDefaultModel.value = modelId;
  if (!selectedModelIds.value.includes(modelId)) {
    selectedModelIds.value.push(modelId);
  }
}

async function saveModalProvider() {
  try {
    const chosen = selectedModelIds.value.length
      ? selectedModelIds.value.map((id) => modalModels.value.find((m) => m.id === id) || { id, name: id })
      : (modalDefaultModel.value ? [{ id: modalDefaultModel.value.trim(), name: modalDefaultModel.value.trim() }] : []);
    const makeDefaultModel = modalDefaultModel.value.trim() || chosen[0]?.id || '';
    const preserveCatalog = modalMode.value === 'edit' && useCatalog.value &&
      JSON.stringify(selectedModelIds.value) === JSON.stringify(initialModels.value);
    if (modalModels.value.length && !selectedModelIds.value.length) return toast('请至少选择一个模型', true);
    if (makeDefaultModel && chosen.length && !chosen.some((m) => m.id === makeDefaultModel)) {
      return toast('请将默认模型设为已选模型之一', true);
    }
    const providerPayload = {
      id: modalForm.value.id.trim(),
      name: modalForm.value.name.trim() || modalForm.value.id.trim(),
      baseURL: modalForm.value.baseURL.trim(),
      kind: modalForm.value.kind || 'openai',
      custom: modalForm.value.custom,
      ...(modalForm.value.apiKey ? { apiKey: modalForm.value.apiKey } : {}),
      ...(chosen.length && !preserveCatalog ? { models: chosen } : {}),
    };
    const body = {
      provider: providerPayload,
      ...(makeDefaultModel && (modalMode.value !== 'edit' || explicitDefault.value || !defaultModel.value || defaultModel.value.provider === providerPayload.id)
        ? { makeDefault: { model: makeDefaultModel } }
        : {}),
    };
    if (modalMode.value === 'add' && !providerPayload.apiKey?.trim()) return toast('请填写 API Key', true);
    await api('/api/models', { method: 'PUT', body });
    toast(`${providerPayload.name} 已保存`);
    modalOpen.value = false;
    await Promise.all([loadAll(), refreshQuickModels()]);
  } catch (err) {
    toast(err.message, true);
  }
}

async function setDefaultModel(provider, model) {
  try {
    await api('/api/models/default', { method: 'POST', body: { provider, model } });
    toast(`已切换默认模型为 ${provider}/${model}`);
    await Promise.all([loadAll(), refreshQuickModels()]);
  } catch (err) {
    toast(err.message, true);
  }
}

async function testProvider(p) {
  try {
    const res = await api('/api/models/test', {
      method: 'POST',
      body: { providerId: p.id, model: p.models?.[0]?.id },
    });
    toast(res.ok ? `连接正常（${res.latencyMs || 0}ms）` : (res.error || '测试失败'), !res.ok);
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeProvider(p) {
  if (!await confirmDialog('删除服务商 ' + p.name + ' 的模型和凭据？', { danger: true, confirmText: '删除' })) return;
  try {
    await api(`/api/models?provider=${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    toast(`已删除 ${p.name || p.id}`);
    await Promise.all([loadAll(), refreshQuickModels()]);
  } catch (err) {
    toast(err.message, true);
  }
}

async function saveRoundtable() {
  if (roundtable.value.models?.length > 6) return toast('最多选择 6 个参会模型', true);
  try {
    const res = await api('/api/roundtable', { method: 'PUT', body: {
      ...roundtable.value, enabled: rtEnabled.value,
    } });
    roundtable.value = res.config;
    rtEnabled.value = res.config.enabled;
    toast(rtEnabled.value ? '已启用决策圆桌' : '已关闭决策圆桌');
  } catch (err) {
    toast(err.message, true);
  }
}

async function refreshWorkers() {
  try {
    const res = await api('/api/workers?refresh=1');
    workers.value = res.workers || [];
    toast('已完成本机 CLI 检测');
  } catch (err) {
    toast(err.message, true);
  }
}

async function installWorker(w) {
  installingId.value = w.id;
  try {
    const res = await api('/api/workers/install', { method: 'POST', body: { id: w.id } });
    workers.value = res.workers || workers.value;
    if (res.ok) toast(`${w.name} 安装成功`);
    else toast(res.output || `${w.name} 安装未成功，请尝试复制命令手动安装`, true);
  } catch (err) {
    toast(err.message, true);
  } finally {
    installingId.value = '';
  }
}

async function loginWorker(w) {
  try {
    const res = await api('/api/workers/login', { method: 'POST', body: { id: w.id } });
    if (res.launched) toast(`已打开 ${w.name} 登录终端（${res.command}），完成后点“重新检测本机”`);
    else toast(res.error || `请手动运行：${res.command}`, true);
  } catch (err) {
    toast(err.message, true);
  }
}

async function toggleWorkerEnabled(w) {
  try {
    const res = await api('/api/workers', { method: 'POST', body: { id: w.id, enabled: !w.enabled } });
    workers.value = res.workers || workers.value;
    toast(`${w.name} 已${!w.enabled ? '启用' : '停用'}`);
  } catch (err) {
    toast(err.message, true);
  }
}

async function setDefaultWorker(w) {
  try {
    const res = await api('/api/workers', { method: 'POST', body: { id: w.id, default: true } });
    workers.value = res.workers || workers.value;
    toast(`已将 ${w.name} 设为默认执行引擎`);
  } catch (err) {
    toast(err.message, true);
  }
}

async function copyInstallCmd(w) {
  try {
    await navigator.clipboard.writeText(w.installHint);
    toast(`已复制：${w.installHint}`);
  } catch {
    toast(w.installHint);
  }
}

async function updateEmployeeEngine(emp, engine) {
  try {
    await api('/api/team/update', { method: 'POST', body: { id: emp.id, engine } });
    toast(`已更新 ${emp.name} 的默认执行引擎`);
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

function openCreateEmployee() {
  empForm.value = { id: '', name: '', role: '', engine: 'auto', instructions: '', model: null, tools: null };
  empModalOpen.value = true;
}

function openEditEmployee(emp) {
  empForm.value = {
    id: emp.id,
    name: emp.name || '',
    role: emp.role || '',
    engine: emp.engine || 'auto',
    model: rtOptions.value.find((opt) => opt.provider === emp.model?.provider && opt.model === emp.model?.model) || emp.model || null,
    tools: Array.isArray(emp.tools) ? [...emp.tools] : null,
    instructions: emp.instructions || '',
  };
  empModalOpen.value = true;
}

async function saveEmployee() {
  if (!empForm.value.name.trim()) return toast('请输入员工姓名', true);
  try {
    if (empForm.value.id) {
      await api('/api/team/update', { method: 'POST', body: empForm.value });
      toast('员工信息已更新');
    } else {
      await api('/api/team', { method: 'POST', body: empForm.value });
      toast('新员工已聘用');
    }
    empModalOpen.value = false;
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeEmployee(emp) {
  if (!await confirmDialog('确定移除这名员工？', { danger: true, confirmText: '移除' })) return;
  try {
    await api(`/api/team/${encodeURIComponent(emp.id)}`, { method: 'DELETE' });
    toast(`已解雇 ${emp.name}`);
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

onMounted(() => void loadAll());
</script>

<style scoped>
.page-view { flex: 1; overflow-y: auto; padding: 22px 28px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
.page-head h2 { margin: 0; font-size: 19px; }
.page-head p { margin: 4px 0 0; }
.tabs { display: flex; gap: 6px; border-bottom: 1px solid var(--border-soft); padding-bottom: 10px; margin-bottom: 16px; }
.tab-btn { padding: 6px 13px; border-radius: var(--radius-sm); font-size: 13px; color: var(--text-secondary); }
.tab-btn.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(305px, 1fr)); gap: 12px; }
.p-card { padding: 15px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.p-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.p-title-wrap { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1; }
.p-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.version-badge { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex-shrink: 0; }
.p-actions { display: flex; justify-content: flex-end; gap: 8px; }
.switch-row { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.worker-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
.worker-filters { display: flex; gap: 6px; flex-wrap: wrap; }
.worker-meta { display: flex; flex-direction: column; gap: 6px; }
.auth-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.model-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.model-chip { font-size: 11px; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border); color: var(--text-secondary); }
.model-chip:hover, .model-chip.active { border-color: var(--accent); color: var(--accent); background: var(--accent-soft); }
.danger-text { color: #ef4444; }
.empty-card { padding: 28px; text-align: center; }
.modal-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); display: grid; place-items: center; z-index: 60; padding: 16px; }
.modal { width: 100%; max-width: 560px; max-height: 86vh; overflow-y: auto; padding: 18px; display: flex; flex-direction: column; gap: 14px; }
.modal-head { display: flex; align-items: center; justify-content: space-between; }
.modal-head h3 { margin: 0; font-size: 16px; }
.modal-body { display: flex; flex-direction: column; gap: 12px; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.catalog-picks { display: flex; flex-wrap: wrap; gap: 6px; }
.catalog-pill { font-size: 12px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border); color: var(--text-secondary); }
.catalog-pill.active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.provider-form { display: flex; flex-direction: column; gap: 10px; }
.assign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.fetch-row { display: flex; align-items: center; gap: 8px; }
.models-checklist { max-height: 200px; overflow-y: auto; border: 1px solid var(--border); border-radius: 8px; padding: 6px 8px; display: flex; flex-direction: column; gap: 4px; }
.model-check-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 0; }
.accentText { color: var(--accent); font-weight: 600; }
</style>
