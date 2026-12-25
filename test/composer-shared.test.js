/* ============================================================================
   composer-shared.test.js
   ---------------------------------------------------------------------------
   锁死两件事：
   1) 主窗口「对话」页和中控台用的是同一个输入框组件（composer.js）。
   2) 中控台的输入框默认是藏起来的，小球有四种状态动效。
   ========================================================================== */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const composerJs = read('src/web/composer.js');
const composerCss = read('src/web/composer.css');
const indexHtml = read('src/web/index.html');
const deckHtml = read('src/web/command-deck.html');
const deckJs = read('src/web/command-deck.js');
const deckCss = read('src/web/deck-themes.css');
const voiceJs = read('src/harness/voice.js');
const appJs = read('src/web/app.js');
const chatCss = read('src/web/chat-themes.css');
const styleCss = read('src/web/style.css');

test('输入框是一个共用组件：两个页面都加载它、都用它', () => {
  assert.match(composerJs, /window\.NutComposer\s*=/, 'composer.js 要挂出全局 NutComposer');
  assert.match(composerJs, /function create\s*\(/, 'composer.js 要提供 create');
  assert.match(composerJs, /nut-prompt/, '组件要有提示符列');
  assert.match(composerJs, /nut-input/, '组件要有输入框');
  assert.match(composerJs, /nut-tools/, '组件要有工具行');

  assert.match(indexHtml, /composer\.css/, '主窗口要引入共用输入框样式');
  assert.match(indexHtml, /composer\.js/, '主窗口要引入共用输入框脚本');
  assert.match(deckHtml, /composer\.css/, '中控台要引入共用输入框样式');
  assert.match(deckHtml, /composer\.js/, '中控台要引入共用输入框脚本');

  assert.match(appJs, /NutComposer\.create\(/, '主窗口对话页要用共用输入框组件');
  assert.match(deckJs, /NutComposer\.create\(/, '中控台要用共用输入框组件');

  // 提示符列固定 62px —— 输入文字的起点才和消息正文起点对齐。
  assert.match(composerCss, /\.nut-prompt\s*\{[\s\S]*?width:\s*62px/, '提示符列要固定 62px');
});

test('中控台输入框默认藏起来：左下隐形热区悬停即展开，不再显示右下键盘按钮', () => {
  // 基础版式里必须是藏着的。
  assert.match(deckHtml, /\.composer-wrap\{opacity:0;visibility:hidden/, '输入区默认要藏起来');
  assert.match(deckHtml, /\.composer-wrap\.peek/, '展开状态要靠 peek 类');
  assert.match(deckJs, /showComposer/, '要有展开输入区的逻辑');
  assert.doesNotMatch(deckJs, /innerHeight - event\.clientY < 160/, '不再让整条底边乱弹输入区');
  assert.doesNotMatch(deckHtml, /id="composerToggle"/, '右下角可见键盘按钮要去掉');
  assert.doesNotMatch(deckJs, /composerToggle/, '不残留旧键盘按钮逻辑');
  assert.match(deckHtml, /id="composerHotzone"[^>]*aria-hidden="true"/, '左下只留不可见悬停热区');
  assert.match(deckHtml, /\.composer-hotzone\{[^}]*left:0[^}]*background:transparent/, '热区透明且贴左');
  assert.match(deckJs, /composerHotzone[\s\S]*showComposer\(false\)/, '滑到左侧热区直接展开，不要求先点击聚焦');
  assert.match(deckJs, /overComposer \|\| overHotzone/, '指针在热区或输入框上时保持展开');

  // 主题层不许再写「强制显示」把藏起来的逻辑顶掉。
  assert.doesNotMatch(
    deckCss,
    /html\[data-theme="(amber|frost)"\][\s\S]*?\.composer-wrap\s*\{[^}]*opacity:\s*1[^}]*visibility:\s*visible/,
    '主题层不许强制把输入框常显出来',
  );
});

test('中控台小球有四种状态动效：待机 / 聆听 / 思考 / 回复', () => {
  // 以前待机直接定格在 t=0，进中控台第一眼是一张死图。
  assert.doesNotMatch(deckJs, /state\.phase === 'idle' \? 0 : now/, '待机不许再把小球定格成静态图');

  assert.match(deckJs, /function drawPhaseFx/, '要有状态动效层');
  assert.match(deckJs, /phase === 'idle'/, '状态动效层要处理待机');
  assert.match(deckJs, /phase === 'listening'/, '状态动效层要处理聆听');
  assert.match(deckJs, /phase === 'thinking'/, '状态动效层要处理思考');
  assert.match(deckJs, /phase === 'speaking'/, '状态动效层要处理回复');

  // 光晕也跟着状态呼吸，四态各有各的节奏。
  for (const phase of ['idle', 'listening', 'thinking', 'speaking']) {
    assert.match(deckHtml, new RegExp(`\\.orb-wrap\\[data-phase="${phase}"\\] \\.orb-glow`), `${phase} 状态要有光晕动效`);
  }
  for (const key of ['orbIdle', 'orbListen', 'orbThink', 'orbSpeak']) {
    assert.match(deckHtml, new RegExp(`@keyframes ${key}\\b`), `要有 ${key} 关键帧`);
  }
});

test('终端对话页一左一右：用户靠右 + 冷色，助手靠左 + 磷光绿', () => {
  assert.match(chatCss, /\.chat-msg\.user\s*\{[^}]*justify-content:\s*flex-end/, '用户消息要靠右');
  assert.match(chatCss, /\.chat-msg\.user \.chat-bubble\s*\{[^}]*padding:\s*0 0 0 74px/, '用户气泡的提示符列要和助手一样在左边');
  assert.match(chatCss, /\.chat-msg\.user \.chat-bubble::before\s*\{[^}]*color:\s*var\(--blue\)/, '用户提示符要用冷色');
  assert.match(chatCss, /\.chat-msg\.assistant \.chat-bubble::before\s*\{[^}]*color:\s*var\(--accent\)/, '助手提示符要用磷光绿');
});

test('主窗口输入框是上下两行：上面输入、下面一排选项，左右都有东西', () => {
  // 组件要支持两种版式：stack（上下两行）和 row（中控台的紧凑单行）。
  assert.match(composerJs, /opt\.layout === 'stack'/, '组件要认 layout=stack');
  assert.match(composerJs, /nut-input-row/, 'stack 版式要有独立的输入行');
  assert.match(composerJs, /nut-tools-left/, 'stack 版式的工具行要分左右两组');
  assert.match(composerJs, /nut-tools-right/, 'stack 版式的工具行要分左右两组');
  assert.match(composerCss, /\.nut-composer\.nut-stack\s*\{[^}]*flex-direction:\s*column/, 'stack 版式要上下排');

  // 主窗口对话页用 stack 版式。
  assert.match(appJs, /NutComposer\.create\(\{[\s\S]*?layout:\s*'stack'/, '主窗口对话页要用 stack 版式');
  assert.match(appJs, /addTool\(plusMenu\.el, 'left'\)/, '工具行左边要有入口按钮');
  assert.match(appJs, /addTool\(approvalMenu\.el, 'left'\)/, '工具行左边要有权限选择');
  assert.match(appJs, /addTool\(status, 'right'\)/, '工具行右边要有状态');
  assert.match(appJs, /addTool\(stop, 'right'\)/, '工具行右边要有停止');
  assert.match(appJs, /addTool\(modelMenu\.el, 'right'\)/, '工具行右边要有模型选择');

  // 中控台保持单行紧凑版式，不跟着改。
  assert.doesNotMatch(deckJs, /layout:\s*'stack'/, '中控台保持紧凑单行');
});

test('设计上下文做成输入框上方的小卡片，不再是一堆文字', () => {
  assert.match(appJs, /chat-design-item/, '设计上下文要渲染成卡片');
  assert.match(appJs, /uploadChatText\(block, name\)/, '设计上下文要上传成文本附件');
  assert.doesNotMatch(appJs, /input\.value\s*=\s*block/, '不许把设计上下文塞进输入框');
  assert.match(styleCss, /\.chat-design-item/, '设计上下文卡片要有自己的样式');
});

test('中控台音频频谱居中、权限跨窗口同步、下拉层不被裁切', () => {
  assert.match(deckCss, /html\[data-theme="frost"\] \.orb-eq \{\s*justify-content:\s*center;/, '冷雾主题的 24 段声纹必须在球体正下方居中');
  assert.match(appJs, /addEventListener\('storage'[\s\S]*?n0ts\.approvalMode/, '外层输入框要监听中控台权限变化');
  assert.match(appJs, /n0ts:approval-mode/, '权限变化要更新已打开的外层权限菜单');
  assert.match(deckJs, /APPROVAL_KEY = 'n0ts\.approvalMode'/, '中控台与外层共用同一份权限选择');
  assert.match(deckJs, /'\/api\/voice\/permission'/, '中控台权限变化要同步给语音回合');
  assert.match(deckJs, /autoApprove:\s*state\.autoApprove/, '中控台文字发送要携带当前权限');
  assert.match(voiceJs, /autoApprove:\s*this\.autoApprove/, '语音回合也要把同一权限透传给 ChatService');
  assert.match(deckJs, /id = 'deckPermission'/, '中控台输入区要明确显示当前权限');
  assert.match(styleCss, /\.menu-select-popup\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*300;/, '下拉层要固定到高层视口，脱离输入区裁切');
  assert.match(appJs, /popup\.style\.position = 'fixed'/, '下拉层要按视口坐标重新定位');
  assert.match(appJs, /window\.innerHeight - top - edge < height/, '底部输入框的下拉层空间不足时要向上翻');
});
