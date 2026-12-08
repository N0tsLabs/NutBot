/**
 * 决策圆桌：让多个模型独立判断，再互相挑错，最后由裁判收敛。
 *
 * 这不是“群聊”：每个席位只拿到简要背景，第一轮互不可见；第二轮才看到匿名意见。
 * 席位是临时的，不会创建员工，也不会改动员工绑定的模型。
 */
import { N0tsError } from '../core/errors.js';
import { chatCompletion, loadCatalog, mergeProviders } from './models.js';

const ROLES = [
  {
    id: 'solution',
    name: '方案派',
    system: '你负责提出最可行的方案。先给结论，再给理由；不要为了周全而列一堆不落地的选项。',
  },
  {
    id: 'risk',
    name: '风险派',
    system: '你负责挑错。重点找反例、不可逆后果、被忽略的约束；不要为了反对而反对。',
  },
  {
    id: 'execution',
    name: '落地派',
    system: '你负责落地。重点看成本、时间、依赖、执行顺序和失败后的退路。',
  },
  {
    id: 'user',
    name: '用户视角',
    system: '你代表用户本人。重点看这是否符合用户的偏好、长期利益和可接受的风险。',
  },
];

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function todayKey() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function normalizeUsage(usage) {
  const input = Number(usage?.input ?? usage?.prompt_tokens ?? usage?.input_tokens ?? 0) || 0;
  const output = Number(usage?.output ?? usage?.completion_tokens ?? usage?.output_tokens ?? 0) || 0;
  const total = Number(usage?.total_tokens ?? usage?.total ?? input + output) || input + output;
  return { input, output, total };
}

function modelKey(item) {
  return `${item.provider}/${item.model}`;
}

