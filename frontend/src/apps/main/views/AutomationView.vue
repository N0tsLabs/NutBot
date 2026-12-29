<template>
  <div ref="scrollRef" class="page-view">
    <header class="page-head">
      <div>
        <h2>自动化与扩展</h2>
        <p class="muted small">早晚简报、定时任务、事件规则、流程编排、SKILL.md 技能与 MCP 服务管理</p>
      </div>
      <div class="page-actions">
        <button v-if="tab === 'schedules'" class="btn primary sm" type="button" @click="openCreateSchedule">
          <Plus :size="14" /> 新建定时任务
        </button>
        <button v-else-if="tab === 'rules'" class="btn primary sm" type="button" @click="openCreateRule">
          <Plus :size="14" /> 新建事件规则
        </button>
        <template v-else-if="tab === 'skills'">
          <button class="btn ghost sm" type="button" @click="skillImportOpen = true">导入 SKILL.md</button>
          <button class="btn primary sm" type="button" @click="openCreateSkill">
            <Plus :size="14" /> 新建技能
          </button>
        </template>
        <template v-else-if="tab === 'mcp'">
          <button class="btn ghost sm" type="button" @click="exportMcp">导出 MCP</button>
          <button class="btn primary sm" type="button" @click="openCreateMcp">
            <Plus :size="14" /> 添加 MCP
          </button>
        </template>
        <button class="btn ghost sm" type="button" @click="loadAll">
          <RefreshCw :size="14" /> 刷新
        </button>
      </div>
    </header>

    <div class="tabs">
      <button type="button" class="tab-btn" :class="{ active: tab === 'schedules' }" @click="tab = 'schedules'">
        定时与简报 ({{ schedules.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'rules' }" @click="tab = 'rules'">
        事件规则 ({{ eventRules.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'flows' }" @click="tab = 'flows'">
        流程编排 ({{ flows.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'skills' }" @click="tab = 'skills'">
        技能 ({{ skills.length }})
      </button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'mcp' }" @click="tab = 'mcp'">
        MCP ({{ mcps.length }})
      </button>
    </div>

    <!-- 定时任务与简报 -->
    <div v-if="tab === 'schedules'" class="cards-grid">
      <div class="card p-card" style="grid-column: span 1;">
        <div class="p-head">
          <strong>每日简报与复盘</strong>
          <div style="display:flex; gap:6px;">
            <button class="btn sm" type="button" @click="runBrief('morning')">生成早报</button>
            <button class="btn ghost sm" type="button" @click="runBrief('daily')">生成晚报</button>
          </div>
        </div>
        <div class="briefs-form">
          <UiSwitch v-model="briefs.enabled" size="sm" label="启用自动简报" />
          <div class="brief-row">
            <span class="small muted">周报日期</span>
            <UiSelect
              v-model="briefs.weekly.weekday"
              size="sm"
              style="width:96px; margin-left:auto;"
              :options="Array.from('日一二三四五六').map((day, i) => ({ value: i, label: `周${day}` }))"
            />
          </div>
          <div class="brief-row">
            <UiSwitch v-model="briefs.morning.enabled" size="sm" label="早晨简报" />
            <input v-model="briefs.morning.time" type="time" class="input mono sm-time" placeholder="08:30" />
          </div>
          <div class="brief-row">
            <UiSwitch v-model="briefs.daily.enabled" size="sm" label="每日复盘" />
            <input v-model="briefs.daily.time" type="time" class="input mono sm-time" placeholder="21:00" />
          </div>
          <div class="brief-row">
            <UiSwitch v-model="briefs.weekly.enabled" size="sm" label="每周复盘" />
            <input v-model="briefs.weekly.time" type="time" class="input mono sm-time" placeholder="18:00" />
          </div>
        </div>
        <div class="p-actions">
          <button class="btn primary sm" type="button" @click="saveBriefs">保存简报配置</button>
        </div>
      </div>

      <div v-for="s in schedules" :key="s.id" class="card p-card" :class="{ disabledCard: s.enabled === false }">
        <div class="p-head">
          <div style="display:flex; align-items:center; gap:6px; min-width:0;">
            <span class="status-dot" :class="s.enabled !== false ? 'online' : ''" />
            <strong style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">{{ s.name || s.id }}</strong>
          </div>
          <span class="badge mono">{{ s.cron || s.expr || '定时' }}</span>
        </div>

        <p class="muted small" style="margin:0; line-height:1.45;">
          {{ s.prompt || s.command || s.flowId || s.description || '自动执行任务' }}
        </p>

        <div class="faint small" style="display:flex; gap:8px; flex-wrap:wrap;">
          <span>执行器：{{ executorLabel(s.executor) }}</span>
          <span v-if="s.human">· {{ s.human }}</span>
          <span v-if="s.runs">· 已跑 {{ s.runs }} 次</span>
        </div>

        <div class="p-actions" style="margin-top:auto;">
          <button class="btn ghost sm" type="button" @click="runScheduleNow(s)">立即运行</button>
          <button class="btn ghost sm" type="button" @click="toggleSchedule(s)">
            {{ s.enabled !== false ? '停用' : '启用' }}
          </button>
          <button class="btn ghost sm" type="button" @click="openEditSchedule(s)">编辑</button>
          <button class="btn ghost sm danger-text" type="button" @click="removeSchedule(s)">删除</button>
        </div>
      </div>
    </div>

    <!-- 事件规则 -->
    <div v-else-if="tab === 'rules'" class="cards-grid">
      <div v-if="!eventRules.length" class="card empty-card muted">
        暂无事件规则。可配置当任务完成、收到审批或设备上线时自动触发流程或命令。
      </div>
      <div v-for="(r, idx) in eventRules" :key="r.id || idx" class="card p-card" :class="{ disabledCard: r.enabled === false }">
        <div class="p-head">
          <strong>{{ r.name || r.id || `规则 ${idx + 1}` }}</strong>
          <span class="badge accent">{{ r.event || r.trigger || 'event' }}</span>
        </div>
        <p class="muted small" style="margin:0;">动作：{{ r.action || r.kind || 'notify' }} · {{ r.prompt || r.flowId || r.command || '' }}</p>
        <div class="p-actions" style="margin-top:auto;">
          <button class="btn ghost sm" type="button" @click="toggleRule(idx)">{{ r.enabled !== false ? '停用' : '启用' }}</button>
          <button class="btn ghost sm" type="button" @click="openEditRule(r, idx)">编辑</button>
          <button class="btn ghost sm danger-text" type="button" @click="removeRule(idx)">删除</button>
        </div>
      </div>
    </div>

    <!-- 流程编排（模板与运行记录） -->
    <FlowsPanel v-else-if="tab === 'flows'" />

    <!-- 技能 -->
    <div v-else-if="tab === 'skills'" class="cards-grid">
      <div v-if="!skills.length" class="card empty-card muted">暂无已安装技能，可点击右上角「新建技能」或「导入 SKILL.md」。</div>
      <div v-for="sk in skills" :key="sk.id || sk.name" class="card p-card">
        <div class="p-head">
          <strong>{{ sk.name }}</strong>
          <span class="badge" :class="sk.enabled !== false ? 'success' : ''">
            {{ sk.enabled !== false ? '已启用' : '已停用' }}
          </span>
        </div>
        <p class="muted small" style="margin:0;">{{ sk.description || '无描述' }}</p>
        <div class="p-actions" style="margin-top:auto;">
          <button class="btn ghost sm" type="button" @click="openEditSkill(sk)">编辑</button>
          <button class="btn ghost sm" type="button" @click="exportSkill(sk)">导出</button>
          <button class="btn ghost sm danger-text" type="button" @click="deleteSkill(sk)">删除</button>
        </div>
      </div>
    </div>

    <!-- MCP -->
    <div v-else class="cards-grid">
      <div v-if="!mcps.length" class="card empty-card muted">暂无 MCP 服务，点击右上角「添加 MCP」接入外部工具。</div>
      <div v-for="m in mcps" :key="m.id || m.name" class="card p-card">
        <div class="p-head">
          <strong>{{ m.name || m.id }}</strong>
          <span class="badge accent">{{ m.transport || 'stdio' }}</span>
        </div>
        <div class="faint small mono" style="word-break:break-all;">{{ m.command ? `${m.command} ${(m.args || []).join(' ')}` : m.url }}</div>
        <div class="p-actions" style="margin-top:auto;">
          <span class="badge">{{ m.enabled === false ? '已停用' : m.connected ? '已连接' : '未连接' }}</span>
          <button class="btn ghost sm" type="button" @click="toggleMcp(m)">{{ m.enabled === false ? '启用' : '停用' }}</button>
          <button v-if="!m.builtin" class="btn ghost sm" type="button" @click="openEditMcp(m)">编辑</button>
          <button v-if="!m.builtin" class="btn ghost sm danger-text" type="button" @click="deleteMcp(m)">删除</button>
        </div>
      </div>
    </div>

    <!-- 新建/编辑定时任务弹窗 -->
    <div v-if="modalOpen" class="modal-backdrop" @click.self="modalOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>{{ form.id ? '编辑定时任务' : '新建定时任务' }}</h3>
          <button class="btn ghost sm" type="button" @click="modalOpen = false">关闭</button>
        </div>
        <div class="modal-body">
          <label class="field">
            <span class="small muted">任务名称</span>
            <input v-model="form.name" class="input" placeholder="例如：每日项目巡检" />
          </label>
          <div class="field">
            <span class="small muted">Cron 表达式（分 时 日 月 周）</span>
            <input v-model="form.cron" class="input mono" placeholder="0 9 * * *" />
            <div class="preset-row">
              <button type="button" class="preset-chip" @click="form.cron = '0 9 * * *'">每天 09:00</button>
              <button type="button" class="preset-chip" @click="form.cron = '0 */2 * * *'">每 2 小时</button>
              <button type="button" class="preset-chip" @click="form.cron = '0 18 * * 5'">每周五 18:00</button>
            </div>
          </div>
          <label class="field">
            <span class="small muted">执行方式</span>
            <UiSelect
              v-model="form.executor"
              :options="[
                { value: 'agent', label: '助理 / Agent 对话指令' },
                { value: 'shell', label: '本地命令行脚本（Shell）' },
                { value: 'flow', label: '触发已有流程（Flow）' },
                { value: 'proactive', label: '主动简报（Proactive）' },
              ]"
            />
          </label>
          <label v-if="form.executor === 'shell'" class="field">
            <span class="small muted">Shell 命令</span>
            <input v-model="form.command" class="input mono" placeholder="例如：npm test" />
          </label>
          <label v-else-if="form.executor === 'flow'" class="field">
            <span class="small muted">关联流程 ID</span>
            <UiSelect
              v-model="form.flowId"
              placeholder="请选择流程…"
              :options="flows.map((f) => ({ value: f.id, label: f.name || f.id }))"
            />
          </label>
          <label v-else class="field">
            <span class="small muted">任务指令 / 提示词</span>
            <textarea v-model="form.prompt" class="input" rows="3" placeholder="告诉助理到点要做什么…" />
          </label>
          <UiSwitch v-model="form.enabled" label="启用该定时任务" />
        </div>
        <div class="modal-foot">
          <button class="btn ghost sm" type="button" @click="modalOpen = false">取消</button>
          <button class="btn primary sm" type="button" @click="saveSchedule">保存定时任务</button>
        </div>
      </div>
    </div>

    <!-- 新建/编辑事件规则弹窗 -->
    <div v-if="ruleModalOpen" class="modal-backdrop" @click.self="ruleModalOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>{{ ruleIndex >= 0 ? '编辑事件规则' : '新建事件规则' }}</h3>
          <button class="btn ghost sm" type="button" @click="ruleModalOpen = false">关闭</button>
        </div>
        <div class="modal-body">
          <label class="field">
            <span class="small muted">规则名称</span>
            <input v-model="ruleForm.name" class="input" placeholder="例如：任务失败通知" />
          </label>
          <label class="field">
            <span class="small muted">触发事件</span>
            <UiSelect
              v-model="ruleForm.event"
              :options="eventTypes.map((event) => ({ value: event, label: event }))"
            />
          </label>
          <label class="field">
            <span class="small muted">执行动作类型</span>
            <UiSelect
              v-model="ruleForm.action"
              :options="[
                { value: 'task', label: '启动任务' },
                { value: 'skill', label: '运行技能' },
                { value: 'flow', label: '启动流程' },
                { value: 'notify', label: '仅通知' },
              ]"
            />
          </label>
          <label v-if="ruleForm.action === 'task'" class="field">
            <span class="small muted">任务类型</span>
            <UiSelect
              v-model="ruleForm.executor"
              :options="[
                { value: 'agent', label: '助理指令' },
                { value: 'shell', label: 'Shell 命令' },
              ]"
            />
          </label>
          <label v-if="ruleForm.action === 'skill'" class="field">技能名<input class="input" v-model="ruleForm.skill" /></label>
          <label v-else-if="ruleForm.action === 'task' && ruleForm.executor === 'shell'" class="field">命令<input class="input mono" v-model="ruleForm.command" /></label>
          <label v-else-if="ruleForm.action === 'flow'" class="field">
            <span class="small muted">流程 ID</span>
            <UiSelect
              v-model="ruleForm.flowId"
              placeholder="请选择流程…"
              :options="flows.map((f) => ({ value: f.id, label: f.name || f.id }))"
            />
          </label>
          <label v-else class="field">
            <span class="small muted">指令 / 提示词</span>
            <textarea v-model="ruleForm.prompt" class="input" rows="3" />
          </label>
          <UiSwitch v-model="ruleForm.enabled" label="启用规则" />
        </div>
        <div class="modal-foot">
          <button class="btn ghost sm" type="button" @click="ruleModalOpen = false">取消</button>
          <button class="btn primary sm" type="button" @click="saveRule">保存规则</button>
        </div>
      </div>
    </div>

    <!-- 新建/编辑技能弹窗 -->
    <div v-if="skillModalOpen" class="modal-backdrop" @click.self="skillModalOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>{{ skillForm.editing ? `编辑技能：${skillForm.name}` : '新建技能' }}</h3>
          <button class="btn ghost sm" type="button" @click="skillModalOpen = false">关闭</button>
        </div>
        <div class="modal-body">
          <label class="field">
            <span class="small muted">技能标识（小写英文/数字/连字符）</span>
            <input v-model="skillForm.name" class="input mono" :disabled="skillForm.editing" placeholder="release-check" />
          </label>
          <label class="field">
            <span class="small muted">一句话描述</span>
            <input v-model="skillForm.description" class="input" placeholder="发布前自动检查打包与测试" />
          </label>
          <label class="field">
            <span class="small muted">技能正文（Markdown）</span>
            <textarea v-model="skillForm.body" class="input mono" rows="7" placeholder="写明执行步骤和注意事项…" />
          </label>
        </div>
        <div class="modal-foot">
          <button class="btn ghost sm" type="button" @click="skillModalOpen = false">取消</button>
          <button class="btn primary sm" type="button" @click="saveSkill">保存技能</button>
        </div>
      </div>
    </div>

    <!-- 导入 SKILL.md 弹窗 -->
    <div v-if="skillImportOpen" class="modal-backdrop" @click.self="skillImportOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>导入 SKILL.md</h3>
          <button class="btn ghost sm" type="button" @click="skillImportOpen = false">关闭</button>
        </div>
        <div class="modal-body">
          <textarea
            v-model="skillImportText"
            class="input mono"
            rows="10"
            placeholder="---&#10;name: my-skill&#10;description: 一句话说明&#10;---&#10;&#10;技能正文…"
          />
        </div>
        <div class="modal-foot">
          <button class="btn ghost sm" type="button" @click="skillImportOpen = false">取消</button>
          <button class="btn primary sm" type="button" @click="importSkill">确认导入</button>
        </div>
      </div>
    </div>

    <!-- 添加/编辑 MCP 弹窗 -->
    <div v-if="mcpModalOpen" class="modal-backdrop" @click.self="mcpModalOpen = false">
      <div class="modal card">
        <div class="modal-head">
          <h3>{{ mcpForm.editing ? `编辑 MCP：${mcpForm.name}` : '添加 MCP 服务' }}</h3>
          <button class="btn ghost sm" type="button" @click="mcpModalOpen = false">关闭</button>
        </div>
        <div class="modal-body">
          <label class="field">
            <span class="small muted">服务名称</span>
            <input v-model="mcpForm.name" class="input mono" :disabled="mcpForm.editing" placeholder="filesystem" />
          </label>
          <label class="field">
            <span class="small muted">传输方式</span>
            <UiSelect
              v-model="mcpForm.transport"
              :options="[
                { value: 'stdio', label: 'stdio（本地命令）' },
                { value: 'http', label: 'http（远程 SSE / Streamable HTTP）' },
              ]"
            />
          </label>
          <template v-if="mcpForm.transport === 'stdio'">
            <label class="field">
              <span class="small muted">启动命令</span>
              <input v-model="mcpForm.command" class="input mono" placeholder="npx" />
            </label>
            <label class="field">
              <span class="small muted">参数（每行一个，保留路径里的空格）</span>
              <textarea rows="3" v-model="mcpForm.argsText" class="input mono" placeholder="-y @modelcontextprotocol/server-filesystem D:\work" />
            </label>
          </template>
          <label v-else class="field">
            <span class="small muted">服务 URL</span>
            <input v-model="mcpForm.url" class="input mono" placeholder="http://127.0.0.1:3000/mcp" />
          </label>
        </div>
        <div class="modal-foot">
          <button class="btn ghost sm" type="button" @click="mcpModalOpen = false">取消</button>
          <button class="btn primary sm" type="button" @click="saveMcp">保存并重连</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { RefreshCw, Plus } from 'lucide-vue-next';
import { api } from '../../../services/api.js';
import { toast } from '../../../composables/useToast.js';
import { useKeepScroll } from '../../../composables/useKeepScroll.js';
import { confirmDialog } from '../../../composables/useConfirm.js';
import UiSelect from '../../../components/ui/UiSelect.vue';
import UiSwitch from '../../../components/ui/UiSwitch.vue';
import FlowsPanel from '../../../components/automation/FlowsPanel.vue';

const tab = ref('schedules');
const scrollRef = ref(null);
useKeepScroll(scrollRef);
const schedules = ref([]);
const skills = ref([]);
const mcps = ref([]);
const flows = ref([]);
const eventRules = ref([]);
const eventTypes = ['task.succeeded', 'task.failed', 'task.timeout', 'task.awaiting_approval', 'approval.requested',
  'schedule.failed', 'device.online', 'device.offline', 'webhook.received', 'file.changed'];

const briefs = ref({
  enabled: false,
  morning: { enabled: true, time: '08:30' },
  daily: { enabled: true, time: '21:00' },
  weekly: { enabled: true, time: '18:00', weekday: 5 },
});

const modalOpen = ref(false);
const form = ref({
  id: '', name: '', cron: '0 9 * * *', executor: 'agent', prompt: '', command: '', flowId: '', enabled: true,
});

const ruleModalOpen = ref(false);
const ruleIndex = ref(-1);
const ruleForm = ref({ name: '', event: 'task.failed', action: 'task', executor: 'agent', prompt: '', flowId: '', enabled: true });

const skillModalOpen = ref(false);
const skillForm = ref({ editing: false, name: '', description: '', body: '' });
const skillImportOpen = ref(false);
const skillImportText = ref('');

const mcpModalOpen = ref(false);
const mcpForm = ref({ editing: false, name: '', transport: 'stdio', command: '', argsText: '', url: '' });

function executorLabel(ex) {
  return { agent: '助理指令', shell: '命令行', flow: '流程', proactive: '主动简报' }[ex] || ex || '定时';
}

async function loadAll() {
  const [sc, sk, mc, fl, br, cfg] = await Promise.all([
    api('/api/schedules').catch(() => ({ schedules: [] })),
    api('/api/skills').catch(() => ({ skills: [] })),
    api('/api/mcp').catch(() => ({ servers: [] })),
    api('/api/flows').catch(() => ({ flows: [] })),
    api('/api/briefs').catch(() => null),
    api('/api/config').catch(() => null),
  ]);
  schedules.value = sc.schedules || [];
  skills.value = sk.skills || [];
  mcps.value = mc.servers || mc.mcp || [];
  flows.value = fl.flows || [];
  if (br?.briefs) {
    briefs.value = { ...briefs.value, ...br.briefs };
  }
  if (cfg) {
    eventRules.value = Array.isArray(cfg.eventRules) ? cfg.eventRules : [];
  }
}

async function saveBriefs() {
  try {
    await api('/api/briefs', { method: 'PUT', body: briefs.value });
    toast('早晚简报配置已保存');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

function openCreateSchedule() {
  form.value = { id: '', name: '', cron: '0 9 * * *', executor: 'agent', prompt: '', command: '', flowId: '', enabled: true };
  modalOpen.value = true;
}

function openEditSchedule(s) {
  form.value = {
    id: s.id,
    name: s.name || '',
    cron: s.cron || '0 9 * * *',
    executor: s.executor || 'agent',
    prompt: s.prompt || '',
    command: s.command || '',
    flowId: s.flowId || '',
    enabled: s.enabled !== false,
  };
  modalOpen.value = true;
}

async function saveSchedule() {
  if (!form.value.name.trim()) return toast('请输入任务名称', true);
  try {
    const payload = {
      name: form.value.name.trim(),
      cron: form.value.cron.trim(),
      executor: form.value.executor,
      prompt: form.value.prompt.trim(),
      command: form.value.command.trim(),
      flowId: form.value.flowId.trim(),
      enabled: form.value.enabled,
    };
    if (form.value.id) {
      await api(`/api/schedules/${encodeURIComponent(form.value.id)}`, { method: 'PATCH', body: payload });
      toast('定时任务已更新');
    } else {
      await api('/api/schedules', { method: 'POST', body: payload });
      toast('定时任务已创建');
    }
    modalOpen.value = false;
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function toggleSchedule(s) {
  try {
    await api(`/api/schedules/${encodeURIComponent(s.id)}`, { method: 'PATCH', body: { enabled: s.enabled === false } });
    toast(s.enabled === false ? '已启用定时任务' : '已停用定时任务');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function runScheduleNow(s) {
  try {
    await api(`/api/schedules/${encodeURIComponent(s.id)}/run`, { method: 'POST', body: {} });
    toast(`已立即触发：${s.name || s.id}`);
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeSchedule(s) {
  if (!await confirmDialog('删除定时任务 ' + s.name + '？', { danger: true, confirmText: '删除' })) return;
  try {
    await api(`/api/schedules/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
    toast('已删除定时任务');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function runBrief(kind) {
  try {
    await api('/api/briefs/run', { method: 'POST', body: { kind } });
    toast('已触发简报生成');
  } catch (err) {
    toast(err.message, true);
  }
}

function openCreateRule() {
  ruleIndex.value = -1;
  ruleForm.value = { name: '', event: 'task.failed', action: 'task', executor: 'agent', prompt: '', flowId: '', enabled: true };
  ruleModalOpen.value = true;
}

function openEditRule(r, idx) {
  ruleIndex.value = idx;
  ruleForm.value = {
    ...r,
    name: r.name || '',
    event: r.event || r.trigger || 'task.failed',
    action: r.action || r.kind || 'notify',
    prompt: r.prompt || '',
    flowId: r.flowId || '',
    enabled: r.enabled !== false,
  };
  ruleModalOpen.value = true;
}

async function persistRules(next) {
  await api('/api/config', { method: 'PUT', body: { eventRules: next } });
  eventRules.value = next;
}

async function saveRule() {
  const rule = ruleForm.value;
  if (rule.action === 'flow' && !rule.flowId) return toast('请选择流程', true);
  if (rule.action === 'skill' && !rule.skill?.trim()) return toast('请填写技能名', true);
  if (rule.action === 'task' && !(rule.executor === 'shell' ? rule.command : rule.prompt)?.trim()) return toast('请填写任务内容', true);
  if (!ruleForm.value.name.trim()) return toast('请输入规则名称', true);
  try {
    const next = eventRules.value.slice();
    const item = { ...ruleForm.value, id: ruleIndex.value >= 0 ? (next[ruleIndex.value]?.id || `rule_${Date.now()}`) : `rule_${Date.now()}` };
    if (ruleIndex.value >= 0) next[ruleIndex.value] = item;
    else next.push(item);
    await persistRules(next);
    toast('事件规则已保存');
    ruleModalOpen.value = false;
  } catch (err) {
    toast(err.message, true);
  }
}

async function toggleRule(idx) {
  try {
    const next = eventRules.value.slice();
    next[idx] = { ...next[idx], enabled: next[idx].enabled === false };
    await persistRules(next);
    toast(next[idx].enabled ? '规则已启用' : '规则已停用');
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeRule(idx) {
  if (!await confirmDialog('确定删除这条事件规则？', { danger: true, confirmText: '删除' })) return;
  try {
    const next = eventRules.value.filter((_, i) => i !== idx);
    await persistRules(next);
    toast('事件规则已删除');
  } catch (err) {
    toast(err.message, true);
  }
}

function openCreateSkill() {
  skillForm.value = { editing: false, name: '', description: '', body: '' };
  skillModalOpen.value = true;
}

function openEditSkill(sk) {
  skillForm.value = { editing: true, name: sk.name, description: sk.description || '', body: sk.body || '' };
  skillModalOpen.value = true;
}

async function saveSkill() {
  if (!skillForm.value.name.trim()) return toast('请输入技能名称', true);
  try {
    await api('/api/skills', {
      method: 'PUT',
      body: { name: skillForm.value.name.trim(), description: skillForm.value.description.trim(), body: skillForm.value.body },
    });
    toast('技能已保存');
    skillModalOpen.value = false;
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function importSkill() {
  if (!skillImportText.value.trim()) return toast('请粘贴 SKILL.md 内容', true);
  try {
    await api('/api/skills/import', { method: 'POST', body: { content: skillImportText.value } });
    toast('技能导入成功');
    skillImportText.value = '';
    skillImportOpen.value = false;
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function exportSkill(sk) {
  try {
    const res = await api(`/api/skills/${encodeURIComponent(sk.name)}/export`);
    await navigator.clipboard.writeText(res.content || JSON.stringify(res, null, 2));
    toast(`已复制 ${sk.name} 的 SKILL.md 到剪贴板`);
  } catch (err) {
    toast(err.message, true);
  }
}

async function deleteSkill(sk) {
  if (!await confirmDialog('确定删除技能 ' + sk.name + '？', { danger: true, confirmText: '删除' })) return;
  try {
    await api(`/api/skills?name=${encodeURIComponent(sk.name)}`, { method: 'DELETE' });
    toast(`已删除技能：${sk.name}`);
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function toggleMcp(m) {
  try {
    await api('/api/mcp', { method: 'PUT', body: { name: m.name, enabled: m.enabled === false } });
    await loadAll();
  } catch (err) { toast(err.message, true); }
}
function openCreateMcp() {
  mcpForm.value = { editing: false, name: '', transport: 'stdio', command: '', argsText: '', url: '' };
  mcpModalOpen.value = true;
}

function openEditMcp(m) {
  mcpForm.value = {
    editing: true,
    name: m.name || m.id,
    transport: m.transport || 'stdio',
    command: m.command || '',
    argsText: Array.isArray(m.args) ? m.args.join('\n') : '',
    url: m.url || '',
  };
  mcpModalOpen.value = true;
}

async function saveMcp() {
  if (!mcpForm.value.name.trim()) return toast('请输入 MCP 服务名称', true);
  try {
    const body = {
      name: mcpForm.value.name.trim(),
      transport: mcpForm.value.transport,
      ...(mcpForm.value.transport === 'stdio'
        ? { command: mcpForm.value.command.trim(), args: mcpForm.value.argsText.split(/\r?\n/).filter(Boolean) }
        : { url: mcpForm.value.url.trim() }),
    };
    await api('/api/mcp', { method: 'PUT', body });
    toast('MCP 服务已保存');
    mcpModalOpen.value = false;
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function deleteMcp(m) {
  if (!await confirmDialog('确定移除 MCP 服务 ' + m.name + '？', { danger: true, confirmText: '移除' })) return;
  try {
    await api(`/api/mcp?name=${encodeURIComponent(m.name || m.id)}`, { method: 'DELETE' });
    toast(`已删除 MCP：${m.name || m.id}`);
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function exportMcp() {
  try {
    const { ok, ...config } = await api('/api/mcp/export');
    await navigator.clipboard.writeText(JSON.stringify(config, null, 2));
    toast('已复制 MCP 配置 JSON 到剪贴板');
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
.page-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.tabs { display: flex; gap: 6px; border-bottom: 1px solid var(--border-soft); padding-bottom: 10px; margin-bottom: 16px; }
.tab-btn { padding: 6px 13px; border-radius: var(--radius-sm); font-size: 13px; color: var(--text-secondary); }
.tab-btn.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 12px; }
.p-card { padding: 15px; display: flex; flex-direction: column; gap: 8px; }
.p-card.disabledCard { opacity: 0.65; }
.p-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.p-actions { display: flex; justify-content: flex-end; gap: 6px; flex-wrap: wrap; }
.briefs-form { display: flex; flex-direction: column; gap: 6px; }
.brief-row { display: flex; align-items: center; gap: 8px; }
.sm-time { width: 82px; padding: 3px 6px; margin-left: auto; }
.danger-text { color: #ef4444; }
.empty-card { grid-column: 1 / -1; padding: 40px; text-align: center; }
.modal-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); display: grid; place-items: center; z-index: 60; padding: 16px; }
.modal { width: 100%; max-width: 500px; max-height: 86vh; overflow-y: auto; padding: 18px; display: flex; flex-direction: column; gap: 14px; }
.modal-head { display: flex; align-items: center; justify-content: space-between; }
.modal-head h3 { margin: 0; font-size: 16px; }
.modal-body { display: flex; flex-direction: column; gap: 10px; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.preset-row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
.preset-chip { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--border); color: var(--text-secondary); }
.preset-chip:hover { border-color: var(--accent); color: var(--accent); }
.switch-row { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
</style>
