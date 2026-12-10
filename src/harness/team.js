/**
 * 团队：固定员工。
 *
 * 员工不是「人格副本」，而是任务执行者的能力边界：
 *   - 岗位说明（instructions）决定它怎么想；
 *   - 默认模型（model）决定它用哪个模型；
 *   - 工具白名单（tools）决定它能做什么；
 *   - 默认轮次（maxRounds）决定它有多少预算。
 *
 * 所有员工都写在共享状态 team/<id> 里，跟随 op log 同步到所有设备。
 * 主对话永远由主助理负责；员工只在任务会话里执行。
 */
import { N0tsError } from '../core/errors.js';
import { randomId } from '../core/ids.js';
import { workerDefinition, workerLabel } from './workers/registry.js';

export const TEAM_PREFIX = 'team/';
export const GENERAL_EMPLOYEE_ID = 'general';

/** 员工编辑器里的工具选项；后端只按名字过滤，MCP 额外用 "mcp" 开关。 */
export const TEAM_TOOL_CATALOG = [
  { name: 'read_file', label: '读文件' },
  { name: 'write_file', label: '写文件' },
  { name: 'edit_file', label: '精确编辑' },
  { name: 'run', label: '跑命令' },
  { name: 'grep', label: '搜索内容' },
  { name: 'glob', label: '找文件' },
  { name: 'browser', label: '浏览器' },
  { name: 'phone', label: '手机操作' },
  { name: 'spawn_subagent', label: '开子 Agent' },
  { name: 'memory_write', label: '写记忆' },
  { name: 'mcp', label: 'MCP 工具' },
];

/** 任务会话必需的工具：角色白名单不能把它们过滤掉，否则任务无法验收。 */
export const CORE_TASK_TOOLS = [
  'finish_task',
  'report_progress',
  'spawn_subagent',
  'wait_subagents',
  'review_subagent',
  'read_subagent',
  'message_subagent',
  'todo_write',
];

const FALLBACKS = new Set(['none', 'same-provider', 'default']);
const MAX_INSTRUCTIONS = 8000;
const MAX_NAME = 40;
const MAX_ROLE = 40;
const MAX_TOOLS = 60;

/**
 * 内置岗位模板。招聘员工时用它们填充初值，但保存后就是独立员工，
 * 之后可以自由改提示词、模型和工具。
 */
export const TEAM_PRESETS = {
  general: {
    name: '通用执行',
    label: '通用',
    role: '通用',
    avatar: '⚙️',
    color: '#a9a9a9',
    whenToUse: '没有专门员工适合时兜底',
    instructions: '你负责把任务做完。先了解现状，再动手；改完必须验证。只改和任务相关的文件，不要顺手重构。',
    model: null,
    modelTier: 'default',
    fallback: 'default',
    temperature: 0.2,
    tools: null,
    maxRounds: 20,
  },
  developer: {
    name: '小码',
    label: '开发工程师',
    role: '开发工程师',
    avatar: '🧑‍💻',
    color: '#878787',
    whenToUse: '写后端、改脚本、修 bug、跑测试、做自动化',
    instructions: '你负责工程实现。先读代码和约定，再小步修改；改完必须跑测试或做可验证的检查。只改和任务相关的文件，不要顺手重构。',
    model: null,
    modelTier: 'default',
    fallback: 'same-provider',
    temperature: 0.2,
    tools: ['read_file', 'write_file', 'edit_file', 'run', 'grep', 'glob', 'browser'],
    maxRounds: 24,
  },
  chores: {
    name: '小勤',
    label: '杂务助理',
    role: '杂务',
    avatar: '🧹',
    color: '#a3a3a3',
    whenToUse: '整理文件、下载资料、查天气、写清单、跑腿类日常杂务',
    instructions: '你负责日常杂务。动作要快、结果要清楚；能一步做完就一步做完。涉及删除、付款、发送给他人时必须先问。',
    model: null,
    modelTier: 'cheap',
    fallback: 'same-provider',
    temperature: 0.3,
    tools: ['read_file', 'write_file', 'edit_file', 'run', 'grep', 'glob', 'browser'],
    maxRounds: 12,
  },
  frontend: {
    name: '小王',
    label: '前端工程师',
    role: '前端工程师',
    avatar: '💻',
    color: '#878787',
    whenToUse: '写页面、改组件、修样式、跑前端测试',
    instructions: '你负责前端实现。先读现有组件和样式约定，优先复用；改完必须跑构建和测试。只改和任务相关的文件，不要顺手重构。',
    model: null,
    fallback: 'none',
    temperature: 0.2,
    tools: ['read_file', 'write_file', 'edit_file', 'run', 'grep', 'glob'],
    maxRounds: 24,
  },
  designer: {
    name: '小绘',
    label: 'UI 设计师',
    role: 'UI 设计师',
    avatar: '🎨',
    color: '#898989',
    whenToUse: '视觉方案、SVG、设计稿、配色',
    instructions: '你负责视觉与交互设计。先确认目标和风格，再给出 2-3 个可落地的方案。输出 SVG 时保证坐标和颜色可直接使用；不要改业务逻辑。',
    model: null,
    fallback: 'none',
    temperature: 0.4,
    tools: ['read_file', 'write_file', 'browser'],
    maxRounds: 16,
  },
  reviewer: {
    name: '老张',
    label: '审查员',
    role: '审查员',
    avatar: '🔍',
    color: '#aaaaaa',
    whenToUse: '看 diff、跑测试、验收便宜模型的活',
    instructions: '你负责验收。逐条对照验收标准检查证据，不通过就写清楚要改什么；不要自己改代码。',
    model: null,
    fallback: 'none',
    temperature: 0.1,
    tools: ['read_file', 'grep', 'glob', 'run'],
    maxRounds: 12,
  },
  researcher: {
    name: '小研',
    label: '调研员',
    role: '调研员',
    avatar: '🧭',
    color: '#a3a3a3',
    whenToUse: '查资料、对比方案、读文档',
    instructions: '你负责调研。优先读一手资料，给出对比表、结论和来源；不要编造链接。',
    model: null,
    fallback: 'none',
    temperature: 0.3,
    tools: ['read_file', 'grep', 'glob', 'browser'],
    maxRounds: 16,
  },
};

