/**
 * 跨设备中继（`/peer/rpc`、`/link` 通道）允许调用的本机接口白名单。
 *
 * 配对只说明「这台设备属于同一个 Harness」，不等于「可以调用对方的任何管理接口」。
 * 以前 `/peer/rpc` 把 path/method 原样透传给本机 API（而本机 API 又必须带 uiToken），
 * 于是任何一台已配对设备都能以本机身份改配置、换模型、删技能；这里按
 * 「方法 + 路径」把跨设备能力收敛到真正需要的那几个：
 *   - 设备执行（device-tools 自己还会再过一遍命令策略）
 *   - 任务创建 / 查询 / 取消 / 批准 / 拒绝（任务只存在于执行它的设备上）
 *   - 附件按内容哈希读取（blob 是内容寻址的，读不出别的东西）
 *   - 给大脑发消息、批准工具调用
 *   - MCP 工具发现与调用（MCP 可能只装在某台设备上）
 *   - 手机端动作执行
 *
 * 新增跨设备能力时必须在这里加一条，否则目标设备一律 403。
 * 只允许 `/api/...`：`/peer/*`、静态文件和初始化接口都不该经中继执行。
 */

/** @type {{ methods: string[], pattern: RegExp }[]} */
const RULES = [
  { methods: ['GET'], pattern: /^\/api\/health$/ },
  { methods: ['POST'], pattern: /^\/api\/device\/exec$/ },
  { methods: ['GET'], pattern: /^\/api\/mcp\/tools$/ },
  { methods: ['POST'], pattern: /^\/api\/mcp\/call$/ },
  { methods: ['PUT', 'DELETE'], pattern: /^\/api\/mcp$/ },
  { methods: ['POST'], pattern: /^\/api\/chat\/messages$/ },
  { methods: ['POST'], pattern: /^\/api\/chat\/approve$/ },
  { methods: ['POST'], pattern: /^\/api\/phone\/exec$/ },
  { methods: ['GET'], pattern: /^\/api\/blob\/[a-f0-9]{64}$/ },
  { methods: ['GET', 'POST'], pattern: /^\/api\/tasks$/ },
  { methods: ['GET'], pattern: /^\/api\/tasks\/[^/]+$/ },
  { methods: ['POST'], pattern: /^\/api\/tasks\/[^/]+\/(cancel|approve|reject)$/ },
];

/**
 * 判断一次跨设备调用是否被允许。
 * @param {string} method HTTP 方法
 * @param {string} path 原始路径（可带查询串，例如 `/api/tasks?limit=20`）
 * @returns {{ ok: boolean, code: string, message: string }} 拒绝时 message 里带原因
 */
export function checkPeerRpc(method, path) {
  const verb = String(method || 'GET').toUpperCase();
  const raw = String(path || '');
  if (!raw.startsWith('/') || /[\r\n]/.test(raw)) {
    return deny('peer_rpc_bad_path', `跨设备调用路径非法：${raw.slice(0, 80)}`);
  }
  // 查询串不参与匹配（`/api/tasks?local=1` 与 `/api/tasks` 是同一条规则），
  // 也顺手挡掉 `/api/tasks/../x` 这类目录穿越写法。
  const pathname = raw.split('?')[0].split('#')[0];
  if (pathname.split('/').some((part) => part === '..' || part === '.')) {
    return deny('peer_rpc_bad_path', `跨设备调用路径非法：${raw.slice(0, 80)}`);
  }
  for (const rule of RULES) {
    if (rule.methods.includes(verb) && rule.pattern.test(pathname)) return { ok: true, code: '', message: '' };
  }
  return deny('peer_rpc_forbidden', `跨设备不允许调用 ${verb} ${pathname}（不在白名单内）`);
}

/** 白名单快照（诊断/文档用）。 */
export function peerRpcAllowList() {
  return RULES.map((rule) => ({ methods: rule.methods.slice(), pattern: rule.pattern.source }));
}

function deny(code, message) {
  return { ok: false, code, message };
}