function parseJsonObject(text) {
  const raw = String(text || '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** JSON 被截断时，从文本里抠出字段，避免把整段 JSON 当成结论显示。 */
function extractJsonString(raw, key) {
  const marker = `"${key}"`;
  let index = String(raw || '').indexOf(marker);
  if (index < 0) return '';
  index = String(raw).indexOf(':', index + marker.length);
  if (index < 0) return '';
  index = String(raw).indexOf('"', index + 1);
  if (index < 0) return '';
  const text = String(raw);
  let out = '';
  for (let i = index + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\') {
      const next = text[i + 1];
      out += next === 'n' || next === 't' ? ' ' : (next || '');
      i += 1;
      continue;
    }
    if (ch === '"') break;
    out += ch;
  }
  return out.trim();
}

function extractJsonReasons(raw) {
  const text = String(raw || '');
  const start = text.indexOf('"reasons"');
  if (start < 0) return [];
  const open = text.indexOf('[', start);
  if (open < 0) return [];
  let tail = text.slice(open + 1);
  const close = tail.indexOf(']');
  if (close >= 0) tail = tail.slice(0, close);
  for (const stopKey of ['"risk"', '"confidence"']) {
    const at = tail.indexOf(stopKey);
    if (at >= 0) tail = tail.slice(0, at);
  }
  return [...tail.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
    .map((match) => match[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 3);
}

function seatConfidence(value) {
  return ['high', 'medium', 'low'].includes(value) ? value : 'medium';
}

export class RoundtableService {
  constructor({ core, logger }) {
    this.core = core;
    this.logger = logger;
  }

  config() {
    return this.core.state.roundtable();
  }

  /** 当前已配置 Key 的模型，供配置页和自动挑选使用。 */
  async models() {
    const config = this.core.state.models?.() || {};
    let catalog = { providers: [] };
    try {
      const loaded = await loadCatalog({ cacheFile: this.core.paths?.catalog, logger: this.logger });
      catalog = loaded.catalog || catalog;
    } catch {
      /* 目录拉不到时退回已保存的模型 */
    }
    const merged = mergeProviders(catalog, config);
    const out = [];
    const seen = new Set();
    for (const provider of merged) {
      const conf = config.providers?.[provider.id] || {};
      if (!conf.apiKey) continue;
      for (const model of provider.models || []) {
        const id = String(model.id || '').trim();
        if (!id) continue;
        const key = `${provider.id}/${id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          provider: provider.id,
          providerName: provider.name || conf.name || provider.id,
          model: id,
          label: model.name || id,
        });
      }
    }
    return out;
  }

  usageToday() {
    const stored = this.core.state.get('roundtable/usage', {}) || {};
    const date = todayKey();
    if (stored.date !== date) return { date, tokens: 0, runs: 0 };
    return {
      date,
      tokens: Number(stored.tokens) || 0,
      runs: Number(stored.runs) || 0,
    };
  }

  recordUsage(tokens) {
    const today = this.usageToday();
    const next = {
      date: today.date,
      tokens: today.tokens + Math.max(0, Number(tokens) || 0),
      runs: today.runs + 1,
      updatedAt: new Date().toISOString(),
    };
    this.core.state.set('roundtable/usage', next);
    return next;
  }

  async availableSelection(selection) {
    const available = await this.models();
    const byKey = new Map(available.map((item) => [modelKey(item), item]));
    const picked = [];
    const seen = new Set();
    for (const item of Array.isArray(selection) ? selection : []) {
      const text = typeof item === 'string' ? item : '';
      const provider = String(item?.provider || (text ? text.split('/')[0] : '')).trim();
      const model = String(item?.model || (text ? text.split('/').slice(1).join('/') : '')).trim();
      const key = `${provider}/${model}`;
      if (!provider || !model || seen.has(key)) continue;
      const hit = byKey.get(key);
      if (!hit) continue;
      seen.add(key);
      picked.push({ ...hit, label: String(item?.label || hit.label || model).slice(0, 160) });
    }
    return picked;
  }

  /** 没有手动选择时，优先每个供应商挑一个，保证模型来源尽量不同。 */
  async autoPick(count) {
    const available = await this.models();
    const byProvider = new Map();
    for (const item of available) {
      if (!byProvider.has(item.provider)) byProvider.set(item.provider, []);
      byProvider.get(item.provider).push(item);
    }
    const picked = [];
    const seen = new Set();
    for (const items of byProvider.values()) {
      const item = items[0];
      if (!item || seen.has(modelKey(item))) continue;
      picked.push(item);
      seen.add(modelKey(item));
      if (picked.length >= count) return picked;
    }
    for (const item of available) {
      if (seen.has(modelKey(item))) continue;
      picked.push(item);
      seen.add(modelKey(item));
      if (picked.length >= count) break;
    }
    return picked;
  }

  async pickJudge(participants) {
    const cfg = this.config();
    const available = await this.models();
    if (cfg.judge) {
      const hit = available.find((item) => modelKey(item) === modelKey(cfg.judge));
      if (hit) return hit;
    }
    const config = this.core.state.models?.() || {};
    const def = config.default;
    if (def?.provider && def?.model) {
      const hit = available.find((item) => modelKey(item) === `${def.provider}/${def.model}`);
      if (hit) return hit;
    }
    return participants[0] || null;
  }

  async callModel(model, system, messages, maxTokens) {
    const config = this.core.state.models?.() || {};
    const conf = config.providers?.[model.provider] || {};
    if (!conf.apiKey) {
      throw new N0tsError(`模型「${model.label}」的供应商还没有 API Key`, {
        code: 'roundtable_no_key',
        status: 400,
      });
    }
    const provider = {
      id: model.provider,
      name: conf.name || model.providerName || model.provider,
      kind: conf.kind || '',
      baseURL: conf.baseURL || '',
    };
    const result = await chatCompletion({
      provider,
      apiKey: conf.apiKey,
      baseURL: conf.baseURL || '',
      model: model.model,
      system,
      messages,
      maxTokens,
      temperature: 0.25,
      timeoutMs: 60_000,
    });
    const text = String(result?.text || '').trim();
    if (!text) throw new N0tsError(`模型「${model.label}」没有返回内容`, { code: 'roundtable_empty', status: 502 });
    return {
      text: text.slice(0, 4000),
      usage: normalizeUsage(result?.usage),
    };
  }

  /** 给下一轮和裁判看的紧凑版；解析失败时退回原文。 */
  describe(entry) {
    const reasons = Array.isArray(entry.reasons) && entry.reasons.length ? `理由：${entry.reasons.join('；')}` : '';
    const risk = entry.risk ? `风险：${entry.risk}` : '';
    const parts = [entry.recommendation, reasons, risk].filter(Boolean);
    return (parts.length ? parts.join('；') : String(entry.text || '')).slice(0, 1800);
  }

  brief(question, context, options, stakes) {
    return [
      `问题：${question}`,
      context ? `背景：${context}` : '',
      Array.isArray(options) && options.length
        ? `候选方案：\n${options.map((item, index) => `${index + 1}. ${item}`).join('\n')}`
        : '',
      `风险等级：${stakes}`,
      '只根据已知信息判断；缺少的信息要明确说缺什么，不要编造事实。',
    ].filter(Boolean).join('\n');
  }

  seatSystem(role) {
    return [
      `你是决策圆桌中的「${role.name}」。`,
      role.system,
      '独立判断，不要迎合其他人。只输出一个 JSON 对象，不要 Markdown：',
      '{"recommendation":"一句话结论","reasons":["理由1","理由2"],"risk":"最大风险","confidence":"high|medium|low"}',
      'recommendation 不超过 60 字，每条理由不超过 40 字，risk 不超过 60 字。',
    ].join('\n');
  }

  /** 席位输出尽量结构化；模型不听话或被截断时，仍然给卡片可用字段。 */
  parseSeatOutput(text) {
    const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    const parsed = parseJsonObject(raw);
    if (parsed) {
      return {
        recommendation: String(parsed.recommendation || parsed.conclusion || '').trim().slice(0, 1000),
        reasons: (Array.isArray(parsed.reasons) ? parsed.reasons : [])
          .map((item) => String(item).slice(0, 500))
          .filter(Boolean)
          .slice(0, 3),
        risk: String(parsed.risk || '').trim().slice(0, 500),
        confidence: seatConfidence(parsed.confidence),
      };
    }
    // 输出被 maxTokens 截断时 JSON 不完整：按字段抠，不要把整段 JSON 塞进卡片。
    const recommendation = extractJsonString(raw, 'recommendation') || extractJsonString(raw, 'conclusion');
    if (recommendation) {
      return {
        recommendation: recommendation.slice(0, 1000),
        reasons: extractJsonReasons(raw),
        risk: extractJsonString(raw, 'risk').slice(0, 500),
        confidence: seatConfidence(extractJsonString(raw, 'confidence')),
      };
    }
    const lines = raw.split(/\n+/).map((line) => line.replace(/^[-*\d.\s]+/, '').trim()).filter(Boolean);
    return {
      recommendation: (lines[0] || raw).slice(0, 1000),
      reasons: [],
      risk: '',
      confidence: 'medium',
    };
  }

  critiqueSystem(role) {
    return [
      `你是决策圆桌中的「${role.name}」。`,
      '现在看到其他席位的匿名意见。不要重复自己的观点，重点指出：',
      '1. 你不同意的最强一点',
      '2. 对方可能忽略了什么',
      '3. 你是否改变结论（改变/不改变，并说明）',
    ].join('\n');
  }

  async run(options = {}) {
    const startedAt = Date.now();
    const cfg = this.config();
    if (!cfg.enabled) {
      throw new N0tsError('决策圆桌已关闭，请先在「模型 → 决策圆桌」里开启', {
        code: 'roundtable_disabled',
        status: 409,
      });
    }
    const question = String(options.question || '').trim();
    if (!question) throw new N0tsError('圆桌需要一个要讨论的问题', { code: 'roundtable_question', status: 400 });
    const context = String(options.context || '').trim().slice(0, 4000);
    const optionsList = (Array.isArray(options.options) ? options.options : [])
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, 6);
    const stakes = ['low', 'medium', 'high'].includes(options.stakes) ? options.stakes : 'medium';
    const seats = clamp(options.seats, 2, 4, cfg.seats);
    const rounds = clamp(options.rounds, 1, 2, cfg.rounds);
    const maxTokens = clamp(options.maxTokensPerSeat, 200, 2000, cfg.maxTokensPerSeat);

    const available = await this.models();
    if (!available.length) {
      throw new N0tsError('还没有可用的模型。先在「模型」页配置 API Key', {
        code: 'roundtable_no_models',
        status: 400,
      });
    }
    const configured = options.models?.length ? options.models : cfg.models;
    let participants = configured?.length
      ? await this.availableSelection(configured)
      : await this.autoPick(seats);
    if (!participants.length) participants = await this.autoPick(seats);
    participants = participants.slice(0, seats);
    if (participants.length < 2) {
      // 只有一个模型时允许跑，但明确标记为单模型多角色推演。
      participants = [participants[0] || available[0], participants[0] || available[0]];
    }

    const estimated = participants.length * (rounds + 1) * maxTokens + 900;
    if (cfg.dailyBudget > 0) {
      const used = this.usageToday().tokens;
      if (used + estimated > cfg.dailyBudget) {
        throw new N0tsError(
          `今天的圆桌预算不够：已用 ${used} tokens，预计还需要 ${estimated}，上限 ${cfg.dailyBudget}`,
          { code: 'roundtable_budget', status: 429 },
        );
      }
    }

    const seatsWithRoles = participants.map((model, index) => ({
      ...model,
      role: ROLES[index % ROLES.length],
    }));
    const brief = this.brief(question, context, optionsList, stakes);
    const roundOne = [];
    const first = await Promise.allSettled(seatsWithRoles.map(async (seat) => {
      const output = await this.callModel(seat, this.seatSystem(seat.role), [{ role: 'user', content: brief }], maxTokens);
      return { seat, ...output, ...this.parseSeatOutput(output.text) };
    }));
    for (const item of first) {
      if (item.status === 'fulfilled') roundOne.push(item.value);
      else this.logger?.warn?.('圆桌席位失败', { error: item.reason?.message || String(item.reason) });
    }
    if (!roundOne.length) {
      const reasons = first
        .filter((item) => item.status === 'rejected')
        .map((item) => item.reason?.message || String(item.reason))
        .slice(0, 3);
      throw new N0tsError(`所有圆桌席位都调用失败了：${reasons.join('；') || '请检查模型配置'}`, {
        code: 'roundtable_failed',
        status: 502,
      });
    }

    const roundTwo = [];
    if (rounds >= 2 && roundOne.length >= 2) {
      const second = await Promise.allSettled(roundOne.map(async (entry, index) => {
        const others = roundOne
          .filter((_, otherIndex) => otherIndex !== index)
          .map((other, otherIndex) => `意见 ${String.fromCharCode(65 + otherIndex)}：${this.describe(other)}`)
          .join('\n\n');
        const output = await this.callModel(
          entry.seat,
          this.critiqueSystem(entry.seat.role),
          [{ role: 'user', content: `${brief}\n\n其他人的匿名意见：\n${others}\n\n请给出你的质疑。` }],
          maxTokens,
        );
        return { seat: entry.seat, ...output };
      }));
      for (const item of second) {
        if (item.status === 'fulfilled') roundTwo.push(item.value);
        else this.logger?.warn?.('圆桌第二轮失败', { error: item.reason?.message || String(item.reason) });
      }
    }

    const judge = await this.pickJudge(participants);
    const judgeText = [
      `问题：${question}`,
      context ? `背景：${context}` : '',
      optionsList.length ? `候选方案：\n${optionsList.map((item, index) => `${index + 1}. ${item}`).join('\n')}` : '',
      `风险等级：${stakes}`,
      '第一轮意见：',
      ...roundOne.map((entry) => `【${entry.seat.role.name} / ${entry.seat.label}】\n${this.describe(entry)}`),
      ...(roundTwo.length
        ? ['第二轮质疑：', ...roundTwo.map((entry) => `【${entry.seat.role.name} / ${entry.seat.label}】\n${entry.text}`)]
        : []),
      '请只输出 JSON，不要 Markdown：',
      '{"recommendation":"一句话推荐","reasons":["理由1","理由2"],"consensus":"各席位共识","dissent":"反方最强意见","confidence":"high|medium|low","needsUser":true,"nextSteps":["下一步1"]}',
      'recommendation 不超过 60 字，每条理由不超过 40 字，consensus 和 dissent 各不超过 80 字。',
      '判断标准：优先给出一个可逆、低风险的默认动作，不要因为信息不完整就只写“信息不足”。只有涉及用户偏好或授权、会造成不可逆后果、或两个方案都合理且无法从已知信息判断时，才把 needsUser 设为 true。',
      'needsUser=true 时，recommendation 也必须是用户可以直接批准的下一步，不要写成“请确认信息”这类反问。',
    ].filter(Boolean).join('\n\n');

    let memo = null;
    let judgeUsage = null;
    if (judge) {
      try {
        const output = await this.callModel(judge, '你是决策圆桌的裁判。只负责收敛，不引入新事实。', [{ role: 'user', content: judgeText }], 900);
        const parsed = parseJsonObject(output.text);
        if (parsed) {
          memo = {
            recommendation: String(parsed.recommendation || '').trim().slice(0, 1000),
            reasons: (Array.isArray(parsed.reasons) ? parsed.reasons : []).map((item) => String(item).slice(0, 500)).slice(0, 5),
            consensus: String(parsed.consensus || '').trim().slice(0, 1000),
            dissent: String(parsed.dissent || '').trim().slice(0, 1000),
            confidence: seatConfidence(parsed.confidence),
            needsUser: parsed.needsUser === true,
            nextSteps: (Array.isArray(parsed.nextSteps) ? parsed.nextSteps : []).map((item) => String(item).slice(0, 300)).slice(0, 5),
          };
          if (memo.confidence === 'low') memo.needsUser = true;
        }
        judgeUsage = output.usage;
      } catch (error) {
        this.logger?.warn?.('圆桌裁判失败', { error: error?.message || String(error) });
      }
    }
    if (!memo) {
      memo = {
        recommendation: roundOne[0]?.recommendation || roundOne[0]?.text?.slice(0, 800) || '没有形成明确结论',
        reasons: roundOne[0]?.reasons || [],
        consensus: '',
        dissent: roundOne[1]?.recommendation || roundOne[1]?.text?.slice(0, 500) || '',
        confidence: 'low',
        needsUser: true,
        nextSteps: [],
      };
    }

    const usage = [...roundOne, ...roundTwo].reduce((sum, entry) => {
      const item = normalizeUsage(entry.usage);
      return {
        input: sum.input + item.input,
        output: sum.output + item.output,
        total: sum.total + item.total,
      };
    }, { input: 0, output: 0, total: 0 });
    if (judgeUsage) {
      const item = normalizeUsage(judgeUsage);
      usage.input += item.input;
      usage.output += item.output;
      usage.total += item.total;
    }
    const diversity = new Set(participants.map(modelKey)).size >= 2 ? 'multi' : 'single';
    if (diversity === 'single') {
      memo.reasons = [...memo.reasons, '本轮是同一个模型的多角色推演，结论的相关性风险更高。'];
    }

    const publicResult = {
      id: `rt_${Date.now().toString(36)}`,
      question,
      stakes,
      options: optionsList,
      participants: seatsWithRoles.map((seat) => ({
        role: seat.role.name,
        provider: seat.provider,
        model: seat.model,
        label: seat.label,
      })),
      rounds: [
        { index: 1, opinions: roundOne.map((entry) => ({
          role: entry.seat.role.name,
          model: entry.seat.label,
          recommendation: entry.recommendation || '',
          reasons: entry.reasons || [],
          risk: entry.risk || '',
          confidence: entry.confidence || 'medium',
          text: entry.text,
        })) },
        ...(roundTwo.length ? [{ index: 2, opinions: roundTwo.map((entry) => ({
          role: entry.seat.role.name,
          model: entry.seat.label,
          text: entry.text,
        })) }] : []),
      ],
      memo,
      usage,
      diversity,
      durationMs: Date.now() - startedAt,
      createdAt: new Date().toISOString(),
    };
    const summary = [
      `【决策圆桌】${question}`,
      `推荐：${memo.recommendation}`,
      `置信度：${memo.confidence === 'high' ? '高' : memo.confidence === 'low' ? '低' : '中'}`,
      memo.dissent ? `反方：${memo.dissent}` : '',
      memo.needsUser ? '需要你拍板。' : '可以按这个结论执行。',
      diversity === 'single' ? '（单模型多角色推演，建议谨慎采纳。）' : '',
    ].filter(Boolean).join('\n');
    this.recordUsage(usage.total);
    this.core.state?.recordDecision?.({
      id: publicResult.id,
      question,
      recommendation: memo.recommendation,
      confidence: memo.confidence,
      needsUser: memo.needsUser,
      sessionId: options.sessionId || 'main',
      at: publicResult.createdAt,
    });
    this.notifyDecision(publicResult);
    return { ok: true, ...publicResult, summary };
  }

  /** 需要用户拍板时，推送到唯一的主要渠道；软件内/APP 由消息和待处理栏负责。 */
  notifyDecision(result) {
    if (!result?.memo?.needsUser) return;
    const text = [
      '【需要你拍板】',
      String(result.question || '').slice(0, 300),
      result.memo.recommendation ? `建议：${result.memo.recommendation}` : '',
      result.memo.dissent ? `分歧：${result.memo.dissent}` : '',
      '打开 NutBot 查看完整讨论并选择。',
    ].filter(Boolean).join('\n');
    try {
      this.core.channels?.notifyPrimary?.(text);
    } catch {
      /* 渠道没配置或发送失败不影响圆桌结果 */
    }
  }
}
