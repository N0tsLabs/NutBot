// npm run test:e2e 使用隔离的 Electron 窗口和随机端口，不读取日常账号。
const assert = require('node:assert/strict');
// 临时用户目录和随机端口，真实 src/web、Vue、Harness。使用本地报时和虚构服务商，不需要外部模型。
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { pathToFileURL } = require('node:url');
const root = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nut-review-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setPath('userData', fs.mkdtempSync(path.join(tmp, 'user-')));
const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nutbot-e2e-results-'));
console.log('测试记录目录', outputDir);
const save = (n, b) => fs.writeFileSync(path.join(outputDir, n), b);
const output = [];
const log = (name, value) => {
  output.push([name, value]);
  console.log(name, JSON.stringify(value));
  save('observations.json', JSON.stringify(output, null, 2));
};
let h, win, base, token, model;
let presence = { open: true, focused: true };
const run = (expr) => win.webContents.executeJavaScript(expr, true);
const $ = JSON.stringify;
const click = async (sel, txt = '', delay = 220) => {
  // 先等待 Vue 完成请求和渲染，避免在慢机器上点到尚未出现的控件。
  await wait(
    `(()=>{const el=[...document.querySelectorAll(${$(sel)})].find(n=>n.textContent.includes(${$(txt)})&&!n.disabled);if(!el)return false;el.click();return true})()`,
  );
  await sleep(delay);
};
const set = async (sel, val) => {
  await run(
    '(()=>{const e=document.querySelector(' +
      $(sel) +
      ");if(!e)throw Error('no input '+" +
      $(sel) +
      ');e.value=' +
      $(val) +
      ";e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))})()",
  );
  await sleep(55);
};
const nav = (item, wait = 330) => click('.nav-item', item, wait);
const tab = (item, wait) => click('.tab-btn', item, wait);
const btn = (item, wait) => click('button', item, wait);
const shot = async (name) => {
  const [w, h] = win.getContentSize();
  win.setContentSize(w + 1, h);
  await sleep(220);
  win.setContentSize(w, h);
  await sleep(430);
  save(name + '.png', (await win.webContents.capturePage()).toPNG());
};
const textOf = (sel) => run('document.querySelector(' + $(sel) + ')?.innerText');
const toast = () => run("[...document.querySelectorAll('.toast-item')].at(-1)?.innerText");
const url = async (pathname = '/') => {
  await win.loadURL('about:blank');
  await win.loadURL(base + pathname);
  await sleep(880);
  await run('window.confirm=()=>true;true');
};
const wait = async (expr, time = 12000) => {
  const end = Date.now() + time;
  while (Date.now() < end) {
    if (await run(expr)) return;
    await sleep(150);
  }
  throw Error('timeout ' + expr);
};
const api = async (uri, method = 'GET', body) => {
  const r = await fetch(base + '/api/' + uri, {
    method,
    headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  });
  let data = await r.json();
  if (!r.ok) throw Error('API ' + uri + ' ' + data.error?.message);
  return data;
};
const failures = [];
const doTest = async (name, fn) => {
  try {
    await fn();
  } catch (err) {
    failures.push([name, err.message]);
    console.error('未通过', name, err.stack);
    await shot('error-' + name).catch(() => {});
  }
};
function openWindow(desk = false) {
  let old = win;
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    useContentSize: true,
    show: false,
    webPreferences: {
      backgroundThrottling: false,
      contextIsolation: true,
      sandbox: true,
      ...(desk ? { preload: path.resolve(root, 'src/desktop/preload.cjs') } : {}),
    },
  });
  win.webContents.setAudioMuted(true);
  if (old) old.destroy();
  win.webContents.on('console-message', (ev) => {
    if (ev.level === 'error' && !ev.message.includes('Failed to load resource'))
      log('console', ev.message.slice(0, 250));
  });
}
async function testLocalRecognizer({ core, tmp, until, spoken, log, run, textOf }) {
  // 输入源只读取本例生成的 wav，走项目相同的 KWS、VAD、流式与最终识别。
  const { spawn, spawnSync } = require('node:child_process');
  const { createInterface } = require('node:readline');
  const raw = path.join(tmp, 'command-raw.wav');
  const wav = path.join(tmp, 'command.wav');
  const ps = `Add-Type -AssemblyName System.Speech
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer
try {$s.SelectVoice('Microsoft Huihui Desktop')} catch {}
$s.SetOutputToWaveFile('${raw.replaceAll("'", "''")}')
$s.Speak('小坚果给我去看一下浏览器怎么样')
$s.Dispose()`;
  const synth = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    { timeout: 30000, encoding: 'utf8' },
  );
  assert.equal(synth.status, 0, synth.stderr);
  const delayed = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      raw,
      '-af',
      'adelay=3000:all=1',
      '-ar',
      '16000',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      wav,
    ],
    { timeout: 20000, encoding: 'utf8' },
  );
  assert.equal(delayed.status, 0, delayed.stderr);
  const before = spoken(),
    input = [],
    recognized = [];
  const count = await run("window.playEvents.filter(v=>v==='ended').length");
  const listener = (event) => {
    if (event.type === 'message' && event.message?.role === 'user' && !event.message.internal)
      input.push(event.message.text);
  };
  core.events.on('chat.event', listener);
  const proc = spawn(
    process.env.npm_node_execpath || 'node',
    ['src/voice/sherpa-listen.mjs', 'zh-CN', '小坚果', 'wake'],
    {
      env: { ...process.env, N0TS_STT_WAV: wav, N0TS_STT_REALTIME: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      timeout: 45000,
    },
  );
  let stderr = '';
  proc.stderr.on('data', (c) => {
    stderr += c;
  });
  const finish = new Promise((resolve, reject) => {
    proc.once('error', reject);
    proc.once('close', resolve);
  });
  try {
    for await (const line of createInterface({ input: proc.stdout })) {
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      if (event.type === 'wake' || event.type === 'text') recognized.push([event.type, event.text]);
      core.voice.onEngineEvent(event);
    }
    assert.equal(await finish, 0, stderr);
    await until(() => spoken() > before && !core.voice.speaking, 'WAV 播报回执');
    const played = (await run("window.playEvents.filter(v=>v==='ended').length")) - count;
    log('离线语音全链路', { recognized, input, played, answer: await textOf('.deck-answer') });
    assert.deepEqual(input, ['给我去看一下浏览器怎么样']);
    assert.equal(played, 1);
    assert.equal(spoken() - before, 1);
  } finally {
    core.events.off('chat.event', listener);
    if (proc.exitCode === null) proc.kill();
  }
}

