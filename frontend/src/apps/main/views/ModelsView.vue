<template>
  <div ref="scrollRef" class="page-view">
    <header class="page-head">
      <div>
        <h2>模型与外部 Harness</h2>
        <p class="muted small">配置对话模型服务商、管理本机已安装的外部 Agent Harness（Codex / Claude Code / Gemini / DeepSeek 等）与决策圆桌</p>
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
        外部 Harness ({{ readyWorkers.length }}/{{ workers.filter((w) => !w.builtin).length }})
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
              <AgentIcon :name="p.id || p.name" :size="18" boxed />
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

    <!-- 外部 Harness（三态清晰分组：已就绪可用 / 已安装待登录 / 未安装 + 项目默认配置 + 一键测试） -->
    <div v-else-if="tab === 'workers'" class="harness-page">
      <!-- 顶部默认项目 Harness 配置 + 一键全测 -->
      <div class="card harness-top-bar">
        <div class="harness-default-box">
          <div class="harness-default-label">
            <strong>项目默认 Harness</strong>
            <span class="muted small">复杂项目任务未显式指定 Agent 时，默认优先交给它执行</span>
          </div>
          <UiSelect
            style="width: 240px;"
            size="sm"
            :model-value="defaultWorkerId"
            :options="defaultWorkerOptions"
            @update:model-value="onSelectDefaultWorker"
          />
        </div>
        <div class="harness-top-actions">
          <button
            class="btn primary sm"
            type="button"
            :disabled="testingAll || !readyWorkers.length"
            @click="testAllWorkers"
          >
            {{ testingAll ? `测试中 (${testProgress.done}/${testProgress.total})…` : '一键测试全部' }}
          </button>
          <button class="btn ghost sm" type="button" @click="refreshWorkers">
            <RefreshCw :size="13" /> 重新检测本机
          </button>
        </div>
      </div>

      <!-- 分组 1：已就绪可用 -->
      <section class="harness-group">
        <div class="hg-head">
          <span class="hg-dot ready" />
          <h3>已就绪可用</h3>
          <span class="badge success">{{ readyWorkers.length }}</span>
          <span class="muted small">已安装且鉴权通过，可直接用于项目开发</span>
        </div>

        <div v-if="!readyWorkers.length" class="card empty-card muted small">
          暂未检测到可直接使用的外部 Harness，请先在下方登录或安装。
        </div>

        <div v-else class="card hg-list">
          <div v-for="w in readyWorkers" :key="w.id" class="hg-row">
            <div class="hg-main">
              <AgentIcon :name="w.id" :size="18" boxed />
              <div class="hg-info">
                <div class="hg-title-line">
                  <strong>{{ w.name }}</strong>
                  <span v-if="w.version" class="mono faint small">v{{ shortVersion(w.version) }}</span>
                  <span v-if="w.region === 'domestic'" class="badge">国产</span>
                  <span v-else-if="w.region === 'international'" class="badge">海外</span>
                  <span v-if="w.isDefault" class="badge accent">项目默认</span>
                  <span v-if="!w.enabled" class="badge warn">已停用</span>
                </div>
                <div class="hg-sub-line small muted">
                  <span>{{ w.auth?.detail || w.description }}</span>
                </div>
                <div v-if="workerTests[w.id]" class="hg-test-line small" :class="workerTests[w.id].ok ? 'ok' : 'err'">
                  <span v-if="workerTests[w.id].testing">正在发起真实连通性测试…</span>
                  <span v-else-if="workerTests[w.id].ok">
                    ✓ {{ workerTests[w.id].detail || '通畅' }}（{{ fmtMs(workerTests[w.id].latencyMs) }}）
                  </span>
                  <span v-else>
                    ✕ 异常：{{ workerTests[w.id].error }}（{{ fmtMs(workerTests[w.id].latencyMs) }}）
                  </span>
                </div>
              </div>
            </div>

            <div class="hg-actions">
              <button
                v-if="workerTests[w.id] && !workerTests[w.id].testing && !workerTests[w.id].ok"
                class="btn primary sm"
                type="button"
                :disabled="repairingId === w.id"
                @click="repairWorker(w)"
              >
                {{ repairingId === w.id ? '修复中…' : '修复 / 重装' }}
              </button>
              <button
                class="btn sm"
                type="button"
                :disabled="Boolean(workerTests[w.id]?.testing) || repairingId === w.id"
                @click="testSingleWorker(w)"
              >
                {{ workerTests[w.id]?.testing ? '测试中…' : '测试' }}
              </button>
              <button
                v-if="!w.isDefault && w.enabled"
                class="btn ghost sm"
                type="button"
                @click="setDefaultWorker(w)"
              >
                设为默认
              </button>
              <button v-if="w.auth?.canLogin" class="btn ghost sm" type="button" @click="loginWorker(w)">
                重新登录
              </button>
              <button class="btn ghost sm" type="button" @click="toggleWorkerEnabled(w)">
                {{ w.enabled ? '停用' : '启用' }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 分组 2：已安装但待登录 -->
      <section v-if="needLoginWorkers.length" class="harness-group">
        <div class="hg-head">
          <span class="hg-dot warn" />
          <h3>已安装 · 待登录</h3>
          <span class="badge warn">{{ needLoginWorkers.length }}</span>
          <span class="muted small">本机已安装 CLI，完成登录后即可启用</span>
        </div>

        <div class="card hg-list">
          <div v-for="w in needLoginWorkers" :key="w.id" class="hg-row">
            <div class="hg-main">
              <AgentIcon :name="w.id" :size="18" boxed />
              <div class="hg-info">
                <div class="hg-title-line">
                  <strong>{{ w.name }}</strong>
                  <span v-if="w.version" class="mono faint small">v{{ shortVersion(w.version) }}</span>
                  <span class="badge warn">待登录</span>
                </div>
                <div class="hg-sub-line small muted">
                  {{ w.auth?.detail || '需要运行登录命令完成认证' }}
                </div>
              </div>
            </div>
            <div class="hg-actions">
              <button v-if="w.auth?.canLogin" class="btn primary sm" type="button" @click="loginWorker(w)">
                去登录
              </button>
              <button class="btn ghost sm" type="button" @click="refreshWorkers">检测状态</button>
            </div>
          </div>
        </div>
      </section>

      <!-- 分组 3：未安装（可折叠，保持页面清爽） -->
      <section v-if="uninstalledWorkers.length" class="harness-group">
        <div class="hg-head">
          <span class="hg-dot muted" />
          <h3>未安装</h3>
          <span class="badge">{{ uninstalledWorkers.length }}</span>
          <button
            type="button"
            class="btn ghost sm"
            style="margin-left:auto;"
            @click="showUninstalled = !showUninstalled"
          >
            {{ showUninstalled ? '收起列表' : `展开可安装列表 (${uninstalledWorkers.length})` }}
          </button>
        </div>

        <div v-if="showUninstalled" class="card hg-list">
          <div v-for="w in uninstalledWorkers" :key="w.id" class="hg-row">
            <div class="hg-main">
              <AgentIcon :name="w.id" :size="18" boxed />
              <div class="hg-info">
                <div class="hg-title-line">
                  <strong>{{ w.name }}</strong>
                  <span v-if="w.region === 'domestic'" class="badge">国产</span>
                  <span v-else-if="w.region === 'international'" class="badge">海外</span>
                </div>
                <div class="hg-sub-line small muted">
                  {{ w.description }}
                  <span v-if="w.installHint" class="mono faint"> · {{ w.installHint }}</span>
                </div>
              </div>
            </div>
            <div class="hg-actions">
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
              <a v-if="w.install?.url" class="btn ghost sm" :href="w.install.url" target="_blank" rel="noreferrer">
                官网
              </a>
            </div>
          </div>
        </div>
      </section>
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
import { useKeepScroll } from '../../../composables/useKeepScroll.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import UiSelect from '../../../components/ui/UiSelect.vue';
import UiSwitch from '../../../components/ui/UiSwitch.vue';
import UiCheckbox from '../../../components/ui/UiCheckbox.vue';
import AgentIcon from '../../../components/AgentIcon.vue';

const tab = ref('models');
const scrollRef = ref(null);
useKeepScroll(scrollRef);
const allProviders = ref([]);
const defaultModel = ref(null);
const providerSearch = ref('');
const balances = ref([]);
const gatewayInfo = ref(null);

const workers = ref([]);
const installingId = ref('');
const repairingId = ref('');
const showUninstalled = ref(false);
const workerTests = ref({});
const testingAll = ref(false);
const testProgress = ref({ done: 0, total: 0 });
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

const isWorkerAuthReady = (w) => {
  if (w.builtin) return true;
  if (!w.installed) return false;
  const st = w.auth?.status || '';
  return !st || ['logged_in', 'api_key', 'gateway', 'ready'].includes(st);
};
const readyWorkers = computed(() =>
  workers.value.filter((w) => !w.builtin && w.installed && isWorkerAuthReady(w))
);
const needLoginWorkers = computed(() =>
  workers.value.filter((w) => !w.builtin && w.installed && !isWorkerAuthReady(w))
);
const uninstalledWorkers = computed(() =>
  workers.value.filter((w) => !w.builtin && !w.installed)
);
const defaultWorkerId = computed(() => {
  const hit = workers.value.find((w) => w.isDefault);
  return hit ? hit.id : 'builtin';
});
const defaultWorkerOptions = computed(() => [
  { value: 'builtin', label: '内置执行器（仅使用软件模型）' },
  ...readyWorkers.value.map((w) => ({
    value: w.id,
    label: w.name,
    meta: w.version ? `v${shortVersion(w.version)}` : '',
  })),
]);

function fmtMs(ms) {
  const n = Number(ms) || 0;
  return n < 1000 ? `${n}ms` : `${(n / 1000).toFixed(1)}s`;
}

async function onSelectDefaultWorker(id) {
  if (!id) return;
  try {
    const res = await api('/api/workers', {
      method: 'POST',
      body: { id, default: id !== 'builtin' },
    });
    if (res?.workers) workers.value = res.workers;
    const picked = workers.value.find((w) => w.id === id);
    toast(`项目默认 Harness 已设为：${picked?.name || '内置执行器'}`);
  } catch (err) {
    toast(err.message, true);
  }
}

async function testSingleWorker(w) {
  workerTests.value = { ...workerTests.value, [w.id]: { testing: true } };
  try {
    const res = await api('/api/workers/test', {
      method: 'POST',
      body: { id: w.id },
      timeoutMs: 50000,
    });
    workerTests.value = { ...workerTests.value, [w.id]: { ...res, testing: false } };
    if (res.ok) toast(`${w.name} 连通正常（${fmtMs(res.latencyMs)}）`);
    else toast(`${w.name} 异常：${res.error || '不可用'}`, true);
    return res;
  } catch (err) {
    const fail = { ok: false, id: w.id, latencyMs: 0, error: err.message, testing: false };
    workerTests.value = { ...workerTests.value, [w.id]: fail };
    toast(`${w.name} 测试失败：${err.message}`, true);
    return fail;
  }
}

async function repairWorker(w) {
  if (repairingId.value) return;
  repairingId.value = w.id;
  workerTests.value = { ...workerTests.value, [w.id]: { testing: true } };
  try {
    const res = await api('/api/workers/repair', {
      method: 'POST',
      body: { id: w.id },
      timeoutMs: 90000,
    });
    if (res?.workers) workers.value = res.workers;
    if (res?.test) {
      workerTests.value = { ...workerTests.value, [w.id]: { ...res.test, testing: false } };
    }
    if (res?.ok) toast(`${w.name} 已修复并测试通畅`);
    else toast(`${w.name} 修复后仍异常：${res?.test?.error || '请检查配置'}`, true);
  } catch (err) {
    workerTests.value = {
      ...workerTests.value,
      [w.id]: { ok: false, id: w.id, latencyMs: 0, error: err.message, testing: false },
    };
    toast(`修复失败：${err.message}`, true);
  } finally {
    repairingId.value = '';
  }
}

async function testAllWorkers() {
  const list = readyWorkers.value.filter((w) => w.enabled !== false);
  if (!list.length || testingAll.value) return;
  testingAll.value = true;
  testProgress.value = { done: 0, total: list.length };
  let okCount = 0;
  let failCount = 0;
  // 3 并发批量测试，既快又不压爆机器
  const queue = list.slice();
  const runNext = async () => {
    while (queue.length) {
      const w = queue.shift();
      workerTests.value = { ...workerTests.value, [w.id]: { testing: true } };
      try {
        const res = await api('/api/workers/test', {
          method: 'POST',
          body: { id: w.id },
          timeoutMs: 32000,
        });
        workerTests.value = { ...workerTests.value, [w.id]: { ...res, testing: false } };
        if (res.ok) okCount += 1;
        else failCount += 1;
      } catch (err) {
        workerTests.value = {
          ...workerTests.value,
          [w.id]: { ok: false, id: w.id, latencyMs: 0, error: err.message, testing: false },
        };
        failCount += 1;
      } finally {
        testProgress.value = { ...testProgress.value, done: testProgress.value.done + 1 };
      }
    }
  };
  await Promise.all([runNext(), runNext(), runNext()]);
  testingAll.value = false;
  toast(`全部测试完成：${okCount} 个通畅，${failCount} 个异常`, failCount > 0);
}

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

/* 外部 Harness 三态清爽分组布局 */
.harness-page { display: flex; flex-direction: column; gap: 18px; max-width: 960px; }
.harness-top-bar { padding: 14px 18px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.harness-default-box { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.harness-default-label { display: flex; flex-direction: column; gap: 2px; }
.harness-default-label strong { font-size: 13.5px; }
.harness-top-actions { display: flex; align-items: center; gap: 8px; }
.harness-group { display: flex; flex-direction: column; gap: 10px; }
.hg-head { display: flex; align-items: center; gap: 8px; }
.hg-head h3 { margin: 0; font-size: 14px; font-weight: 600; }
.hg-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.hg-dot.ready { background: var(--success, #22c55e); }
.hg-dot.warn { background: var(--warning, #f59e0b); }
.hg-dot.muted { background: var(--text-muted); opacity: 0.5; }
.hg-list { padding: 4px 0; display: flex; flex-direction: column; }
.hg-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 16px; border-bottom: 1px solid var(--border-soft); }
.hg-row:last-child { border-bottom: none; }
.hg-main { display: flex; align-items: flex-start; gap: 12px; min-width: 0; flex: 1; }
.hg-info { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
.hg-title-line { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.hg-sub-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hg-test-line { margin-top: 2px; font-weight: 500; }
.hg-test-line.ok { color: var(--success, #22c55e); }
.hg-test-line.err { color: var(--danger, #ef4444); }
.hg-actions { display: flex; align-items: center; gap: 6px; flex: none; flex-wrap: wrap; }
</style>
