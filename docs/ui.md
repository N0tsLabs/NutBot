# UI 设计系统

参考 Apple 官网的克制风格：大标题、留白、细分隔线、半透明侧栏、单一暖橙色强调色。
所有页面共用一套 token 和 primitive，不再写死颜色。

## 1. 主题

`<html data-theme="dark">` / `<html data-theme="light">` 切换，存储在 `localStorage['n0ts.theme']`。

| Token | Dark | Light |
|---|---|---|
| `--bg` | `#131511` | `#eae7e0` |
| `--surface` | `#1b1e19` | `#fbfaf7` |
| `--surface-2` | `#22251f` | `#f4f1ea` |
| `--text` | `#edebe3` | `#20241f` |
| `--text-dim` | `#a7aba1` | `#5b6058` |
| `--line` | `rgba(237,235,227,.13)` | `rgba(32,36,31,.13)` |
| `--accent` | `#d9855c` | `#8f4424` |
| `--user-bubble` | `#a8542e` | `#a8542e` |
| `--assistant-bubble` | `#22251f` | `#f4f1ea` |

字号：正文 14、辅助 12、标题 26（页面）/ 16（区块）、字重 500/600/650。
圆角：`--radius-sm` 9、`--radius-md` 12、`--radius-lg` 18、`--radius-xl` 24；按钮和徽章用 999 胶囊。

## 2. Primitive

### 按钮

```html
<button class="primary">发送</button>
<button>刷新</button>
<button class="ghost sm">关闭</button>
<a class="primary" href="...">打开安装页</a>
```

- `.primary`：暖橙实心（`--accent`），唯一主操作；
- 默认：`--surface-2` 上的胶囊按钮；
- `.ghost`：无边框，次要操作；
- `.danger`：红色描边；
- `.sm`：小尺寸。

### 卡片 / 区块

```html
<div class="card">...</div>
<div class="card pad-none">...表格...</div>
<div class="section-title"><h2>语音</h2><span class="spacer"></span></div>
```

卡片统一 18px 圆角、1px 细分隔线、轻阴影；表格型卡片用 `pad-none`。

### 表单

```html
<div class="field"><span>名称</span><input /></div>
```

输入框 12px 圆角、`--surface-2` 背景；聚焦时暖橙边框 + 4px 柔光环。
复选框使用 `accent-color: var(--accent)`。

### 状态 / 提示

```html
<span class="badge succeeded">成功</span>
<div class="hint-box">说明文字</div>
<div class="empty"><span class="big">◈</span>暂无内容</div>
```

### 弹窗 / Toast

`.modal-root > .modal > .modal-head + .modal-body + .modal-foot`
和 `.toast.show`。玻璃遮罩 + 22px 圆角，Dark/Light 共用结构。

## 3. 页面结构

```
.shell
  .sidebar
    .brand
    .nav-vertical
    .sidebar-foot（主题切换 / 设备 / 连接状态）
  .main
    .main-head（大标题 + 副标题 + 操作）
    .view（唯一滚动区，聊天页用 .chat-view 锁滚动）
```

聊天页：

```
.chat-wrap
  .chat-list（唯一滚动）
  .chat-composer（输入 + 图片 + 语音 + 发送）
```

## 4. 规则

1. 新组件只允许使用 token，不要在视图里写 `#0d1016`、`#fff` 这类颜色。
2. 主操作最多一个 `.primary`；其余用默认或 `.ghost`。
3. 间距用 8 的倍数（8/12/16/20/24/32），卡片内 20，页面左右 32。
4. 所有可交互控件必须有 hover / focus / disabled 状态。
5. 主题切换只改 `data-theme`，不重建 DOM；不要给单个组件写死 dark 样式。
6. 动画只用于状态变化（0.15–0.2s），不做过场动画。
