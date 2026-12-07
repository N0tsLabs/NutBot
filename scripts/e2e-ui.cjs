/**
 * 真实桌面 UI 冒烟测试（不 mock 前端）：
 *   - 启动一个 server + 一个 client，打开 client 的真实界面
 *   - 检查会话列表/对话/图片/工具流水
 *   - 在界面上走一遍批量删除，确认服务器数据真的被删
 *   - 检查办公室侧栏是否就是真实对话页
 *   - 切到手机宽度检查横向溢出
 *
 * 运行：npm run test:e2e
 */
const { app, BrowserWindow } = require('electron');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const PASSWORD = 'e2e-password-2026';
app.disableHardwareAcceleration();
let silent = null;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let server = null;
let client = null;
let win = null;
const homes = [];

function tempHome(name) {
  const dir = mkdtempSync(join(tmpdir(), `n0ts-e2e-${name}-`));
  homes.push(dir);
  return dir;
}

async function waitFor(fn, { timeout = 30_000, interval = 120 } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('waitFor 超时');
    await sleep(interval);
  }
}

async function post(base, path, body, token) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'content-type': 'application/json',
    },
    body: JSON.stringify(body || {}),
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!response.ok) throw new Error(`${path} ${response.status} ${text.slice(0, 300)}`);
  return data;
}

