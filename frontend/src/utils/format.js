const TOOL_LABELS = {
  read_file: '读取文件',
  write_file: '写入文件',
  edit_file: '编辑文件',
  list_dir: '列出目录',
  search_files: '搜索文件',
  grep: '搜索文本',
  shell: '执行命令',
  run_command: '运行命令',
  opencode: 'OpenCode 执行',
  browser_open: '打开网页',
  browser_click: '点击元素',
  browser_type: '输入内容',
  browser_screenshot: '网页截图',
  builtin_browser: '内置浏览器',
  phone_tap: '手机点击',
  phone_swipe: '手机滑动',
  phone_type: '手机输入',
  phone_screenshot: '手机截屏',
  memory_save: '写入记忆',
  memory_search: '检索记忆',
  web_search: '网络搜索',
  web_fetch: '抓取网页',
  spawn_subagent: '派发子任务',
  schedule_task: '创建定时任务',
};

export function toolLabel(name) {
  if (!name) return '工具调用';
  return TOOL_LABELS[name] || name;
}

export function toolDigest(name, args = {}) {
  if (!args || typeof args !== 'object') return '';
  if (args.command) return String(args.command);
  if (args.path) return args.dest ? `${args.path} → ${args.dest}` : String(args.path);
  if (args.url) return String(args.url);
  if (args.query) return String(args.query);
  if (args.pattern) return String(args.pattern);
  if (args.objective) return String(args.objective);
  if (args.text) return String(args.text).slice(0, 80);
  const keys = Object.keys(args);
  if (!keys.length) return '';
  try {
    return JSON.stringify(args).slice(0, 120);
  } catch {
    return '';
  }
}

export function approvalDetailText(approval) {
  const args = approval?.args || {};
  if (args.command) return `命令：${args.command}`;
  if (args.path && args.content !== undefined) return `写入：${args.path}`;
  if (args.path && args.dest) return `${args.path} → ${args.dest}`;
  if (args.path) return `路径：${args.path}`;
  if (args.url) return `网址：${args.url}`;
  try {
    return JSON.stringify(args).slice(0, 280);
  } catch {
    return '';
  }
}

export function fmtTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hm = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return hm;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

export function fmtElapsed(ms) {
  const value = Number(ms) || 0;
  if (value < 1000) return `${Math.max(1, Math.round(value))}ms`;
  const total = Math.round(value / 1000);
  if (total < 60) return `${total}秒`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}分${String(s).padStart(2, '0')}秒`;
}

export function fmtClock(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function sessionStatusLabel(status) {
  const map = {
    idle: '待命',
    running: '进行中',
    waiting: '待确认',
    review: '待验收',
    done: '已完成',
    blocked: '卡住',
    cancelled: '已取消',
  };
  return map[status] || status || '待命';
}
