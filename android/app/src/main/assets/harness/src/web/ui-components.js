(function() {
  "use strict";
  const esc = (value) => String(value != null ? value : "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch]);
  function h(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === void 0 || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "html") node.innerHTML = value;
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key === "style") node.setAttribute("style", value);
      else if (key === "value") node.value = value;
      else if (key === "checked") node.checked = Boolean(value);
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
      else node.setAttribute(key, value);
    }
    for (const child of children.flat(Infinity)) {
      if (child === null || child === void 0 || child === false || child === "") continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }
  const TASK_LABEL = {
    idle: ["排队", "wait"],
    running: ["进行中", "running"],
    waiting: ["待决定", "wait"],
    review: ["待验收", "review"],
    done: ["已完成", "done"],
    blocked: ["卡住", "error"],
    cancelled: ["已取消", "archived"]
  };
  function avatar(value = {}) {
    const name = String(value.name || value.employeeName || "").trim();
    const emoji = String(value.avatar || "").trim();
    const label = emoji || name.slice(0, 1) || "·";
    return h("span", {
      class: `nut-avatar${value.size ? ` ${value.size}` : ""}`,
      style: `--tone:${value.color || "var(--accent)"}`,
      title: name || "",
      "aria-hidden": "true"
    }, label);
  }
  function badge(text, tone = "") {
    return h("span", { class: `nut-badge ${tone}`.trim() }, String(text != null ? text : ""));
  }
  function taskTag(status) {
    const [label, tone] = TASK_LABEL[status] || [String(status || ""), "archived"];
    return h("span", { class: `nut-task-tag ${tone}` }, label);
  }
  function engineBadge(value, options = {}) {
    var _a, _b, _c, _d, _e;
    const id = typeof value === "string" ? value : (value == null ? void 0 : value.worker) || (value == null ? void 0 : value.engine) || (value == null ? void 0 : value.id) || "builtin";
    const label = options.label || (value == null ? void 0 : value.workerLabel) || (value == null ? void 0 : value.engineLabel) || (value == null ? void 0 : value.label) || (((_b = (_a = window.NutBrand) == null ? void 0 : _a.engineMeta(id)) == null ? void 0 : _b.label) || "内置");
    const size = Number(options.size) || 16;
    const node = h(
      "span",
      {
        class: `nut-engine-badge${options.small ? " sm" : ""}`.trim(),
        title: options.title || label,
        style: `--brand:${((_d = (_c = window.NutBrand) == null ? void 0 : _c.engineMeta(id)) == null ? void 0 : _d.color) || "var(--accent)"}`
      },
      ((_e = window.NutBrand) == null ? void 0 : _e.engineIcon(id, size)) || h("span", { class: "brand-icon" }, "·"),
      options.showLabel === false ? null : h("span", { class: "nut-engine-badge-label" }, label)
    );
    return node;
  }
  function providerDot(provider, options = {}) {
    var _a, _b;
    const id = typeof provider === "string" ? provider : (provider == null ? void 0 : provider.provider) || ((_a = provider == null ? void 0 : provider.model) == null ? void 0 : _a.provider) || "";
    return ((_b = window.NutBrand) == null ? void 0 : _b.providerIcon(id, Number(options.size) || 12)) || h("span", { class: "brand-icon" }, "·");
  }
  function agentStack(members = [], options = {}) {
    const list = (Array.isArray(members) ? members : [members]).filter(Boolean);
    if (!list.length) return h("span", { class: "nut-agent-stack empty" });
    const max = Math.max(1, Number(options.max) || 4);
    const shown = list.slice(0, max);
    const extra = list.length - shown.length;
    return h(
      "span",
      {
        class: `nut-agent-stack${options.className ? ` ${options.className}` : ""}`.trim(),
        title: list.map((item) => `${item.workerLabel || item.worker || "内置"}${item.modelLabel || item.model ? ` · ${item.modelLabel || item.model}` : ""}`).join("\n"),
        onclick: options.onclick
      },
      ...shown.map((item) => {
        var _a, _b, _c, _d;
        const worker = item.worker || item.workerIcon || "builtin";
        const model = item.modelLabel || item.model || "";
        const provider = item.provider || (model.includes("/") ? model.split("/")[0] : "");
        const tone = item.status === "running" || item.status === "idle" ? "run" : item.status === "waiting" ? "wait" : item.status === "blocked" ? "bad" : item.status === "review" ? "review" : "";
        return h(
          "span",
          {
            class: `nut-agent-chip ${tone}`.trim(),
            title: `${item.workerLabel || item.worker || "内置"}${model ? ` · ${model}` : ""}`,
            style: `--brand:${((_b = (_a = window.NutBrand) == null ? void 0 : _a.engineMeta(worker)) == null ? void 0 : _b.color) || "var(--accent)"}`
          },
          ((_c = window.NutBrand) == null ? void 0 : _c.engineIcon(worker, Number(options.size) || 20)) || h("span", { class: "brand-icon" }, "·"),
          provider ? (_d = window.NutBrand) == null ? void 0 : _d.providerIcon(provider, 8) : null
        );
      }),
      extra > 0 ? h("span", { class: "nut-agent-more" }, `+${extra}`) : null
    );
  }
  function modelChip(label, options = {}) {
    return h(
      "button",
      {
        type: "button",
        class: "nut-model-chip",
        title: options.title || label,
        onclick: options.onclick
      },
      h("span", { class: `model-dot${options.tone ? ` ${options.tone}` : ""}` }),
      h("span", { class: "nut-model-chip-label" }, String(label || "未配置")),
      options.caret === false ? null : h("span", { class: "caret" }, "▾")
    );
  }
  function tabs(items = [], active = "", onChange = null) {
    return h(
      "div",
      { class: "tabs" },
      ...items.map((item) => h("button", {
        type: "button",
        class: item.id === active ? "active" : "",
        onclick: () => onChange == null ? void 0 : onChange(item.id)
      }, item.label, item.badge ? h("span", { class: "nut-tab-badge" }, String(item.badge)) : null))
    );
  }
  function emptyState(icon, text) {
    return h(
      "div",
      { class: "empty" },
      h("span", { class: "big" }, icon || "·"),
      text || ""
    );
  }
  function sectionTitle(title, options = {}) {
    return h(
      "div",
      { class: "section-title" },
      h("h2", {}, title),
      options.sub ? h("span", { class: "muted small" }, options.sub) : null,
      h("span", { class: "spacer" }),
      ...(options.actions || []).filter(Boolean)
    );
  }
  function field(label, control, hint = "") {
    return h(
      "div",
      { class: "field" },
      h("span", {}, label),
      control,
      hint ? h("div", { class: "muted small" }, hint) : null
    );
  }
  function stat(label, value, hint = "") {
    return h(
      "div",
      { class: "nut-stat" },
      h("span", {}, label),
      h("b", {}, String(value != null ? value : "")),
      hint ? h("small", {}, hint) : null
    );
  }
  function skeletonLine(width = "100%", height = 12, extra = "") {
    return h("div", { class: "nut-skeleton", style: `width:${width};height:${height}px;${extra}` });
  }
  function skeletonCard(...children) {
    return h("div", { class: "nut-skeleton-card" }, ...children);
  }
  function skeletonRows(count = 4) {
    return h(
      "div",
      { class: "nut-skeleton-card", style: "padding:0 18px" },
      ...Array.from({ length: count }, () => h(
        "div",
        { class: "nut-skeleton-row" },
        skeletonLine("38%", 13),
        skeletonLine("76%", 11)
      ))
    );
  }
  function skeletonPage(route = "") {
    const tabs2 = h(
      "div",
      { class: "nut-skeleton-toolbar" },
      skeletonLine("76px", 28, "border-radius:9px"),
      skeletonLine("64px", 28, "border-radius:9px"),
      skeletonLine("52px", 28, "border-radius:9px")
    );
    if (route === "assistant") {
      return h(
        "div",
        { class: "nut-skeleton-page" },
        h(
          "div",
          { class: "nut-skeleton-chat" },
          h("div", { class: "nut-skeleton nut-skeleton-bubble right" }),
          h("div", { class: "nut-skeleton nut-skeleton-bubble left" }),
          h("div", { class: "nut-skeleton nut-skeleton-bubble left", style: "width:56%" }),
          h("div", { class: "nut-skeleton nut-skeleton-bubble right", style: "width:44%" })
        ),
        skeletonCard(skeletonLine("100%", 44, "border-radius:14px"), skeletonLine("58%", 11))
      );
    }
    if (route === "office") {
      return h(
        "div",
        { class: "nut-skeleton-page" },
        h(
          "div",
          { class: "nut-skeleton-toolbar" },
          skeletonLine("120px", 30, "border-radius:9px"),
          skeletonLine("82px", 30, "border-radius:9px")
        ),
        h(
          "div",
          { style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px" },
          skeletonCard(skeletonLine("44%", 11), skeletonLine("70%", 10), skeletonLine("56%", 10)),
          skeletonCard(skeletonLine("44%", 11), skeletonLine("70%", 10), skeletonLine("56%", 10)),
          skeletonCard(skeletonLine("44%", 11), skeletonLine("70%", 10), skeletonLine("56%", 10)),
          skeletonCard(skeletonLine("44%", 11), skeletonLine("70%", 10), skeletonLine("56%", 10))
        )
      );
    }
    if (route === "models") {
      return h(
        "div",
        { class: "nut-skeleton-page" },
        tabs2,
        skeletonCard(
          skeletonLine("34%", 12),
          skeletonLine("44%", 22),
          h("div", { class: "nut-skeleton-toolbar" }, skeletonLine("86px", 30, "border-radius:9px"), skeletonLine("76px", 30, "border-radius:9px"))
        ),
        skeletonRows(4)
      );
    }
    if (route === "memory") {
      return h(
        "div",
        { class: "nut-skeleton-page" },
        tabs2,
        skeletonCard(skeletonLine("28%", 12), skeletonLine("100%", 44, "border-radius:14px"), skeletonLine("72%", 12)),
        skeletonRows(4)
      );
    }
    if (route === "automation") {
      return h(
        "div",
        { class: "nut-skeleton-page" },
        tabs2,
        h("div", { class: "nut-skeleton-toolbar" }, skeletonLine("104px", 32, "border-radius:9px"), skeletonLine("80px", 32, "border-radius:9px")),
        skeletonRows(5)
      );
    }
    if (route === "connect") {
      return h(
        "div",
        { class: "nut-skeleton-page" },
        tabs2,
        h("div", { class: "nut-skeleton-toolbar" }, skeletonLine("46%", 40, "border-radius:14px"), skeletonLine("46%", 40, "border-radius:14px")),
        skeletonCard(skeletonLine("32%", 13), skeletonLine("66%", 12), skeletonLine("52%", 12))
      );
    }
    if (route === "settings") {
      return h(
        "div",
        { class: "nut-skeleton-page" },
        tabs2,
        skeletonCard(skeletonLine("30%", 12), skeletonLine("100%", 42, "border-radius:12px"), skeletonLine("100%", 42, "border-radius:12px")),
        skeletonCard(skeletonLine("26%", 12), skeletonLine("80%", 12))
      );
    }
    return h(
      "div",
      { class: "nut-skeleton-page" },
      skeletonCard(skeletonLine("32%", 13), skeletonLine("68%", 12), skeletonLine("48%", 12)),
      skeletonRows(4)
    );
  }
  window.NutUI = {
    esc,
    h,
    avatar,
    badge,
    taskTag,
    engineBadge,
    providerDot,
    agentStack,
    modelChip,
    tabs,
    emptyState,
    sectionTitle,
    field,
    stat,
    skeletonPage
  };
})();
