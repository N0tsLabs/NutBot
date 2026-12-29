const TOOL_LABELS = {
  read_file: '读取文件',
  write_file: '写入文件',
  edit_file: '编辑文件',
  copy_file: '复制文件',
  list_dir: '查看目录',
  glob: '查找文件',
  search_files: '搜索文件',
  grep: '搜索内容',
  run: '执行命令',
  shell: '执行命令',
  run_command: '执行命令',
  opencode: 'OpenCode 执行',
  browser: '操作浏览器',
  browser_open: '打开网页',
  browser_click: '点击元素',
  browser_type: '输入内容',
  browser_screenshot: '网页截图',
  builtin_browser: '内置浏览器',
  phone_status: '检查手机',
  phone_tree: '读取手机界面',
  phone_tap: '手机点击',
  phone_swipe: '手机滑动',
  phone_type: '手机输入',
  phone_key: '手机按键',
  phone_open_app: '打开手机应用',
  phone_screenshot: '手机截屏',
  screenshot_computer: '截取电脑屏幕',
  send_photo: '发送图片',
  memory_save: '写入记忆',
  memory_write: '写入记忆',
  memory_search: '检索记忆',
  memory_undo: '撤销记忆',
  web_search: '网络搜索',
  web_fetch: '联网查询',
  spawn_task: '派发任务',
  spawn_subagent: '派发子任务',
  list_tasks: '查看任务列表',
  read_task: '查看任务进度',
  wait_tasks: '等待任务完成',
  message_task: '向任务发消息',
  cancel_task: '取消任务',
  review_task: '验收任务',
  reject_task: '打回任务',
  finish_task: '提交任务验收',
  report_progress: '上报进展',
  list_team: '查看团队员工',
  manage_team: '管理员工',
  manage_project: '管理项目',
  manage_schedule: '管理定时任务',
  manage_skills: '管理技能',
  manage_mcp: '管理扩展服务',
  manage_flow: '管理流程',
  list_devices: '查看在线设备',
  update_persona: '更新助理设定',
  todo_write: '更新执行计划',
  schedule_task: '创建定时任务',
};

function shortPath(p) {
  const s = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  if (!s) return '';
  const parts = s.split('/').filter(Boolean);
  return parts.length > 3 ? `…/${parts.slice(-2).join('/')}` : s;
}

export function toolHumanSummary(name, args = {}) {
  if (!args || typeof args !== 'object') return '';
  if (name === 'web_fetch' && args.url) {
    try {
      const u = new URL(String(args.url));
      const p = u.pathname && u.pathname !== '/' ? u.pathname.slice(0, 28) : '';
      return `${u.hostname}${p}`;
    } catch {
      return String(args.url).slice(0, 48);
    }
  }
  if (['list_dir', 'read_file', 'write_file', 'edit_file', 'copy_file'].includes(name) && args.path) {
    const p = shortPath(args.path);
    return args.dest ? `${p} → ${shortPath(args.dest)}` : p;
  }
  if (name === 'run' || name === 'shell' || name === 'run_command') {
    let cmd = String(args.command || '').trim();
    // 去掉开头常见的 cd ...; 前缀，直接突出核心命令
    cmd = cmd.replace(/^cd\s+[^;&]+(?:&&|;)\s*/i, '');
    if (/^Get-ChildItem/i.test(cmd)) return '列出目录文件';
    if (/^Start-Sleep/i.test(cmd)) {
      const sec = cmd.match(/Seconds\s+(\d+)/i)?.[1];
      return sec ? `等待 ${sec} 秒并检查结果` : '等待后台执行';
    }
    if (/^Get-Process/i.test(cmd)) return '检查/清理后台进程';
    return cmd.length > 52 ? `${cmd.slice(0, 52)}…` : cmd;
  }
  if (name === 'spawn_task') {
    const title = String(args.title || args.objective || '').slice(0, 32);
    const w = args.worker || args.engine;
    return w ? `${title} · ${w}` : title;
  }
  if (name === 'wait_tasks') {
    const n = Array.isArray(args.ids) ? args.ids.length : 1;
    return `等待 ${n} 个后台任务`;
  }
  if (name === 'read_task' || name === 'cancel_task' || name === 'review_task') {
    const target = String(args.id || '').slice(0, 24);
    if (name === 'review_task' && args.decision) {
      return `${args.decision === 'accept' ? '通过' : '打回'} ${target}`.trim();
    }
    return target;
  }
  if (name === 'browser') {
    if (args.url) return String(args.url).slice(0, 48);
    if (args.action === 'snapshot') return '读取页面内容';
    if (args.action === 'screenshot') return '截取页面画面';
    if (args.action === 'click') return args.ref || args.selector ? `点击 ${args.ref || args.selector}` : '点击页面元素';
    if (args.action === 'fill') return args.value ? `输入「${String(args.value).slice(0, 24)}」` : '填写输入框';
    if (args.action) return String(args.action);
  }
  if (name && name.startsWith('mcp_browse_')) {
    const sub = name.slice('mcp_browse_'.length);
    if (args.url) return String(args.url).slice(0, 48);
    if (sub === 'execute') return '执行页面脚本';
    if (sub === 'status') return '检查本机浏览器连接';
    if (sub === 'snapshot') return '读取页面内容';
    if (sub === 'screenshot') return '截取页面画面';
    if (sub === 'navigate') return '打开网页';
    return sub;
  }
  if (args.title) return String(args.title).slice(0, 44);
  if (args.query) return String(args.query).slice(0, 44);
  if (args.pattern) return String(args.pattern).slice(0, 44);
  if (args.path) return shortPath(args.path);
  if (args.url) return String(args.url).slice(0, 48);
  if (args.action) return String(args.action);
  if (args.text) return String(args.text).slice(0, 44);
  return '';
}

export function toolLabel(name, args = null) {
  if (!name) return '工具调用';
  if (name === 'browser') {
    return args?.mode === 'real' ? '操作本机浏览器' : '操作内置浏览器';
  }
  if (String(name).startsWith('mcp_browse_')) {
    return '操作本机浏览器';
  }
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
