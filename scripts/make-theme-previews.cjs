/* ============================================================================
   make-theme-previews.cjs · 生成主题预览图
   ---------------------------------------------------------------------------
   设置 → 外观里的主题卡片要放「真实的样式预览」，不是手画的小缩略图；
   预览弹窗里还要看得到中控台和对话页两个界面。
   所以这里用真的应用界面渲染截图存成 PNG：

       node_modules/electron/dist/electron.exe scripts/make-theme-previews.cjs

   产出（会被同步到 Android）：
       src/web/theme-preview-amber.png        对话页 · 磷光终端
       src/web/theme-preview-frost.png        对话页 · 北欧冷雾
       src/web/theme-preview-deck-amber.png   中控台 · 磷光终端
       src/web/theme-preview-deck-frost.png   中控台 · 北欧冷雾

   几个有意为之的取舍：
   1) 预览里是演示对话，不是用户真实聊天记录 —— 截图会进版本库，
      不能把私人内容带出去。所以这个脚本把 /api/chat/messages 的返回
      重定向到一段演示消息，真实历史压根不会进页面。
      消息是喂给应用自己的渲染器的，所以气泡、时间、模型名全都是真的排版。
   2) 独立的 userData 目录：预览进程不碰你正在用的那份 localStorage / 配置。
   3) 换主题只改 document.documentElement.dataset.theme（或者 URL 参数），
      不写 localStorage、不写配置：跑这个脚本不会改掉你正在用的主题。
   4) 重新生成之后，记得把 app.js 里 themeCards() 的 ?v= 往上抬一位 ——
      预览图是静态资源，浏览器默认缓存一天，不抬版本号浏览器看不到新图。
   ========================================================================== */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'src', 'web');
const PORT = Number(process.env.N0TS_PORT || 17890);
const WIDTH = Number(process.env.PREVIEW_W || 1280);
const HEIGHT = Number(process.env.PREVIEW_H || 840);
const SHOT_HEIGHT = Number(process.env.PREVIEW_SHOT_H || 500);
const THEMES = [
  { id: 'amber', name: '磷光终端' },
  { id: 'frost', name: '北欧冷雾' },
];

/* 要截的两个界面 */
const PAGES = [
  {
    id: 'chat',
    url: (theme, token) => `index.html?token=${encodeURIComponent(token)}#assistant`,
    out: (theme) => `theme-preview-${theme.id}.png`,
    region: `(() => {
      const sidebar = document.querySelector('.sidebar');
      const right = sidebar ? Math.round(sidebar.getBoundingClientRect().right) : 0;
      const left = Math.max(0, right);
      return { x: left, y: 0, width: Math.max(320, Math.round(window.innerWidth - left)), height: Math.min(${SHOT_HEIGHT}, Math.round(window.innerHeight)) };
    })()`,
  },
  {
    id: 'deck',
    /* 中控台开头有开机动画，要等它自己退掉（.done）才截得到真正的控制台。 */
    url: (theme, token) => `command-deck.html?theme=${theme.id}&token=${encodeURIComponent(token)}`,
    out: (theme) => `theme-preview-deck-${theme.id}.png`,
    region: `({ x: 0, y: 0, width: Math.round(window.innerWidth), height: Math.round(window.innerHeight) })`,
  },
];

/* 预览用的演示对话：真对话那么长，卡片里才看得出气泡、提示符、配色对不对。
   内容全是演示文字，不含任何真实聊天记录。 */
const DEMO_MESSAGES = [
  {
    id: 'preview-1',
    role: 'user',
    text: '把首页左下角清一下，主题切换和内置浏览器都搬到设置里去。',
    at: '2026-12-24T09:12:08.000Z',
  },
  {
    id: 'preview-2',
    role: 'assistant',
    text: '好。主题改成「设置 → 外观」里的小卡片，每套主题配一张预览图，点一下就切；内置浏览器是工具不是导航，入口也放到设置里。',
    at: '2026-12-24T09:12:40.000Z',
    model: 'deepseek/deepseek-v4.1-flash',
  },
  {
    id: 'preview-3',
    role: 'user',
    text: '输入框也要改回上下两行：上面输入，下面一排选项。',
    at: '2026-12-24T09:13:12.000Z',
  },
  {
    id: 'preview-4',
    role: 'assistant',
    text: '改好了：上面一整行输入，下面一排选项 —— 左边是入口，右边是状态、模型和发送。提示符列固定 62px，输入文字的起点和上面的正文是同一条竖线。',
    at: '2026-12-24T09:13:44.000Z',
    model: 'deepseek/deepseek-v4.1-flash',
  },
  {
    id: 'preview-5',
    role: 'user',
    text: '用模拟选择器选一个元素呢？',
    at: '2026-12-24T09:14:20.000Z',
  },
  {
    id: 'preview-6',
    role: 'assistant',
    text: '不再往输入框里塞一堆选择器文字了。现在抓到的元素会变成一张附件卡片，和图片、文件一样挂在输入框上面：左边是元素截图，右边写着选中的元素和它来自哪个页面。',
    at: '2026-12-24T09:14:58.000Z',
    model: 'deepseek/deepseek-v4.1-flash',
  },
  {
    id: 'preview-7',
    role: 'user',
    text: '行，那两套主题都看看效果。',
    at: '2026-12-24T09:15:30.000Z',
  },
  {
    id: 'preview-8',
    role: 'assistant',
    text: '这是磷光终端：深色底、磷光绿是助手、冷蓝是用户，提示符用等宽字排。再切到北欧冷雾就是浅色那套：助手白底墨字、用户冷蓝气泡。',
    at: '2026-12-24T09:15:58.000Z',
    model: 'deepseek/deepseek-v4.1-flash',
  },
];