function text(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function bool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeColor(value, fallback) {
  const color = String(value || '').trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function normalizeModel(value) {
  if (!value || typeof value !== 'object') return null;
  const provider = text(value.provider, 120);
  const model = text(value.model || value.id, 160);
  if (!provider || !model) return null;
  const label = text(value.label || value.name, 160) || model;
  return { provider, model, label };
}

function normalizeTools(value) {
  if (value === null || value === undefined) return null;
  const list = Array.isArray(value) ? value : [];
  return [...new Set(list.map((item) => text(item, 100)).filter(Boolean))].slice(0, MAX_TOOLS);
}

/** 员工默认引擎：auto / builtin / 具体引擎 id。 */
function normalizeEngine(value) {
  const id = text(value, 40).toLowerCase();
  if (!id || id === 'auto') return 'auto';
  if (id === 'builtin' || id === 'internal') return 'builtin';
  return workerDefinition(id)?.id || 'auto';
}

/** 把任意来源的员工数据收敛成稳定结构；旧数据或模型手写的字段也不会把界面弄崩。 */
export function normalizeEmployee(value = {}, existing = null) {
  const base = existing ? { ...existing } : {};
  const has = (key) => value && Object.prototype.hasOwnProperty.call(value, key);
  const merged = { ...base, ...value };
  const id = text(merged.id || base.id || randomId('emp', 8), 40);
  const name = text(merged.name || base.name || '未命名员工', MAX_NAME);
  const role = text(merged.role || base.role || '通用', MAX_ROLE);
  const fallback = FALLBACKS.has(merged.fallback) ? merged.fallback : (base.fallback || 'none');
  const temperatureRaw = Number(merged.temperature);
  const temperature = Number.isFinite(temperatureRaw)
    ? Math.max(0, Math.min(1, temperatureRaw))
    : (Number.isFinite(Number(base.temperature)) ? Number(base.temperature) : 0.2);
  const maxRoundsRaw = Number(merged.maxRounds);
  const maxRounds = Math.max(1, Math.min(60, Number.isFinite(maxRoundsRaw) ? maxRoundsRaw : (Number(base.maxRounds) || 20)));
  return {
    id,
    name,
    role,
    avatar: text(merged.avatar || base.avatar || '🙂', 8),
    color: normalizeColor(merged.color || base.color, '#aaaaaa'),
    whenToUse: text(merged.whenToUse ?? base.whenToUse ?? '', 300),
    instructions: text(merged.instructions ?? base.instructions ?? '', MAX_INSTRUCTIONS),
    model: normalizeModel(has('model') ? value.model : (base.model || null)),
    modelTier: ['none', 'cheap', 'default', 'strong'].includes(merged.modelTier)
      ? merged.modelTier
      : (base.modelTier || 'default'),
    engine: normalizeEngine(has('engine') ? value.engine : (base.engine || 'auto')),
    engineModel: text(has('engineModel') ? value.engineModel : (base.engineModel || ''), 160),
    fallback,
    temperature,
    tools: normalizeTools(has('tools') ? value.tools : (base.tools ?? null)),
    memory: 'shared',
    maxRounds,
    enabled: bool(merged.enabled, base.enabled !== false),
    builtin: Boolean(base.builtin || merged.builtin),
    createdAt: merged.createdAt || base.createdAt || new Date().toISOString(),
    updatedAt: merged.updatedAt || base.updatedAt || new Date().toISOString(),
  };
}

/** 给 UI / API 用的公开视图；目前没有密钥类字段，保持和存储同构。 */
export function publicEmployee(employee) {
  return { ...employee };
}

export class TeamService {
  /**
   * @param {{ core: any, logger?: any }} options
   */
  constructor({ core, logger }) {
    this.core = core;
    this.logger = logger;
  }

  ensure() {
    const builtins = [
      [GENERAL_EMPLOYEE_ID, 'general'],
      ['developer', 'developer'],
      ['designer', 'designer'],
      ['chores', 'chores'],
    ];
    for (const [id, preset] of builtins) {
      if (this.get(id)) continue;
      const employee = normalizeEmployee({
        ...TEAM_PRESETS[preset],
        id,
        builtin: true,
        createdAt: new Date().toISOString(),
      });
      this.core.state.set(`${TEAM_PREFIX}${employee.id}`, employee);
    }
  }

  get(id) {
    const key = `${TEAM_PREFIX}${String(id || '')}`;
    const value = this.core.state.get(key, null);
    if (!value || typeof value !== 'object') return null;
    return normalizeEmployee(value);
  }

  general() {
    return this.get(GENERAL_EMPLOYEE_ID);
  }

  list({ includeDisabled = true } = {}) {
    const employees = this.core.state
      .keys(TEAM_PREFIX)
      .map((key) => this.core.state.get(key, null))
      .filter((value) => value && typeof value === 'object')
      .map((value) => normalizeEmployee(value))
      .filter((employee) => includeDisabled || employee.enabled);
    employees.sort((left, right) => {
      if (left.id === GENERAL_EMPLOYEE_ID) return -1;
      if (right.id === GENERAL_EMPLOYEE_ID) return 1;
      return left.createdAt.localeCompare(right.createdAt) || left.name.localeCompare(right.name, 'zh-CN');
    });
    return employees;
  }

  /**
   * 按 id / 名字 / 岗位找员工。显式指定 id 找不到时抛错；
   * 只是角色提示（例如子 Agent 传 role="调研"）找不到则返回 null，由调用方兜底。
   */
  resolve(ref, { fallback = null, strict = false } = {}) {
    const query = text(ref, 80);
    if (!query) return fallback;
    const employees = this.list({ includeDisabled: false });
    const exact = employees.find((employee) => employee.id === query);
    if (exact) return exact;
    // 同名/同岗位时优先用户自己创建的员工，内置模板只做兜底。
    const namedCustom = employees.find((employee) => !employee.builtin && employee.name === query);
    const named = namedCustom || employees.find((employee) => employee.name === query);
    if (named) return named;
    const roleCustom = employees.find((employee) => !employee.builtin && employee.role === query);
    const role = roleCustom || employees.find((employee) => employee.role === query);
    if (role) return role;
    const partial = employees.find((employee) => !employee.builtin && (
      employee.name.includes(query) || employee.role.includes(query) || employee.whenToUse.includes(query)
    )) || employees.find((employee) => (
      employee.name.includes(query) || employee.role.includes(query) || employee.whenToUse.includes(query)
    ));
    if (partial) return partial;
    if (strict) {
      throw new N0tsError(`没有找到员工「${query}」。可用员工：${employees.map((employee) => `${employee.name}（${employee.role}）`).join('、')}`, {
        code: 'employee_not_found',
        status: 404,
      });
    }
    return fallback;
  }

  create(input = {}, { actor = 'user' } = {}) {
    const preset = TEAM_PRESETS[text(input.preset, 40)] || null;
    // 工具调用/表单里没填的字段是 undefined；不能让它覆盖模板的初值。
    const provided = Object.fromEntries(Object.entries(input || {}).filter(([, value]) => value !== undefined));
    const base = preset ? { ...preset, ...provided } : provided;
    const id = text(base.id, 40) || randomId('emp', 8);
    if (this.get(id)) throw new N0tsError(`员工 ID「${id}」已经存在`, { code: 'employee_exists', status: 409 });
    const employee = normalizeEmployee({
      ...base,
      id,
      builtin: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    this.core.state.set(`${TEAM_PREFIX}${employee.id}`, employee);
    this.audit(actor, 'employee.create', employee);
    this.core.kick?.();
    return employee;
  }

  update(id, patch = {}, { actor = 'user' } = {}) {
    const current = this.get(id);
    if (!current) throw new N0tsError('员工不存在', { code: 'employee_not_found', status: 404 });
    const employee = normalizeEmployee({ ...patch, id: current.id }, current);
    // 内置的通用执行必须保持启用，否则旧任务和无明确指派的派活会没有兜底。
    if (employee.builtin && employee.id === GENERAL_EMPLOYEE_ID) employee.enabled = true;
    employee.updatedAt = new Date().toISOString();
    this.core.state.set(`${TEAM_PREFIX}${employee.id}`, employee);
    this.audit(actor, 'employee.update', employee, { fields: Object.keys(patch || {}) });
    this.core.kick?.();
    return employee;
  }

  remove(id, { actor = 'user' } = {}) {
    const employee = this.get(id);
    if (!employee) throw new N0tsError('员工不存在', { code: 'employee_not_found', status: 404 });
    if (employee.id === GENERAL_EMPLOYEE_ID || employee.builtin) {
      throw new N0tsError('内置员工不能删除，可以停用或改名', { code: 'employee_builtin', status: 400 });
    }
    const active = (this.core.sessions?.list?.().allTasks || [])
      .filter((task) => task.employeeId === employee.id && !['done', 'cancelled'].includes(task.status));
    if (active.length) {
      throw new N0tsError(`「${employee.name}」还有 ${active.length} 个任务没结束，先等它们完成或改派`, {
        code: 'employee_busy',
        status: 409,
      });
    }
    this.core.state.remove(`${TEAM_PREFIX}${employee.id}`);
    this.audit(actor, 'employee.remove', employee);
    this.core.kick?.();
    return { ok: true, id: employee.id };
  }

  /** 员工默认执行引擎；auto 表示由任务/设置决定，builtin 表示 NutBot 内置。 */
  engineFor(employee) {
    return employee?.engine || 'auto';
  }

  engineLabel(employee) {
    const id = this.engineFor(employee);
    if (!id || id === 'auto') return '自动';
    return id === 'builtin' ? '内置' : workerLabel(id);
  }

  engineReady(employee) {
    const id = this.engineFor(employee);
    if (!id || id === 'auto' || id === 'builtin') return true;
    return this.core.workers?.available?.(id) !== false;
  }

  /** 员工默认模型；没有显式绑定就跟随主助理默认模型。 */
  modelFor(employee) {
    const config = this.core.state.models?.() || {};
    const binding = employee?.model;
    if (binding?.provider && binding?.model) return { ...binding };
    if (employee?.modelTier === 'cheap') {
      const cheap = this.cheapModel(config);
      if (cheap) return cheap;
    }
    if (config.default?.provider && config.default?.model) {
      return {
        provider: config.default.provider,
        model: config.default.model,
        label: config.default.label || config.default.model,
      };
    }
    return null;
  }

  /** 从已配置的模型里挑一个“便宜档”，用于杂务等低价值任务。 */
  cheapModel(config = null) {
    const models = config || this.core.state.models?.() || {};
    const preferredProviders = ['deepseek', 'moonshotai', 'zhipuai', 'siliconflow', 'alibaba', 'openai', 'anthropic'];
    const cheapWords = /(flash|mini|haiku|small|cheap|lite|fast|air|nano|turbo|qwen.*flash|glm.*flash)/i;
    const expensiveWords = /(pro|max|opus|ultra|reasoning|thinking|o3|o4|sonnet|gpt-5|gpt-6)/i;
    const candidates = [];
    for (const [provider, conf] of Object.entries(models.providers || {})) {
      if (!conf?.apiKey) continue;
      const rank = preferredProviders.indexOf(provider);
      for (const model of conf.models || []) {
        const id = String(model.id || '');
        const name = String(model.name || id);
        let score = rank >= 0 ? rank * 10 : 100;
        if (cheapWords.test(`${id} ${name}`)) score -= 20;
        if (expensiveWords.test(`${id} ${name}`)) score += 30;
        score += Math.min(20, id.length / 8);
        candidates.push({ provider, model: id, label: name, score });
      }
    }
    candidates.sort((left, right) => left.score - right.score);
    const best = candidates[0];
    return best ? { provider: best.provider, model: best.model, label: best.label } : null;
  }

  /** 模型绑定写成 provider/model，方便会话列表和任务卡展示。 */
  modelKey(employee) {
    const model = this.modelFor(employee);
    return model ? `${model.provider}/${model.model}` : '';
  }

  /** 优先用供应商配置里的显示名，其次用绑定自带的 label，最后退回模型 id。 */
  modelLabelFor(binding) {
    if (!binding?.provider || !binding?.model) return '';
    const provider = this.core.state.models?.().providers?.[binding.provider];
    const model = (provider?.models || []).find((item) => item.id === binding.model);
    if (model?.name) return model.name;
    if (binding.label && binding.label !== binding.model) return binding.label;
    return binding.label || binding.model;
  }

  /** 任务会话的岗位提示词；主对话不注入。 */
  prompt(employee) {
    if (!employee) return '';
    return [
      `当前岗位：${employee.role}（${employee.name}）。`,
      employee.whenToUse ? `你适合处理：${employee.whenToUse}。` : '',
      employee.instructions ? `岗位要求：\n${employee.instructions}` : '',
      '你是「坚果」派出的执行 Agent；对外仍然是同一个助理，不要声称自己是另一个人。',
    ].filter(Boolean).join('\n').slice(0, MAX_INSTRUCTIONS);
  }

  /**
   * 按员工工具白名单裁剪工具。null = 不限制；数组 = 只允许列出的工具。
   * 任务验收必需的工具始终保留；MCP 工具默认随白名单一起收口。
   */
  filterTools(tools = {}, employee = null) {
    if (!employee || employee.tools === null) return tools;
    const allow = new Set([...employee.tools, ...CORE_TASK_TOOLS]);
    const filtered = {};
    for (const [name, tool] of Object.entries(tools)) {
      if (allow.has(name) || (name.startsWith('mcp_') && allow.has('mcp'))) {
        filtered[name] = tool;
      }
    }
    return filtered;
  }

  /** 当前员工正在跑的任务，给 API / 办公室用。 */
  workload(employeeId, sessions = null) {
    const source = Array.isArray(sessions)
      ? sessions
      : (sessions?.allTasks || sessions?.tasks || this.core.sessions?.list?.().allTasks || []);
    const tasks = source
      .filter((task) => task.employeeId === employeeId && !task.archived);
    return {
      total: tasks.length,
      running: tasks.filter((task) => task.status === 'running').length,
      queued: tasks.filter((task) => task.status === 'idle').length,
      review: tasks.filter((task) => ['review', 'waiting'].includes(task.status)).length,
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        rounds: task.rounds,
        maxRounds: task.maxRounds,
        lastLine: task.lastLine,
        model: task.model,
        modelLabel: task.modelLabel,
      })),
    };
  }

  snapshot({ sessions = null } = {}) {
    return this.list({ includeDisabled: true }).map((employee) => {
      const engine = this.engineFor(employee);
      const worker = engine && engine !== 'auto' && engine !== 'builtin'
        ? this.core.workers?.status?.(engine)
        : null;
      return {
        ...publicEmployee(employee),
        modelLabel: this.modelLabelFor(this.modelFor(employee)),
        engineLabel: this.engineLabel(employee),
        engineReady: this.engineReady(employee),
        engineVersion: worker?.version || '',
        workload: this.workload(employee.id, sessions),
      };
    });
  }

  audit(actor, action, employee, extra = {}) {
    this.core.audit?.append?.({
      actor,
      action,
      target: employee.id,
      detail: {
        name: employee.name,
        role: employee.role,
        model: employee.model ? `${employee.model.provider}/${employee.model.model}` : null,
        ...extra,
      },
    });
  }
}
