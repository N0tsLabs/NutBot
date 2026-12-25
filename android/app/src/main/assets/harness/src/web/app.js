var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m;
import { buildDesignContext } from "./design-context.js";
const STATUS_LABEL = {
  queued: "排队中",
  awaiting_approval: "待批准",
  running: "执行中",
  succeeded: "成功",
  failed: "失败",
  canceled: "已取消",
  timeout: "超时",
  rejected: "已拦截"
};
const TERMINAL = ["succeeded", "failed", "canceled", "timeout", "rejected"];
const MODE_LABELS = {
  server: "服务器主机",
  client: "已连主机",
  peer: "主机",
  local: "单机"
};
function modeLabel(mode) {
  var _a2, _b2;
  const key = String(mode || "");
  if (key === "peer") return ((_b2 = (_a2 = state.bootstrap) == null ? void 0 : _a2.harness) == null ? void 0 : _b2.joinEnabled) ? "主机" : "单机";
  return MODE_LABELS[key] || "单机";
}
const PLATFORM_LABELS = {
  win32: "Windows",
  darwin: "macOS",
  android: "Android",
  linux: "Linux"
};
function platformLabel(platform) {
  return PLATFORM_LABELS[String(platform || "").toLowerCase()] || String(platform || "未知");
}
function deviceLabel(device, all = state.devices || []) {
  const name = (device == null ? void 0 : device.name) || (device == null ? void 0 : device.id) || "未知设备";
  const duplicates = (all || []).filter((item) => (item.name || item.id) === name);
  if (duplicates.length <= 1) return name;
  const suffix = (device == null ? void 0 : device.platform) ? platformLabel(device.platform) : String((device == null ? void 0 : device.endpoint) || (device == null ? void 0 : device.id) || "").replace(/^https?:\/\//, "").slice(0, 32);
  return `${name} · ${suffix}`;
}
const SCHEDULE_STATUS = {
  ran: "已触发",
  queued: "已排队",
  running: "执行中",
  succeeded: "成功",
  failed: "失败",
  timeout: "超时",
  rejected: "已拦截",
  canceled: "已取消"
};
const ROUTES = [
  ["assistant", "对话"],
  ["approvals", "审批"],
  ["automation", "自动化"],
  ["flows", "流程"],
  ["memory", "记忆"],
  ["connect", "连接"],
  ["settings", "设置"]
];
const PAGE_META = {
  assistant: ["对话", "和它说一句话，它自己决定做什么"],
  approvals: ["审批", "需要你决定的动作，手机和电脑共用同一个收件箱"],
  connect: ["连接", "设备与渠道：把手机、电脑和 IM 接进来"],
  memory: ["记忆", "它记住的关于你的事，所有设备同步"],
  automation: ["自动化", "定时任务、技能与 MCP 配置"],
  flows: ["流程", "可复用的多步任务模板：看每一步执行到哪了、完成百分比"],
  settings: ["设置", "助理、安全、备份与关于"],
  devices: ["设备", "当前接入的设备与在线状态"],
  channels: ["渠道", "把助手接进 QQ、飞书、企业微信、Telegram"],
  models: ["模型", "供应商、员工与实时请求"]
};
const PROFILE_QUESTIONS = {
  work: "你的工作是什么？",
  interests: "你的兴趣是什么？",
  hobbies: "你的爱好是什么？",
  goals: "你最近的目标是什么？",
  city: "你住在哪个城市？",
  preferences: "你希望我怎样回答、怎样做事？",
  routines: "你的作息是怎样的？",
  important_people: "有哪些重要的人？"
};
const PROFILE_PLACEHOLDERS = {
  work: "工程师",
  interests: "写代码、阅读",
  hobbies: "运动、音乐",
  goals: "今年学一门新技能",
  city: "上海",
  preferences: "回答简洁一点，先给结论",
  routines: "12 点睡、7 点起",
  important_people: "家人、朋友"
};
const PROFILE_FIELDS = {
  work: "工作",
  interests: "兴趣",
  hobbies: "爱好",
  goals: "目标",
  city: "城市",
  preferences: "偏好",
  routines: "作息",
  important_people: "重要的人"
};
const EVENT_LABELS_UI = {
  "task.succeeded": "任务完成",
  "task.failed": "任务失败",
  "task.timeout": "任务超时",
  "task.awaiting_approval": "任务等待批准",
  "approval.requested": "操作等待批准",
  "schedule.failed": "定时任务失败",
  "device.online": "设备上线",
  "device.offline": "设备离线",
  "webhook.received": "收到 Webhook",
  "file.changed": "文件变化"
};
const TOOL_LABELS = {
  opencode: "OpenCode",
  permission: "OpenCode 授权",
  list_devices: "查看设备",
  update_persona: "更新人格",
  list_dir: "列出目录",
  read_file: "读取文件",
  write_file: "写入文件",
  run: "执行命令",
  browser: "操作浏览器",
  copy_file: "跨设备复制",
  read_base64: "读取文件（二进制）",
  write_base64: "写入文件（二进制）",
  manage_skills: "管理技能",
  manage_schedule: "管理定时任务",
  manage_mcp: "管理 MCP",
  phone_status: "查看手机",
  phone_tree: "读取手机界面",
  phone_screenshot: "手机截图",
  phone_tap: "点击手机",
  phone_type: "手机输入",
  phone_swipe: "滑动手机",
  phone_key: "按手机按键",
  phone_open_app: "打开手机 App",
  phone_current: "看前台 App",
  send_photo: "发送图片",
  screenshot_computer: "电脑截图",
  spawn_task: "开新任务",
  list_tasks: "查看任务",
  read_task: "查看任务详情",
  message_task: "给任务发消息",
  cancel_task: "取消任务",
  finish_task: "结束任务",
  update_goal: "更新目标",
  present_plan: "给出计划",
  manage_flow: "管理流程",
  todo_write: "更新计划",
  memory_episode: "保存事件摘要",
  memory_undo: "撤销记忆"
};
const TOOL_ICONS = {
  list_devices: "🖥",
  update_persona: "🪪",
  list_dir: "📁",
  read_file: "📄",
  write_file: "💾",
  run: "⌘",
  browser: "🌐",
  copy_file: "📦",
  manage_skills: "🧩",
  manage_schedule: "⏰",
  manage_mcp: "🔌",
  phone_status: "📱",
  phone_tree: "📱",
  phone_screenshot: "📸",
  phone_tap: "👆",
  phone_type: "⌨️",
  phone_swipe: "👋",
  phone_key: "🔘",
  phone_open_app: "📲",
  phone_current: "📱",
  send_photo: "🖼",
  screenshot_computer: "🖥",
  spawn_task: "🧵",
  list_tasks: "🗂",
  read_task: "📄",
  message_task: "✉️",
  cancel_task: "⛔",
  finish_task: "✅",
  update_goal: "🎯",
  present_plan: "📋",
  manage_flow: "🧭",
  todo_write: "📝",
  memory_episode: "📔",
  memory_undo: "↩️"
};
const TOOL_ACTIVITY = {
  read_file: "正在读取文件",
  write_file: "正在写入文件",
  list_dir: "正在查看目录",
  run: "正在执行命令",
  browser: "正在操作浏览器",
  copy_file: "正在传输文件",
  list_devices: "正在查看设备",
  update_persona: "正在更新记忆",
  manage_schedule: "正在设置定时任务",
  manage_skills: "正在配置技能",
  manage_mcp: "正在配置 MCP",
  phone_status: "正在查看手机状态",
  phone_tree: "正在读取手机界面",
  phone_screenshot: "正在截图",
  phone_tap: "正在点击手机",
  phone_type: "正在输入",
  phone_swipe: "正在滑动手机",
  phone_key: "正在按手机按键",
  phone_open_app: "正在打开手机 App",
  phone_current: "正在看手机前台",
  send_photo: "正在发送图片",
  screenshot_computer: "正在截电脑屏幕",
  manage_flow: "正在管理流程",
  todo_write: "正在更新计划"
};
function toolActivity(name) {
  if (!name) return "正在处理";
  if (TOOL_ACTIVITY[name]) return TOOL_ACTIVITY[name];
  if (name.startsWith("mcp_")) return "正在调用 MCP 工具";
  return "正在处理";
}
function toolLabel(name) {
  if (!name) return "工具";
  if (TOOL_LABELS[name]) return TOOL_LABELS[name];
  if (name.startsWith("mcp_")) return `MCP · ${name.replace(/^mcp_[^_]+_/, "").replace(/_/g, " ")}`;
  return name;
}
function chevronSvg(className) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", className);
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M4 6.5l4 4 4-4");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.6");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}
function walletSvg(className) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", className);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of [
    "M3 7h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11",
    "M3 9h18",
    "M16 13h2"
  ]) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
function eyeSvg(visible = false) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "secret-eye-icon");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const eye = document.createElementNS(ns, "path");
  eye.setAttribute("d", "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z");
  svg.append(eye);
  if (visible) {
    const pupil = document.createElementNS(ns, "circle");
    pupil.setAttribute("cx", "12");
    pupil.setAttribute("cy", "12");
    pupil.setAttribute("r", "3");
    svg.append(pupil);
  } else {
    const slash = document.createElementNS(ns, "path");
    slash.setAttribute("d", "M4 4l16 16");
    svg.append(slash);
  }
  return svg;
}
function toolIcon(name) {
  if (TOOL_ICONS[name]) return TOOL_ICONS[name];
  if (name == null ? void 0 : name.startsWith("mcp_")) return "🔌";
  return "🛠";
}
function toolDigest(name, args) {
  var _a2, _b2, _c2, _d2, _e2, _f2;
  if (!args || typeof args !== "object") return "";
  if (name === "phone_tap") return args.text ? `点击「${String(args.text).slice(0, 24)}」` : `点击 (${(_a2 = args.x) != null ? _a2 : 0}, ${(_b2 = args.y) != null ? _b2 : 0})`;
  if (name === "phone_type") return `输入「${String(args.text || "").slice(0, 30)}」${args.submit ? " 并提交" : ""}`;
  if (name === "phone_swipe") return `${(_c2 = args.fromX) != null ? _c2 : 0},${(_d2 = args.fromY) != null ? _d2 : 0} → ${(_e2 = args.toX) != null ? _e2 : 0},${(_f2 = args.toY) != null ? _f2 : 0}`;
  if (name === "phone_key") return `按键 ${args.key || ""}`;
  if (name === "phone_open_app") return `打开 ${String(args.app || "").slice(0, 30)}`;
  if (name === "phone_tree") return args.maxNodes ? `最多 ${args.maxNodes} 个节点` : "";
  if (name === "send_photo") return String(args.path || "").split(/[\\/]/).pop() || "";
  if (args.command) return String(args.command).replace(/\s+/g, " ").slice(0, 90);
  if (args.path && args.dest) return `${args.path} → ${args.dest}`;
  if (args.path) return String(args.path).slice(0, 90);
  if (args.url) return String(args.url).slice(0, 90);
  if (args.query) return String(args.query).slice(0, 90);
  if (name === "update_persona") {
    const changed = Object.entries(args).filter(([, value]) => value !== void 0 && value !== "").map(([key, value]) => `${key}=${String(value).slice(0, 24)}`);
    return changed.join(" · ");
  }
  if (args.action) return `${args.action}${args.name ? ` · ${args.name}` : ""}`;
  if (args.name) return String(args.name).slice(0, 90);
  const text = JSON.stringify(args);
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}
const state = {
  token: localStorage.getItem("n0ts.token") || "",
  route: "assistant",
  bootstrap: null,
  server: null,
  devices: [],
  deviceRoles: { roles: [], options: [] },
  tasks: [],
  skills: [],
  tasksLoading: false,
  memoryQuery: "",
  memoryTab: "you",
  memoryToday: { day: "", items: [], episodes: [] },
  memoryTimer: null,
  modelQuery: "",
  modelTab: "providers",
  team: { employees: [], presets: [], loaded: false },
  workers: [],
  workerOptions: [],
  workerDefault: "",
  live: { tasks: [], main: null, updatedAt: "", loading: false },
  liveTimer: null,
  liveDebounce: null,
  modelRequests: { models: {}, active: [], updatedAt: "", scope: "local" },
  modelRequestsTimer: null,
  pageCache: /* @__PURE__ */ new Map(),
  renderToken: 0,
  connectTab: "devices",
  settingsTab: "common",
  automationTab: "schedules",
  openTask: null,
  es: null,
  modal: null,
  chat: {
    messages: [],
    sessionId: "main",
    sessions: { main: null, tasks: [] },
    pending: false,
    runId: null,
    loaded: false,
    approvals: [],
    activity: "",
    streaming: "",
    pendingImages: [],
    pendingFiles: [],
    replyTo: null,
    openDetails: /* @__PURE__ */ new Set(),
    pendingOpenId: "",
    pendingPick: {},
    pendingDraft: {},
    pendingCollapsed: false,
    roundtableHandled: {},
    approvalMode: localStorage.getItem("n0ts.approvalMode") || "ask",
    planMode: false,
    goal: null,
    lastRun: null,
    quickModels: null,
    hasMore: false,
    outboxCount: 0,
    todos: []
  },
  voice: {
    status: null,
    phase: "idle",
    audio: null,
    queue: [],
    playing: false,
    objectUrl: "",
    speechId: "",
    lastQueuedSpeechId: "",
    muted: false
  },
  update: { status: "idle" },
  notifyEnabled: localStorage.getItem("n0ts.notify") !== "0",
  sessionStatus: /* @__PURE__ */ new Map(),
  notifiedAt: /* @__PURE__ */ new Map(),
  approvals: { items: [], loading: false, updatedAt: "", timer: null },
  balance: { providers: [], updatedAt: "", loading: false, error: "" },
  balanceTimer: null,
  balanceModalOpen: false,
  balanceNotify: localStorage.getItem("n0ts.balanceNotify") !== "0",
  balanceSignature: "",
  goPlan: localStorage.getItem("n0ts.goPlan") || "go",
  roundtable: null,
  roundtableDraft: null,
  roundtableQuery: "",
  flows: {
    defs: [],
    runs: [],
    loading: false,
    // 视图正在加载时为 true：这时 refreshFlows 不许再触发整页重绘，
    // 否则 render ↔ refreshFlows 会互相调用，页面永远停在骨架屏。
    loadingView: false,
    updatedAt: "",
    openRunId: "",
    timer: null
  }
};
window.addEventListener("storage", (event) => {
  if (event.key !== "n0ts.approvalMode") return;
  const next = event.newValue === "auto" ? "auto" : "ask";
  if (state.chat.approvalMode === next) return;
  state.chat.approvalMode = next;
  window.dispatchEvent(new CustomEvent("n0ts:approval-mode", { detail: next }));
});
const $ = (selector, root = document) => root.querySelector(selector);
const view = () => $("#view");
const UI = window.NutUI || {};
const Brand = window.NutBrand || {};
if (((_a = window.n0tsDesktop) == null ? void 0 : _a.isDesktop) && typeof window.n0tsDesktop.windowControl === "function") {
  const applyWindowState = (snapshot) => {
    document.documentElement.classList.toggle("window-maximized", Boolean(snapshot == null ? void 0 : snapshot.maximized));
    const maxButton = $("#window-max");
    if (!maxButton) return;
    const maximized = Boolean(snapshot == null ? void 0 : snapshot.maximized);
    const label = maximized ? "还原" : "最大化";
    maxButton.title = label;
    maxButton.setAttribute("aria-label", label);
  };
  (_b = $("#window-min")) == null ? void 0 : _b.addEventListener("click", () => {
    void window.n0tsDesktop.windowControl("minimize");
  });
  (_c = $("#window-max")) == null ? void 0 : _c.addEventListener("click", async () => {
    try {
      applyWindowState(await window.n0tsDesktop.windowControl("toggle-maximize"));
    } catch (e) {
    }
  });
  (_d = $("#window-close")) == null ? void 0 : _d.addEventListener("click", () => {
    void window.n0tsDesktop.windowControl("close");
  });
  (_f = (_e = window.n0tsDesktop).windowState) == null ? void 0 : _f.call(_e).then(applyWindowState).catch(() => {
  });
  (_h = (_g = window.n0tsDesktop).onWindowState) == null ? void 0 : _h.call(_g, (snapshot) => applyWindowState(snapshot));
}
const THEME_KEY = "n0ts.theme";
const THEME_LIST = [
  { id: "amber", name: "磷光终端", icon: "◉", meta: "#030704", desc: "深色 · 磷光绿终端" },
  { id: "frost", name: "北欧冷雾", icon: "❄", meta: "#f5f8fc", desc: "浅色 · 冷调蓝白" }
];
const LEGACY_THEME = { dark: "amber", ether: "amber", light: "frost" };
const FAVICON_SETS = {
  amber: {
    svg: "/favicon.svg?v=3",
    png: {
      "favicon-16": "/favicon-16.png?v=3",
      "favicon-32": "/favicon-32.png?v=3",
      "favicon-64": "/favicon.png?v=3"
    }
  },
  frost: {
    svg: "/favicon-frost.svg?v=3",
    png: {
      "favicon-16": "/favicon-frost-16.png?v=3",
      "favicon-32": "/favicon-frost-32.png?v=3",
      "favicon-64": "/favicon-frost.png?v=3"
    }
  }
};
function themeById(id) {
  return THEME_LIST.find((t) => t.id === id) || null;
}
function normalizeTheme(id) {
  if (themeById(id)) return id;
  return LEGACY_THEME[id] || THEME_LIST[0].id;
}
function applyTheme(theme, persist = true) {
  var _a2;
  const next = normalizeTheme(theme);
  document.documentElement.dataset.theme = next;
  const def = themeById(next);
  (_a2 = document.querySelector('meta[name="theme-color"]')) == null ? void 0 : _a2.setAttribute("content", (def == null ? void 0 : def.meta) || "#050a0f");
  const fav = FAVICON_SETS[next];
  if (fav) {
    const svgLink = document.getElementById("favicon-svg");
    if (svgLink) svgLink.setAttribute("href", fav.svg);
    Object.keys(fav.png).forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.setAttribute("href", fav.png[id]);
    });
  }
  if (persist) localStorage.setItem(THEME_KEY, next);
  document.dispatchEvent(new CustomEvent("n0ts:theme", { detail: { theme: next } }));
}
function saveThemeToServer(theme) {
  theme = normalizeTheme(theme);
  api("/api/config", { method: "PUT", body: { ui: { theme } } }).catch(() => {
  });
}
function themeCards() {
  const current = document.documentElement.dataset.theme || "amber";
  const switchTo = (id) => {
    var _a2;
    if (document.documentElement.dataset.theme === id) return;
    applyTheme(id);
    saveThemeToServer(id);
    toast(`主题已切换：${((_a2 = themeById(id)) == null ? void 0 : _a2.name) || id}`);
    render({ silent: true });
  };
  return h(
    "div",
    { class: "theme-grid" },
    ...THEME_LIST.map((t) => h(
      "div",
      {
        class: `theme-card${t.id === current ? " active" : ""}`,
        "data-theme": t.id
      },
      h(
        "button",
        {
          type: "button",
          class: "theme-card-main",
          title: `切换到${t.name}`,
          onclick: () => switchTo(t.id)
        },
        h(
          "span",
          { class: "theme-card-shot" },
          h("img", { src: `/theme-preview-${t.id}.png?v=2`, alt: `${t.name} 主题预览`, loading: "lazy" })
        ),
        h(
          "span",
          { class: "theme-card-foot" },
          h("span", { class: "theme-card-name" }, t.name),
          h("span", { class: "theme-card-desc" }, t.desc || "")
        )
      ),
      h(
        "div",
        { class: "theme-card-bar" },
        h("span", { class: "theme-card-state" }, t.id === current ? "当前使用" : "点卡片切换"),
        h("button", {
          type: "button",
          class: "theme-card-preview-btn",
          title: "看看中控台和对话页长什么样",
          onclick: () => openThemePreview(t.id)
        }, "预览")
      )
    ))
  );
}
function openThemePreview(themeId) {
  const theme = themeById(themeId);
  if (!theme) return;
  const current = document.documentElement.dataset.theme;
  const shot = (file, label) => h(
    "figure",
    { class: "tp-shot" },
    h("img", { src: `/theme-preview-${file}?v=1`, alt: `${theme.name} ${label}` }),
    h("figcaption", {}, label)
  );
  openModal(h(
    "div",
    { class: "theme-preview" },
    h(
      "div",
      { class: "tp-head" },
      h("h3", {}, `${theme.name}`),
      h("span", { class: "muted small" }, theme.desc || "")
    ),
    h(
      "div",
      { class: "tp-grid" },
      shot(`deck-${theme.id}.png`, "中控台"),
      shot(`${theme.id}.png`, "对话页")
    ),
    h(
      "div",
      { class: "tp-foot" },
      h("span", { class: "muted small" }, current === theme.id ? "这套就是当前主题。" : "还不是当前主题。"),
      h(
        "div",
        { class: "row", style: "gap:8px;flex:none" },
        h("button", { class: "ghost", onclick: () => closeModal() }, "关闭"),
        current === theme.id ? null : h("button", {
          class: "primary",
          onclick: () => {
            applyTheme(theme.id);
            saveThemeToServer(theme.id);
            toast(`主题已切换：${theme.name}`);
            closeModal();
            render({ silent: true });
          }
        }, "用这套主题")
      )
    )
  ), { dismissable: true, className: "theme-preview-host" });
}
applyTheme(localStorage.getItem(THEME_KEY) || "amber", false);
window.addEventListener("storage", (event) => {
  if (event.key === THEME_KEY && event.newValue) {
    applyTheme(event.newValue, false);
  }
});
(_i = $("#command-deck-open")) == null ? void 0 : _i.addEventListener("click", () => {
  var _a2;
  if ((_a2 = window.n0tsDesktop) == null ? void 0 : _a2.openConsole) {
    window.n0tsDesktop.openConsole().catch((err) => toast(`中控台打开失败：${err.message}`, true));
  } else {
    window.open("/command-deck.html", "_blank", "noopener");
  }
});
const SIDEBAR_KEY = "n0ts.sidebarCollapsed";
function applySidebarCollapsed(collapsed, persist = true) {
  const app = $("#app");
  if (!app) return;
  app.classList.toggle("sidebar-collapsed", Boolean(collapsed));
  const button = $("#sidebar-collapse");
  if (button) {
    button.textContent = collapsed ? "»" : "«";
    button.title = collapsed ? "展开侧边栏" : "折叠侧边栏";
  }
  if (persist) localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
}
function toggleSidebar() {
  var _a2;
  applySidebarCollapsed(!((_a2 = $("#app")) == null ? void 0 : _a2.classList.contains("sidebar-collapsed")));
}
(_j = $("#sidebar-collapse")) == null ? void 0 : _j.addEventListener("click", toggleSidebar);
applySidebarCollapsed(localStorage.getItem(SIDEBAR_KEY) === "1", false);
function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === void 0 || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "value") node.value = value;
    else if (key === "checked") node.checked = Boolean(value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value);
  }
  append(node, children);
  return node;
}
function switchInput(attrs = {}) {
  return h("input", { ...attrs, type: "checkbox", class: `switch ${attrs.class || ""}`.trim() });
}
function secretInput(attrs = {}) {
  const input = h("input", { ...attrs, type: "password" });
  const eye = h("button", {
    type: "button",
    class: "secret-eye",
    title: "显示 Key",
    "aria-label": "显示 Key",
    onclick: () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      eye.replaceChildren(eyeSvg(show));
      eye.title = show ? "隐藏 Key" : "显示 Key";
      eye.setAttribute("aria-label", eye.title);
      input.focus();
    }
  }, eyeSvg(false));
  return {
    input,
    el: h("div", { class: "secret-input" }, input, eye)
  };
}
function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === void 0 || child === false || child === "") continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}
function menuSelect({
  id = "",
  title = "",
  value = "",
  options = [],
  onChange = null,
  className = "",
  align = "left",
  searchable = false,
  searchPlaceholder = "搜索…"
}) {
  const label = h("span", { class: "menu-select-label" });
  const caret = h("span", { class: "menu-select-caret", "aria-hidden": "true" });
  const button = h("button", { type: "button", id, class: "menu-select-button", title, "aria-haspopup": "listbox" }, label, caret);
  const popup = h("div", { class: `menu-select-popup hidden${searchable ? " searchable" : ""}` });
  const list = h("div", { class: "menu-select-list", role: "listbox" });
  const search = searchable ? h(
    "div",
    { class: "menu-search" },
    h("input", {
      class: "menu-search-input",
      type: "search",
      placeholder: searchPlaceholder,
      autocomplete: "off",
      spellcheck: "false",
      oninput: (event) => {
        query = event.currentTarget.value;
        activeIndex = -1;
        render2();
      }
    })
  ) : null;
  if (search) popup.append(search);
  popup.append(list);
  const root = h("div", { class: `menu-select${align === "right" ? " align-right" : ""} ${className}` }, button, popup);
  let current = value;
  let items = options;
  let query = "";
  let activeIndex = -1;
  let onDoc = null;
  let onPlace = null;
  const close = () => {
    popup.classList.add("hidden");
    root.classList.remove("open");
    root.classList.remove("drop-up");
    query = "";
    activeIndex = -1;
    if (search) {
      const input = search.querySelector("input");
      input.value = "";
      if (document.activeElement === input) input.blur();
    }
    if (onDoc) {
      document.removeEventListener("pointerdown", onDoc, true);
      onDoc = null;
    }
    if (onPlace) {
      window.removeEventListener("resize", onPlace);
      window.removeEventListener("scroll", onPlace, true);
      onPlace = null;
    }
  };
  const filtered = () => {
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return items;
    return items.filter((item) => {
      const haystack = `${item.label || ""} ${item.value || ""}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  };
  const select = (item) => {
    if (!item) return;
    if (item.value !== current) {
      current = item.value;
      render2();
      onChange == null ? void 0 : onChange(current);
    }
    close();
  };
  const render2 = () => {
    var _a2;
    const found = items.find((item) => item.value === current);
    label.textContent = (found == null ? void 0 : found.label) || ((_a2 = items[0]) == null ? void 0 : _a2.label) || "选择";
    button.disabled = !items.length;
    const visible = filtered();
    if (activeIndex >= visible.length) activeIndex = visible.length - 1;
    list.replaceChildren(...visible.length ? visible.map((item, index) => h("button", {
      type: "button",
      role: "option",
      class: `menu-item${item.value === current ? " active" : ""}${index === activeIndex ? " keyboard" : ""}`,
      "aria-selected": String(item.value === current),
      onclick: () => select(item),
      onmouseenter: () => {
        activeIndex = index;
      }
    }, item.label)) : [h("div", { class: "menu-empty" }, searchable ? "没有匹配的模型" : "没有选项")]);
  };
  const placePopup = () => {
    if (!root.classList.contains("open")) return;
    const rect = button.getBoundingClientRect();
    popup.style.position = "fixed";
    popup.style.left = "0px";
    popup.style.top = "0px";
    popup.style.right = "auto";
    popup.style.bottom = "auto";
    const width = popup.offsetWidth || 280;
    const height = popup.offsetHeight || Math.min(popup.scrollHeight || 240, 300);
    const gap = 8;
    const edge = 12;
    let left = root.classList.contains("align-right") ? rect.right - width : rect.left;
    left = Math.max(edge, Math.min(left, window.innerWidth - width - edge));
    let top = rect.bottom + gap;
    if (window.innerHeight - top - edge < height) {
      const above = rect.top - gap - height;
      if (above >= edge || rect.top > window.innerHeight - rect.bottom) top = Math.max(edge, above);
    }
    if (top + height > window.innerHeight - edge) top = Math.max(edge, window.innerHeight - height - edge);
    popup.style.left = Math.round(left) + "px";
    popup.style.top = Math.round(top) + "px";
  };
  const open = () => {
    var _a2, _b2;
    root.classList.add("open");
    popup.classList.remove("hidden");
    query = "";
    if (search) search.querySelector("input").value = "";
    const visible = filtered();
    activeIndex = Math.max(0, visible.findIndex((item) => item.value === current));
    render2();
    placePopup();
    requestAnimationFrame(placePopup);
    if (!onPlace) {
      onPlace = () => placePopup();
      window.addEventListener("resize", onPlace);
      window.addEventListener("scroll", onPlace, true);
    }
    onDoc = (pointer) => {
      if (!root.contains(pointer.target) && !popup.contains(pointer.target)) close();
    };
    document.addEventListener("pointerdown", onDoc, true);
    if (search && shouldAutoFocusInput()) setTimeout(() => {
      var _a3;
      return (_a3 = search.querySelector("input")) == null ? void 0 : _a3.focus();
    }, 0);
    if (!shouldAutoFocusInput()) {
      (_b2 = (_a2 = root.closest(".chat-composer")) == null ? void 0 : _a2.querySelector("textarea")) == null ? void 0 : _b2.blur();
      button.blur();
    }
  };
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!popup.classList.contains("hidden")) return close();
    open();
  });
  root.addEventListener("keydown", (event) => {
    var _a2, _b2;
    if (event.key === "Escape") {
      close();
      return;
    }
    if (!searchable) return;
    const visible = filtered();
    if (!visible.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      activeIndex = (activeIndex + 1) % visible.length;
      render2();
      (_a2 = list.querySelectorAll(".menu-item")[activeIndex]) == null ? void 0 : _a2.scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      activeIndex = (activeIndex - 1 + visible.length) % visible.length;
      render2();
      (_b2 = list.querySelectorAll(".menu-item")[activeIndex]) == null ? void 0 : _b2.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      select(visible[activeIndex] || visible[0]);
    }
  });
  render2();
  return {
    el: root,
    get value() {
      return current;
    },
    set(next) {
      current = next;
      render2();
    },
    setOptions(next) {
      items = next;
      render2();
    }
  };
}
function actionMenu({ id = "", icon = "＋", title = "" } = {}, items = []) {
  const button = h("button", { type: "button", id, class: "action-plus", title, "aria-haspopup": "menu" }, icon);
  const popup = h("div", { class: "action-menu hidden", role: "menu" });
  const root = h("div", { class: "action-menu-root" }, button, popup);
  let onDoc = null;
  const close = () => {
    popup.classList.add("hidden");
    root.classList.remove("open");
    if (onDoc) {
      document.removeEventListener("pointerdown", onDoc, true);
      onDoc = null;
    }
  };
  const open = () => {
    var _a2, _b2;
    root.classList.add("open");
    popup.classList.remove("hidden");
    onDoc = (pointer) => {
      if (!root.contains(pointer.target)) close();
    };
    document.addEventListener("pointerdown", onDoc, true);
    if (!shouldAutoFocusInput()) {
      (_b2 = (_a2 = root.closest(".chat-composer")) == null ? void 0 : _a2.querySelector("textarea")) == null ? void 0 : _b2.blur();
      button.blur();
    }
  };
  const build = (list) => {
    popup.replaceChildren(...list.map((item) => h(
      "button",
      {
        type: "button",
        class: "action-item",
        role: "menuitem",
        onclick: () => {
          var _a2;
          close();
          (_a2 = item.onSelect) == null ? void 0 : _a2.call(item);
        }
      },
      h("span", { class: "action-icon" }, item.icon || ""),
      h("span", { class: "action-label" }, item.label),
      item.hint ? h("span", { class: "action-hint" }, item.hint) : null
    )));
  };
  build(items);
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (popup.classList.contains("hidden")) open();
    else close();
  });
  return {
    el: root,
    close,
    setItems(list) {
      build(list);
    }
  };
}
function commandPalette(input, commands) {
  const popup = h("div", { class: "slash-menu hidden" });
  const root = h("div", { class: "slash-root" }, popup);
  let filtered = [];
  let index = 0;
  const render2 = () => {
    popup.replaceChildren(...filtered.map((command, i) => h(
      "button",
      {
        type: "button",
        class: `slash-item${i === index ? " active" : ""}`,
        onmousedown: (event) => {
          event.preventDefault();
          execute(command);
        }
      },
      h("span", { class: "slash-name" }, `/${command.name}`),
      h("span", { class: "slash-hint" }, command.hint || "")
    )));
    popup.classList.toggle("hidden", !filtered.length);
  };
  const sync = () => {
    const value = input.value;
    if (!value.startsWith("/")) {
      filtered = [];
      index = 0;
      render2();
      return;
    }
    const query = value.slice(1).trim().toLowerCase();
    if (/\s/.test(query)) {
      filtered = [];
      render2();
      return;
    }
    filtered = commands.filter((command) => command.name.toLowerCase().startsWith(query));
    index = Math.min(index, Math.max(0, filtered.length - 1));
    render2();
  };
  const execute = (command) => {
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    filtered = [];
    render2();
    command.run();
  };
  input.addEventListener("input", sync);
  input.addEventListener("keydown", (event) => {
    if (!filtered.length) {
      if (event.key === "Enter" && !event.shiftKey && input.value.startsWith("/")) {
        const name = input.value.slice(1).trim().toLowerCase();
        const hit = commands.find((command) => command.name === name);
        if (hit) {
          event.preventDefault();
          execute(hit);
        }
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      index = (index + 1) % filtered.length;
      render2();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      index = (index - 1 + filtered.length) % filtered.length;
      render2();
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      execute(filtered[index]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      filtered = [];
      render2();
    }
  });
  return { el: root, refresh: sync };
}
function badge(status) {
  return h("span", { class: `badge ${status}` }, STATUS_LABEL[status] || status);
}
function fmtTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
function fmtDuration(start, end) {
  const from = Date.parse(start);
  const to = end ? Date.parse(end) : Date.now();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return "—";
  const elapsed = to - from;
  if (elapsed < 1e3) return "<1 秒";
  const total = Math.round(elapsed / 1e3);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours} 小时 ${minutes} 分 ${seconds} 秒`;
  if (minutes > 0) return `${minutes} 分 ${seconds} 秒`;
  return `${seconds} 秒`;
}
function fmtClock(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("zh-CN", { hour12: false });
}
function truncate(text, max) {
  const value = String(text != null ? text : "");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
function formatBytes(bytes) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function memoryEntryText(value) {
  if (value && typeof value === "object" && typeof value.text === "string") {
    return value.validTo ? `${value.text}（已归档）` : value.text;
  }
  return stringify(value);
}
function toast(message, bad = false) {
  const node = $("#toast");
  node.textContent = message;
  node.className = `toast show${bad ? " bad" : ""}`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    node.className = "toast";
  }, 2800);
}
async function api(path, options = {}) {
  var _a2, _b2;
  let response;
  const method = options.method || "GET";
  const timeoutMs = Number(options.timeoutMs) || (method === "GET" ? 8e3 : 3e4);
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...state.token ? { authorization: `Bearer ${state.token}` } : {},
        ...options.body ? { "content-type": "application/json" } : {}
      },
      body: options.body ? JSON.stringify(options.body) : void 0,
      signal
    });
  } catch (err) {
    const timedOut = (err == null ? void 0 : err.name) === "TimeoutError" || /aborted|timeout/i.test(String((err == null ? void 0 : err.message) || ""));
    const error = new Error(timedOut ? "主机响应超时。请确认主机已启动、地址正确；客户端模式需要能访问主机所在的网络。" : "连接不上主机。请确认主机已启动、地址正确；客户端模式需要能访问主机所在的网络。");
    error.code = timedOut ? "network_timeout" : "network_error";
    error.cause = err;
    throw error;
  }
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch (e) {
    data = { raw: text };
  }
  if (response.status === 401) {
    if (state.route !== "login") showLogin();
    throw new Error("密码不正确");
  }
  if (!response.ok) {
    const error = new Error(((_a2 = data == null ? void 0 : data.error) == null ? void 0 : _a2.message) || `HTTP ${response.status}`);
    error.status = response.status;
    error.code = ((_b2 = data == null ? void 0 : data.error) == null ? void 0 : _b2.code) || "";
    throw error;
  }
  return data;
}
async function apiPublic(path, options = {}) {
  var _a2;
  let response;
  const method = options.method || "GET";
  const timeoutMs = Number(options.timeoutMs) || (method === "GET" ? 8e3 : 3e4);
  const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...state.token ? { authorization: `Bearer ${state.token}` } : {},
        ...options.body ? { "content-type": "application/json" } : {}
      },
      body: options.body ? JSON.stringify(options.body) : void 0,
      signal
    });
  } catch (err) {
    const timedOut = (err == null ? void 0 : err.name) === "TimeoutError" || /aborted|timeout/i.test(String((err == null ? void 0 : err.message) || ""));
    const error = new Error(timedOut ? "主机响应超时。请确认主机已启动、地址正确；客户端模式需要能访问主机所在的网络。" : "连接不上主机。请确认主机已启动、地址正确；客户端模式需要能访问主机所在的网络。");
    error.code = timedOut ? "network_timeout" : "network_error";
    error.cause = err;
    throw error;
  }
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch (e) {
    data = { raw: text };
  }
  if (!response.ok) throw new Error(((_a2 = data == null ? void 0 : data.error) == null ? void 0 : _a2.message) || `HTTP ${response.status}`);
  return data;
}
async function boot() {
  var _a2, _b2, _c2, _d2, _e2, _f2, _g2, _h2, _i2, _j2, _k2, _l2;
  const hashToken = new URLSearchParams(location.hash.replace(/^#/, "")).get("t");
  if (hashToken) {
    state.token = hashToken;
    if (!window.n0tsDesktop) localStorage.setItem("n0ts.token", hashToken);
    history.replaceState(null, "", `${location.pathname}${location.search}`);
  }
  const queryToken = new URLSearchParams(location.search).get("token");
  if (queryToken) state.token = queryToken;
  if (!((_a2 = window.n0tsDesktop) == null ? void 0 : _a2.token) && !state.token) {
    state.token = localStorage.getItem("n0ts.token") || "";
  }
  if ((_b2 = window.n0tsDesktop) == null ? void 0 : _b2.token) state.token = window.n0tsDesktop.token;
  try {
    state.bootstrap = await apiPublic("/api/bootstrap");
  } catch (err) {
    $("#boot").innerHTML = `<p>无法连接本机内核：${String(err.message)}</p>`;
    return;
  }
  if (!state.bootstrap.initialized && state.bootstrap.mode !== "server") {
    showWizard();
    return;
  }
  if (!state.token) {
    showLogin();
    return;
  }
  try {
    await api("/api/login", { method: "POST", body: { token: state.token } });
    state.bootstrap = await apiPublic("/api/bootstrap");
  } catch (e) {
    showLogin();
    return;
  }
  showApp();
  (_d2 = (_c2 = window.NutBotNative) == null ? void 0 : _c2.onReady) == null ? void 0 : _d2.call(_c2);
  navigate(location.hash.slice(1) || "assistant", { push: false });
  await refreshAll();
  startApprovalsPolling();
  void refreshFlows();
  (_f2 = (_e2 = window.n0tsDesktop) == null ? void 0 : _e2.onUpdateStatus) == null ? void 0 : _f2.call(_e2, (status) => {
    state.update = status || state.update;
    if ((status == null ? void 0 : status.status) === "available" && !state.updateNotified) {
      state.updateNotified = true;
      toast(`发现新版本 v${status.latestVersion}`);
    }
    if ((status == null ? void 0 : status.status) === "downloaded") toast("更新已下载，点击侧边栏「重启安装」");
    renderUpdateBox();
    renderUpdateBadge();
  });
  (_h2 = (_g2 = window.n0tsDesktop) == null ? void 0 : _g2.onOpenSession) == null ? void 0 : _h2.call(_g2, (sid) => {
    void openSessionById(sid || "main");
  });
  (_j2 = (_i2 = window.n0tsDesktop) == null ? void 0 : _i2.onNavigate) == null ? void 0 : _j2.call(_i2, (route) => {
    if (["assistant", "models", "settings"].includes(route)) navigate(route);
  });
  (_l2 = (_k2 = window.n0tsDesktop) == null ? void 0 : _k2.onNotifyChanged) == null ? void 0 : _l2.call(_k2, (enabled) => {
    state.notifyEnabled = Boolean(enabled);
    localStorage.setItem("n0ts.notify", state.notifyEnabled ? "1" : "0");
    toast(state.notifyEnabled ? "系统通知已开启" : "系统通知已关闭");
    if (state.route === "settings") render({ silent: true });
  });
  api("/api/voice/status").then((voice) => {
    applyVoiceState(voice);
  }).catch(() => {
  });
  api("/api/models/quick").then((quick) => {
    if (!quick) return;
    state.chat.quickModels = quick;
    updateChatMeta();
  }).catch(() => {
  });
  connectEvents();
  navigate(location.hash.slice(1) || "assistant", { push: false });
}
function storeToken(token) {
  state.token = token;
  if (!window.n0tsDesktop) localStorage.setItem("n0ts.token", token);
}
function showWizard(mode = null) {
  $("#boot").classList.add("hidden");
  $("#login").classList.add("hidden");
  $("#app").classList.add("hidden");
  $("#wizard").classList.remove("hidden");
  if (!wizard.mode || mode) {
    wizard.mode = mode || null;
    wizard.step = 0;
  }
  renderWizard();
}
function showLogin() {
  var _a2, _b2;
  (_b2 = (_a2 = state.pageCache) == null ? void 0 : _a2.clear) == null ? void 0 : _b2.call(_a2);
  $("#boot").classList.add("hidden");
  $("#wizard").classList.add("hidden");
  $("#app").classList.add("hidden");
  $("#login").classList.remove("hidden");
  setTimeout(() => {
    var _a3;
    return (_a3 = $("#token-input")) == null ? void 0 : _a3.focus();
  }, 40);
}
function showApp() {
  $("#boot").classList.add("hidden");
  $("#wizard").classList.add("hidden");
  $("#login").classList.add("hidden");
  $("#app").classList.remove("hidden");
}
async function refreshAll() {
  await Promise.allSettled([
    refreshDevices(),
    refreshRoundtable(),
    refreshSkills(),
    refreshOnlineDevices(),
    refreshOutbox(),
    refreshSessions(),
    refreshWorkers(),
    refreshLive(),
    refreshBalance(),
    api("/api/config").then((data) => {
      var _a2, _b2, _c2;
      state.workspace = data.workspace || data.workspaceDefault || "";
      state.notifyEnabled = ((_a2 = data == null ? void 0 : data.ui) == null ? void 0 : _a2.notify) !== false;
      state.balanceNotify = (data == null ? void 0 : data.balanceNotify) !== false;
      state.goPlan = ((_b2 = data == null ? void 0 : data.ui) == null ? void 0 : _b2.goPlan) || "go";
      localStorage.setItem("n0ts.notify", state.notifyEnabled ? "1" : "0");
      localStorage.setItem("n0ts.balanceNotify", state.balanceNotify ? "1" : "0");
      const theme = (_c2 = data == null ? void 0 : data.ui) == null ? void 0 : _c2.theme;
      if (theme && themeById(normalizeTheme(theme))) {
        applyTheme(theme);
      } else {
        const local = localStorage.getItem(THEME_KEY);
        if (local && themeById(normalizeTheme(local))) {
          applyTheme(local);
          saveThemeToServer(local);
        }
      }
    }).catch(() => {
    })
  ]);
  clearInterval(state.balanceTimer);
  state.balanceTimer = setInterval(() => {
    void refreshBalance();
  }, 10 * 1e3);
  const refreshBalanceOnReturn = () => {
    if (document.visibilityState === "visible") void refreshBalance(true);
  };
  document.addEventListener("visibilitychange", refreshBalanceOnReturn);
  window.addEventListener("focus", refreshBalanceOnReturn);
  renderChrome();
  clearInterval(state.onlineTimer);
  state.onlineTimer = setInterval(() => {
    void refreshLinkState();
    refreshOnlineDevices();
  }, 1e4);
  void refreshLinkState();
  clearInterval(state.liveTimer);
  state.liveTimer = setInterval(() => {
    if (document.visibilityState === "visible") void refreshLive();
  }, 4e3);
  clearInterval(state.outboxTimer);
  state.outboxTimer = setInterval(refreshOutbox, 15e3);
}
async function refreshOutbox() {
  var _a2;
  if (((_a2 = state.bootstrap) == null ? void 0 : _a2.mode) !== "client") return;
  try {
    const data = await api("/api/chat/outbox");
    state.chat.outboxCount = data.count || 0;
    updateChatChrome();
  } catch (e) {
  }
}
function endpointKey(device) {
  try {
    const url = new URL(String((device == null ? void 0 : device.endpoint) || ""));
    return `${url.hostname.toLowerCase()}:${url.port || "default"}`;
  } catch (e) {
    return "";
  }
}
function dedupeDevices(devices = []) {
  const grouped = /* @__PURE__ */ new Map();
  for (const device of devices) {
    if (!device.endpoint && !device.self) continue;
    const endpoint = endpointKey(device);
    const key = endpoint ? `host:${endpoint}:${device.platform || "unknown"}` : `id:${device.id}`;
    const previous = grouped.get(key);
    if (!previous) {
      grouped.set(key, device);
      continue;
    }
    const rank = (item) => (item.self ? 4 : 0) + (item.online ? 2 : 0) + (item.role === "server" ? 1 : 0);
    if (rank(device) > rank(previous)) grouped.set(key, device);
  }
  return [...grouped.values()];
}
async function refreshDevices() {
  try {
    const { devices } = await api("/api/devices");
    state.devices = dedupeDevices(devices);
  } catch (err) {
  }
  try {
    const data = await api("/api/device-roles");
    state.deviceRoles = {
      roles: data.roles || [],
      options: data.options || []
    };
  } catch (e) {
  }
}
async function refreshTasks() {
  if (state.tasksLoading) return;
  state.tasksLoading = true;
  try {
    const data = await api(`/api/tasks?limit=40${state.taskStatusFilter ? `&status=${state.taskStatusFilter}` : ""}`);
    state.tasks = data.tasks;
    if (data.devices) state.devices = dedupeDevices(data.devices);
  } catch (e) {
  } finally {
    state.tasksLoading = false;
  }
}
async function refreshRoundtable() {
  try {
    state.roundtable = await api("/api/roundtable");
    state.roundtableDraft = null;
  } catch (e) {
    state.roundtable = null;
  }
}
async function refreshSkills() {
  try {
    const { skills } = await api("/api/skills");
    state.skills = skills;
  } catch (e) {
  }
}
function renderRunningTasks() {
  var _a2;
  const box = $("#running-tasks");
  if (!box) return;
  const current = state.chat.sessionId || "main";
  const live = (state.live.tasks || []).filter((task) => task.status === "running" && task.id !== current);
  const fallback = (((_a2 = state.chat.sessions) == null ? void 0 : _a2.tasks) || []).filter((task) => task.status === "running" && !task.archived && task.id !== current && !live.some((item) => item.id === task.id)).map((task) => ({
    id: task.id,
    title: task.title,
    engine: task.engine || task.worker || "builtin",
    engineLabel: task.engineLabel,
    members: [{
      worker: task.engine || task.worker || "builtin",
      workerLabel: task.engineLabel,
      model: task.workerModel || task.modelLabel || task.model,
      status: task.status
    }]
  }));
  const tasks = [...live, ...fallback];
  if (!tasks.length) {
    box.classList.add("hidden");
    box.replaceChildren();
    return;
  }
  const shown = tasks.slice(0, 8);
  const extra = tasks.length - shown.length;
  box.classList.remove("hidden");
  box.replaceChildren(...[
    h("span", { class: "running-label" }, "后台运行"),
    ...shown.map((task) => h(
      "button",
      {
        class: "running-chip",
        title: `${task.title}${task.engineLabel ? ` · ${task.engineLabel}` : ""}`,
        onclick: () => switchSession(task.id)
      },
      h("span", { class: "running-dot" }),
      UI.agentStack(task.members || [], { max: 2, size: 18 }),
      h("span", { class: "running-name" }, task.title)
    )),
    extra > 0 ? h("span", { class: "running-more", title: tasks.slice(8).map((task) => task.title).join("\n") }, `+${extra}`) : null
  ].filter(Boolean));
}
function renderOnlineDevices() {
  var _a2;
  const text = $("#device-summary-text");
  const dot = $("#device-summary-dot");
  const button = $("#device-summary");
  if (!text || !dot) return;
  if (((_a2 = state.conn) == null ? void 0 : _a2.online) === false) {
    text.textContent = "连接断开";
    dot.className = "dot off";
    if (button) button.title = "和本机内核的连接已断开，点击查看设备";
    return;
  }
  const serverOffline = Boolean(state.server && !state.server.connected);
  const devices = state.devices || [];
  const online = devices.filter((device) => device.online !== false);
  const total = devices.length;
  if (!total) {
    text.textContent = serverOffline ? "本地可用 · 服务器离线" : "设备检测中…";
    dot.className = `dot ${serverOffline ? "on" : "off"}`;
    if (button) button.title = serverOffline ? "本地功能正常，服务器离线，后台会自动重连" : "正在读取设备列表";
    return;
  }
  const baseText = online.length === total ? `${online.length} 台设备在线` : `${online.length}/${total} 台在线`;
  text.textContent = serverOffline ? `${baseText} · 服务器离线` : baseText;
  dot.className = `dot ${online.length ? "on" : "off"}`;
  if (button) {
    button.title = online.length ? `在线：${online.map((device) => device.name).join("、")}` : "没有在线设备，点击查看";
  }
}
async function refreshOnlineDevices() {
  try {
    const devices = await api("/api/devices").catch(() => null);
    if (!devices) throw new Error("devices_unavailable");
    state.devices = dedupeDevices(devices.devices || state.devices);
  } catch (e) {
    state.devices = (state.devices || []).map((device) => device.self ? device : { ...device, online: false });
  }
  renderOnlineDevices();
}
function renderNavBadges() {
  var _a2;
  const approvals = (((_a2 = state.approvals) == null ? void 0 : _a2.items) || []).length;
  const approvalBadge = document.getElementById("nav-badge-approvals");
  if (approvalBadge) {
    approvalBadge.textContent = approvals ? String(approvals) : "";
    approvalBadge.classList.toggle("hidden", !approvals);
    approvalBadge.title = approvals ? `${approvals} 项操作等你批准` : "";
  }
  const flowsBadge = document.getElementById("nav-badge-flows");
  if (flowsBadge) {
    const running = activeFlowRuns().length;
    flowsBadge.textContent = running ? String(running) : "";
    flowsBadge.classList.toggle("hidden", !running);
    flowsBadge.title = running ? `${running} 个流程正在运行` : "";
  }
}
async function refreshApprovals() {
  var _a2, _b2, _c2;
  if (((_a2 = state.bootstrap) == null ? void 0 : _a2.mode) === "client" && ((_b2 = state.conn) == null ? void 0 : _b2.online) === false) {
    const cached = ((_c2 = state.approvals) == null ? void 0 : _c2.items) || [];
    state.approvals = { ...state.approvals || {}, items: cached };
    renderNavBadges();
    return cached;
  }
  try {
    const data = await api("/api/approvals");
    state.approvals = {
      ...state.approvals || {},
      items: data.approvals || [],
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      error: ""
    };
    state.chat.approvals = (state.approvals.items || []).filter((item) => !item.sessionId || item.sessionId === "main").map((item) => ({ id: item.id, tool: item.tool, args: item.args }));
    if (state.route === "assistant") scheduleChatRender();
  } catch (err) {
    state.approvals = { ...state.approvals || {}, error: err.message };
  }
  renderNavBadges();
  return state.approvals.items;
}
function startApprovalsPolling() {
  if (state.approvals.timer) clearInterval(state.approvals.timer);
  state.approvals.timer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    void refreshApprovals().then(() => {
      if (state.route === "approvals") render({ silent: true });
    });
  }, 8e3);
  void refreshApprovals();
}
function startMemoryPolling() {
  if (state.memoryTimer) return;
  state.memoryTimer = setInterval(async () => {
    if (state.route !== "memory" || document.visibilityState !== "visible") return;
    try {
      const [today, episodes] = await Promise.all([
        api("/api/memory/today").catch(() => null),
        api("/api/memory/episodes?limit=10").catch(() => null)
      ]);
      if (!today || state.route !== "memory") return;
      const next = { day: today.day || "", items: today.items || [], episodes: (episodes == null ? void 0 : episodes.episodes) || state.memoryToday.episodes || [] };
      const changed = JSON.stringify(next) !== JSON.stringify(state.memoryToday);
      state.memoryToday = next;
      if (changed && state.memoryTab === "you") render({ silent: true });
    } catch (e) {
    }
  }, 1e4);
}
function renderChrome() {
  var _a2, _b2, _c2, _d2, _e2;
  const harness = (_a2 = state.bootstrap) == null ? void 0 : _a2.harness;
  const assistantName = (harness == null ? void 0 : harness.name) || ((_b2 = harness == null ? void 0 : harness.persona) == null ? void 0 : _b2.name) || "坚果";
  $("#brand-name").textContent = assistantName;
  $("#brand-sub").textContent = ((_d2 = (_c2 = state.bootstrap) == null ? void 0 : _c2.device) == null ? void 0 : _d2.name) || "本机";
  document.documentElement.style.setProperty("--chat-agent", assistantName);
  document.documentElement.style.setProperty("--chat-agent-label", JSON.stringify(assistantName));
  document.title = `${assistantName} · NutBot`;
  renderOnlineDevices();
  const [title, subtitle] = PAGE_META[state.route] || PAGE_META.assistant;
  $("#page-title").textContent = title;
  $("#page-sub").textContent = subtitle;
  document.body.dataset.route = state.route;
  const navActive = ["devices", "channels"].includes(state.route) ? "connect" : state.route;
  for (const button of document.querySelectorAll("#nav button")) {
    button.classList.toggle("active", button.dataset.route === navActive);
  }
  renderNavBadges();
  renderUpdateBadge();
  renderBalanceWidget();
  if (state.route !== "assistant") (_e2 = document.getElementById("approval-layer")) == null ? void 0 : _e2.classList.add("hidden");
}
function connectEvents() {
  var _a2;
  (_a2 = state.es) == null ? void 0 : _a2.close();
  const source = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
  state.es = source;
  source.addEventListener("hello", () => setConn(true, "已连接"));
  source.addEventListener("task.updated", (event) => {
    var _a3;
    const task = JSON.parse(event.data);
    if (((_a3 = state.openTask) == null ? void 0 : _a3.id) === task.id) updateOpenTaskStatus(task);
  });
  source.addEventListener("task.output", (event) => {
    var _a3;
    const payload = JSON.parse(event.data);
    if (((_a3 = state.openTask) == null ? void 0 : _a3.id) === payload.taskId && !state.openTask.remote) appendOutput(payload.text);
  });
  source.addEventListener("device.updated", () => {
    refreshDevices().then(() => {
      if (state.route === "devices") render({ silent: true });
      renderChrome();
    });
  });
  source.addEventListener("state.updated", () => {
    if (["memory", "automation", "settings"].includes(state.route)) render({ silent: true });
  });
  source.addEventListener("schedule.updated", () => {
    if (state.route === "automation") render({ silent: true });
  });
  source.addEventListener("flow.event", () => {
    scheduleFlowsRefresh(200);
  });
  source.addEventListener("chat.event", (event) => {
    var _a3, _b2, _c2, _d2, _e2, _f2, _g2;
    const payload = JSON.parse(event.data);
    const sid = payload.sessionId || "main";
    const current = state.chat.sessionId || "main";
    if (["session.created", "session.updated", "run.end", "message"].includes(payload.type)) {
      scheduleSessionRefresh();
      scheduleLiveRefresh();
    }
    if (payload.type === "session.updated" && payload.session) noteSessionStatus(payload.session);
    if (payload.type === "session.created" && payload.session) {
      state.sessionStatus.set(payload.session.id, payload.session.status);
    }
    if (payload.type === "balance.alert") {
      notifyBalanceAlert(payload);
      void refreshBalance();
      return;
    }
    if (payload.type === "message" && ((_c2 = (_b2 = (_a3 = payload.message) == null ? void 0 : _a3.roundtable) == null ? void 0 : _b2.memo) == null ? void 0 : _c2.needsUser)) {
      notifyRoundtableDecision(payload.message);
    }
    if (payload.type === "voice.state") {
      applyVoiceState(payload.voice || {});
      return;
    }
    if (payload.type === "voice.speak") {
      queueVoiceSpeech(payload.text || "", {
        local: payload.local === true || payload.ack === true,
        speechId: payload.speechId || "",
        consoleOpen: payload.consoleOpen
      });
      return;
    }
    if (payload.type === "voice.stop") {
      stopVoiceAudio();
      return;
    }
    if (payload.type === "todo.updated") {
      if (payload.sessionId === current) {
        state.chat.todos = Array.isArray(payload.todos) ? payload.todos : [];
        scheduleChatRender();
      }
      return;
    }
    if (payload.type === "approval" || payload.type === "approval.resolved") {
      if (payload.type === "approval") {
        (_e2 = (_d2 = window.NutBotNative) == null ? void 0 : _d2.notifyApproval) == null ? void 0 : _e2.call(_d2, payload.tool || "工具调用", approvalDetailText({ args: payload.args || {} }));
      } else {
        (_g2 = (_f2 = window.NutBotNative) == null ? void 0 : _f2.cancelApproval) == null ? void 0 : _g2.call(_f2);
      }
      void refreshApprovals().then(() => {
        if (state.route === "approvals") render({ silent: true });
      });
      scheduleFlowsRefresh(200);
    }
    if (sid !== current) return;
    if (payload.type === "run.start") {
      state.chat.pending = true;
      state.chat.runId = payload.runId || state.chat.runId;
      if (!state.chat.activity) state.chat.activity = "正在思考…";
      updateChatChrome();
      scheduleChatRender({ scroll: true });
      return;
    }
    if (payload.type === "delta") {
      state.chat.streaming += payload.text || "";
      state.chat.pending = true;
      updateStreamingBubble();
      updateChatChrome();
      return;
    }
    if (payload.type === "tool.start") {
      state.chat.activity = toolActivity(payload.name, payload.args);
      state.chat.pending = true;
      updateChatChrome();
      scheduleChatRender();
      return;
    }
    if (payload.type === "approval") {
      state.chat.activity = "";
      state.chat.approvals.push({ id: payload.id, tool: payload.tool, args: payload.args });
      scheduleChatRender();
    }
    if (payload.type === "approval.resolved") {
      state.chat.approvals = state.chat.approvals.filter((approval) => approval.id !== payload.id);
      scheduleChatRender();
    }
    if (payload.type === "message" && payload.message) {
      upsertChatMessage(payload.message);
      if (payload.message.role === "assistant") {
        state.chat.streaming = "";
        state.chat.activity = "";
      }
      scheduleChatRender({ scroll: true });
      updateChatMeta();
      return;
    }
    if (payload.type === "message.updated" && payload.message) {
      upsertChatMessage(payload.message);
      state.chat.streaming = "";
      state.chat.activity = "";
      scheduleChatRender();
      return;
    }
    if (payload.type === "run.end") {
      state.chat.pending = false;
      state.chat.runId = null;
      state.chat.approvals = [];
      state.chat.streaming = "";
      state.chat.activity = "";
      state.chat.lastRun = payload;
      updateChatChrome();
      updateChatMeta();
      if (state.route === "assistant") {
        setTimeout(() => refreshChat().catch(() => {
        }), 650);
      }
      return;
    }
  });
  source.onerror = () => setConn(false, "重连中");
}
let sessionRefreshTimer = null;
function scheduleSessionRefresh() {
  clearTimeout(sessionRefreshTimer);
  sessionRefreshTimer = setTimeout(() => {
    void refreshSessions();
  }, 260);
}
const NOTIFY_STATUS = {
  done: "任务完成",
  review: "等你验收",
  blocked: "任务卡住了",
  waiting: "需要你决定"
};
function canNotify() {
  var _a2;
  if (state.notifyEnabled === false) return false;
  if ((_a2 = window.n0tsDesktop) == null ? void 0 : _a2.notify) return true;
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}
function sendSystemNotification({ title, body, sid = "main", tag = "" }) {
  var _a2;
  const named = /坚果助手|NutBot/.test(String(title || "")) ? title : `坚果助手 · ${title || "通知"}`;
  if ((_a2 = window.n0tsDesktop) == null ? void 0 : _a2.notify) {
    window.n0tsDesktop.notify({ title: named, body, sid, tag }).catch(() => {
    });
    return true;
  }
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  try {
    const note = new Notification(named, { body, tag: tag || void 0, icon: "/icon.png?v=3" });
    note.onclick = () => {
      window.focus();
      if (sid && sid !== "main") void openSessionById(sid);
      note.close();
    };
    return true;
  } catch (e) {
    return false;
  }
}
function maybeNotifySession(session, options = {}) {
  if (!session || !NOTIFY_STATUS[session.status]) return;
  if (session.id === "main" || session.kind === "main") return;
  if (session.isSubagent || session.archived || session.notify === false) return;
  if (!canNotify()) return;
  if (!options.force && document.visibilityState === "visible" && document.hasFocus()) return;
  const key = `${session.id}:${session.status}`;
  const now = Date.now();
  if (now - (state.notifiedAt.get(key) || 0) < 5 * 60 * 1e3) return;
  state.notifiedAt.set(key, now);
  sendSystemNotification({
    title: `${NOTIFY_STATUS[session.status]}：${session.title || "任务"}`,
    body: String(session.lastLine || "").slice(0, 180),
    sid: session.id,
    tag: key
  });
}
function notifyRoundtableDecision(message) {
  var _a2;
  const data = message == null ? void 0 : message.roundtable;
  if (!((_a2 = data == null ? void 0 : data.memo) == null ? void 0 : _a2.needsUser) || !(message == null ? void 0 : message.id)) return;
  if (!canNotify()) return;
  const sid = message.sessionId || "main";
  const viewing = document.visibilityState === "visible" && document.hasFocus() && state.route === "assistant" && (state.chat.sessionId || "main") === sid;
  if (viewing) return;
  const key = `rt:${message.id}`;
  if (state.notifiedAt.has(key)) return;
  state.notifiedAt.set(key, Date.now());
  sendSystemNotification({
    title: "需要你拍板",
    body: String(data.memo.recommendation || data.question || "").slice(0, 180),
    sid,
    tag: key
  });
}
function notifyBalanceAlert(payload) {
  if (!(payload == null ? void 0 : payload.provider)) return;
  if (document.visibilityState === "visible" && document.hasFocus()) return;
  sendSystemNotification({
    title: `额度不足：${payload.provider.name || "服务商"}`,
    body: String(payload.text || "").slice(0, 180),
    sid: "main",
    tag: `balance:${payload.provider.id}:${payload.provider.kind || ""}`
  });
}
function noteSessionStatus(session) {
  if (!(session == null ? void 0 : session.id)) return;
  const prev = state.sessionStatus.get(session.id);
  state.sessionStatus.set(session.id, session.status);
  if (prev && prev !== session.status) maybeNotifySession(session);
  const current = state.chat.sessionId || "main";
  if (session.id === current && !["running", "waiting"].includes(session.status)) {
    state.chat.pending = false;
    state.chat.runId = null;
    state.chat.streaming = "";
    state.chat.activity = "";
    state.chat.approvals = [];
    updateChatChrome();
  }
}
function trackSessionStatuses(tasks) {
  for (const task of tasks || []) noteSessionStatus(task);
}
function setConn(online, text) {
  state.conn = { online: Boolean(online), text: String(text || "") };
  renderOnlineDevices();
}
async function refreshLinkState() {
  var _a2, _b2;
  if (((_a2 = state.bootstrap) == null ? void 0 : _a2.mode) !== "client") return;
  try {
    const data = await apiPublic("/api/health");
    state.server = (data == null ? void 0 : data.server) || null;
    if ((_b2 = state.server) == null ? void 0 : _b2.connected) setConn(true, "服务器已连接");
    else setConn(true, "本地可用 · 服务器离线");
  } catch (e) {
    state.server = { connected: false, lastError: "本机内核不可达" };
    setConn(false, "本机内核不可达");
  }
}
function openMobileSidebar() {
  var _a2, _b2;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  (_a2 = $("#sidebar")) == null ? void 0 : _a2.classList.add("open");
  (_b2 = $("#sidebar-backdrop")) == null ? void 0 : _b2.classList.remove("hidden");
}
function shouldAutoFocusInput() {
  return !window.matchMedia("(hover: none) and (pointer: coarse)").matches && window.innerWidth > 860;
}
function closeMobileSidebar() {
  var _a2, _b2;
  (_a2 = $("#sidebar")) == null ? void 0 : _a2.classList.remove("open");
  (_b2 = $("#sidebar-backdrop")) == null ? void 0 : _b2.classList.add("hidden");
}
function normalizeRoute(route) {
  if (route === "devices" || route === "channels") {
    state.connectTab = route === "channels" ? "channels" : "devices";
    return "connect";
  }
  if (route === "models") return "models";
  return ROUTES.some(([id]) => id === route) ? route : "assistant";
}
function navigate(route, options = {}) {
  route = normalizeRoute(route);
  state.route = route;
  if (options.push !== false) location.hash = route;
  closeMobileSidebar();
  renderChrome();
  if (route === "models") void refreshBalance(true);
  render();
}
function focusAssistantComposer() {
  state.chat.sessionId = "main";
  state.chat.messages = [];
  state.chat.streaming = "";
  state.chat.pending = false;
  state.chat.activity = "";
  state.chat.approvals = [];
  state.chat.replyTo = null;
  state.chat.loaded = false;
  navigate("assistant");
  if (shouldAutoFocusInput()) setTimeout(() => {
    var _a2;
    return (_a2 = $("#chat-input")) == null ? void 0 : _a2.focus();
  }, 120);
}
async function openSessionById(sid) {
  const id = String(sid || "main");
  if (id !== "main") {
    if (!(state.chat.sessions.tasks || []).some((task) => task.id === id)) {
      await refreshSessions().catch(() => {
      });
    }
    if (!(state.chat.sessions.tasks || []).some((task) => task.id === id)) {
      toast("这个会话已经不存在或已归档");
      return;
    }
  }
  state.chat.sessionId = id;
  state.chat.messages = [];
  state.chat.streaming = "";
  state.chat.pending = false;
  state.chat.activity = "";
  state.chat.approvals = [];
  state.chat.replyTo = null;
  state.chat.loaded = false;
  navigate("assistant");
  try {
    await api("/api/sessions/update", { method: "POST", body: { sid: id, action: "read" } });
  } catch (e) {
  }
  await refreshSessions().catch(() => {
  });
  if (shouldAutoFocusInput()) setTimeout(() => {
    var _a2;
    return (_a2 = $("#chat-input")) == null ? void 0 : _a2.focus();
  }, 160);
}
function describeLoadError(err) {
  const message = String((err == null ? void 0 : err.message) || err || "").trim();
  if (/Failed to fetch|NetworkError|ERR_NETWORK|fetch failed|network/i.test(message)) {
    return "连接不上主机。请确认主机已启动、地址正确；客户端模式还需要这台设备能访问主机所在的网络。";
  }
  if (/timeout|超时/i.test(message)) return "主机响应超时。稍后重试；如果主机在休眠或网络很慢，先确认主机在线。";
  if (/401|密码|令牌|登录/i.test(message)) return "登录已失效，请重新进入坚果助手。";
  return message || "未知错误";
}
function setPageProgress(active) {
  var _a2;
  const bar = $("#page-progress");
  if (bar) bar.classList.toggle("hidden", !active);
  (_a2 = view()) == null ? void 0 : _a2.setAttribute("aria-busy", active ? "true" : "false");
}
function clearPageError() {
  var _a2;
  (_a2 = $("#page-error-banner")) == null ? void 0 : _a2.remove();
}
function showPageError(err, { retry } = {}) {
  clearPageError();
  const container = view();
  if (!container) return;
  const banner = h(
    "div",
    { class: "page-error-banner", id: "page-error-banner" },
    h("span", { class: "icon" }, "⚠️"),
    h("span", { class: "text" }, `加载失败：${describeLoadError(err)} 下面显示的是上次加载的内容。`),
    h("button", { class: "ghost sm", onclick: retry || (() => render({ force: true })) }, "重试")
  );
  container.prepend(banner);
}
function pageErrorView(err, { retry } = {}) {
  return h(
    "div",
    { class: "page-error" },
    h("span", { class: "big" }, "⚠️"),
    h("h3", {}, "加载失败"),
    h("p", {}, describeLoadError(err)),
    h(
      "div",
      { class: "page-error-actions" },
      h("button", { class: "primary", onclick: retry || (() => render({ force: true })) }, "重试"),
      h("button", { class: "ghost", onclick: () => navigate("settings") }, "检查连接设置")
    )
  );
}
async function render(options = {}) {
  var _a2, _b2, _c2, _d2;
  const container = view();
  if (!container) return;
  const route = state.route;
  container.classList.toggle("chat-view", route === "assistant");
  const activeId = ((_a2 = document.activeElement) == null ? void 0 : _a2.id) || "";
  const selection = (_c2 = (_b2 = document.activeElement) == null ? void 0 : _b2.selectionStart) != null ? _c2 : null;
  const scroll = container.scrollTop;
  const cached = route === "login" ? null : state.pageCache.get(route);
  const hasCache = Boolean(cached == null ? void 0 : cached.node) && !options.force;
  if (hasCache) {
    if (!options.silent || !container.contains(cached.node)) container.replaceChildren(cached.node);
  } else if (!options.silent) {
    container.replaceChildren(UI.skeletonPage ? UI.skeletonPage(route) : h("div", { class: "empty" }, "加载中…"));
  }
  clearPageError();
  setPageProgress(true);
  const token = ++state.renderToken;
  try {
    const node = await views[route]();
    if (token !== state.renderToken || state.route !== route) return;
    if (node) {
      if (route !== "login") state.pageCache.set(route, { node, at: Date.now() });
      container.replaceChildren(node);
      (_d2 = window.__orbInit) == null ? void 0 : _d2.call(window);
    }
    if (options.silent) container.scrollTop = scroll;
    if (activeId) {
      const element = document.getElementById(activeId);
      if (element) {
        element.focus();
        if (selection !== null && typeof element.setSelectionRange === "function") element.setSelectionRange(selection, selection);
      }
    }
  } catch (err) {
    if (token !== state.renderToken || state.route !== route) return;
    if (hasCache) showPageError(err);
    else container.replaceChildren(pageErrorView(err));
  } finally {
    if (token === state.renderToken) setPageProgress(false);
  }
}
window.addEventListener("online", () => {
  if (state.token && ["assistant", "approvals", "models", "memory", "automation", "connect", "settings"].includes(state.route)) {
    render({ force: true });
  }
});
let chatRenderFrame = null;
let chatRenderScroll = false;
function scheduleChatRender({ scroll = false } = {}) {
  chatRenderScroll = chatRenderScroll || scroll;
  if (chatRenderFrame) return;
  chatRenderFrame = requestAnimationFrame(() => {
    chatRenderFrame = null;
    const shouldScroll = chatRenderScroll;
    chatRenderScroll = false;
    if (state.route !== "assistant") return;
    renderChatList({ autoScroll: shouldScroll });
  });
}
function normalizeChatMessages(messages = []) {
  const byId = /* @__PURE__ */ new Map();
  for (const message of messages) {
    if (!(message == null ? void 0 : message.id)) continue;
    byId.set(message.id, message);
  }
  return [...byId.values()];
}
function collapseAssistantFragments(messages = []) {
  const list = [...messages];
  const out = [];
  let sealed = false;
  let sealedMessage = null;
  const flushSealed = () => {
    if (!sealedMessage) return;
    out.push(sealedMessage);
    sealedMessage = null;
  };
  for (let index = 0; index < list.length; index += 1) {
    const message = list[index];
    if ((message == null ? void 0 : message.role) === "user") {
      flushSealed();
      sealed = false;
    }
    if ((message == null ? void 0 : message.role) === "tool" && message.tool === "finish_task") {
      flushSealed();
      sealed = true;
      out.push({ ...message });
      continue;
    }
    if (sealed && (message == null ? void 0 : message.role) === "assistant") {
      const text2 = String(message.text || "").trim();
      if (!sealedMessage) {
        sealedMessage = { ...message, text: text2 };
      } else {
        sealedMessage.text = `${sealedMessage.text}
${text2}`.trim();
        for (const key of ["runMs", "steps", "toolCount", "usage", "model"]) {
          if (message[key] != null) sealedMessage[key] = message[key];
        }
      }
      continue;
    }
    if (sealed) {
      flushSealed();
      sealed = false;
    }
    const text = String((message == null ? void 0 : message.text) || "").trim();
    const visible = text.replace(/[\s!-\/:-@\[-`{-~，。！？；：、“”‘’（）【】《》…—]/g, "");
    const fragment = (message == null ? void 0 : message.role) === "assistant" && message.kind !== "error" && !text.startsWith("```") && visible.length === 0;
    const previous = out[out.length - 1];
    if (fragment && (previous == null ? void 0 : previous.role) === "assistant" && previous.kind !== "error" && !String(previous.text || "").startsWith("```")) {
      previous.text = `${previous.text}
${text}`.trim();
      for (const key of ["runMs", "steps", "toolCount", "usage", "model"]) {
        if (message[key] != null) previous[key] = message[key];
      }
      continue;
    }
    const next = list[index + 1];
    if (fragment && (next == null ? void 0 : next.role) === "assistant" && next.kind !== "error" && !String(next.text || "").startsWith("```")) {
      list[index + 1] = { ...next, text: `${text}
${next.text || ""}`.trim() };
      continue;
    }
    out.push({ ...message });
  }
  flushSealed();
  return out;
}
function upsertChatMessage(message) {
  if (!(message == null ? void 0 : message.id)) return;
  const index = state.chat.messages.findIndex((item) => item.id === message.id);
  if (index >= 0) state.chat.messages[index] = message;
  else state.chat.messages.push(message);
}
function inlineText(text) {
  const fragment = document.createDocumentFragment();
  const pattern = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;
  let last = 0;
  let match;
  while (match = pattern.exec(text)) {
    if (match.index > last) fragment.append(document.createTextNode(text.slice(last, match.index)));
    const token = match[0];
    if (token.startsWith("**")) {
      const strong = document.createElement("strong");
      strong.textContent = token.slice(2, -2);
      fragment.append(strong);
    } else if (token.startsWith("`")) {
      const code = document.createElement("code");
      code.textContent = token.slice(1, -1);
      fragment.append(code);
    } else {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch) {
        const anchor = document.createElement("a");
        anchor.href = linkMatch[2];
        anchor.textContent = linkMatch[1];
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        fragment.append(anchor);
      } else {
        fragment.append(document.createTextNode(token));
      }
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) fragment.append(document.createTextNode(text.slice(last)));
  return fragment;
}
function richText(text) {
  const fragment = document.createDocumentFragment();
  const parts = String(text || "").split("```");
  parts.forEach((part, index) => {
    if (index % 2 === 1) {
      const langMatch = part.match(/^([a-zA-Z0-9_+-]+)\r?\n/);
      const lang = langMatch ? langMatch[1] : "";
      const raw = (langMatch ? part.slice(langMatch[0].length) : part.replace(/^\r?\n/, "")).replace(/\r?\n$/, "");
      const wrap = document.createElement("div");
      wrap.className = "md-code-wrap";
      const head = document.createElement("div");
      head.className = "md-code-head";
      const label = document.createElement("span");
      label.textContent = lang || "code";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "md-code-copy";
      copyBtn.textContent = "复制";
      copyBtn.addEventListener("click", async () => {
        const ok = await copy(raw);
        copyBtn.textContent = ok ? "已复制" : "失败";
        setTimeout(() => {
          copyBtn.textContent = "复制";
        }, 1400);
      });
      head.append(label, copyBtn);
      const pre = document.createElement("pre");
      pre.className = "md-code";
      const code = document.createElement("code");
      code.textContent = raw;
      pre.append(code);
      wrap.append(head, pre);
      fragment.append(wrap);
      return;
    }
    let blankRun = 0;
    for (const line of part.split("\n")) {
      if (!line.trim()) {
        blankRun += 1;
        if (blankRun === 1) {
          const spacer = document.createElement("div");
          spacer.className = "md-gap";
          fragment.append(spacer);
        }
        continue;
      }
      blankRun = 0;
      const heading = line.match(/^\s*(#{1,3})\s+(.*)$/);
      if (heading) {
        const hEl = document.createElement(`h${heading[1].length + 1}`);
        hEl.className = `md-h md-h${heading[1].length}`;
        hEl.append(inlineText(heading[2]));
        fragment.append(hEl);
        continue;
      }
      if (/^\s*[-*_]{3,}\s*$/.test(line)) {
        fragment.append(document.createElement("hr"));
        continue;
      }
      const quote = line.match(/^\s*>\s?(.*)$/);
      if (quote) {
        const qEl = document.createElement("div");
        qEl.className = "md-quote";
        qEl.append(inlineText(quote[1]));
        fragment.append(qEl);
        continue;
      }
      const ordered = line.match(/^\s*(\d+\.)\s+(.*)$/);
      if (ordered) {
        const row2 = document.createElement("div");
        row2.className = "md-li md-ol";
        const num = document.createElement("span");
        num.className = "md-ol-num";
        num.textContent = ordered[1];
        row2.append(num, inlineText(ordered[2]));
        fragment.append(row2);
        continue;
      }
      const bullet = line.match(/^\s*[-*]\s+(.*)$/);
      const row = document.createElement("div");
      if (bullet) {
        row.className = "md-li";
        const dot = document.createElement("span");
        dot.className = "md-li-dot";
        dot.textContent = "•";
        row.append(dot, inlineText(bullet[1]));
      } else {
        row.className = "md-p";
        row.append(inlineText(line));
      }
      fragment.append(row);
    }
  });
  return fragment;
}
function openImageViewer(src, alt = "图片") {
  let scale = 1;
  let tx = 0;
  let ty = 0;
  let pending = false;
  const img = h("img", { class: "image-viewer-img", src, alt, draggable: false });
  const stage = h("div", { class: "image-viewer-stage" }, img);
  const overlay = h("div", { class: "image-viewer" });
  let scaleLabel = null;
  const render2 = () => {
    pending = false;
    img.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
    stage.classList.toggle("zoomed", scale > 1.001);
    if (scaleLabel) scaleLabel.textContent = `${Math.round(scale * 100)}%`;
  };
  const apply = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(render2);
  };
  const reset = () => {
    scale = 1;
    tx = 0;
    ty = 0;
    apply();
  };
  const zoomAt = (factor, cx, cy) => {
    const next = Math.min(8, Math.max(0.2, scale * factor));
    if (next === scale) return;
    const ratio = next / scale;
    tx = cx - (cx - tx) * ratio;
    ty = cy - (cy - ty) * ratio;
    scale = next;
    if (scale <= 1) {
      tx = 0;
      ty = 0;
    }
    apply();
  };
  const zoomCenter = (factor) => zoomAt(factor, 0, 0);
  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
    if (event.key === "+" || event.key === "=") zoomCenter(1.25);
    if (event.key === "-") zoomCenter(0.8);
    if (event.key === "0") reset();
  };
  stage.addEventListener("wheel", (event) => {
    event.preventDefault();
    const rect = stage.getBoundingClientRect();
    const cx = event.clientX - (rect.left + rect.width / 2);
    const cy = event.clientY - (rect.top + rect.height / 2);
    zoomAt(event.deltaY < 0 ? 1.12 : 0.89, cx, cy);
  }, { passive: false });
  stage.addEventListener("dblclick", (event) => {
    event.preventDefault();
    img.classList.add("animated");
    if (scale > 1.001) reset();
    else {
      scale = 2.5;
      tx = 0;
      ty = 0;
      apply();
    }
    setTimeout(() => img.classList.remove("animated"), 220);
  });
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let baseX = 0;
  let baseY = 0;
  let moved = false;
  stage.addEventListener("pointerdown", (event) => {
    var _a2;
    if (event.button !== 0) return;
    dragging = true;
    moved = false;
    startX = event.clientX;
    startY = event.clientY;
    baseX = tx;
    baseY = ty;
    (_a2 = stage.setPointerCapture) == null ? void 0 : _a2.call(stage, event.pointerId);
  });
  stage.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
    if (scale <= 1.001) return;
    tx = baseX + dx;
    ty = baseY + dy;
    apply();
  });
  const stopDrag = () => {
    dragging = false;
  };
  stage.addEventListener("pointerup", stopDrag);
  stage.addEventListener("pointercancel", stopDrag);
  const maybeClose = (event) => {
    var _a2, _b2, _c2, _d2;
    if (moved) return;
    if (((_b2 = (_a2 = event.target).closest) == null ? void 0 : _b2.call(_a2, ".image-viewer-bar")) || ((_d2 = (_c2 = event.target).closest) == null ? void 0 : _d2.call(_c2, ".image-viewer-close"))) return;
    close();
  };
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) maybeClose(event);
  });
  stage.addEventListener("click", (event) => {
    if (event.target === stage) maybeClose(event);
  });
  overlay.append(
    h("button", { class: "image-viewer-close", title: "关闭（Esc）", onclick: close }, "×"),
    stage,
    h(
      "div",
      { class: "image-viewer-bar" },
      h("button", { class: "image-viewer-btn", title: "缩小（-）", onclick: () => zoomCenter(0.8) }, "−"),
      h("span", { class: "image-viewer-scale" }, "100%"),
      h("button", { class: "image-viewer-btn", title: "放大（+）", onclick: () => zoomCenter(1.25) }, "＋"),
      h("button", { class: "image-viewer-btn", title: "原始大小（0）", onclick: reset }, "1:1"),
      h("span", { class: "image-viewer-hint" }, "滚轮缩放 · 拖动平移 · 双击放大 · 点空白或 Esc 关闭")
    )
  );
  scaleLabel = overlay.querySelector(".image-viewer-scale");
  document.addEventListener("keydown", onKey);
  document.body.append(overlay);
  apply();
}
function replyButton(message) {
  if (!message || message.role === "user" || message.internal) return null;
  return h("button", {
    class: "chat-reply",
    type: "button",
    title: "回复这一条",
    onclick: (event) => {
      event.preventDefault();
      event.stopPropagation();
      setReplyTo(message);
    }
  }, "回复");
}
function setReplyTo(message) {
  var _a2, _b2, _c2;
  if (!message) return;
  const session = currentSession();
  const title = ((_a2 = message.taskCard) == null ? void 0 : _a2.title) || (state.chat.sessionId !== "main" ? session == null ? void 0 : session.title : "") || "";
  const targetSessionId = ((_b2 = message.taskCard) == null ? void 0 : _b2.id) || (state.chat.sessionId !== "main" ? state.chat.sessionId : "main");
  state.chat.replyTo = {
    messageId: String(message.id || ""),
    targetSessionId,
    title: String(title || "").slice(0, 120),
    quote: String(message.text || "").trim().slice(0, 240)
  };
  renderReplyBar();
  (_c2 = $("#chat-input")) == null ? void 0 : _c2.focus();
}
function clearReplyTo() {
  state.chat.replyTo = null;
  renderReplyBar();
}
function renderReplyBar() {
  const bar = $("#chat-reply-bar");
  if (!bar) return;
  const reply = state.chat.replyTo;
  bar.hidden = !reply;
  bar.replaceChildren();
  if (!reply) return;
  bar.append(
    h(
      "div",
      { class: "reply-main" },
      h("b", {}, reply.title ? `回复 ${reply.title}` : "回复这一条"),
      h("span", {}, reply.quote || "（没有可引用的文字）")
    ),
    h("button", {
      class: "reply-close",
      type: "button",
      title: "取消回复",
      onclick: clearReplyTo
    }, "×")
  );
}
function roundtableCardNode(data = {}, message = null, handled = false) {
  var _a2;
  const memo = data.memo || {};
  const participants = Array.isArray(data.participants) ? data.participants : [];
  const rounds = Array.isArray(data.rounds) ? data.rounds : [];
  const firstRound = rounds.find((round) => round.index === 1) || rounds[0] || {};
  const opinions = Array.isArray(firstRound.opinions) ? firstRound.opinions : [];
  const rows = opinions.length ? opinions : participants.map((item) => ({
    role: item.role,
    model: item.label,
    recommendation: "",
    reasons: [],
    risk: "",
    confidence: "medium"
  }));
  const total = Number(((_a2 = data.usage) == null ? void 0 : _a2.total) || 0);
  const tokenText = total >= 1e3 ? `${(total / 1e3).toFixed(1)}k` : String(total || 0);
  const confText = (value) => value === "high" ? "高" : value === "low" ? "低" : "中";
  const fallback = (opinion) => String(opinion.recommendation || opinion.text || "").split("\n")[0].slice(0, 300);
  const detailText = (opinion) => {
    if (!opinion.recommendation) return opinion.text || "";
    return [
      opinion.recommendation,
      Array.isArray(opinion.reasons) && opinion.reasons.length ? `理由：${opinion.reasons.join("；")}` : "",
      opinion.risk ? `风险：${opinion.risk}` : "",
      `置信度：${confText(opinion.confidence)}`
    ].filter(Boolean).join("\n");
  };
  const noteText = (value) => h("span", { class: "summary-note-text", title: value }, value);
  const whyDecision = String(memo.dissent || memo.consensus || "两席没有完全收敛，助理不替你拍板。").slice(0, 300);
  const acceptDecision = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    if (message == null ? void 0 : message.id) state.chat.roundtableHandled[message.id] = "accepted";
    await sendSuggestedText(`按决策圆桌的推荐继续：${memo.recommendation || "按推荐方案执行"}`);
  };
  const changeDecision = () => {
    const input = $("#chat-input");
    if (!input) return toast("先回到对话页再试", true);
    input.value = `关于「${data.question || "刚才的决策"}」，我不按圆桌推荐执行，我的想法是：`;
    input.focus();
  };
  const trainDecision = async (mode, event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await api("/api/decisions/rules", {
        method: "POST",
        body: { mode, question: data.question || "", recommendation: memo.recommendation || "" }
      });
      toast(mode === "auto" ? "好，这类决策以后我自己定" : "好，这类决策以后先问你");
    } catch (err) {
      button.disabled = false;
      toast(err.message, true);
    }
  };
  return h(
    "div",
    { class: "roundtable-card" },
    h(
      "div",
      { class: "roundtable-head" },
      h("span", { class: "roundtable-title" }, "决策圆桌"),
      h("span", { class: `roundtable-conf ${memo.confidence || "medium"}` }, `置信度 ${confText(memo.confidence)}`),
      data.diversity === "single" ? h("span", { class: "roundtable-conf warn" }, "单模型推演") : null,
      h("span", { class: "roundtable-meta" }, `${participants.length} 个模型 · ${rounds.length} 轮 · ${tokenText} tokens`)
    ),
    h("div", { class: "roundtable-question" }, data.question || ""),
    memo.needsUser && !handled ? h(
      "div",
      { class: "roundtable-decision" },
      h(
        "div",
        { class: "roundtable-decision-head" },
        h("span", { class: "roundtable-decision-dot" }),
        "需要你决定"
      ),
      h("div", { class: "roundtable-decision-why" }, memo.dissent ? `主要分歧：${whyDecision}` : "两席没有完全收敛，助理不替你拍板。"),
      h(
        "div",
        { class: "roundtable-decision-reco" },
        h("span", {}, "建议"),
        memo.recommendation || "没有形成明确推荐"
      ),
      h(
        "div",
        { class: "roundtable-decision-actions" },
        h("button", { class: "primary sm", onclick: acceptDecision }, "按推荐执行"),
        h("button", { class: "ghost sm", onclick: changeDecision }, "换个方案")
      ),
      h(
        "div",
        { class: "roundtable-decision-train" },
        h("span", { class: "muted small" }, "以后这类："),
        h("button", { class: "link-btn", onclick: (event) => trainDecision("auto", event) }, "你自己定"),
        h("button", { class: "link-btn", onclick: (event) => trainDecision("ask", event) }, "先问我")
      )
    ) : null,
    h(
      "table",
      { class: "roundtable-table" },
      h("thead", {}, h(
        "tr",
        {},
        h("th", {}, "席位"),
        h("th", {}, "结论"),
        h("th", {}, "置信度")
      )),
      h("tbody", {}, ...rows.map((opinion) => h(
        "tr",
        {},
        h(
          "td",
          { class: "who" },
          h("b", {}, opinion.role || "席位"),
          h("span", {}, opinion.model || "")
        ),
        h(
          "td",
          {},
          h("div", { class: "reco-mini" }, fallback(opinion) || "没有返回明确结论"),
          Array.isArray(opinion.reasons) && opinion.reasons.length ? h("div", { class: "reason-mini" }, h("b", {}, "理由："), opinion.reasons.slice(0, 2).join("；")) : null,
          opinion.risk ? h("div", { class: "risk-mini" }, h("b", {}, "风险："), opinion.risk) : null
        ),
        h(
          "td",
          { class: "conf-cell" },
          h("span", { class: `roundtable-conf ${opinion.confidence || "medium"}` }, confText(opinion.confidence))
        )
      )))
    ),
    h(
      "div",
      { class: "roundtable-summary" },
      h(
        "div",
        { class: "summary-head" },
        h("b", { class: "summary-label" }, "裁判结论"),
        h("span", { class: "roundtable-meta" }, `${rounds.length} 轮后收敛`)
      ),
      h("div", { class: "summary-reco" }, memo.recommendation || "没有形成明确结论"),
      memo.consensus || memo.dissent ? h(
        "div",
        { class: "summary-split" },
        memo.consensus ? h("div", { class: "summary-note good" }, h("span", {}, "一致"), noteText(memo.consensus)) : null,
        memo.dissent ? h("div", { class: "summary-note warn" }, h("span", {}, "分歧"), noteText(memo.dissent)) : null
      ) : null
    ),
    h(
      "details",
      { class: "roundtable-details" },
      h("summary", {}, "展开完整过程"),
      ...rounds.map((round) => h(
        "div",
        { class: "roundtable-round" },
        h("div", { class: "roundtable-round-title" }, round.index === 2 ? "第二轮 · 互相质疑" : "第一轮 · 独立判断"),
        ...(round.opinions || []).map((opinion) => h(
          "div",
          { class: "roundtable-opinion" },
          h(
            "div",
            { class: "roundtable-opinion-head" },
            h("b", {}, opinion.role || "席位"),
            h("span", {}, opinion.model || "")
          ),
          h("div", { class: "roundtable-opinion-text" }, detailText(opinion))
        ))
      ))
    )
  );
}
function chatMessageNode(message, options = {}) {
  var _a2;
  const mine = message.role === "user";
  const error = message.kind === "error";
  const images = (message.images || []).map((item) => typeof item === "string" ? item : item == null ? void 0 : item.sha).filter(Boolean).map((sha) => {
    const src = `/api/blobs/${sha}?token=${encodeURIComponent(state.token)}&v=2`;
    const img = h("img", {
      class: "chat-image",
      src,
      alt: "图片",
      loading: "eager",
      decoding: "async",
      title: "点击查看大图",
      onclick: () => openImageViewer(src, "图片")
    });
    const frame = h("div", { class: "chat-image-frame" }, img);
    const markLoaded = () => img.classList.add("loaded");
    img.addEventListener("load", markLoaded, { once: true });
    img.addEventListener("error", () => {
      markLoaded();
      frame.classList.add("broken");
      frame.setAttribute("data-label", "图片加载失败");
    }, { once: true });
    if (img.complete) queueMicrotask(markLoaded);
    return frame;
  });
  const files = (message.files || []).map(
    (file) => h(
      "div",
      { class: "chat-file-item", title: file.path || file.name },
      h("span", { class: "chat-file-icon" }, "📎"),
      h("span", { class: "chat-file-name" }, file.name)
    )
  );
  const textNode = h("div", { class: `chat-text${mine ? "" : " rich"}` }, mine ? message.text || "" : richText(message.text));
  const quoteNode = mine && message.replyTo && typeof message.replyTo === "object" ? h(
    "div",
    { class: "chat-quote" },
    h("b", {}, message.replyTo.title ? `回复 ${message.replyTo.title}` : "回复上一条"),
    h("span", {}, message.replyTo.quote || "")
  ) : null;
  const metaNode = message.compact || options.showMeta === false ? null : chatFootNode(message);
  const hasText = String(message.text || "").trim().length > 0 || Boolean(message.taskCard);
  if (message.kind === "flow") {
    return h(
      "div",
      { class: "chat-msg assistant flow-msg" },
      h(
        "div",
        { class: "chat-bubble flow-bubble", dataset: { flowRunId: message.flowRunId || "" } },
        flowCardBody(message.flowRunId)
      )
    );
  }
  if (message.roundtable) {
    return h(
      "div",
      { class: "chat-msg assistant" },
      h("div", { class: "chat-bubble roundtable-bubble" }, roundtableCardNode(message.roundtable, message, Boolean((_a2 = state.chat.roundtableHandled) == null ? void 0 : _a2[message.id])), metaNode)
    );
  }
  if (images.length && (message.kind === "image" || !hasText)) {
    return h(
      "div",
      { class: `chat-msg ${mine ? "user" : "assistant"} image-only` },
      h("div", { class: "chat-image-block" }, images),
      String(message.text || "").trim() || message.at ? h(
        "div",
        { class: "chat-image-meta" },
        String(message.text || "").trim(),
        String(message.text || "").trim() ? " · " : "",
        fmtTime(message.at)
      ) : null
    );
  }
  return h(
    "div",
    { class: `chat-msg ${mine ? "user" : "assistant"}${images.length ? " has-image" : ""}` },
    hasText ? h(
      "div",
      { class: `chat-bubble${error ? " error" : ""}` },
      quoteNode,
      textNode,
      message.taskCard ? taskCardNode(message.taskCard) : null,
      files.length ? h("div", { class: "chat-files" }, files) : null,
      metaNode
    ) : null,
    images.length ? h("div", { class: "chat-image-block" }, images) : null
  );
}
function todoCardNode() {
  const todos = state.chat.todos || [];
  if (!todos.length) return null;
  const done = todos.filter((item) => item.status === "completed").length;
  const percent = todos.length ? Math.round(done / todos.length * 100) : 0;
  const mark = { pending: "", in_progress: "◐", completed: "✓", cancelled: "×" };
  const node = h(
    "div",
    { class: "chat-msg assistant todo-msg" },
    h(
      "div",
      { class: "chat-bubble todo-bubble" },
      h(
        "div",
        { class: "todo-head" },
        h("b", {}, "当前计划"),
        h("span", { class: "spacer" }),
        h("span", { class: "todo-percent" }, `${done}/${todos.length} · ${percent}%`)
      ),
      h("div", { class: "flow-progress" }, h("i", { style: `width:${percent}%` })),
      h("ol", { class: "todo-list" }, ...todos.map((item) => h(
        "li",
        { class: `todo-item todo-${item.status}` },
        h("span", { class: `todo-mark ${item.status}` }, mark[item.status] || ""),
        h("span", { class: "todo-text" }, item.content || ""),
        item.status === "in_progress" ? h("span", { class: "todo-state" }, "进行中") : null
      )))
    )
  );
  node.dataset.key = "state:todo";
  node.dataset.sig = `todo:${todos.map((item) => `${item.status}:${item.content}`).join("|")}`;
  return node;
}
function runDetailNode(message, tools) {
  var _a2;
  const key = message._key || message.id || message.runId || "run";
  const isOpen = (_a2 = state.chat.openDetails) == null ? void 0 : _a2.has(key);
  const panel = h(
    "div",
    { class: "run-steps", hidden: !isOpen },
    ...tools.map((tool, index) => {
      var _a3;
      return h(
        "div",
        { class: `run-step${tool.ok ? "" : " bad"}` },
        h("span", { class: "run-step-no" }, String(((_a3 = tool.step) != null ? _a3 : index) + 1)),
        h("span", { class: "run-step-icon" }, toolIcon(tool.tool)),
        h("span", { class: "run-step-name" }, toolLabel(tool.tool)),
        h("span", { class: "run-step-arg" }, toolDigest(tool.tool, tool.args)),
        h("span", { class: "run-step-ms" }, tool.ms != null ? fmtElapsed(tool.ms) : ""),
        h("span", { class: `run-step-state${tool.ok ? "" : " bad"}` }, tool.ok ? "完成" : "失败")
      );
    })
  );
  const caret = chevronSvg("chat-detail-caret");
  const toggle = h("button", {
    class: "chat-detail",
    type: "button",
    "aria-expanded": isOpen ? "true" : "false",
    title: "查看这一轮的工具调用",
    onclick: (event) => {
      event.preventDefault();
      const closing = !panel.hidden;
      panel.hidden = closing;
      toggle.setAttribute("aria-expanded", closing ? "false" : "true");
      if (!state.chat.openDetails) state.chat.openDetails = /* @__PURE__ */ new Set();
      if (closing) state.chat.openDetails.delete(key);
      else state.chat.openDetails.add(key);
    }
  }, "详情", caret);
  return { toggle, panel };
}
function chatFootNode(message, tools = []) {
  var _a2, _b2;
  const mine = message.role === "user";
  const parts = [fmtTime(message.at)];
  const tokens = Number(((_a2 = message.usage) == null ? void 0 : _a2.input) || 0) + Number(((_b2 = message.usage) == null ? void 0 : _b2.output) || 0);
  if (tokens) parts.push(`${(tokens / 1e3).toFixed(1)}k tokens`);
  const detail = !mine && tools.length ? runDetailNode(message, tools) : null;
  return h(
    "div",
    { class: "chat-foot" },
    h(
      "div",
      { class: "chat-foot-row" },
      h("span", { class: "chat-time" }, parts.join(" · ")),
      (detail == null ? void 0 : detail.toggle) || null,
      mine ? null : replyButton(message),
      h("button", {
        class: "chat-copy",
        title: mine ? "复制这段文字" : "复制这一轮的文字",
        onclick: async () => {
          const ok = await copy(message.text || "");
          toast(ok ? "已复制" : "复制失败", !ok);
        }
      }, "复制")
    ),
    (detail == null ? void 0 : detail.panel) || null
  );
}
function fmtElapsed(ms) {
  const value = Number(ms) || 0;
  if (value < 1e3) return "<1 秒";
  const total = Math.round(value / 1e3);
  if (total < 60) return `${total} 秒`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes < 60) return `${minutes} 分 ${String(seconds).padStart(2, "0")} 秒`;
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分`;
}
function taskCardNode(card) {
  var _a2, _b2;
  const [, tone] = SESSION_STATUS[card.status] || ["", "idle"];
  const task = (((_a2 = state.chat.sessions) == null ? void 0 : _a2.tasks) || []).find((item) => item.id === card.id) || null;
  const liveTask = (state.live.tasks || []).find((item) => item.id === card.id) || null;
  const engine = (task == null ? void 0 : task.engine) || (task == null ? void 0 : task.worker) || (liveTask == null ? void 0 : liveTask.engine) || "builtin";
  return h(
    "div",
    { class: "task-card" },
    h(
      "div",
      { class: "task-card-head" },
      h("span", { class: `dot ${tone}` }),
      UI.engineBadge(engine, { label: (task == null ? void 0 : task.engineLabel) || (liveTask == null ? void 0 : liveTask.engineLabel), size: 14 }),
      h("strong", {}, card.title || "任务"),
      card.summary ? h("span", { class: "muted small" }, card.summary) : null,
      ((_b2 = liveTask == null ? void 0 : liveTask.members) == null ? void 0 : _b2.length) > 1 ? UI.agentStack(liveTask.members, { max: 3, size: 18, onclick: () => openLivePanel(card.id) }) : null
    ),
    h(
      "div",
      { class: "task-card-actions" },
      h("button", {
        class: "ghost sm",
        onclick: () => switchSession(card.id)
      }, "查看任务"),
      h("button", {
        class: "ghost sm",
        onclick: () => {
          switchSession(card.id).then(() => {
            var _a3;
            return (_a3 = $("#chat-input")) == null ? void 0 : _a3.focus();
          });
        }
      }, "插一句话")
    )
  );
}
function approvalDetailText(approval) {
  const args = (approval == null ? void 0 : approval.args) || {};
  return args.command ? `命令：${args.command}` : args.path && args.content !== void 0 ? `写入：${args.path}` : args.path && args.dest ? `${args.path} → ${args.dest}` : args.path ? `路径：${args.path}` : JSON.stringify(args).slice(0, 300);
}
function approvalNode(approval) {
  const detail = approvalDetailText(approval);
  const decide = async (approved, button, scope = "once") => {
    button.disabled = true;
    try {
      await api("/api/chat/approve", { method: "POST", body: { id: approval.id, approve: approved, scope } });
    } catch (err) {
      toast(err.message, true);
    }
  };
  return h(
    "div",
    { class: "approval-pop" },
    h(
      "div",
      { class: "approval-pop-head" },
      h("span", { class: "approval-pop-icon" }, "🔐"),
      h(
        "div",
        { class: "approval-pop-text" },
        h("strong", {}, `${toolLabel(approval.tool)} 需要你的允许`),
        h("div", { class: "approval-detail" }, detail)
      )
    ),
    h("div", { class: "approval-hint" }, approval.tool === "opencode" ? "仅这次：只放行这一个动作；本对话都允许：让 OpenCode 记住这类操作，之后不再询问。" : "仅这次：只放行这一次；本对话都允许：这个对话里同一工具不再询问。"),
    h(
      "div",
      { class: "approval-pop-actions" },
      h("button", { class: "sm ghost", onclick: (event) => decide(false, event.target) }, "拒绝"),
      h("button", { class: "sm ghost", onclick: (event) => decide(true, event.target, "session") }, "本对话都允许"),
      h("button", { class: "sm primary", onclick: (event) => decide(true, event.target) }, "仅这次")
    )
  );
}
function chatNodes() {
  const nodes = [];
  const keyed = (node, key, signature) => {
    if (node) {
      node.dataset.key = key;
      node.dataset.sig = signature;
    }
    return node;
  };
  if (state.chat.hasMore) {
    nodes.push(keyed(h("div", { class: "chat-more" }, h("button", {
      class: "ghost sm",
      onclick: async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await loadOlderChat();
        } catch (err) {
          toast(err.message, true);
        } finally {
          button.disabled = false;
        }
      }
    }, state.chat.loadingOlder ? "加载中…" : "加载更早的消息")), "state:more", String(state.chat.loadingOlder)));
  } else if (state.chat.messages.length) {
    nodes.push(keyed(h("div", { class: "chat-more done" }, "没有更早的消息了"), "state:more", "done"));
  }
  if (!state.chat.messages.length) {
    nodes.push(keyed(h(
      "div",
      { class: "chat-empty" },
      h("p", { class: "chat-empty-title" }, "有什么可以帮你的？")
    ), "state:empty", "empty"));
    return nodes;
  }
  const toolByRun = /* @__PURE__ */ new Map();
  for (const message of state.chat.messages) {
    if (message.role !== "tool") continue;
    const key = message.runId || "none";
    if (!toolByRun.has(key)) toolByRun.set(key, []);
    toolByRun.get(key).push(message);
  }
  const visible = state.chat.messages.filter((message) => message.role !== "tool" && !message.internal);
  const display = [];
  for (let index = 0; index < visible.length; index += 1) {
    const message = visible[index];
    if (message.role === "assistant" && message.runId) {
      const group = [message];
      while (index + 1 < visible.length && visible[index + 1].role === "assistant" && visible[index + 1].runId === message.runId) {
        index += 1;
        group.push(visible[index]);
      }
      display.push(mergeRunMessages(group));
    } else {
      display.push(message);
    }
  }
  display.forEach((message) => {
    const inRun = message.role === "assistant" && Boolean(message.runId);
    const node = chatMessageNode(message, { showMeta: !inRun });
    nodes.push(keyed(node, message._key || `msg:${message.id}`, message._signature || messageSignature(message)));
    if (inRun && message.kind !== "flow") {
      const tools = toolByRun.get(message.runId) || [];
      const bubble = node.querySelector(".chat-bubble");
      (bubble || node).appendChild(chatFootNode(message, tools));
    }
  });
  const todoNode = todoCardNode();
  if (todoNode) nodes.push(todoNode);
  if (state.chat.activity) {
    nodes.push(keyed(h(
      "div",
      { class: "chat-activity" },
      h("span", { class: "chat-activity-dot" }),
      h("span", { class: "chat-activity-text" }, state.chat.activity)
    ), "state:activity", state.chat.activity));
  }
  if (state.chat.streaming) {
    const streamBubble = h("div", { class: "chat-bubble streaming" });
    streamBubble.dataset.raw = state.chat.streaming;
    streamBubble.append(richText(state.chat.streaming));
    nodes.push(keyed(h("div", { class: "chat-msg assistant" }, streamBubble), "state:streaming", "streaming"));
  }
  if (chatBusy() && !state.chat.streaming && !state.chat.activity && !state.chat.approvals.length) {
    nodes.push(keyed(h(
      "div",
      { class: "chat-msg assistant" },
      h(
        "div",
        { class: "chat-bubble typing", title: "正在回复" },
        h("span", { class: "typing-dots" }, h("i"), h("i"), h("i"))
      )
    ), "state:typing", "typing"));
  }
  return nodes;
}
function mergeRunMessages(group) {
  var _a2, _b2, _c2, _d2;
  const first = group[0];
  const last = group[group.length - 1];
  const text = group.map((item) => String(item.text || "").trim()).filter(Boolean).join("\n");
  const images = group.flatMap((item) => item.images || []);
  const files = group.flatMap((item) => item.files || []);
  const merged = {
    ...last,
    id: first.id,
    text,
    compact: false,
    images,
    files,
    runId: first.runId,
    at: last.at,
    model: last.model || first.model,
    usage: last.usage || first.usage,
    runMs: (_a2 = last.runMs) != null ? _a2 : first.runMs,
    steps: (_b2 = last.steps) != null ? _b2 : first.steps,
    toolCount: (_c2 = last.toolCount) != null ? _c2 : first.toolCount
  };
  merged._key = `run:${first.runId}`;
  merged._signature = JSON.stringify([
    first.runId,
    group.map((item) => item.id).join(","),
    text.length,
    images.map((item) => typeof item === "string" ? item : item == null ? void 0 : item.sha).join(","),
    files.map((file) => file.name).join(","),
    last.at || "",
    (_d2 = last.runMs) != null ? _d2 : "",
    last.toolCount || 0,
    last.model || ""
  ]);
  return merged;
}
function messageSignature(message) {
  var _a2, _b2;
  return JSON.stringify([
    message.id,
    message.role,
    message.kind,
    String(message.text || "").length,
    // 收尾时只重建最后一条，把这一轮的页脚（时间/详情）补上。
    message.runMs != null ? 1 : 0,
    message.toolCount || 0,
    message.model || "",
    message.compact ? 1 : 0,
    (message.images || []).map((item) => typeof item === "string" ? item : item == null ? void 0 : item.sha).join(","),
    (message.files || []).map((file) => file.name).join(","),
    ((_a2 = message.taskCard) == null ? void 0 : _a2.status) || "",
    ((_b2 = state.chat.roundtableHandled) == null ? void 0 : _b2[message.id]) || ""
  ]);
}
function renderChatList(options = {}) {
  var _a2;
  const list = $("#chat-list");
  if (!list) return;
  let layer = document.getElementById("approval-layer");
  const host = document.querySelector(".chat-wrap");
  if (!layer) {
    layer = h("div", { id: "approval-layer", class: "approval-layer" });
  }
  if (host) {
    const composer = host.querySelector(".chat-composer");
    if (layer.parentElement !== host || composer && layer.nextSibling !== composer) {
      host.insertBefore(layer, composer || null);
    }
  }
  layer.replaceChildren(...state.chat.approvals.map(approvalNode));
  layer.classList.toggle("hidden", !state.chat.approvals.length);
  state.chat.messages = normalizeChatMessages(state.chat.messages);
  const desired = [];
  const desiredKeys = /* @__PURE__ */ new Set();
  for (const node of chatNodes()) {
    const key = (_a2 = node == null ? void 0 : node.dataset) == null ? void 0 : _a2.key;
    if (!key || desiredKeys.has(key)) continue;
    desiredKeys.add(key);
    desired.push(node);
  }
  const cache = state.chat.nodeCache || (state.chat.nodeCache = /* @__PURE__ */ new Map());
  const nextCache = /* @__PURE__ */ new Map();
  const previousHeight = list.scrollHeight;
  const previousTop = list.scrollTop;
  const nearBottom = previousHeight - previousTop - list.clientHeight < 160;
  for (const node of [...list.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) node.remove();
  }
  const seenKeys = /* @__PURE__ */ new Set();
  for (const child of [...list.children]) {
    const key = child.dataset.key;
    if (!key || !desiredKeys.has(key) || seenKeys.has(key)) {
      child.remove();
      continue;
    }
    seenKeys.add(key);
  }
  const existingByKey = /* @__PURE__ */ new Map();
  for (const child of list.children) {
    if (child.dataset.key && !existingByKey.has(child.dataset.key)) existingByKey.set(child.dataset.key, child);
  }
  desired.forEach((candidate, index) => {
    var _a3, _b2, _c2, _d2;
    const key = candidate.dataset.key;
    const signature = candidate.dataset.sig;
    const cached = cache.get(key);
    const existing = existingByKey.get(key);
    let node = candidate;
    if (((_a3 = cached == null ? void 0 : cached.node) == null ? void 0 : _a3.isConnected) && cached.sig === signature) {
      node = cached.node;
    } else if (existing && existing.dataset.sig === signature) {
      node = existing;
    } else if (((cached == null ? void 0 : cached.node) || existing) && key === "state:streaming") {
      node = ((_b2 = cached == null ? void 0 : cached.node) == null ? void 0 : _b2.isConnected) ? cached.node : existing;
      const bubble = node == null ? void 0 : node.querySelector(".chat-bubble");
      if (bubble && bubble.dataset.raw !== state.chat.streaming) {
        bubble.dataset.raw = state.chat.streaming;
        bubble.replaceChildren(richText(state.chat.streaming));
      }
    } else if (((cached == null ? void 0 : cached.node) || existing) && key === "state:activity") {
      node = ((_c2 = cached == null ? void 0 : cached.node) == null ? void 0 : _c2.isConnected) ? cached.node : existing;
      const text = node == null ? void 0 : node.querySelector(".chat-activity-text");
      if (text) text.textContent = state.chat.activity;
    } else {
      if ((_d2 = cached == null ? void 0 : cached.node) == null ? void 0 : _d2.isConnected) cached.node.remove();
      if (existing && existing !== (cached == null ? void 0 : cached.node)) existing.remove();
      if (!cache.has(key) && !existing && !key.startsWith("state:")) node.classList.add("enter");
    }
    nextCache.set(key, { node, sig: signature });
    const current = list.children[index];
    if (current !== node) list.insertBefore(node, current || null);
  });
  if (options.keepPosition) {
    list.scrollTop = previousTop + (list.scrollHeight - previousHeight);
  } else if (nearBottom || options.autoScroll === true) {
    list.scrollTop = list.scrollHeight;
  }
  state.chat.nodeCache = nextCache;
  renderPendingActions();
  renderChatFlows();
}
function updateStreamingBubble() {
  var _a2, _b2, _c2, _d2;
  const list = $("#chat-list");
  if (!list) return;
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
  let bubble = list.querySelector(".chat-bubble.streaming");
  if (!state.chat.streaming) {
    (_a2 = bubble == null ? void 0 : bubble.closest(".chat-msg")) == null ? void 0 : _a2.remove();
    return;
  }
  (_c2 = (_b2 = list.querySelector(".chat-bubble.typing")) == null ? void 0 : _b2.closest(".chat-msg")) == null ? void 0 : _c2.remove();
  (_d2 = list.querySelector(".chat-activity")) == null ? void 0 : _d2.remove();
  if (!bubble) {
    bubble = h("div", { class: "chat-bubble streaming" });
    list.append(h("div", { class: "chat-msg assistant" }, bubble));
  }
  if (bubble.dataset.raw !== state.chat.streaming) {
    bubble.dataset.raw = state.chat.streaming;
    bubble.replaceChildren(richText(state.chat.streaming));
  }
  if (nearBottom) list.scrollTop = list.scrollHeight;
}
function updateChatChrome() {
  const stop = $("#chat-stop");
  const send = $("#chat-send");
  const status = $("#chat-status");
  const clear = $("#chat-clear");
  const busy = chatBusy();
  if (stop) stop.classList.toggle("hidden", !busy);
  if (send) {
    send.disabled = false;
    send.title = busy ? "发送并打断当前回复（Enter）" : "发送（Enter）";
  }
  if (clear) clear.disabled = busy || !state.chat.messages.length;
  if (status) status.textContent = state.chat.outboxCount ? `主机暂时不可达，${state.chat.outboxCount} 条消息待发送` : "";
  updateGoalBar();
  updateChatMeta();
}
function updateGoalBar() {
  const bar = $("#goal-bar");
  if (!bar) return;
  const goal = state.chat.goal;
  if (!goal) {
    bar.classList.add("hidden");
    bar.replaceChildren();
    return;
  }
  bar.classList.remove("hidden");
  const label = { active: "进行中", paused: "已暂停", complete: "已完成", blocked: "卡住了" }[goal.status] || goal.status;
  const running = state.chat.pending && goal.status === "active";
  const act = async (body, message) => {
    try {
      const result = await api("/api/goal", { method: "POST", body });
      state.chat.goal = result.goal;
      updateGoalBar();
      if (result.started) toast("目标已开始推进");
      if (message) toast(message);
    } catch (err) {
      toast(err.message, true);
    }
  };
  bar.replaceChildren(
    h("span", { class: `goal-dot ${running ? "running" : goal.status}` }),
    h("button", {
      class: "goal-text",
      title: "查看目标详情",
      onclick: () => openGoalDetail()
    }, `目标 · ${label}${running ? " · 正在执行" : ""} · ${goal.rounds}/${goal.maxRounds} · ${goal.objective}`),
    h("span", { class: "spacer" }),
    goal.status === "active" ? h("button", { class: "ghost sm", onclick: () => act({ action: "paused", note: "用户暂停" }, "已暂停") }, "暂停") : goal.status === "paused" ? h("button", { class: "ghost sm", onclick: () => act({ action: "active" }, "继续") }, "继续") : null,
    goal.status !== "complete" ? h("button", { class: "ghost sm", onclick: () => act({ action: "complete" }, "目标已完成") }, "完成") : null,
    h("button", { class: "ghost sm", onclick: () => openGoalDetail() }, "详情"),
    h("button", { class: "ghost sm", onclick: () => act({ action: "clear" }, "已清掉目标") }, "移除")
  );
}
function openGoalDetail() {
  const goal = state.chat.goal;
  if (!goal) return;
  const objective = h("textarea", { rows: "3", value: goal.objective });
  const rounds = h("input", { type: "number", min: "1", max: "200", value: String(goal.maxRounds) });
  const statusText = { active: "进行中", paused: "已暂停", complete: "已完成", blocked: "卡住了" }[goal.status] || goal.status;
  const save = async () => {
    try {
      const result = await api("/api/goal", {
        method: "POST",
        body: { action: "edit", objective: objective.value, maxRounds: Number(rounds.value) || goal.maxRounds }
      });
      state.chat.goal = result.goal;
      updateGoalBar();
      closeModal();
      toast("目标已更新");
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "目标详情")),
    h(
      "div",
      { class: "modal-body" },
      h(
        "div",
        { class: "goal-facts" },
        h("span", {}, `状态：${statusText}`),
        h("span", {}, `轮次：${goal.rounds} / ${goal.maxRounds}`),
        h("span", {}, `创建：${fmtTime(goal.createdAt)}`),
        goal.updatedAt ? h("span", {}, `更新：${fmtTime(goal.updatedAt)}`) : null
      ),
      goal.note ? h("div", { class: "goal-note" }, `最近备注：${goal.note}`) : null,
      h("div", { class: "field" }, h("span", {}, "目标"), objective),
      h("div", { class: "field" }, h("span", {}, "最多自动跑几轮"), rounds)
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "关闭"),
      h("button", { class: "primary", onclick: save }, "保存")
    )
  ));
}
function openGoalDialog() {
  const input = h("textarea", { rows: "3", placeholder: "比如：把 docs/ 里过期的截图全部更新掉" });
  const rounds = h("input", { type: "number", min: "1", max: "200", value: "40" });
  const submit = async () => {
    try {
      const result = await api("/api/goal", {
        method: "POST",
        body: { action: "create", objective: input.value, maxRounds: Number(rounds.value) || 40 }
      });
      state.chat.goal = result.goal;
      closeModal();
      updateGoalBar();
      toast("目标已设定，它会一轮一轮往下做");
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "设一个长期目标")),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "field" }, h("span", {}, "要完成什么"), input),
      h("div", { class: "field" }, h("span", {}, "最多自动跑几轮"), rounds)
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: submit }, "开始")
    )
  ));
  input.focus();
}
function currentProviderBalanceText() {
  var _a2, _b2;
  const providerId = (_b2 = (_a2 = state.chat.quickModels) == null ? void 0 : _a2.default) == null ? void 0 : _b2.provider;
  if (!providerId) return "";
  const provider = (state.balance.providers || []).find((item) => item.id === providerId);
  if (!provider) return "";
  if (provider.kind === "balance") {
    const value = Number(provider.balance);
    if (!Number.isFinite(value)) return "";
    return `${provider.name} ${money(provider.currency, value)}`;
  }
  if (provider.kind === "quota") {
    const windows = orderedQuotaWindows(provider);
    const primary = windows[0];
    if (!primary) return "";
    const monthly = windows.find((window2) => window2.id === "monthly");
    const extra = monthly && monthly.id !== primary.id ? ` · 月 ${monthly.remainingPercent}%` : "";
    return `${provider.name} ${primary.short} ${primary.remainingPercent}%${extra}`;
  }
  return "";
}
function updateChatMeta() {
  var _a2, _b2, _c2, _d2;
  const node = $("#app-status");
  if (!node) return;
  const device = ((_b2 = (_a2 = state.bootstrap) == null ? void 0 : _a2.device) == null ? void 0 : _b2.name) || "本机";
  const model = ((_c2 = state.chat.quickModels) == null ? void 0 : _c2.default) ? `${state.chat.quickModels.default.model}` : "未配置模型";
  const run = state.chat.lastRun;
  const workspace = ((_d2 = currentSession()) == null ? void 0 : _d2.workdir) || state.workspace || "";
  const providerBalance = currentProviderBalanceText();
  const showWorkspace = !window.matchMedia("(max-width: 720px)").matches;
  const parts = [device, model, providerBalance, showWorkspace && workspace ? `工作区 ${truncate(workspace, 52)}` : ""];
  if (run) {
    if (run.steps) parts.push(`${run.steps} 步`);
    if (run.tools) parts.push(`${run.tools} 次工具`);
    const usage = run.usage;
    if ((usage == null ? void 0 : usage.input) || (usage == null ? void 0 : usage.output)) parts.push(`${usage.input || 0} in / ${usage.output || 0} out`);
  }
  const goal = state.chat.goal;
  const left = h("span", { class: "app-status-left" }, parts.filter(Boolean).join(" · "));
  const right = h(
    "span",
    { class: "app-status-right" },
    goal ? h("span", { class: `app-status-goal ${goal.status}` }, `目标 ${goal.rounds}/${goal.maxRounds}`) : null,
    state.chat.planMode ? h("span", { class: "app-status-plan" }, "计划模式") : null,
    state.chat.approvalMode === "auto" ? h("span", { class: "app-status-plan" }, "完全权限") : null
  );
  node.replaceChildren(left, right);
}
let chatLoadSeq = 0;
async function refreshChat(sid = state.chat.sessionId) {
  if (state.chat.cacheSid !== sid) {
    state.chat.nodeCache = /* @__PURE__ */ new Map();
    state.chat.cacheSid = sid;
  }
  const seq = ++chatLoadSeq;
  const [data, pending] = await Promise.all([
    api(`/api/chat/messages?limit=60&sid=${encodeURIComponent(sid)}&todos=1`),
    api("/api/approvals").catch(() => null)
  ]);
  if (seq !== chatLoadSeq || sid !== state.chat.sessionId) return;
  const fetched = normalizeChatMessages(data.messages || []);
  const fetchedIds = new Set(fetched.map((message) => message.id).filter(Boolean));
  const newest = fetched.reduce((max, message) => Math.max(max, Date.parse(message.at) || 0), 0);
  const keep = (state.chat.messages || []).filter((message) => (message == null ? void 0 : message.id) && !fetchedIds.has(message.id) && (Date.parse(message.at) || 0) >= newest);
  state.chat.messages = collapseAssistantFragments(
    normalizeChatMessages([...fetched, ...keep])
  );
  state.chat.hasMore = Boolean(data.hasMore);
  state.chat.loaded = true;
  state.chat.todos = Array.isArray(data.todos) ? data.todos : [];
  if (fetched.some((message) => message.kind === "flow")) {
    if (!(state.flows.runs || []).length) void refreshFlows();
  }
  const known = new Set(state.chat.approvals.map((item) => item.id));
  for (const item of (pending == null ? void 0 : pending.approvals) || []) {
    if ((item.sessionId || "main") !== sid || known.has(item.id)) continue;
    state.chat.approvals.push({ id: item.id, tool: item.tool, args: item.args });
  }
  renderChatList({ autoScroll: true });
  updateChatChrome();
}
async function refreshSessions() {
  var _a2;
  const data = await api("/api/sessions").catch(() => null);
  if (!data) return;
  const tasks = data.tasks || [];
  const subagents = data.subagents || [];
  state.chat.sessions = { main: data.main, tasks, subagents };
  trackSessionStatuses(tasks);
  if (state.chat.sessionId !== "main" && !sessionById(state.chat.sessionId)) {
    focusAssistantComposer();
    void refreshChat("main").catch(() => {
    });
    toast("会话不存在，已返回主会话", true);
  }
  if (state.chat.sessionId === "main") {
    if (((_a2 = data.main) == null ? void 0 : _a2.status) === "running") {
      state.chat.pending = true;
      updateChatChrome();
    } else {
      state.chat.pending = false;
      state.chat.runId = null;
      state.chat.streaming = "";
      state.chat.activity = "";
      state.chat.approvals = [];
      updateChatChrome();
    }
  } else {
    const task = sessionById(state.chat.sessionId);
    state.chat.pending = (task == null ? void 0 : task.status) === "running";
    if (!state.chat.pending) {
      state.chat.activity = "";
      state.chat.streaming = "";
    }
    updateChatChrome();
  }
  renderSessionList();
  renderRunningTasks();
  renderNavBadges();
  renderLiveFlows();
  updateThreadHead();
  updateChatMeta();
}
async function refreshWorkers(force = false) {
  try {
    const data = await api(`/api/workers${force ? "?refresh=1" : ""}`);
    state.workers = data.workers || [];
    state.workerOptions = data.options || [];
    state.workerDefault = data.default || "";
  } catch (e) {
  }
}
function scheduleLiveRefresh(delay = 350) {
  if (state.liveDebounce) clearTimeout(state.liveDebounce);
  state.liveDebounce = setTimeout(() => {
    state.liveDebounce = null;
    void refreshLive();
  }, delay);
}
async function refreshLive() {
  if (state.live.loading) return;
  state.live.loading = true;
  try {
    const data = await api("/api/live");
    state.live = {
      tasks: data.tasks || [],
      main: data.main || null,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      loading: false
    };
    renderLiveWorkers();
    void refreshFlows();
  } catch (e) {
    state.live.loading = false;
  }
}
const FLOW_STATUS_LABEL = {
  running: ["进行中", "run"],
  awaiting_task: ["等任务", "wait"],
  done: ["已完成", "done"],
  failed: ["失败", "bad"],
  cancelled: ["已取消", "bad"]
};
const FLOW_STEP_LABEL = {
  pending: ["待做", ""],
  in_progress: ["进行中", "run"],
  done: ["完成", "done"],
  failed: ["失败", "bad"],
  skipped: ["跳过", ""],
  cancelled: ["取消", "bad"]
};
const FLOW_STEP_KIND = {
  agent: "助手",
  task: "任务",
  manual: "手动"
};
async function refreshFlows() {
  if (state.flows.loading) return;
  state.flows.loading = true;
  try {
    const [defs, runs] = await Promise.all([
      api("/api/flows").catch(() => ({ flows: state.flows.defs || [] })),
      api("/api/flow-runs?limit=30").catch(() => ({ runs: state.flows.runs || [] }))
    ]);
    state.flows.defs = defs.flows || [];
    state.flows.runs = runs.runs || [];
    state.flows.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  } finally {
    state.flows.loading = false;
  }
  renderLiveFlows();
  renderNavBadges();
  if (state.route === "flows" && !state.flows.loadingView) render({ silent: true });
  if (state.route === "assistant" && document.querySelector(".flow-card-body")) {
    refreshFlowCardBodies();
  }
  if (state.route === "assistant" && document.querySelector(".todo-msg")) {
    renderChatList();
  }
}
function scheduleFlowsRefresh(delay = 300) {
  if (state.flows.timer) clearTimeout(state.flows.timer);
  state.flows.timer = setTimeout(() => {
    state.flows.timer = null;
    void refreshFlows();
  }, delay);
}
function activeFlowRuns() {
  return (state.flows.runs || []).filter((run) => !["done", "failed", "cancelled"].includes(run.status));
}
function flowPercentBar(run, className = "flow-progress") {
  const percent = Math.max(0, Math.min(100, Number(run == null ? void 0 : run.percent) || 0));
  return h(
    "div",
    { class: className, role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(percent) },
    h("i", { style: `width:${percent}%` })
  );
}
function renderChatFlows() {
  const box = document.getElementById("chat-flows");
  if (!box) return;
  const current = state.chat.sessionId || "main";
  const runs = (state.flows.runs || []).filter((run) => (run.sessionId || "main") === current).slice(0, 3);
  if (!runs.length) {
    box.classList.add("hidden");
    box.replaceChildren();
    return;
  }
  box.classList.remove("hidden");
  box.replaceChildren(...runs.map((run) => {
    var _a2, _b2;
    const [label, tone] = FLOW_STATUS_LABEL[run.status] || [run.status, ""];
    const currentStep = (_a2 = run.steps) == null ? void 0 : _a2[run.currentStepIndex];
    const active = !["done", "failed", "cancelled"].includes(run.status);
    const actions = flowActionButtons(run);
    return h(
      "div",
      { class: `chat-flow-card${active ? " active" : ""}` },
      h(
        "div",
        { class: "chat-flow-head" },
        h("span", { class: "chat-flow-name" }, run.flowName || "流程"),
        h("span", { class: `task-tag ${tone === "bad" ? "error" : tone}` }, label),
        h("span", { class: "chat-flow-step" }, currentStep ? `当前：${currentStep.title}` : `${run.completed}/${run.total} 步`),
        h("span", { class: "spacer" }),
        h("span", { class: "flow-percent" }, `${(_b2 = run.percent) != null ? _b2 : 0}%`),
        ...actions
      ),
      flowPercentBar(run, "flow-progress chat-flow-progress")
    );
  }));
}
function flowStepRow(run, step) {
  const [label, tone] = FLOW_STEP_LABEL[step.status] || ["待做", ""];
  const isCurrent = step.id === run.currentStepId && !["done", "failed", "cancelled", "skipped"].includes(step.status);
  const tail = [];
  if (step.kind && step.kind !== "agent") tail.push(h("span", { class: "flow-step-kind" }, FLOW_STEP_KIND[step.kind] || step.kind));
  if (step.taskId) {
    tail.push(h("button", {
      class: "ghost sm",
      onclick: () => {
        state.chat.sessionId = step.taskId;
        state.chat.loaded = false;
        navigate("assistant");
      }
    }, "看任务"));
  }
  return h(
    "li",
    { class: `flow-step flow-step-${step.status}${isCurrent ? " current" : ""}` },
    h("span", { class: `flow-step-dot ${tone}` }, step.status === "done" ? "✓" : step.status === "failed" ? "!" : step.status === "cancelled" ? "×" : ""),
    h("span", { class: "flow-step-title" }, step.title || step.id),
    h("span", { class: "spacer" }),
    tail,
    h("span", { class: `flow-step-state ${tone}` }, label),
    step.error ? h("div", { class: "flow-step-error" }, step.error) : null,
    step.result && step.status === "done" ? h("div", { class: "flow-step-result" }, step.result) : null
  );
}
function flowActionButtons(run, options = {}) {
  var _a2;
  const current = (_a2 = run.steps) == null ? void 0 : _a2[run.currentStepIndex];
  const active = !["done", "failed", "cancelled"].includes(run.status);
  const actions = [];
  if (options.actions === false) return actions;
  if (active && (current == null ? void 0 : current.kind) === "manual") {
    actions.push(h("button", {
      class: "sm primary",
      onclick: async (event) => {
        event.currentTarget.disabled = true;
        try {
          await api(`/api/flow-runs/${run.id}/complete`, { method: "POST", body: { stepId: current.id } });
          await refreshFlows();
        } catch (err) {
          toast(err.message, true);
          event.currentTarget.disabled = false;
        }
      }
    }, "完成这一步"));
  }
  if (active) {
    actions.push(h("button", {
      class: "sm ghost",
      title: "取消流程",
      onclick: async (event) => {
        event.currentTarget.disabled = true;
        try {
          await api(`/api/flow-runs/${run.id}/cancel`, { method: "POST" });
          await refreshFlows();
        } catch (err) {
          toast(err.message, true);
          event.currentTarget.disabled = false;
        }
      }
    }, "取消"));
  }
  if (!active && run.status !== "done") {
    actions.push(h("button", {
      class: "sm ghost",
      title: "从失败/取消的那一步重跑",
      onclick: async (event) => {
        event.currentTarget.disabled = true;
        try {
          await api(`/api/flow-runs/${run.id}/retry`, { method: "POST", body: {} });
          await refreshFlows();
        } catch (err) {
          toast(err.message, true);
          event.currentTarget.disabled = false;
        }
      }
    }, "重跑这一步"));
  }
  return actions;
}
function flowRunCard(run, options = {}) {
  var _a2, _b2, _c2, _d2;
  const [label, tone] = FLOW_STATUS_LABEL[run.status] || [run.status, ""];
  const current = (_a2 = run.steps) == null ? void 0 : _a2[run.currentStepIndex];
  const active = !["done", "failed", "cancelled"].includes(run.status);
  const actions = flowActionButtons(run, options);
  return h(
    "div",
    { class: `flow-card${active ? " active" : ""}`, dataset: { runId: run.id } },
    h(
      "div",
      { class: "flow-card-head" },
      h("span", { class: "flow-card-title" }, run.flowName || "流程"),
      h("span", { class: `task-tag ${tone === "bad" ? "error" : tone}` }, label),
      h("span", { class: "spacer" }),
      h("span", { class: "flow-percent" }, `${(_b2 = run.percent) != null ? _b2 : 0}%`)
    ),
    flowPercentBar(run),
    h(
      "div",
      { class: "flow-card-meta muted small" },
      `${(_c2 = run.completed) != null ? _c2 : 0}/${(_d2 = run.total) != null ? _d2 : 0} 步完成`,
      current ? ` · 当前：${current.title}` : "",
      run.deviceName ? ` · ${run.deviceName}` : "",
      run.createdAt ? ` · ${fmtTime(run.createdAt)}` : ""
    ),
    h("ol", { class: "flow-steps" }, ...(run.steps || []).map((step) => flowStepRow(run, step))),
    run.error && run.status !== "failed" ? h("div", { class: "flow-card-error" }, run.error) : null,
    actions.length ? h("div", { class: "flow-card-actions" }, ...actions) : null
  );
}
function flowCardBody(runId) {
  const run = (state.flows.runs || []).find((item) => item.id === runId);
  if (!run) return h("div", { class: "flow-card-body muted small" }, "流程进度加载中…");
  return flowCardNode(run);
}
function flowCardNode(run) {
  return h("div", { class: "flow-card-body" }, flowRunCard(run));
}
function refreshFlowCardBodies() {
  var _a2, _b2;
  for (const body of document.querySelectorAll(".flow-card-body")) {
    const runId = ((_b2 = (_a2 = body == null ? void 0 : body.closest("[data-flow-run-id]")) == null ? void 0 : _a2.dataset) == null ? void 0 : _b2.flowRunId) || body.dataset.flowRunId;
    if (!runId) continue;
    const run = (state.flows.runs || []).find((item) => item.id === runId);
    if (!run) continue;
    body.replaceChildren(flowRunCard(run));
  }
}
function flowView() {
  const defs = state.flows.defs || [];
  const runs = state.flows.runs || [];
  const startForm = (flow) => (event) => {
    const button = event.currentTarget;
    const values = {};
    const card = button.closest(".flow-def");
    for (const input of (card == null ? void 0 : card.querySelectorAll("[data-flow-param]")) || []) {
      values[input.dataset.flowParam] = input.value;
    }
    button.disabled = true;
    api("/api/flow-runs", { method: "POST", body: { flowId: flow.id, params: values } }).then(async () => {
      toast(`流程「${flow.name}」已启动`);
      await refreshFlows();
    }).catch((err) => {
      toast(err.message, true);
      button.disabled = false;
    });
  };
  const defCard = (flow) => {
    var _a2;
    return h(
      "div",
      { class: "card flow-def", style: "display:grid;gap:12px" },
      h(
        "div",
        { class: "row", style: "gap:10px;align-items:flex-start" },
        h(
          "div",
          { style: "flex:1;min-width:0" },
          h("div", { style: "font-weight:650" }, flow.name),
          flow.description ? h("div", { class: "muted small", style: "margin-top:4px" }, flow.description) : null,
          h("div", { class: "muted small mono", style: "margin-top:4px" }, `${flow.id} · ${((_a2 = flow.steps) == null ? void 0 : _a2.length) || 0} 步`)
        ),
        h("button", { class: "sm ghost", onclick: () => openFlowForm(flow) }, "编辑"),
        h("button", {
          class: "sm danger",
          onclick: async () => {
            const ok = await confirmDialog({ title: "删除流程", message: `删除流程「${flow.name}」？已有运行记录不受影响。`, confirmText: "删除", danger: true });
            if (!ok) return;
            try {
              await api(`/api/flows/${encodeURIComponent(flow.id)}`, { method: "DELETE" });
              toast("流程已删除");
              await refreshFlows();
            } catch (err) {
              toast(err.message, true);
            }
          }
        }, "删除")
      ),
      h("ol", { class: "flow-def-steps" }, ...(flow.steps || []).map(
        (step, index) => h(
          "li",
          { class: "flow-def-step" },
          h("span", { class: "flow-def-step-no" }, String(index + 1)),
          h("span", { class: "flow-def-step-title" }, step.title),
          h("span", { class: "flow-step-kind" }, FLOW_STEP_KIND[step.kind] || step.kind || "助手"),
          h("span", { class: "spacer" }),
          step.employee ? h("span", { class: "muted small" }, step.employee) : null
        )
      )),
      (flow.params || []).length ? h(
        "div",
        { class: "flow-params", style: "display:grid;gap:8px" },
        ...(flow.params || []).map((param) => h(
          "label",
          { class: "field", style: "margin:0" },
          h("span", {}, `${param.name}${param.required ? " *" : ""}${param.description ? ` · ${param.description}` : ""}`),
          h("input", { placeholder: param.description || param.name, dataset: { flowParam: param.name } })
        ))
      ) : null,
      h(
        "div",
        { class: "row", style: "gap:8px" },
        h("button", { class: "sm primary", onclick: startForm(flow) }, "启动流程"),
        h("span", { class: "muted small" }, "启动后每一步的进度会实时显示在对话里和左侧「正在干活」")
      )
    );
  };
  const active = runs.filter((run) => !["done", "failed", "cancelled"].includes(run.status));
  const history2 = runs.filter((run) => !active.includes(run));
  return h(
    "div",
    { style: "display:grid;gap:16px" },
    h(
      "div",
      { class: "toolbar" },
      h("span", { class: "muted small" }, `${defs.length} 个流程 · ${active.length} 个正在运行`),
      h("span", { class: "muted small" }, "也可以在对话里说「把这件事做成流程」，让助理帮你建"),
      h("span", { class: "spacer" }),
      h("button", { class: "ghost sm", onclick: () => refreshFlows() }, "刷新"),
      h("button", { class: "primary sm", onclick: () => openFlowForm(null) }, "＋ 新建流程")
    ),
    active.length ? h("div", { class: "section-title" }, h("h2", {}, "正在运行")) : null,
    ...active.map((run) => h("div", { class: "card", style: "padding:14px" }, flowRunCard(run))),
    h("div", { class: "section-title" }, h("h2", {}, "流程模板")),
    defs.length ? h("div", { style: "display:grid;gap:12px" }, ...defs.map(defCard)) : h("div", { class: "card empty" }, h("span", { class: "big" }, "🧭"), "还没有流程。新建一个，或让助理把常做的事做成流程。"),
    h("div", { class: "section-title", style: "margin-top:8px" }, h("h2", {}, "运行记录")),
    history2.length ? h("div", { style: "display:grid;gap:12px" }, ...history2.slice(0, 30).map((run) => h("div", { class: "card", style: "padding:14px" }, flowRunCard(run)))) : h("div", { class: "muted small" }, "还没有运行记录。")
  );
}
function openFlowForm(flow = null) {
  const name = h("input", { value: (flow == null ? void 0 : flow.name) || "", placeholder: "例如：每周汇报" });
  const idInput = h("input", { value: (flow == null ? void 0 : flow.id) || "", placeholder: "留空自动生成（字母、数字、点、横线）" });
  const description = h("textarea", { rows: "2", placeholder: "这个流程做什么、什么时候用" }, (flow == null ? void 0 : flow.description) || "");
  const stepsBox = h("div", { style: "display:grid;gap:8px" });
  const paramsInput = h("input", { value: ((flow == null ? void 0 : flow.params) || []).map((item) => `${item.name}${item.required ? "*" : ""}`).join("，"), placeholder: "可选参数，逗号分隔，例如 week，company" });
  const stepState = ((flow == null ? void 0 : flow.steps) || []).map((step) => ({
    title: step.title || "",
    kind: step.kind || "agent",
    instructions: step.instructions || "",
    employee: step.employee || ""
  }));
  if (!stepState.length) stepState.push({ title: "", kind: "agent", instructions: "", employee: "" });
  const renderSteps = () => {
    stepsBox.replaceChildren(...stepState.map((step, index) => h(
      "div",
      { class: "flow-form-step", dataset: { index: String(index) }, style: "display:grid;gap:6px;padding:10px;border:1px solid var(--line);border-radius:12px" },
      h(
        "div",
        { class: "row", style: "gap:8px;align-items:center" },
        h("span", { class: "muted small" }, `第 ${index + 1} 步`),
        h("input", { value: step.title, placeholder: "步骤名，例如：收集数据", style: "flex:1", oninput: (event) => {
          step.title = event.target.value;
        } }),
        h(
          "select",
          { onchange: (event) => {
            step.kind = event.target.value;
          } },
          h("option", { value: "agent", selected: step.kind === "agent" }, "助手执行"),
          h("option", { value: "task", selected: step.kind === "task" }, "新建任务"),
          h("option", { value: "manual", selected: step.kind === "manual" }, "我来完成")
        ),
        h("button", {
          class: "ghost sm",
          title: "删除这一步",
          onclick: () => {
            stepState.splice(index, 1);
            if (!stepState.length) stepState.push({ title: "", kind: "agent", instructions: "", employee: "" });
            renderSteps();
          }
        }, "删除")
      ),
      h("textarea", { rows: "2", placeholder: "这一步具体做什么（会作为指令交给助手/任务）", oninput: (event) => {
        step.instructions = event.target.value;
      } }, step.instructions),
      step.kind === "task" ? h("input", { value: step.employee, placeholder: "交给哪个员工（可选，留空用通用执行）", oninput: (event) => {
        step.employee = event.target.value;
      } }) : null
    )));
  };
  renderSteps();
  const submit = async () => {
    const steps = stepState.filter((step) => step.title.trim() || step.instructions.trim()).map((step) => ({
      id: "",
      title: step.title.trim() || "步骤",
      kind: step.kind,
      instructions: step.instructions.trim(),
      employee: step.kind === "task" ? step.employee.trim() : ""
    }));
    try {
      if (!name.value.trim()) return toast("给流程起个名字", true);
      if (!steps.length) return toast("至少要有 1 个步骤", true);
      const params = paramsInput.value.split(/[,，\s]+/u).map((item) => item.trim()).filter(Boolean).map((item) => ({
        name: item.replace(/\*$/, ""),
        required: item.endsWith("*")
      }));
      await api("/api/flows", {
        method: "POST",
        body: {
          id: idInput.value.trim() || (flow == null ? void 0 : flow.id) || "",
          name: name.value.trim(),
          description: description.value.trim(),
          steps,
          params
        }
      });
      closeModal();
      toast("流程已保存");
      await refreshFlows();
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, flow ? "编辑流程" : "新建流程")),
    h(
      "div",
      { class: "modal-body", style: "display:grid;gap:12px" },
      h("div", { class: "field" }, h("span", {}, "名称"), name),
      h("div", { class: "field" }, h("span", {}, "流程 id（可选）"), idInput),
      h("div", { class: "field" }, h("span", {}, "说明"), description),
      h(
        "div",
        { class: "field" },
        h("span", {}, "步骤（按顺序执行）"),
        stepsBox,
        h("button", { class: "ghost sm", onclick: () => {
          stepState.push({ title: "", kind: "agent", instructions: "", employee: "" });
          renderSteps();
        } }, "＋ 添加步骤")
      ),
      h("div", { class: "field" }, h("span", {}, "参数（可选，带 * 表示必填）"), paramsInput),
      h("div", { class: "hint-box" }, "「助手执行」会在对话里开一轮模型；「新建任务」会开一个后台任务会话并等它完成；「我来完成」会停下来等你点完成。")
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: submit }, "保存")
    )
  ));
}
function renderLiveFlows() {
  const box = $("#live-flows");
  if (!box) return;
  const runs = activeFlowRuns().slice(0, 4);
  if (!runs.length) {
    box.classList.add("hidden");
    box.replaceChildren();
    return;
  }
  box.classList.remove("hidden");
  box.replaceChildren(
    h(
      "div",
      { class: "live-workers-head", role: "button", tabindex: "0", onclick: () => navigate("flows") },
      h("b", {}, "正在跑的流程"),
      h("span", { class: "spacer" }),
      h("span", {}, String(runs.length))
    ),
    ...runs.map((run) => {
      var _a2, _b2, _c2;
      return h(
        "button",
        {
          class: "live-task live-flow",
          type: "button",
          title: `${run.flowName} · ${run.completed}/${run.total} 步 · ${run.percent}%`,
          onclick: () => navigate("flows")
        },
        h("span", { class: "live-task-title" }, run.flowName || "流程"),
        h("span", { class: "flow-mini-bar" }, h("i", { style: `width:${Math.max(0, Math.min(100, Number(run.percent) || 0))}%` })),
        h(
          "span",
          { class: "live-task-meta" },
          h("span", { class: "dot run" }),
          h("span", {}, `${run.completed}/${run.total} 步 · ${(_a2 = run.percent) != null ? _a2 : 0}%${((_c2 = (_b2 = run.steps) == null ? void 0 : _b2[run.currentStepIndex]) == null ? void 0 : _c2.title) ? ` · ${run.steps[run.currentStepIndex].title}` : ""}`)
        )
      );
    })
  );
}
function engineMetaOf(id) {
  return state.workers.find((worker) => worker.id === id) || state.workers.find((worker) => worker.id === "builtin") || { id: id || "builtin", name: id || "内置", icon: id || "builtin", color: "#959595", available: true };
}
function engineLabelOf(id) {
  return engineMetaOf(id).name || id || "内置";
}
function shortWorkerVersion(value) {
  return String(value || "").replace(/^GitHub Copilot CLI\s*/i, "").replace(/^codex-cli\s*/i, "").replace(/^opencode\s*/i, "").replace(/\s*\(Claude Code\)\s*$/i, "").trim().split(/\s+/)[0] || "";
}
function liveTaskStatusTone(task) {
  if (!task) return "off";
  if (task.status === "running") return "run";
  if (task.status === "waiting") return "wait";
  if (task.status === "blocked") return "bad";
  if (task.status === "review") return "review";
  return "idle";
}
function renderLiveWorkers() {
  const box = $("#live-workers");
  if (!box) return;
  const current = state.chat.sessionId || "main";
  const tasks = (state.live.tasks || []).filter((task) => task.status === "running" && task.id !== current).slice(0, 6);
  if (!tasks.length) {
    box.classList.add("hidden");
    box.replaceChildren();
    return;
  }
  box.classList.remove("hidden");
  box.replaceChildren(
    h(
      "div",
      {
        class: "live-workers-head",
        role: "button",
        tabindex: "0",
        title: "查看所有正在干活的成员",
        onclick: () => openLivePanel(""),
        onkeydown: (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openLivePanel("");
          }
        }
      },
      h("b", {}, "正在干活"),
      h("span", { class: "spacer" }),
      h("span", {}, String(tasks.length))
    ),
    ...tasks.map(
      (task) => h(
        "button",
        {
          class: `live-task${task.id === current ? " current" : ""}`,
          type: "button",
          title: `${task.title}${task.lastLine ? ` · ${task.lastLine}` : ""}`,
          onclick: () => switchSession(task.id)
        },
        h("span", { class: "live-task-title" }, task.title || "未命名任务"),
        UI.agentStack(task.members || [], {
          className: "live-task-stack",
          max: 3,
          size: 20,
          onclick: (event) => {
            var _a2;
            (_a2 = event == null ? void 0 : event.stopPropagation) == null ? void 0 : _a2.call(event);
            openLivePanel(task.id);
          }
        }),
        h(
          "span",
          { class: "live-task-meta" },
          h("span", { class: `dot ${liveTaskStatusTone(task)}` }),
          h("span", {}, `${task.engineLabel || engineLabelOf(task.engine)}${task.model ? ` · ${task.model}` : ""}`),
          (() => {
            const running = (task.members || []).filter((member) => member.status === "running").length;
            if (running) return h("span", {}, `${running} 个在跑`);
            if (task.status === "idle") return h("span", {}, "排队");
            return null;
          })()
        )
      )
    )
  );
}
function liveMemberRow(member) {
  const taskStatus = ["idle", "running", "waiting", "review", "blocked"].includes(member.status) ? member.status : "done";
  return h(
    "div",
    { class: "live-member" },
    UI.avatar({
      name: member.employeeName || member.title || "成员",
      avatar: member.employeeAvatar || (member.employeeName ? member.employeeName.slice(0, 1) : "·"),
      color: member.employeeColor || member.workerColor || "var(--accent)",
      size: "sm"
    }),
    h(
      "div",
      { class: "live-member-name" },
      h("b", {}, member.employeeName || (member.isSubagent ? member.title : "主执行")),
      h(
        "small",
        {},
        `${member.workerLabel || engineLabelOf(member.worker)}${member.workerVersion ? ` ${shortWorkerVersion(member.workerVersion)}` : ""}${member.modelLabel || member.model ? ` · ${member.modelLabel || member.model}` : ""}${member.isSubagent ? " · 子 Agent" : ""}`
      )
    ),
    h(
      "div",
      { class: "live-member-side" },
      UI.taskTag(taskStatus),
      h("button", {
        class: "ghost sm",
        onclick: () => {
          closeModal();
          switchSession(member.sessionId);
        }
      }, member.isSubagent ? "查看" : "进入")
    )
  );
}
function liveGroupNode(task) {
  const head = h(
    "div",
    { class: "live-group-head" },
    UI.engineBadge(task.engine || "builtin", { label: task.engineLabel || engineLabelOf(task.engine) }),
    h("b", {}, task.title || "未命名任务"),
    h("span", { class: "spacer" }),
    UI.taskTag(task.status),
    h("button", {
      class: "ghost sm",
      onclick: () => {
        closeModal();
        switchSession(task.id);
      }
    }, "进入任务")
  );
  return h(
    "div",
    { class: "live-group" },
    head,
    ...(task.members || []).map(liveMemberRow),
    h(
      "div",
      { class: "live-member", style: "grid-template-columns:1fr" },
      h(
        "div",
        { class: "live-member-name" },
        h("small", {}, task.lastLine || (task.status === "review" ? "等待验收" : "正在执行"))
      )
    )
  );
}
function renderLivePanel(taskId = "") {
  const tasks = (state.live.tasks || []).filter((task) => !taskId || task.id === taskId);
  const main = state.live.main;
  const content = h(
    "div",
    { class: "live-panel" },
    h(
      "div",
      { class: "live-panel-top" },
      h("span", { class: "muted small" }, state.live.updatedAt ? `更新于 ${fmtTime(state.live.updatedAt)}` : "实时状态"),
      h("span", { class: "spacer" }),
      h("button", {
        class: "ghost sm",
        onclick: async () => {
          await refreshLive();
          openLivePanel(taskId);
        }
      }, "刷新"),
      h("button", {
        class: "ghost sm",
        onclick: () => {
          closeModal();
        }
      }, "关闭")
    ),
    main && !taskId ? liveGroupNode({
      id: "main",
      title: main.title || "主助理",
      status: "running",
      engine: "builtin",
      engineLabel: "内置",
      members: main.members || [],
      lastLine: "正在和你对话"
    }) : null,
    ...tasks.map(liveGroupNode),
    !tasks.length && !(main && !taskId) ? h("div", { class: "empty" }, h("span", { class: "big" }, "·"), "现在没有在干活的任务") : null
  );
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, taskId ? "任务现场" : "正在干活")),
    h("div", { class: "modal-body" }, content)
  ), { className: "live-panel-modal", live: true });
  state.liveOpenTask = taskId;
}
function openLivePanel(taskId = "") {
  state.liveOpenTask = taskId;
  renderLivePanel(taskId);
}
function balanceTone(provider) {
  if (provider.status === "error") return "bad";
  if (provider.status === "unsupported" || provider.kind === "local") return "muted";
  if (provider.kind === "quota") {
    const windows = provider.windows || [];
    if (windows.some((window2) => window2.status === "rate-limited")) return "bad";
    if (windows.some((window2) => Number(window2.remainingPercent) <= 10)) return "warn";
    return "ok";
  }
  if (provider.kind === "balance") {
    const value = Number(provider.balance);
    const threshold = provider.currency === "CNY" ? 5 : 1;
    if (provider.available === false || value <= 0) return "bad";
    if (Number.isFinite(value) && value <= threshold) return "warn";
    return "ok";
  }
  if (provider.status === "warning") return "warn";
  return "ok";
}
const QUOTA_SHORT = { rolling: "5h", weekly: "周", monthly: "月" };
const QUOTA_WINDOW_ORDER = { rolling: 0, weekly: 1, monthly: 2 };
function quotaWindows(provider) {
  return (provider.windows || []).map((window2) => ({
    ...window2,
    short: QUOTA_SHORT[window2.id] || window2.label
  }));
}
function orderedQuotaWindows(provider) {
  return quotaWindows(provider).sort((left, right) => {
    var _a2, _b2;
    return ((_a2 = QUOTA_WINDOW_ORDER[left.id]) != null ? _a2 : 9) - ((_b2 = QUOTA_WINDOW_ORDER[right.id]) != null ? _b2 : 9);
  });
}
function primaryQuotaWindow(provider) {
  return orderedQuotaWindows(provider)[0] || null;
}
function balanceShort(provider) {
  if (provider.kind === "balance") {
    const symbol = provider.currency === "CNY" ? "¥" : "$";
    const value = Number(provider.balance);
    return Number.isFinite(value) ? `${symbol}${value.toFixed(2)}` : "—";
  }
  if (provider.kind === "quota") {
    const primary = primaryQuotaWindow(provider);
    return primary ? `${primary.short} ${primary.remainingPercent}%` : "套餐";
  }
  if (provider.status === "error") return "查询失败";
  if (provider.kind === "local") return "本地模型";
  return "查后台";
}
async function refreshBalance(force = false) {
  if (state.balance.loading) return;
  state.balance.loading = true;
  renderBalanceWidget();
  let changed = false;
  try {
    const data = await api(`/api/models/balance${force ? "?force=1" : ""}`, { timeoutMs: 2e4 });
    const providers = data.providers || [];
    const signature = JSON.stringify(providers.map((provider) => ({
      id: provider.id,
      status: provider.status,
      balance: provider.balance,
      available: provider.available,
      windows: (provider.windows || []).map((window2) => [window2.id, window2.percent, window2.status]),
      model: provider.model,
      plans: provider.plans
    })));
    changed = signature !== state.balanceSignature;
    state.balanceSignature = signature;
    state.balance = {
      providers,
      updatedAt: data.updatedAt || "",
      loading: false,
      error: ""
    };
  } catch (err) {
    state.balance.loading = false;
    state.balance.error = err.message;
  }
  renderBalanceWidget();
  updateChatMeta();
  if (state.balanceModalOpen) {
    if (changed) openBalanceModal(false);
    else {
      updateBalanceTimestamp();
      updateBalanceLoadingState();
    }
  }
}
function updateBalanceLoadingState() {
  const button = document.getElementById("balance-refresh");
  if (!button) return;
  button.disabled = state.balance.loading;
  button.textContent = state.balance.loading ? "读取中…" : "刷新";
}
function updateBalanceTimestamp() {
  const node = document.getElementById("balance-updated");
  if (!node) return;
  node.textContent = state.balance.updatedAt ? `更新于 ${fmtTime(state.balance.updatedAt)}` : "正在读取…";
}
function renderBalanceWidget() {
  const host = $("#balance-widget");
  if (!host) return;
  const providers = state.balance.providers || [];
  const tones = providers.map(balanceTone);
  const tone = tones.includes("bad") ? "bad" : tones.includes("warn") ? "warn" : tones.includes("ok") ? "ok" : "muted";
  const summary = providers.length ? providers.slice(0, 3).map((provider) => `${provider.name} ${balanceShort(provider)}`).join(" · ") : "还没有配置服务商";
  const signature = `${tone}|${summary}`;
  host.hidden = false;
  if (host.dataset.signature === signature && host.firstChild) return;
  host.dataset.signature = signature;
  host.replaceChildren(
    h(
      "button",
      {
        class: "balance-query",
        type: "button",
        title: `余额查询 · ${summary}`,
        onclick: () => openBalanceModal(true)
      },
      walletSvg("balance-query-icon"),
      h("span", { class: "balance-query-label" }, "余额查询"),
      h("span", { class: "spacer" }),
      h("span", { class: `balance-query-dot ${tone}` }),
      h("span", { class: "console-toggle-arrow" }, "›")
    )
  );
}
function formatReset(iso) {
  const time = Date.parse(String(iso || ""));
  if (!Number.isFinite(time)) return "";
  const diff = time - Date.now();
  if (diff <= 0) return "即将重置";
  const minutes = Math.round(diff / 6e4);
  if (minutes < 60) return `${minutes} 分钟后重置`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} 小时 ${minutes % 60} 分后重置`;
  return `${Math.floor(hours / 24)} 天后重置`;
}
function money(currency, value) {
  const symbol = currency === "CNY" ? "¥" : currency === "USD" ? "$" : "";
  const number = Number(value);
  return Number.isFinite(number) ? `${symbol}${number.toFixed(2)}` : "—";
}
function openExternalUrl(url) {
  var _a2;
  if (!url) return;
  if ((_a2 = window.n0tsDesktop) == null ? void 0 : _a2.openExternal) {
    window.n0tsDesktop.openExternal(url).catch(() => {
    });
    return;
  }
  window.open(url, "_blank", "noopener");
}
const GO_PLAN_LABELS = { go: "Go", "go-plus": "Go Plus", "go-teams": "Go Teams" };
function quotaWindowNode(provider, window2, planLimit) {
  const ratio = planLimit ? planLimit * (window2.id === "rolling" ? 0.2 : window2.id === "weekly" ? 0.5 : 1) : 0;
  const remaining = ratio ? ratio * (window2.remainingPercent / 100) : 0;
  const level = window2.status === "rate-limited" || window2.remainingPercent <= 0 ? "bad" : window2.remainingPercent <= 10 ? "warn" : "";
  return h(
    "div",
    { class: "quota-window" },
    h(
      "div",
      { class: "quota-head" },
      h("span", { class: "quota-label" }, window2.label),
      h("span", { class: `quota-remain ${level}` }, `剩 ${window2.remainingPercent}%`)
    ),
    h(
      "div",
      { class: "quota-bar" },
      h("i", { class: level, style: `width:${Math.max(0, Math.min(100, window2.remainingPercent))}%` })
    ),
    h(
      "div",
      { class: "quota-meta" },
      h("span", {}, ratio ? `${money("USD", remaining)} / ${money("USD", ratio)}` : `已用 ${window2.percent}%`),
      h("span", {}, formatReset(window2.resetsAt))
    )
  );
}
function balanceChipLabel(provider, tone) {
  if (provider.status === "error") return "查询失败";
  if (tone === "bad") return provider.kind === "quota" ? "已限流" : "余额不足";
  if (tone === "warn") return "需注意";
  if (tone === "muted") return "无接口";
  return "正常";
}
function balancePrimary(provider) {
  if (provider.kind === "balance") return { value: money(provider.currency, provider.balance), label: "余额" };
  if (provider.kind === "quota") {
    const window2 = primaryQuotaWindow(provider);
    return window2 ? { value: `${window2.remainingPercent}%`, label: `${window2.short} 剩余` } : { value: "—", label: "套餐额度" };
  }
  if (provider.status === "error") return { value: "查询失败", label: "" };
  if (provider.kind === "local") return { value: "本地", label: "模型" };
  return { value: "—", label: "后台查看" };
}
function balanceSecondary(provider) {
  if (provider.kind === "quota") {
    const window2 = primaryQuotaWindow(provider);
    return window2 ? formatReset(window2.resetsAt) : "";
  }
  if (provider.kind === "balance") return `${provider.modelCount || 0} 个模型`;
  if (provider.status === "error") return provider.error || "查询失败";
  if (provider.kind === "local") return "本地运行";
  return provider.note || "";
}
function balanceWindowChips(provider) {
  const windows = orderedQuotaWindows(provider);
  if (!windows.length) return null;
  return h(
    "div",
    { class: "balance-chips" },
    ...windows.map((window2) => {
      const level = window2.status === "rate-limited" || window2.remainingPercent <= 0 ? "bad" : window2.remainingPercent <= 10 ? "warn" : "";
      return h(
        "span",
        { class: `balance-chip ${level}`, title: formatReset(window2.resetsAt) || window2.label },
        h("span", {}, window2.short),
        h("b", {}, `${window2.remainingPercent}%`)
      );
    })
  );
}
function balanceLinks(provider) {
  const links = [];
  if (provider.billingUrl) links.push(h("button", { class: "link-btn", onclick: () => openExternalUrl(provider.billingUrl) }, "充值 / 套餐"));
  if (provider.docsUrl) links.push(h("button", { class: "link-btn", onclick: () => openExternalUrl(provider.docsUrl) }, "接口说明"));
  return links.length ? h("div", { class: "balance-actions" }, ...links) : null;
}
function balanceDetails(provider) {
  var _a2, _b2;
  const detail = [];
  if (provider.kind === "balance" && ((_a2 = provider.items) == null ? void 0 : _a2.length)) {
    detail.push(h(
      "div",
      { class: "balance-items" },
      ...provider.items.map((item) => h(
        "div",
        { class: "balance-item" },
        h("span", {}, item.label),
        h("b", {}, money(provider.currency, item.value))
      ))
    ));
  }
  if (provider.kind === "quota") {
    const planKeys = Object.keys(provider.plans || {});
    const activePlan = planKeys.includes(state.goPlan) ? state.goPlan : planKeys[0] || "";
    const planLimit = activePlan ? Number((_b2 = provider.plans) == null ? void 0 : _b2[activePlan]) || 0 : 0;
    if (planKeys.length) {
      const select = h("select", {
        class: "quota-plan-select",
        onchange: async (event) => {
          const next = event.currentTarget.value;
          state.goPlan = next;
          await api("/api/config", { method: "PUT", body: { ui: { goPlan: next } } }).catch(() => {
          });
          openBalanceModal(false);
        }
      }, ...planKeys.map((key) => h("option", { value: key, selected: key === activePlan }, GO_PLAN_LABELS[key] || key)));
      detail.push(h(
        "div",
        { class: "quota-plan" },
        h("span", {}, "套餐"),
        select,
        planLimit ? h("span", { class: "muted small" }, `${provider.model || "当前模型"} · 月上限 ${money("USD", planLimit)}`) : null
      ));
    }
    detail.push(...orderedQuotaWindows(provider).map((window2) => quotaWindowNode(provider, window2, planLimit)));
  }
  if (provider.note) detail.push(h("p", { class: "muted small balance-note" }, provider.note));
  if (provider.error) detail.push(h("p", { class: "error small balance-note" }, provider.error));
  const links = balanceLinks(provider);
  if (links) detail.push(links);
  return detail;
}
function balanceTile(provider) {
  const tone = balanceTone(provider);
  const primary = balancePrimary(provider);
  const secondary = balanceSecondary(provider);
  const detail = balanceDetails(provider);
  const detailNode = detail.length ? h("div", { class: "balance-tile-detail", hidden: true }, ...detail) : null;
  const more = detail.length ? h("button", {
    class: "balance-tile-more",
    type: "button",
    title: "展开详情",
    onclick: (event) => {
      event.stopPropagation();
      if (detailNode) detailNode.hidden = !detailNode.hidden;
    }
  }, "⋯") : null;
  return h(
    "div",
    { class: "balance-tile" },
    h(
      "div",
      { class: "balance-tile-head" },
      h("span", { class: `balance-card-dot ${tone}` }),
      h("b", {}, provider.name),
      h("span", { class: `chiptone ${tone}` }, balanceChipLabel(provider, tone)),
      provider.isDefault ? h("span", { class: "muted small" }, "默认") : null,
      more
    ),
    h(
      "div",
      { class: "balance-tile-value" },
      h("b", {}, primary.value),
      h("span", {}, primary.label)
    ),
    balanceWindowChips(provider),
    secondary ? h("div", { class: "balance-tile-sub" }, secondary) : null,
    detailNode
  );
}
function openBalanceModal(force = false) {
  if (force) {
    void refreshBalance(true);
  }
  const providers = state.balance.providers || [];
  const lowNotify = switchInput({
    checked: state.balanceNotify !== false,
    onchange: async () => {
      state.balanceNotify = lowNotify.checked;
      localStorage.setItem("n0ts.balanceNotify", state.balanceNotify ? "1" : "0");
      await api("/api/config", { method: "PUT", body: { balanceNotify: lowNotify.checked } }).catch(() => {
      });
      toast(lowNotify.checked ? "额度提醒已开启" : "额度提醒已关闭");
    }
  });
  const list = providers.length ? h("div", { class: "balance-grid" }, ...providers.map(balanceTile)) : h("p", { class: "muted" }, "还没有配置服务商。到「模型」里填 API Key 后，这里会显示余额或套餐额度。");
  const content = h(
    "div",
    { class: "balance-dialog" },
    h(
      "div",
      { class: "balance-dialog-head" },
      h(
        "div",
        {},
        h("h2", {}, "服务商额度"),
        h(
          "div",
          { id: "balance-updated", class: "muted small" },
          state.balance.updatedAt ? `更新于 ${fmtTime(state.balance.updatedAt)}` : "正在读取…"
        )
      ),
      h(
        "div",
        { class: "balance-head-actions" },
        h("button", {
          id: "balance-refresh",
          class: "primary sm",
          type: "button",
          disabled: state.balance.loading,
          onclick: () => openBalanceModal(true)
        }, state.balance.loading ? "读取中…" : "刷新")
      )
    ),
    h(
      "label",
      {
        class: "row balance-alert-line",
        title: "提醒会写进主会话；软件不在前台时再弹系统通知。"
      },
      lowNotify,
      h("span", {}, "额度快用完时提醒")
    ),
    state.balance.error ? h("p", { class: "error small" }, state.balance.error) : null,
    list
  );
  const previous = document.querySelector(".modal.balance-modal");
  const scrollTop = (previous == null ? void 0 : previous.scrollTop) || 0;
  openModal(content, {
    className: "balance-modal balance-view-cards",
    onClose: () => {
      state.balanceModalOpen = false;
    }
  });
  state.balanceModalOpen = true;
  const next = document.querySelector(".modal.balance-modal");
  if (next) next.scrollTop = scrollTop;
}
function sessionById(id) {
  if (!id || id === "main") return state.chat.sessions.main || null;
  for (const list of [state.chat.sessions.tasks, state.chat.sessions.subagents]) {
    const hit = (list || []).find((item) => item.id === id);
    if (hit) return hit;
  }
  return null;
}
function isMissingSessionError(err) {
  return (err == null ? void 0 : err.status) === 404 || (err == null ? void 0 : err.code) === "session_missing" || /会话不存在|已不存在|已删除|not found/i.test(String((err == null ? void 0 : err.message) || ""));
}
function currentSession() {
  if (state.chat.sessionId === "main") {
    return state.chat.sessions.main || { id: "main", title: "主会话", kind: "main", status: "idle" };
  }
  return sessionById(state.chat.sessionId);
}
function chatBusy() {
  var _a2;
  if (state.chat.pending) return true;
  return ((_a2 = currentSession()) == null ? void 0 : _a2.status) === "running";
}
const SESSION_STATUS = {
  idle: ["排队", "idle"],
  running: ["进行中", "run"],
  waiting: ["待决策", "wait"],
  review: ["待验收", "wait"],
  done: ["已完成", "done"],
  blocked: ["错误", "bad"],
  cancelled: ["已取消", "bad"]
};
function renderSessionList() {
  const session = currentSession() || state.chat.sessions.main;
  const name = $("#current-session-name");
  if (name) name.textContent = (session == null ? void 0 : session.title) || "主会话";
  const tag = $("#current-session-tag");
  if (tag) {
    if (!session || session.id === "main") {
      tag.classList.add("hidden");
      tag.textContent = "";
    } else {
      const [label] = SESSION_STATUS[session.status] || ["进行中", "run"];
      const cls = session.status === "blocked" ? "error" : session.status === "waiting" ? "wait" : session.status === "review" ? "review" : session.status === "done" ? "done" : "running";
      tag.className = `task-tag ${cls}`;
      tag.textContent = label;
      tag.classList.remove("hidden");
    }
  }
  renderPendingActions();
}
function pendingTasks() {
  return (state.chat.sessions.tasks || []).filter((task) => !task.archived && ["waiting", "blocked"].includes(task.status)).sort((a, b) => {
    const rank = (task) => task.status === "waiting" ? 0 : 1;
    return rank(a) - rank(b) || String(b.lastMessageAt || b.updatedAt || b.createdAt || "").localeCompare(String(a.lastMessageAt || a.updatedAt || a.createdAt || ""));
  });
}
function pendingRoundtableMessages() {
  const messages = state.chat.messages || [];
  const handled = state.chat.roundtableHandled || {};
  let lastUser = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "user") {
      lastUser = index;
      break;
    }
  }
  return messages.map((message, index) => ({ message, index })).filter(({ message, index }) => {
    var _a2, _b2;
    return index > lastUser && ((_b2 = (_a2 = message.roundtable) == null ? void 0 : _a2.memo) == null ? void 0 : _b2.needsUser) && !handled[message.id];
  }).slice(-1);
}
function renderPendingActions(force = false) {
  const box = $("#pending-actions");
  if (!box) return;
  const tasks = pendingTasks();
  const roundtables = pendingRoundtableMessages();
  if (!tasks.length && !roundtables.length) {
    box.classList.add("hidden");
    box.replaceChildren();
    box.dataset.sig = "";
    if (state.chat.pendingOpenId) state.chat.pendingOpenId = "";
    return;
  }
  const ids = [...tasks.map((task) => task.id), ...roundtables.map(({ message }) => `rt:${message.id}`)];
  if (!ids.includes(state.chat.pendingOpenId)) {
    state.chat.pendingOpenId = "";
  }
  const signature = [
    ...tasks.map((task) => `${task.id}:${task.status}:${JSON.stringify(task.decision || {})}:${task.lastLine || ""}`),
    ...roundtables.map(({ message }) => {
      var _a2, _b2;
      return `rt:${message.id}:${((_b2 = (_a2 = message.roundtable) == null ? void 0 : _a2.memo) == null ? void 0 : _b2.recommendation) || ""}`;
    }),
    state.chat.pendingOpenId,
    state.chat.pendingCollapsed,
    JSON.stringify(state.chat.pendingPick),
    JSON.stringify(state.chat.roundtableHandled)
  ].join("~");
  if (!force && box.dataset.sig === signature) return;
  box.dataset.sig = signature;
  box.classList.remove("hidden");
  box.classList.toggle("collapsed", Boolean(state.chat.pendingCollapsed));
  box.replaceChildren(
    h(
      "div",
      { class: "pending-actions-head" },
      h("span", { class: "pending-actions-title" }, "需要你处理"),
      h("span", { class: "pending-actions-count" }, String(tasks.length + roundtables.length)),
      h("span", { class: "pending-actions-hint" }, "只显示需要你现在决定的事"),
      h("button", {
        class: "pending-actions-toggle",
        onclick: () => {
          state.chat.pendingCollapsed = !state.chat.pendingCollapsed;
          renderPendingActions(true);
        }
      }, state.chat.pendingCollapsed ? "展开" : "收起")
    ),
    h(
      "div",
      { class: "pending-actions-list" },
      ...tasks.map((task) => pendingActionNode(task)),
      ...roundtables.map(({ message }) => roundtablePendingNode(message))
    )
  );
}
function pendingActionNode(task) {
  const isError = task.status === "blocked";
  const open = state.chat.pendingOpenId === task.id;
  const kindLabel = isError ? "错误" : "待决策";
  const decision = task.decision || {};
  const question = String(decision.question || task.lastLine || (isError ? "任务卡住了" : "需要你决定")).slice(0, 300);
  const detail = String(decision.detail || task.lastLine || "").slice(0, 1e3);
  const options = (Array.isArray(decision.options) ? decision.options : []).slice(0, 6).map((option) => {
    if (typeof option === "string") return { label: option, detail: "" };
    return {
      label: String((option == null ? void 0 : option.label) || (option == null ? void 0 : option.title) || "").slice(0, 120),
      detail: String((option == null ? void 0 : option.detail) || (option == null ? void 0 : option.desc) || "").slice(0, 300)
    };
  }).filter((option) => option.label);
  const picked = Math.min(Math.max(Number(state.chat.pendingPick[task.id]) || 0, 0), Math.max(0, options.length - 1));
  const row = h(
    "button",
    {
      class: "pending-action-row",
      onclick: () => {
        state.chat.pendingOpenId = open ? "" : task.id;
        renderPendingActions(true);
      }
    },
    h("span", { class: `task-tag ${isError ? "error" : "wait"}` }, kindLabel),
    h("span", { class: "pending-action-title" }, task.title || "未命名任务"),
    h("span", { class: "pending-action-question" }, question),
    h("span", { class: "pending-action-chev" }, "⌄")
  );
  const children = [row];
  if (open) {
    const optionNodes = options.map((option, index) => h(
      "button",
      {
        class: `pending-option${index === picked ? " selected" : ""}`,
        onclick: () => {
          state.chat.pendingPick[task.id] = index;
          renderPendingActions(true);
        }
      },
      h("span", { class: "radio" }),
      h(
        "span",
        { class: "copy" },
        h("span", { class: "name" }, option.label),
        option.detail ? h("span", { class: "desc" }, option.detail) : null
      )
    ));
    const note = h("textarea", {
      placeholder: options.length ? "补充说明（可选）" : "直接说怎么处理（可选）",
      value: state.chat.pendingDraft[task.id] || "",
      oninput: (event) => {
        state.chat.pendingDraft[task.id] = event.target.value;
      }
    });
    const confirm = h("button", {
      class: "primary sm",
      onclick: async (event) => {
        var _a2;
        const button = event.currentTarget;
        button.disabled = true;
        const parts = [];
        if (options.length) parts.push(`选择：${((_a2 = options[picked]) == null ? void 0 : _a2.label) || options[0].label}`);
        const text = String(note.value || "").trim();
        if (text) parts.push(`补充：${text}`);
        if (!parts.length) parts.push(isError ? "请继续处理这个错误" : "按你的建议继续");
        try {
          await api("/api/sessions/update", {
            method: "POST",
            body: {
              sid: task.id,
              action: "reply",
              text: parts.join("\n"),
              autoApprove: state.chat.approvalMode === "auto"
            }
          });
          delete state.chat.pendingDraft[task.id];
          delete state.chat.pendingPick[task.id];
          state.chat.pendingOpenId = "";
          toast(`已让《${task.title || "任务"}》继续`);
          await refreshSessions();
          if (state.chat.sessionId === task.id) await refreshChat(task.id).catch(() => {
          });
        } catch (err) {
          toast(err.message, true);
          button.disabled = false;
        }
      }
    }, isError ? "按这个处理" : "确认并继续");
    children.push(h(
      "div",
      { class: "pending-action-detail" },
      detail ? h("p", { class: "pending-action-text" }, detail) : null,
      optionNodes.length ? h("div", { class: "pending-options" }, ...optionNodes) : null,
      note,
      h(
        "div",
        { class: "pending-action-foot" },
        h("button", {
          class: "ghost sm",
          onclick: async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            try {
              await api("/api/sessions/update", { method: "POST", body: { sid: task.id, action: "ignore" } });
              state.chat.pendingOpenId = "";
              toast(`已忽略《${task.title || "任务"}》的这条待决策`);
              await refreshSessions();
            } catch (err) {
              toast(err.message, true);
              button.disabled = false;
            }
          }
        }, "忽略"),
        h("button", {
          class: "ghost sm",
          onclick: () => {
            state.chat.pendingOpenId = "";
            renderPendingActions(true);
          }
        }, "先放着"),
        confirm
      )
    ));
  }
  return h("div", { class: `pending-action${open ? " open" : ""}` }, ...children);
}
function roundtablePendingNode(message) {
  const id = `rt:${message.id}`;
  const open = state.chat.pendingOpenId === id;
  const data = message.roundtable || {};
  const memo = data.memo || {};
  const question = String(data.question || "需要你选一个方向").slice(0, 300);
  const why = String(memo.dissent || memo.consensus || "两席没有完全收敛，助理无法自行拍板。").slice(0, 300);
  const row = h(
    "button",
    {
      class: "pending-action-row",
      onclick: () => {
        state.chat.pendingOpenId = open ? "" : id;
        renderPendingActions(true);
      }
    },
    h("span", { class: "task-tag wait" }, "待决策"),
    h("span", { class: "pending-action-title" }, "决策圆桌"),
    h("span", { class: "pending-action-question" }, question),
    h("span", { class: "pending-action-chev" }, "⌄")
  );
  const children = [row];
  if (open) {
    const accept = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      state.chat.roundtableHandled[message.id] = "accepted";
      state.chat.pendingOpenId = "";
      renderPendingActions(true);
      await sendSuggestedText(`按决策圆桌的推荐继续：${memo.recommendation || "按推荐方案执行"}`);
    };
    children.push(h(
      "div",
      { class: "pending-action-detail" },
      h("p", { class: "pending-action-text" }, memo.dissent ? `主要分歧：${why}` : "两席没有完全收敛，助理不替你拍板。"),
      h(
        "div",
        { class: "pending-rt-reco" },
        h("span", { class: "muted small" }, "建议"),
        h("b", {}, memo.recommendation || "没有形成明确推荐")
      ),
      h(
        "div",
        { class: "pending-action-foot" },
        h("button", {
          class: "ghost sm",
          onclick: () => {
            const input = $("#chat-input");
            if (!input) return;
            input.value = `关于「${question}」，我不按圆桌推荐执行，我的想法是：`;
            input.focus();
            state.chat.pendingOpenId = "";
            renderPendingActions(true);
          }
        }, "换个方案"),
        h("button", {
          class: "ghost sm",
          onclick: () => {
            state.chat.pendingOpenId = "";
            renderPendingActions(true);
          }
        }, "先放着"),
        h("button", { class: "primary sm", onclick: accept }, "按推荐执行")
      )
    ));
  }
  return h("div", { class: `pending-action${open ? " open" : ""}` }, ...children);
}
function openSessionPicker() {
  void openSessionPickerAsync();
}
async function openSessionPickerAsync() {
  if (!state.chat.loaded || !state.chat.sessions.tasks.length) {
    await refreshSessions().catch(() => {
    });
  }
  const all = [state.chat.sessions.main, ...(state.chat.sessions.tasks || []).filter((task) => !task.archived)].filter(Boolean);
  const currentId = state.chat.sessionId;
  let query = "";
  const list = h("div", { class: "session-picker-list" });
  const search = h("input", {
    placeholder: "搜索会话…",
    oninput: (event) => {
      query = event.target.value.trim().toLowerCase();
      renderList();
    }
  });
  const tags = (session) => {
    if (session.archived) return ["已归档", "archived"];
    if (session.id === currentId) return ["当前", "running"];
    if (session.id === "main") return ["主会话", "running"];
    if (session.status === "waiting") return ["待决策", "wait"];
    if (session.status === "blocked") return ["错误", "error"];
    if (session.status === "review") return ["待验收", "review"];
    if (session.status === "done") return ["已完成", "done"];
    if (session.status === "cancelled") return ["已取消", "archived"];
    if (session.status === "running") return ["进行中", "running"];
    return ["排队", "running"];
  };
  function renderList() {
    const matched = all.filter((session) => {
      if (!query) return true;
      return `${session.title || ""} ${session.lastLine || ""} ${session.objective || ""}`.toLowerCase().includes(query);
    });
    const groups = [
      ["当前", (session) => session.id === currentId],
      ["主会话", (session) => session.id === "main" && session.id !== currentId],
      ["需要处理", (session) => session.id !== currentId && session.id !== "main" && !session.archived && ["waiting", "blocked"].includes(session.status)],
      ["进行中", (session) => session.id !== currentId && session.id !== "main" && !session.archived && ["running", "idle"].includes(session.status)],
      ["待验收", (session) => session.id !== currentId && session.id !== "main" && !session.archived && session.status === "review"],
      ["已结束", (session) => session.id !== currentId && session.id !== "main" && !session.archived && ["done", "cancelled"].includes(session.status)],
      ["已归档", (session) => session.archived]
    ];
    const nodes = [];
    for (const [label, filter] of groups) {
      const items = matched.filter(filter);
      if (!items.length) continue;
      nodes.push(h("div", { class: "session-picker-group" }, label));
      items.forEach((session) => {
        const [tagLabel, tone] = tags(session);
        nodes.push(h(
          "button",
          {
            class: `session-picker-row${session.id === currentId ? " current" : ""}`,
            onclick: () => {
              closeModal();
              if (session.id !== currentId) void switchSession(session.id);
            }
          },
          h("span", { class: `task-tag ${tone}` }, tagLabel),
          UI.engineBadge(session.engine || session.worker || "builtin", {
            label: session.engineLabel,
            size: 14,
            showLabel: false
          }),
          h(
            "span",
            { class: "copy" },
            h(
              "span",
              { class: "name" },
              session.title || "未命名任务",
              session.employeeName ? h("span", { class: "chip", style: "margin-left:6px" }, `${session.employeeName}${session.modelLabel ? ` · ${session.modelLabel}` : ""}`) : null
            ),
            h("span", { class: "last" }, session.lastLine || session.objective || "没有更多信息")
          ),
          h("span", { class: "time" }, session.lastMessageAt || session.updatedAt || session.createdAt ? fmtTime(session.lastMessageAt || session.updatedAt || session.createdAt).split(" ").pop().slice(0, 5) : "")
        ));
      });
    }
    list.replaceChildren(...nodes.length ? nodes : [h("div", { class: "session-picker-empty" }, "没有找到匹配的会话")]);
  }
  openModal(h(
    "div",
    { class: "session-picker" },
    h(
      "div",
      { class: "session-picker-head" },
      h("h3", {}, "所有会话"),
      h("span", { class: "muted" }, `${all.length} 个`),
      h("span", { class: "spacer" }),
      h("button", { class: "ghost sm", onclick: () => {
        closeModal();
        openSessionManager();
      } }, "管理"),
      h("button", { class: "ghost sm", onclick: closeModal }, "关闭")
    ),
    h(
      "div",
      { class: "session-picker-search" },
      h("span", { class: "glyph" }, "⌕"),
      search
    ),
    list
  ), { className: "session-picker-modal" });
  renderList();
  if (shouldAutoFocusInput()) setTimeout(() => search.focus(), 30);
}
function openGlobalSearch() {
  let query = "";
  const results = h("div", { class: "global-search-results" });
  const input = h("input", { placeholder: "搜索会话、任务、记忆…" });
  const run = debounce(async () => {
    const term = query.trim();
    if (!term) {
      results.replaceChildren(h("div", { class: "muted small" }, "输入关键词开始搜索"));
      return;
    }
    const needle = term.toLowerCase();
    const sessions = [state.chat.sessions.main, ...state.chat.sessions.tasks || []].filter(Boolean).filter((session) => !session.archived).filter((session) => `${session.title || ""} ${session.lastLine || ""} ${session.objective || ""}`.toLowerCase().includes(needle)).slice(0, 8);
    const memory = await api(`/api/memory?q=${encodeURIComponent(term)}&limit=8`).then((data) => data.items || []).catch(() => []);
    const nodes = [];
    if (sessions.length) {
      nodes.push(h("div", { class: "global-search-group" }, "会话"));
      const rows = sessions.map((session) => h(
        "button",
        {
          class: "global-search-item",
          onclick: () => {
            closeModal();
            void switchSession(session.id);
          }
        },
        h("span", { class: `dot ${(SESSION_STATUS[session.status] || ["", "idle"])[1]}` }),
        h("span", { class: "global-search-name" }, session.title || "未命名任务"),
        h("span", { class: "global-search-meta" }, session.lastLine || session.objective || "")
      ));
      nodes.push(...rows);
    }
    if (memory.length) {
      nodes.push(h("div", { class: "global-search-group" }, "记忆"));
      const rows = memory.map((item) => {
        var _a2;
        return h(
          "button",
          {
            class: "global-search-item",
            onclick: () => {
              closeModal();
              state.memoryQuery = term;
              location.hash = "#memory";
            }
          },
          h("span", { class: "global-search-name" }, item.key),
          h("span", { class: "global-search-meta" }, String(((_a2 = item.value) == null ? void 0 : _a2.text) || item.value || "").slice(0, 80))
        );
      });
      nodes.push(...rows);
    }
    results.replaceChildren(...nodes.length ? nodes : [h("div", { class: "muted small" }, "没有找到匹配内容")]);
  }, 260);
  input.addEventListener("input", () => {
    query = input.value;
    run();
  });
  run();
  openModal(h(
    "div",
    { class: "global-search" },
    h("div", { class: "modal-head" }, h("h3", {}, "搜索"), h("span", { class: "spacer" }), h("button", { class: "ghost sm", onclick: closeModal }, "关闭")),
    h("div", { class: "modal-body" }, input, results)
  ), { className: "global-search-modal" });
  setTimeout(() => input.focus(), 30);
}
function openSessionManager() {
  const tasks = state.chat.sessions.tasks;
  let query = "";
  let showArchived = false;
  let statusFilter = "all";
  const selected = /* @__PURE__ */ new Set();
  const list = h("div", { class: "session-manager-list" });
  const search = h("input", {
    class: "session-manager-search",
    placeholder: "搜索会话…",
    oninput: (event) => {
      query = event.target.value.trim().toLowerCase();
      renderList();
    }
  });
  const footer = h("div", { class: "session-manager-foot" });
  const statusFilters = [
    ["all", "全部", () => true],
    ["running", "进行中", (task) => ["running", "idle"].includes(task.status)],
    ["pending", "待处理", (task) => ["waiting", "blocked"].includes(task.status)],
    ["review", "待验收", (task) => task.status === "review"],
    ["done", "已结束", (task) => ["done", "cancelled"].includes(task.status)]
  ];
  const filterBar = h("div", { class: "session-manager-filters" });
  const renderFilters = () => {
    filterBar.replaceChildren(...statusFilters.map(([value, label, match]) => h("button", {
      class: `chip-filter${statusFilter === value ? " active" : ""}`,
      onclick: () => {
        statusFilter = value;
        renderFilters();
        renderList();
      }
    }, label, h("span", { class: "chip-filter-count" }, String(tasks.filter((task) => !task.archived && match(task)).length)))));
  };
  const confirmDelete = (count, onYes) => {
    void confirmDialog({
      title: "彻底删除会话",
      message: `要删除 ${count} 个会话吗？`,
      detail: "会话里的消息会一起消失，不能恢复。想保留的话请改用「归档」。",
      confirmText: "彻底删除",
      danger: true
    }).then((ok) => {
      if (ok) onYes();
    });
  };
  const act = async (action, ids, done) => {
    try {
      if (ids.length === 1) {
        await api("/api/sessions/update", { method: "POST", body: { sid: ids[0], action } });
      } else {
        await api("/api/sessions/bulk", { method: "POST", body: { action, ids } });
      }
      toast(done);
      await refreshSessions();
      renderAll();
    } catch (err) {
      toast(err.message, true);
    }
  };
  const filtered = () => tasks.filter((task) => {
    var _a2;
    if (Boolean(task.archived) !== showArchived) return false;
    const match = ((_a2 = statusFilters.find(([value]) => value === statusFilter)) == null ? void 0 : _a2[2]) || (() => true);
    if (!match(task)) return false;
    if (!query) return true;
    return `${task.title} ${task.lastLine} ${task.objective}`.toLowerCase().includes(query);
  });
  function renderList() {
    renderFilters();
    const items = filtered();
    if (!items.length) {
      list.replaceChildren(h("div", { class: "session-manager-empty" }, showArchived ? "归档里是空的" : "还没有任务"));
    } else {
      list.replaceChildren(...items.map((task) => {
        const [label, tone] = SESSION_STATUS[task.status] || ["", "idle"];
        return h(
          "label",
          { class: "session-manager-item" },
          h("input", {
            type: "checkbox",
            checked: selected.has(task.id),
            onchange: (event) => {
              if (event.target.checked) selected.add(task.id);
              else selected.delete(task.id);
              renderFooter();
            }
          }),
          h("span", { class: `dot ${tone}` }),
          h(
            "div",
            { class: "session-manager-main" },
            h("div", { class: "session-manager-title" }, task.title || "未命名任务"),
            h(
              "div",
              { class: "session-manager-meta" },
              `${label}${task.rounds ? ` · ${task.rounds}/${task.maxRounds} 轮` : ""}${task.createdAt ? ` · ${fmtTime(task.createdAt)}` : ""}${task.lastLine ? ` · ${task.lastLine}` : ""}`
            )
          ),
          h(
            "div",
            { class: "session-manager-actions" },
            h("button", {
              class: "ghost sm",
              onclick: (event) => {
                event.preventDefault();
                closeModal();
                switchSession(task.id);
              }
            }, "打开"),
            task.archived ? h("button", {
              class: "ghost sm",
              onclick: (event) => {
                event.preventDefault();
                act("unarchive", [task.id], "已还原");
              }
            }, "还原") : h("button", {
              class: "ghost sm",
              onclick: (event) => {
                event.preventDefault();
                act("archive", [task.id], "已归档");
              }
            }, "归档"),
            h("button", {
              class: "ghost sm danger",
              onclick: (event) => {
                event.preventDefault();
                confirmDelete(1, () => act("delete", [task.id], "已彻底删除"));
              }
            }, "删除")
          )
        );
      }));
    }
    renderFooter();
  }
  function renderFooter() {
    const items = filtered();
    const chosen = [...selected].filter((sid) => items.some((task) => task.id === sid));
    const parts = [
      h("button", {
        class: "ghost sm",
        onclick: (event) => {
          event.preventDefault();
          if (chosen.length === items.length) items.forEach((task) => selected.delete(task.id));
          else items.forEach((task) => selected.add(task.id));
          renderList();
        }
      }, chosen.length === items.length && items.length ? "取消全选" : "全选"),
      h("span", { class: "muted small" }, chosen.length ? `已选 ${chosen.length} 个` : `共 ${items.length} 个`),
      h("span", { class: "spacer" })
    ];
    if (chosen.length) {
      parts.push(h("button", {
        class: "ghost sm",
        onclick: (event) => {
          event.preventDefault();
          act(showArchived ? "unarchive" : "archive", chosen, showArchived ? "已还原" : "已归档");
          selected.clear();
        }
      }, showArchived ? "批量还原" : "批量归档"));
      parts.push(h("button", {
        class: "danger sm",
        onclick: (event) => {
          event.preventDefault();
          confirmDelete(chosen.length, () => {
            act("delete", chosen, "已彻底删除");
            selected.clear();
          });
        }
      }, "批量删除"));
    }
    if (!showArchived) {
      const finished = tasks.filter((task) => !task.archived && ["done", "cancelled"].includes(task.status));
      if (finished.length) {
        parts.push(h("button", {
          class: "ghost sm",
          onclick: (event) => {
            event.preventDefault();
            act("archive", finished.map((task) => task.id), `已归档 ${finished.length} 个已结束任务`);
            selected.clear();
          }
        }, `归档已结束 ${finished.length}`));
      }
    }
    footer.replaceChildren(...parts);
  }
  const tabsRow = h(
    "div",
    { class: "session-manager-tabs" },
    h("button", {
      class: "session-manager-tab active",
      onclick: (event) => {
        showArchived = false;
        selected.clear();
        event.currentTarget.classList.add("active");
        event.currentTarget.nextSibling.classList.remove("active");
        renderList();
      }
    }, "任务"),
    h("button", {
      class: "session-manager-tab",
      onclick: (event) => {
        showArchived = true;
        selected.clear();
        event.currentTarget.classList.add("active");
        event.currentTarget.previousSibling.classList.remove("active");
        renderList();
      }
    }, `已归档${tasks.some((task) => task.archived) ? ` ${tasks.filter((task) => task.archived).length}` : ""}`)
  );
  function renderAll() {
    const fresh = state.chat.sessions.tasks;
    tasks.length = 0;
    tasks.push(...fresh);
    renderList();
  }
  openModal(h(
    "div",
    { class: "session-manager" },
    h("div", { class: "modal-head" }, h("h3", {}, "会话")),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "session-manager-top" }, search),
      tabsRow,
      filterBar,
      list
    ),
    h(
      "div",
      { class: "modal-foot" },
      footer,
      h("button", { class: "primary", onclick: closeModal }, "关闭")
    )
  ), { className: "session-manager-modal" });
  renderList();
  if (shouldAutoFocusInput()) search.focus();
  else {
    setTimeout(() => {
      var _a2, _b2;
      if ((_b2 = (_a2 = document.activeElement) == null ? void 0 : _a2.classList) == null ? void 0 : _b2.contains("session-manager-search")) document.activeElement.blur();
    }, 50);
  }
}
async function switchSession(sid) {
  const id = String(sid || "main");
  if (state.chat.sessionId === id) return;
  if (id !== "main" && !sessionById(id)) {
    await refreshSessions().catch(() => {
    });
    if (!sessionById(id)) {
      toast("会话不存在，可能已被删除", true);
      return;
    }
  }
  state.chat.sessionId = id;
  state.chat.messages = [];
  state.chat.streaming = "";
  state.chat.pending = false;
  state.chat.activity = "";
  state.chat.approvals = [];
  state.chat.replyTo = null;
  renderReplyBar();
  updateChatChrome();
  renderChatList();
  renderSessionList();
  renderRunningTasks();
  updateThreadHead();
  try {
    await refreshChat(id);
    const session = currentSession();
    if ((session == null ? void 0 : session.worker) === "opencode" && session.workerSessionId) {
      await api("/api/opencode/sync", { method: "POST", body: { sid: id } }).catch(() => null);
      await refreshChat(id);
    }
    await api("/api/sessions/update", { method: "POST", body: { sid: id, action: "read" } });
    await refreshSessions();
    await refreshLive();
  } catch (err) {
    if (id !== "main" && isMissingSessionError(err)) {
      state.chat.sessionId = "main";
      state.chat.messages = [];
      state.chat.streaming = "";
      state.chat.pending = false;
      state.chat.activity = "";
      state.chat.approvals = [];
      state.chat.replyTo = null;
      state.chat.loaded = false;
      renderReplyBar();
      updateChatChrome();
      renderChatList();
      renderSessionList();
      renderRunningTasks();
      updateThreadHead();
      await refreshSessions().catch(() => {
      });
      await refreshChat("main").catch(() => {
      });
      navigate("assistant");
      toast("会话不存在，已返回主会话", true);
      return;
    }
    toast(err.message, true);
  }
}
function updateThreadHead() {
  const head = $("#thread-head");
  if (!head) return;
  const session = currentSession();
  if (!session || session.id === "main") {
    head.classList.add("hidden");
    head.replaceChildren();
    return;
  }
  head.classList.remove("hidden");
  const [label] = SESSION_STATUS[session.status] || ["", "idle"];
  const ended = ["done", "cancelled"].includes(session.status);
  const engine = session.engine || session.worker || "builtin";
  const engineLabel = session.engineLabel || (session.worker && engine === "builtin" ? "内置（引擎不可用）" : engineLabelOf(engine));
  const workerModel = session.workerModel || session.modelLabel || session.model || "";
  const liveGroup = (state.live.tasks || []).find((task) => task.id === session.id);
  const members = (liveGroup == null ? void 0 : liveGroup.members) || (session ? [{
    worker: engine,
    workerLabel: engineLabel,
    model: workerModel,
    status: session.status,
    title: session.title
  }] : []);
  const showDetails = state.chat.threadDetail === true;
  const facts = [
    h("span", {}, "状态 ", h("b", {}, label)),
    session.employeeName || session.roleName ? h("span", {}, "执行者 ", h("b", {}, `${session.employeeName || ""}${session.roleName ? ` · ${session.roleName}` : ""}`)) : null,
    h("span", {}, "引擎 ", UI.engineBadge(engine, { label: engineLabel, size: 14 })),
    workerModel ? (() => {
      var _a2;
      const provider = workerModel.includes("/") ? workerModel.split("/")[0] : ((_a2 = session.model) == null ? void 0 : _a2.includes("/")) ? session.model.split("/")[0] : "";
      return h(
        "span",
        {},
        "模型 ",
        provider ? UI.providerDot(provider, { size: 12 }) : null,
        h("b", { class: "mono", style: provider ? "margin-left:5px" : "" }, workerModel)
      );
    })() : null,
    members.length > 1 ? h("span", {}, "参与者 ", UI.agentStack(members, {
      max: 4,
      size: 18,
      onclick: (event) => {
        var _a2;
        (_a2 = event == null ? void 0 : event.preventDefault) == null ? void 0 : _a2.call(event);
        openLivePanel(session.id);
      }
    })) : null,
    h("span", {
      class: "fact-goal",
      title: session.objective || ""
    }, "目标 ", h("b", {}, session.objective || "—"))
  ];
  if (session.workerNote && ["fallback", "error"].includes(session.workerState)) {
    facts.push(h("span", { class: "fact-goal", title: session.workerNote }, "引擎提示 ", h("b", { class: "error" }, session.workerNote)));
  }
  if (session.acceptance && (showDetails || ["review", "waiting", "blocked"].includes(session.status))) {
    facts.push(h("span", {
      class: "fact-goal",
      title: session.acceptance
    }, "验收 ", h("b", {}, session.acceptance)));
  }
  if (showDetails) {
    if (session.workdir) facts.push(h("span", {}, "目录 ", h("b", {}, session.workdir)));
    facts.push(h("span", {}, "预算 ", h("b", {}, `${session.rounds}/${session.maxRounds} 轮`)));
    if (session.workerSessionId) {
      facts.push(h("span", {}, "引擎会话 ", h("b", { class: "mono" }, session.workerSessionId)));
    }
    if (engine !== "builtin") {
      facts.push(h("span", {}, "引擎权限 ", h("b", {}, session.autoApprove ? "完全权限" : "引擎默认/工作区可写")));
    }
  }
  head.replaceChildren(
    h(
      "div",
      { class: "thread-main" },
      h("button", { class: "thread-back", onclick: () => switchSession("main") }, "← 主会话")
    ),
    h(
      "div",
      { class: "thread-actions" },
      h("button", {
        class: "ghost sm",
        onclick: () => openLivePanel(session.id)
      }, "现场"),
      h("button", {
        class: "ghost sm",
        onclick: () => {
          state.chat.threadDetail = !showDetails;
          updateThreadHead();
        }
      }, showDetails ? "收起" : "详情"),
      ["running", "done", "cancelled"].includes(session.status) ? null : h("button", { class: "ghost sm", onclick: () => openReassignSession(session) }, "改派"),
      session.status === "running" ? h("button", { class: "ghost sm", onclick: () => stopTask(session.id) }, "暂停") : null,
      ["waiting", "blocked", "cancelled", "idle"].includes(session.status) ? h("button", { class: "ghost sm", onclick: () => resumeTask(session.id) }, "继续") : null,
      ended ? null : h("button", { class: "ghost sm", onclick: () => cancelTask(session.id) }, "取消任务")
    ),
    h("div", { class: "thread-facts" }, ...facts)
  );
}
async function openReassignSession(session) {
  var _a2;
  await refreshTeam();
  const employees = (((_a2 = state.team) == null ? void 0 : _a2.employees) || []).filter((employee) => employee.enabled && employee.id !== session.employeeId);
  if (!employees.length) {
    toast("没有其他可用员工", true);
    return;
  }
  openModal(h(
    "div",
    { class: "modal-shell" },
    h(
      "div",
      { class: "modal-head" },
      h(
        "div",
        { style: "flex:1" },
        h("h3", {}, `改派「${session.title || "任务"}」`),
        h("div", { class: "muted small" }, "运行中的任务先停止；消息保留，换后续执行者。")
      ),
      h("button", { class: "ghost sm", onclick: closeModal }, "关闭")
    ),
    h(
      "div",
      { class: "modal-body" },
      ...employees.map((employee) => {
        var _a3;
        return h(
          "button",
          {
            class: "session-picker-row",
            style: "margin:0",
            onclick: async () => {
              try {
                await api("/api/sessions/update", {
                  method: "POST",
                  body: { sid: session.id, action: "reassign", employee: employee.id }
                });
                await refreshSessions();
                await refreshChat(session.id).catch(() => {
                });
                closeModal();
                updateThreadHead();
                toast(`已改派给 ${employee.name}`);
              } catch (err) {
                toast(err.message, true);
              }
            }
          },
          UI.avatar({ name: employee.name, avatar: employee.avatar, color: employee.color, size: "sm" }),
          h(
            "span",
            { class: "copy", style: "margin-left:8px" },
            h("span", { class: "name" }, `${employee.name} · ${employee.role}`),
            h("span", { class: "last" }, `${employee.engineLabel || "自动"} · ${employee.modelLabel || "跟随默认模型"} · ${((_a3 = employee.workload) == null ? void 0 : _a3.total) || 0} 个任务`)
          )
        );
      })
    ),
    h("div", { class: "modal-foot" }, h("button", { class: "ghost", onclick: closeModal }, "取消"))
  ));
}
async function stopTask(sid) {
  try {
    await api("/api/sessions/update", { method: "POST", body: { sid, action: "stop" } });
    toast("已暂停");
    await refreshSessions();
  } catch (err) {
    toast(err.message, true);
  }
}
async function resumeTask(sid) {
  try {
    await api("/api/sessions/update", {
      method: "POST",
      body: { sid, action: "start", autoApprove: state.chat.approvalMode === "auto" }
    });
    toast("继续推进");
    await refreshSessions();
  } catch (err) {
    toast(err.message, true);
  }
}
async function cancelTask(sid) {
  const ok = await confirmDialog({
    title: "取消任务",
    message: "要取消这个任务吗？",
    detail: "已经做过的改动不会回滚。",
    confirmText: "取消任务",
    danger: true
  });
  if (!ok) return;
  try {
    await api("/api/sessions/update", { method: "POST", body: { sid, action: "stop" } });
    await refreshSessions();
    toast("任务已取消");
  } catch (err) {
    toast(err.message, true);
  }
}
function openDirPicker(startPath, onPick) {
  var _a2;
  if ((_a2 = window.n0tsDesktop) == null ? void 0 : _a2.selectFolder) {
    Promise.resolve(window.n0tsDesktop.selectFolder(startPath || "")).then((picked) => {
      if (picked) onPick(picked);
    }).catch((err) => toast(err.message, true));
    return;
  }
  let current = String(startPath || "").trim();
  const pathLabel = h("div", { class: "mono small dir-picker-path" }, current || "默认工作区");
  const list = h("div", { class: "dir-picker-list" });
  const load = async (path) => {
    var _a3;
    try {
      const data = await api(`/api/fs/dirs?path=${encodeURIComponent(path || "")}`);
      current = data.path;
      pathLabel.textContent = current;
      const nodes = [];
      if (data.parent) {
        nodes.push(h("button", { class: "dir-picker-row", onclick: () => load(data.parent) }, "⬆ 上一级"));
      }
      nodes.push(...(data.dirs || []).map((dir) => h("button", {
        class: "dir-picker-row",
        onclick: () => load(dir.path)
      }, `📁 ${dir.name}`)));
      if (!((_a3 = data.dirs) == null ? void 0 : _a3.length)) nodes.push(h("div", { class: "muted small", style: "padding:8px" }, "这个目录下没有子文件夹"));
      list.replaceChildren(...nodes);
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "dir-picker" },
    h("div", { class: "modal-head" }, h("h3", {}, "选择工作目录")),
    h(
      "div",
      { class: "modal-body" },
      pathLabel,
      list
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: () => {
        onPick(current);
        closeModal();
      } }, "选择这个目录")
    )
  ), { className: "dir-picker-modal" });
  void load(current);
}
function openTaskDialog(prefill = {}) {
  var _a2;
  const title = h("input", { placeholder: "写发布说明" });
  const objective = h("textarea", { rows: "3", placeholder: "要做到什么，写清楚" });
  const acceptance = h("input", { placeholder: "怎么算做完（可选）" });
  const workdir = h("input", { placeholder: "工作目录（可选）" });
  title.value = prefill.title || "";
  objective.value = prefill.objective || "";
  acceptance.value = prefill.acceptance || "";
  workdir.value = prefill.workdir || "";
  const workerOptions = ((_a2 = state.workerOptions) == null ? void 0 : _a2.length) ? state.workerOptions : [
    { id: "builtin", name: "内置执行器", builtin: true, available: true },
    { id: "opencode", name: "OpenCode", available: false }
  ];
  const engine = h(
    "select",
    {},
    h("option", { value: "" }, "自动选择（推荐）"),
    h("option", { value: "builtin" }, "内置执行器"),
    ...workerOptions.filter((worker) => !worker.builtin).map((worker) => {
      const version = shortWorkerVersion(worker.version);
      return h("option", {
        value: worker.id,
        disabled: !worker.available
      }, `${worker.name}${version ? ` ${version}` : ""}${worker.available ? "" : "（未安装/未启用）"}`);
    })
  );
  engine.value = prefill.engine || "";
  const templates = [
    { label: "修 bug", title: "修复 bug", objective: "定位并修复这个 bug，先复现，再做最小修改，改完运行相关测试。", acceptance: "1) 问题能复现并已修复；2) 相关测试通过；3) 只改必要文件。" },
    { label: "写功能", title: "实现功能", objective: "实现这个功能，保持现有代码风格，补上必要的测试和错误处理。", acceptance: "1) 功能可用；2) 测试通过；3) 没有无关改动。" },
    { label: "做调研", title: "调研", objective: "调研这个主题，给出结论、依据和可执行建议，不确定的地方要标明。", acceptance: "1) 结论明确；2) 有来源/证据；3) 给出下一步建议。" },
    { label: "整理文件", title: "整理文件", objective: "整理指定目录下的文件，归类、去重、命名规范，不动无关内容。", acceptance: "1) 目录结构清晰；2) 无文件丢失；3) 给出整理前后的变化。" }
  ];
  const templateRow = h(
    "div",
    { class: "task-templates" },
    h("span", { class: "muted small" }, "模板"),
    ...templates.map((item) => h("button", {
      class: "chip-filter",
      onclick: () => {
        title.value = item.title;
        objective.value = item.objective;
        acceptance.value = item.acceptance;
      }
    }, item.label))
  );
  const submit = async () => {
    try {
      const data = await api("/api/sessions", {
        method: "POST",
        body: {
          title: title.value,
          objective: objective.value,
          acceptance: acceptance.value,
          workdir: workdir.value,
          worker: engine.value || "",
          engine: engine.value || "",
          autoApprove: state.chat.approvalMode === "auto"
        }
      });
      closeModal();
      await refreshSessions();
      await refreshLive();
      await switchSession(data.session.id);
      toast(engine.value && engine.value !== "builtin" ? `任务已开好，交给 ${engineLabelOf(engine.value)}` : "任务已开好，正在跑");
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "开一个任务")),
    h(
      "div",
      { class: "modal-body" },
      templateRow,
      h("div", { class: "field" }, h("span", {}, "任务名"), title),
      h("div", { class: "field" }, h("span", {}, "目标"), objective),
      h("div", { class: "field" }, h("span", {}, "验收标准"), acceptance),
      h("div", { class: "field" }, h("span", {}, "执行引擎"), engine),
      h(
        "div",
        { class: "field" },
        h("span", {}, "工作目录"),
        h(
          "div",
          { class: "row" },
          workdir,
          h("button", { class: "ghost sm", onclick: () => openDirPicker(workdir.value, (picked) => {
            const fromPicker = Boolean(document.querySelector(".dir-picker"));
            if (fromPicker) {
              closeModal();
              openTaskDialog({ title: title.value, objective: objective.value, acceptance: acceptance.value, workdir: picked, engine: engine.value });
            } else {
              workdir.value = picked;
            }
          }) }, "浏览…")
        )
      ),
      h("div", { class: "hint-box" }, "留空会用默认工作区。任务在后台执行，完成后回到主会话验收。")
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: submit }, "开始")
    )
  ));
  title.focus();
}
async function loadOlderChat() {
  const oldest = state.chat.messages[0];
  if (!(oldest == null ? void 0 : oldest.at)) return;
  const data = await api(`/api/chat/messages?limit=60&sid=${encodeURIComponent(state.chat.sessionId)}&before=${encodeURIComponent(oldest.at)}`);
  const older = data.messages || [];
  state.chat.hasMore = Boolean(data.hasMore);
  state.chat.messages = [...older, ...state.chat.messages];
  renderChatList({ keepPosition: true });
}
async function clearChat() {
  const ok = await confirmDialog({
    title: "清空对话",
    message: "清空当前会话的聊天记录？",
    detail: "记忆和任务都不受影响，只是界面从这里重新开始。",
    confirmText: "清空",
    danger: true
  });
  if (!ok) return;
  await api("/api/chat/clear", { method: "POST", body: { sid: state.chat.sessionId } });
  state.chat.messages = [];
  state.chat.hasMore = false;
  renderChatList();
  updateChatChrome();
  toast("对话已清空");
}
async function uploadChatImage(file) {
  var _a2, _b2;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  (_a2 = bitmap.close) == null ? void 0 : _a2.call(bitmap);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw new Error("图片处理失败");
  const response = await fetch("/api/blobs", {
    method: "POST",
    headers: { authorization: `Bearer ${state.token}`, "content-type": "image/jpeg" },
    body: await blob.arrayBuffer()
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(((_b2 = data == null ? void 0 : data.error) == null ? void 0 : _b2.message) || "图片上传失败");
  return { sha: data.sha, url: URL.createObjectURL(blob), name: file.name || "image" };
}
async function uploadChatText(text, name) {
  var _a2;
  const bytes = new TextEncoder().encode(String(text || ""));
  const response = await fetch("/api/blobs", {
    method: "POST",
    headers: { authorization: `Bearer ${state.token}`, "content-type": "text/plain; charset=utf-8" },
    body: bytes
  });
  const data = await response.json();
  if (!response.ok || !(data == null ? void 0 : data.ok)) throw new Error(((_a2 = data == null ? void 0 : data.error) == null ? void 0 : _a2.message) || "上传失败");
  return data.sha;
}
function renderPendingImages() {
  const box = $("#chat-images");
  if (!box) return;
  const items = state.chat.pendingImages.length + state.chat.pendingFiles.length;
  box.classList.toggle("hidden", !items);
  box.replaceChildren(
    ...state.chat.pendingImages.map(
      (image, index) => h(
        "div",
        { class: "chat-image-item" },
        h("img", { src: image.url, alt: image.name }),
        h("button", {
          type: "button",
          title: "移除",
          onclick: () => {
            URL.revokeObjectURL(image.url);
            state.chat.pendingImages.splice(index, 1);
            renderPendingImages();
          }
        }, "×")
      )
    ),
    ...state.chat.pendingFiles.map(
      (file, index) => file.design ? (
        /* 设计上下文：一张卡片，写明抓的是哪个元素、在哪个页面 */
        h(
          "div",
          { class: "chat-design-item", title: file.name },
          h("span", { class: "chat-design-icon" }, "⌖"),
          h(
            "span",
            { class: "chat-design-body" },
            h("span", { class: "chat-design-title" }, file.title || "设计上下文"),
            h("span", { class: "chat-design-sub" }, file.page || "")
          ),
          h("button", {
            type: "button",
            title: "移除",
            onclick: () => {
              state.chat.pendingFiles.splice(index, 1);
              renderPendingImages();
            }
          }, "×")
        )
      ) : h(
        "div",
        { class: "chat-file-item", title: file.name },
        h("span", { class: "chat-file-icon" }, "📎"),
        h("span", { class: "chat-file-name" }, file.name),
        h("button", {
          type: "button",
          title: "移除",
          onclick: () => {
            state.chat.pendingFiles.splice(index, 1);
            renderPendingImages();
          }
        }, "×")
      )
    )
  );
}
async function uploadChatFile(file) {
  var _a2;
  const response = await fetch("/api/blobs", {
    method: "POST",
    headers: { authorization: `Bearer ${state.token}`, "content-type": file.type || "application/octet-stream" },
    body: await file.arrayBuffer()
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(((_a2 = data == null ? void 0 : data.error) == null ? void 0 : _a2.message) || "文件上传失败");
  return { sha: data.sha, name: file.name || "file", size: file.size, type: file.type || "" };
}
async function addChatFile(file) {
  var _a2;
  if (!file) return;
  if ((_a2 = file.type) == null ? void 0 : _a2.startsWith("image/")) return addChatImage(file);
  try {
    const uploaded = await uploadChatFile(file);
    if (state.chat.pendingFiles.some((item) => item.sha === uploaded.sha)) return;
    state.chat.pendingFiles.push(uploaded);
    renderPendingImages();
  } catch (err) {
    toast(err.message, true);
  }
}
async function addChatImage(file) {
  if (!file || !file.type.startsWith("image/")) return;
  try {
    const image = await uploadChatImage(file);
    if (state.chat.pendingImages.some((item) => item.sha === image.sha)) {
      URL.revokeObjectURL(image.url);
      return;
    }
    state.chat.pendingImages.push(image);
    renderPendingImages();
  } catch (err) {
    toast(err.message, true);
  }
}
function applyVoiceState(voice = {}) {
  if (!voice || typeof voice !== "object") return;
  state.voice.status = voice;
  state.voice.phase = voice.phase || (voice.running ? "listening" : "idle");
  if (state.voice.phase !== "speaking") stopVoiceAudio({ quiet: true, server: false });
}
function queueVoiceSpeech(text, options = {}) {
  var _a2;
  const value = String(text || "").trim();
  if (!value || state.voice.muted) return;
  if (options.consoleOpen === true) return;
  if (options.consoleOpen === void 0 && ((_a2 = state.voice.status) == null ? void 0 : _a2.consoleOpen)) return;
  const queuedId = String(options.speechId || "");
  state.voice.queue.push({ text: value, local: options.local === true, speechId: queuedId });
  if (queuedId) state.voice.lastQueuedSpeechId = queuedId;
  if (!state.voice.playing) void playNextVoice();
}
async function playNextVoice() {
  var _a2, _b2, _c2, _d2;
  if (state.voice.playing) return;
  if (!state.voice.queue.length) return;
  const generation = state.voice.generation || 0;
  const item = state.voice.queue.shift();
  const text = typeof item === "string" ? item : String((item == null ? void 0 : item.text) || "");
  const localOnly = typeof item === "object" && (item == null ? void 0 : item.local) === true;
  state.voice.playing = true;
  state.voice.phase = "speaking";
  state.voice.speechId = typeof item === "object" && (item == null ? void 0 : item.speechId) ? String(item.speechId) : "";
  try {
    let played = false;
    if (!localOnly && ((_a2 = state.voice.status) == null ? void 0 : _a2.ttsProvider) !== "system") {
      const response = await fetch("/api/voice/tts", {
        method: "POST",
        headers: {
          ...state.token ? { authorization: `Bearer ${state.token}` } : {},
          "content-type": "application/json"
        },
        body: JSON.stringify({
          text,
          voice: ((_b2 = state.voice.status) == null ? void 0 : _b2.edgeVoice) || "zh-CN-XiaoxiaoNeural",
          rate: (_d2 = (_c2 = state.voice.status) == null ? void 0 : _c2.edgeRate) != null ? _d2 : 8
        })
      });
      if (!response.ok) throw new Error("语音合成失败");
      const blob = await response.blob();
      if (generation !== (state.voice.generation || 0)) return;
      const url = URL.createObjectURL(blob);
      state.voice.objectUrl = url;
      const audio = new Audio(url);
      state.voice.audio = audio;
      audio.onended = () => {
        if (generation !== (state.voice.generation || 0)) return;
        cleanupVoiceAudio();
        state.voice.playing = false;
        if (state.voice.queue.length) void playNextVoice();
        else finishVoicePlayback();
      };
      audio.onerror = () => {
        if (generation !== (state.voice.generation || 0)) return;
        cleanupVoiceAudio();
        state.voice.playing = false;
        finishVoicePlayback();
      };
      await audio.play();
      played = true;
    }
    if (!played) {
      if (typeof speechSynthesis === "undefined") throw new Error("浏览器不支持语音朗读");
      await new Promise((resolve, reject) => {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = "zh-CN";
        utterance.onend = resolve;
        utterance.onerror = reject;
        speechSynthesis.speak(utterance);
      });
      if (generation !== (state.voice.generation || 0)) return;
      state.voice.playing = false;
      if (state.voice.queue.length) void playNextVoice();
      else finishVoicePlayback();
    }
  } catch (err) {
    if (generation !== (state.voice.generation || 0)) return;
    state.voice.playing = false;
    if (typeof speechSynthesis !== "undefined") {
      try {
        await new Promise((resolve) => {
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = "zh-CN";
          utterance.onend = resolve;
          utterance.onerror = resolve;
          speechSynthesis.speak(utterance);
        });
        if (generation !== (state.voice.generation || 0)) return;
        if (state.voice.queue.length) void playNextVoice();
        else finishVoicePlayback();
        return;
      } catch (e) {
      }
    }
    if (generation !== (state.voice.generation || 0)) return;
    if (state.voice.queue.length) void playNextVoice();
    else finishVoicePlayback();
  }
}
function cleanupVoiceAudio() {
  var _a2, _b2;
  if (state.voice.audio) {
    try {
      state.voice.audio.pause();
    } catch (e) {
    }
    state.voice.audio = null;
  }
  if (state.voice.objectUrl) {
    try {
      URL.revokeObjectURL(state.voice.objectUrl);
    } catch (e) {
    }
    state.voice.objectUrl = "";
  }
  try {
    (_b2 = (_a2 = window.speechSynthesis) == null ? void 0 : _a2.cancel) == null ? void 0 : _b2.call(_a2);
  } catch (e) {
  }
}
function finishVoicePlayback() {
  var _a2;
  cleanupVoiceAudio();
  state.voice.playing = false;
  state.voice.phase = ((_a2 = state.voice.status) == null ? void 0 : _a2.enabled) ? "listening" : "idle";
  const speechId = state.voice.speechId;
  state.voice.speechId = "";
  state.voice.lastQueuedSpeechId = "";
  api("/api/voice/spoken", { method: "POST", body: speechId ? { speechId } : {} }).catch(() => {
  });
}
function stopVoiceAudio(options = {}) {
  state.voice.generation = (state.voice.generation || 0) + 1;
  cleanupVoiceAudio();
  state.voice.playing = false;
  state.voice.queue = [];
  const speechId = state.voice.lastQueuedSpeechId || state.voice.speechId;
  state.voice.speechId = "";
  state.voice.lastQueuedSpeechId = "";
  if (!options.quiet) toast("已停止朗读");
  if (!options.server) return;
  api("/api/voice/spoken", { method: "POST", body: speechId ? { speechId } : {} }).catch(() => {
  });
}
async function previewVoice(voice) {
  var _a2;
  stopVoiceAudio({ quiet: true });
  try {
    const response = await fetch("/api/voice/tts", {
      method: "POST",
      headers: {
        ...state.token ? { authorization: `Bearer ${state.token}` } : {},
        "content-type": "application/json"
      },
      body: JSON.stringify({ text: "你好，我是坚果。现在的声音你听得清楚吗？", voice })
    });
    if (!response.ok) throw new Error("语音合成失败");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    state.voice.objectUrl = url;
    const audio = new Audio(url);
    state.voice.audio = audio;
    state.voice.phase = "speaking";
    audio.onended = () => {
      var _a3;
      cleanupVoiceAudio();
      state.voice.phase = ((_a3 = state.voice.status) == null ? void 0 : _a3.enabled) ? "listening" : "idle";
    };
    await audio.play();
  } catch (err) {
    state.voice.phase = ((_a2 = state.voice.status) == null ? void 0 : _a2.enabled) ? "listening" : "idle";
    if (typeof speechSynthesis !== "undefined") {
      try {
        const utterance = new SpeechSynthesisUtterance("你好，我是坚果。现在的声音你听得清楚吗？");
        utterance.lang = "zh-CN";
        speechSynthesis.speak(utterance);
        toast("Edge TTS 不可用，已切换系统语音试听");
        return;
      } catch (e) {
      }
    }
    toast(err.message || "试听失败", true);
  }
}
async function sendSuggestedText(text) {
  const input = $("#chat-input");
  if (!input) {
    toast("先回到对话页再试", true);
    return;
  }
  input.value = String(text || "").trim();
  if (!input.value) return;
  await sendChat();
}
async function sendChat() {
  const input = $("#chat-input");
  if (!input) return;
  const text = input.value.trim();
  const images = state.chat.pendingImages.map((image) => image.sha);
  const files = state.chat.pendingFiles.map((file) => ({ sha: file.sha, name: file.name }));
  if (!text && !images.length && !files.length) return toast("说点什么，或者发一张图片/文件", true);
  const interrupt = state.chat.pending;
  const replyTo = state.chat.replyTo;
  state.chat.streaming = "";
  state.chat.pending = true;
  state.chat.lastRun = null;
  input.value = "";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  updateChatChrome();
  scheduleChatRender({ scroll: true });
  try {
    const result = await api("/api/chat/messages", {
      method: "POST",
      body: {
        sid: state.chat.sessionId,
        text,
        images,
        files,
        interrupt,
        ...replyTo ? { replyTo } : {},
        autoApprove: state.chat.approvalMode === "auto"
      }
    });
    state.chat.replyTo = null;
    renderReplyBar();
    for (const image of state.chat.pendingImages) URL.revokeObjectURL(image.url);
    state.chat.pendingImages = [];
    state.chat.pendingFiles = [];
    renderPendingImages();
    if (result.queued) {
      state.chat.pending = false;
      state.chat.runId = null;
      state.chat.outboxCount = result.count || 1;
      updateChatChrome();
      renderChatList();
      toast("主机暂时不可达，消息已排队，恢复后自动发送");
      return;
    }
    state.chat.runId = result.runId;
    if (state.chat.sessionId !== "main") {
      state.chat.pending = false;
      state.chat.runId = null;
      updateChatChrome();
    }
    await refreshChat();
  } catch (err) {
    state.chat.pending = false;
    state.chat.runId = null;
    updateChatChrome();
    renderChatList();
    toast(err.message, true);
  }
}
window.NutBotVoice = (text) => {
  const value = String(text || "").trim();
  if (!value) return;
  const input = $("#chat-input");
  if (input) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (shouldAutoFocusInput()) input.focus();
  }
  toast("语音已识别，确认后再发送");
};
window.NutBotOpenSettings = () => {
  if (state.bootstrap) navigate("settings");
};
window.NutBotOpenApprovals = () => {
  if (state.bootstrap) navigate("approvals");
};
window.NutBotOpenSession = (sid) => {
  if (!state.bootstrap) return;
  navigate("assistant");
  void openSessionById(sid || "main");
};
window.NutBotHandleBack = () => {
  var _a2;
  const root = $("#modal-root");
  if (root && !root.classList.contains("hidden")) {
    closeModal();
    return true;
  }
  if ((_a2 = $("#sidebar")) == null ? void 0 : _a2.classList.contains("open")) {
    closeMobileSidebar();
    return true;
  }
  return false;
};
async function compactChat() {
  try {
    const result = await api("/api/chat/compact", { method: "POST" });
    if (result.compacted) toast(`已压缩 ${result.covered} 条较早的对话`);
    else toast(result.reason === "too-few" ? "对话还短，不需要压缩" : "暂时不用压缩");
  } catch (err) {
    toast(err.message, true);
  }
}
async function exportChat() {
  try {
    const data = await api("/api/chat/messages?limit=500");
    const lines = (data.messages || []).map((message) => {
      if (message.role === "tool") return `- 🔧 ${message.tool}：${String(message.text || "").slice(0, 200)}`;
      const who = message.role === "user" ? "我" : "坚果";
      return `**${who}**（${fmtTime(message.at)}）

${message.text || ""}`;
    });
    const blob = new Blob([lines.join("\n\n---\n\n")], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = h("a", { href: url, download: `坚果助手-对话-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.md` });
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast("已导出为 Markdown");
  } catch (err) {
    toast(err.message, true);
  }
}
async function stopChat() {
  const sid = state.chat.sessionId || "main";
  state.chat.activity = "正在停止…";
  updateChatChrome();
  scheduleChatRender();
  try {
    const result = await api("/api/chat/stop", { method: "POST", body: { sid } });
    state.chat.pending = false;
    state.chat.streaming = "";
    state.chat.activity = "";
    updateChatChrome();
    scheduleChatRender();
    toast((result == null ? void 0 : result.stopped) ? "已停止" : "当前没有在跑的任务");
    await refreshSessions().catch(() => {
    });
    if (state.route === "assistant") await refreshChat().catch(() => {
    });
  } catch (err) {
    state.chat.activity = "";
    updateChatChrome();
    scheduleChatRender();
    toast(err.message, true);
  }
}
async function fileHistoryCard() {
  const box = h("div", { class: "muted small" }, "读取中…");
  const load = async () => {
    try {
      const data = await api("/api/history?limit=30");
      const items = data.items || [];
      box.replaceChildren(
        items.length ? h("div", { style: "display:grid;gap:8px" }, ...items.map((item) => h(
          "div",
          { class: "row", style: "gap:10px;flex-wrap:wrap;align-items:center" },
          h("span", { style: "font-size:18px" }, item.mode === "restore" ? "↩" : "📄"),
          h(
            "div",
            { style: "flex:1;min-width:180px" },
            h("div", { class: "mono small", style: "word-break:break-all" }, item.path),
            h("div", { class: "muted small" }, `${fmtTime(item.at)} · ${item.tool} · ${formatBytes(item.beforeSize)} → ${formatBytes(item.afterSize)}${item.sessionId ? ` · ${item.sessionId}` : ""}`)
          ),
          h("button", { class: "sm ghost", onclick: () => openHistoryDiff(item.id) }, "查看改动"),
          h("button", { class: "sm", onclick: () => restoreHistory(item) }, item.mode === "restore" ? "再恢复" : "恢复")
        ))) : h("div", { class: "empty" }, "还没有文件改动。助手写文件或编辑文件后，这里会保留 before/after 快照。")
      );
    } catch (err) {
      box.replaceChildren(h("div", { class: "muted small" }, err.message));
    }
  };
  void load();
  return h(
    "div",
    { class: "card", style: "display:grid;gap:10px" },
    h(
      "div",
      { class: "row" },
      h(
        "div",
        { style: "flex:1" },
        h("div", { style: "font-weight:650" }, "文件改动"),
        h("div", { class: "muted small", style: "margin-top:4px" }, "写文件 / 编辑文件前自动保存快照，可查看 diff 并恢复。")
      ),
      h("button", { class: "sm ghost", onclick: load }, "刷新")
    ),
    box
  );
}
async function openHistoryDiff(id) {
  try {
    const data = await api(`/api/history/${encodeURIComponent(id)}`);
    openModal(h(
      "div",
      { class: "modal-shell" },
      h(
        "div",
        { class: "modal-head" },
        h(
          "div",
          { style: "flex:1" },
          h("h3", {}, data.name || "文件改动"),
          h("div", { class: "muted small mono" }, data.path)
        )
      ),
      h(
        "div",
        { class: "modal-body" },
        h("pre", { class: "log", style: "max-height:55vh" }, data.diff || "(没有可显示的 diff)"),
        h("div", { class: "muted small" }, `${fmtTime(data.at)} · ${data.tool} · ${formatBytes(data.beforeSize)} → ${formatBytes(data.afterSize)}`)
      ),
      h(
        "div",
        { class: "modal-foot" },
        h("button", { class: "ghost", onclick: closeModal }, "关闭"),
        h("button", { class: "primary", onclick: () => {
          closeModal();
          restoreHistory(data);
        } }, "恢复这个版本")
      )
    ));
  } catch (err) {
    toast(err.message, true);
  }
}
async function restoreHistory(item) {
  const ok = await confirmDialog({
    title: "恢复文件",
    message: `把文件恢复到 ${fmtTime(item.at)} 的版本？`,
    detail: item.path,
    confirmText: "恢复",
    danger: true
  });
  if (!ok) return;
  try {
    await api(`/api/history/${encodeURIComponent(item.id)}/restore`, { method: "POST", body: {} });
    toast("文件已恢复");
    render({ silent: true });
  } catch (err) {
    toast(err.message, true);
  }
}
function backupCard() {
  const body = h("div", { class: "muted small" }, "读取中…");
  const refresh = async () => {
    try {
      const data = await api("/api/backup/settings");
      render2(data);
    } catch (err) {
      body.replaceChildren(h("div", { class: "muted small" }, err.message));
    }
  };
  function render2(data) {
    const settings = data.settings || {};
    const backups = data.backups || [];
    const enabled = switchInput({
      checked: settings.enabled !== false,
      onchange: () => save({ enabled: enabled.checked })
    });
    const interval = h(
      "select",
      {},
      [[6, "每 6 小时"], [12, "每 12 小时"], [24, "每天"], [72, "每 3 天"], [168, "每周"]].map(([hours, label]) => h("option", { value: String(hours), selected: Number(settings.intervalHours) === hours }, label))
    );
    const max = h("input", { type: "number", min: "1", max: "50", value: String(settings.maxBackups || 5) });
    const dir = h("input", { value: settings.dir || "", placeholder: "默认保存在数据目录旁边" });
    const save = async (patch = {}) => {
      try {
        const next = await api("/api/backup/settings", {
          method: "PUT",
          body: {
            enabled: enabled.checked,
            intervalHours: Number(interval.value),
            maxBackups: Number(max.value),
            dir: dir.value,
            ...patch
          }
        });
        toast("备份设置已保存");
        render2(next);
      } catch (err) {
        toast(err.message, true);
      }
    };
    body.replaceChildren(
      h(
        "div",
        { class: "row", style: "gap:12px;flex-wrap:wrap;align-items:end" },
        h("label", { class: "row small", style: "gap:8px;align-self:center" }, enabled, h("span", {}, "自动备份")),
        h("div", { class: "field", style: "width:150px" }, h("span", {}, "频率"), interval),
        h("div", { class: "field", style: "width:110px" }, h("span", {}, "最多保留（份）"), max),
        h("span", { class: "spacer" }),
        h("button", {
          class: "primary sm",
          onclick: async (event) => {
            var _a2;
            event.currentTarget.disabled = true;
            try {
              const result = await api("/api/backup", { method: "POST", body: {} });
              state.lastBackup = result.path;
              toast("备份完成");
              await refresh();
              if (((_a2 = window.n0tsDesktop) == null ? void 0 : _a2.openPath) && result.path) window.n0tsDesktop.openPath(result.path);
            } catch (err) {
              toast(err.message, true);
            } finally {
              event.currentTarget.disabled = false;
            }
          }
        }, "立即备份")
      ),
      h("div", { class: "field" }, h("span", {}, "备份目录"), dir),
      h(
        "div",
        { class: "row", style: "gap:8px" },
        h("button", { class: "sm", onclick: () => save() }, "保存设置"),
        h("span", { class: "muted small" }, settings.lastBackupAt ? `上次：${fmtTime(settings.lastBackupAt)}` : "还没有自动备份")
      ),
      backups.length ? h(
        "div",
        { class: "muted small", style: "display:grid;gap:4px" },
        ...backups.slice(0, 10).map((item) => h(
          "div",
          { class: "row", style: "gap:8px;align-items:center" },
          h("span", { class: "mono small", style: "word-break:break-all;flex:1 1 auto" }, `${fmtTime(item.at)} · ${item.name}`),
          h("button", {
            class: "ghost sm",
            onclick: async () => {
              const ok = await confirmDialog({
                title: "从这个备份恢复",
                message: `恢复 ${fmtTime(item.at)} 的备份？`,
                detail: "当前数据会先改名为 .bak 保留，恢复后需要重启 NutBot 才会生效。",
                confirmText: "恢复并重启",
                danger: true
              });
              if (!ok) return;
              try {
                const result = await api("/api/backup/restore", { method: "POST", body: { path: item.path } });
                toast(result.note || "恢复完成，请重启 NutBot");
              } catch (err) {
                toast(err.message, true);
              }
            }
          }, "恢复")
        ))
      ) : h("div", { class: "muted small" }, "还没有备份。"),
      h("div", { class: "hint-box" }, "备份包含身份密钥、记忆、任务、审计和附件，等同于密码，别放公开网盘。自动备份只在主机或单机集群里一台指定设备上执行。恢复会覆盖当前数据，重启后生效。")
    );
  }
  void refresh();
  return h("div", { class: "card", style: "display:grid;gap:10px" }, body);
}
function mobileCard() {
  var _a2, _b2, _c2, _d2;
  const mode = ((_a2 = state.bootstrap) == null ? void 0 : _a2.mode) || "local";
  const endpoint = (((_c2 = (_b2 = state.bootstrap) == null ? void 0 : _b2.server) == null ? void 0 : _c2.url) || ((_d2 = state.bootstrap) == null ? void 0 : _d2.endpoint) || location.origin).replace(/\/+$/, "");
  const link = mode === "client" ? endpoint : state.token ? `${endpoint}/#t=${state.token}` : endpoint;
  return h(
    "div",
    { class: "card", style: "display:grid;gap:10px" },
    h(
      "div",
      { class: "row" },
      h("span", { class: "chip" }, modeLabel(mode)),
      h("span", { class: "muted small" }, "网页版地址")
    ),
    h("div", { class: "mono small", style: "word-break:break-all;user-select:all" }, endpoint),
    h(
      "div",
      { class: "row" },
      h("button", {
        class: "primary sm",
        onclick: async () => {
          const ok = await copy(link);
          toast(ok ? "已复制，发到手机打开即可" : "复制失败，请手动选中", !ok);
        }
      }, "复制链接"),
      h("a", { class: "ghost sm", href: endpoint, target: "_blank", rel: "noreferrer", style: "text-decoration:none" }, "打开网页")
    ),
    h("div", { class: "hint-box" }, mode === "client" ? "这是主机的网页版地址。" : "链接含登录令牌，别外发。")
  );
}
function diagnoseCard() {
  const box = h("div", { id: "diagnose-card", class: "card", style: "display:grid;gap:12px" });
  const renderInto = async () => {
    box.replaceChildren(h("div", { class: "muted small" }, "正在检查…"));
    try {
      const data = await api("/api/diagnose");
      box.replaceChildren(
        h(
          "div",
          { class: "row" },
          h(
            "div",
            {},
            h("div", { class: "muted small" }, "运行状态"),
            h("div", { style: "font-size:18px;font-weight:650" }, data.ok ? "一切正常" : "有项目未通过")
          ),
          h("span", { class: "spacer" }),
          h("button", { class: "ghost sm", onclick: renderInto }, "重新检查")
        ),
        h("div", { style: "display:grid;gap:6px" }, ...data.checks.map((item) => {
          const mark = item.ok ? item.warn ? "!" : "✓" : "✗";
          const color = item.ok ? item.warn ? "#a2a2a2" : "var(--green)" : "var(--red)";
          return h(
            "div",
            { class: "row", style: "gap:8px" },
            h("span", { style: `color:${color}` }, mark),
            h("span", {}, item.name),
            h("span", { class: "spacer" }),
            h("span", { class: "muted small mono" }, item.detail)
          );
        })),
        h(
          "div",
          { class: "muted small" },
          `v${data.info.version} · ${data.info.mode} · 端口 ${data.info.port} · ${data.info.platform} · node ${data.info.node}`
        ),
        h(
          "div",
          { class: "row" },
          h("button", {
            class: "ghost sm",
            onclick: async () => {
              const ok = await copy(JSON.stringify(data, null, 2));
              toast(ok ? "诊断信息已复制" : "复制失败", !ok);
            }
          }, "复制诊断信息"),
          h("button", {
            class: "ghost sm",
            onclick: async () => {
              try {
                const log = await api("/api/diagnose/log?lines=200");
                box.append(h("pre", { class: "update-notes" }, (log.lines || []).join("\n") || "还没有日志"));
              } catch (err) {
                toast(err.message, true);
              }
            }
          }, "查看最近日志"),
          h("button", {
            class: "ghost sm",
            onclick: () => {
              var _a2;
              if (!((_a2 = window.n0tsDesktop) == null ? void 0 : _a2.openPath)) return toast("网页版请到数据目录的 logs/ 里查看", true);
              window.n0tsDesktop.openPath(data.info.logFile || data.info.home);
            }
          }, "打开日志")
        )
      );
    } catch (err) {
      box.replaceChildren(
        h("div", { class: "muted small" }, `诊断失败：${err.message}`),
        h("button", { class: "ghost sm", onclick: renderInto }, "重试")
      );
    }
  };
  renderInto();
  return box;
}
function auditCard() {
  const box = h("div", { style: "display:grid;gap:8px" }, h("div", { class: "muted small" }, "正在读取…"));
  const render2 = async () => {
    try {
      const data = await api("/api/audit?limit=50");
      const entries = data.entries || [];
      box.replaceChildren(
        h(
          "div",
          { class: "row" },
          h("span", { class: "muted small" }, `最近 ${entries.length} 条操作`),
          h("span", { class: "spacer" }),
          h("button", { class: "ghost sm", onclick: render2 }, "刷新")
        ),
        entries.length ? h(
          "div",
          { class: "table-wrap" },
          h(
            "table",
            {},
            h("thead", {}, h("tr", {}, h("th", {}, "时间"), h("th", {}, "动作"), h("th", {}, "对象"))),
            h("tbody", {}, ...entries.map((entry) => {
              var _a2;
              return h(
                "tr",
                {},
                h("td", { class: "muted small" }, fmtTime(entry.at || entry.time || "")),
                h("td", {}, entry.action || entry.type || ""),
                h("td", { class: "muted small mono" }, String(entry.target || ((_a2 = entry.detail) == null ? void 0 : _a2.target) || "").slice(0, 80))
              );
            }))
          )
        ) : h("div", { class: "muted small" }, "还没有审计记录。")
      );
    } catch (err) {
      box.replaceChildren(h("div", { class: "muted small" }, `读取失败：${err.message}`));
    }
  };
  void render2();
  return h(
    "details",
    { class: "card", style: "display:grid;gap:10px" },
    h("summary", { style: "cursor:pointer;font-weight:600" }, "审计日志（最近 50 条）"),
    box
  );
}
function usageCard() {
  const box = h("div", { class: "card", style: "display:grid;gap:10px" }, h("div", { class: "muted small" }, "正在汇总…"));
  const render2 = async () => {
    var _a2, _b2, _c2;
    try {
      const data = await api("/api/usage");
      const total = Number(data.input || 0) + Number(data.output || 0);
      const hasUsage = total > 0 || Number(data.messages || 0) > 0;
      const nodes = [
        h(
          "div",
          { class: "row" },
          h(
            "div",
            {},
            h("div", { class: "muted small" }, "本机累计 tokens"),
            h("div", { style: "font-size:18px;font-weight:650" }, hasUsage ? total.toLocaleString("zh-CN") : "—")
          ),
          h("span", { class: "spacer" }),
          h("button", { class: "ghost sm", onclick: render2 }, "刷新")
        ),
        hasUsage ? h("div", { class: "muted small" }, `输入 ${Number(data.input || 0).toLocaleString("zh-CN")} · 输出 ${Number(data.output || 0).toLocaleString("zh-CN")} · ${data.messages || 0} 条带用量消息`) : h("div", { class: "muted small" }, "当前供应商没有返回 token 用量，暂时无法统计；这不影响聊天。"),
        data.today && (data.today.input || data.today.output) ? h("div", { class: "muted small" }, `今天：${(Number(data.today.input || 0) + Number(data.today.output || 0)).toLocaleString("zh-CN")} tokens`) : null,
        ((_a2 = data.models) == null ? void 0 : _a2.length) ? h(
          "div",
          { class: "muted small", style: "display:grid;gap:3px" },
          h("div", { style: "font-weight:600;margin-top:4px" }, "按模型"),
          ...data.models.slice(0, 8).map((item) => h(
            "div",
            { class: "row" },
            h("span", { class: "mono small" }, item.model),
            h("span", { class: "spacer" }),
            h("span", { class: "muted small" }, `${(Number(item.input || 0) + Number(item.output || 0)).toLocaleString("zh-CN")} tokens`)
          ))
        ) : null,
        ((_b2 = data.byEmployee) == null ? void 0 : _b2.length) ? h(
          "div",
          { class: "muted small", style: "display:grid;gap:3px" },
          h("div", { style: "font-weight:600;margin-top:8px" }, "按员工"),
          ...data.byEmployee.slice(0, 10).map((item) => h(
            "div",
            { class: "row" },
            h("span", {}, item.name),
            h("span", { class: "spacer" }),
            h("span", { class: "muted small" }, `${Number(item.total || 0).toLocaleString("zh-CN")} tokens`)
          ))
        ) : null,
        ((_c2 = data.byProject) == null ? void 0 : _c2.length) ? h(
          "div",
          { class: "muted small", style: "display:grid;gap:3px" },
          h("div", { style: "font-weight:600;margin-top:8px" }, "按项目"),
          ...data.byProject.slice(0, 10).map((item) => h(
            "div",
            { class: "row" },
            h("span", {}, item.name),
            h("span", { class: "spacer" }),
            h("span", { class: "muted small" }, `${Number(item.total || 0).toLocaleString("zh-CN")} tokens`)
          ))
        ) : null,
        h("div", { class: "muted small" }, "只统计 NutBot 保存的消息用量，不包含供应商后台的隐藏费用。")
      ];
      box.replaceChildren(...nodes.filter(Boolean));
    } catch (err) {
      box.replaceChildren(h("div", { class: "muted small" }, `读取失败：${err.message}`));
    }
  };
  void render2();
  return box;
}
function updateStatusText(update) {
  var _a2;
  switch (update.status) {
    case "checking":
      return "正在检查 GitHub Releases…";
    case "up-to-date":
      return `已经是最新版本 v${update.currentVersion || ((_a2 = state.bootstrap) == null ? void 0 : _a2.version) || ""}`;
    case "available":
      return `发现新版本 v${update.latestVersion}`;
    case "downloading":
      return `正在下载更新 ${update.percent || 0}%`;
    case "downloaded":
      return "更新已下载，重启后安装";
    case "unavailable":
      return update.message || "仓库还没有 Release";
    case "dev":
      return "开发模式不检查更新";
    case "error":
      return update.message || "检查更新失败";
    case "manual":
      return update.message || "请下载新版本";
    default:
      return "检查 GitHub Releases 是否有新版本";
  }
}
function updateCard() {
  const box = h("div", { id: "update-card", class: "card", style: "display:grid;gap:12px" });
  renderUpdateBox(box);
  return box;
}
function renderUpdateBox(box = $("#update-card")) {
  var _a2;
  if (!box) return;
  const update = state.update || {};
  const desktop = window.n0tsDesktop;
  const currentVersion = update.currentVersion || ((_a2 = state.bootstrap) == null ? void 0 : _a2.version) || "";
  const available = update.status === "available" || update.status === "downloaded";
  const portable = update.mode === "portable";
  const actions = [];
  if (!desktop) {
    actions.push(h("span", { class: "muted small" }, "浏览器访问不检查桌面更新"));
  } else if (update.status === "downloaded") {
    actions.push(h("button", { class: "primary", onclick: installUpdate }, "重启并安装"));
  } else if (available && portable) {
    actions.push(h("button", { class: "primary", onclick: downloadUpdate }, "下载更新"));
  } else if (available) {
    actions.push(h("button", { class: "primary", onclick: downloadUpdate }, "下载更新"));
  } else {
    actions.push(h("button", {
      class: "ghost",
      onclick: checkUpdate,
      disabled: update.status === "checking" || update.status === "downloading"
    }, update.status === "checking" ? "检查中…" : "检查更新"));
  }
  if (update.releaseUrl) {
    actions.push(h("a", {
      class: "ghost sm",
      href: update.releaseUrl,
      target: "_blank",
      rel: "noreferrer",
      style: "text-decoration:none"
    }, "Release 页面"));
  }
  const nodes = [
    h(
      "div",
      { class: "row" },
      h(
        "div",
        {},
        h("div", { class: "muted small" }, "当前版本"),
        h("div", { style: "font-size:18px;font-weight:650;letter-spacing:-0.01em" }, `v${currentVersion}`)
      ),
      h("span", { class: "spacer" }),
      ...actions
    ),
    h("div", { class: `update-status ${available ? "ok" : update.status === "error" ? "bad" : ""}` }, updateStatusText(update)),
    h("div", { class: "muted small" }, portable ? "下载完成后会自动替换旧 exe 并重启，data/ 和配置会保留。" : "可自动下载，重启后安装；更新不会删除 data/ 和配置。"),
    available && update.notes ? h("pre", { class: "update-notes" }, truncate(update.notes, 1800)) : null,
    h("div", { class: "hint-box" }, "更新来源：GitHub Releases。私有仓库需要在环境变量 N0TS_GITHUB_TOKEN 提供只读 token。")
  ].filter((node) => node !== null && node !== void 0 && node !== false);
  box.replaceChildren(...nodes);
}
function renderUpdateBadge() {
  const host = $("#update-widget");
  if (!host) return;
  const update = state.update || {};
  const status = update.status;
  if (!["available", "downloading", "downloaded", "installing", "manual"].includes(status)) {
    host.hidden = true;
    host.replaceChildren();
    return;
  }
  let label = "";
  if (status === "available") label = `发现新版本 v${update.latestVersion || ""} · 立即更新`;
  else if (status === "downloading") label = `正在下载更新 ${update.percent || 0}%`;
  else if (status === "downloaded") label = "更新已下载 · 重启安装";
  else if (status === "installing") label = "正在替换并重启…";
  else label = "打开更新下载页";
  const action = status === "downloaded" || status === "manual" ? installUpdate : status === "available" ? downloadUpdate : null;
  host.hidden = false;
  host.replaceChildren(
    h(
      "button",
      {
        class: "update-pill",
        type: "button",
        disabled: status === "downloading" || status === "installing",
        title: label,
        onclick: () => {
          if (action) void action();
        }
      },
      h("span", { class: "update-pill-icon" }, status === "downloaded" ? "↻" : "↑"),
      h("span", { class: "update-pill-label" }, label)
    )
  );
}
async function checkUpdate() {
  const desktop = window.n0tsDesktop;
  if (!(desktop == null ? void 0 : desktop.checkUpdate)) return toast("网页版不支持桌面更新", true);
  state.update = { ...state.update, status: "checking" };
  renderUpdateBox();
  renderUpdateBadge();
  try {
    state.update = await desktop.checkUpdate();
  } catch (err) {
    state.update = { ...state.update, status: "error", message: err.message };
  }
  renderUpdateBox();
  renderUpdateBadge();
}
async function downloadUpdate() {
  const desktop = window.n0tsDesktop;
  if (!(desktop == null ? void 0 : desktop.downloadUpdate)) return;
  state.update = { ...state.update, status: "downloading", percent: 0 };
  renderUpdateBox();
  renderUpdateBadge();
  try {
    const result = await desktop.downloadUpdate();
    if (result) state.update = result;
  } catch (err) {
    state.update = { ...state.update, status: "error", message: err.message };
  }
  renderUpdateBox();
  renderUpdateBadge();
}
async function installUpdate() {
  const desktop = window.n0tsDesktop;
  if (!(desktop == null ? void 0 : desktop.installUpdate)) return;
  try {
    const result = await desktop.installUpdate();
    if (result) state.update = result;
  } catch (err) {
    toast(err.message, true);
  }
  renderUpdateBox();
  renderUpdateBadge();
}
function browseCardView(browse, onRefresh, onConnect, onRepair) {
  var _a2, _b2;
  const connected = Boolean(browse.connected);
  const configured = Boolean(browse.configured);
  const browserName = ((_a2 = browse.browser) == null ? void 0 : _a2.name) || "";
  const statusText = connected ? `已连接${browserName ? ` · ${browserName}` : ""}${((_b2 = browse.browser) == null ? void 0 : _b2.tabs) ? ` · ${browse.browser.tabs} 个标签页` : ""}${browse.warning ? ` · ${browse.warning}` : ""}` : !browse.installed ? "还没有安装 Browse CLI" : !configured ? "已安装，尚未接入" : browse.error ? `未连接：${browse.error}` : "已接入，等待浏览器扩展连接";
  return h(
    "div",
    { class: "card", style: "display:grid;gap:12px" },
    h(
      "div",
      { class: "row", style: "gap:10px;flex-wrap:wrap" },
      h(
        "span",
        { class: `browser-state ${connected ? "ok" : "off"}` },
        h("span", { class: "dot" }),
        statusText
      ),
      h("span", { class: "spacer" }),
      !configured && browse.installed ? h("button", {
        class: "primary sm",
        title: "把 OpenCode Browse 接入为 MCP 工具",
        onclick: (event) => onConnect == null ? void 0 : onConnect(event.currentTarget)
      }, "接入 Browse") : null,
      !connected && browse.error ? h("button", {
        class: "ghost sm",
        title: "尝试重启 relay 并重新配对，运行 browse install",
        onclick: (event) => onRepair == null ? void 0 : onRepair(event.currentTarget)
      }, "修复连接") : null,
      h("button", {
        class: "ghost sm",
        title: "只重新检测这一块，不刷新整页",
        onclick: (event) => onRefresh(event.currentTarget)
      }, "重新检测")
    ),
    connected ? null : h(
      "div",
      { class: "hint-box", style: "display:grid;gap:10px" },
      h("div", {}, !browse.installed ? "先安装 OpenCode Browse CLI，然后在 Chrome / Edge 里安装它的扩展。" : !configured ? "已检测到 Browse CLI 和扩展。点「接入 Browse」后，助理就能通过 MCP 使用你日常浏览器的登录态。这一步只注册 MCP；扩展配对仍需在浏览器里完成。" : "Browse 已接入，但浏览器扩展还没连上。打开扩展完成配对后再点「重新检测」。"),
      browse.fix ? h("div", { class: "muted small" }, `修复：${browse.fix}`) : null,
      !connected ? h("div", { class: "muted small" }, "没有添加浏览器插件？打开下面的安装页，在 Chrome / Edge 里添加 browse 扩展。") : null,
      !connected ? h(
        "div",
        { class: "row", style: "flex-wrap:wrap" },
        h("a", {
          href: browse.installUrl || "https://opencode.ai/product/browse",
          target: "_blank",
          rel: "noreferrer",
          class: "primary",
          style: "text-decoration:none"
        }, "没有插件？去这里添加"),
        h("a", {
          href: browse.sourceUrl || "https://github.com/anomalyco/browse",
          target: "_blank",
          rel: "noreferrer",
          class: "ghost sm",
          style: "text-decoration:none"
        }, "开源源码")
      ) : null,
      !browse.installed ? h(
        "pre",
        { class: "log", style: "max-height:none;font-size:11px" },
        (typeof process !== "undefined" ? process.platform === "win32" : /Windows/i.test(navigator.userAgent || "")) ? "irm https://opencode.ai/browse/install.ps1 | iex" : "curl -fsSL https://opencode.ai/browse/install | bash"
      ) : null
    )
  );
}
function qrLoadingNode() {
  return h(
    "div",
    { class: "qr-loading" },
    h("div", { class: "qr-skeleton" }),
    h("div", { class: "muted small" }, "正在生成二维码…")
  );
}
async function beginChannelScan(platform, box, attempt = 0) {
  var _a2;
  const label = platform === "qq" ? "QQ 机器人" : "飞书应用";
  if (box.isConnected) box.replaceChildren(qrLoadingNode());
  const showRetry = (message) => {
    box.replaceChildren(
      h("div", { class: "muted small" }, message),
      h("button", { class: "ghost sm", onclick: (event) => {
        event.currentTarget.disabled = true;
        beginChannelScan(platform, box, 0);
      } }, "重新生成二维码")
    );
  };
  if (!box.isConnected) return;
  try {
    const started = await api(`/api/channels/${platform}/register`, { method: "POST" });
    if (!box.isConnected) return;
    if (!started.ok || !started.url) {
      showRetry(((_a2 = started.error) == null ? void 0 : _a2.message) || `${label}没有返回二维码`);
      return;
    }
    const qr = started.qr ? h("img", { src: started.qr, alt: `${label}扫码`, class: "channel-scan-qr" }) : h("div", { class: "hint-box" }, "打开下面的链接完成创建");
    const link = h("a", { href: started.url, target: "_blank", rel: "noreferrer" }, `在${platform === "qq" ? " QQ" : "飞书"}里打开创建链接`);
    const statusText = h("div", { class: "muted small" }, "用手机扫码确认，确认后自动接入");
    box.replaceChildren(qr, link, statusText);
    const poll = setInterval(async () => {
      if (!box.isConnected) {
        clearInterval(poll);
        return;
      }
      let result = null;
      try {
        result = await api(`/api/channels/${platform}/register/${started.id}`);
      } catch (e) {
        return;
      }
      if (result.status === "done") {
        clearInterval(poll);
        box.replaceChildren(h("div", { class: "muted small" }, result.saved ? "已创建并接入" : "已创建，正在接入…"));
        setTimeout(() => render({ silent: true }), 900);
      } else if (result.status === "expired" || result.status === "error") {
        clearInterval(poll);
        if (result.status === "error" && result.error) {
          showRetry(result.error);
          return;
        }
        if (attempt >= 3) {
          showRetry("二维码多次过期，请手动重试");
          return;
        }
        statusText.textContent = "二维码已过期，正在自动刷新…";
        statusText.style.color = "var(--text-dim)";
        setTimeout(() => {
          if (box.isConnected) beginChannelScan(platform, box, attempt + 1);
        }, 600);
      }
    }, 2e3);
  } catch (err) {
    if (box.isConnected) showRetry(err.message);
  }
}
function androidSettingsCard() {
  const native = window.NutBotNative;
  if (!native || typeof native.permissions !== "function") return null;
  let status = {};
  try {
    status = JSON.parse(native.permissions());
  } catch (e) {
    status = {};
  }
  const has = (name) => typeof native[name] === "function";
  const row = (label, ok, kind, hint = "") => h(
    "div",
    {
      class: "row",
      style: "justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--line-soft)"
    },
    h(
      "div",
      {},
      h("div", {}, label),
      h("div", { class: "muted small" }, hint || (ok ? "已开启" : "未开启"))
    ),
    h("button", { class: "sm", onclick: () => native.openSystem(kind) }, ok ? "设置" : "去开启")
  );
  const actionRow = (label, hint, actionLabel, action) => h(
    "div",
    {
      class: "row",
      style: "justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--line-soft)"
    },
    h(
      "div",
      {},
      h("div", {}, label),
      h("div", { class: "muted small" }, hint)
    ),
    h("button", { class: "sm", onclick: action }, actionLabel)
  );
  const heal = () => {
    if (!has("healAccessibility")) return toast("当前安装包不支持无障碍自愈", true);
    const ok = native.healAccessibility();
    if (!ok && has("accessibilityHealCommand") && has("copyText")) {
      native.copyText(native.accessibilityHealCommand());
      toast("已复制 adb 授权命令，插上数据线执行一次即可");
      return;
    }
    toast(ok ? "已尝试重新开启无障碍" : "写入失败，请手动开启");
  };
  const maintenance = [];
  if (has("importCa")) maintenance.push(h("button", { class: "sm ghost", onclick: () => native.importCa() }, "导入 CA 证书"));
  if (has("restartKernel")) maintenance.push(h("button", { class: "sm ghost", onclick: () => native.restartKernel() }, "重启本地内核"));
  return h(
    "div",
    { class: "card", style: "display:grid;gap:2px" },
    h(
      "div",
      { class: "row", style: "justify-content:space-between;align-items:center" },
      h("strong", {}, "手机权限"),
      h("button", { class: "sm", onclick: () => native.openSystem("app") }, "系统设置")
    ),
    row("无障碍服务", status.accessibility, "accessibility", "读屏、点击、输入"),
    row("通知", status.notifications, "notification", "前台服务保活"),
    row("电池优化", status.battery, "battery", "避免后台被冻结"),
    row("悬浮提示", status.overlay, "overlay", "AI 操作时显示动作"),
    has("requestCamera") ? actionRow("相机", status.camera ? "已授权" : "用于拍照发图", "请求权限", () => native.requestCamera()) : null,
    has("startPhoneService") ? actionRow("手机连接服务", "保持和电脑的长连接", "启动", () => native.startPhoneService()) : null,
    has("healAccessibility") ? actionRow("无障碍自愈", "掉线后自动写回系统设置", "自愈", heal) : null,
    maintenance.length ? h("div", { class: "row", style: "padding-top:10px;flex-wrap:wrap" }, ...maintenance) : null,
    h("div", { class: "muted small", style: "padding-top:8px" }, "手机和桌面是同一套页面；这里只保留 Android 独有的系统能力。")
  );
}
function openModeHelp() {
  const rows = [
    ["主机", "其他设备连接这台电脑。原「服务器模式」。"],
    ["已连主机", "这台电脑连接另一台主机。"],
    ["单机", "不连接其他主机，只在本机使用。"]
  ];
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "三种模式")),
    h(
      "div",
      { class: "modal-body", style: "display:grid;gap:10px" },
      ...rows.map(([name, desc]) => h(
        "div",
        { class: "card", style: "display:grid;gap:4px" },
        h("strong", {}, name),
        h("div", { class: "muted small" }, desc)
      ))
    ),
    h("div", { class: "modal-foot" }, h("button", { class: "primary", onclick: closeModal }, "知道了"))
  ));
}
function openDetachDialog() {
  const password = h("input", { type: "password", placeholder: "可选" });
  const submit = async () => {
    try {
      await api("/api/server/detach", { method: "POST", body: { password: password.value.trim() } });
      closeModal();
      toast("已切换为单机，重启后生效");
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "切换为单机")),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "hint-box" }, "本机数据保留。重启后不再连主机，同一网络的设备可直接连接。"),
      h("div", { class: "field" }, h("span", {}, "密码（可选）"), password),
      h("div", { class: "muted small" }, "留空会关闭加入；设置密码后，其他设备需要用地址 + 密码接入。")
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: submit }, "保存")
    )
  ));
}
function chatHeadInfo() {
  const devices = state.devices || [];
  const online = devices.filter((device) => device.online !== false).length;
  if (!online) return "";
  return `· ${online} 台设备在线`;
}
const views = {
  async approvals() {
    var _a2;
    await refreshApprovals();
    const items = ((_a2 = state.approvals) == null ? void 0 : _a2.items) || [];
    const decide = async (approval, approved, scope = "once", button = null) => {
      if (button) button.disabled = true;
      try {
        await api("/api/chat/approve", { method: "POST", body: { id: approval.id, approve: approved, scope } });
        toast(approved ? scope === "session" ? "本会话内同类操作已放行" : "已允许这次操作" : "已拒绝");
        await refreshApprovals();
        await render({ silent: true });
      } catch (err) {
        toast(err.message, true);
        if (button) button.disabled = false;
      }
    };
    const card = (approval) => h(
      "div",
      { class: "card", style: "display:grid;gap:12px" },
      h(
        "div",
        { class: "row", style: "gap:10px;align-items:flex-start" },
        h("span", { style: "font-size:22px" }, "🔐"),
        h(
          "div",
          { style: "flex:1;min-width:0" },
          h("div", { style: "font-weight:650" }, `${toolLabel(approval.tool)} 需要你的允许`),
          h("div", { class: "muted small", style: "margin-top:4px;word-break:break-all" }, approvalDetailText(approval)),
          h(
            "div",
            { class: "muted small", style: "margin-top:6px" },
            `${approval.title || approval.sessionId || "主会话"} · ${fmtTime(approval.at)}`
          )
        )
      ),
      h(
        "div",
        { class: "row", style: "gap:8px;flex-wrap:wrap" },
        h("button", { class: "sm ghost", onclick: (event) => decide(approval, false, "once", event.currentTarget) }, "拒绝"),
        h("button", { class: "sm ghost", onclick: (event) => decide(approval, true, "session", event.currentTarget) }, "本会话都允许"),
        h("button", { class: "sm primary", onclick: (event) => decide(approval, true, "once", event.currentTarget) }, "仅这次")
      )
    );
    return h(
      "div",
      { style: "display:grid;gap:14px" },
      h(
        "div",
        { class: "toolbar" },
        h("span", { class: "muted small" }, items.length ? `${items.length} 项操作等你决定` : "没有待批准的请求"),
        h("span", { class: "spacer" }),
        h("button", { class: "ghost sm", onclick: () => refreshApprovals().then(() => render({ silent: true })) }, "刷新"),
        h("button", { class: "ghost sm", onclick: () => {
          state.settingsTab = "security";
          navigate("settings");
        } }, "权限中心")
      ),
      items.length ? h("div", { style: "display:grid;gap:10px" }, ...items.map(card)) : h(
        "div",
        { class: "card empty" },
        h("span", { class: "big" }, "✓"),
        "现在没有需要你批准的操作。任务完成、卡住或需要决定时，会出现在这里。"
      ),
      h("p", { class: "muted small" }, "手机和浏览器打开的是同一个收件箱；点「仅这次」只放行当前动作，点「本会话都允许」只在当前会话里生效。")
    );
  },
  /**
   * 对话页顶栏右侧的设备信息：新版对话页（琥珀 / 冷雾）在标题后面跟一句在线情况。
   */
  async assistant() {
    var _a2, _b2;
    await refreshChat().catch(() => {
    });
    const composer = window.NutComposer.create({
      layout: "stack",
      prompt: "NUT>",
      placeholder: "和坚果说点什么…",
      inputId: "chat-input",
      sendId: "chat-send",
      sendClass: "primary send",
      sendText: "↑",
      sendTitle: "发送（Enter）",
      onSend: () => sendChat(),
      onAttach: (files) => {
        for (const file of files) addChatFile(file);
      },
      // 斜杠面板开着的时候回车归它，别顺手把消息发了。
      canSend: () => !document.querySelector(".slash-menu:not(.hidden)")
    });
    const input = composer.input;
    const stop = h("button", { id: "chat-stop", class: "ghost sm hidden", onclick: () => stopChat() }, "停止");
    const status = h("span", { id: "chat-status", class: "muted small" }, "");
    const fileInput = h("input", { id: "chat-image-input", type: "file", multiple: true, class: "hidden" });
    const imagePreview = h("div", { id: "chat-images", class: "chat-images-preview hidden" });
    const attach = h("button", { class: "ghost sm", title: "添加图片或文件（也可以直接粘贴/拖进来）", onclick: () => fileInput.click() }, "＋ 附件");
    fileInput.addEventListener("change", () => {
      for (const file of fileInput.files || []) addChatFile(file);
      fileInput.value = "";
    });
    const approvalMenu = menuSelect({
      id: "chat-approval",
      title: "工具权限",
      value: state.chat.approvalMode,
      options: [
        { value: "ask", label: "批准" },
        { value: "auto", label: "完全权限" }
      ],
      onChange: (value) => {
        state.chat.approvalMode = value;
        localStorage.setItem("n0ts.approvalMode", value);
        toast(value === "auto" ? "本轮工具调用将自动批准" : "工具调用会先询问你");
      }
    });
    const syncApprovalFromOtherWindow = (event) => {
      if (!approvalMenu.el.isConnected) {
        window.removeEventListener("n0ts:approval-mode", syncApprovalFromOtherWindow);
        return;
      }
      approvalMenu.set(event.detail);
    };
    window.addEventListener("n0ts:approval-mode", syncApprovalFromOtherWindow);
    const quick = await api("/api/models/quick").catch(() => null);
    const [goalData, planData] = await Promise.all([
      api("/api/goal").catch(() => ({ goal: null })),
      api("/api/plan").catch(() => ({ planMode: false }))
    ]);
    state.chat.goal = goalData.goal || null;
    state.chat.planMode = Boolean(planData.planMode);
    state.chat.quickModels = quick;
    const currentKey = (quick == null ? void 0 : quick.default) ? `${quick.default.provider}::${quick.default.model}` : "";
    const modelOptions = ((_a2 = quick == null ? void 0 : quick.options) == null ? void 0 : _a2.length) ? quick.options.map((item) => ({ value: `${item.provider}::${item.model}`, label: `${item.providerName} · ${item.name}` })) : [{ value: "__models__", label: "未配置模型 → 打开模型页" }];
    const modelMenu = menuSelect({
      id: "chat-model",
      align: "right",
      title: "切换默认模型",
      value: currentKey,
      options: modelOptions,
      searchable: true,
      searchPlaceholder: "搜索模型或服务商…",
      onChange: async (value) => {
        if (value === "__models__") {
          navigate("models");
          return;
        }
        const [provider, model] = value.split("::");
        if (!provider || !model) return;
        try {
          await api("/api/models/default", { method: "POST", body: { provider, model } });
          state.chat.quickModels = { ...state.chat.quickModels || {}, default: { provider, model } };
          toast(`已切换到 ${model}`);
          updateChatMeta();
        } catch (err) {
          toast(err.message, true);
        }
      }
    });
    const planToggle = h("button", {
      id: "chat-plan",
      class: "ghost sm",
      title: "计划模式：先出方案，你批准后再动手",
      onclick: async () => {
        try {
          const next = !state.chat.planMode;
          await api("/api/plan", { method: "POST", body: { planMode: next } });
          state.chat.planMode = next;
          planToggle.classList.toggle("active", next);
          planToggle.textContent = next ? "计划模式：开" : "计划模式";
          toast(next ? "先出计划，批准后才动手" : "已退出计划模式");
        } catch (err) {
          toast(err.message, true);
        }
      }
    }, state.chat.planMode ? "计划模式：开" : "计划模式");
    planToggle.classList.toggle("active", Boolean(state.chat.planMode));
    const togglePlan = async () => {
      try {
        const next = !state.chat.planMode;
        await api("/api/plan", { method: "POST", body: { planMode: next } });
        state.chat.planMode = next;
        planToggle.classList.toggle("active", next);
        planToggle.textContent = next ? "计划模式：开" : "计划模式";
        toast(next ? "先出计划，批准后才动手" : "已退出计划模式");
      } catch (err) {
        toast(err.message, true);
      }
    };
    const plusMenu = actionMenu({ id: "chat-plus", icon: "＋", title: "添加内容或打开功能" }, [
      { icon: "📎", label: "文件", hint: "图片、文档，也可以直接粘贴或拖进来", onSelect: () => fileInput.click() },
      { icon: "🎯", label: state.chat.goal ? "目标…" : "设置目标", hint: "让它一轮一轮往下做", onSelect: () => openGoalDialog() },
      { icon: "📋", label: state.chat.planMode ? "退出计划模式" : "计划模式", hint: "先出方案，批准后再执行", onSelect: () => togglePlan() },
      { icon: "🧹", label: "清空对话", hint: "记忆保留", onSelect: () => clearChat() }
    ]);
    const cyclePermission = () => {
      const next = state.chat.approvalMode === "auto" ? "ask" : "auto";
      state.chat.approvalMode = next;
      localStorage.setItem("n0ts.approvalMode", next);
      approvalMenu.set(next);
      toast(next === "auto" ? "本轮工具调用将自动批准" : "工具调用会先询问你");
    };
    const slash = commandPalette(input, [
      { name: "goal", hint: "设置或查看长期目标", run: () => openGoalDialog() },
      { name: "plan", hint: "进入或退出计划模式", run: () => togglePlan() },
      { name: "compact", hint: "压缩以上对话内容", run: () => compactChat() },
      { name: "permission", hint: "切换工具权限", run: () => cyclePermission() },
      { name: "model", hint: "切换本会话的模型", run: () => {
        var _a3;
        return (_a3 = modelMenu.el.querySelector("button")) == null ? void 0 : _a3.click();
      } },
      { name: "export", hint: "导出当前对话", run: () => exportChat() },
      { name: "clear", hint: "清空对话（记忆保留）", run: () => clearChat() },
      { name: "stop", hint: "停止当前回合", run: () => stopChat() }
    ]);
    setTimeout(() => {
      if (shouldAutoFocusInput()) input.focus();
      composer.refresh();
      renderPendingImages();
      renderReplyBar();
      updateGoalBar();
      updateChatMeta();
      renderSessionList();
      updateThreadHead();
      void refreshSessions();
      const list = $("#chat-list");
      if (list) list.scrollTop = list.scrollHeight;
    }, 40);
    composer.addTool(plusMenu.el, "left");
    composer.addTool(approvalMenu.el, "left");
    composer.addTool(status, "right");
    composer.addTool(stop, "right");
    composer.addTool(modelMenu.el, "right");
    return h(
      "div",
      { class: "chat-wrap" },
      h(
        "div",
        { class: "chat-topline" },
        h("button", {
          class: "chat-nav-btn",
          type: "button",
          title: "打开菜单",
          "aria-label": "打开菜单",
          onclick: openMobileSidebar
        }, "☰"),
        /* 磷光终端 / 北欧冷雾两套新版对话页，顶栏带一颗小球 */
        h("span", { class: "chat-orb chat-orb-amber", "data-orb-mini": "06", "aria-hidden": "true" }),
        h("span", { class: "chat-orb chat-orb-frost", "data-orb-mini": "07", "aria-hidden": "true" }),
        h(
          "button",
          {
            class: "session-picker-btn",
            title: "所有会话",
            onclick: () => openSessionPicker()
          },
          h("span", { class: "glyph" }, "☰"),
          h("span", { id: "current-session-name", class: "name" }, ((_b2 = currentSession() || state.chat.sessions.main) == null ? void 0 : _b2.title) || "主会话")
        ),
        h("span", { id: "current-session-tag", class: "task-tag hidden" }),
        h("span", { class: "spacer" }),
        h("span", { class: "chat-head-info" }, chatHeadInfo()),
        h("button", { class: "tab-add", title: "全局搜索", onclick: () => openGlobalSearch() }, "⌕"),
        h("button", { class: "tab-add", title: "开一个任务", onclick: () => openTaskDialog() }, "＋")
      ),
      h("div", { id: "thread-head", class: "thread-head hidden" }),
      h("div", {
        id: "chat-list",
        class: "chat-list",
        // 往上滑到顶自动取更早的消息，不用再点按钮
        onscroll: (event) => {
          const list = event.currentTarget;
          if (list.scrollTop > 24 || !state.chat.hasMore || state.chat.loadingOlder) return;
          state.chat.loadingOlder = true;
          loadOlderChat().catch((err) => toast(err.message, true)).finally(() => {
            state.chat.loadingOlder = false;
          });
        }
      }, chatNodes()),
      h("div", { id: "chat-flows", class: "chat-flows hidden" }),
      h("div", { id: "pending-actions", class: "pending-actions hidden" }),
      h("div", { id: "running-tasks", class: "running-tasks hidden" }),
      h(
        "div",
        {
          class: "chat-composer card",
          ondragover: (event) => event.preventDefault(),
          ondrop: (event) => {
            var _a3;
            event.preventDefault();
            for (const file of ((_a3 = event.dataTransfer) == null ? void 0 : _a3.files) || []) addChatFile(file);
          }
        },
        fileInput,
        slash.el,
        imagePreview,
        h("div", { id: "chat-reply-bar", class: "chat-reply-bar", hidden: true }),
        /* 输入区：共用组件，提示符 / 输入框 / 工具行都是同一套 */
        composer.root,
        h("div", { id: "goal-bar", class: "goal-bar hidden" }, "")
      )
    );
  },
  async connect() {
    const tab = state.connectTab || "devices";
    const tabs = h(
      "div",
      { class: "tabs" },
      [["devices", "设备"], ["channels", "渠道"]].map(([id, label]) => h("button", {
        class: tab === id ? "active" : "",
        onclick: () => {
          state.connectTab = id;
          render().then(() => {
            const box = document.getElementById("view");
            if (box) box.scrollTop = 0;
          });
        }
      }, label))
    );
    const body = tab === "channels" ? await views.channels() : await views.devices();
    return h("div", { class: "connect-view" }, tabs, body);
  },
  async channels() {
    const data = await api("/api/channels").catch(() => ({ channels: [], koishi: null }));
    const devices = await api("/api/devices").then((res) => res.devices || []).catch(() => []);
    const existing = data.channels || [];
    const catalog = [
      { id: "qq", name: "QQ 官方机器人", desc: "扫码创建，或填 AppID / Secret", scan: true },
      { id: "feishu", name: "飞书", desc: "扫码自动创建应用，或手填凭据", scan: true },
      { id: "wecom", name: "企业微信", desc: "自建应用：corpId / secret / agentId / token / aesKey" },
      { id: "telegram", name: "Telegram", desc: "BotFather 的 token，出站长轮询" },
      { id: "webhook", name: "通用 webhook", desc: "给 LangBot / n8n 等网关用，HMAC 签名" }
    ];
    let selected = state.channelPlatform || "qq";
    const listBox = h("div", { class: "channel-list" });
    const panelBox = h("div", { class: "channel-panel" });
    const setPanel = (...nodes) => panelBox.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
    const configOf = (id) => existing.find((item) => (item.platform || "") === id) || (id === "webhook" ? existing.find((item) => item.transport === "webhook") : null);
    const renderList = () => {
      listBox.replaceChildren(...catalog.map((item) => {
        const config = configOf(item.id);
        const status = item.planned ? "规划中" : config ? "已接入" : "未配置";
        return h(
          "button",
          {
            class: `channel-item${selected === item.id ? " active" : ""}`,
            onclick: () => {
              selected = item.id;
              state.channelPlatform = item.id;
              renderList();
              renderPanel();
            }
          },
          h(
            "div",
            { class: "channel-item-top" },
            h("span", { class: "channel-item-name" }, item.name),
            h("span", { class: `channel-item-status ${config && !item.planned ? "ok" : ""}` }, status)
          ),
          h("div", { class: "channel-item-desc" }, item.desc)
        );
      }));
    };
    const field = (label, input) => h("div", { class: "field" }, h("span", {}, label), input);
    const renderPanel = () => {
      var _a2, _b2, _c2;
      const item = catalog.find((entry) => entry.id === selected) || catalog[0];
      const config = configOf(item.id);
      const options = (config == null ? void 0 : config.options) || {};
      const head = h(
        "div",
        { class: "channel-panel-head" },
        h("div", {}, h("h3", {}, item.name), h("div", { class: "muted small" }, item.desc)),
        h("span", { class: "spacer" }),
        config ? h("button", {
          class: "ghost sm",
          onclick: async () => {
            try {
              await api(`/api/channels?name=${encodeURIComponent(config.name)}`, { method: "DELETE" });
              toast("已删除 " + config.name);
              render({ silent: true });
            } catch (err) {
              toast(err.message, true);
            }
          }
        }, "删除") : null
      );
      const inputs = {};
      const rows = [];
      if (item.id === "qq") {
        inputs.id = h("input", { value: options.id || "", placeholder: "AppID" });
        inputs.secret = h("input", { value: options.secret || "", placeholder: "AppSecret" });
        rows.push(field("AppID", inputs.id), field("AppSecret", inputs.secret));
      } else if (item.id === "feishu") {
        inputs.appId = h("input", { value: options.appId || "", placeholder: "App ID" });
        inputs.appSecret = h("input", { value: options.appSecret || "", placeholder: "App Secret" });
        rows.push(field("App ID", inputs.appId), field("App Secret", inputs.appSecret));
      } else if (item.id === "wecom") {
        inputs.corpId = h("input", { value: options.corpId || "", placeholder: "企业 ID" });
        inputs.agentId = h("input", { value: options.agentId || "", placeholder: "AgentId" });
        inputs.corpSecret = h("input", { value: options.corpSecret || "", placeholder: "Secret" });
        inputs.token = h("input", { value: options.token || "", placeholder: "回调 Token" });
        inputs.aesKey = h("input", { value: options.aesKey || "", placeholder: "EncodingAESKey" });
        rows.push(field("企业 ID", inputs.corpId), field("AgentId", inputs.agentId), field("Secret", inputs.corpSecret), field("Token", inputs.token), field("EncodingAESKey", inputs.aesKey));
      } else if (item.id === "telegram") {
        inputs.token = h("input", { value: options.token || "", placeholder: "Bot token" });
        rows.push(field("Bot token", inputs.token));
      } else if (item.id === "webhook") {
        inputs.name = h("input", { value: (config == null ? void 0 : config.name) || "langbot", placeholder: "渠道名" });
        inputs.secret = h("input", { value: "", placeholder: (config == null ? void 0 : config.hasSecret) ? "已保存，留空不修改" : "签名密钥" });
        inputs.allow = h("input", { value: ((config == null ? void 0 : config.allow) || []).join(","), placeholder: "允许的发送者 id，逗号分隔" });
        rows.push(field("渠道名", inputs.name), field("签名密钥", inputs.secret), field("允许的发送者", inputs.allow));
      }
      const device = menuSelect({
        value: (config == null ? void 0 : config.deviceId) || "",
        options: [{ value: "", label: "跟随大脑（默认）" }, ...devices.map((d) => ({ value: d.id, label: `${deviceLabel(d, devices)}${d.self ? "（本机）" : ""}` }))]
      });
      const primaryEl = switchInput({ checked: (config == null ? void 0 : config.primary) === true });
      const targetEl = h("input", {
        value: (config == null ? void 0 : config.target) || "",
        placeholder: "群号/频道 ID；webhook 可填主动推送 URL"
      });
      rows.push(field("设为主要渠道", primaryEl), field("推送目标", targetEl));
      const save = async () => {
        try {
          const name = item.id === "webhook" ? inputs.name.value.trim() || "langbot" : item.id;
          const body = {
            name,
            transport: item.id === "webhook" ? "webhook" : "koishi",
            platform: item.id,
            deviceId: device.value,
            enabled: true,
            primary: primaryEl.checked,
            target: targetEl.value.trim()
          };
          if (item.id === "webhook") {
            const secret = inputs.secret.value.trim() || ((config == null ? void 0 : config.hasSecret) ? void 0 : "");
            if (!secret && !(config == null ? void 0 : config.hasSecret)) throw new Error("webhook 需要签名密钥");
            body.secret = secret;
            body.allow = inputs.allow.value.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean);
          } else if (item.id === "qq") {
            body.options = { id: inputs.id.value.trim(), secret: inputs.secret.value.trim(), type: "private", protocol: "websocket" };
          } else if (item.id === "feishu") {
            body.options = { appId: inputs.appId.value.trim(), appSecret: inputs.appSecret.value.trim(), protocol: "ws" };
          } else if (item.id === "wecom") {
            body.options = { corpId: inputs.corpId.value.trim(), agentId: inputs.agentId.value.trim(), corpSecret: inputs.corpSecret.value.trim(), token: inputs.token.value.trim(), aesKey: inputs.aesKey.value.trim() };
          } else if (item.id === "telegram") {
            body.options = { token: inputs.token.value.trim() };
          }
          await api("/api/channels", { method: "PUT", body });
          toast("已保存 " + name);
          render({ silent: true });
        } catch (err) {
          toast(err.message, true);
        }
      };
      const hint = item.scan ? null : h(
        "div",
        { class: "hint-box" },
        item.id === "wecom" ? "企业微信自建应用：后台创建应用 → 接收消息里设置 Token / EncodingAESKey → 回调地址指向本机对外地址。" : item.id === "telegram" ? "找 @BotFather 新建 bot 拿 token，不需要公网。" : "对方网关把消息签名后 POST 到 /api/channels/<name>/inbound。"
      );
      if (item.scan) {
        const manual = h(
          "details",
          { class: "channel-manual" },
          h("summary", {}, "手动填写凭据（已有机器人/应用时用）"),
          ...rows,
          field("绑定设备（IM 只由它连接）", device.el),
          h("div", { class: "row" }, h("button", { class: "ghost", onclick: save }, "保存"))
        );
        if (config) {
          const online = Number(((_a2 = data.koishi) == null ? void 0 : _a2.online) || 0) > 0;
          const statusBox = h(
            "div",
            { class: "channel-status" },
            h(
              "div",
              { class: "row" },
              h("span", { class: `dot ${online ? "ok" : "off"}` }),
              h("strong", {}, online ? "已连接" : ((_b2 = data.koishi) == null ? void 0 : _b2.started) ? "连接中…" : "未启动"),
              h("span", { class: "spacer" }),
              h("span", { class: "muted small" }, config.description || "已保存凭据")
            ),
            ((_c2 = data.koishi) == null ? void 0 : _c2.lastError) ? h("div", { class: "muted small", style: "color:var(--red)" }, data.koishi.lastError) : null
          );
          const rescan = h("button", {
            class: "ghost",
            onclick: () => {
              const scanBox2 = h("div", { class: "channel-scan" });
              setPanel(head, scanBox2, manual, hint);
              beginChannelScan(item.id, scanBox2);
            }
          }, "重新扫码（更换机器人）");
          setPanel(head, statusBox, manual, h("div", { class: "row" }, rescan), hint);
          return;
        }
        const scanBox = h("div", { class: "channel-scan" });
        const prep = h(
          "div",
          { class: "hint-box" },
          item.id === "qq" ? "扫码前准备：用有机器人管理权限的 QQ 扫码；确认后会自动拿到 AppID / Secret 并接入。" : "扫码前准备：用飞书管理员账号扫码；确认后会自动创建应用并拿到 App ID / Secret。"
        );
        const refreshQr = h(
          "div",
          { class: "row" },
          h("button", {
            class: "ghost sm",
            onclick: () => {
              scanBox.replaceChildren();
              beginChannelScan(item.id, scanBox);
            }
          }, "刷新二维码")
        );
        setPanel(head, prep, scanBox, refreshQr, manual, hint);
        setTimeout(() => beginChannelScan(item.id, scanBox), 50);
        return;
      }
      setPanel(
        head,
        ...rows,
        field("绑定设备（IM 只由它连接）", device.el),
        h("div", { class: "row" }, h("button", { class: "primary", onclick: save }, "保存并启用")),
        hint
      );
    };
    renderList();
    renderPanel();
    return h("div", { class: "channels-layout" }, listBox, panelBox);
  },
  async tasks() {
    await refreshTasks();
    const queue = await api("/api/queue").then((data) => data.items || []).catch(() => []);
    return h(
      "div",
      {},
      h(
        "div",
        { class: "toolbar" },
        h("span", { class: "muted small" }, `共 ${state.tasks.length} 条执行记录`),
        h("span", { class: "spacer" }),
        h("button", { class: "ghost sm", onclick: () => render() }, "刷新")
      ),
      queue.length ? h(
        "div",
        { class: "card" },
        h("div", { class: "section-title", style: "margin-top:0" }, h("h3", {}, `等待设备上线（${queue.length}）`)),
        h("div", { style: "display:grid;gap:8px" }, ...queue.map((item) => h(
          "div",
          { class: "row", style: "gap:10px" },
          h("span", { class: "chip" }, "排队中"),
          h("span", {}, item.title || item.path),
          h("span", { class: "muted small" }, item.targetName || item.target),
          h("span", { class: "spacer" }),
          h("span", { class: "muted small" }, fmtTime(item.createdAt)),
          h("button", {
            class: "sm ghost",
            onclick: async () => {
              await api(`/api/queue/${item.id}`, { method: "DELETE" });
              toast("已取消排队");
              render({ silent: true });
            }
          }, "取消")
        ))),
        h("div", { class: "hint-box" }, "目标设备重新上线后会自动下发；下发失败的会留在这里等下次。")
      ) : null,
      state.tasks.length ? h("div", { class: "card pad-none" }, taskTable(state.tasks)) : h("div", { class: "card empty" }, h("span", { class: "big" }, "◈"), "还没有执行记录。对话里调用过的任务会出现在这里。")
    );
  },
  async devices() {
    var _a2, _b2, _c2, _d2, _e2, _f2, _g2, _h2, _i2, _j2, _k2, _l2;
    await refreshDevices();
    const isServer = ((_a2 = state.bootstrap) == null ? void 0 : _a2.mode) === "server";
    const self = (_b2 = state.bootstrap) == null ? void 0 : _b2.device;
    const roleEntry = (device) => (state.deviceRoles.roles || []).find((item) => item.id === device.id);
    let pendingRole = "full";
    const deviceCard = (device) => h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "row", style: "gap:8px;flex-wrap:wrap" },
        h("span", { class: `dot ${device.self ? "self" : device.online ? "on" : "off"}` }),
        h("strong", {}, device.name),
        device.self ? h("span", { class: "chip" }, "本机") : null,
        device.role === "server" ? h("span", { class: "chip" }, "主机") : null,
        roleEntry(device) ? h("span", { class: "chip" }, `权限 · ${roleEntry(device).roleLabel}`) : null,
        h("span", { class: `chip ${device.online ? "done" : "bad"}` }, device.self ? "在线" : device.online ? "在线" : "离线")
      ),
      h(
        "div",
        { class: "muted small", style: "margin-top:8px;display:grid;gap:3px" },
        h("span", {}, platformLabel(device.platform)),
        h("span", { class: "mono" }, device.endpoint || "地址未知"),
        device.self ? null : h("span", {}, `最后同步 ${fmtTime(device.lastSeen)}`),
        device.lastError ? h("span", { style: "color:var(--red)" }, truncate(device.lastError, 48)) : null
      ),
      device.self || device.role === "server" ? h(
        "div",
        { class: "row", style: "margin-top:12px" },
        h("button", { class: "sm", onclick: () => editDevice(device) }, "重命名"),
        isServer ? h("button", { class: "sm ghost", onclick: () => openRoleForm(device) }, "权限角色") : null
      ) : h(
        "div",
        { class: "row", style: "margin-top:12px" },
        h("button", { class: "sm", onclick: () => editDevice(device) }, "重命名"),
        h("button", { class: "sm ghost", onclick: () => openRoleForm(device) }, "权限角色"),
        h("button", {
          class: "sm danger",
          onclick: async () => {
            const ok = await confirmDialog({
              title: "移除设备",
              message: `要从这个 Harness 里移除「${device.name}」吗？`,
              detail: "它需要重新输入地址和加入密码才能接入。",
              confirmText: "移除",
              danger: true
            });
            if (!ok) return;
            try {
              await api(`/api/devices/${device.id}`, { method: "DELETE" });
              toast("已移除");
              await refreshDevices();
              render();
            } catch (err) {
              toast(err.message, true);
            }
          }
        }, "移除")
      )
    );
    if (isServer) {
      return h(
        "div",
        {},
        h(
          "div",
          { class: "section-title" },
          h("h2", {}, "运行方式"),
          h("span", { class: "spacer" }),
          h("button", { class: "ghost sm", onclick: openModeHelp }, "模式说明"),
          h("span", { class: "chip done", title: "原服务器模式" }, "主机")
        ),
        h(
          "div",
          { class: "card", style: "display:grid;gap:10px" },
          h(
            "div",
            { class: "row", style: "gap:8px;flex-wrap:wrap" },
            h("span", { class: "dot on" }),
            h("strong", {}, "其他设备连接这台电脑"),
            h("span", { class: "spacer" }),
            h("button", {
              class: "ghost sm",
              onclick: () => {
                var _a3;
                return copy(((_a3 = state.bootstrap) == null ? void 0 : _a3.endpoint) || "").then((ok) => toast(ok ? "地址已复制" : "复制失败", !ok));
              }
            }, "复制地址")
          ),
          h("div", { class: "muted small" }, "共用同一个助理。"),
          h("div", { class: "mono small" }, ((_c2 = state.bootstrap) == null ? void 0 : _c2.endpoint) || ""),
          h(
            "div",
            { class: "row", style: "gap:8px;flex-wrap:wrap" },
            h("button", { class: "sm ghost", onclick: openJoinPassword }, "设置加入密码"),
            h("button", {
              class: "sm ghost",
              onclick: () => {
                var _a3;
                return window.open((((_a3 = state.bootstrap) == null ? void 0 : _a3.endpoint) || "").replace(/\/+$/, ""), "_blank");
              }
            }, "打开网页版")
          )
        ),
        h(
          "div",
          { class: "muted small", style: "margin:0 0 10px" },
          "添加设备：在另一台设备上打开 NutBot，选择「连接主机」，填上面的地址和密码。"
        ),
        h("div", { class: "section-title" }, h("h2", {}, `设备列表（${state.devices.length}）`)),
        state.devices.length ? h("div", { class: "grid cards" }, ...state.devices.map(deviceCard)) : h("div", { class: "card empty" }, "还没有设备接入"),
        h("div", { class: "section-title" }, h("h2", {}, "浏览器访问")),
        mobileCard(),
        h(
          "details",
          { class: "harness-advanced", style: "margin-top:16px" },
          h("summary", {}, "高级：切换为单机"),
          h(
            "div",
            { class: "card", style: "display:grid;gap:10px;margin-top:10px" },
            h(
              "div",
              { class: "muted small" },
              "切换后本机不再作为主机，现有设备会断开；重启后生效。"
            ),
            h("button", {
              class: "sm danger",
              onclick: async () => {
                const ok = await confirmDialog({
                  title: "切换为单机",
                  message: "这台电脑将不再作为主机。",
                  detail: "现有设备会断开，需要重新用地址和密码接入。切换后重启生效。",
                  confirmText: "切换",
                  danger: true
                });
                if (!ok) return;
                try {
                  await api("/api/server/detach", { method: "POST", body: {} });
                  toast("已切换为单机，重启后生效");
                } catch (err) {
                  toast(err.message, true);
                }
              }
            }, "切换为单机")
          )
        )
      );
    }
    return h(
      "div",
      {},
      h(
        "div",
        { class: "section-title" },
        h("h2", {}, "运行方式"),
        h("span", { class: "spacer" }),
        h("span", { class: "chip" }, modeLabel((_d2 = state.bootstrap) == null ? void 0 : _d2.mode))
      ),
      h("div", { class: "hint-box", style: "margin:0 0 12px" }, ((_e2 = state.bootstrap) == null ? void 0 : _e2.mode) === "client" ? "已连接到主机，共用同一个助理。" : "各设备各自保存，仅在同一网络内互相同步。"),
      h(
        "div",
        { class: "toolbar" },
        h("button", { class: "primary", onclick: openJoinPassword }, "设置加入密码"),
        h("span", { class: "muted small" }, "设置后，其他设备输入地址 + 密码即可加入；没设置时其他设备不能加入。")
      ),
      h(
        "div",
        { class: "card", style: "margin-bottom:14px" },
        h(
          "div",
          { class: "row", style: "justify-content:space-between;align-items:flex-start" },
          h(
            "div",
            {},
            h("strong", {}, "共享密钥"),
            h(
              "div",
              { class: "muted small", style: "margin-top:4px" },
              `epoch ${((_g2 = (_f2 = state.bootstrap) == null ? void 0 : _f2.harness) == null ? void 0 : _g2.keyEpoch) || 1} · 移除设备后更换`
            ),
            h("div", { class: "muted small" }, "设备密钥（中继加密用的那一对）可以单独轮换，不用其它设备重新配对。")
          ),
          h("button", {
            class: "sm ghost",
            onclick: async () => {
              const ok = await confirmDialog({
                title: "轮换设备密钥",
                message: "这台设备会生成新的中继加密密钥对，并把公钥写入名册。",
                detail: "其它设备随同步自动更新公钥；旧私钥保留有限份用于解历史消息。",
                confirmText: "轮换"
              });
              if (!ok) return;
              try {
                const result = await api("/api/security/rotate-device-key", { method: "POST", body: {} });
                toast(`设备密钥已轮换${result.delivered ? `；已通知 ${result.delivered} 台` : ""}`);
                await refreshDevices();
                render({ silent: true });
              } catch (err) {
                toast(err.message, true);
              }
            }
          }, "轮换设备密钥"),
          h("button", {
            class: "sm danger",
            onclick: async () => {
              var _a3, _b3;
              if (((_a3 = state.bootstrap) == null ? void 0 : _a3.mode) === "client") return toast("请在主机上更换", true);
              const ok = await confirmDialog({
                title: "更换密钥",
                message: "所有设备会换用新密钥。",
                detail: "旧密钥立即失效；老设备可能需要重新加入。",
                confirmText: "更换",
                danger: true
              });
              if (!ok) return;
              try {
                const result = await api("/api/security/rotate", { method: "POST", body: {} });
                toast(`已更换；在线 ${((_b3 = result.delivered) == null ? void 0 : _b3.length) || 0} 台`);
                await refreshDevices();
                render();
              } catch (err) {
                toast(err.message, true);
              }
            }
          }, "更换")
        )
      ),
      h(
        "div",
        { class: "card", style: "margin-bottom:14px" },
        h(
          "div",
          { class: "row", style: "justify-content:space-between;align-items:flex-start" },
          h(
            "div",
            {},
            h("strong", {}, "加入密码"),
            h(
              "div",
              { class: "muted small", style: "margin-top:4px" },
              ((_i2 = (_h2 = state.bootstrap) == null ? void 0 : _h2.harness) == null ? void 0 : _i2.joinEnabled) ? "已设置。新设备加入时需要输入。" : "未设置。其他设备暂时不能加入；设置密码后可用地址 + 密码接入。"
            )
          ),
          h("button", {
            class: "sm",
            onclick: openJoinPassword
          }, ((_k2 = (_j2 = state.bootstrap) == null ? void 0 : _j2.harness) == null ? void 0 : _k2.joinEnabled) ? "修改密码" : "设置密码")
        )
      ),
      ((_l2 = state.bootstrap) == null ? void 0 : _l2.mode) === "client" ? h(
        "div",
        { class: "card", style: "margin-bottom:14px" },
        h(
          "div",
          { class: "row", style: "justify-content:space-between;align-items:flex-start;gap:12px" },
          h(
            "div",
            {},
            h("strong", {}, "切换为单机"),
            h(
              "div",
              { class: "muted small", style: "margin-top:4px" },
              "保留本机数据，不再连接主机。"
            )
          ),
          h("button", { class: "sm", onclick: openDetachDialog }, "切换")
        )
      ) : null,
      h("div", { class: "section-title" }, h("h2", {}, `设备列表（${state.devices.length}）`)),
      state.devices.length ? h("div", { class: "grid cards" }, ...state.devices.map(deviceCard)) : h("div", { class: "card empty" }, "还没有设备接入"),
      h("div", { class: "section-title" }, h("h2", {}, "浏览器访问")),
      mobileCard()
    );
  },
  async memory() {
    var _a2, _b2, _c2, _d2, _e2, _f2;
    startMemoryPolling();
    const query = new URLSearchParams({ limit: "100" });
    if (state.memoryQuery) query.set("q", state.memoryQuery);
    const [data, profileData, harnessData, todayData, episodesData] = await Promise.all([
      api(`/api/memory?${query}`),
      api("/api/memory?prefix=profile%2F&limit=50"),
      api("/api/harness"),
      api("/api/memory/today").catch(() => ({ day: "", items: [] })),
      api("/api/memory/episodes?limit=10").catch(() => ({ episodes: [] }))
    ]);
    state.memoryToday = { day: todayData.day || "", items: todayData.items || [], episodes: episodesData.episodes || [] };
    const userName = ((_a2 = harnessData.identity) == null ? void 0 : _a2.userName) || "";
    const search = debounce(() => render({ silent: true }), 260);
    const knownProfile = Object.fromEntries(
      (profileData.items || []).map((item) => [String(item.key || "").replace(/^profile\//, ""), item.value]).filter(([key]) => PROFILE_FIELDS[key])
    );
    const rulesValue = ((_b2 = (profileData.items || []).find((item) => item.key === "profile/rules")) == null ? void 0 : _b2.value) || "";
    const rulesBox = h("textarea", { rows: "4", placeholder: "比如：\n- 回答先给结论，别铺垫\n- 不要主动给我排日程，除非我说\n- 涉及删文件必须先问我" });
    rulesBox.value = typeof rulesValue === "string" ? rulesValue : "";
    const saveRules = async (button) => {
      button.disabled = true;
      try {
        await api("/api/memory", { method: "POST", body: { key: "profile/rules", value: rulesBox.value.trim(), tags: ["rules"] } });
        toast("记住了，以后都按这个来");
      } catch (err) {
        toast(err.message, true);
      } finally {
        button.disabled = false;
      }
    };
    const profile = ((_c2 = harnessData.harness) == null ? void 0 : _c2.profile) || {};
    const persona = ((_d2 = harnessData.harness) == null ? void 0 : _d2.persona) || {};
    const assistantName = h("input", { value: profile.name || persona.name || "坚果", placeholder: "助理的名字" });
    const assistantWarmth = h(
      "select",
      {},
      [["warm", "温和（像熟人）"], ["neutral", "自然礼貌"], ["professional", "专业克制"]].map(([value, label]) => h("option", { value, selected: (persona.warmth || "warm") === value }, label))
    );
    const assistantTone = h("textarea", { rows: "2", placeholder: "说话语气，例如：简洁、直接，先说结论" });
    assistantTone.value = persona.tone || "";
    const assistantBoundaries = h("textarea", { rows: "2", placeholder: "相处偏好，例如：别用敬语、少说客套话" });
    assistantBoundaries.value = persona.boundaries || "";
    const assistantPrompt = h("textarea", { rows: "3", placeholder: "只影响说话方式，例如：多叫我名字、偶尔开个玩笑、别总说“好的”" });
    assistantPrompt.value = persona.systemPrompt || "";
    const saveIdentity = async (button) => {
      button.disabled = true;
      try {
        await api("/api/harness", {
          method: "PUT",
          body: {
            name: assistantName.value.trim() || "坚果",
            persona: {
              name: assistantName.value.trim() || "坚果",
              warmth: assistantWarmth.value,
              tone: assistantTone.value.trim(),
              boundaries: assistantBoundaries.value.trim(),
              systemPrompt: assistantPrompt.value.trim()
            }
          }
        });
        state.bootstrap = await apiPublic("/api/bootstrap");
        renderChrome();
        toast("助理身份已保存，所有设备同步");
      } catch (err) {
        toast(err.message, true);
      } finally {
        button.disabled = false;
      }
    };
    const missingCount = (userName ? 0 : 1) + Object.keys(PROFILE_FIELDS).filter((key) => !knownProfile[key]).length;
    const selfId = ((_f2 = (_e2 = state.bootstrap) == null ? void 0 : _e2.device) == null ? void 0 : _f2.id) || "";
    const visibleItems = data.items.filter((item) => state.memoryQuery || /^(profile|fact|journal)\//.test(item.key));
    const memoryLabel = (key) => key.startsWith("profile/") ? "关于你" : key.startsWith("fact/") ? "事实" : key.startsWith("journal/") ? "记录" : "记忆";
    const sourceLabel = (item) => item.value && item.value.source === "manual" ? "手动添加" : item.deviceId === selfId ? "本机对话" : "对话";
    const sourceIdOf = (value) => value && typeof value === "object" ? String(value.sourceMessageId || value.source || "") : "";
    const jumpToSource = async (value) => {
      const sourceId = sourceIdOf(value);
      if (!sourceId || sourceId === "manual") return;
      let target = null;
      for (const message of state.chat.messages || []) {
        if (message.runId === sourceId || message.id === sourceId) {
          target = message;
          break;
        }
      }
      if (!target && sourceId.startsWith("memory/")) {
        const episode = (state.memoryToday.episodes || []).find((item) => item.key === sourceId || item.id === sourceId);
        if (episode) {
          toast(`事件摘要：${String(episode.text || "").slice(0, 80)}`);
          return;
        }
      }
      if (!target) {
        state.chat.sessionId = "main";
        state.chat.loaded = false;
        navigate("assistant");
        await refreshChat("main").catch(() => {
        });
        target = (state.chat.messages || []).find((message) => message.runId === sourceId || message.id === sourceId);
      } else {
        state.chat.sessionId = target.sessionId || "main";
        state.chat.loaded = false;
        navigate("assistant");
      }
      if (!target) {
        toast("原消息已经不在了（可能被清空或归档）");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
      const bubble = document.querySelector(`[data-key="run:${target.runId}"], [data-key="msg:${target.id}"]`);
      bubble == null ? void 0 : bubble.scrollIntoView({ behavior: "smooth", block: "center" });
      bubble == null ? void 0 : bubble.classList.add("highlight");
      setTimeout(() => bubble == null ? void 0 : bubble.classList.remove("highlight"), 1600);
    };
    const editItem = (item) => {
      const text = h("textarea", { rows: "4" });
      text.value = memoryEntryText(item.value);
      const save = async (button) => {
        button.disabled = true;
        try {
          await api("/api/memory", { method: "POST", body: { key: item.key, value: text.value.trim(), tags: ["manual-edit"] } });
          closeModal();
          toast("记忆已更新");
          render({ silent: true });
        } catch (err) {
          toast(err.message, true);
          button.disabled = false;
        }
      };
      openModal(h(
        "div",
        { class: "modal-shell" },
        h("div", { class: "modal-head" }, h("h3", {}, "编辑记忆"), h("span", { class: "muted small mono" }, item.key)),
        h("div", { class: "modal-body" }, h("div", { class: "field" }, h("span", {}, "内容"), text)),
        h(
          "div",
          { class: "modal-foot" },
          h("button", { class: "ghost", onclick: closeModal }, "取消"),
          h("button", { class: "primary", onclick: (event) => save(event.currentTarget) }, "保存")
        )
      ));
      text.focus();
    };
    const memoryTab = state.memoryTab || "you";
    const onlyMem = (name, value) => memoryTab === name ? value : null;
    const memoryTabs = h(
      "div",
      { class: "tabs" },
      [["you", "关于你"], ["assistant", "助理"], ["rules", "规矩"], ["facts", "事实与记录"]].map(([id, label]) => h("button", {
        class: memoryTab === id ? "active" : "",
        onclick: () => {
          state.memoryTab = id;
          render({ silent: true }).then(() => {
            const box = document.getElementById("view");
            if (box) box.scrollTop = 0;
          });
        }
      }, label))
    );
    return h(
      "div",
      {},
      memoryTabs,
      onlyMem("you", (() => {
        const today = state.memoryToday || { day: "", items: [], episodes: [] };
        const todayCard = h(
          "div",
          { class: "card memory-today", style: "display:grid;gap:10px" },
          h(
            "div",
            { class: "row", style: "gap:8px;align-items:center" },
            h(
              "div",
              { style: "flex:1;min-width:0" },
              h("div", { style: "font-weight:650" }, "今天记住了什么"),
              h("div", { class: "muted small", style: "margin-top:2px" }, `${today.day || "今天"} · ${today.items.length} 条新记忆`)
            ),
            today.items.length ? h("button", {
              class: "sm ghost",
              onclick: async (event) => {
                const button = event.currentTarget;
                button.disabled = true;
                try {
                  const result = await api("/api/memory/undo", { method: "POST", body: { day: today.day } });
                  toast(result.message || "已撤销");
                  render({ silent: true });
                } catch (err) {
                  toast(err.message, true);
                  button.disabled = false;
                }
              }
            }, "撤销今天记住的") : null,
            h("button", {
              class: "sm ghost",
              onclick: async (event) => {
                event.currentTarget.disabled = true;
                try {
                  const result = await api("/api/memory/restore", { method: "POST", body: { day: today.day } });
                  toast(result.message || "已恢复");
                  render({ silent: true });
                } catch (err) {
                  toast(err.message, true);
                }
              }
            }, "恢复撤销")
          ),
          today.items.length ? h("div", { class: "memory-today-list" }, ...today.items.slice(0, 8).map((item) => h(
            "div",
            { class: "memory-today-item" },
            h("span", { class: "memory-today-text" }, item.text),
            item.sourceMessageId ? h("button", { class: "ghost sm", title: "回到原对话", onclick: () => void jumpToSource({ sourceMessageId: item.sourceMessageId }) }, "原话") : null
          ))) : h("div", { class: "muted small" }, "今天还没有新记住的事。你说一句「记住…」或聊到关于你的事，会出现在这里。")
        );
        const episodesCard = today.episodes.length ? h(
          "div",
          { class: "card memory-episodes", style: "display:grid;gap:8px" },
          h("div", { style: "font-weight:650" }, "事件摘要"),
          ...today.episodes.slice(0, 6).map((episode) => h(
            "div",
            { class: "memory-episode-item" },
            h("span", { class: "muted small mono" }, episode.day || ""),
            h("span", { class: "memory-episode-text" }, episode.text)
          ))
        ) : null;
        return h("div", { style: "display:grid;gap:12px" }, todayCard, episodesCard);
      })()),
      onlyMem("assistant", [
        h(
          "div",
          { class: "section-title" },
          h("h2", {}, "关于助理"),
          h("span", { class: "spacer" }),
          h("span", { class: "muted small" }, "名字、语气和偏好都随记忆同步到所有设备")
        ),
        h(
          "div",
          { class: "card identity-card" },
          h(
            "div",
            { class: "identity-grid" },
            h("div", { class: "field" }, h("span", {}, "助理名字"), assistantName),
            h("div", { class: "field" }, h("span", {}, "交流温度"), assistantWarmth),
            h("div", { class: "field" }, h("span", {}, "说话语气"), assistantTone),
            h("div", { class: "field" }, h("span", {}, "相处偏好"), assistantBoundaries),
            h("div", { class: "field field-wide" }, h("span", {}, "补充设定（只影响说话方式）"), assistantPrompt)
          ),
          h(
            "div",
            { class: "muted small", style: "margin-top:10px" },
            "这些设置只改变助理怎么说话；工具、审批、安全和记忆规则固定不变，不会被这里的文字覆盖。"
          ),
          h(
            "div",
            { class: "row", style: "justify-content:flex-end;margin-top:12px" },
            h("button", { class: "primary", onclick: (event) => saveIdentity(event.currentTarget) }, "保存身份")
          )
        )
      ]),
      onlyMem("you", [
        h(
          "div",
          { class: "section-title" },
          h("h2", {}, "关于你"),
          h("span", { class: "spacer" }),
          h("span", { class: "muted small" }, missingCount ? `还差 ${missingCount} 项` : "已经比较了解你")
        ),
        h(
          "div",
          { class: "card" },
          h(
            "div",
            { class: "profile-grid" },
            h(
              "div",
              { class: `profile-item${userName ? " known" : ""}` },
              h("div", { class: "profile-label" }, "称呼"),
              h("div", { class: "profile-value" }, userName || "还不知道"),
              h("button", { class: "ghost sm", onclick: () => openNameForm(userName) }, userName ? "修改" : "补充")
            ),
            Object.entries(PROFILE_FIELDS).map(([key, label]) => {
              const value = knownProfile[key];
              return h(
                "div",
                { class: `profile-item${value ? " known" : ""}` },
                h("div", { class: "profile-label" }, label),
                h("div", { class: "profile-value" }, value ? truncate(stringify(value), 70) : "还不知道"),
                h("button", { class: "ghost sm", onclick: () => openMemoryForm(`profile/${key}`, value ? stringify(value) : "") }, value ? "修改" : "补充")
              );
            })
          ),
          h("div", { class: "hint-box", style: "margin-top:14px" }, "会在对话中自动更新：你说过的偏好、工作、城市等会被提取到这里；也可以点「补充」手动填。")
        )
      ]),
      onlyMem("rules", [
        h("div", { class: "section-title" }, h("h2", {}, "它要记住的规矩")),
        h(
          "div",
          { class: "card memory-rules" },
          h("div", { class: "muted small" }, "这些要求会一直生效，每轮对话都会带上；和「关于你」的资料是两回事。"),
          rulesBox,
          h("div", { class: "row" }, h("button", { class: "primary", onclick: (event) => saveRules(event.currentTarget) }, "保存"))
        )
      ]),
      onlyMem("facts", [
        h("div", { class: "section-title" }, h("h2", {}, "记忆与事实")),
        h(
          "div",
          { class: "card memory-remember" },
          h(
            "div",
            { class: "memory-remember-head" },
            h("strong", {}, "直接告诉它"),
            h("span", { class: "muted small" }, "比如：我喜欢简洁的回答 / 我住在上海")
          ),
          h(
            "div",
            { class: "row" },
            h("input", {
              id: "memory-remember-input",
              placeholder: "说一句想让它记住的话…",
              onkeydown: (event) => {
                if (event.key === "Enter") event.currentTarget.nextSibling.click();
              }
            }),
            h("button", {
              class: "primary",
              onclick: async (event) => {
                const input = document.getElementById("memory-remember-input");
                const text = String((input == null ? void 0 : input.value) || "").trim();
                if (!text) return;
                const button = event.currentTarget;
                button.disabled = true;
                try {
                  await api("/api/memory/remember", { method: "POST", body: { text } });
                  input.value = "";
                  toast("记住了");
                  render({ silent: true });
                } catch (err) {
                  toast(err.message, true);
                } finally {
                  button.disabled = false;
                }
              }
            }, "记住")
          )
        ),
        h(
          "div",
          { class: "toolbar" },
          h("input", { id: "memory-search", placeholder: "搜索记忆…", value: state.memoryQuery, oninput: (event) => {
            state.memoryQuery = event.target.value;
            search();
          } }),
          h("button", { class: "ghost", onclick: async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            try {
              const result = await api("/api/memory/tidy", { method: "POST" });
              const report = result.report || {};
              toast(report.archived ? `已归档 ${report.archived} 条重复/过期记忆` : "记忆已经是整洁的");
              render({ silent: true });
            } catch (err) {
              toast(err.message, true);
            } finally {
              button.disabled = false;
            }
          } }, "整理记忆")
        ),
        h(
          "div",
          { class: "card pad-none" },
          visibleItems.length ? h(
            "div",
            { class: "table-wrap" },
            h(
              "table",
              {},
              h("thead", {}, h("tr", {}, h("th", {}, "类型"), h("th", {}, "内容"), h("th", {}, "来源"), h("th", {}, "更新"), h("th", {}, ""))),
              h(
                "tbody",
                {},
                visibleItems.map(
                  (item) => h(
                    "tr",
                    {},
                    h("td", { class: "nowrap", title: item.key }, memoryLabel(item.key)),
                    h("td", {}, truncate(item.type === "list" ? (item.items || []).map((entry) => entry.text).join(" | ") : memoryEntryText(item.value), 90)),
                    h(
                      "td",
                      { class: "muted small" },
                      sourceLabel(item),
                      sourceIdOf(item.value) && sourceIdOf(item.value) !== "manual" ? h("button", { class: "link-btn", title: "回到原对话", onclick: () => void jumpToSource(item.value) }, "原话") : null
                    ),
                    h("td", { class: "muted small" }, fmtTime(item.updatedAt)),
                    h(
                      "td",
                      {},
                      item.type === "list" ? null : h("button", {
                        class: "sm ghost",
                        onclick: () => editItem(item)
                      }, "编辑"),
                      h("button", {
                        class: "sm danger",
                        onclick: async () => {
                          const ok = await confirmDialog({
                            title: "忘记这条记忆",
                            message: "删掉这条记忆？",
                            detail: "所有设备都会同步删除。",
                            confirmText: "删除",
                            danger: true
                          });
                          if (!ok) return;
                          await api(`/api/memory?key=${encodeURIComponent(item.key)}`, { method: "DELETE" });
                          render({ silent: true });
                        }
                      }, "删除")
                    )
                  )
                )
              )
            )
          ) : h("div", { class: "empty" }, h("span", { class: "big" }, "◍"), state.memoryQuery ? "没有匹配的记忆" : "还没有记忆。让助手记住点什么，它会在所有设备上生效。")
        ),
        h("p", { class: "muted small", style: "margin-top:12px" }, `所有设备同步 · 记忆事实 ${visibleItems.length} 条 · 内部状态 ${data.stats.keys} 个 · 约 ${formatBytes(data.stats.approxBytes)}`)
      ])
    );
  },
  async models() {
    const [data, catalog, team, quick, requests] = await Promise.all([
      api("/api/models"),
      api(`/api/models/catalog?q=${encodeURIComponent(state.modelQuery || "")}`),
      api("/api/team").catch(() => ({ employees: [], presets: [], tools: [] })),
      api("/api/models/quick").catch(() => ({ default: null, options: [] })),
      api("/api/models/requests").catch(() => ({ models: {}, active: [], scope: "local" }))
    ]);
    state.team = { ...team, loaded: true };
    state.chat.quickModels = quick;
    state.modelRequests = requests;
    await refreshRoundtable().catch(() => {
    });
    startModelRequestsPolling();
    if (!["providers", "employees", "roundtable"].includes(state.modelTab)) state.modelTab = "providers";
    const tabs = UI.tabs([
      { id: "providers", label: "模型" },
      { id: "employees", label: "员工", badge: state.team.employees.length },
      { id: "roundtable", label: "决策圆桌" }
    ], state.modelTab, (id) => {
      state.modelTab = id;
      render({ silent: true });
    });
    return h(
      "div",
      {},
      tabs,
      state.modelTab === "employees" ? teamView() : state.modelTab === "roundtable" ? h("div", {}, roundtableView(), decisionHistoryView()) : modelsProvidersView(data, catalog)
    );
  },
  async flows() {
    state.flows.loadingView = true;
    try {
      await refreshFlows();
      return flowView();
    } finally {
      state.flows.loadingView = false;
    }
  },
  async automation() {
    var _a2, _b2, _c2, _d2, _e2, _f2, _g2, _h2;
    const [schedules, mcp, briefData, config] = await Promise.all([
      api("/api/schedules"),
      api("/api/mcp"),
      api("/api/briefs").catch(() => ({ briefs: null, schedules: [] })),
      api("/api/config").catch(() => ({ eventRules: [] }))
    ]);
    const tab = state.automationTab || "schedules";
    const tabs = h(
      "div",
      { class: "tabs" },
      [["schedules", "定时任务"], ["events", "事件触发"], ["skills", "技能"], ["mcp", "MCP"]].map(
        ([id, label]) => h("button", { class: tab === id ? "active" : "", onclick: () => {
          state.automationTab = id;
          render();
        } }, label)
      )
    );
    if (tab === "schedules") {
      const briefs = briefData.briefs || { enabled: true, morning: { enabled: true, time: "08:30" }, daily: { enabled: true, time: "21:00" }, weekly: { enabled: true, weekday: 0, time: "18:00" } };
      const timeInput = (value) => h("input", { type: "time", value: value || "09:00", style: "width:120px" });
      const morningOn = switchInput({ checked: ((_a2 = briefs.morning) == null ? void 0 : _a2.enabled) !== false });
      const dailyOn = switchInput({ checked: ((_b2 = briefs.daily) == null ? void 0 : _b2.enabled) !== false });
      const weeklyOn = switchInput({ checked: ((_c2 = briefs.weekly) == null ? void 0 : _c2.enabled) !== false });
      const morningTime = timeInput((_d2 = briefs.morning) == null ? void 0 : _d2.time);
      const dailyTime = timeInput((_e2 = briefs.daily) == null ? void 0 : _e2.time);
      const weeklyTime = timeInput((_f2 = briefs.weekly) == null ? void 0 : _f2.time);
      const weeklyDay = menuSelect({
        value: String((_h2 = (_g2 = briefs.weekly) == null ? void 0 : _g2.weekday) != null ? _h2 : 0),
        options: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"].map((label, index) => ({ value: String(index), label }))
      });
      const saveBriefs = async (button) => {
        button.disabled = true;
        try {
          await api("/api/briefs", {
            method: "PUT",
            body: {
              enabled: true,
              morning: { enabled: morningOn.checked, time: morningTime.value },
              daily: { enabled: dailyOn.checked, time: dailyTime.value },
              weekly: { enabled: weeklyOn.checked, time: weeklyTime.value, weekday: Number(weeklyDay.value) }
            }
          });
          toast("简报时间已保存");
          render({ silent: true });
        } catch (err) {
          toast(err.message, true);
          button.disabled = false;
        }
      };
      const briefCard = h(
        "div",
        { class: "card", style: "display:grid;gap:14px" },
        h(
          "div",
          {},
          h("div", { style: "font-weight:650" }, "每日简报与复盘"),
          h("div", { class: "muted small", style: "margin-top:4px" }, "只在这些固定时间找你，不再随机主动聊天。复盘会写进主会话，可以直接回复。")
        ),
        h(
          "div",
          { class: "row", style: "gap:12px;flex-wrap:wrap;align-items:center" },
          h("label", { class: "row small", style: "gap:8px" }, morningOn, h("span", {}, "早晨简报")),
          morningTime,
          h("span", { class: "muted small" }, "有需要提醒的事才说，没有就保持安静")
        ),
        h(
          "div",
          { class: "row", style: "gap:12px;flex-wrap:wrap;align-items:center" },
          h("label", { class: "row small", style: "gap:8px" }, dailyOn, h("span", {}, "每日复盘")),
          dailyTime,
          h("span", { class: "muted small" }, "总结今天做了什么、记住了什么")
        ),
        h(
          "div",
          { class: "row", style: "gap:12px;flex-wrap:wrap;align-items:center" },
          h("label", { class: "row small", style: "gap:8px" }, weeklyOn, h("span", {}, "每周复盘")),
          weeklyDay.el,
          weeklyTime,
          h("span", { class: "muted small" }, "总结这一周，给出下周建议")
        ),
        h(
          "div",
          { class: "row", style: "justify-content:flex-end" },
          h("button", { class: "sm ghost", onclick: async () => {
            try {
              await api("/api/briefs/run", { method: "POST", body: { kind: "daily" } });
              toast("已生成一份每日复盘");
              navigate("assistant");
            } catch (err) {
              toast(err.message, true);
            }
          } }, "现在生成一份"),
          h("button", { class: "primary sm", onclick: (event) => saveBriefs(event.currentTarget) }, "保存简报设置")
        )
      );
      const visibleSchedules = (schedules.schedules || []).filter((schedule) => schedule.executor !== "proactive");
      return h(
        "div",
        {},
        tabs,
        h("div", { class: "section-title" }, h("h2", {}, "简报与复盘")),
        briefCard,
        h("div", { class: "section-title", style: "margin-top:22px" }, h("h2", {}, "定时任务")),
        h("div", { class: "toolbar" }, h("button", { class: "primary", onclick: openScheduleForm }, "＋ 新建定时任务"), h("span", { class: "muted small" }, "只在目标设备上执行一次，不会每台机器都跑。")),
        visibleSchedules.length ? h("div", { class: "card pad-none" }, h("div", { class: "table-wrap" }, h(
          "table",
          {},
          h("thead", {}, h("tr", {}, h("th", {}, "名称"), h("th", {}, "计划"), h("th", {}, "执行设备"), h("th", {}, "下次"), h("th", {}, "上次"), h("th", {}, ""))),
          h("tbody", {}, visibleSchedules.map(
            (schedule) => h(
              "tr",
              {},
              h("td", {}, h("div", {}, schedule.name), h("div", { class: "muted small mono" }, schedule.cron)),
              h("td", {}, schedule.human || schedule.cron),
              h("td", { class: "small" }, deviceName(schedule.deviceId)),
              h("td", { class: "muted small" }, fmtTime(schedule.nextRunAt)),
              h("td", { title: schedule.lastTaskId ? `任务 ${schedule.lastTaskId}` : "" }, schedule.lastStatus ? badge(SCHEDULE_STATUS[schedule.lastStatus] || schedule.lastStatus) : h("span", { class: "muted small" }, "—")),
              h("td", {}, h(
                "div",
                { class: "row" },
                h("button", { class: "sm", onclick: async () => {
                  await api(`/api/schedules/${schedule.id}/run`, { method: "POST" });
                  toast("已触发");
                  render({ silent: true });
                } }, "运行"),
                h("button", { class: "sm ghost", onclick: async () => {
                  await api(`/api/schedules/${schedule.id}`, { method: "PATCH", body: { enabled: !schedule.enabled } });
                  render({ silent: true });
                } }, schedule.enabled ? "停用" : "启用"),
                h("button", { class: "sm danger", onclick: async () => {
                  const ok = await confirmDialog({ title: "删除定时任务", message: `删除「${schedule.name}」？`, confirmText: "删除", danger: true });
                  if (!ok) return;
                  await api(`/api/schedules/${schedule.id}`, { method: "DELETE" });
                  render({ silent: true });
                } }, "删除")
              ))
            )
          ))
        ))) : h("div", { class: "card empty" }, h("span", { class: "big" }, "⏱"), "还没有定时任务")
      );
    }
    if (tab === "events") {
      const rules = config.eventRules || [];
      return h(
        "div",
        {},
        tabs,
        h(
          "div",
          { class: "toolbar" },
          h("button", { class: "primary", onclick: () => openEventRuleForm(null, rules) }, "＋ 新建事件规则"),
          h("span", { class: "muted small" }, "任务失败、审批等待、设备离线、Webhook 等发生时才找你，不按时间闲聊。")
        ),
        rules.length ? h("div", { class: "grid cards" }, rules.map((rule) => h(
          "div",
          { class: "card", style: "display:grid;gap:10px" },
          h(
            "div",
            { class: "row", style: "gap:8px;flex-wrap:wrap" },
            h("strong", {}, rule.name || EVENT_LABELS_UI[rule.event] || rule.event),
            h("span", { class: "chip" }, EVENT_LABELS_UI[rule.event] || rule.event),
            h("span", { class: "chip" }, rule.action === "task" ? "开任务" : rule.action === "skill" ? "跑技能" : "通知我"),
            rule.enabled === false ? h("span", { class: "muted small" }, "已停用") : null
          ),
          h("div", { class: "muted small" }, rule.prompt || (rule.action === "notify" ? "有情况时发消息给我" : "按规则处理")),
          h(
            "div",
            { class: "row", style: "gap:8px;flex-wrap:wrap" },
            h("button", { class: "sm ghost", onclick: () => openEventRuleForm(rule, rules) }, "编辑"),
            h("button", { class: "sm ghost", onclick: async () => {
              const next = rules.map((item) => item.id === rule.id ? { ...item, enabled: rule.enabled === false } : item);
              await saveEventRules(next);
              render({ silent: true });
            } }, rule.enabled === false ? "启用" : "停用"),
            h("button", { class: "sm danger", onclick: async () => {
              const ok = await confirmDialog({ title: "删除事件规则", message: `删除「${rule.name || rule.event}」？`, confirmText: "删除", danger: true });
              if (!ok) return;
              await saveEventRules(rules.filter((item) => item.id !== rule.id));
              render({ silent: true });
            } }, "删除")
          )
        ))) : h("div", { class: "card empty" }, h("span", { class: "big" }, "⚡"), "还没有事件规则。可以加一条「任务失败时通知我」。")
      );
    }
    if (tab === "skills") {
      await refreshSkills();
      return h(
        "div",
        {},
        tabs,
        h(
          "div",
          { class: "toolbar" },
          h("button", { class: "primary", onclick: () => openSkillForm() }, "＋ 新建技能"),
          h("button", { class: "ghost", onclick: openSkillImport }, "导入 SKILL.md"),
          h("span", { class: "muted small" }, "兼容 SKILL.md / Agent Skills 规范，随 Harness 同步。")
        ),
        state.skills.length ? h("div", { class: "grid cards" }, state.skills.map(
          (skill) => h(
            "div",
            { class: "card" },
            h("div", { class: "row" }, h("strong", {}, skill.name), h("span", { class: "chip" }, skill.executor || "agent")),
            h("p", { class: "muted small", style: "margin:8px 0 0" }, skill.description || "（无描述）"),
            h(
              "div",
              { class: "row", style: "margin-top:12px;flex-wrap:wrap" },
              h("button", { class: "sm", onclick: () => openSkillForm(skill) }, "编辑"),
              h("button", { class: "sm ghost", onclick: () => exportSkillFile(skill) }, "导出 SKILL.md"),
              h("button", { class: "sm danger", onclick: async () => {
                const ok = await confirmDialog({ title: "删除技能", message: `删除技能「${skill.name}」？`, confirmText: "删除", danger: true });
                if (!ok) return;
                await api(`/api/skills?name=${encodeURIComponent(skill.name)}`, { method: "DELETE" });
                await refreshSkills();
                render({ silent: true });
              } }, "删除")
            )
          )
        )) : h("div", { class: "card empty" }, h("span", { class: "big" }, "✦"), "还没有技能")
      );
    }
    return h(
      "div",
      {},
      tabs,
      h(
        "div",
        { class: "toolbar" },
        h("button", { class: "primary", onclick: openMcpForm }, "＋ 添加 MCP 服务"),
        h("button", { class: "ghost", onclick: async () => {
          const data = await api("/api/mcp/export");
          await copy(JSON.stringify(data, null, 2));
          toast("已复制 mcpServers JSON");
        } }, "导出配置")
      ),
      mcp.servers.length ? h("div", { class: "card pad-none" }, h("div", { class: "table-wrap" }, h(
        "table",
        {},
        h("thead", {}, h("tr", {}, h("th", {}, "名称"), h("th", {}, "类型"), h("th", {}, "命令 / 地址"), h("th", {}, "状态"), h("th", {}, ""))),
        h("tbody", {}, mcp.servers.map(
          (server) => h(
            "tr",
            {},
            h(
              "td",
              {},
              h(
                "div",
                { class: "row", style: "gap:6px;flex-wrap:wrap" },
                h("b", {}, server.name),
                server.builtin ? h("span", { class: "badge" }, "内置") : null
              ),
              h(
                "div",
                { class: "muted small" },
                server.builtin ? "给 OpenCode 插件 / 真实浏览器操作用；不能删除，只能停用。" : server.description || ""
              )
            ),
            h("td", { class: "nowrap" }, server.transport),
            h("td", { class: "mono small" }, truncate(server.transport === "stdio" ? `${server.command} ${(server.args || []).join(" ")}` : server.url, 70)),
            h(
              "td",
              {},
              server.enabled ? h("span", { style: "color:var(--green)" }, "启用") : h("span", { class: "muted" }, "停用"),
              h("span", { class: "muted small" }, ` · ${server.connected ? `已连接${server.tools ? ` ${server.tools} 个工具` : ""}` : "未连接"}`)
            ),
            h("td", {}, h(
              "div",
              { class: "row", style: "gap:6px;justify-content:flex-end" },
              h("button", {
                class: "sm ghost",
                onclick: async () => {
                  try {
                    await api("/api/mcp", { method: "PUT", body: { name: server.name, enabled: !server.enabled } });
                    render({ silent: true });
                  } catch (err) {
                    toast(err.message, true);
                  }
                }
              }, server.enabled ? "停用" : "启用"),
              server.builtin ? null : h("button", { class: "sm danger", onclick: async () => {
                const ok = await confirmDialog({ title: "删除 MCP", message: `删除 MCP 服务「${server.name}」？`, confirmText: "删除", danger: true });
                if (!ok) return;
                await api(`/api/mcp?name=${encodeURIComponent(server.name)}`, { method: "DELETE" });
                render({ silent: true });
              } }, "删除")
            ))
          )
        ))
      ))) : h("div", { class: "card empty" }, h("span", { class: "big" }, "⌘"), "还没有 MCP 服务"),
      h("p", { class: "muted small", style: "margin-top:12px" }, "MCP 配置只是注册表：具体服务在各台电脑上启动，因为要访问那台电脑的资源。")
    );
  },
  async settings() {
    var _a2, _b2, _c2, _d2, _e2, _f2, _g2, _h2, _i2, _j2;
    const [harness, config, permissions] = await Promise.all([
      api("/api/harness"),
      api("/api/config"),
      api("/api/permissions").catch(() => null)
    ]);
    const persona = harness.harness.persona;
    const identity = harness.identity || {};
    const name = h("input", { id: "set-name", value: harness.harness.profile.name });
    const personaName = h("input", { id: "set-persona-name", value: persona.name });
    const userName = h("input", { id: "set-user-name", value: identity.userName || "", placeholder: "它该怎么称呼你" });
    const voiceStatus = await api("/api/voice/status").catch(() => ({
      supported: false,
      enabled: false,
      wakeWord: "小坚果",
      wakeReply: "在的",
      autoSpeak: true,
      ttsProvider: "edge",
      edgeVoice: "zh-CN-XiaoxiaoNeural",
      continuous: true,
      bargeIn: true
    }));
    const browser = await api("/api/browse/status").catch(() => ({ connected: false, installed: false, configured: false }));
    const voiceEnabled = switchInput({ checked: voiceStatus.enabled });
    const voiceWake = h("input", { value: voiceStatus.wakeWord || "小坚果", placeholder: "唤醒词，例如 小坚果、贾维斯" });
    const voiceWakeReply = h("input", {
      id: "set-voice-wake-reply",
      value: (_a2 = voiceStatus.wakeReply) != null ? _a2 : "在的",
      maxlength: 40,
      placeholder: "在的"
    });
    const voiceLang = menuSelect({
      value: voiceStatus.culture || "zh-CN",
      options: [
        { value: "zh-CN", label: "中文（zh-CN）" },
        { value: "en-US", label: "English（en-US）" }
      ]
    });
    const voiceSpeak = switchInput({ checked: voiceStatus.autoSpeak !== false });
    const voiceProvider = menuSelect({
      value: voiceStatus.ttsProvider === "system" ? "system" : "edge",
      options: [
        { value: "edge", label: "Edge 神经语音（推荐）" },
        { value: "system", label: "系统语音" }
      ]
    });
    const edgeVoiceOptions = [
      { value: "zh-CN-XiaoxiaoNeural", label: "晓晓 · 温暖女声" },
      { value: "zh-CN-XiaoyiNeural", label: "晓伊 · 活泼女声" },
      { value: "zh-CN-YunxiNeural", label: "云希 · 阳光男声" },
      { value: "zh-CN-YunyangNeural", label: "云扬 · 专业男声" }
    ];
    const voiceEdge = menuSelect({
      value: voiceStatus.edgeVoice || "zh-CN-XiaoxiaoNeural",
      options: edgeVoiceOptions
    });
    const voiceContinuous = switchInput({ checked: voiceStatus.continuous !== false });
    const voiceBarge = switchInput({ checked: voiceStatus.bargeIn !== false });
    const channelData = await api("/api/channels").catch(() => ({ channels: [], koishi: null }));
    const deviceData = await api("/api/devices").catch(() => ({ devices: [] }));
    const deviceName2 = (id) => {
      var _a3;
      return ((_a3 = (deviceData.devices || []).find((device) => device.id === id)) == null ? void 0 : _a3.name) || id;
    };
    const channelName = h("input", { placeholder: "渠道名，例如 langbot、qq" });
    const channelTransport = menuSelect({
      value: "webhook",
      options: [
        { value: "webhook", label: "通用 webhook" },
        { value: "koishi", label: "Koishi 适配器" }
      ]
    });
    const channelPlatform = menuSelect({
      value: "qq",
      options: [
        { value: "qq", label: "QQ 官方机器人" },
        { value: "onebot", label: "OneBot（NapCat/Lagrange）" },
        { value: "feishu", label: "飞书（可扫码创建）" },
        { value: "wecom", label: "企业微信" },
        { value: "telegram", label: "Telegram" }
      ],
      onChange: () => syncScanUi()
    });
    const channelSecret = h("input", { placeholder: "webhook 签名密钥（Koishi 不需要）" });
    const channelOptions = h("textarea", { placeholder: 'Koishi 配置 JSON，例如 {"id":"...","secret":"...","token":"..."}' }, "");
    const channelAllow = h("input", { placeholder: "允许的 IM 用户 id，逗号分隔（不填=谁都不能用）" });
    const channelDevice = menuSelect({
      value: "",
      options: [
        { value: "", label: "跟随大脑（默认）" },
        ...(deviceData.devices || []).map((device) => ({
          value: device.id,
          label: `${deviceLabel(device, deviceData.devices || [])}${device.self ? "（本机）" : ""}`
        }))
      ]
    });
    const channelOpen = switchInput({});
    const scanButton = h("button", {
      class: "ghost sm hidden",
      id: "channel-scan-register",
      onclick: async () => {
        var _a3;
        const platform = channelPlatform.value;
        if (!["feishu", "qq"].includes(platform)) return toast("这个平台暂不支持扫码创建", true);
        const label = platform === "qq" ? "QQ 机器人" : "飞书应用";
        const bodyBox = h("div", { class: "modal-body", style: "display:grid;gap:14px;justify-items:center" }, qrLoadingNode());
        openModal(h(
          "div",
          { class: "modal-shell" },
          h("div", { class: "modal-head" }, h("div", {}, h("h3", {}, `扫码创建${label}`), h("div", { class: "muted small" }, "扫码确认后自动写入凭据并接入"))),
          bodyBox,
          h("div", { class: "modal-foot" }, h("button", { class: "ghost", onclick: closeModal }, "取消"))
        ));
        try {
          const started = await api(`/api/channels/${platform}/register`, { method: "POST" });
          if (!started.ok || !started.url) throw new Error(((_a3 = started.error) == null ? void 0 : _a3.message) || `${label}没有返回二维码`);
          const qr = started.qr ? h("img", { src: started.qr, alt: `${label}扫码`, style: "width:220px;height:220px;border-radius:14px;background:#fff;padding:8px" }) : null;
          const link = h("a", { href: started.url, target: "_blank", rel: "noreferrer" }, `在${platform === "qq" ? " QQ" : "飞书"}里打开创建链接`);
          const statusText = h("div", { class: "muted small" }, "等待扫码确认…");
          bodyBox.replaceChildren(
            qr || h("div", { class: "hint-box" }, "打开下面的链接完成创建"),
            link,
            statusText
          );
          const poll = setInterval(async () => {
            try {
              const result = await api(`/api/channels/${platform}/register/${started.id}`);
              if (result.status === "done") {
                clearInterval(poll);
                statusText.textContent = result.saved ? "已创建并接入" : "已创建，正在接入…";
                const fresh = await api("/api/channels");
                renderChannels(fresh.channels || []);
                setTimeout(() => {
                  closeModal();
                  toast(`${label}已创建并接入`);
                }, 900);
              } else if (result.status === "expired" || result.status === "error") {
                clearInterval(poll);
                statusText.textContent = result.error || "二维码已过期，请重新生成";
                statusText.style.color = "var(--red)";
              }
            } catch (err) {
              clearInterval(poll);
              statusText.textContent = err.message;
            }
          }, 2e3);
        } catch (err) {
          bodyBox.replaceChildren(h("div", { class: "hint-box" }, err.message));
          toast(err.message, true);
        }
      }
    }, "扫码创建");
    function syncScanUi() {
      const platform = channelPlatform.value;
      const supported = platform === "feishu" || platform === "qq";
      scanButton.classList.toggle("hidden", !supported);
      scanButton.textContent = platform === "qq" ? "扫码创建 QQ 机器人" : "扫码创建飞书应用";
    }
    syncScanUi();
    const channelList = h("div", { style: "display:grid;gap:8px" });
    const parseChannelOptions = (text) => {
      const raw = String(text || "").trim();
      if (!raw) return {};
      try {
        return JSON.parse(raw);
      } catch (e) {
        throw new Error("Koishi 配置必须是合法 JSON");
      }
    };
    const renderChannels = (channels) => {
      channelList.replaceChildren(
        ...channels.length ? channels.map((item) => h(
          "div",
          { class: "row", style: "gap:8px;flex-wrap:wrap" },
          h("strong", {}, item.name),
          h("span", { class: "muted small" }, `${item.transport} · ${item.transport === "koishi" ? item.platform : "签名回调"}`),
          h("span", { class: "muted small" }, item.deviceId ? `绑定：${deviceName2(item.deviceId)}` : "跟随大脑"),
          h("span", { class: "muted small" }, item.enabled ? "" : "已停用"),
          h("span", { class: "spacer" }),
          item.transport === "webhook" ? h("button", {
            class: "ghost sm",
            onclick: () => copy(`${location.origin}/api/channels/${item.name}/inbound`).then(() => toast("入站地址已复制"))
          }, "复制入站地址") : null,
          h("button", {
            class: "ghost sm",
            onclick: async (event) => {
              const button = event.currentTarget;
              button.disabled = true;
              try {
                const result = await api(`/api/channels/${encodeURIComponent(item.name)}/test`, {
                  method: "POST",
                  body: { text: `NutBot 渠道测试：${item.name}` }
                });
                toast(result.ok ? "测试消息已发送" : `发送失败：${result.reason || "未知错误"}`, !result.ok);
              } catch (err) {
                toast(err.message, true);
              } finally {
                button.disabled = false;
              }
            }
          }, "发测试"),
          h("button", {
            class: "ghost sm",
            onclick: async () => {
              try {
                await api(`/api/channels?name=${encodeURIComponent(item.name)}`, { method: "DELETE" });
                const fresh = await api("/api/channels");
                renderChannels(fresh.channels || []);
                toast(`已删除 ${item.name}`);
              } catch (err) {
                toast(err.message, true);
              }
            }
          }, "删除")
        )) : [h("div", { class: "muted small" }, "还没有渠道。填下面的表单接入一个。")]
      );
    };
    renderChannels(channelData.channels || []);
    const voiceStateText = !voiceStatus.supported ? "当前设备不支持语音" : voiceStatus.running ? "监听中" : voiceEnabled.checked ? "已开启" : "已关闭";
    const tone = h("input", { id: "set-tone", value: persona.tone });
    const boundaries = h("textarea", { id: "set-boundaries" }, persona.boundaries);
    const systemPrompt = h("textarea", { id: "set-system", placeholder: "追加到 agent 提示词的自定义内容（可选）" }, persona.systemPrompt);
    const preview = h("div", { class: "persona-preview" }, personaPreview(harness.harness.profile.name, persona));
    const saveHarness = async () => {
      try {
        await api("/api/harness", {
          method: "PUT",
          body: {
            name: name.value,
            persona: { name: personaName.value, tone: tone.value, boundaries: boundaries.value, systemPrompt: systemPrompt.value },
            identity: { userName: userName.value }
          }
        });
        toast("已保存，正在同步到其它设备");
        state.bootstrap = await apiPublic("/api/bootstrap");
        renderChrome();
        render({ silent: true });
      } catch (err) {
        toast(err.message, true);
      }
    };
    const mode = menuSelect({
      value: config.policy.defaultMode || "ask",
      options: [
        { value: "allowlist", label: "白名单（推荐）" },
        { value: "ask", label: "每次询问" },
        { value: "full", label: "完全放行" }
      ]
    });
    const onMiss = menuSelect({
      value: config.policy.onMiss || "ask",
      options: [
        { value: "ask", label: "转人工批准" },
        { value: "deny", label: "直接拒绝" }
      ]
    });
    const maxRuntime = h("input", { type: "number", value: config.policy.maxRuntimeSec });
    const allow = h("textarea", { rows: "5" }, (config.policy.allow || []).join("\n"));
    const deny = h("textarea", { rows: "4" }, (config.policy.deny || []).join("\n"));
    const savePolicy = async () => {
      try {
        await api("/api/config", {
          method: "PUT",
          body: {
            policy: {
              defaultMode: mode.value,
              onMiss: onMiss.value,
              maxRuntimeSec: Number(maxRuntime.value) || 900,
              allow: allow.value.split("\n").map((line) => line.trim()).filter(Boolean),
              deny: deny.value.split("\n").map((line) => line.trim()).filter(Boolean)
            }
          }
        });
        toast("策略已保存");
      } catch (err) {
        toast(err.message, true);
      }
    };
    const profileName = menuSelect({
      value: config.agent.defaultProfile,
      options: Object.keys(config.agent.profiles).map((key) => ({ value: key, label: key }))
    });
    const profiles = h("textarea", { rows: "8" }, JSON.stringify(config.agent.profiles, null, 2));
    const saveAgent = async () => {
      try {
        const parsed = JSON.parse(profiles.value);
        await api("/api/config", { method: "PUT", body: { agent: { defaultProfile: profileName.value, profiles: parsed } } });
        toast("agent 配置已保存");
      } catch (err) {
        toast(err.message, true);
      }
    };
    const desktop = window.n0tsDesktop;
    if (desktop) {
      const current = desktop.getUpdateStatus ? await desktop.getUpdateStatus().catch(() => null) : null;
      if (current && state.update.status === "idle") state.update = current;
    }
    const workspaceInput = h("input", { value: config.workspace || "", placeholder: `留空默认：${config.workspaceDefault || "软件目录下的 work"}` });
    const globalAutoApprove = switchInput({ checked: config.autoApprove === true });
    const saveSafety = async (button) => {
      button.disabled = true;
      try {
        const next = await api("/api/config", {
          method: "PUT",
          body: { workspace: workspaceInput.value.trim(), autoApprove: globalAutoApprove.checked }
        });
        config.workspace = next.workspace || "";
        config.workspaceDefault = next.workspaceDefault || config.workspaceDefault;
        config.autoApprove = next.autoApprove === true;
        toast("安全与工作区设置已保存，所有设备同步");
      } catch (err) {
        toast(err.message, true);
      } finally {
        button.disabled = false;
      }
    };
    const autoLaunch = switchInput({
      onchange: () => {
        var _a3, _b3, _c3;
        return (_c3 = (_a3 = desktop == null ? void 0 : desktop.setAutoLaunch) == null ? void 0 : (_b3 = _a3.call(desktop, autoLaunch.checked)).catch) == null ? void 0 : _c3.call(_b3, () => {
        });
      }
    });
    if (desktop) {
      const initialized = localStorage.getItem("n0ts.autoLaunchInitialized") === "1";
      desktop.getAutoLaunch().then((enabled) => {
        var _a3;
        if (!initialized) {
          autoLaunch.checked = true;
          (_a3 = desktop.setAutoLaunch) == null ? void 0 : _a3.call(desktop, true);
          localStorage.setItem("n0ts.autoLaunchInitialized", "1");
        } else {
          autoLaunch.checked = Boolean(enabled);
        }
      }).catch(() => {
      });
    }
    const notifyToggle = switchInput({
      checked: ((_b2 = config.ui) == null ? void 0 : _b2.notify) !== false,
      onchange: () => {
        state.notifyEnabled = notifyToggle.checked;
        localStorage.setItem("n0ts.notify", state.notifyEnabled ? "1" : "0");
        api("/api/config", { method: "PUT", body: { ui: { notify: notifyToggle.checked } } }).catch(() => {
        });
      }
    });
    const settingsTab = state.settingsTab || "common";
    const only = (name2, value) => settingsTab === name2 ? value : null;
    const settingsTabs = [
      ["common", "常用"],
      ["assistant", "助理"],
      ["connect", "连接与引擎"],
      ["voice", "语音"],
      ["security", "安全"],
      ["backup", "备份与诊断"],
      ["about", "关于"]
    ];
    const settingsTabBar = h(
      "div",
      { class: "tabs settings-tabs" },
      ...settingsTabs.map(([id, label]) => h("button", {
        class: settingsTab === id ? "active" : "",
        onclick: () => {
          state.settingsTab = id;
          render({ silent: true }).then(() => {
            const box = document.getElementById("view");
            if (box) box.scrollTop = 0;
          });
        }
      }, label))
    );
    const capabilityRow = (label, value, tone2 = "") => h(
      "div",
      { class: "permission-row" },
      h("span", {}, label),
      h("strong", { class: tone2 }, value)
    );
    const fileHistoryNode = await fileHistoryCard();
    const balanceCfg = config.balance || {};
    const minCny = h("input", { type: "number", min: "0", step: "1", value: String((_c2 = balanceCfg.minBalanceCny) != null ? _c2 : 10), style: "width:110px" });
    const minUsd = h("input", { type: "number", min: "0", step: "1", value: String((_d2 = balanceCfg.minBalanceUsd) != null ? _d2 : 3), style: "width:110px" });
    const minQuota = h("input", { type: "number", min: "1", max: "100", value: String((_e2 = balanceCfg.minQuotaPercent) != null ? _e2 : 15), style: "width:110px" });
    const saveBalanceConfig = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await api("/api/config", {
          method: "PUT",
          body: { balance: { minBalanceCny: Number(minCny.value) || 0, minBalanceUsd: Number(minUsd.value) || 0, minQuotaPercent: Number(minQuota.value) || 15 } }
        });
        toast("余额提醒阈值已保存");
      } catch (err) {
        toast(err.message, true);
      } finally {
        button.disabled = false;
      }
    };
    const balanceCard = h(
      "div",
      { class: "card", style: "display:grid;gap:10px" },
      h("div", {}, h("div", { style: "font-weight:650" }, "余额下限提醒"), h("div", { class: "muted small", style: "margin-top:4px" }, "不限制消费，只在余额或套餐额度低于下限时提醒你。")),
      h(
        "div",
        { class: "row", style: "gap:12px;flex-wrap:wrap;align-items:end" },
        h("div", { class: "field" }, h("span", {}, "人民币余额低于"), minCny),
        h("div", { class: "field" }, h("span", {}, "美元余额低于"), minUsd),
        h("div", { class: "field" }, h("span", {}, "套餐剩余低于 %"), minQuota),
        h("button", { class: "primary sm", onclick: saveBalanceConfig }, "保存")
      )
    );
    const permissionCenter = h(
      "div",
      { class: "card", style: "display:grid;gap:14px" },
      h(
        "div",
        { class: "row", style: "gap:10px;align-items:flex-start" },
        h(
          "div",
          { style: "flex:1;min-width:0" },
          h("div", { style: "font-weight:650" }, "它现在能做什么"),
          h(
            "div",
            { class: "muted small", style: "margin-top:4px" },
            "工作区内自动执行；工作区外、跨设备、手机和配置变更默认需要你批准。"
          )
        ),
        h("button", { class: "sm primary", onclick: () => navigate("approvals") }, `审批收件箱${((_f2 = permissions == null ? void 0 : permissions.approvals) == null ? void 0 : _f2.count) ? ` · ${permissions.approvals.count}` : ""}`)
      ),
      h(
        "div",
        { class: "permission-grid" },
        capabilityRow("工作区内写文件", "自动执行", "ok"),
        capabilityRow("工作区外写文件", "需要批准", "warn"),
        capabilityRow("跨设备操作", "需要批准", "warn"),
        capabilityRow("手机操作", "需要批准", "warn"),
        capabilityRow("配置变更", "需要批准", "warn"),
        capabilityRow("完全权限", ((_g2 = permissions == null ? void 0 : permissions.summary) == null ? void 0 : _g2.fullAccess) ? "已开启" : "关闭", ((_h2 = permissions == null ? void 0 : permissions.summary) == null ? void 0 : _h2.fullAccess) ? "danger" : "ok")
      ),
      ((_i2 = permissions == null ? void 0 : permissions.devices) == null ? void 0 : _i2.length) ? h(
        "div",
        { style: "display:grid;gap:6px" },
        h("div", { class: "muted small" }, "设备能力"),
        ...permissions.devices.map((device) => h(
          "div",
          { class: "row", style: "gap:8px;flex-wrap:wrap" },
          h("span", { class: `dot ${device.online ? "on" : "off"}` }),
          h("strong", {}, device.name),
          device.self ? h("span", { class: "chip" }, "本机") : null,
          h("span", { class: "muted small" }, [
            "文件",
            device.capabilities.shell ? "命令" : "",
            device.capabilities.browser ? "浏览器" : "",
            device.capabilities.phone ? "手机" : ""
          ].filter(Boolean).join(" · "))
        ))
      ) : null,
      h(
        "div",
        { class: "row", style: "gap:8px;flex-wrap:wrap" },
        h("button", { class: "sm ghost", onclick: () => {
          state.settingsTab = "security";
          render({ silent: true });
        } }, "查看执行策略"),
        h("button", { class: "sm ghost", onclick: () => navigate("approvals") }, "处理待批准")
      )
    );
    return h(
      "div",
      {},
      settingsTabBar,
      only("common", h("div", { class: "section-title" }, h("h2", {}, "外观"))),
      only("common", h(
        "div",
        { class: "card", style: "display:grid;gap:12px" },
        h(
          "div",
          {},
          h("div", { style: "font-weight:650" }, "主题"),
          h("div", { class: "muted small", style: "margin-top:4px" }, "点一下卡片就换，主窗口和中控台一起变。")
        ),
        themeCards()
      )),
      only("common", h("div", { class: "section-title" }, h("h2", {}, "内置浏览器"))),
      only("common", builtinBrowserCard()),
      only("common", desktop ? h("div", { class: "section-title" }, h("h2", {}, "启动")) : null),
      only("common", desktop ? h(
        "div",
        { class: "card", style: "display:grid;gap:10px" },
        h(
          "label",
          { class: "row", style: "gap:10px" },
          autoLaunch,
          h(
            "div",
            {},
            h("div", {}, "开机自动启动"),
            h("div", { class: "muted small" }, "登录系统后在托盘运行，同步与定时任务不用手动打开应用。")
          )
        )
      ) : null),
      only("common", androidSettingsCard()),
      only("common", h("div", { class: "section-title" }, h("h2", {}, "通知"))),
      only("common", h(
        "div",
        { class: "card", style: "display:grid;gap:10px" },
        h(
          "label",
          { class: "row", style: "gap:10px" },
          notifyToggle,
          h(
            "div",
            {},
            h("div", {}, "任务完成时弹出系统通知"),
            h("div", { class: "muted small" }, "任务完成、等待验收、卡住或需要你决定时提醒；窗口在前台且聚焦时不打扰。")
          )
        ),
        desktop ? h("div", { class: "muted small" }, "桌面端使用系统原生通知，关闭窗口到托盘后仍会提醒。") : h(
          "div",
          { class: "row", style: "gap:10px;flex-wrap:wrap" },
          h("button", {
            class: "sm",
            type: "button",
            onclick: async () => {
              if (typeof Notification === "undefined") return toast("这个浏览器不支持系统通知", true);
              const permission = await Notification.requestPermission();
              toast(permission === "granted" ? "浏览器通知已开启" : "没有获得通知权限", permission !== "granted");
              render({ silent: true });
            }
          }, typeof Notification !== "undefined" && Notification.permission === "granted" ? "重新授权通知" : "允许浏览器通知"),
          h(
            "span",
            { class: "muted small" },
            typeof Notification === "undefined" ? "当前浏览器不支持通知" : Notification.permission === "granted" ? "浏览器通知已允许" : "需要允许通知权限；页面保持打开时才能在后台提醒。"
          )
        ),
        h(
          "div",
          { class: "row", style: "justify-content:flex-end" },
          h("button", {
            class: "sm",
            type: "button",
            onclick: () => {
              const was = state.notifyEnabled;
              state.notifyEnabled = true;
              maybeNotifySession({
                id: "notify-test",
                kind: "task",
                title: "通知链路测试",
                status: "done",
                lastLine: "看到这条系统通知，说明任务完成提醒已经接通。",
                notify: true
              }, { force: true });
              state.notifyEnabled = was;
              toast("已发送测试通知");
            }
          }, "发送测试通知")
        )
      )),
      only("common", h("div", { class: "section-title" }, h("h2", {}, "余额提醒"))),
      only("common", balanceCard),
      only("common", h("div", { class: "section-title" }, h("h2", {}, "安全与工作区"))),
      only("common", h(
        "div",
        { class: "card", style: "display:grid;gap:12px" },
        h(
          "div",
          { class: "field" },
          h("span", {}, "默认工作区"),
          workspaceInput,
          h("div", { class: "muted small" }, `留空就用 ${config.workspaceDefault || "软件目录下的 work"}；软件产生的文件优先放软件目录。`)
        ),
        h(
          "label",
          { class: "row", style: "gap:10px" },
          globalAutoApprove,
          h(
            "div",
            {},
            h("div", {}, "完全权限（所有设备的默认）"),
            h("div", { class: "muted small" }, "聊天输入框里的「完全权限」只对当前一轮生效；这里是所有设备、所有任务的默认值。删除、git reset 等危险命令仍会被策略拦截。")
          )
        ),
        h(
          "div",
          { class: "row", style: "justify-content:flex-end" },
          h("button", { class: "primary", onclick: (event) => saveSafety(event.currentTarget) }, "保存")
        )
      )),
      only("assistant", [
        h("div", { class: "section-title" }, h("h2", {}, "你的助理")),
        h(
          "div",
          { class: "card", style: "display:grid;gap:14px" },
          h(
            "div",
            { class: "grid", style: "grid-template-columns:1fr 1fr" },
            h("div", { class: "field" }, h("span", {}, "助手名字"), personaName),
            h("div", { class: "field" }, h("span", {}, "你希望它怎么叫你"), userName)
          ),
          h("div", { class: "field" }, h("span", {}, "性格（怎么说话）"), tone),
          h("div", { class: "field" }, h("span", {}, "边界（什么不做）"), boundaries),
          h("div", { class: "field" }, h("span", {}, "额外要求（一直生效）"), systemPrompt),
          h(
            "details",
            { class: "harness-advanced" },
            h("summary", {}, "高级"),
            h(
              "div",
              { class: "grid", style: "grid-template-columns:1fr 1fr", "margin-top": "10px" },
              h("div", { class: "field" }, h("span", {}, "Harness 名称（内部用）"), name)
            ),
            h("div", { class: "field", style: "margin-top:10px" }, h("span", {}, "注入给 agent 的样子"), preview)
          ),
          h("div", { class: "row" }, h("button", { class: "primary", onclick: saveHarness }, "保存并同步"))
        ),
        h("p", { class: "muted small" }, "这些内容存在共享状态里：在任意一台设备修改，几秒内所有设备都会变成同一个助手。")
      ]),
      only("connect", [
        h("div", { class: "section-title" }, h("h2", {}, "浏览器")),
        (() => {
          const makeCard = (status) => browseCardView(
            status,
            async (button) => {
              var _a3, _b3;
              button.disabled = true;
              button.textContent = "检测中…";
              try {
                const next = await api("/api/browse/status");
                (_a3 = button.closest(".card")) == null ? void 0 : _a3.replaceWith(makeCard(next));
                toast(next.connected ? `浏览器已连接${((_b3 = next.browser) == null ? void 0 : _b3.name) ? `：${next.browser.name}` : ""}` : "还没有连上，按提示检查扩展");
              } catch (err) {
                button.disabled = false;
                button.textContent = "重新检测";
                toast(err.message, true);
              }
            },
            async (button) => {
              var _a3;
              button.disabled = true;
              button.textContent = "接入中…";
              try {
                const next = await api("/api/browse/connect", { method: "POST" });
                (_a3 = button.closest(".card")) == null ? void 0 : _a3.replaceWith(makeCard(next));
                toast(next.connected ? "Browse 已接入，浏览器已连接" : "Browse 已接入，去扩展里完成配对");
              } catch (err) {
                button.disabled = false;
                button.textContent = "接入 Browse";
                toast(err.message, true);
              }
            },
            async (button) => {
              var _a3, _b3;
              button.disabled = true;
              button.textContent = "修复中…";
              try {
                const next = await api("/api/browse/repair", { method: "POST" });
                (_a3 = button.closest(".card")) == null ? void 0 : _a3.replaceWith(makeCard(next));
                toast(next.connected ? `已修复并连接${((_b3 = next.browser) == null ? void 0 : _b3.name) ? `：${next.browser.name}` : ""}` : next.output || "修复完成，仍在等待扩展连接", !next.connected);
              } catch (err) {
                button.disabled = false;
                button.textContent = "修复连接";
                toast(err.message, true);
              }
            }
          );
          return makeCard(browser);
        })()
      ]),
      only("connect", [
        h(
          "div",
          { class: "section-title" },
          h("h2", {}, "本地模型网关"),
          h("span", { class: "muted small" }, "Kimi / DeepSeek Harness / Gemini / Qwen 可以统一走这里，使用 NutBot 已配置的模型")
        ),
        (() => {
          const gateway = config.gateway || {};
          const url = gateway.url || `http://127.0.0.1:15722`;
          return h(
            "div",
            { class: "card gateway-card" },
            h(
              "div",
              { class: "row", style: "gap:8px;flex-wrap:wrap" },
              h("span", { class: `dot ${gateway.running ? "on" : "off"}` }),
              h("b", {}, gateway.running ? "运行中" : "未启动"),
              h("span", { class: "mono small" }, url),
              h("span", { class: "spacer" }),
              h("button", {
                class: "ghost sm",
                onclick: async () => {
                  const ok = await copy(url);
                  toast(ok ? "网关地址已复制" : "复制失败", !ok);
                }
              }, "复制地址")
            ),
            h(
              "div",
              { class: "muted small" },
              gateway.default ? `上游默认模型：${gateway.default}` : "还没有配置上游模型：先在「模型」页配置一个供应商和默认模型。"
            ),
            h(
              "div",
              { class: "muted small" },
              "OpenAI 兼容：",
              h("span", { class: "mono" }, `${url}/v1`),
              " · Gemini 兼容：",
              h("span", { class: "mono" }, url)
            ),
            h(
              "div",
              { class: "hint-box" },
              "Kimi 的 base_url 填 ",
              h("span", { class: "mono" }, `${url}/v1`),
              "；DeepSeek Harness 的 baseURL 填同一地址；Gemini / Qwen 会自动使用这个网关。",
              h("br"),
              "网关只监听本机回环地址，外部 CLI 需要和 NutBot 跑在同一台设备上；需要鉴权时可在配置里写入 config/gateway/token。"
            )
          );
        })(),
        h(
          "div",
          { class: "section-title" },
          h("h2", {}, "执行引擎"),
          h("span", { class: "muted small" }, "把任务交给本机已安装的 Agent CLI；没装就继续用内置执行器"),
          h("span", { class: "spacer" }),
          h("button", {
            class: "ghost sm",
            onclick: async (event) => {
              const button = event.currentTarget;
              button.disabled = true;
              button.textContent = "检测中…";
              try {
                await refreshWorkers(true);
                toast("已重新检测本机引擎");
                render({ silent: true });
              } catch (err) {
                toast(err.message, true);
              } finally {
                button.disabled = false;
              }
            }
          }, "重新检测")
        ),
        (() => {
          var _a3;
          const workers = (((_a3 = state.workers) == null ? void 0 : _a3.length) ? state.workers : config.workers || []).filter((worker) => worker && worker.id);
          if (!workers.length) {
            return UI.emptyState("·", "还没有检测到执行引擎。装一个 Claude Code / Codex / OpenCode 后点「重新检测」。");
          }
          const toggleWorker = async (worker, enabled, input) => {
            if (input) input.disabled = true;
            try {
              await api("/api/workers", { method: "POST", body: { id: worker.id, enabled } });
              await refreshWorkers(true);
              toast(enabled ? `已启用 ${worker.name}` : `已停用 ${worker.name}`);
              render({ silent: true });
            } catch (err) {
              if (input) {
                input.disabled = false;
                input.checked = !input.checked;
              }
              toast(err.message, true);
            }
          };
          const setDefault = async (worker) => {
            try {
              await api("/api/workers", { method: "POST", body: { id: worker.id, default: true } });
              await refreshWorkers(true);
              toast(`默认执行引擎：${worker.name}`);
              render({ silent: true });
            } catch (err) {
              toast(err.message, true);
            }
          };
          const testWorker = async (worker, button) => {
            button.disabled = true;
            button.textContent = "检测中…";
            try {
              const data = await api("/api/workers", { method: "POST", body: { id: worker.id, test: true } });
              const result = data.worker || {};
              toast(result.available ? `${result.name} 可用${result.version ? ` · ${result.version}` : ""}` : `${result.name} 不可用：${result.error || "未安装"}`);
            } catch (err) {
              toast(err.message, true);
            } finally {
              button.disabled = false;
              button.textContent = "测试";
            }
          };
          return h("div", { class: "worker-grid" }, ...workers.map((worker) => {
            var _a4;
            const ready = worker.available;
            const enabled = worker.enabled !== false;
            const caps = worker.capabilities || {};
            return h(
              "div",
              { class: `worker-card${ready ? " ready" : ""}${worker.builtin ? " builtin" : ""}` },
              h(
                "div",
                { class: "worker-card-head" },
                UI.engineBadge(worker.id, { label: worker.name, size: 20 }),
                h(
                  "div",
                  { class: "worker-card-title" },
                  h("b", {}, worker.name),
                  h("small", {}, `${worker.vendor || ""}${worker.version ? ` · ${shortWorkerVersion(worker.version)}` : ""}`)
                ),
                h("span", { class: "spacer" }),
                worker.isDefault ? h("span", { class: "chip" }, "默认") : null,
                worker.builtin ? h("span", { class: "chiptone ok" }, "始终可用") : h(
                  "label",
                  { class: "worker-switch", title: enabled ? "停用" : "启用" },
                  h("input", {
                    type: "checkbox",
                    checked: enabled,
                    onchange: (event) => void toggleWorker(worker, event.target.checked, event.target)
                  }),
                  h("span", { class: "worker-switch-track" })
                )
              ),
              h("p", { class: "worker-desc" }, worker.description || ""),
              h(
                "div",
                { class: "worker-state-row" },
                h(
                  "span",
                  { class: `browser-state ${ready ? "ok" : "off"}` },
                  h("span", { class: "dot" }),
                  ready ? worker.builtin ? "内置循环，随软件可用" : `已就绪${shortWorkerVersion(worker.version) ? ` · ${shortWorkerVersion(worker.version)}` : ""}` : enabled ? worker.error || "未安装" : "已停用"
                ),
                h("span", { class: "spacer" }),
                ...caps.stream ? [h("span", { class: "chip" }, "流式")] : [],
                ...caps.resume ? [h("span", { class: "chip" }, "会话恢复")] : [],
                ...caps.approvals ? [h("span", { class: "chip" }, "逐次授权")] : []
              ),
              h(
                "div",
                { class: "worker-actions" },
                !worker.builtin && !worker.isDefault ? h("button", { class: "ghost sm", onclick: () => void setDefault(worker) }, "设为默认") : null,
                !worker.builtin ? h("button", { class: "ghost sm", onclick: (event) => void testWorker(worker, event.currentTarget) }, "测试") : null,
                !ready && worker.installHint ? h("span", { class: "worker-install-hint mono" }, worker.installHint) : null,
                !ready && ((_a4 = worker.install) == null ? void 0 : _a4.url) ? h("a", { class: "link-btn", href: worker.install.url, target: "_blank", rel: "noreferrer" }, "安装文档") : null
              )
            );
          }));
        })()
      ]),
      only("assistant", [
        h("div", { class: "section-title" }, h("h2", {}, "主动消息")),
        (() => {
          var _a3, _b3;
          const proactive = config.proactive || {};
          const enabled = switchInput({ checked: proactive.enabled !== false });
          const start = h("input", { type: "time", value: ((_a3 = proactive.quietHours) == null ? void 0 : _a3.start) || "23:00" });
          const end = h("input", { type: "time", value: ((_b3 = proactive.quietHours) == null ? void 0 : _b3.end) || "08:00" });
          const save = async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            try {
              await api("/api/config", {
                method: "PUT",
                body: {
                  proactive: {
                    enabled: enabled.checked,
                    quietHours: { start: start.value, end: end.value }
                  }
                }
              });
              toast("主动消息设置已保存");
            } catch (err) {
              toast(err.message, true);
            } finally {
              button.disabled = false;
            }
          };
          return h(
            "div",
            { class: "card", style: "display:grid;gap:10px" },
            h(
              "div",
              { class: "row", style: "gap:10px;flex-wrap:wrap" },
              h("label", { class: "row small", style: "gap:8px" }, enabled, h("span", {}, "允许事件提醒和简报")),
              h("span", { class: "muted small" }, "免打扰"),
              start,
              h("span", { class: "muted small" }, "到"),
              end
            ),
            h(
              "div",
              { class: "row", style: "gap:10px;flex-wrap:wrap" },
              h("span", { class: "muted small" }, "不再按固定间隔随机聊天；每天/每周的简报时间在「自动化 → 定时任务」里设置。"),
              h("span", { class: "spacer" }),
              h("button", { class: "primary sm", onclick: save }, "保存")
            ),
            h("div", { class: "hint-box" }, "免打扰时段只影响简报；任务失败、等待批准等事件提醒仍会送达。")
          );
        })()
      ]),
      only("voice", [
        h("div", { class: "section-title" }, h("h2", {}, "语音")),
        h(
          "div",
          { class: "card", style: "display:grid;gap:12px" },
          h(
            "div",
            { class: "row", style: "gap:10px" },
            voiceEnabled,
            h("span", {}, "启用语音（常驻监听唤醒词）"),
            h("span", { class: "spacer" }),
            h("span", { class: "muted small" }, voiceStateText)
          ),
          h(
            "div",
            { class: "grid", style: "grid-template-columns:1fr 1fr" },
            h("div", { class: "field" }, h("span", {}, "唤醒词（多个用逗号分隔）"), voiceWake),
            h("div", { class: "field" }, h("span", {}, "识别语言"), voiceLang.el)
          ),
          h(
            "div",
            { class: "field" },
            h("span", {}, "唤醒即时回应（留空关闭）"),
            voiceWakeReply
          ),
          h("div", { class: "muted small" }, "只喊唤醒词并停一下，就用本机音色播报这句短应答提示可以说话了；一口气继续说命令时不会插嘴打断你。留空关闭。"),
          h(
            "div",
            { class: "grid", style: "grid-template-columns:1fr 1fr" },
            h("div", { class: "field" }, h("span", {}, "语音引擎"), voiceProvider.el),
            h("div", { class: "field" }, h("span", {}, "声音"), voiceEdge.el)
          ),
          h(
            "div",
            { class: "row", style: "gap:8px;flex-wrap:wrap" },
            h("button", { class: "ghost sm", onclick: () => previewVoice(voiceEdge.value) }, "试听这个声音"),
            h("span", { class: "muted small" }, "会播放一句示例，不需要开启语音。")
          ),
          h(
            "div",
            { class: "field" },
            h("span", {}, "语音回复"),
            h("label", { class: "row small", style: "height:38px;gap:8px" }, voiceSpeak, h("span", {}, "朗读助手回复"))
          ),
          h(
            "div",
            { class: "row", style: "gap:16px;flex-wrap:wrap" },
            h("label", { class: "row small", style: "gap:8px" }, voiceContinuous, h("span", {}, "连续对话（回答完继续听）")),
            h("label", { class: "row small", style: "gap:8px" }, voiceBarge, h("span", {}, "允许随时插话"))
          ),
          h("div", { class: "muted small" }, "Edge 神经语音由微软在线合成，免费但需要联网；系统语音完全离线。外放时建议戴耳机，插话会更稳。"),
          h(
            "div",
            { class: "row" },
            h("button", {
              class: "primary",
              onclick: async () => {
                try {
                  const result = await api("/api/voice/config", {
                    method: "PUT",
                    body: {
                      enabled: voiceEnabled.checked,
                      wakeWord: voiceWake.value,
                      wakeReply: voiceWakeReply.value,
                      culture: voiceLang.value,
                      autoSpeak: voiceSpeak.checked,
                      ttsProvider: voiceProvider.value,
                      edgeVoice: voiceEdge.value,
                      continuous: voiceContinuous.checked,
                      bargeIn: voiceBarge.checked
                    }
                  });
                  applyVoiceState(result);
                  toast(result.running ? "语音已开启，正在监听" : "语音设置已保存");
                } catch (err) {
                  toast(err.message, true);
                }
              }
            }, "保存语音设置")
          ),
          h(
            "div",
            { class: "card", style: "display:grid;gap:10px;background:var(--surface-2)" },
            h("div", { style: "font-weight:650" }, "文字相似度（实验，非声纹）"),
            h("div", { class: "muted small" }, "只比较两段文字的词面相似度，不能识别说话人，也不会过滤唤醒或命令；仅用于手动校验。真正的说话人验证需要声学模型，任何情况下都不是安全边界。"),
            h("div", { class: "muted small" }, (voiceStatus == null ? void 0 : voiceStatus.voiceprintEnrolled) ? `已录入 ${voiceStatus.voiceprintSamples || 1} 次 · 阈值 ${voiceStatus.voiceprintThreshold || 0.6}` : "还没有录入声纹"),
            h(
              "div",
              { class: "row", style: "gap:8px;flex-wrap:wrap" },
              h("input", { id: "voiceprint-sample", placeholder: "读一句固定的话，例如：请用自然语速读这句话，我帮你记住我的声音。", style: "flex:1;min-width:220px" }),
              h("button", {
                class: "ghost sm",
                onclick: async (event) => {
                  const input = document.getElementById("voiceprint-sample");
                  const text = String((input == null ? void 0 : input.value) || "").trim();
                  if (text.length < 6) return toast("至少说一句完整的话（6 个字以上）", true);
                  event.currentTarget.disabled = true;
                  try {
                    const result = await api("/api/voice/voiceprint/enroll", { method: "POST", body: { text } });
                    toast(`声纹已录入（第 ${result.samples} 次）`);
                    render({ silent: true });
                  } catch (err) {
                    toast(err.message, true);
                    event.currentTarget.disabled = false;
                  }
                }
              }, "录入声纹"),
              h("button", {
                class: "ghost sm",
                onclick: async (event) => {
                  event.currentTarget.disabled = true;
                  try {
                    await api("/api/voice/voiceprint/disable", { method: "POST", body: {} });
                    toast("声纹已关闭");
                    render({ silent: true });
                  } catch (err) {
                    toast(err.message, true);
                    event.currentTarget.disabled = false;
                  }
                }
              }, "关闭声纹"),
              h("button", {
                class: "ghost sm",
                onclick: async (event) => {
                  const input = document.getElementById("voiceprint-sample");
                  const text = String((input == null ? void 0 : input.value) || "").trim();
                  if (!text) return toast("先输入一句话再校验", true);
                  event.currentTarget.disabled = true;
                  try {
                    const result = await api("/api/voice/voiceprint/verify", { method: "POST", body: { text } });
                    toast(result.checked ? `相似度 ${result.similarity}（阈值 ${result.threshold}）：${result.passed ? "通过" : "不通过"}` : `未开启/未录入（${result.reason}）`, !result.passed);
                  } catch (err) {
                    toast(err.message, true);
                  } finally {
                    event.currentTarget.disabled = false;
                  }
                }
              }, "校验相似度")
            )
          )
        )
      ]),
      only("security", [
        h(
          "details",
          { class: "harness-advanced", style: "margin-top:14px" },
          h("summary", {}, "高级：执行策略"),
          h(
            "div",
            { class: "card", style: "display:grid;gap:14px;margin-top:10px" },
            h(
              "div",
              { class: "grid", style: "grid-template-columns:1fr 1fr 1fr" },
              h("div", { class: "field" }, h("span", {}, "默认模式"), mode.el),
              h("div", { class: "field" }, h("span", {}, "白名单未命中"), onMiss.el),
              h("div", { class: "field" }, h("span", {}, "最长执行（秒）"), maxRuntime)
            ),
            h(
              "div",
              { class: "grid", style: "grid-template-columns:1fr 1fr" },
              h("div", { class: "field" }, h("span", {}, "白名单（每行一个正则）"), allow),
              h("div", { class: "field" }, h("span", {}, "危险命令黑名单"), deny)
            ),
            h("div", { class: "row" }, h("button", { class: "primary", onclick: savePolicy }, "保存策略"))
          )
        ),
        h(
          "details",
          { class: "harness-advanced", style: "margin-top:14px" },
          h("summary", {}, "高级：Agent 命令模板"),
          h(
            "div",
            { class: "card", style: "display:grid;gap:14px;margin-top:10px" },
            h("div", { class: "field" }, h("span", {}, "默认 profile"), profileName.el),
            h("div", { class: "field" }, h("span", {}, "profiles（{prompt} / {cwd} / {skill}）"), profiles),
            h("div", { class: "row" }, h("button", { class: "primary", onclick: saveAgent }, "保存模板"))
          )
        )
      ]),
      only("common", [
        h("div", { class: "section-title" }, h("h2", {}, "本机")),
        h(
          "div",
          { class: "card" },
          h(
            "dl",
            { class: "kv" },
            h("dt", {}, "设备"),
            h("dd", {}, `${config.local.deviceName} · ${config.local.platform}`),
            h("dt", {}, "模式"),
            h("dd", {}, modeLabel(config.local.mode)),
            h("dt", {}, "本机地址"),
            h("dd", { class: "mono" }, config.local.endpoint),
            ...config.local.server ? [h("dt", {}, "主机"), h("dd", { class: "mono" }, config.local.server.url || `端口 ${config.local.server.port}`)] : [],
            h("dt", {}, "版本"),
            h("dd", {}, `v${state.bootstrap.version}`)
          ),
          h(
            "div",
            { class: "row", style: "margin-top:14px" },
            h("button", { class: "sm ghost", onclick: () => desktop == null ? void 0 : desktop.openPath(config.local.home) }, "打开数据目录"),
            config.local.mode !== "client" ? h("button", { class: "sm ghost", onclick: () => openJoinPassword() }, "设置加入密码") : h("span", { class: "muted small" }, "已连主机时由主机管理")
          )
        ),
        h("div", { class: "hint-box" }, "harness.json 里的共享密钥是这个 Harness 的钥匙，不要提交到 Git、不要发给别人。")
      ]),
      only("backup", [
        h("div", { class: "section-title" }, h("h2", {}, "备份")),
        backupCard(),
        h("div", { class: "section-title", style: "margin-top:22px" }, h("h2", {}, "文件历史")),
        fileHistoryNode
      ]),
      only("backup", [
        h("div", { class: "section-title" }, h("h2", {}, "诊断")),
        diagnoseCard()
      ]),
      only("security", [
        h("div", { class: "section-title" }, h("h2", {}, "权限中心")),
        permissionCenter,
        h("div", { class: "section-title", style: "margin-top:22px" }, h("h2", {}, "安全审计")),
        auditCard()
      ]),
      only("backup", [
        h("div", { class: "section-title" }, h("h2", {}, "用量")),
        usageCard()
      ]),
      only("backup", [
        h("div", { class: "section-title" }, h("h2", {}, "软件更新")),
        updateCard()
      ]),
      only("about", [
        h("div", { class: "section-title" }, h("h2", {}, "关于")),
        h(
          "div",
          { class: "card about-card" },
          h("div", { class: "about-row" }, h("span", {}, "产品"), h("strong", {}, "NutBot（坚果助手）")),
          h("div", { class: "about-row" }, h("span", {}, "版本"), h("strong", {}, ((_j2 = state.bootstrap) == null ? void 0 : _j2.version) || "0.0.1")),
          h("div", { class: "about-row" }, h("span", {}, "你的助理"), h("strong", {}, harness.harness.profile.name || "坚果")),
          h("div", { class: "about-note" }, "开源项目，源码与问题反馈都在 GitHub。"),
          h(
            "div",
            { class: "row" },
            h("a", {
              class: "ghost sm",
              href: "https://github.com/N0tsLabs/N0tsBot",
              target: "_blank",
              rel: "noreferrer"
            }, "GitHub 仓库"),
            h("button", {
              class: "ghost sm",
              onclick: async () => {
                var _a3;
                const ok = await copy(`NutBot ${((_a3 = state.bootstrap) == null ? void 0 : _a3.version) || ""}`);
                toast(ok ? "已复制版本信息" : "复制失败", !ok);
              }
            }, "复制版本信息")
          )
        )
      ])
    );
  }
};
function personaPreview(name, persona) {
  return `你是「${name}」，用户的跨设备个人助理。
语气：${persona.tone}
边界：${persona.boundaries}${persona.systemPrompt ? `
补充要求：${persona.systemPrompt}` : ""}`;
}
function deviceName(id) {
  var _a2, _b2;
  if (!id) return "自动";
  if (id === ((_b2 = (_a2 = state.bootstrap) == null ? void 0 : _a2.device) == null ? void 0 : _b2.id)) return `${state.bootstrap.device.name}（本机）`;
  const device = state.devices.find((item) => item.id === id);
  return device ? device.name : id;
}
function taskTable(tasks) {
  return h(
    "div",
    { class: "table-wrap" },
    h(
      "table",
      {},
      h("thead", {}, h("tr", {}, h("th", {}, "状态"), h("th", {}, "任务"), h("th", {}, "设备"), h("th", {}, "时间"), h("th", {}, "耗时"))),
      h("tbody", {}, tasks.map(
        (task) => h(
          "tr",
          { class: "clickable", onclick: () => openTask(task.id, task.deviceId, Boolean(task.remote)) },
          h("td", {}, badge(task.status)),
          h("td", {}, h("div", { class: "task-hit" }, h("span", { class: "title" }, truncate(task.title, 60)), h("span", { class: "id" }, task.id))),
          h("td", { class: "muted small" }, deviceName(task.deviceId)),
          h("td", { class: "muted small" }, fmtTime(task.createdAt)),
          h("td", { class: "muted small", style: "white-space:nowrap" }, fmtDuration(task.createdAt, task.finishedAt))
        )
      ))
    )
  );
}
function confirmDialog({ title = "确认", message = "", detail = "", confirmText = "确定", cancelText = "取消", danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(value);
    };
    openModal(h(
      "div",
      { class: "confirm-box" },
      h("div", { class: "confirm-head" }, h("h3", {}, title)),
      h(
        "div",
        { class: "confirm-body" },
        message ? h("p", { class: "confirm-message" }, message) : null,
        detail ? h("p", { class: "confirm-detail" }, detail) : null
      ),
      h(
        "div",
        { class: "confirm-foot" },
        h("button", { class: "ghost", onclick: () => finish(false) }, cancelText),
        h("button", { class: danger ? "danger" : "primary", onclick: () => finish(true) }, confirmText)
      )
    ), { dismissable: true, className: "confirm-host", onClose: () => finish(false) });
    setTimeout(() => {
      var _a2;
      return (_a2 = document.querySelector(".confirm-foot button:last-child")) == null ? void 0 : _a2.focus();
    }, 30);
  });
}
function openModal(content, options = {}) {
  closeMobileSidebar();
  closeModal();
  const root = $("#modal-root");
  root.classList.remove("hidden");
  const className = `modal${options.className ? ` ${options.className}` : ""}`;
  root.replaceChildren(h("div", { class: className, onclick: (event) => event.stopPropagation() }, content));
  root.onclick = () => options.dismissable === false ? null : closeModal();
  state.modal = options;
  state.modalCleanup = options.onClose || null;
  return root;
}
function closeModal() {
  var _a2;
  const root = $("#modal-root");
  if (root.classList.contains("hidden")) return;
  (_a2 = state.modalCleanup) == null ? void 0 : _a2.call(state);
  state.modalCleanup = null;
  state.liveOpenTask = void 0;
  state.openTask = null;
  clearInterval(state.openTaskPoller);
  root.classList.add("hidden");
  root.replaceChildren();
}
async function openTask(id, deviceId, remote) {
  var _a2;
  closeModal();
  const query = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : "";
  let task;
  try {
    ({ task } = await api(`/api/tasks/${encodeURIComponent(id)}${query}`));
  } catch (err) {
    return toast(err.message, true);
  }
  const output = h("pre", { class: "log" }, task.output || (TERMINAL.includes(task.status) ? "(无输出)" : "等待输出…"));
  const duration = fmtDuration(task.createdAt, task.finishedAt);
  const statusBox = h("div", {}, badge(task.status));
  const headBadge = h("div", {}, badge(task.status));
  state.openTask = { id: task.id, deviceId: task.deviceId, remote: Boolean(remote || task.remote), outputBox: output, statusBox, headBadge };
  const actions = h("div", { class: "modal-foot" });
  if (task.status === "awaiting_approval") {
    actions.append(h("button", { class: "primary", onclick: async () => {
      await api(`/api/tasks/${task.id}/approve${query}`, { method: "POST" });
      toast("已批准");
      refreshOpen();
    } }, "批准执行"));
  }
  if (!TERMINAL.includes(task.status)) {
    actions.append(h("button", { class: "danger", onclick: async () => {
      await api(`/api/tasks/${task.id}/cancel${query}`, { method: "POST" });
      toast("已取消");
      refreshOpen();
    } }, "取消"));
  }
  actions.append(h("button", {
    class: "ghost",
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(task.output || "");
        toast("输出已复制");
      } catch (e) {
        toast("复制失败", true);
      }
    }
  }, "复制输出"));
  actions.append(h("button", { class: "ghost", onclick: closeModal }, "关闭"));
  const body = h(
    "div",
    { class: "modal-body" },
    h(
      "dl",
      { class: "kv" },
      h("dt", {}, "状态"),
      statusBox,
      h("dt", {}, "设备"),
      h("dd", {}, deviceName(task.deviceId) + (state.openTask.remote ? " · 远程" : "")),
      h("dt", {}, "执行器"),
      h("dd", {}, task.executor),
      h("dt", {}, "创建"),
      h("dd", {}, fmtTime(task.createdAt)),
      ...task.finishedAt ? [h("dt", {}, "结束"), h("dd", {}, `${fmtTime(task.finishedAt)} · exit ${(_a2 = task.exitCode) != null ? _a2 : "-"}`)] : [],
      h("dt", {}, "耗时"),
      h("dd", { style: "font-weight:600" }, duration),
      ...task.error ? [h("dt", {}, "错误"), h("dd", { style: "color:var(--red)" }, task.error)] : [],
      ...task.policy ? [h("dt", {}, "策略"), h("dd", { class: "muted small" }, `${task.policy} · ${task.policyReason || ""}`)] : [],
      ...task.command ? [h("dt", {}, "命令"), h("dd", { class: "mono small" }, task.command)] : [],
      ...task.prompt ? [h("dt", {}, "提示"), h("dd", { class: "muted small" }, truncate(task.prompt, 400))] : []
    ),
    h("div", { class: "field" }, h("span", {}, "输出"), output),
    ...Array.isArray(task.blobs) && task.blobs.length ? [h(
      "div",
      { class: "field" },
      h("span", {}, `产物（${task.blobs.length}）`),
      h(
        "div",
        { style: "display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start" },
        ...task.blobs.map((blob) => {
          const safeName = String(blob.name || "artifact");
          const src = `/api/blobs/${blob.sha}?token=${encodeURIComponent(state.token)}&v=2`;
          if (/\.(png|jpe?g|gif|webp)$/i.test(safeName)) {
            return h(
              "div",
              {},
              h("img", {
                src,
                alt: safeName,
                loading: "lazy",
                title: "点击查看大图",
                style: "max-height:200px;max-width:280px;width:auto;border-radius:8px;cursor:zoom-in",
                onclick: () => openImageViewer(src, safeName)
              }),
              h("div", { class: "muted small", style: "margin-top:4px" }, safeName)
            );
          }
          return h(
            "div",
            { class: "row", style: "gap:6px;flex-wrap:wrap" },
            h(
              "a",
              {
                class: "chat-file-item",
                href: src,
                download: safeName,
                title: `下载 ${safeName}`
              },
              h("span", { class: "chat-file-icon" }, "📎"),
              h("span", { class: "chat-file-name" }, safeName),
              h("span", { class: "muted small" }, `${Math.max(1, Math.round((Number(blob.size) || 0) / 1024))} KB`)
            ),
            /\.(txt|md|json|jsonl|log|diff|patch|csv|xml|ya?ml|js|mjs|cjs|ts|tsx|py|html|css|sh|ps1)$/i.test(safeName) ? h("button", {
              class: "sm ghost",
              onclick: async () => {
                try {
                  const text = await fetch(src).then((response) => response.text());
                  openModal(h(
                    "div",
                    { class: "modal-shell" },
                    h("div", { class: "modal-head" }, h("h3", {}, safeName)),
                    h("div", { class: "modal-body" }, h("pre", { class: "log", style: "max-height:65vh" }, text.slice(0, 2e5))),
                    h("div", { class: "modal-foot" }, h("button", { class: "ghost", onclick: closeModal }, "关闭"))
                  ));
                } catch (err) {
                  toast(err.message, true);
                }
              }
            }, "预览") : null
          );
        })
      )
    )] : [],
    h("div", { class: "field" }, h("span", {}, "事件"), h(
      "div",
      { class: "task-events mono" },
      (task.events || []).slice(-20).map((event) => {
        const offset = Math.max(0, Math.round((Date.parse(event.at) - Date.parse(task.createdAt)) / 1e3));
        return `${fmtClock(event.at)}  +${offset}s  ${event.type}`;
      }).join("\n")
    ))
  );
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("div", { style: "flex:1" }, h("h3", {}, task.title), h("div", { class: "muted small mono" }, `${task.id} · 耗时 ${duration}`)), headBadge),
    body,
    actions
  ));
  output.scrollTop = output.scrollHeight;
  if (state.openTask.remote && !TERMINAL.includes(task.status)) {
    state.openTaskPoller = setInterval(() => {
      var _a3;
      if ((_a3 = state.openTask) == null ? void 0 : _a3.remote) refreshOpen();
    }, 1800);
  }
  async function refreshOpen() {
    if (!state.openTask) return;
    try {
      const { task: latest } = await api(`/api/tasks/${encodeURIComponent(id)}${query}`);
      updateOpenTaskStatus(latest);
      if (latest.output && state.openTask.outputBox) {
        const box = state.openTask.outputBox;
        const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
        box.textContent = latest.output;
        if (atBottom) box.scrollTop = box.scrollHeight;
      }
      if (latest.status === "awaiting_approval" || !TERMINAL.includes(latest.status)) {
      }
    } catch (e) {
    }
  }
}
function updateOpenTaskStatus(task) {
  if (!state.openTask) return;
  state.openTask.statusBox.replaceChildren(badge(task.status), task.error ? h("div", { class: "small", style: "color:var(--red)" }, task.error) : "");
  state.openTask.headBadge.replaceChildren(badge(task.status));
}
function appendOutput(text) {
  var _a2;
  const box = (_a2 = state.openTask) == null ? void 0 : _a2.outputBox;
  if (!box) return;
  if (box.textContent === "等待输出…") box.textContent = "";
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
  box.append(document.createTextNode(text));
  if (atBottom) box.scrollTop = box.scrollHeight;
}
function roundtableView() {
  var _a2, _b2, _c2;
  const data = state.roundtable;
  if (!(data == null ? void 0 : data.config)) {
    return h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "row", style: "justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap" },
        h(
          "div",
          {},
          h("div", { style: "font-weight:600" }, "决策圆桌"),
          h("div", { class: "muted small", style: "margin-top:4px" }, "让多个模型独立判断、互相挑错，再由裁判收敛。")
        ),
        h("button", { class: "sm ghost", onclick: async () => {
          await refreshRoundtable();
          render({ silent: true });
        } }, "加载配置")
      )
    );
  }
  const cfg = data.config;
  const models = Array.isArray(data.models) ? data.models : [];
  if (!state.roundtableDraft) {
    state.roundtableDraft = { ...cfg, models: Array.isArray(cfg.models) ? cfg.models.map((item) => ({ ...item })) : [] };
  }
  const draft = state.roundtableDraft;
  const selectedKeys = () => new Set(draft.models.map((item) => `${item.provider}/${item.model}`));
  const selectedLabel = () => `参与模型（已选 ${draft.models.length}）`;
  const countNode = h("span", { class: "muted small" }, selectedLabel());
  const matchNode = h("span", { class: "muted small" }, models.length ? `${models.length} 个可用模型` : "没有可用模型");
  const modelSearch = h("input", {
    type: "search",
    class: "roundtable-model-search",
    placeholder: "搜索模型名称或供应商",
    autocomplete: "off"
  });
  const modelList = h("div", { class: "roundtable-config-models" });
  const toggleModel = (model, checked, input) => {
    const key = `${model.provider}/${model.model}`;
    let next = draft.models.filter((item) => `${item.provider}/${item.model}` !== key);
    if (checked) {
      if (next.length >= 6) {
        if (input) input.checked = false;
        toast("最多选 6 个参与模型", true);
        return;
      }
      next = [...next, { provider: model.provider, model: model.model, label: model.label }];
    }
    draft.models = next;
    countNode.textContent = selectedLabel();
  };
  const renderModels = () => {
    if (!models.length) {
      matchNode.textContent = "没有可用模型";
      modelList.replaceChildren(h("div", { class: "muted small roundtable-model-empty" }, "还没有配置 API Key 的模型。先到「模型」页配置供应商。"));
      return;
    }
    const query = String(modelSearch.value || "").trim().toLowerCase();
    const picked = selectedKeys();
    const visible = models.filter((model) => !query || String(model.label || model.model || "").toLowerCase().includes(query) || String(model.model || "").toLowerCase().includes(query) || String(model.providerName || model.provider || "").toLowerCase().includes(query)).sort((left, right) => {
      const leftSelected = picked.has(`${left.provider}/${left.model}`) ? 1 : 0;
      const rightSelected = picked.has(`${right.provider}/${right.model}`) ? 1 : 0;
      return rightSelected - leftSelected || String(left.label || left.model).localeCompare(String(right.label || right.model), "zh-CN");
    });
    matchNode.textContent = query ? `匹配 ${visible.length} / ${models.length}` : `${models.length} 个可用模型`;
    modelList.replaceChildren(...visible.length ? visible.map((model) => {
      const key = `${model.provider}/${model.model}`;
      return h(
        "label",
        { class: "roundtable-model-row", title: key },
        h("input", {
          type: "checkbox",
          checked: picked.has(key),
          onchange: (event) => toggleModel(model, event.target.checked, event.target)
        }),
        h("span", { class: "roundtable-model-name" }, model.label || model.model),
        h("span", { class: "roundtable-model-provider" }, model.providerName || model.provider)
      );
    }) : [h("div", { class: "muted small roundtable-model-empty" }, query ? "没有匹配的模型" : "没有可用模型")]);
  };
  modelSearch.addEventListener("input", renderModels);
  renderModels();
  const save = async () => {
    try {
      const saved = await api("/api/roundtable", {
        method: "PUT",
        body: {
          enabled: draft.enabled,
          auto: draft.auto,
          requireApproval: draft.requireApproval,
          seats: Number(draft.seats) || 2,
          rounds: Number(draft.rounds) || 1,
          maxTokensPerSeat: Number(draft.maxTokensPerSeat) || 700,
          dailyBudget: Number(draft.dailyBudget) || 0,
          models: draft.models
        }
      });
      state.roundtable = saved;
      state.roundtableDraft = null;
      toast("决策圆桌设置已保存");
      render();
    } catch (err) {
      toast(err.message, true);
    }
  };
  return h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "row", style: "justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap" },
      h(
        "div",
        {},
        h(
          "div",
          { class: "row", style: "gap:8px;align-items:center" },
          h("span", { style: "font-weight:600" }, "决策圆桌"),
          h("span", { class: "chip" }, `${models.length} 个可用模型`)
        ),
        h(
          "div",
          { class: "muted small", style: "margin-top:4px" },
          "遇到高风险、信息不足或方案冲突的决策时，让不同模型独立讨论；席位是临时的，不会创建新员工。"
        )
      ),
      h(
        "label",
        { class: "row", style: "gap:6px;align-items:center;font-size:13px" },
        h("input", {
          type: "checkbox",
          checked: draft.enabled !== false,
          onchange: (event) => {
            draft.enabled = event.target.checked;
          }
        }),
        "启用"
      )
    ),
    h(
      "div",
      { class: "roundtable-config-grid" },
      h(
        "label",
        {},
        h(
          "div",
          { class: "roundtable-models-head" },
          h("span", {}, "参与模型"),
          countNode
        ),
        modelSearch,
        h("div", { class: "roundtable-model-match" }, matchNode),
        modelList,
        h(
          "div",
          { class: "muted small", style: "margin-top:6px" },
          draft.models.length ? "讨论时会按这个顺序取前几个。" : "不选时自动挑不同供应商的模型。"
        )
      ),
      h(
        "div",
        { class: "roundtable-config-fields" },
        h(
          "label",
          {},
          h("span", {}, "席位"),
          h(
            "select",
            {
              value: String(draft.seats || 2),
              onchange: (event) => {
                draft.seats = Number(event.target.value);
              }
            },
            h("option", { value: "2" }, "2 个（方案 + 风险）"),
            h("option", { value: "3" }, "3 个（再加落地）"),
            h("option", { value: "4" }, "4 个（再加用户视角）")
          )
        ),
        h(
          "label",
          {},
          h("span", {}, "轮数"),
          h(
            "select",
            {
              value: String(draft.rounds || 1),
              onchange: (event) => {
                draft.rounds = Number(event.target.value);
              }
            },
            h("option", { value: "1" }, "1 轮（独立判断后收敛）"),
            h("option", { value: "2" }, "2 轮（互相质疑后再收敛）")
          )
        ),
        h(
          "label",
          {},
          h("span", {}, "什么时候开"),
          h(
            "select",
            {
              value: draft.auto || "high",
              onchange: (event) => {
                draft.auto = event.target.value;
              }
            },
            h("option", { value: "off" }, "只在我说「讨论一下」时"),
            h("option", { value: "ask" }, "助理先问我"),
            h("option", { value: "high" }, "高风险时自动开")
          )
        ),
        h(
          "label",
          {},
          h("span", {}, "每天 token 上限"),
          h("input", {
            type: "number",
            min: "0",
            step: "1000",
            value: String((_a2 = draft.dailyBudget) != null ? _a2 : 8e4),
            oninput: (event) => {
              draft.dailyBudget = Number(event.target.value) || 0;
            }
          })
        ),
        h(
          "label",
          { class: "row", style: "gap:6px;align-items:center;font-size:13px;margin-top:4px" },
          h("input", {
            type: "checkbox",
            checked: draft.requireApproval === true,
            onchange: (event) => {
              draft.requireApproval = event.target.checked;
            }
          }),
          "每次讨论前先问我"
        )
      )
    ),
    h(
      "div",
      { class: "row", style: "justify-content:space-between;align-items:center;gap:12px;margin-top:12px" },
      h(
        "span",
        { class: "muted small" },
        `今天已用 ${Number(((_b2 = data.usage) == null ? void 0 : _b2.tokens) || 0).toLocaleString("zh-CN")} tokens · ${Number(((_c2 = data.usage) == null ? void 0 : _c2.runs) || 0)} 次`
      ),
      h("button", { class: "sm", onclick: save }, "保存圆桌设置")
    )
  );
}
function decisionHistoryView() {
  const data = state.roundtable;
  const recent = Array.isArray(data == null ? void 0 : data.recent) ? data.recent : [];
  const rules = Array.isArray(data == null ? void 0 : data.rules) ? data.rules : [];
  if (!recent.length && !rules.length) return null;
  return h(
    "div",
    { class: "card decision-history-card" },
    h(
      "div",
      { class: "row", style: "justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap" },
      h(
        "div",
        {},
        h("div", { style: "font-weight:600" }, "最近决策"),
        h("div", { class: "muted small", style: "margin-top:4px" }, "圆桌自动决定和需要你拍板的记录；最近 8 条。")
      ),
      h("span", { class: "chip" }, `${recent.length} 条`)
    ),
    recent.length ? h("div", { class: "decision-history-list" }, ...recent.slice(0, 8).map((item) => h(
      "div",
      { class: "decision-history-row" },
      h("span", { class: `decision-state ${item.needsUser ? "ask" : "auto"}` }, item.needsUser ? "需拍板" : "已决定"),
      h(
        "div",
        { class: "decision-history-main" },
        h("div", { class: "decision-history-question" }, item.question),
        h("div", { class: "muted small decision-history-reco" }, item.recommendation || "没有明确推荐")
      ),
      h("span", { class: "muted small decision-history-time" }, fmtTime(item.at))
    ))) : h("div", { class: "muted small", style: "margin-top:10px" }, "还没有圆桌决策记录。"),
    rules.length ? h(
      "details",
      { class: "decision-rules" },
      h("summary", {}, `决策偏好 ${rules.length} 条`),
      ...rules.slice().reverse().map((rule) => h(
        "div",
        { class: "decision-rule-row" },
        h("span", { class: `decision-state ${rule.mode === "ask" ? "ask" : "auto"}` }, rule.mode === "ask" ? "先问我" : "自己定"),
        h("span", { class: "decision-rule-text" }, rule.text),
        h("button", {
          class: "link-btn",
          onclick: async () => {
            try {
              await api(`/api/decisions/rules?id=${encodeURIComponent(rule.id)}`, { method: "DELETE" });
              await refreshRoundtable();
              render();
            } catch (err) {
              toast(err.message, true);
            }
          }
        }, "删除")
      ))
    ) : null
  );
}
function modelsProvidersView(data, catalog) {
  var _a2, _b2, _c2;
  const defaultLabel = data.default ? `${((_a2 = data.defaultProvider) == null ? void 0 : _a2.name) || data.default.provider} / ${data.default.model}` : "还没有选择模型";
  const search = debounce(() => render({ silent: true }), 280);
  const favorites = (() => {
    try {
      const saved = JSON.parse(localStorage.getItem("n0ts.modelFavorites") || "[]");
      return Array.isArray(saved) ? saved.map(String) : [];
    } catch (e) {
      return [];
    }
  })();
  const onlyConfigured = localStorage.getItem("n0ts.modelConfiguredOnly") === "1";
  const queryActive = Boolean(String(state.modelQuery || "").trim());
  const providers = catalog.providers.filter((provider) => !onlyConfigured || provider.configured).sort((left, right) => {
    var _a3;
    if (queryActive) return 0;
    const configured = Number(Boolean(right.configured)) - Number(Boolean(left.configured));
    if (configured) return configured;
    const defaultProvider = (_a3 = data.default) == null ? void 0 : _a3.provider;
    const isDefault = Number(right.id === defaultProvider) - Number(left.id === defaultProvider);
    if (isDefault) return isDefault;
    const favorite = Number(favorites.includes(right.id)) - Number(favorites.includes(left.id));
    if (favorite) return favorite;
    const popular = (Number(left.popularRank) || 999) - (Number(right.popularRank) || 999);
    if (popular) return popular;
    const recommended = (Number(left.recommendedRank) || 100) - (Number(right.recommendedRank) || 100);
    if (recommended) return recommended;
    return String(left.name || left.id).localeCompare(String(right.name || right.id), "zh-CN");
  });
  const list = providers.slice(0, queryActive ? 40 : 60);
  if (state.modelFocus) {
    setTimeout(() => {
      const input = $("#models-search");
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
      state.modelFocus = false;
    }, 0);
  }
  const toggleFavorite = (id) => {
    const index = favorites.indexOf(id);
    if (index >= 0) favorites.splice(index, 1);
    else favorites.unshift(id);
    localStorage.setItem("n0ts.modelFavorites", JSON.stringify(favorites.slice(0, 50)));
    render({ silent: true });
  };
  const toggleConfigured = () => {
    const next = localStorage.getItem("n0ts.modelConfiguredOnly") !== "1";
    localStorage.setItem("n0ts.modelConfiguredOnly", next ? "1" : "0");
    render({ silent: true });
  };
  return h(
    "div",
    {},
    h(
      "div",
      { class: "card", style: "display:flex;align-items:center;gap:14px;flex-wrap:wrap" },
      h(
        "div",
        { style: "flex:1" },
        h("div", { class: "muted small" }, "默认模型 · 主助理与杂务"),
        h("div", { style: "font-size:16px;font-weight:600;margin-top:4px" }, defaultLabel)
      ),
      h("button", { class: "sm", onclick: () => testDefaultModel(data) }, "测试连接"),
      h("button", { class: "sm ghost", onclick: () => openProviderPicker() }, "更换模型")
    ),
    UI.sectionTitle("供应商", {
      actions: [h("button", { class: "ghost sm", onclick: openCustomProvider }, "＋ 自定义供应商")]
    }),
    h(
      "div",
      { class: "toolbar" },
      h("input", {
        id: "models-search",
        placeholder: "搜索供应商或模型，例如 deepseek / gpt / claude",
        value: state.modelQuery,
        oninput: (event) => {
          state.modelQuery = event.target.value;
          state.modelFocus = true;
          search();
        }
      }),
      h("span", { class: "muted small" }, queryActive ? `匹配 ${(_b2 = catalog.total) != null ? _b2 : list.length} 个，显示前 ${list.length} 个` : `${(_c2 = catalog.total) != null ? _c2 : list.length} 个供应商 · 目录 ${catalog.updatedAt ? catalog.updatedAt.slice(0, 10) : ""}`),
      h("button", {
        class: `ghost sm${onlyConfigured ? " active" : ""}`,
        onclick: toggleConfigured
      }, onlyConfigured ? "显示全部" : "只看已配置")
    ),
    h(
      "div",
      { class: "card pad-none" },
      list.length ? list.map(
        (provider) => h(
          "div",
          { class: "provider-row", onclick: () => openProviderDialog(provider.id) },
          h(
            "div",
            { style: "min-width:0" },
            h(
              "div",
              { class: "row", style: "gap:6px;flex-wrap:wrap" },
              h("span", { style: "font-weight:600" }, provider.name),
              provider.recommended ? h("span", { class: "chip" }, "推荐") : null,
              provider.costHint ? h("span", { class: "chip" }, `成本 ${provider.costHint}`) : null
            ),
            h("div", { class: "muted small" }, `${provider.modelCount} 个模型${provider.custom ? " · 自定义" : ""}`)
          ),
          h(
            "div",
            { class: "provider-meta" },
            provider.configured ? h("span", { class: "badge succeeded" }, "已配置") : null,
            provider.hasKey ? h("span", { class: "chip" }, provider.keyHint) : null,
            h("button", {
              class: `ghost sm${favorites.includes(provider.id) ? " active" : ""}`,
              title: favorites.includes(provider.id) ? "取消收藏" : "收藏",
              onclick: (event) => {
                event.stopPropagation();
                toggleFavorite(provider.id);
              }
            }, favorites.includes(provider.id) ? "★" : "☆"),
            h("span", { class: "muted" }, "›")
          )
        )
      ) : h("div", { class: "empty" }, "没有匹配的供应商")
    ),
    UI.sectionTitle("实时请求", { sub: "本机进程内正在发生的模型调用" }),
    h("div", { id: "model-requests-panel" }, modelRequestsPanel()),
    h(
      "p",
      { class: "muted small", style: "margin-top:12px" },
      "不预设并发上限，也不限制员工开多少任务。供应商返回并发/限流错误时，自动退避并把后续请求排队；任务不会因此失败。"
    )
  );
}
function modelRequestsPanel() {
  var _a2, _b2;
  const snapshot = state.modelRequests || { models: {}, active: [], scope: "local" };
  const options = ((_a2 = state.chat.quickModels) == null ? void 0 : _a2.options) || [];
  const labels = /* @__PURE__ */ new Map();
  for (const option of options) labels.set(`${option.provider}/${option.model}`, option.name || option.model);
  if ((_b2 = state.chat.quickModels) == null ? void 0 : _b2.default) {
    const key = `${state.chat.quickModels.default.provider}/${state.chat.quickModels.default.model}`;
    if (!labels.has(key)) labels.set(key, state.chat.quickModels.default.model);
  }
  const keys = /* @__PURE__ */ new Set([...labels.keys(), ...Object.keys(snapshot.models || {})]);
  const rows = [...keys].map((key) => {
    var _a3;
    const item = ((_a3 = snapshot.models) == null ? void 0 : _a3[key]) || { active: [], lastLimitAt: "", lastLimitError: "" };
    const active2 = Array.isArray(item.active) ? item.active.length : 0;
    const recent = Number(item.cooldownMs) > 0 || item.lastLimitAt && Date.now() - Date.parse(item.lastLimitAt) < 2e4;
    const status = recent ? UI.badge("自动退避", "queued") : active2 ? UI.badge("请求中", "running") : UI.badge("正常", "succeeded");
    return h(
      "tr",
      {},
      h(
        "td",
        {},
        h("div", { style: "font-weight:600" }, labels.get(key) || key.split("/").pop()),
        h("div", { class: "muted small mono" }, key)
      ),
      h("td", { class: "mono" }, String(active2)),
      h("td", { class: "muted small" }, item.lastLimitAt ? fmtTime(item.lastLimitAt) : "—"),
      h("td", {}, status)
    );
  });
  const active = (snapshot.active || []).slice().sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  const scope = snapshot.scope === "local" ? "本机实时" : "实时";
  return h(
    "div",
    {},
    h(
      "div",
      { class: "card pad-none" },
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          {},
          h("thead", {}, h(
            "tr",
            {},
            h("th", {}, "模型"),
            h("th", {}, "当前"),
            h("th", {}, "最近限流"),
            h("th", {}, "状态")
          )),
          h("tbody", {}, rows.length ? rows : h("tr", {}, h("td", { colspan: "4" }, h("div", { class: "empty" }, "还没有配置模型"))))
        )
      )
    ),
    h(
      "div",
      { class: "row", style: "margin:12px 0 8px" },
      h("span", { class: "badge" }, scope),
      h("span", { class: "muted small" }, `${active.length} 个请求正在执行`)
    ),
    h(
      "div",
      { class: "card pad-none" },
      active.length ? active.map((request) => {
        var _a3;
        const owner = (((_a3 = state.team) == null ? void 0 : _a3.employees) || []).find((item) => item.name === request.employee);
        return h(
          "div",
          { class: "req-row", style: "display:flex;align-items:center;gap:11px;padding:11px 16px;border-bottom:1px solid var(--line-soft)" },
          UI.avatar({ name: request.employee || "主助理", avatar: (owner == null ? void 0 : owner.avatar) || (request.employee ? "" : "🤖"), color: (owner == null ? void 0 : owner.color) || "#949494", size: "sm" }),
          h(
            "div",
            { style: "flex:1;min-width:0" },
            h("div", { style: "font-size:12.5px;font-weight:600" }, `${request.employee || "主助理"} · ${request.title || request.task || "任务"}`),
            h("div", { class: "muted small mono" }, request.key || "")
          ),
          h("span", { class: "muted small mono" }, `${Math.max(0, Math.round((request.elapsedMs || 0) / 1e3))}s`),
          UI.badge("请求中", "running")
        );
      }) : h("div", { class: "empty" }, "现在没有正在请求的模型")
    )
  );
}
function startModelRequestsPolling() {
  if (state.modelRequestsTimer) clearInterval(state.modelRequestsTimer);
  state.modelRequestsTimer = setInterval(async () => {
    if (state.route !== "models" || state.modelTab !== "providers") return;
    try {
      state.modelRequests = await api("/api/models/requests");
      const box = $("#model-requests-panel");
      if (box) box.replaceChildren(modelRequestsPanel());
    } catch (e) {
    }
  }, 3e3);
}
function teamView() {
  var _a2;
  const employees = ((_a2 = state.team) == null ? void 0 : _a2.employees) || [];
  return h(
    "div",
    {},
    UI.sectionTitle("员工与引擎分配", {
      sub: `${employees.length} 个员工 · 引擎和模型会同步到所有设备`,
      actions: [h("button", { class: "ghost sm", onclick: openHireEmployee }, "＋ 招聘员工")]
    }),
    employees.length ? h(
      "div",
      { class: "card pad-none nut-team-table" },
      h(
        "div",
        { class: "nut-team-head" },
        h("span"),
        h("span", {}, "员工"),
        h("span", {}, "引擎 / 模型"),
        h("span", {}, "负载"),
        h("span")
      ),
      ...employees.map(teamRow)
    ) : UI.emptyState("👥", "还没有员工。招聘一个，或者让助理根据任务需要创建。"),
    h(
      "p",
      { class: "muted small", style: "margin-top:12px" },
      "员工可以同时做多个任务；这里决定默认引擎、模型和岗位说明。外部引擎使用它自己的登录和工具，模型被供应商限流时自动排队。"
    )
  );
}
function teamRow(employee) {
  var _a2, _b2;
  const workload = employee.workload || {};
  const running = Number(workload.running) || 0;
  const queued = Number(workload.queued) || 0;
  const review = Number(workload.review) || 0;
  const status = queued ? { text: `${running} 进行 · ${queued} 排队`, tone: "queued" } : running ? { text: `${running} 进行中`, tone: "running" } : review ? { text: `${review} 待验收`, tone: "review" } : { text: "空闲", tone: "idle" };
  const modelLabel = employee.modelLabel || ((_a2 = employee.model) == null ? void 0 : _a2.label) || (employee.modelTier === "cheap" ? "便宜档（自动挑）" : "跟随默认模型");
  const modelDetail = ((_b2 = employee.model) == null ? void 0 : _b2.provider) ? `${employee.model.provider} · ${employee.model.model}` : employee.modelTier === "cheap" ? "优先从已配置模型里挑便宜档" : "跟随主助理模型";
  return h(
    "div",
    {
      class: "nut-team-row",
      onclick: () => openEmployeeDialog(employee.id)
    },
    UI.avatar({ name: employee.name, avatar: employee.avatar, color: employee.color }),
    h(
      "div",
      { style: "min-width:0" },
      h(
        "div",
        { class: "nut-team-title" },
        h("b", {}, employee.name),
        h("span", { class: "chip" }, employee.role),
        employee.builtin ? h("span", { class: "badge" }, "内置") : null,
        employee.modelTier === "cheap" ? h("span", { class: "chip" }, "便宜档") : null,
        employee.enabled === false ? UI.badge("已停用", "idle") : null
      ),
      h("div", { class: "muted small" }, employee.whenToUse || "—")
    ),
    h(
      "div",
      { class: "nut-team-model" },
      h(
        "div",
        { class: "row", style: "gap:6px;flex-wrap:wrap" },
        UI.engineBadge(employee.engine && employee.engine !== "auto" ? employee.engine : "builtin", {
          label: employee.engineLabel || (employee.engine === "auto" ? "自动" : "内置"),
          size: 14
        }),
        UI.modelChip(modelLabel, {
          tone: queued ? "is-full" : "",
          onclick: (event) => {
            event.stopPropagation();
            openEmployeeDialog(employee.id, "model");
          }
        })
      ),
      h("div", { class: "muted small" }, `${modelDetail}${employee.engineModel ? ` · 引擎模型 ${employee.engineModel}` : ""}`)
    ),
    h("div", { class: "nut-team-status" }, UI.badge(status.text, status.tone)),
    h(
      "div",
      { class: "nut-team-actions" },
      h("button", {
        class: "ghost sm",
        onclick: (event) => {
          event.stopPropagation();
          openEmployeeDialog(employee.id);
        }
      }, "编辑")
    )
  );
}
function employeeModelOptions() {
  var _a2;
  const options = ((_a2 = state.chat.quickModels) == null ? void 0 : _a2.options) || [];
  const seen = /* @__PURE__ */ new Set();
  return options.filter((item) => {
    const key = `${item.provider}::${item.model}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function employeeModelSelect(value = "__default__") {
  const options = employeeModelOptions();
  const known = value === "__default__" || options.some((item) => `${item.provider}::${item.model}` === value);
  const fallback = !known && value.includes("::") ? h("option", { value, selected: true }, value.split("::").slice(1).join("::")) : null;
  return h(
    "select",
    {},
    h("option", { value: "__default__", selected: value === "__default__" }, "跟随默认模型"),
    fallback,
    ...options.map((item) => h("option", {
      value: `${item.provider}::${item.model}`,
      selected: value === `${item.provider}::${item.model}`
    }, `${item.providerName || item.provider} · ${item.name || item.model}`))
  );
}
function modelValueToBinding(value, label = "") {
  if (!value || value === "__default__") return null;
  const [provider, model] = String(value).split("::");
  if (!provider || !model) return null;
  const option = employeeModelOptions().find((item) => item.provider === provider && item.model === model);
  return { provider, model, label: label || (option == null ? void 0 : option.name) || model };
}
async function openEmployeeDialog(id, initialTab = "basic") {
  var _a2, _b2, _c2, _d2, _e2, _f2, _g2, _h2;
  const employee = (((_a2 = state.team) == null ? void 0 : _a2.employees) || []).find((item) => item.id === id);
  if (!employee) return;
  const tools = Array.isArray(employee.tools) ? [...employee.tools] : null;
  const selectedModel = ((_b2 = employee.model) == null ? void 0 : _b2.provider) && ((_c2 = employee.model) == null ? void 0 : _c2.model) ? `${employee.model.provider}::${employee.model.model}` : "__default__";
  const name = h("input", { value: employee.name, autocomplete: "off" });
  const role = h("input", { value: employee.role, autocomplete: "off" });
  const avatar = h("input", { value: employee.avatar || "", maxlength: "4" });
  const color = h("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(employee.color || "") ? employee.color : "#aaaaaa" });
  const whenToUse = h("input", { value: employee.whenToUse || "" });
  const instructions = h("textarea", { rows: "6" }, employee.instructions || "");
  const model = employeeModelSelect(selectedModel);
  const workerOptions = ((_d2 = state.workerOptions) == null ? void 0 : _d2.length) ? state.workerOptions : [{ id: "builtin", name: "内置执行器", builtin: true, available: true }];
  const engine = h(
    "select",
    {},
    h("option", { value: "auto", selected: (employee.engine || "auto") === "auto" }, "自动（跟随任务/设置）"),
    h("option", { value: "builtin", selected: employee.engine === "builtin" }, "内置执行器"),
    ...workerOptions.filter((worker) => !worker.builtin).map((worker) => h("option", {
      value: worker.id,
      selected: employee.engine === worker.id,
      disabled: !worker.available
    }, `${worker.name}${shortWorkerVersion(worker.version) ? ` ${shortWorkerVersion(worker.version)}` : ""}${worker.available ? "" : "（未安装/未启用）"}`))
  );
  const engineModel = h("input", {
    value: employee.engineModel || "",
    placeholder: "留空由引擎自己选，例如 sonnet / opus / gpt-5-codex"
  });
  const fallback = h(
    "select",
    {},
    h("option", { value: "none", selected: (employee.fallback || "none") === "none" }, "直接报错，不自动切换"),
    h("option", { value: "same-provider", selected: employee.fallback === "same-provider" }, "同供应商内换模型"),
    h("option", { value: "default", selected: employee.fallback === "default" }, "切到主助理模型")
  );
  const temperature = h("input", { type: "range", min: "0", max: "1", step: "0.1", value: String((_e2 = employee.temperature) != null ? _e2 : 0.2), style: "width:100%" });
  const tempValue = h("span", { class: "mono" }, String((_f2 = employee.temperature) != null ? _f2 : 0.2));
  temperature.addEventListener("input", () => {
    tempValue.textContent = temperature.value;
  });
  const maxRounds = h("input", { type: "number", min: "1", max: "60", value: String(employee.maxRounds || 20) });
  const enabled = h("input", { type: "checkbox", class: "switch", checked: employee.enabled !== false });
  if (employee.builtin) enabled.disabled = true;
  const toolCatalog = ((_h2 = (_g2 = state.team) == null ? void 0 : _g2.tools) == null ? void 0 : _h2.length) ? state.team.tools : [
    { name: "read_file", label: "读文件" },
    { name: "write_file", label: "写文件" },
    { name: "edit_file", label: "精确编辑" },
    { name: "run", label: "跑命令" },
    { name: "grep", label: "搜索内容" },
    { name: "glob", label: "找文件" },
    { name: "browser", label: "浏览器" },
    { name: "phone", label: "手机操作" },
    { name: "spawn_subagent", label: "开子 Agent" },
    { name: "memory_write", label: "写记忆" },
    { name: "mcp", label: "MCP 工具" }
  ];
  const allChecked = tools === null;
  const toolInputs = toolCatalog.map((item) => {
    const input = h("input", { type: "checkbox", value: item.name, checked: allChecked || tools.includes(item.name) });
    return { input, el: h("label", { class: "tool-check" }, input, item.label) };
  });
  const toolGrid = h("div", { class: "tool-grid" }, ...toolInputs.map((item) => item.el));
  const sections = {
    basic: h(
      "div",
      { class: "nut-form-section" },
      h(
        "div",
        { class: "grid", style: "grid-template-columns:1fr 1fr" },
        UI.field("名字", name),
        UI.field("岗位", role)
      ),
      h(
        "div",
        { class: "grid", style: "grid-template-columns:1fr 1fr" },
        UI.field("头像", avatar),
        UI.field("颜色", color)
      ),
      UI.field("什么时候用它", whenToUse, "主助理根据这句话判断该不该把任务交给它。"),
      UI.field("工作说明", instructions, "只写岗位要求、输出格式和验收习惯，不要写聊天人格。")
    ),
    model: h(
      "div",
      { class: "nut-form-section" },
      h(
        "div",
        { class: "grid", style: "grid-template-columns:1fr 1fr" },
        UI.field("执行引擎", engine, "自动：跟随任务或全局默认；外部引擎使用它自己的工具和登录。"),
        UI.field("引擎模型", engineModel, "只对 Claude Code / Codex 等外部引擎生效；留空由引擎自己选。")
      ),
      h(
        "div",
        { class: "grid", style: "grid-template-columns:1fr 1fr" },
        UI.field("内置模型", model),
        UI.field("模型不可用时", fallback)
      ),
      UI.field("温度", h("div", { class: "row", style: "gap:10px;flex-wrap:nowrap" }, temperature, tempValue), "写代码/验收建议 0.1–0.2；设计/创意可以 0.4–0.7。"),
      h(
        "div",
        { class: "row" },
        h("button", { class: "sm", onclick: () => toast("测试请求已排队（当前模型会在任务里实际调用）") }, "测试模型"),
        h("span", { class: "muted small" }, "员工绑定模型后，任务会话会优先用它；失败按「模型不可用时」处理。")
      )
    ),
    tools: h(
      "div",
      { class: "nut-form-section" },
      UI.field("这个员工能用的工具", toolGrid, "工具权限在代码里强制执行，不只是提示词。任务验收必需的工具始终保留。")
    ),
    memory: h(
      "div",
      { class: "nut-form-section" },
      h(
        "label",
        { class: "radio-line" },
        h("input", { type: "radio", name: "employee-memory", value: "shared", checked: true }),
        h("span", {}, h("b", {}, "共享全局记忆"), h("br"), h("span", { class: "muted small" }, "用户偏好、项目上下文和历史事实，所有员工共享。"))
      ),
      h(
        "label",
        { class: "radio-line", style: "opacity:.6" },
        h("input", { type: "radio", name: "employee-memory", value: "isolated", disabled: true }),
        h("span", {}, h("b", {}, "仅本员工"), h("br"), h("span", { class: "muted small" }, "当前版本统一共享记忆，独立工作记忆后续再开放。"))
      )
    ),
    advanced: h(
      "div",
      { class: "nut-form-section" },
      h(
        "label",
        { class: "row", style: "gap:10px;padding:10px 12px;border:1px solid var(--line-soft);border-radius:10px;background:var(--surface-2)" },
        enabled,
        h("span", {}, "启用这个员工"),
        h("span", { class: "muted small", style: "margin-left:auto" }, employee.builtin ? "内置执行员工始终启用" : "停用后不再接新任务，已有任务继续")
      ),
      UI.field("默认最多轮次", maxRounds),
      h("div", { class: "persona-preview" }, "不预设并发上限；员工可以同时接多个任务。供应商限流时自动排队和退避。")
    )
  };
  const tabIds = ["basic", "model", "tools", "memory", "advanced"];
  const tabLabels = { basic: "基本", model: "模型", tools: "工具", memory: "记忆", advanced: "高级" };
  let activeTab = tabIds.includes(initialTab) ? initialTab : "basic";
  const tabBar = UI.tabs(tabIds.map((id2) => ({ id: id2, label: tabLabels[id2] })), activeTab, (id2) => {
    activeTab = id2;
    showTab();
  });
  const body = h("div", { class: "modal-body" }, ...tabIds.map((id2) => sections[id2]));
  const showTab = () => {
    tabBar.querySelectorAll("button").forEach((button) => {
      button.classList.toggle("active", button.textContent === tabLabels[activeTab]);
    });
    tabIds.forEach((id2) => {
      sections[id2].classList.toggle("hidden", id2 !== activeTab);
    });
  };
  showTab();
  const save = h("button", { class: "primary", onclick: async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "保存中…";
    try {
      const checkedTools = toolInputs.filter((item) => item.input.checked).map((item) => item.input.value);
      const allNames = toolCatalog.map((item) => item.name);
      const toolsValue = checkedTools.length === allNames.length ? null : checkedTools;
      await api("/api/team/update", {
        method: "POST",
        body: {
          id: employee.id,
          name: name.value,
          role: role.value,
          avatar: avatar.value,
          color: color.value,
          whenToUse: whenToUse.value,
          instructions: instructions.value,
          model: modelValueToBinding(model.value),
          engine: engine.value,
          engineModel: engineModel.value.trim(),
          fallback: fallback.value,
          temperature: Number(temperature.value),
          tools: toolsValue,
          maxRounds: Number(maxRounds.value) || 20,
          enabled: enabled.checked
        }
      });
      await refreshTeam();
      closeModal();
      render({ silent: true });
      toast(`${name.value} 的资料已保存`);
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = "保存";
      }
    }
  } }, "保存");
  openModal(h(
    "div",
    { class: "modal-shell" },
    h(
      "div",
      { class: "modal-head" },
      h(
        "div",
        { style: "flex:1;min-width:0" },
        h("h3", {}, `编辑员工 · ${employee.name}`),
        h("div", { class: "muted small" }, `${employee.role} · ${employee.builtin ? "内置员工" : "自定义员工"} · 改动对之后开始的任务生效`)
      ),
      h("button", { class: "ghost sm", onclick: closeModal }, "关闭")
    ),
    h("div", { style: "padding:0 24px" }, tabBar),
    body,
    h(
      "div",
      { class: "modal-foot" },
      employee.builtin ? h("span", { class: "muted small", style: "margin-right:auto" }, "内置员工不能删除，可以改模型和提示词。") : h("button", { class: "danger", onclick: async () => {
        const ok = await confirmDialog({ title: "停用员工", message: `停用「${employee.name}」？已有任务会继续。`, confirmText: "停用" });
        if (!ok) return;
        try {
          await api("/api/team/update", { method: "POST", body: { id: employee.id, enabled: false } });
          await refreshTeam();
          closeModal();
          render({ silent: true });
          toast(`${employee.name} 已停用`);
        } catch (err) {
          toast(err.message, true);
        }
      } }, "停用员工"),
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      save
    )
  ));
}
async function refreshTeam() {
  const data = await api("/api/team").catch(() => null);
  if (data) state.team = { ...data, loaded: true };
  return state.team;
}
async function openHireEmployee() {
  var _a2, _b2, _c2, _d2, _e2;
  await refreshTeam();
  const presets = ((_a2 = state.team) == null ? void 0 : _a2.presets) || [];
  let presetId = ((_b2 = presets.find((item) => item.id === "designer")) == null ? void 0 : _b2.id) || ((_c2 = presets[0]) == null ? void 0 : _c2.id) || "general";
  const presetById = () => presets.find((item) => item.id === presetId) || presets[0] || {};
  let name = presetById().name || presetById().label || "新员工";
  let role = presetById().role || "通用";
  let whenToUse = presetById().whenToUse || "";
  let modelValue = ((_d2 = presetById().model) == null ? void 0 : _d2.provider) && ((_e2 = presetById().model) == null ? void 0 : _e2.model) ? `${presetById().model.provider}::${presetById().model.model}` : "__default__";
  const renderHire = () => {
    const preset = presetById();
    const nameInput = h("input", { value: name, autocomplete: "off", oninput: (event) => {
      name = event.target.value;
    } });
    const roleInput = h("input", { value: role, autocomplete: "off", oninput: (event) => {
      role = event.target.value;
    } });
    const whenInput = h("input", { value: whenToUse, oninput: (event) => {
      whenToUse = event.target.value;
    } });
    const modelSelect = employeeModelSelect(modelValue);
    modelSelect.addEventListener("change", () => {
      modelValue = modelSelect.value;
    });
    const cards = h(
      "div",
      { class: "radio-cards", style: "grid-template-columns:1fr 1fr" },
      ...presets.map((item) => h(
        "button",
        {
          type: "button",
          class: `radio-card${item.id === presetId ? " active" : ""}`,
          onclick: () => {
            presetId = item.id;
            name = item.name || item.label || "新员工";
            role = item.role || "通用";
            whenToUse = item.whenToUse || "";
            modelValue = "__default__";
            closeModal();
            renderHire();
          }
        },
        h("strong", {}, `${item.avatar || ""} ${item.label || item.role}`),
        h("span", {}, item.whenToUse || "")
      ))
    );
    openModal(h(
      "div",
      { class: "modal-shell" },
      h(
        "div",
        { class: "modal-head" },
        h("div", { style: "flex:1" }, h("h3", {}, "招聘员工"), h("div", { class: "muted small" }, "先选岗位模板，创建后还能改提示词、工具和模型。")),
        h("button", { class: "ghost sm", onclick: closeModal }, "关闭")
      ),
      h(
        "div",
        { class: "modal-body" },
        UI.field("岗位模板", cards),
        h("div", { class: "grid", style: "grid-template-columns:1fr 1fr" }, UI.field("名字", nameInput), UI.field("岗位", roleInput)),
        h("div", { class: "grid", style: "grid-template-columns:1fr 1fr" }, UI.field("默认模型", modelSelect), UI.field("什么时候用它", whenInput)),
        h("div", { class: "persona-preview" }, preset.instructions || "创建后可以继续编辑岗位说明。")
      ),
      h(
        "div",
        { class: "modal-foot" },
        h("button", { class: "ghost", onclick: closeModal }, "取消"),
        h("button", { class: "primary", onclick: async (event) => {
          var _a3, _b3;
          const button = event.currentTarget;
          button.disabled = true;
          button.textContent = "创建中…";
          try {
            const created = await api("/api/team", {
              method: "POST",
              body: {
                preset: presetId,
                name: nameInput.value,
                role: roleInput.value,
                whenToUse: whenInput.value,
                model: modelValueToBinding(modelSelect.value)
              }
            });
            await refreshTeam();
            closeModal();
            render({ silent: true });
            toast(`${((_a3 = created.employee) == null ? void 0 : _a3.name) || nameInput.value} 已加入团队`);
            if ((_b3 = created.employee) == null ? void 0 : _b3.id) openEmployeeDialog(created.employee.id);
          } catch (err) {
            toast(err.message, true);
          } finally {
            if (button.isConnected) {
              button.disabled = false;
              button.textContent = "创建员工";
            }
          }
        } }, "创建员工")
      )
    ));
  };
  renderHire();
}
function openProviderPicker() {
  state.modelQuery = "";
  render().then(() => setTimeout(() => {
    var _a2;
    return (_a2 = $("#models-search")) == null ? void 0 : _a2.focus();
  }, 60));
}
async function testDefaultModel(data) {
  if (!data.default) return toast("先选择一个模型", true);
  toast("正在测试…");
  try {
    const result = await api("/api/models/test", {
      method: "POST",
      body: { providerId: data.default.provider, model: data.default.model }
    });
    toast(`连接正常 · ${result.latencyMs}ms`);
  } catch (err) {
    toast(err.message, true);
  }
}
async function openProviderDialog(providerId) {
  var _a2;
  let provider;
  let summary;
  let list;
  try {
    const [catalog, modelsList] = await Promise.all([
      api(`/api/models/catalog?id=${encodeURIComponent(providerId)}`),
      api("/api/models")
    ]);
    list = modelsList;
    provider = catalog.providers.find((item) => item.id === providerId);
    summary = modelsList.providers.find((item) => item.id === providerId);
    if (!provider) throw new Error("供应商不存在");
  } catch (err) {
    return toast(err.message, true);
  }
  const conf = summary || {};
  const key = secretInput({
    placeholder: conf.hasKey ? `已保存 ${conf.keyHint}，留空则不修改` : "粘贴 API Key"
  });
  const base = h("input", { value: provider.baseURL || provider.api || "" });
  const models = [...provider.models || []].sort((left, right) => {
    const byName = String(left.name || left.id || "").localeCompare(String(right.name || right.id || ""), "zh-CN");
    return byName || String(left.id || "").localeCompare(String(right.id || ""));
  });
  const selected = list.default;
  let selectedModel = (selected == null ? void 0 : selected.provider) === providerId ? selected.model : "";
  if (!models.some((model) => model.id === selectedModel)) selectedModel = ((_a2 = models[0]) == null ? void 0 : _a2.id) || "";
  const modelSearch = h("input", {
    type: "search",
    class: "model-search",
    placeholder: "搜索模型名称或 ID",
    autocomplete: "off"
  });
  const modelCount = h("span", { class: "muted small" }, "");
  const modelList = h("div", { class: "model-options", role: "listbox" });
  const paintModels = () => {
    for (const node of modelList.children) {
      const active = node.dataset.id === selectedModel;
      node.classList.toggle("active", active);
      node.setAttribute("aria-selected", String(active));
    }
  };
  const renderModels = () => {
    const query = String(modelSearch.value || "").trim().toLowerCase();
    const visible = models.filter((model) => !query || String(model.name || "").toLowerCase().includes(query) || String(model.id || "").toLowerCase().includes(query));
    modelCount.textContent = query ? `匹配 ${visible.length} / ${models.length}` : `${models.length} 个模型`;
    modelList.replaceChildren(...visible.length ? visible.map((model) => h(
      "button",
      {
        type: "button",
        class: "model-option",
        role: "option",
        dataset: { id: model.id },
        onclick: () => {
          selectedModel = model.id;
          paintModels();
        }
      },
      h("span", { class: "model-option-name" }, model.name || model.id),
      h("span", { class: "model-option-id" }, model.id)
    )) : [h("div", { class: "model-empty" }, "没有匹配的模型")]);
    paintModels();
  };
  modelSearch.addEventListener("input", renderModels);
  renderModels();
  requestAnimationFrame(() => {
    var _a3;
    return (_a3 = modelList.querySelector(".active")) == null ? void 0 : _a3.scrollIntoView({ block: "nearest" });
  });
  const status = h("span", { class: "muted small" }, "");
  const test = async () => {
    status.textContent = "测试中…";
    try {
      const result = await api("/api/models/test", {
        method: "POST",
        body: { providerId, apiKey: key.input.value || void 0, model: selectedModel }
      });
      status.textContent = `连接正常 · ${result.latencyMs}ms`;
      status.style.color = "var(--green)";
    } catch (err) {
      status.textContent = err.message;
      status.style.color = "var(--red)";
    }
  };
  const save = async () => {
    if (!key.input.value.trim() && !conf.hasKey) return toast("请先填写 API Key", true);
    try {
      await api("/api/models", {
        method: "PUT",
        body: {
          provider: {
            id: providerId,
            name: provider.name,
            baseURL: base.value.trim(),
            custom: Boolean(provider.custom),
            ...key.input.value.trim() ? { apiKey: key.input.value.trim() } : {},
            ...provider.custom && models.length ? { models } : {}
          },
          makeDefault: { model: selectedModel }
        }
      });
      closeModal();
      toast("已保存并设为默认模型");
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  const hintLinks = [
    conf.keyUrl ? h("a", { href: conf.keyUrl, target: "_blank", rel: "noreferrer" }, "去获取 API Key") : null,
    conf.pricingUrl && conf.pricingUrl !== conf.keyUrl ? h("a", { href: conf.pricingUrl, target: "_blank", rel: "noreferrer" }, "查看价格") : null
  ].filter(Boolean);
  openModal(h(
    "div",
    { class: "modal-shell" },
    h(
      "div",
      { class: "modal-head" },
      h("div", { style: "flex:1" }, h("h3", {}, provider.name), h("div", { class: "muted small" }, provider.id)),
      conf.configured ? h("span", { class: "badge succeeded" }, "已配置") : null
    ),
    h(
      "div",
      { class: "modal-body" },
      conf.recommended || conf.costHint || hintLinks.length ? h(
        "div",
        { class: "hint-box provider-hint" },
        h(
          "div",
          { class: "row", style: "gap:6px;flex-wrap:wrap" },
          conf.recommended ? h("span", { class: "chip" }, "推荐") : null,
          conf.costHint ? h("span", { class: "chip" }, `成本 ${conf.costHint}`) : null
        ),
        hintLinks.length ? h("div", { class: "hint-links" }, ...hintLinks) : null
      ) : null,
      h("div", { class: "field" }, h("span", {}, "API Key"), key.el),
      h("div", { class: "field" }, h("span", {}, "接口地址"), base),
      h(
        "div",
        { class: "field" },
        h("div", { class: "field-head" }, h("span", {}, "模型"), modelCount),
        modelSearch,
        h("div", { class: "model-picker" }, modelList)
      ),
      h("div", { class: "row" }, h("button", { class: "sm", onclick: test }, "测试连接"), status),
      provider.doc ? h("div", { class: "hint-box" }, "文档：", h("a", { href: provider.doc, target: "_blank", rel: "noreferrer" }, provider.doc)) : null
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: save }, "保存并设为默认")
    )
  ));
}
function openCustomProvider() {
  const name = h("input", { placeholder: "比如：公司网关 / 本地 Ollama" });
  const base = h("input", { placeholder: "https://api.example.com/v1" });
  const key = secretInput({ placeholder: "API Key（本地服务可留空）" });
  const modelId = h("input", { placeholder: "模型 ID，例如 llama3.1" });
  const kind = menuSelect({
    value: "openai",
    options: [
      { value: "openai", label: "OpenAI 兼容（大多数）" },
      { value: "anthropic", label: "Anthropic 原生" },
      { value: "google", label: "Google Gemini" }
    ]
  });
  const submit = async () => {
    if (!name.value.trim()) return toast("给供应商起个名字", true);
    if (!base.value.trim()) return toast("填写接口地址", true);
    if (!modelId.value.trim()) return toast("填写模型 ID", true);
    try {
      await api("/api/models", {
        method: "PUT",
        body: {
          provider: {
            id: `custom_${Date.now().toString(36)}`,
            name: name.value.trim(),
            baseURL: base.value.trim(),
            kind: kind.value,
            custom: true,
            ...key.input.value.trim() ? { apiKey: key.input.value.trim() } : {},
            models: [{ id: modelId.value.trim(), name: modelId.value.trim() }]
          },
          makeDefault: { model: modelId.value.trim() }
        }
      });
      closeModal();
      toast("自定义供应商已保存");
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "自定义供应商")),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "field" }, h("span", {}, "名称"), name),
      h("div", { class: "field" }, h("span", {}, "接口地址"), base),
      h("div", { class: "field" }, h("span", {}, "API Key"), key.el),
      h("div", { class: "field" }, h("span", {}, "模型 ID"), modelId),
      h("div", { class: "field" }, h("span", {}, "协议"), kind.el),
      h("div", { class: "hint-box" }, "OpenAI 兼容：地址填到 /v1 或根路径均可，程序会自动尝试 /chat/completions。本地 Ollama 用 http://127.0.0.1:11434/v1。")
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: submit }, "保存")
    )
  ));
  name.focus();
}
function openJoinPassword() {
  var _a2, _b2;
  const enabled = Boolean((_b2 = (_a2 = state.bootstrap) == null ? void 0 : _a2.harness) == null ? void 0 : _b2.joinEnabled);
  const input = h("input", { type: "password", placeholder: enabled ? "新密码（至少 12 位）" : "密码（至少 12 位）", autocomplete: "new-password" });
  const generate = () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    const bytes = new Uint8Array(20);
    crypto.getRandomValues(bytes);
    input.value = [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
    input.type = "text";
  };
  const submit = async () => {
    var _a3;
    const password = input.value;
    if (!password) return toast("密码不能为空", true);
    if (password.length < 12) return toast("加入密码至少 12 位", true);
    try {
      await api("/api/security/join-password", { method: "POST", body: { password, reset: enabled } });
      if ((_a3 = state.bootstrap) == null ? void 0 : _a3.harness) state.bootstrap.harness.joinEnabled = true;
      closeModal();
      toast(enabled ? "密码已修改" : "密码已设置");
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") submit();
  });
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, enabled ? "修改密码" : "设置密码")),
    h(
      "div",
      { class: "modal-body" },
      h(
        "p",
        { class: "muted", style: "margin:0" },
        enabled ? "改完后，新设备要用新密码加入；已加入的设备不受影响。" : "设置后，同一网络的新设备会发现这台电脑，输入密码就能加入。"
      ),
      h("div", { class: "field" }, h("span", {}, "密码"), input),
      h("div", { class: "hint-box" }, "密码不会明文保存；至少 12 位，建议点「生成」用随机长密码。")
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: generate }, "生成"),
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: submit }, enabled ? "保存新密码" : "设置密码")
    )
  ));
  setTimeout(() => input.focus(), 30);
}
function openRoleForm(device) {
  var _a2;
  const current = ((_a2 = (state.deviceRoles.roles || []).find((item) => item.id === device.id)) == null ? void 0 : _a2.role) || "full";
  const options = (state.deviceRoles.options || []).length ? state.deviceRoles.options : [
    { role: "full", label: "完全权限" },
    { role: "member", label: "普通成员" },
    { role: "read", label: "只读" }
  ];
  const select = h("select", {}, ...options.map((item) => h("option", { value: item.role, selected: item.role === current }, item.label)));
  const submit = async () => {
    var _a3;
    try {
      await api("/api/device-roles", { method: "POST", body: { deviceId: device.id, role: select.value } });
      closeModal();
      toast(`「${device.name}」权限已设为 ${((_a3 = options.find((item) => item.role === select.value)) == null ? void 0 : _a3.label) || select.value}`);
      await refreshDevices();
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, `「${device.name}」的权限角色`)),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "field" }, h("span", {}, "权限角色"), select),
      h("div", { class: "hint-box" }, "完全权限：可以操作其它设备、修改共享配置和处理审批。普通成员：可以对话、查看和操作自己的工作区，但不能跨设备遥控或改共享配置。只读：只能对话和查看。")
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: submit }, "保存")
    )
  ));
}
const PERSONA_PRESETS = {
  concise: {
    label: "简洁直接",
    tone: "简洁、直接，先给结论再给理由",
    warmth: "neutral",
    boundaries: "不替用户做不可逆的决定；不确定时先问；执行有副作用的操作前说明影响",
    systemPrompt: ""
  },
  warm: {
    label: "温和陪伴",
    tone: "温和、耐心，像熟悉的朋友一样说话",
    warmth: "warm",
    boundaries: "先理解再建议；不评判；不强行安慰",
    systemPrompt: "可以自然关心对方的状态，不必每句都回到任务。"
  },
  professional: {
    label: "专业严谨",
    tone: "专业、严谨，给依据、边界和下一步",
    warmth: "professional",
    boundaries: "区分事实与推测；不确定就明确说不确定",
    systemPrompt: ""
  },
  witty: {
    label: "幽默一点",
    tone: "轻松、有幽默感，但不过度",
    warmth: "warm",
    boundaries: "玩笑适可而止；正事不含糊",
    systemPrompt: "偶尔开个玩笑或自嘲，但不要硬抖机灵。"
  }
};
function editDevice(device) {
  const isSelf = Boolean(device.self);
  const name = h("input", { value: device.name });
  const submit = async () => {
    var _a2;
    try {
      await api(`/api/devices/${device.id}`, {
        method: "PATCH",
        body: { name: name.value }
      });
      if (isSelf && ((_a2 = state.bootstrap) == null ? void 0 : _a2.device)) state.bootstrap.device.name = name.value;
      toast("已保存");
      closeModal();
      await refreshDevices();
      renderChrome();
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "重命名设备")),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "field" }, h("span", {}, "名称"), name),
      h("div", { class: "hint-box" }, "名字会同步到所有设备；地址由设备自动上报，不需要手动改。")
    ),
    h("div", { class: "modal-foot" }, h("button", { class: "ghost", onclick: closeModal }, "取消"), h("button", { class: "primary", onclick: submit }, "保存"))
  ));
}
function openNameForm(current = "") {
  const input = h("input", { value: current, placeholder: "坚果" });
  const submit = async () => {
    const name = String(input.value || "").trim();
    if (!name) {
      toast("写一个称呼", true);
      return;
    }
    try {
      await api("/api/harness", { method: "PUT", body: { identity: { userName: name } } });
      closeModal();
      toast("记住了");
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "我该怎么称呼你？")),
    h("div", { class: "modal-body" }, h("div", { class: "field" }, h("span", {}, "你的回答"), input)),
    h("div", { class: "modal-foot" }, h("button", { class: "ghost", onclick: closeModal }, "取消"), h("button", { class: "primary", onclick: submit }, "保存"))
  ));
  input.focus();
}
function openMemoryForm(prefillKey = "", current = "") {
  const isProfile = prefillKey.startsWith("profile/");
  const field = prefillKey.replace(/^profile\//, "");
  const question = isProfile ? PROFILE_QUESTIONS[field] || "想让它记住什么？" : "想让它记住什么？";
  const value = h("textarea", {
    rows: "3",
    value: current,
    placeholder: isProfile ? PROFILE_PLACEHOLDERS[field] || "" : "比如：下周三要交季度报告"
  });
  const submit = async () => {
    const text = String(value.value || "").trim();
    if (!text) {
      toast("写一句再保存", true);
      return;
    }
    try {
      if (isProfile) {
        await api("/api/memory", { method: "POST", body: { key: prefillKey, value: text, tags: ["profile"] } });
      } else {
        await api("/api/memory/remember", { method: "POST", body: { text } });
      }
      closeModal();
      toast("记住了，所有设备同步");
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, question)),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "field" }, h("span", {}, "你的回答"), value)
    ),
    h("div", { class: "modal-foot" }, h("button", { class: "ghost", onclick: closeModal }, "取消"), h("button", { class: "primary", onclick: submit }, "保存"))
  ));
  value.focus();
}
function openScheduleForm() {
  var _a2, _b2, _c2, _d2;
  const name = h("input", { placeholder: "每日构建检查" });
  const executor = h(
    "select",
    {},
    h("option", { value: "shell" }, "执行命令"),
    h("option", { value: "agent" }, "让助手执行一段提示")
  );
  const command = h("textarea", { rows: "3", placeholder: "git pull && npm run build" });
  const prompt = h("textarea", { rows: "3", placeholder: "检查今天的日程并总结…" });
  const trigger = h(
    "select",
    {},
    h("option", { value: "daily" }, "每天"),
    h("option", { value: "weekly" }, "每周"),
    h("option", { value: "every" }, "每隔一段时间"),
    h("option", { value: "once" }, "只执行一次"),
    h("option", { value: "custom" }, "自定义 cron（高级）")
  );
  const time = h("input", { type: "time", value: "09:00" });
  const date = h("input", { type: "date" });
  const weekday = h("select", {}, ["周日", "周一", "周二", "周三", "周四", "周五", "周六"].map((label, index) => h("option", { value: String(index), selected: index === 1 }, label)));
  const interval = h("input", { type: "number", min: "1", value: "2" });
  const unit = h("select", {}, h("option", { value: "hours" }, "小时"), h("option", { value: "minutes" }, "分钟"));
  const cron = h("input", { value: "0 9 * * *", placeholder: "分 时 日 月 周" });
  const randomEnabled = switchInput({});
  const randomMin = h("input", { type: "number", min: "0", max: "1440", value: "10" });
  const randomMax = h("input", { type: "number", min: "0", max: "1440", value: "30" });
  const device = h("select", {}, h("option", { value: (_b2 = (_a2 = state.bootstrap) == null ? void 0 : _a2.device) == null ? void 0 : _b2.id }, `${((_d2 = (_c2 = state.bootstrap) == null ? void 0 : _c2.device) == null ? void 0 : _d2.name) || "本机"}（本机）`), state.devices.filter((d) => !d.self && d.role !== "server").map((d) => h("option", { value: d.id }, d.name)));
  const triggerFields = h("div", { style: "display:grid;gap:10px" });
  const executorFields = h("div", { style: "display:grid;gap:10px" });
  const randomFields = h(
    "div",
    { class: "row hidden", style: "gap:8px;align-items:center" },
    h("span", { class: "muted small" }, "延迟"),
    randomMin,
    h("span", { class: "muted small" }, "到"),
    randomMax,
    h("span", { class: "muted small" }, "分钟")
  );
  const renderFields = () => {
    const kind = trigger.value;
    const parts = [];
    if (kind === "daily" || kind === "weekly" || kind === "once") {
      if (kind === "once") parts.push(h("div", { class: "field" }, h("span", {}, "日期"), date));
      parts.push(h("div", { class: "field" }, h("span", {}, "时间"), time));
    }
    if (kind === "weekly") parts.push(h("div", { class: "field" }, h("span", {}, "星期"), weekday));
    if (kind === "every") {
      parts.push(h(
        "div",
        { class: "row", style: "gap:8px;align-items:end" },
        h("div", { class: "field", style: "flex:1" }, h("span", {}, "间隔"), interval),
        h("div", { class: "field", style: "width:100px" }, h("span", {}, "单位"), unit)
      ));
    }
    if (kind === "custom") parts.push(h("div", { class: "field" }, h("span", {}, "Cron（分 时 日 月 周）"), cron));
    triggerFields.replaceChildren(...parts);
    const mode = executor.value;
    executorFields.replaceChildren(
      mode === "agent" ? h("div", { class: "field" }, h("span", {}, "提示内容"), prompt) : h("div", { class: "field" }, h("span", {}, "命令"), command)
    );
    randomFields.classList.toggle("hidden", !randomEnabled.checked);
  };
  trigger.addEventListener("change", renderFields);
  executor.addEventListener("change", renderFields);
  randomEnabled.addEventListener("change", renderFields);
  const submit = async () => {
    try {
      const kind = trigger.value;
      const once = kind === "once";
      let cronExpr = "";
      let runAt = "";
      if (once) {
        if (!date.value) return toast("选一个日期", true);
        runAt = (/* @__PURE__ */ new Date(`${date.value}T${time.value || "09:00"}:00`)).toISOString();
      } else if (kind === "daily" || kind === "weekly") {
        const [hour, minute] = String(time.value || "09:00").split(":").map(Number);
        cronExpr = `${minute || 0} ${hour || 0} * * ${kind === "weekly" ? weekday.value : "*"}`;
      } else if (kind === "every") {
        const n = Math.max(1, Number(interval.value) || 1);
        cronExpr = unit.value === "hours" ? n === 1 ? "0 * * * *" : `0 */${n} * * *` : `*/${n} * * * *`;
      } else {
        if (!cron.value.trim()) return toast("填写 cron 表达式", true);
        cronExpr = cron.value.trim();
      }
      const minimum = Math.max(0, Number(randomMin.value) || 0);
      const maximum = Math.max(minimum, Number(randomMax.value) || minimum);
      const mode = executor.value;
      await api("/api/schedules", {
        method: "POST",
        body: {
          name: name.value,
          executor: mode,
          command: mode === "shell" ? command.value : "",
          prompt: mode === "agent" ? prompt.value : "",
          cron: once ? "" : cronExpr,
          once,
          runAt,
          deviceId: device.value,
          randomEnabled: randomEnabled.checked,
          randomMinMin: minimum,
          randomMaxMin: maximum
        }
      });
      closeModal();
      toast("已创建");
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  renderFields();
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "新建定时任务")),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "field" }, h("span", {}, "名称"), name),
      h("div", { class: "field" }, h("span", {}, "做什么"), executor),
      executorFields,
      h("div", { class: "field" }, h("span", {}, "什么时候"), trigger),
      triggerFields,
      h(
        "div",
        { class: "field" },
        h("span", {}, "随机时间"),
        h("label", { class: "row small", style: "gap:8px" }, randomEnabled, h("span", {}, "在计划时间之后随机延迟"))
      ),
      randomFields,
      h("div", { class: "field" }, h("span", {}, "在哪台设备执行"), device),
      h("div", { class: "hint-box" }, "只会在选中的设备上执行；随机延迟只在循环任务上生效。设备离线时不会自动换机器。")
    ),
    h("div", { class: "modal-foot" }, h("button", { class: "ghost", onclick: closeModal }, "取消"), h("button", { class: "primary", onclick: submit }, "创建"))
  ));
}
async function saveEventRules(rules) {
  await api("/api/config", { method: "PUT", body: { eventRules: rules } });
  toast("事件规则已保存");
}
function openEventRuleForm(rule = null, rules = []) {
  var _a2;
  const current = rule || {};
  const name = h("input", { value: current.name || "", placeholder: "例如：任务失败时通知我" });
  const event = menuSelect({
    value: current.event || "task.failed",
    options: Object.entries(EVENT_LABELS_UI).map(([value, label]) => ({ value, label })),
    onChange: () => renderFields()
  });
  const action = menuSelect({
    value: current.action || "notify",
    options: [
      { value: "notify", label: "通知我" },
      { value: "task", label: "开一个任务" },
      { value: "skill", label: "运行技能" }
    ],
    onChange: () => renderFields()
  });
  const prompt = h("textarea", { rows: "4", placeholder: "可选：附加说明，或让任务做什么" }, current.prompt || "");
  const executor = menuSelect({
    value: current.executor || "agent",
    options: [{ value: "agent", label: "Agent 任务" }, { value: "shell", label: "Shell 命令" }],
    onChange: () => renderFields()
  });
  const command = h("input", { value: current.command || "", placeholder: "shell 命令，例如 npm test" });
  const skill = h("input", { value: current.skill || "", placeholder: "技能名，例如 release-check" });
  const device = menuSelect({
    value: current.deviceId || "",
    options: [{ value: "", label: "本机 / 自动" }, ...(state.devices || []).map((item) => ({ value: item.id, label: deviceLabel(item, state.devices) }))]
  });
  const cooldown = h("input", { type: "number", min: "0", max: "1440", value: String((_a2 = current.cooldownMin) != null ? _a2 : 30), style: "width:110px" });
  const fields = h("div", { style: "display:grid;gap:12px" });
  const renderFields = () => {
    fields.replaceChildren(...[
      h("div", { class: "field" }, h("span", {}, "触发事件"), event.el),
      h("div", { class: "field" }, h("span", {}, "动作"), action.el),
      h("div", { class: "field" }, h("span", {}, action.value === "notify" ? "附加说明（可选）" : "任务提示"), prompt),
      action.value === "skill" ? h("div", { class: "field" }, h("span", {}, "技能名"), skill) : action.value === "task" ? h(
        "div",
        { style: "display:grid;gap:12px" },
        h("div", { class: "field" }, h("span", {}, "执行器"), executor.el),
        executor.value === "shell" ? h("div", { class: "field" }, h("span", {}, "命令"), command) : null
      ) : null,
      action.value === "notify" ? null : h("div", { class: "field" }, h("span", {}, "在哪台设备执行"), device.el),
      h("div", { class: "field" }, h("span", {}, `最短触发间隔（分钟）`), cooldown)
    ].filter(Boolean));
  };
  event.onChange = renderFields;
  action.onChange = renderFields;
  executor.onChange = renderFields;
  renderFields();
  const submit = async () => {
    try {
      const next = {
        ...current,
        name: name.value.trim() || EVENT_LABELS_UI[event.value] || event.value,
        event: event.value,
        action: action.value,
        prompt: prompt.value.trim(),
        executor: executor.value,
        command: command.value.trim(),
        skill: skill.value.trim(),
        deviceId: device.value,
        cooldownMin: Number(cooldown.value) || 0,
        enabled: current.enabled !== false
      };
      const all = rules.some((item) => item.id === current.id) ? rules.map((item) => item.id === current.id ? next : item) : [...rules, next];
      await saveEventRules(all);
      closeModal();
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, rule ? "编辑事件规则" : "新建事件规则")),
    h(
      "div",
      { class: "modal-body", style: "display:grid;gap:12px" },
      h("div", { class: "field" }, h("span", {}, "名称"), name),
      fields,
      h("div", { class: "hint-box" }, "事件规则由大脑设备执行；同一规则在间隔内不会重复触发。")
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: submit }, "保存")
    )
  ));
}
function openSkillImport() {
  const text = h("textarea", { rows: "12", placeholder: "---\nname: my-skill\ndescription: 一句话说明\n---\n\n技能正文…" });
  const file = h("input", { type: "file", accept: ".md,.markdown,text/markdown", class: "hidden" });
  file.addEventListener("change", async () => {
    var _a2;
    const item = (_a2 = file.files) == null ? void 0 : _a2[0];
    if (!item) return;
    text.value = await item.text();
  });
  const submit = async (button) => {
    button.disabled = true;
    try {
      const result = await api("/api/skills/import", { method: "POST", body: { content: text.value } });
      closeModal();
      toast(`已导入 ${result.skill.name}`);
      state.automationTab = "skills";
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
      button.disabled = false;
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h(
      "div",
      { class: "modal-head" },
      h(
        "div",
        { style: "flex:1" },
        h("h3", {}, "导入 SKILL.md"),
        h("div", { class: "muted small" }, "支持 Agent Skills 的 YAML frontmatter：name / description / license / allowed-tools / metadata")
      )
    ),
    h(
      "div",
      { class: "modal-body", style: "display:grid;gap:10px" },
      h(
        "div",
        { class: "row" },
        h("button", { class: "sm ghost", onclick: () => file.click() }, "选择 .md 文件"),
        h("span", { class: "muted small" }, "也可以直接粘贴内容"),
        file
      ),
      text
    ),
    h(
      "div",
      { class: "modal-foot" },
      h("button", { class: "ghost", onclick: closeModal }, "取消"),
      h("button", { class: "primary", onclick: (event) => submit(event.currentTarget) }, "导入")
    )
  ));
}
async function exportSkillFile(skill) {
  try {
    const data = await api(`/api/skills/${encodeURIComponent(skill.name)}/export`);
    const blob = new Blob([data.content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${skill.name}-SKILL.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2e3);
    toast("已导出 SKILL.md");
  } catch (err) {
    toast(err.message, true);
  }
}
function openSkillForm(skill = null) {
  const name = h("input", { value: (skill == null ? void 0 : skill.name) || "", placeholder: "release-check", disabled: Boolean(skill) });
  const description = h("input", { value: (skill == null ? void 0 : skill.description) || "", placeholder: "一句话说明这个技能" });
  const executor = h("select", {}, ["agent", "shell"].map((value) => h("option", { value, selected: ((skill == null ? void 0 : skill.executor) || "agent") === value }, value)));
  const body = h("textarea", { rows: "9", placeholder: "给 agent 的提示内容…" }, (skill == null ? void 0 : skill.body) || "");
  const submit = async () => {
    try {
      await api("/api/skills", { method: "PUT", body: { name: name.value.trim(), description: description.value, executor: executor.value, body: body.value } });
      closeModal();
      await refreshSkills();
      toast("已保存");
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, skill ? "编辑技能" : "新建技能")),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "field" }, h("span", {}, "名称"), name),
      h("div", { class: "field" }, h("span", {}, "说明"), description),
      h("div", { class: "field" }, h("span", {}, "执行器"), executor),
      h("div", { class: "field" }, h("span", {}, "内容"), body)
    ),
    h("div", { class: "modal-foot" }, h("button", { class: "ghost", onclick: closeModal }, "取消"), h("button", { class: "primary", onclick: submit }, "保存"))
  ));
}
function openMcpForm() {
  const name = h("input", { placeholder: "filesystem" });
  const transport = h("select", {}, ["stdio", "http"].map((value) => h("option", { value }, value)));
  const command = h("input", { placeholder: "npx" });
  const args = h("input", { placeholder: "-y,@modelcontextprotocol/server-filesystem,/path" });
  const url = h("input", { placeholder: "https://example.com/mcp（http 类型）" });
  const submit = async () => {
    try {
      await api("/api/mcp", {
        method: "PUT",
        body: {
          name: name.value.trim(),
          transport: transport.value,
          command: transport.value === "stdio" ? command.value : "",
          args: transport.value === "stdio" ? args.value.split(",").map((item) => item.trim()).filter(Boolean) : [],
          url: transport.value === "http" ? url.value : ""
        }
      });
      closeModal();
      toast("已保存");
      render({ silent: true });
    } catch (err) {
      toast(err.message, true);
    }
  };
  openModal(h(
    "div",
    { class: "modal-shell" },
    h("div", { class: "modal-head" }, h("h3", {}, "添加 MCP 服务")),
    h(
      "div",
      { class: "modal-body" },
      h("div", { class: "field" }, h("span", {}, "名称"), name),
      h("div", { class: "field" }, h("span", {}, "类型"), transport),
      h("div", { class: "field" }, h("span", {}, "命令"), command),
      h("div", { class: "field" }, h("span", {}, "参数（逗号分隔）"), args),
      h("div", { class: "field" }, h("span", {}, "URL"), url)
    ),
    h("div", { class: "modal-foot" }, h("button", { class: "ghost", onclick: closeModal }, "取消"), h("button", { class: "primary", onclick: submit }, "保存"))
  ));
}
function debounce(fn, wait) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}
function stringify(value) {
  if (value === null || value === void 0) return "—";
  return typeof value === "string" ? value : JSON.stringify(value);
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const area = h("textarea", { style: "position:fixed;opacity:0" }, text);
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    return true;
  }
}
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeModal();
});
document.addEventListener("copy", (event) => {
  var _a2;
  const text = String(((_a2 = window.getSelection) == null ? void 0 : _a2.call(window)) || "");
  if (!text) return;
  event.preventDefault();
  void navigator.clipboard.writeText(text).catch(() => {
    const area = h("textarea", { style: "position:fixed;opacity:0" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  });
});
$("#login-form").addEventListener("submit", async (event) => {
  var _a2;
  event.preventDefault();
  const token = $("#token-input").value.trim();
  const error = $("#login-error");
  error.textContent = "";
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(((_a2 = data == null ? void 0 : data.error) == null ? void 0 : _a2.message) || "密码不正确");
    storeToken(token);
    showApp();
    const targetRoute = location.hash.slice(1) || "assistant";
    navigate(targetRoute, { push: false });
    await refreshAll();
    connectEvents();
    if (state.route === targetRoute) render({ silent: false });
  } catch (err) {
    error.textContent = err.message;
  }
});
const wizard = {
  mode: null,
  step: 0,
  busy: false,
  timer: null,
  providers: null,
  localProviders: null,
  localLoaded: false,
  providerQuery: "",
  providerModels: [],
  selectedProvider: null,
  customMode: false,
  data: {
    name: "坚果",
    userName: "",
    persona: "concise",
    deviceName: "",
    model: { providerId: "", providerName: "", apiKey: "", model: "", baseURL: "", kind: "openai", custom: false },
    join: { endpoint: "", password: "", passwordless: false },
    joinPassword: ""
  }
};
const WIZARD_STEPS = {
  local: [
    ["name", "先给它起个名字", "以后它会用这个名字介绍自己。"],
    ["nickname", "它该怎么称呼你？", "之后也可以改成别的称呼。"],
    ["persona", "你希望它是什么性格？", "之后可以随时在设置里修改。"],
    ["model", "接入一个模型", "选供应商、填 API Key；也可以先跳过。"],
    ["confirm", "准备就绪", "确认一下，马上开始。"]
  ],
  create: [
    ["name", "先给它起个名字", "以后它会用这个名字介绍自己。"],
    ["nickname", "它该怎么称呼你？", "这个昵称会随 Harness 同步到所有设备。"],
    ["join-password", "设置局域网加入密码", "只在本机使用可以留空；要让其它设备加入时再设置密码。"],
    ["persona", "你希望它是什么性格？", "之后可以随时在设置里修改。"],
    ["model", "接入一个模型", "选供应商、填 API Key；也可以先跳过。"],
    ["confirm", "准备就绪", "确认一下，马上开始。"]
  ],
  join: [
    ["discover", "找到另一台电脑", "同一局域网会自动发现；也可以手动填地址。"],
    ["password", "输入加入密码", "在另一台电脑的「设备」页设置；地址 + 密码就能加入。"],
    ["confirm", "准备加入", "确认后拉取人格、记忆与配置。"]
  ]
};
function renderWizard() {
  const card = $("#wizard-card");
  if (!card) return;
  clearInterval(wizard.timer);
  wizard.timer = null;
  if (!wizard.mode) {
    card.replaceChildren(modeStep());
    return;
  }
  const steps = WIZARD_STEPS[wizard.mode];
  const current = steps[wizard.step];
  const progress = h(
    "div",
    { class: "wizard-progress" },
    steps.map((_, index) => h("i", { class: index < wizard.step ? "done" : index === wizard.step ? "active" : "" }))
  );
  const body = wizardBody(current[0]);
  const back = h("button", {
    class: "ghost",
    onclick: () => {
      if (wizard.step === 0) {
        wizard.mode = null;
        wizard.step = 0;
      } else {
        wizard.step -= 1;
      }
      renderWizard();
    }
  }, wizard.step === 0 ? "返回" : "上一步");
  const isLast = wizard.step === steps.length - 1;
  const next = h("button", {
    class: "primary",
    disabled: wizard.busy,
    onclick: () => wizardNext(false)
  }, isLast ? "完成" : "下一步");
  const actions = h("div", { class: "wizard-actions" }, back, h("span", { class: "spacer" }));
  if (current[0] === "model") {
    actions.append(h("button", { class: "ghost", onclick: () => {
      wizard.data.model.apiKey = "";
      wizardNext(true);
    } }, "稍后配置"));
  }
  actions.append(next);
  card.replaceChildren(progress, h("h1", { class: "wizard-title" }, current[1]), h("p", { class: "wizard-sub" }, current[2]), h("div", { class: "wizard-body" }, body), actions);
  if (current[0] === "model") {
    ensureProviders().catch((err) => toast(err.message, true));
  }
  if (current[0] === "discover") startDiscoverPolling();
}
function modeStep() {
  const choice = (icon, title, desc, mode) => h(
    "button",
    { type: "button", onclick: () => {
      wizard.mode = mode;
      wizard.step = 0;
      renderWizard();
    } },
    h("span", { class: "choice-icon" }, icon),
    h("span", { class: "choice-text" }, h("strong", {}, title), h("span", {}, desc))
  );
  return h(
    "div",
    { class: "wizard-body" },
    h(
      "div",
      { class: "row", style: "gap:12px;margin-bottom:4px;align-items:center" },
      h("img", { class: "wizard-logo", src: "/icon.png?v=3", alt: "", width: "44", height: "44" }),
      h(
        "div",
        {},
        h("h1", { class: "wizard-title", style: "font-size:24px" }, "坚果助手"),
        h("p", { class: "wizard-sub", style: "margin-top:4px" }, "一个 Harness，所有电脑。先决定这台设备怎么开始。")
      )
    ),
    h(
      "div",
      { class: "wizard-choice wizard-choice-three" },
      choice("◉", "仅本机使用", "这台电脑独立保存全部数据，不连接其他设备；之后可在「连接」页打开联机。", "local"),
      choice("✦", "创建主机", "这台电脑当主机保存共享数据，同一局域网的其他电脑、手机可以加入。", "create"),
      choice("⇄", "加入另一台设备", "连到已有的主机或另一台单机设备，共用同一份人格、记忆和会话；需要对方地址和加入密码。", "join")
    )
  );
}
function wizardBody(id) {
  if (id === "name") {
    const input = h("input", { value: wizard.data.name, placeholder: "比如：坚果、小助手、Jarvis", oninput: (event) => {
      wizard.data.name = event.target.value;
    } });
    setTimeout(() => input.focus(), 30);
    return [h("div", { class: "field" }, h("span", {}, "助手名字"), input)];
  }
  if (id === "nickname") {
    const input = h("input", { value: wizard.data.userName, placeholder: "它该怎么称呼你", oninput: (event) => {
      wizard.data.userName = event.target.value;
    } });
    setTimeout(() => input.focus(), 30);
    return [h("div", { class: "field" }, h("span", {}, "你的昵称"), input), h("div", { class: "hint-box" }, "之后可以在设置里改；所有设备看到的是同一个称呼。")];
  }
  if (id === "join-password") {
    const input = h("input", { type: "password", value: wizard.data.joinPassword, placeholder: "可以留空，之后在连接页设置", oninput: (event) => {
      wizard.data.joinPassword = event.target.value;
    } });
    return [
      h("div", { class: "field" }, h("span", {}, "局域网加入密码（可选）"), input),
      h("div", { class: "hint-box" }, "只在本机使用可以留空；要让其它设备加入时，再到「连接 → 设置加入密码」设置。")
    ];
  }
  if (id === "persona") {
    const cards = Object.entries(PERSONA_PRESETS).map(
      ([key, value]) => h("button", {
        type: "button",
        class: `radio-card${wizard.data.persona === key ? " active" : ""}`,
        onclick: () => {
          wizard.data.persona = key;
          renderWizard();
        }
      }, h("strong", {}, value.label), h("span", {}, value.tone))
    );
    return [h("div", { class: "radio-cards" }, cards)];
  }
  if (id === "model") return modelStep();
  if (id === "discover") {
    const endpoint = h("input", { id: "wizard-endpoint", value: wizard.data.join.endpoint, placeholder: "http://192.168.1.5:17890", oninput: (event) => {
      wizard.data.join.endpoint = event.target.value;
      wizard.data.join.verified = false;
      wizard.data.join.passwordless = false;
    } });
    return [
      h(
        "div",
        { class: "field" },
        h("span", {}, "附近的设备（自动发现）"),
        h("div", { id: "wizard-nearby", class: "nearby-list" }, h("div", { class: "muted small" }, "正在搜索同一局域网的设备…"))
      ),
      h("div", { class: "field" }, h("span", {}, "或者手动填写地址"), endpoint),
      h("div", { class: "hint-box" }, "不需要主机也能用：两台设备都在同一局域网时，加入对方的单机设备即可直接同步数据、互相控制；加入主机则把共享数据放在主机上。两种都用「地址 + 加入密码」。")
    ];
  }
  if (id === "password") {
    const device = h("input", { value: wizard.data.deviceName, placeholder: "这台电脑的名字（可选）", oninput: (event) => {
      wizard.data.deviceName = event.target.value;
    } });
    if (wizard.data.join.passwordless) {
      return [
        h(
          "div",
          { class: "hint-box" },
          h("div", {}, `目标设备：${wizard.data.join.endpoint || "未选择"}`),
          h("div", { style: "margin-top:6px" }, "同一局域网匹配，不需要密码。直接点「下一步」即可加入。")
        ),
        h("div", { class: "field" }, h("span", {}, "这台电脑的名字"), device)
      ];
    }
    const input = h("input", { type: "password", value: wizard.data.join.password, placeholder: "加入密码", oninput: (event) => {
      wizard.data.join.password = event.target.value;
      wizard.data.join.verified = false;
    } });
    setTimeout(() => input.focus(), 30);
    return [
      h("div", { class: "field" }, h("span", {}, `目标设备：${wizard.data.join.endpoint || "未选择"}`), input),
      h("div", { class: "field" }, h("span", {}, "这台电脑的名字"), device),
      h("div", { class: "hint-box" }, "点「下一步」会先校验密码；错了直接在这里改。密码只用于加入握手，不会明文保存或传输。")
    ];
  }
  return [confirmStep()];
}
async function ensureProviders() {
  if (wizard.providers) return;
  if (wizard.loadingProviders) return wizard.loadingProviders;
  wizard.loadingProviders = (async () => {
    const data = await apiPublic("/api/setup/catalog?limit=1000");
    wizard.providers = data.providers || [];
    if (!wizard.localLoaded) {
      wizard.localLoaded = true;
      apiPublic("/api/setup/local").then((local) => {
        wizard.localProviders = local.providers || [];
        if (wizard.localProviders.length) renderWizard();
      }).catch(() => {
      });
    }
    if (!wizard.selectedProvider && !wizard.customMode) {
      await selectProvider("deepseek").catch(() => {
      });
      if (!wizard.selectedProvider && !wizard.customMode) renderWizard();
    }
  })();
  try {
    await wizard.loadingProviders;
  } finally {
    wizard.loadingProviders = null;
  }
}
async function selectProvider(id) {
  var _a2, _b2;
  const data = await apiPublic(`/api/setup/catalog?provider=${encodeURIComponent(id)}`);
  const provider = data.provider;
  wizard.selectedProvider = provider;
  wizard.customMode = false;
  wizard.providerModels = provider.models || [];
  const keepModel = wizard.data.model.providerId === provider.id ? wizard.data.model.model : "";
  wizard.data.model = {
    ...wizard.data.model,
    providerId: provider.id,
    providerName: provider.name,
    baseURL: "",
    kind: provider.kind || "openai",
    custom: false,
    model: keepModel || ((_b2 = (_a2 = provider.models) == null ? void 0 : _a2[0]) == null ? void 0 : _b2.id) || ""
  };
  renderWizard();
}
function modelStep() {
  var _a2, _b2;
  const search = h("input", { class: "wizard-provider-search", placeholder: "搜索供应商或模型，例如 deepseek / openai / gpt / claude", value: wizard.providerQuery });
  const SEARCH_ALIASES = {
    gpt: ["openai", "gpt"],
    chatgpt: ["openai", "gpt"],
    千问: ["qwen", "alibaba"],
    通义: ["qwen", "alibaba"],
    文心: ["ernie", "baidu"],
    豆包: ["doubao", "volcengine"],
    智谱: ["zhipu", "glm"],
    月之暗面: ["moonshot", "kimi"],
    混元: ["hunyuan", "tencent"]
  };
  const matchedProviders = () => {
    const raw = wizard.providerQuery.trim().toLowerCase();
    const terms = raw ? [raw, ...SEARCH_ALIASES[raw] || []] : [];
    const has = (provider, term) => provider.id.toLowerCase().includes(term) || provider.name.toLowerCase().includes(term) || (provider.models || []).some((model) => String(model.id || "").toLowerCase().includes(term) || String(model.name || "").toLowerCase().includes(term));
    const rank = (provider) => {
      if (!raw) return 0;
      const id = provider.id.toLowerCase();
      if (id === raw) return 0;
      if (terms.some((term) => id === term)) return 1;
      if (terms.some((term) => id.startsWith(term) || provider.name.toLowerCase().startsWith(term))) return 2;
      if (terms.some((term) => has(provider, term))) return 3;
      return 9;
    };
    return wizard.providers.filter((provider) => !raw || terms.some((term) => has(provider, term))).map((provider, index) => ({ provider, index, rank: rank(provider) })).sort((a, b) => a.rank - b.rank || a.index - b.index).map((item) => item.provider);
  };
  const list = h("div", { class: "wizard-providers" });
  const resultHint = h("div", { class: "wizard-provider-hint muted small" }, "");
  const renderList = () => {
    if (!wizard.providers) {
      list.replaceChildren(h("div", { class: "muted small", style: "padding:8px" }, "加载供应商目录…"));
      return;
    }
    const matched = matchedProviders();
    const items = matched.slice(0, 12);
    resultHint.textContent = wizard.providerQuery.trim() && matched.length ? `匹配 ${matched.length} 个供应商，显示前 ${items.length} 个` : "";
    list.replaceChildren(
      ...items.map(
        (provider) => {
          var _a3;
          return h(
            "div",
            {
              class: `wizard-provider${((_a3 = wizard.selectedProvider) == null ? void 0 : _a3.id) === provider.id ? " active" : ""}`,
              onclick: () => {
                selectProvider(provider.id).catch((err) => toast(err.message, true));
              }
            },
            h("span", { class: "wizard-provider-name" }, provider.name),
            h("span", { class: "meta" }, `${provider.modelCount} 个模型`)
          );
        }
      )
    );
    if (!items.length) {
      list.replaceChildren(h("div", { class: "muted small", style: "padding:8px" }, "没找到供应商；可以点下方「自定义地址」填写自己的接口。"));
    }
  };
  search.addEventListener("input", () => {
    wizard.providerQuery = search.value;
    renderList();
  });
  if (!wizard.providers) ensureProviders().then(renderList).catch(() => renderList());
  else renderList();
  const parts = [];
  if ((_a2 = wizard.localProviders) == null ? void 0 : _a2.length) {
    parts.push(h(
      "div",
      { class: "hint-box" },
      h("div", { style: "font-weight:600;margin-bottom:6px" }, "检测到本机模型，可以不用 API Key"),
      h(
        "div",
        { class: "row", style: "gap:8px;flex-wrap:wrap" },
        ...wizard.localProviders.map((local) => {
          var _a3, _b3;
          return h("button", {
            class: "sm",
            onclick: () => {
              var _a4, _b4;
              wizard.customMode = true;
              wizard.selectedProvider = null;
              wizard.data.model = {
                ...wizard.data.model,
                providerId: local.id,
                providerName: local.name,
                baseURL: local.baseURL,
                kind: "openai",
                custom: true,
                model: ((_b4 = (_a4 = local.models) == null ? void 0 : _a4[0]) == null ? void 0 : _b4.id) || "",
                apiKey: "local"
              };
              renderWizard();
            }
          }, `使用 ${local.name}${((_b3 = (_a3 = local.models) == null ? void 0 : _a3[0]) == null ? void 0 : _b3.id) ? ` · ${local.models[0].id}` : ""}`);
        })
      )
    ));
  }
  const selected = wizard.selectedProvider;
  const detail = h(
    "div",
    { class: "wizard-provider-detail" },
    selected ? h(
      "div",
      { class: "wizard-provider-detail-head" },
      h("div", { class: "wizard-provider-detail-name" }, selected.name || selected.id),
      selected.recommended ? h("span", { class: "chip mini" }, "推荐") : null,
      selected.costHint ? h("span", { class: "chip mini" }, `成本 ${selected.costHint}`) : null
    ) : h("div", { class: "wizard-provider-detail-head wizard-provider-detail-empty" }, "在左侧选一个供应商"),
    selected ? h("div", { class: "muted small" }, `${((_b2 = selected.models) == null ? void 0 : _b2.length) || 0} 个模型 · ${selected.api || "使用默认接口"}`) : null,
    selected && (selected.keyUrl || selected.pricingUrl) ? h(
      "div",
      { class: "wizard-provider-detail-links" },
      selected.keyUrl ? h("a", { class: "link-btn", href: selected.keyUrl, target: "_blank", rel: "noreferrer" }, "获取 API Key ↗") : null,
      selected.pricingUrl ? h("a", { class: "link-btn", href: selected.pricingUrl, target: "_blank", rel: "noreferrer" }, "查看价格 ↗") : null
    ) : null
  );
  parts.push(
    h("div", { class: "field" }, h("span", {}, "供应商"), search, resultHint, list),
    detail
  );
  if (wizard.customMode) {
    const name = h("input", { value: wizard.data.model.providerName || "", placeholder: "供应商名称，例如公司网关", oninput: (event) => {
      wizard.data.model.providerName = event.target.value;
    } });
    const base = h("input", { value: wizard.data.model.baseURL || "", placeholder: "https://api.example.com/v1", oninput: (event) => {
      wizard.data.model.baseURL = event.target.value;
    } });
    const modelId = h("input", { value: wizard.data.model.model || "", placeholder: "模型 ID，例如 llama3.1", oninput: (event) => {
      wizard.data.model.model = event.target.value;
    } });
    parts.push(
      h(
        "div",
        { class: "grid", style: "grid-template-columns:1fr 1fr" },
        h("div", { class: "field" }, h("span", {}, "名称"), name),
        h("div", { class: "field" }, h("span", {}, "接口地址"), base)
      ),
      h("div", { class: "field" }, h("span", {}, "模型 ID"), modelId)
    );
  } else if (wizard.selectedProvider) {
    const models = wizard.providerModels;
    const select = h("select", {
      onchange: (event) => {
        wizard.data.model.model = event.target.value;
      }
    }, models.map((model) => h("option", { value: model.id, selected: model.id === wizard.data.model.model }, `${model.name} · ${model.id}`)));
    parts.push(h("div", { class: "field" }, h("span", {}, "模型"), select));
  }
  const key = secretInput({ value: wizard.data.model.apiKey || "", placeholder: "粘贴 API Key", oninput: (event) => {
    wizard.data.model.apiKey = event.target.value;
  } });
  const status = h("span", { class: "muted small" }, "");
  const test = h("button", {
    class: "sm",
    onclick: async () => {
      if (!wizard.data.model.apiKey) return toast("先填 API Key", true);
      status.textContent = "测试中…";
      status.style.color = "var(--text-dim)";
      try {
        const m = wizard.data.model;
        const result = await apiPublic("/api/setup/test", {
          method: "POST",
          body: { providerId: m.providerId, apiKey: m.apiKey, model: m.model, baseURL: m.baseURL, providerName: m.providerName, kind: m.kind, custom: m.custom }
        });
        status.textContent = `连接正常 · ${result.latencyMs}ms`;
        status.style.color = "var(--green)";
      } catch (err) {
        status.textContent = err.message;
        status.style.color = "var(--red)";
      }
    }
  }, "测试连接");
  parts.push(
    h("div", { class: "field" }, h("span", {}, "API Key"), key.el),
    h(
      "div",
      { class: "row" },
      test,
      status,
      h("span", { class: "spacer" }),
      h("button", { class: "ghost sm", onclick: () => {
        wizard.customMode = !wizard.customMode;
        if (wizard.customMode) {
          wizard.selectedProvider = null;
          wizard.data.model = { ...wizard.data.model, providerId: `custom_${Date.now().toString(36)}`, providerName: "自定义", baseURL: "", custom: true, kind: "openai", model: "" };
        }
        renderWizard();
      } }, wizard.customMode ? "选择内置供应商" : "自定义地址")
    ),
    h("div", { class: "hint-box" }, "Key 只会保存在你的 Harness 里；API 只返回掩码。可以先跳过，之后在「模型」页配置。")
  );
  return parts;
}
function confirmStep() {
  const preset = PERSONA_PRESETS[wizard.data.persona] || PERSONA_PRESETS.concise;
  const model = wizard.data.model;
  const local = wizard.mode === "local";
  const rows = [["方式", local ? "仅本机使用" : wizard.mode === "create" ? "创建新主机" : "加入已有主机"]];
  if (local || wizard.mode === "create") {
    rows.push(["助手", wizard.data.name || "坚果"], ["称呼", wizard.data.userName || "未填写"], ["性格", preset.label]);
    rows.push(["模型", model.apiKey && model.model ? `${model.providerName || model.providerId} / ${model.model}` : "稍后配置"]);
    if (!local) rows.push(["加入密码", wizard.data.joinPassword ? "已设置" : "稍后设置"]);
  } else {
    rows.push(["设备", wizard.data.join.endpoint || "未选择"], ["加入方式", wizard.data.join.passwordless ? "局域网匹配（免密码）" : wizard.data.join.verified ? "密码已验证" : wizard.data.join.password ? "已填写密码" : "未填写密码"]);
  }
  return h("div", { class: "wizard-summary" }, rows.map(([label, value]) => h("div", {}, h("span", {}, label), h("span", {}, value))));
}
async function startDiscoverPolling() {
  const box = () => $("#wizard-nearby");
  const refresh = async () => {
    const target = box();
    if (!target) return;
    try {
      const data = await apiPublic("/api/bootstrap");
      const list = data.nearby || [];
      if (!list.length) {
        target.replaceChildren(h("div", { class: "muted small" }, "没有发现设备。确认另一台已打开、在同一局域网，并允许了防火墙；也可以手动填写地址。"));
        return;
      }
      target.replaceChildren(
        ...list.map((device) => {
          const label = device.mode === "server" ? "主机" : device.mode === "client" ? `客户端 · 大脑在 ${device.serverName || device.serverUrl || "主机"}` : device.joinMode === "lan" ? "局域网设备 · 免密码" : "局域网设备";
          const joinTarget = device.joinTarget || device.endpoint;
          return h(
            "div",
            { class: "nearby-item" },
            h(
              "div",
              { style: "flex:1;min-width:0" },
              h("strong", {}, device.name),
              h("div", { class: "muted small" }, `${device.platform} · ${device.endpoint} · ${label}`)
            ),
            device.joinable ? h("button", {
              class: "sm primary",
              onclick: () => {
                wizard.data.join.endpoint = joinTarget;
                wizard.data.join.verified = false;
                if (device.joinMode === "lan") {
                  wizard.data.join.passwordless = true;
                  wizard.data.join.password = "";
                  wizard.step = WIZARD_STEPS.join.length - 1;
                } else {
                  wizard.data.join.passwordless = false;
                  wizard.step += 1;
                }
                renderWizard();
              }
            }, device.joinMode === "lan" ? "直接连接" : device.mode === "client" ? "加入其主机" : "加入") : h("span", { class: "muted small" }, "不能直接加入")
          );
        })
      );
    } catch (e) {
    }
  };
  await refresh();
  wizard.timer = setInterval(refresh, 3e3);
}
function wizardNext(skip = false) {
  if (wizard.busy) return;
  const steps = WIZARD_STEPS[wizard.mode];
  const current = steps[wizard.step][0];
  const error = skip ? "" : validateWizardStep(current);
  if (error) return toast(error, true);
  if (!skip && wizard.mode === "join" && current === "password" && !wizard.data.join.passwordless) {
    void verifyWizardPassword();
    return;
  }
  if (wizard.step < steps.length - 1) {
    wizard.step += 1;
    renderWizard();
    return;
  }
  void finishWizard();
}
async function verifyWizardPassword() {
  if (wizard.busy) return;
  wizard.busy = true;
  renderWizard();
  try {
    const result = await apiPublic("/api/join/check", {
      method: "POST",
      body: {
        serverUrl: wizard.data.join.endpoint.trim(),
        password: wizard.data.join.password,
        deviceName: wizard.data.deviceName.trim()
      }
    });
    wizard.data.join.verified = true;
    wizard.data.join.serverName = result.name || "";
    toast(`密码正确${result.name ? `，目标是「${result.name}」` : ""}`);
    wizard.step += 1;
  } catch (err) {
    wizard.data.join.verified = false;
    toast(err.message, true);
  } finally {
    wizard.busy = false;
    renderWizard();
  }
}
function validateWizardStep(id) {
  if (id === "name" && !wizard.data.name.trim()) return "给助手起个名字";
  if (id === "discover" && !wizard.data.join.endpoint.trim()) return "选择附近的设备，或填写地址";
  if (id === "password" && !wizard.data.join.passwordless && !wizard.data.join.password) return "填写加入密码";
  if (id === "model" && wizard.data.model.apiKey && !wizard.data.model.model) return "选择一个模型，或清空 Key 跳过";
  if (id === "model" && !wizard.customMode && !wizard.selectedProvider) return "先选择一个供应商，或点「稍后配置」";
  return "";
}
async function finishWizard() {
  if (wizard.busy) return;
  wizard.busy = true;
  const preset = PERSONA_PRESETS[wizard.data.persona] || PERSONA_PRESETS.concise;
  const model = wizard.data.model;
  try {
    let result;
    if (wizard.mode === "create" || wizard.mode === "local") {
      result = await apiPublic("/api/harness/init", {
        method: "POST",
        body: {
          name: wizard.data.name.trim() || "坚果",
          userName: wizard.data.userName.trim(),
          deviceName: wizard.data.deviceName.trim(),
          persona: {
            tone: preset.tone,
            warmth: preset.warmth,
            boundaries: preset.boundaries,
            systemPrompt: preset.systemPrompt || ""
          },
          joinPassword: wizard.mode === "local" ? void 0 : wizard.data.joinPassword || void 0,
          model: model.apiKey && model.model ? {
            providerId: model.providerId,
            providerName: model.providerName,
            apiKey: model.apiKey,
            model: model.model,
            baseURL: model.baseURL,
            kind: model.kind,
            custom: model.custom,
            models: wizard.providerModels
          } : void 0
        }
      });
    } else {
      result = await apiPublic("/api/join", {
        method: "POST",
        body: {
          serverUrl: wizard.data.join.endpoint.trim(),
          password: wizard.data.join.password,
          deviceName: wizard.data.deviceName.trim()
        }
      });
    }
    clearInterval(wizard.timer);
    storeToken(result.uiToken);
    toast("配置完成");
    wizard.busy = false;
    await boot();
  } catch (err) {
    wizard.busy = false;
    toast(err.message, true);
    renderWizard();
  }
}
window.addEventListener("hashchange", () => {
  let route = location.hash.slice(1) || "assistant";
  route = normalizeRoute(route);
  if (route !== state.route) navigate(route, { push: false });
});
(_k = document.getElementById("device-summary")) == null ? void 0 : _k.addEventListener("click", () => {
  location.hash = "#connect";
});
(_l = document.getElementById("mobile-menu")) == null ? void 0 : _l.addEventListener("click", openMobileSidebar);
(_m = document.getElementById("sidebar-backdrop")) == null ? void 0 : _m.addEventListener("click", closeMobileSidebar);
$("#nav").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-route]");
  if (button) navigate(button.dataset.route);
});
window.addEventListener("message", (event) => {
  if (event.origin !== location.origin) return;
  const data = event.data || {};
  if (data.type === "n0ts:open-approvals") {
    navigate("approvals");
    return;
  }
  if (data.type === "n0ts:run-brief") {
    void api("/api/briefs/run", { method: "POST", body: { kind: "daily" } }).then(() => {
      navigate("assistant");
      toast("复盘已生成");
    }).catch((err) => toast(err.message, true));
    return;
  }
  if (data.type === "n0ts:focus-assistant") {
    focusAssistantComposer();
    return;
  }
  if (data.type === "n0ts:refresh") {
    void refreshSessions();
    void refreshOnlineDevices();
    return;
  }
  if (data.type === "n0ts:toast") {
    toast(String(data.message || ""), Boolean(data.error));
  }
});
let builtinBrowserController = null;
function setupBuiltinBrowser() {
  var _a2, _b2, _c2, _d2, _e2, _f2;
  const panel = $("#builtin-browser");
  if (!panel) return;
  const body = $("#bb-body");
  const address = $("#bb-address");
  const bridge = (_a2 = window.n0tsDesktop) == null ? void 0 : _a2.builtinBrowser;
  const pickButton = $("#bb-pick");
  let picking = false;
  const setPicking = (value) => {
    picking = Boolean(value);
    if (!pickButton) return;
    pickButton.classList.toggle("active", picking);
    pickButton.textContent = picking ? "停" : "⌖";
    pickButton.title = picking ? "取消选择元素" : "选择页面元素（设计模式）";
  };
  const attachDesignContext = async (payload = {}) => {
    var _a3, _b3, _c3;
    const element = payload.element;
    if (!element) return;
    const block = buildDesignContext(element);
    if (!block) return toast("没有抓到元素信息", true);
    navigate("assistant");
    await new Promise((resolve) => setTimeout(resolve, 80));
    try {
      const name = `设计上下文-${element.tag || "element"}.txt`;
      const sha = await uploadChatText(block, name);
      state.chat.pendingFiles.push({
        sha,
        name,
        design: true,
        title: element.selector || element.tag || "元素",
        page: ((_a3 = element.page) == null ? void 0 : _a3.title) || ((_b3 = element.page) == null ? void 0 : _b3.url) || ""
      });
      renderPendingImages();
    } catch (err) {
      toast(`设计上下文附加失败：${err.message}`, true);
      return;
    }
    (_c3 = $("#chat-input")) == null ? void 0 : _c3.focus();
    const dataUrl = String(payload.dataUrl || "");
    const comma = dataUrl.indexOf(",");
    if (comma > 0) {
      try {
        const meta = dataUrl.slice(0, comma);
        const mime = (/^data:([^;]+)/.exec(meta) || [])[1] || "image/png";
        const binary = atob(dataUrl.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        const file = new File([bytes], `design-${element.tag || "element"}.png`, { type: mime });
        await addChatImage(file);
      } catch (err) {
        toast(`元素截图附加失败：${err.message}`, true);
      }
    }
    toast("已加入设计上下文，补一句你想怎么改就可以发送");
  };
  const setMeta = (payload = {}) => {
    if (payload.url && document.activeElement !== address) address.value = payload.url;
    panel.dataset.loading = payload.loading ? "1" : "";
  };
  const sendBounds = () => {
    if (!bridge || panel.classList.contains("hidden")) return;
    const rect = body.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    bridge.show({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
    });
  };
  const show = (payload = {}) => {
    panel.classList.remove("hidden");
    setMeta(payload);
    requestAnimationFrame(sendBounds);
  };
  const hide = () => {
    panel.classList.add("hidden");
    setPicking(false);
    bridge == null ? void 0 : bridge.hide();
  };
  const normalizeUrl = (value) => {
    const text = String(value || "").trim();
    if (!text) return "";
    if (/^(https?:|about:blank)/i.test(text)) return text;
    return `https://${text}`;
  };
  (_b2 = bridge == null ? void 0 : bridge.onEvent) == null ? void 0 : _b2.call(bridge, (payload = {}) => {
    if (payload.type === "open") show(payload);
    else if (payload.type === "close") {
      panel.classList.add("hidden");
      setPicking(false);
    } else if (payload.type === "updated" || payload.type === "loading") setMeta(payload);
    else if (payload.type === "error") toast(payload.error || "内置浏览器加载失败", true);
  });
  (_c2 = $("#bb-close")) == null ? void 0 : _c2.addEventListener("click", hide);
  (_d2 = $("#bb-back")) == null ? void 0 : _d2.addEventListener("click", () => bridge == null ? void 0 : bridge.action("back"));
  (_e2 = $("#bb-forward")) == null ? void 0 : _e2.addEventListener("click", () => bridge == null ? void 0 : bridge.action("forward"));
  (_f2 = $("#bb-reload")) == null ? void 0 : _f2.addEventListener("click", () => bridge == null ? void 0 : bridge.action("reload"));
  address == null ? void 0 : address.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    const url = normalizeUrl(address.value);
    if (url) bridge == null ? void 0 : bridge.action("navigate", { url });
  });
  const startPick = async () => {
    if (!bridge) {
      toast("内置浏览器只在桌面版可用", true);
      return;
    }
    if (picking) {
      setPicking(false);
      await bridge.action("pickcancel").catch(() => {
      });
      return;
    }
    setPicking(true);
    try {
      const result = await bridge.action("pick");
      if (result == null ? void 0 : result.cancelled) {
        toast("已取消选择元素");
        return;
      }
      await attachDesignContext(result);
    } catch (err) {
      toast(err.message || "选择元素失败", true);
    } finally {
      setPicking(false);
    }
  };
  pickButton == null ? void 0 : pickButton.addEventListener("click", startPick);
  const open = async () => {
    if (!bridge) {
      toast("内置浏览器只在桌面版可用", true);
      return;
    }
    if (!panel.classList.contains("hidden")) {
      show();
      return;
    }
    await bridge.action("navigate", { url: "https://example.com" }).catch((err) => toast(err.message, true));
  };
  const pickFromSettings = async () => {
    if (!bridge) {
      toast("内置浏览器只在桌面版可用", true);
      return;
    }
    if (panel.classList.contains("hidden")) {
      await bridge.action("navigate", { url: "https://example.com" }).catch((err) => toast(err.message, true));
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    await startPick();
  };
  builtinBrowserController = { available: Boolean(bridge), open, pick: pickFromSettings, hide };
  window.addEventListener("resize", sendBounds);
  document.addEventListener("scroll", sendBounds, true);
}
function builtinBrowserCard() {
  const available = Boolean(builtinBrowserController == null ? void 0 : builtinBrowserController.available);
  return h(
    "div",
    { class: "card", style: "display:grid;gap:10px" },
    h("div", { class: "muted small" }, available ? "在应用里开一个浏览器小窗：浏览网页，或者用「⌖ 选择元素」抓页面上的元素做成设计上下文。" : "内置浏览器只在桌面版可用（手机 App 和普通浏览器里没有这个窗口）。"),
    h(
      "div",
      { class: "row", style: "gap:8px;flex-wrap:wrap" },
      h("button", {
        class: "primary sm",
        disabled: !available,
        onclick: () => {
          void (builtinBrowserController == null ? void 0 : builtinBrowserController.open());
        }
      }, "打开内置浏览器"),
      h("button", {
        class: "ghost sm",
        disabled: !available,
        title: "选择页面上的一个元素",
        onclick: () => {
          void (builtinBrowserController == null ? void 0 : builtinBrowserController.pick());
        }
      }, "⌖ 选择页面元素")
    )
  );
}
setupBuiltinBrowser();
boot();