const DEMO_BODY = JSON.stringify({ ok: true, messages: DEMO_MESSAGES, hasMore: false, todos: [] });

/* 演示数据放在界面目录里临时写一个 JSON 文件，
   这样重定向目标和页面同源（同源才不会被跨域预检拦掉）。
   文件名带进程号：静态资源默认缓存一天，同名会拿到上一次的旧数据。
   跑完立刻删掉，不留在仓库里。 */
const DEMO_FILE = `preview-demo-chat-${process.pid}.json`;

function writeDemoFile() {
  const file = path.join(OUT_DIR, DEMO_FILE);
  fs.writeFileSync(file, DEMO_BODY);
  return file;
}

/* 清掉上一次跑剩下的演示文件（脚本中途挂了也会留下）。 */
function sweepDemoFiles() {
  for (const name of fs.readdirSync(OUT_DIR)) {
    if (/^preview-demo-chat-.*\.json$/.test(name)) {
      try { fs.unlinkSync(path.join(OUT_DIR, name)); } catch { /* ignore */ }
    }
  }
}

function token() {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'harness.json'), 'utf8'));
  return String(raw.uiToken || '');
}

/* 等应用真的启动完。
   注意页面 CSP 是 script-src 'self'，这里不能用 eval，只能按页面类型分支判断。 */
const READY_JS = `(async (kind) => {
  for (let i = 0; i < 420; i += 1) {
    const booting = document.body.classList.contains('booting');
    if (kind === 'chat' && document.querySelector('#chat-list') && !booting) return 'ready';
    if (kind === 'deck') {
      const boot = document.getElementById('bootScreen');
      if (document.querySelector('#orb') && boot && boot.classList.contains('done')) return 'ready';
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return 'timeout';
})`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
/* 独立的一份 profile：预览进程不碰你正在用的 localStorage / 配置。 */
app.setPath('userData', path.join(os.tmpdir(), 'n0ts-theme-preview'));

app.whenReady().then(async () => {
  sweepDemoFiles();
  const demoFile = writeDemoFile();
  const win = new BrowserWindow({
    show: false,
    frame: false,
    useContentSize: true,
    width: WIDTH,
    height: HEIGHT,
    webPreferences: { contextIsolation: true, backgroundThrottling: false },
  });
  /* 缓存里的旧界面文件会让预览看起来不是现在的样子，清掉。 */
  await win.webContents.session.clearCache();
  /* 聊天历史一律重定向到演示数据：真实记录不会进预览页。
     只拦 GET —— 发送消息用的是 POST，不能一起拦。 */
  win.webContents.session.webRequest.onBeforeRequest(
    { urls: [`http://127.0.0.1:${PORT}/api/chat/messages*`] },
    (details, callback) => {
      if (details.method !== 'GET') {
        callback({ cancel: false });
        return;
      }
      callback({ redirectURL: `http://127.0.0.1:${PORT}/${DEMO_FILE}` });
    },
  );

  for (const page of PAGES) {
    for (const theme of THEMES) {
      const url = `http://127.0.0.1:${PORT}/${page.url(theme, token())}`;
      try {
        console.log(`${page.id} / ${theme.id} 加载中…`);
        await win.loadURL(url);
        const ready = await win.webContents.executeJavaScript(`(${READY_JS})(${JSON.stringify(page.id)})`, true);
        if (ready !== 'ready') console.warn(`  ${page.id} 没能按时就绪，继续截图`);
        await sleep(2200);
        /* 对话页的主题是应用自己管的，这里直接换；中控台的主题在 URL 里。 */
        if (page.id === 'chat') {
          await win.webContents.executeJavaScript(`document.documentElement.dataset.theme = ${JSON.stringify(theme.id)}; 'ok'`, true);
          await sleep(250);
        }
        const rect = await win.webContents.executeJavaScript(page.region, true);
        await sleep(400);
        /* 窗口是藏着的，合成器不一定会出帧，截出来会慢一帧（还是换主题之前的样子）。
           先截一张把这一帧逼出来，隔一会儿再截第二张，那张才是当前状态。 */
        await win.webContents.invalidate();
        await win.webContents.capturePage(rect);
        await sleep(800);
        const image = await win.webContents.capturePage(rect);
        const file = path.join(OUT_DIR, page.out(theme));
        fs.writeFileSync(file, image.toPNG());
        console.log(`已生成 ${page.out(theme)} (${rect.width}x${rect.height})`);
      } catch (err) {
        console.error(`${page.id} / ${theme.id} 失败：${err.message}`);
      }
    }
  }
  try { fs.unlinkSync(demoFile); } catch { /* 已经不在了就算了 */ }
  sweepDemoFiles();
  app.exit(0);
});