async function main() {
  const mod = (file) => import(pathToFileURL(path.join(root, file)).href);
  const { startHarness } = await mod('src/harness/server.js');
  const { createLogger } = await mod('src/core/logger.js');
  h = await startHarness({
    home: path.join(tmp, 'home'),
    port: 0,
    host: '127.0.0.1',
    logger: createLogger('review', { level: 'silent' }),
    lock: false,
  });
  base = 'http://127.0.0.1:' + h.port;
  const core = h.core;
  openWindow();
  const reqs = [];
  win.webContents.session.webRequest.onCompleted({ urls: [base + '/*'] }, (d) => {
    const u = new URL(d.url);
    if (d.method !== 'GET' || d.statusCode >= 400) reqs.push([d.method, u.pathname, d.statusCode]);
  });
  await url();
  await click('.mode-card', '创建主机');
  await set('.wizard-page input[type=password]', 'local-fixture-password');
  await btn('完成并进入', 700);
  await wait("!!document.querySelector('.workspace')");
  token = core.settings.uiToken;
  log('wizard', { mode: core.mode, joinEnabled: (await api('harness')).harness.joinEnabled });
  await run("localStorage.removeItem('n0ts.token')");
  await url('/#t=' + encodeURIComponent(token));
  log(
    'hash-login',
    await run(
      "({login:!!document.querySelector('.auth-page'),workspace:!!document.querySelector('.workspace'),hashPresent:location.hash.startsWith('#t=')})",
    ),
  );
  await run("localStorage.removeItem('n0ts.token')");
  await url();
  if (await run("!!document.querySelector('.auth-page')")) {
    await set('.auth-page input', token);
    await btn('进入工作台', 550);
  }
  log('manual-login', await run("!!document.querySelector('.workspace')"));
  const task = core.sessions.createTask({
    title: '隔离测试任务 A',
    objective: '整理本次评估',
    owner: 'user',
    start: false,
  });
  core.sessions.touch(task.id, { status: 'running' });
  core.projects.create({ name: '测试项目', sessionIds: [task.id] });
  const stamp = new Date().toISOString();
  core.sessions
    .chat(task.id)
    .append({ id: 'msg_fixtureA', role: 'assistant', text: '只属于任务 A 的记录', at: stamp });
  const { sha } = await core.blobs.put(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=',
      'base64',
    ),
  );
  core.chat.append({
    id: 'msg_base',
    role: 'assistant',
    kind: 'text',
    text: '这条只属于主对话',
    images: [sha, { sha, name: 'review.png' }],
    at: stamp,
  });
  core.state.set('chat/todo/main', [
    { content: '从本地载入的计划', text: '从本地载入的计划', status: 'in_progress' },
  ]);
  core.state.updateRoundtable({ enabled: true });
  const observed = [];
  core.events.on('chat.event', (ev) => {
    if (ev.type === 'run.start') observed.push([ev.sessionId, core.chat.runAutoApprove]);
  });
  await url();
  await wait("!!document.querySelector('.msg-row')").catch(async (e) => {
    log('msg-error', await textOf('body'));
    throw e;
  });
  await sleep(400);
  await shot('main');
  log(
    'main-initial',
    await run(
      "({img:[...document.querySelectorAll('.msg-images img')].map(i=>i.naturalWidth),todo:document.body.innerText.includes('从本地载入的计划'),sidebar:document.querySelector('.sidebar').clientWidth})",
    ),
  );
  await doTest('tasks', async () => {
    await nav('任务与执行');
    const rows = (await api('sessions')).tasks;
    log('tasks', {
      api: rows.map((t) => [t.title, t.parentId, t.status]),
      visible: await textOf('.tabs'),
      cards: await run("document.querySelectorAll('.task-card').length"),
    });
    await shot('task-list');
    await nav('项目', 1000);
    await btn('新建项目');
    await set('input[placeholder^="例如：N0tsBot"]', '手工创建的测试项目');
    await btn('保存项目', 530);
    const ids = core.state.keys('project/').map((k) => k.slice(8));
    log('project-save', {
      stored: ids.length,
      fromAPI: (await api('projects')).projects.length,
      ui: await textOf('.tabs'),
      toast: await toast(),
    });
    await shot('project');
    await click('.proj-card .pin-btn');
    await wait("!!document.querySelector('.proj-card.pinned')");
    await click('.pinned .agents-head button');
    await set('.assign-grid select', 'builtin');
    await btn('添加到项目');
    await wait("!!document.querySelector('.assigned-row')");
    const added = await textOf('.assigned-row');
    await click('.assigned-row button');
    await wait("!document.querySelector('.assigned-row')");
    await click('.modal-head button', '关闭');
    log('project-agent', { added, removed: !(await run("!!document.querySelector('.pinned .agent-chip')")) });
    const record = core.projects.get(ids[0]);
    const del = await fetch(base + '/api/projects/' + record.id, {
      method: 'DELETE',
      headers: { authorization: 'Bearer ' + token },
    });
    log('project-delete', { http: del.status, existsAfter: !!core.projects.get(record.id) });
    await nav('对话');
    await click('.delegated-pill', '', 600);
    log('drawer', await textOf('.task-stream'));
    await shot('task-drawer');
    await set('.interject-form input', '现在几点了？');
    await click('.interject-form button', '', 780);
    const user = (s) =>
      s
        .messages(10)
        .messages.filter((m) => m.role === 'user')
        .map((m) => m.text);
    log('interject', { main: user(core.chat), task: user(core.sessions.chat(task.id)) });
  });
  await url();
  const add = async () => {
    await run(
      "(()=>{let f=document.querySelector('input[type=file]'),dt=new DataTransfer();dt.items.add(new File(['测试附件'],'review.txt',{type:'text/plain'}));f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}))})()",
    );
    await sleep(230);
  };
  await doTest('composer', async () => {
    await add();
    await click('.send-btn');
    log('file-only', {
      saved: core.chat.messages(10).messages.some((m) => m.files?.[0]?.name === 'review.txt'),
      toast: await toast(),
      remaining: await run("document.querySelectorAll('.attach-chip').length"),
    });
    await add();
    await click('.msg-actions button', '回复');
    await click('button[title=切换工具权限]');
    await set('.composer-input', '现在几点了？');
    log('before-send', await textOf('.composer'));
    await click('.send-btn', '', 870);
    const last = core.chat
      .messages(50)
      .messages.filter((m) => m.role === 'user')
      .at(-1);
    log('after-send', {
      text: last.text,
      hasFiles: !!last.files,
      hasReply: !!last.replyTo,
      runs: observed,
      last: core.chat.messages(1).messages[0]?.text.slice(0, 90),
    });
    core.chat.active = { runId: 'fixture-busy', abort: new AbortController() };
    try {
      await set('.composer-input', '这是未完成时写的下一条消息');
      await click('.send-btn', '', 380);
      log('busy-composer', {
        toast: await toast(),
        draft: await run("document.querySelector('.composer-input').value"),
      });
    } finally {
      core.chat.active = null;
    }
    await set('.composer-input', '现在几点了？');
    const n = observed.length;
    await run(
      "document.querySelector('.composer-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true}))",
    );
    await sleep(670);
    log('composing-enter', {
      newRuns: observed.length - n,
      draft: await run("document.querySelector('.composer-input').value"),
    });
    await set('.composer-input', '/goal');
    await click('.send-btn');
    log('goal-destination', await textOf('.drawer-title-group'));
    await click('.drawer-head button');
  });
  await doTest('plan', async () => {
    await click('.plan-toggle');
    assert.equal((await api('plan')).planMode, true);
    await click('.plan-toggle');
    assert.equal((await api('plan')).planMode, false);
    await run("window.NutBotVoice('手机语音草稿');true");
    await wait("document.querySelector('.composer-input').value.includes('手机语音草稿')");
    assert.equal(await run("document.querySelector('.chat-stream').innerText.includes('[会话事件]')"), false);
    await set('.composer-input', '');
  });
  await doTest('memory', async () => {
    for (let i = 1; i <= 2; i++)
      core.memory.write({
        key: 'fact/review.day' + i,
        value: {
          text: '来自当天自动提取的事实 ' + i,
          kind: 'fact',
          source: 'chat',
          validFrom: stamp,
          rememberedOn: core.memory.localDay(),
        },
      });
    await nav('记忆');
    for (const t of ['我喜欢蓝色', '我周三打网球']) {
      await set('input[placeholder^=手动记住]', t);
      await click('.mem-box button', '记住', 370);
    }
    log('memory', {
      before: (await api('memory/today')).items.length,
      facts: await run("[...document.querySelectorAll('.mem-text')].map(n=>n.innerText)"),
      keys: Object.keys((await api('memory')).items[0]),
    });
    await sleep(550);
    await shot('memory');
    await btn('撤销今天记住的');
    const undone = (await api('memory/today')).items.length;
    await btn('恢复今天撤销的记忆');
    log('memory-undo', {
      after: undone,
      toast: await toast(),
      restored: (await api('memory/today')).items.length,
    });
  });
  await doTest('connect', async () => {
    await nav('连接', 760);
    await set('.p-card select', 'read');
    log('device-role', {
      toast: await toast(),
      returned: (await api('device-roles')).options.map((r) => r.role),
    });
    await tab('手机与浏览器');
    await btn('生成配对码');
    log('phone-pair', {
      images: await run("document.querySelectorAll('.cards-grid img').length"),
      showsCode: await run("/[0-9]{6}/.test(document.querySelector('.cards-grid').innerText)"),
    });
  });
  await doTest('webhook', async () => {
    await tab('IM 渠道');
    await click('.channel-nav', '通用 Webhook');
    await set('input[placeholder="HMAC 签名密钥"]', 'review-local-fixture');
    await btn('保存渠道', 440);
    log('webhook', await toast());
    await api('channels', 'PUT', {
      name: 'webhook',
      platform: 'webhook',
      transport: 'webhook',
      secret: 'fixture-only',
      allow: ['fixture'],
      primary: true,
      enabled: false,
      options: { outboundUrl: 'http://127.0.0.1:1/' },
    });
    await click('.page-head button', '刷新', 600);
    await btn('保存渠道', 560);
    const cfg = core.state.channel('webhook');
    log('webhook-resave', {
      primary: cfg.primary,
      allowSize: cfg.allow.length,
      enabled: cfg.enabled,
      hasOutbound: !!cfg.options.outboundUrl,
      toast: await toast(),
    });
    await api('channels?name=webhook', 'DELETE');
  });
  await doTest('models', async () => {
    await nav('模型与员工', 1400);
    await tab('决策圆桌');
    log('roundtable', {
      api: (await api('roundtable')).config.enabled,
      ui: await run("document.querySelector('.page-view input[type=checkbox]').checked"),
    });
    await click('.page-view input[type=checkbox]');
    log('roundtable-save', await toast());
  });
  await doTest('employee', async () => {
    await tab('固定员工');
    await btn('聘用员工');
    await set('input[placeholder="如：小码"]', '测试员工');
    await set('.modal textarea', '只回复评审结论。');
    await btn('保存员工', 460);
    const employee = (await api('team')).employees.find((e) => e.name === '测试员工');
    log('employee', {
      toast: await toast(),
      found: !!employee,
      preserved: employee?.instructions === '只回复评审结论。',
      storedInstructions: employee?.instructions?.length,
    });
  });
  await doTest('provider', async () => {
    await api('models', 'PUT', {
      provider: {
        id: 'custom_review',
        name: '本机测试服务',
        baseURL: 'http://127.0.0.1:1/v1',
        custom: true,
        apiKey: 'fixture-placeholder',
        models: [{ id: 'one' }, { id: 'two' }],
      },
      makeDefault: { model: 'one' },
    });
    await nav('审批');
    await nav('模型与员工');
    await wait("!!document.querySelector('.model-chips')");
    const before = (await api('models/quick')).options.filter((o) => o.provider === 'custom_review').length;
    const listed = await run("document.querySelectorAll('.model-chip').length");
    await btn('配置 / 选模型');
    const editable = await run("document.querySelectorAll('.model-check-row').length");
    await btn('保存配置', 610);
    log('models', {
      before,
      listed,
      editable,
      after: (await api('models/quick')).options.filter((o) => o.provider === 'custom_review').length,
    });
    await api('models?provider=custom_review', 'DELETE');
  });
  await doTest('approval', async () => {
    const decision = core.chat.requestApproval({ tool: 'write_file', args: { path: 'review.txt' } });
    await nav('审批', 610);
    await btn('拒绝');
    log('approval-reject', await Promise.race([decision, sleep(1000).then(() => null)]));
  });
  await doTest('settings', async () => {
    await nav('设置', 1300);
    const cb = '.s-card:last-child input[type=checkbox]';
    const read = async () => [
      (await api('backup/settings')).settings.enabled,
      await run('document.querySelector(' + $(cb) + ').checked'),
    ];
    const res = [await read()];
    await click(cb);
    res.push(await read());
    await click(cb);
    res.push(await read());
    log('backup [server,UI]', { states: res, toast: await toast() });
    await set('.sample-text', '这是语音测试，仅作演示');
    await btn('录入测试文本');
    log('voiceprint', await toast());
    await set('input[placeholder^="例如：小克"]', '测试助理');
    await btn('保存助理信息', 820);
    log('profile', (await api('harness')).harness.profile.name);
    await btn('健康诊断', 550);
    const diag = await api('diagnose');
    log('diagnose', {
      checks: diag.checks.length,
      warnings: diag.checks.filter((s) => s.warn).length,
      toast: await toast(),
    });
    await btn('审计日志');
    log('audit', await run("document.querySelectorAll('.audit-row').length"));
    await click('.modal-head button');
    await btn('导出备份', 750);
    log('backup-export', (await api('backup/settings')).backups.length);
  });
  await doTest('automations', async () => {
    await nav('自动化', 530);
    await set('input[placeholder="08:30"]', '07:42');
    await btn('保存简报配置');
    log('briefs', { set: '07:42', stored: (await api('briefs')).briefs.morning.time, toast: await toast() });
    await tab('事件规则');
    await btn('新建事件规则');
    await set('input[placeholder="例如：任务失败通知"]', '测试规则');
    await set('.event-type', 'schedule.failed');
    await set('.modal textarea', '测试规则');
    await btn('保存规则');
    const r = (await api('config')).eventRules.find((r) => r.name === '测试规则');
    log('event-rule', { event: r?.event, action: r?.action, toast: await toast() });
    await tab('技能');
    await btn('新建技能');
    await set('input[placeholder=release-check]', 'review-fixture');
    await set('.modal textarea', '仅做界面检查');
    await btn('保存技能');
    log('skill', {
      saved: (await api('skills')).skills.some((s) => s.name === 'review-fixture'),
      toast: await toast(),
    });
    await tab('定时与简报');
    await click('.page-actions .primary');
    await set('input[placeholder^="例如：每日"]', '测试定时');
    await set('input[placeholder^="0 9"]', '0 9 1 1 *');
    await set('.modal textarea', '测试定时任务，请只回复收到');
    await btn('保存定时任务');
    log('schedule', {
      saved: (await api('schedules')).schedules
        .filter((s) => s.name === '测试定时')
        .map((s) => ({ cron: s.cron, prompt: s.prompt, executor: s.executor })),
      toast: await toast(),
    });
  });
  await doTest('task-management', async () => {
    await nav('任务与执行');
    await btn('新建任务');
    await set('.task-fields input', '测试新建任务');
    await set('.task-fields textarea', '仅用文字做简单回答');
    await set('.task-fields label:nth-child(3) textarea', '逐项检查；保留结果');
    await set('.task-fields label:nth-child(6) select', 'builtin');
    await click('.task-fields button');
    await wait("!!document.querySelector('.task-stream')");
    const created = (await api('sessions')).tasks.find((t) => t.title === '测试新建任务');
    assert.ok(created);
    await click('.task-config summary');
    await set('.task-config input', '待测任务');
    await btn('重命名');
    await wait("document.querySelector('.drawer-head h3')?.textContent==='待测任务'");
    core.sessions.stop(created.id);
    core.sessions.touch(created.id, { status: 'review', lastLine: '检查完成' });
    await wait("!!document.querySelector('.task-review')");
    assert.equal(await run("document.querySelector('.task-review button').disabled"), true);
    await click('.task-review label:first-of-type input');
    assert.equal(await run("document.querySelector('.task-review button').disabled"), true);
    await click('.task-review label:last-of-type input');
    await shot('review-task');
    await btn('验收通过');
    await wait("!document.querySelector('.task-review')");
    const state = core.sessions.get(created.id);
    assert.equal(state.status, 'done');
    assert.equal(state.acceptanceChecks.length, 2);
    await click('.drawer-head button[title=关闭]');
    await wait("!document.querySelector('.task-stream')");
    const selectTask = '.task-card input[aria-label=选择待测任务]';
    await click(selectTask);
    await btn('归档所选');
    await wait('!document.querySelector(' + $(selectTask) + ')');
    assert.ok(core.sessions.get(created.id).archived);
    await click('.page-actions input[type=checkbox]');
    await click(selectTask);
    await btn('还原所选');
    await wait('!document.querySelector(' + $(selectTask) + ')');
    assert.ok(!core.sessions.get(created.id).archived);
    await click('.page-actions input[type=checkbox]');
    await click(selectTask);
    await btn('归档所选');
    await click('.page-actions input[type=checkbox]');
    await click(selectTask);
    await btn('永久删除');
    await wait('!document.querySelector(' + $(selectTask) + ')');
    log('tasks-bulk', { accepted: state.status, deleted: !core.sessions.get(created.id) });
  });
  await doTest('flows', async () => {
    await nav('任务与执行');
    await tab('流程模板');
    await btn('新建流程');
    await set('input[placeholder="项目标准开发流"]', '测试人工流程');
    await set('.step-edit-card select', 'manual');
    await btn('保存流程');
    await click('.task-card button', '运行', 520);
    await tab('流程运行');
    await btn('完成当前人工步', 370);
    log(
      'manual-flow',
      (await api('flow-runs')).runs.map((r) => [r.flowName, r.status]),
    );
  });
  await doTest('responsive', async () => {
    await nav('对话');
    await sleep(350);
    win.setContentSize(390, 844);
    await sleep(420);
    const widths = () =>
      run(
        "Object.fromEntries(['.sidebar','.stage-container','.composer','.send-btn'].map(s=>{const e=document.querySelector(s);const r=e.getBoundingClientRect();return [s,[r.left,r.right,e.scrollWidth]]}))",
      );
    log('390px', await widths());
    await shot('phone');
    await click('[aria-label=打开导航]', '', 260);
    await shot('mobile-nav');
    await click('.mobile-shade');
    log('390px collapsed', await widths());
    for (const width of [390, 320, 768, 1320]) {
      win.setContentSize(width, width < 700 ? 784 : 860);
      await sleep(250);
      const issues = [];
      for (const label of [
        '项目',
        '审批',
        '任务与执行',
        '记忆',
        '模型与员工',
        '自动化',
        '连接',
        '设置',
        '对话',
      ]) {
        if (width < 760) await click('.mobile-nav button', '导航', 70);
        await nav(label, 380);
        const over = await run(
          "Array.from(document.querySelectorAll('.stage-container,.page-view,.chat-stream,.composer,.modal,.drawer-panel,.page-actions,.card,.stage-head,.mobile-nav')).filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.clientWidth,e.scrollWidth])",
        );
        if (over.length) issues.push([label, over]);
        if (width === 390) await shot('mobile-' + label);
      }
      log('layout-' + width, issues);
    }
  });
  await doTest('history', async () => {
    for (let i = 0; i < 70; i++)
      core.chat.append({
        id: 'msg_series' + i,
        role: 'user',
        text: '分页测试 ' + i,
        at: new Date(Date.now() - 100000 + i * 500).toISOString(),
      });
    await url();
    await wait("!!document.querySelector('.load-more button')");
    const get = () =>
      run(
        "(()=>{const ar=[...document.querySelectorAll('.msg-row .msg-paragraph')].map(p=>p.textContent).filter(t=>t.startsWith('分页测试 '));return [ar.length, new Set(ar).size,ar[0],document.querySelector('.chat-stream').scrollTop]})()",
      );
    const before = await get();
    const destination = path.join(tmp, 'conversation.md');
    const ses = win.webContents.session;
    const saveDownload = (_event, item) => item.setSavePath(destination);
    ses.once('will-download', saveDownload);
    try {
      await set('.composer-input', '/export');
      await click('.send-btn');
      for (let attempt = 0; attempt < 100 && !fs.existsSync(destination); attempt++) await sleep(100);
      const contents = fs.readFileSync(destination, 'utf8');
      assert.ok(!contents.includes('[会话事件]'));
      log('export-unloaded', new Set(contents.match(/分页测试 [0-9]+/g)).size);
    } finally {
      ses.off('will-download', saveDownload);
    }
    await click('.load-more button', '', 320);
    log('history', [before, await get()]);
  });
  await doTest('theme', async () => {
    const theme = () => run('document.documentElement.dataset.theme');
    const original = await theme();
    await click('.foot-btn', '主题');
    const changed = await theme();
    await url();
    log('theme', { original, changed, persisted: await theme() });
    await click('.foot-btn', '主题');
    assert.equal(await theme(), original);
  });
  await doTest('client', async () => {
    const password = 'local-test-pair-' + Date.now();
    const settings = {
      port: 0,
      host: '127.0.0.1',
      logger: createLogger('test', { level: 'silent' }),
      lock: false,
    };
    const server = await startHarness({
      ...settings,
      home: path.join(tmp, 'server'),
      password,
      init: { mode: 'server', password, name: '局域网', deviceName: '本地服务器' },
    });
    const oldBase = base;
    let client;
    try {
      client = await startHarness({ ...settings, home: path.join(tmp, 'client') });
      base = 'http://127.0.0.1:' + client.port;
      const joined = await api('server/join', 'POST', {
        serverUrl: 'http://127.0.0.1:' + server.port,
        password,
        deviceName: '测试客户端',
      });
      for (let i = 0; i < 120 && !client.core.serverLink.connected; i++) await sleep(100);
      assert.ok(client.core.serverLink.connected);
      const parent = server.core.sessions.createTask({
        title: '服务器测试任务',
        objective: '测试客户端',
        owner: 'user',
        start: false,
      });
      server.core.sessions.createTask({
        title: '子任务不能单列',
        objective: '测试子任务',
        owner: 'assistant',
        parentId: parent.id,
        start: false,
      });
      await url('/#t=' + encodeURIComponent(joined.uiToken));
      await wait("!!document.querySelector('.workspace')");
      await nav('任务与执行');
      // 默认每 12 秒拉取一次，保持页面打开，不能靠重载才能看见。
      await wait("document.querySelector('.task-card')?.innerText.includes('服务器测试任务')", 30000);
      assert.equal(client.core.sessions.get(parent.id)?.title, '服务器测试任务');
      let forwarded = 0;
      const check = (e) => {
        if (e.type === 'voice.speak') forwarded++;
      };
      client.core.events.on('chat.event', check);
      server.core.events.emit('chat.event', { type: 'voice.speak', text: '本机播报', clientId: 'desktop' });
      const n = await run("document.querySelectorAll('.task-card').length");
      await click('.task-card input');
      await btn('归档所选');
      for (let i = 0; i < 40 && !server.core.sessions.get(parent.id).archived; i++) await sleep(100);
      client.core.events.off('chat.event', check);
      log('server-client', { n, forwarded, archived: server.core.sessions.get(parent.id).archived });
    } finally {
      await win.loadURL('about:blank');
      base = oldBase;
      await client?.close();
      await server.close();
    }
  });
  await doTest('desktop', async () => {
    ipcMain.on('n0ts:get-token', (evt) => {
      evt.returnValue = token;
    });
    ipcMain.handle('n0ts:window-state', () => ({ maximized: false }));
    ipcMain.handle('n0ts:set-theme-icon', () => true);
    ipcMain.handle('n0ts:get-auto-launch', () => false);
    ipcMain.handle('n0ts:update-status', () => ({ status: 'idle' }));
    openWindow(true);
    ipcMain.handle('n0ts:console-browser-frame', () => null);
    ipcMain.handle('n0ts:builtin-browser:show', () => true);
    ipcMain.handle('n0ts:builtin-browser:hide', () => true);
    let pickCount = 0;
    ipcMain.handle('n0ts:builtin-browser:action', (e, act) => {
      if (act === 'pick') pickCount++;
      return {
        ok: true,
        element: { selector: '#sample', tag: 'div', html: '<div>示例</div>' },
        dataUrl:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=',
      };
    });
    ipcMain.on('n0ts:console-window-presence', (e) => {
      e.returnValue = presence;
    });
    ipcMain.handle('n0ts:console-close', () => {
      presence = { open: false, focused: false };
      return true;
    });
    await url();
    await btn('内置浏览器');
    await btn('元素拾取', 650);
    await click('.bb-head button', '关闭');
    log('design-pick', {
      calls: pickCount,
      hasDraft: !!(await run("document.querySelector('.composer-input').value")),
      files: await run("document.querySelectorAll('.attach-chip').length"),
    });
    await nav('设置', 1400);
    await btn('退出登录', 950);
    log(
      'desktop-logout',
      await run(
        "({workspace:!!document.querySelector('.workspace'),login:!!document.querySelector('.auth-page'),tokenInStorage:!!localStorage.getItem('n0ts.token')})",
      ),
    );
  });
  await doTest('deck', async () => {
    const events = [];
    const until = async (condition, label, timeout = 16000) => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (condition()) return;
        await sleep(80);
      }
      throw Error(label + ' 等待超时 ' + JSON.stringify(events.slice(-14)));
    };
    core.voice.createEngine = () => ({
      name: 'test-engine',
      capabilities: { wake: true, ptt: true, fastWake: true, speak: true, interrupt: true },
      startWake(cb) {
        setTimeout(() => {
          cb({ type: 'ready' });
          cb({ type: 'asr-ready' });
        }, 80);
      },
      stopWake() {},
      stopSpeak() {},
      startPtt() {},
      stopPtt() {},
    });
    core.state.updateVoice({
      enabled: false,
      chatEnabled: false,
      ttsProvider: 'system',
      voiceprintEnabled: false,
    });
    core.events.on('chat.event', (e) => {
      if (e.type === 'voice.speak') events.push([e.type, e.speechId, e.text, e.clientId]);
      if (e.type === 'run.start' || e.type === 'run.end') events.push([e.type, e.runId]);
      if (e.type === 'voice.state' && events.at(-1)?.[0] !== e.voice.phase) events.push([e.voice.phase]);
    });
    await url('/command-deck.html#t=' + encodeURIComponent(token));
    await wait("!!document.querySelector('.composer-input')");
    await until(() => core.voice.status().consoleActive && core.voice.status().chatEnabled, '开启中控台');
    await btn('开启语音对话');
    await until(() => core.voice.status().asrReady, '识别器就绪');
    await wait("document.querySelector('.orb-phase-pill').textContent.includes('待命')");
    const spoken = () => reqs.filter(([m, p, s]) => p === '/api/voice/spoken' && s === 200).length;
    const say = (text) => core.voice.onEngineEvent({ type: 'text', grammar: 'dictation', text });
    const wake = () => core.voice.onEngineEvent({ type: 'wake', text: '小坚果', source: 'kws' });
    await run(
      "window.playEvents=[];const original=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){this.addEventListener('playing',()=>window.playEvents.push('playing'));this.addEventListener('ended',()=>window.playEvents.push('ended'));this.addEventListener('pause',()=>window.playEvents.push('pause'));return original.call(this)};true",
    );
    wake();
    say('小坚果');
    await until(() => spoken() >= 1 && !core.voice.speaking, '应答播完');
    say('现在几点了？');
    await until(() => spoken() >= 2 && !core.voice.speaking, '本地报时播完');
    await shot('deck');
    log('deck-tts', {
      events: events.slice(),
      audio: await run('window.playEvents'),
      text: await textOf('.deck-answer'),
      engaged: core.voice.status().engaged,
    });
    for (const width of [320, 390, 768]) {
      win.setContentSize(width, 784);
      await sleep(280);
      if (width === 390) await shot('mobile-deck');
      const problems =
        await run(`['.deck-topbar','.deck-stage','.orb-trigger','.voice-control','.deck-answer','.send-btn'].filter(selector=>{
        const el=document.querySelector(selector)
        const r=el?.getBoundingClientRect()
        return !r||r.left< -1||r.right>innerWidth+1||r.bottom>innerHeight+1||r.top< -1||el.scrollWidth>el.clientWidth+2;
      })`);
      log('deck-layout-' + width, problems);
    }
    win.setContentSize(1320, 860);
    let calls = 0;
    const prompts = [];
    // 在回环地址提供兼容的 HTTP 服务，经过正式的模型选择、请求、解析和语音回传。
    model = require('node:http').createServer(async (req, res) => {
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) raw += chunk;
      const data = JSON.parse(raw);
      const last = data.messages?.filter((m) => m.role === 'user').at(-1);
      // 记忆提取和情景摘要也会引用同一句话，它们走独立的非流式请求。
      if (data.stream) {
        prompts.push(JSON.stringify(last?.content));
        calls++;
        await sleep(250);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const sendPart = (content, reason = null) =>
          res.write(
            'data: ' +
              JSON.stringify({
                id: 'fixture-' + calls,
                model: data.model,
                choices: [{ index: 0, delta: { content }, finish_reason: reason }],
              }) +
              '\n\n',
          );
        sendPart('测试回答，');
        await sleep(80);
        sendPart('第一步先整理工作区。', 'stop');
        res.end('data: [DONE]\n\n');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'fixture-' + calls,
          object: 'chat.completion',
          model: data.model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: '{}' },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 12 },
        }),
      );
    });
    await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve));
    await api('models', 'PUT', {
      provider: {
        id: 'custom_review',
        name: '本机测试服务',
        baseURL: 'http://127.0.0.1:' + model.address().port + '/v1',
        custom: true,
        apiKey: 'fixture-placeholder',
        models: [{ id: 'one' }, { id: 'two' }],
      },
      makeDefault: { model: 'one' },
    });
    say('请帮我安排明天的计划');
    await until(() => spoken() >= 3 && !core.voice.speaking, '追问模型回复');
    log('follow-up', {
      calls,
      reply: await textOf('.deck-answer'),
      phase: core.voice.phase,
      spoken: spoken(),
    });
    assert.ok(prompts.some((text) => text?.includes('请帮我安排明天的计划')));
    say('再给我一份详细的计划');
    await until(() => core.voice.speaking && !core.voice.voiceRunId, '正在朗读');
    await wait("window.playEvents.filter(v=>v==='playing').length>=4");
    await click('.orb-trigger');
    await until(() => !core.voice.speaking && !core.voice.status().engaged, '停止回合');
    log('interrupt', { phase: core.voice.phase, spoken: spoken(), audio: await run('window.playEvents') });
    wake();
    say('小坚果现在几点了');
    await until(() => spoken() >= 4 && !core.voice.speaking, '再次唤醒并连说问题');
    log('wake-again', { events: events.slice(-10), answer: await textOf('.deck-answer') });
    if (process.argv.includes('--wav') || process.env.N0TS_E2E_WAV === '1') {
      await click('.orb-trigger');
      await until(() => !core.voice.status().engaged, '回到待命');
      await testLocalRecognizer({ core, tmp, until, spoken, log, run, textOf });
      assert.equal(prompts.filter((p) => p?.includes('给我去看一下浏览器怎么样')).length, 1);
    }
    presence.focused = false;
    await run("window.dispatchEvent(new Event('blur'))");
    await until(() => !core.voice.status().consoleActive, '中控台失焦');
    const beforeBlur = calls;
    wake();
    say('小坚果这句话不能发送');
    await sleep(400);
    assert.equal(calls, beforeBlur);
    await click('button[title=关闭中控台]');
    await until(() => !core.voice.status().consoleOpen && !core.voice.status().running, '中控台关闭');
    presence = { open: true, focused: true };
    await run("window.dispatchEvent(new Event('focus'))");
    await until(
      () => core.voice.status().consoleActive && core.voice.status().asrReady,
      '重新打开语音中控台',
    );
    log('deck-reopen', { active: core.voice.status().consoleActive, enabled: core.voice.status().enabled });
    await api('models?provider=custom_review', 'DELETE');
    await set('.composer-input', '/compact');
    await click('.send-btn');
    log('deck-compact', {
      didPost: reqs.some(([m, p]) => p === '/api/chat/compact'),
      draft: await run("document.querySelector('.composer-input').value"),
    });
  });
  const read = (name) => output.find(([n]) => n === name)?.[1];
  const requirements = {
    wizard: (r) => r.joinEnabled,
    'hash-login': (r) => r.workspace && !r.hashPresent && !r.login,
    'manual-login': (r) => r === true,
    'main-initial': (r) => r.todo && r.img.length === 2 && r.img.every((n) => n > 0),
    tasks: (r) => r.cards === 1,
    'project-save': (r) => r.stored === 2 && r.fromAPI === 2 && r.ui.includes('(2)'),
    'project-delete': (r) => r.http === 200 && !r.existsAfter,
    drawer: (r) => r.includes('只属于任务 A') && !r.includes('只属于主对话'),
    interject: (r) => r.task.includes('现在几点了？') && !r.main.includes('现在几点了？'),
    'file-only': (r) => r.saved && r.remaining === 0,
    'after-send': (r) => r.hasFiles && r.hasReply && r.runs.some((a) => a[0] === 'main' && a[1]),
    'busy-composer': (r) => r.draft === '这是未完成时写的下一条消息',
    'composing-enter': (r) => !r.newRuns && r.draft === '现在几点了？',
    'goal-destination': (r) => r.includes('长期目标'),
    memory: (r) => r.before === 4 && r.facts.includes('我喜欢蓝色') && r.facts.includes('我周三打网球'),
    'memory-undo': (r) => !r.after && r.restored === 4,
    'device-role': (r) => r.toast === '设备角色已更新' && r.returned.includes('member'),
    'phone-pair': (r) => r.showsCode,
    webhook: (r) => r.includes('已保存渠道'),
    'webhook-resave': (r) => r.primary && r.hasOutbound && r.allowSize === 1 && !r.enabled,
    roundtable: (r) => r.ui && r.api,
    'roundtable-save': (r) => r === '已关闭决策圆桌',
    employee: (r) => r.found && r.preserved,
    models: (r) => [r.before, r.listed, r.editable, r.after].every((n) => n === 2),
    'approval-reject': (r) => r.approved === false,
    'backup [server,UI]': (r) => r.states.every(([a, b]) => a === b) && r.states[0][0] !== r.states[1][0],
    voiceprint: (r) => r === '已录入测试文本',
    profile: (r) => r === '测试助理',
    diagnose: (r) => r.checks > 0 && (!r.warnings || r.toast.includes('关注')),
    audit: (r) => r > 0,
    'backup-export': (r) => r > 0,
    briefs: (r) => r.stored === r.set,
    'event-rule': (r) => r.event === 'schedule.failed' && r.action === 'task',
    skill: (r) => r.saved,
    schedule: (r) => r.saved[0].cron === '0 9 1 1 *',
    'manual-flow': (r) => r[0][1] === 'done',
    '390px': (r) => r['.sidebar'][1] === 0 && r['.send-btn'][1] <= 390,
    history: (r) => r[0][0] === 60 && r[1][0] === 70 && r[1][1] === 70 && r[1][2] === '分页测试 0',
    'design-pick': (r) => r.files === 2 && r.calls === 1,
    'desktop-logout': (r) => !r.workspace && r.login,
    'deck-tts': (r) =>
      r.audio.filter((e) => e === 'ended').length === 2 &&
      r.engaged &&
      r.text.includes('现在是') &&
      r.events.some(([s]) => s === 'thinking'),
    'follow-up': (r) => r.calls >= 1 && r.reply.includes('第一步') && r.spoken === 3,
    interrupt: (r) => r.phase === 'idle' && r.spoken === 3 && r.audio.at(-1) === 'pause',
    'wake-again': (r) => r.answer.includes('现在是'),
    'deck-compact': (r) => r.didPost,
    'export-unloaded': (n) => n === 70,
    'deck-reopen': (r) => r.active && r.enabled,
    'deck-layout-320': (r) => !r.length,
    'deck-layout-390': (r) => !r.length,
    'deck-layout-768': (r) => !r.length,
    'project-agent': (r) => r.added.includes('主责开发') && r.removed,
    'tasks-bulk': (r) => r.accepted === 'done' && r.deleted,
    'server-client': (r) => r.n === 1 && r.archived && !r.forwarded,
    theme: (r) => r.original !== r.changed && r.persisted === r.changed,
  };
  for (const width of [390, 320, 768, 1320]) requirements['layout-' + width] = (r) => !r.length;
  for (const [name, check] of Object.entries(requirements)) {
    try {
      assert.ok(check(read(name)), name);
    } catch {
      failures.push([name, read(name)]);
    }
  }
  for (const [name, msg] of output) if (name === 'console') failures.push([name, msg]);
  log(
    '接口异常',
    reqs.filter(
      ([m, p, s]) =>
        s >= 400 && !(p === '/api/chat/messages' && s === 409) && !(p === '/api/chat/compact' && s === 400),
    ),
  );
  if (read('接口异常').length) failures.push(['接口异常', read('接口异常')]);
  log('校验结果', { checks: Object.keys(requirements).length, failures });
  assert.deepEqual(failures, []);
}
// 必须等 finally 完成清理并返回断言状态。默认的关窗退出可能把失败报告为 0。
app.on('window-all-closed', () => {});
let status = 0;
app
  .whenReady()
  .then(main)
  .catch((e) => {
    status = 1;
    log('error', String(e.stack).slice(0, 600));
  })
  .finally(async () => {
    if (win && !win.isDestroyed()) win.destroy();
    model?.close();
    try {
      await h?.close();
    } catch (err) {
      console.error('测试服务关闭失败', err.message);
      status = 1;
    }
    if (path.dirname(tmp) === os.tmpdir() && path.basename(tmp).startsWith('nut-review-'))
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
      } catch {}
    app.exit(status);
  });