async function main() {
  const { startHarness } = await import(pathToFileURL(join(__dirname, '..', 'src', 'harness', 'server.js')).href);
  const { createLogger } = await import(pathToFileURL(join(__dirname, '..', 'src', 'core', 'logger.js')).href);
  silent = createLogger('e2e', { level: 'silent' });

  // 独立的用户数据目录，避免复用本机登录态/缓存。
  app.setPath('userData', tempHome('electron-user-data'));

  server = await startHarness({
    home: tempHome('server'),
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    password: PASSWORD,
    init: { mode: 'server', password: PASSWORD, name: 'E2E', deviceName: 'E2E-Server' },
    lock: false,
  });
  const serverBase = `http://127.0.0.1:${server.port}`;
  const serverToken = server.core.settings.uiToken;

  client = await startHarness({
    home: tempHome('client'),
    port: 0,
    host: '127.0.0.1',
    logger: silent,
    lock: false,
  });
  const clientBase = `http://127.0.0.1:${client.port}`;
  const joined = await post(clientBase, '/api/server/join', {
    serverUrl: serverBase,
    password: PASSWORD,
    deviceName: 'E2E-Client',
  });
  const clientToken = joined.uiToken;
  await waitFor(() => client.core.serverLink.connected);

  // 准备两个任务：A 用来测对话/图片/办公室，B 用来测批量删除。
  const taskA = server.core.sessions.createTask({
    title: 'E2E 对话与图片',
    objective: '验证客户端能看到服务器的对话和图片',
    owner: 'user',
  });
  const taskB = server.core.sessions.createTask({
    title: 'E2E 批量删除',
    objective: '验证客户端批量删除真的落到服务器',
    owner: 'user',
  });
  const subParent = server.core.sessions.createTask({
    title: 'E2E 父任务',
    objective: '验证子 Agent 不出现在顶层列表',
    owner: 'user',
    start: false,
  });
  const subChild = server.core.sessions.createTask({
    title: 'E2E 子 Agent',
    objective: '只属于父任务',
    parentId: subParent.id,
    owner: 'assistant',
    start: false,
  });

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=',
    'base64',
  );
  const { sha } = await server.core.blobs.put(png);
  const chatA = server.core.sessions.chat(taskA.id);
  chatA.append({ id: 'e2e-user', role: 'user', kind: 'text', text: '帮我看一下这张图', at: new Date().toISOString() });
  chatA.append({
    id: 'e2e-img',
    role: 'assistant',
    kind: 'image',
    text: 'E2E 图片',
    images: [{ sha, name: 'e2e.png' }],
    at: new Date().toISOString(),
  });
  chatA.append({
    id: 'e2e-tool',
    role: 'tool',
    text: '命令退出码 0，写入 123 字节',
    at: new Date().toISOString(),
  });
  chatA.append({
    id: 'e2e-reply-target',
    role: 'assistant',
    kind: 'text',
    text: '这条用来测试引用回复。',
    at: new Date(Date.now() + 1).toISOString(),
  });
  chatA.append({
    id: 'e2e-run-tool',
    role: 'tool',
    tool: 'read_file',
    text: '读取 e2e.txt',
    ok: true,
    step: 0,
    runId: 'run_e2e',
    at: new Date(Date.now() + 2).toISOString(),
  });
  chatA.append({
    id: 'e2e-run-text',
    role: 'assistant',
    kind: 'text',
    text: '这一轮有工具详情。',
    model: 'e2e-model',
    runId: 'run_e2e',
    runMs: 1200,
    steps: 1,
    toolCount: 1,
    usage: { input: 10, output: 5 },
    at: new Date(Date.now() + 3).toISOString(),
  });

  win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    title: 'N0tsBot E2E',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  const consoleErrors = [];
  win.webContents.on('console-message', (event) => {
    if (!event || typeof event !== 'object') return;
    if (event.level === 'error' || event.level === 'warning') consoleErrors.push(String(event.message || ''));
  });
  await win.loadURL(`${clientBase}/#t=${encodeURIComponent(clientToken)}`);

  const evalJs = (expression) => win.webContents.executeJavaScript(expression, true);
  const waitJs = (expression, timeout = 15_000) => waitFor(async () => {
    try { return await evalJs(expression); } catch { return false; }
  }, { timeout });

  await waitJs(`Boolean(document.getElementById('app') && !document.getElementById('app').classList.contains('hidden'))`);
  await waitJs(`Boolean(document.getElementById('chat-input'))`);
  await evalJs(`location.hash='assistant'; true`);
  await sleep(900);

  const failures = [];
  const check = (ok, message, detail = '') => {
    if (!ok) failures.push({ message, detail });
  };

  // 1. 客户端能看到服务器任务
  const sessions = await evalJs(`(async () => (await (await fetch('/api/sessions', { headers: { authorization: 'Bearer ' + ${JSON.stringify(clientToken)} } })).json()))()`);
  check(sessions.tasks?.some((task) => task.id === taskA.id), '客户端看不到服务器任务');
  const subParentView = sessions.tasks?.find((task) => task.id === subParent.id);
  check(Boolean(subParentView), '顶层父任务没有出现在客户端');
  check(!sessions.tasks?.some((task) => task.id === subChild.id), '子 Agent 出现在顶层会话列表');
  check(subParentView?.subagentCount === 1, '顶层会话没有正确汇总子 Agent 数量');

  // 2. 打开任务 A，检查图片和工具流水
  const opened = await evalJs(`(() => {
    document.querySelector('.session-picker-btn')?.click();
    return Boolean(document.querySelector('.session-picker-modal'));
  })()`);
  check(opened, '会话选择器打不开');
  await sleep(500);
  const clickedA = await evalJs(`(() => {
    const row=[...document.querySelectorAll('.session-picker-modal button')].find(n=>n.textContent.includes('E2E 对话与图片'));
    if(!row) return {ok:false, text:document.querySelector('.session-picker-modal')?.innerText?.slice(0,300)};
    row.click(); return {ok:true};
  })()`);
  check(clickedA.ok, '会话列表里找不到任务 A', JSON.stringify(clickedA));
  await sleep(1400);
  const chatState = await evalJs(`(() => {
    const list=document.getElementById('chat-list');
    const imgs=[...list.querySelectorAll('img.chat-image')];
    return {
      text:list.innerText,
      images:imgs.length,
      loaded:imgs.filter(i=>i.complete&&i.naturalWidth>0).length,
      broken:list.querySelectorAll('.chat-image-frame.broken').length,
    };
  })()`);
  check(!/命令退出码|写入 \\d+ 字节/.test(chatState.text), '对话里仍然出现工具流水', chatState.text.slice(0, 200));
  check(chatState.images === 1, '对话图片数量不对', JSON.stringify(chatState));
  check(chatState.loaded === 1, '客户端没有显示服务器上的图片', JSON.stringify(chatState));

  // 2.5 单条消息引用回复：点「回复」后输入框上方要显示目标原文，取消后收起
  const replyPicked = await evalJs(`(() => {
    const target=[...document.querySelectorAll('#chat-list .chat-msg.assistant')].find((node)=>node.innerText.includes('这条用来测试引用回复'));
    const btn=target?.querySelector('.chat-reply');
    if(!btn) return null;
    btn.click();
    const bar=document.getElementById('chat-reply-bar');
    return { hidden:bar?.hidden, text:bar?.innerText||'' };
  })()`);
  check(replyPicked && replyPicked.hidden === false && replyPicked.text.includes('这条用来测试引用回复'), '引用回复栏没有显示目标消息', JSON.stringify(replyPicked));
  const replyClosed = await evalJs(`(() => {
    document.querySelector('#chat-reply-bar .reply-close')?.click();
    return document.getElementById('chat-reply-bar')?.hidden === true;
  })()`);
  check(replyClosed, '取消引用后回复栏没有收起');

  // 2.6 页脚统一：有工具的运行消息才有详情；详情/回复/复制同字号同高度；展开不挤走按钮
  const footState = await evalJs(`(() => {
    const feet=[...document.querySelectorAll('#chat-list .chat-foot')];
    const runFoot=feet.find((foot)=>foot.querySelector('.chat-detail'));
    const plainFoot=feet.find((foot)=>!foot.querySelector('.chat-detail') && foot.querySelector('.chat-reply'));
    const style=(node)=>{ if(!node) return null; const cs=getComputedStyle(node); const box=node.getBoundingClientRect(); return { fs:cs.fontSize, h:Math.round(box.height), y:Math.round(box.y) }; };
    return {
      hasRun:Boolean(runFoot), hasPlain:Boolean(plainFoot),
      staticDetail:Boolean(document.querySelector('#chat-list .run-summary.static')),
      detail:style(runFoot?.querySelector('.chat-detail')),
      reply:style(runFoot?.querySelector('.chat-reply')),
      copy:style(runFoot?.querySelector('.chat-copy')),
    };
  })()`);
  check(footState.hasRun && footState.hasPlain, '页脚没有统一覆盖运行消息和普通消息', JSON.stringify(footState));
  check(!footState.staticDetail, '没有工具调用也显示了假详情', JSON.stringify(footState));
  check(
    footState.detail && footState.reply && footState.copy
      && footState.detail.fs === footState.reply.fs && footState.reply.fs === footState.copy.fs
      && Math.abs(footState.detail.h - footState.reply.h) <= 1
      && Math.abs(footState.detail.h - footState.copy.h) <= 1,
    '详情 / 回复 / 复制 字号或高度不一致',
    JSON.stringify(footState),
  );
  const detailOpened = await evalJs(`(() => {
    const btn=document.querySelector('#chat-list .chat-detail');
    const reply=document.querySelector('#chat-list .chat-reply');
    const before=Math.round(reply?.getBoundingClientRect().y || 0);
    btn?.click();
    const panel=btn?.closest('.chat-foot')?.querySelector('.run-steps');
    return { panel:Boolean(panel && !panel.hidden), before, after:Math.round(reply?.getBoundingClientRect().y || 0) };
  })()`);
  check(detailOpened.panel, '点击详情没有展开工具列表', JSON.stringify(detailOpened));
  check(Math.abs(detailOpened.after - detailOpened.before) <= 1, '展开详情把回复按钮挤走了', JSON.stringify(detailOpened));
  await evalJs(`document.querySelector('#chat-list .chat-detail')?.click(); true`);

  // 3. 会话管理布局 + 批量删除
  await evalJs(`document.querySelector('.session-picker-btn')?.click(); true`);
  await sleep(500);
  await evalJs(`(() => { const b=[...document.querySelectorAll('.modal button')].find(n=>n.textContent.trim()==='管理'); b?.click(); return Boolean(b); })()`);
  await sleep(700);
  const managerLayout = await evalJs(`(() => {
    const modal=document.querySelector('.modal'); const box=document.querySelector('.session-manager');
    if(!modal||!box) return null;
    const m=modal.getBoundingClientRect(), b=box.getBoundingClientRect();
    return { modalRight:Math.round(m.right), boxRight:Math.round(b.right), modalWidth:Math.round(m.width), boxWidth:Math.round(b.width) };
  })()`);
  check(managerLayout && Math.abs(managerLayout.modalRight - managerLayout.boxRight) <= 2, '会话管理右侧仍有空白', JSON.stringify(managerLayout));
  const childHiddenInManager = await evalJs(`(() => ![...document.querySelectorAll('.session-manager-title')].some((node) => node.textContent.includes('E2E 子 Agent')))()`);
  check(childHiddenInManager, '会话管理里出现了子 Agent');

  const selectedB = await evalJs(`(() => {
    const row=[...document.querySelectorAll('.session-manager-item')].find(n=>n.querySelector('.session-manager-title')?.textContent.includes('E2E 批量删除'));
    if(!row) return false;
    row.querySelector('input[type=checkbox]').click();
    return true;
  })()`);
  check(selectedB, '会话管理里找不到任务 B');
  await sleep(250);
  await evalJs(`(() => { const b=[...document.querySelectorAll('.session-manager-foot button')].find(n=>n.textContent.trim()==='批量删除'); b?.click(); return Boolean(b); })()`);
  await sleep(350);
  await evalJs(`(() => { const b=[...document.querySelectorAll('.modal button')].find(n=>n.textContent.trim()==='彻底删除'); b?.click(); return Boolean(b); })()`);
  await sleep(1200);
  check(!server.core.sessions.get(taskB.id), '批量删除没有删掉服务器任务');
  check(!client.core.sessions.get(taskB.id), '批量删除没有反映到客户端');

  // 3.5 批量归档 / 已归档还原，同样必须落到服务器
  const taskC = server.core.sessions.createTask({
    title: 'E2E 归档还原',
    objective: '验证客户端批量归档和还原',
    owner: 'user',
  });
  await evalJs(`location.hash='assistant'; true`);
  await sleep(500);
  await evalJs(`document.querySelector('.session-picker-btn')?.click(); true`);
  await sleep(400);
  await evalJs(`(() => { const b=[...document.querySelectorAll('.modal button')].find(n=>n.textContent.trim()==='管理'); b?.click(); return Boolean(b); })()`);
  await sleep(500);
  const archivedC = await evalJs(`(() => {
    const row=[...document.querySelectorAll('.session-manager-item')].find(n=>n.querySelector('.session-manager-title')?.textContent.includes('E2E 归档还原'));
    if(!row) return false;
    row.querySelector('input[type=checkbox]').click();
    return true;
  })()`);
  check(archivedC, '会话管理里找不到任务 C');
  await sleep(200);
  await evalJs(`(() => { const b=[...document.querySelectorAll('.session-manager-foot button')].find(n=>n.textContent.trim()==='批量归档'); b?.click(); return Boolean(b); })()`);
  await sleep(900);
  const bulkArchiveOk = server.core.sessions.get(taskC.id)?.archived === true;
  check(bulkArchiveOk, '批量归档没有落到服务器');
  await evalJs(`(() => { const b=[...document.querySelectorAll('.session-manager-tab')].find(n=>n.textContent.includes('已归档')); b?.click(); return Boolean(b); })()`);
  await sleep(500);
  const restoredC = await evalJs(`(() => {
    const row=[...document.querySelectorAll('.session-manager-item')].find(n=>n.querySelector('.session-manager-title')?.textContent.includes('E2E 归档还原'));
    if(!row) return false;
    row.querySelector('input[type=checkbox]').click();
    return true;
  })()`);
  check(restoredC, '已归档里找不到任务 C');
  await sleep(200);
  await evalJs(`(() => { const b=[...document.querySelectorAll('.session-manager-foot button')].find(n=>n.textContent.trim()==='批量还原'); b?.click(); return Boolean(b); })()`);
  await sleep(900);
  const bulkArchiveRestoreOk = server.core.sessions.get(taskC.id)?.archived === false;
  check(bulkArchiveRestoreOk, '批量还原没有落到服务器');
  await post(clientBase, '/api/sessions/update', { sid: taskC.id, action: 'delete' }, clientToken);
  await evalJs(`document.getElementById('modal-root').classList.add('hidden'); document.getElementById('modal-root').replaceChildren(); true`);

  // 4. 办公室侧栏必须是真实对话页
  await evalJs(`document.getElementById('modal-root').classList.add('hidden'); document.getElementById('modal-root').replaceChildren(); location.hash='console'; true`);
  await sleep(3500);
  const officeOpened = await evalJs(`(() => {
    const d=document.querySelector('.office-frame')?.contentDocument;
    if(!d) return false;
    const g=[...d.querySelectorAll('.group-label')].find(n=>n.textContent.includes('已完成'));
    if (g && !g.closest('.group')?.classList.contains('open')) g.click();
    const row=[...d.querySelectorAll('.session-row')].find(n=>n.querySelector('.row-title')?.textContent.includes('E2E 对话与图片'));
    if(!row) return false;
    row.click(); return true;
  })()`);
  check(officeOpened, '办公室里打不开任务 A');
  await sleep(2500);
  const officeState = await evalJs(`(() => {
    const d=document.querySelector('.office-frame')?.contentDocument;
    const f=d?.getElementById('realChatFrame');
    const idoc=f?.contentWindow?.document;
    if(!idoc) return null;
    const text=idoc.getElementById('chat-list')?.innerText || '';
    const imgs=[...idoc.querySelectorAll('#chat-list img.chat-image')];
    return {
      realMode:d.getElementById('sessionView')?.classList.contains('real-mode'),
      messages:idoc.querySelectorAll('#chat-list .chat-msg').length,
      toolText:/命令退出码|写入 \\d+ 字节/.test(text),
      images:imgs.length,
      loaded:imgs.filter(i=>i.complete&&i.naturalWidth>0).length,
    };
  })()`);
  check(officeState?.realMode, '办公室没有使用真实对话页');
  check(officeState?.messages > 0, '办公室对话没有消息', JSON.stringify(officeState));
  check(!officeState?.toolText, '办公室仍然显示工具流水', JSON.stringify(officeState));
  check(officeState?.images === 1 && officeState?.loaded === 1, '办公室图片没有加载', JSON.stringify(officeState));

  // 4.5 主题切换后刷新仍保留
  const themeBefore = await evalJs(`document.documentElement.dataset.theme`);
  await evalJs(`document.getElementById('theme-toggle')?.click(); true`);
  await sleep(300);
  const themeAfter = await evalJs(`document.documentElement.dataset.theme`);
  check(Boolean(themeAfter) && themeAfter !== themeBefore, '主题切换没有生效', `${themeBefore} -> ${themeAfter}`);
  await win.webContents.reload();
  await waitJs(`Boolean(document.getElementById('app') && !document.getElementById('app').classList.contains('hidden'))`, 20_000);
  const themeReload = await evalJs(`document.documentElement.dataset.theme`);
  check(themeReload === themeAfter, '刷新后主题没有保留', `${themeAfter} -> ${themeReload}`);

  // 5. 手机宽度：对话、会话管理、办公室都不能横向溢出
  win.setContentSize(390, 844);
  await sleep(700);
  await evalJs(`location.hash='assistant'; true`);
  await sleep(1200);
  const mobileAssistantOverflow = await evalJs(`document.body.scrollWidth > innerWidth + 1`);
  await evalJs(`document.querySelector('.session-picker-btn')?.click(); true`);
  await sleep(400);
  await evalJs(`(() => { const b=[...document.querySelectorAll('.modal button')].find(n=>n.textContent.trim()==='管理'); b?.click(); return Boolean(b); })()`);
  await sleep(500);
  const mobileManager = await evalJs(`(() => {
    const modal=document.querySelector('.modal'); const box=document.querySelector('.session-manager');
    if(!modal||!box) return null;
    const m=modal.getBoundingClientRect(), b=box.getBoundingClientRect();
    return { modalRight:Math.round(m.right), boxRight:Math.round(b.right), modalWidth:Math.round(m.width), innerWidth };
  })()`);
  check(mobileManager && Math.abs(mobileManager.modalRight - mobileManager.boxRight) <= 2, '手机宽度下会话管理右侧仍有空白', JSON.stringify(mobileManager));
  check(mobileManager && mobileManager.modalWidth <= 390, '手机宽度下会话管理超出屏幕', JSON.stringify(mobileManager));
  await evalJs(`document.getElementById('modal-root').classList.add('hidden'); document.getElementById('modal-root').replaceChildren(); true`);

  await evalJs(`location.hash='console'; true`);
  await sleep(2800);
  const mobileOfficeOverflow = await evalJs(`(() => {
    const d=document.querySelector('.office-frame')?.contentDocument;
    return Boolean(d && d.body.scrollWidth > d.defaultView.innerWidth + 1);
  })()`);
  const mobileOfficeChat = await evalJs(`(() => {
    const d=document.querySelector('.office-frame')?.contentDocument;
    if(!d) return null;
    const row=[...d.querySelectorAll('.session-row')][0];
    row?.click();
    return Boolean(row);
  })()`);
  await sleep(1800);
  const mobileOfficeChatState = await evalJs(`(() => {
    const d=document.querySelector('.office-frame')?.contentDocument;
    const f=d?.getElementById('realChatFrame');
    const idoc=f?.contentWindow?.document;
    if(!idoc) return null;
    return {
      overflow: idoc.body.scrollWidth > idoc.defaultView.innerWidth + 1,
      composer: Boolean(idoc.querySelector('.chat-composer')),
      realMode: d.getElementById('sessionView')?.classList.contains('real-mode'),
    };
  })()`);
  check(!mobileAssistantOverflow, '手机宽度下对话页横向溢出');
  check(!mobileOfficeOverflow, '手机宽度下办公室横向溢出');
  check(mobileOfficeChat, '手机宽度下办公室打不开会话');
  check(Boolean(mobileOfficeChatState?.realMode), '手机宽度下办公室没有使用真实对话', JSON.stringify(mobileOfficeChatState));
  check(Boolean(mobileOfficeChatState?.composer), '手机宽度下办公室没有真实输入框', JSON.stringify(mobileOfficeChatState));
  check(!mobileOfficeChatState?.overflow, '手机宽度下办公室对话横向溢出', JSON.stringify(mobileOfficeChatState));

  // 6. 路由巡检：没有横向溢出，没有控制台错误
  for (const route of ['assistant', 'approvals', 'connect', 'models', 'memory', 'automation', 'settings', 'console']) {
    await evalJs(`location.hash=${JSON.stringify(route)}; true`);
    await sleep(route === 'console' ? 2200 : 900);
  }
  // 模型搜索：DeepSeek 必须出现在第一屏，而不是被前端按字母重排挤下去。
  await evalJs(`location.hash='models'; true`);
  await sleep(900);
  const modelSearchFirst = await evalJs(`(async () => {
    const input = document.querySelector('#models-search');
    if (!input) return '';
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'deepseek');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 900));
    return document.querySelector('.provider-row')?.textContent?.trim() || '';
  })()`);
  check(/DeepSeek/.test(modelSearchFirst), '模型搜索 deepseek 第一屏不是 DeepSeek', modelSearchFirst);
  check(consoleErrors.length === 0, '前端有控制台错误', consoleErrors.slice(0, 3).join(' | '));

  const report = {
    ok: failures.length === 0,
    checks: {
      clientSeesServerTask: true,
      subagentsHidden: !sessions.tasks?.some((task) => task.id === subChild.id) && childHiddenInManager,
      subagentCount: subParentView?.subagentCount === 1,
      imageFromServer: chatState.loaded === 1,
      replyQuoteShows: Boolean(replyPicked && replyPicked.hidden === false && replyPicked.text.includes('这条用来测试引用回复')),
      replyQuoteClears: replyClosed,
      footerUnified: footState.hasRun && footState.hasPlain && !footState.staticDetail,
      detailButtonsAligned: Boolean(footState.detail && footState.reply && footState.copy
        && footState.detail.fs === footState.reply.fs && footState.reply.fs === footState.copy.fs
        && Math.abs(footState.detail.h - footState.reply.h) <= 1
        && Math.abs(footState.detail.h - footState.copy.h) <= 1),
      detailDoesNotJump: detailOpened.panel && Math.abs(detailOpened.after - detailOpened.before) <= 1,
      toolTextHidden: !/命令退出码|写入 \\d+ 字节/.test(chatState.text),
      sessionManagerFillsModal: managerLayout && Math.abs(managerLayout.modalRight - managerLayout.boxRight) <= 2,
      bulkDeleteHitsServer: !server.core.sessions.get(taskB.id),
      bulkArchiveRestore: bulkArchiveOk && bulkArchiveRestoreOk,
      officeUsesRealChat: Boolean(officeState?.realMode),
      officeImageLoaded: officeState?.loaded === 1,
      themePersists: themeReload === themeAfter,
      mobileNoOverflow: !mobileAssistantOverflow && !mobileOfficeOverflow,
      mobileManagerFits: mobileManager && Math.abs(mobileManager.modalRight - mobileManager.boxRight) <= 2 && mobileManager.modalWidth <= 390,
      mobileOfficeChat: Boolean(mobileOfficeChatState?.realMode && mobileOfficeChatState?.composer && !mobileOfficeChatState?.overflow),
      modelSearchRelevance: /DeepSeek/.test(modelSearchFirst),
      consoleClean: consoleErrors.length === 0,
    },
    failures,
  };
  console.log(JSON.stringify(report, null, 2));
  if (failures.length) process.exitCode = 1;
}

app.whenReady().then(main).catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  try { win?.destroy(); } catch { /* ignore */ }
  try { await client?.close(); } catch { /* ignore */ }
  try { await server?.close(); } catch { /* ignore */ }
  for (const dir of homes) {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  setTimeout(() => app.quit(), 200);
});
