# 坚果助手 · N0tsBot

> 装在每台电脑上的个人助理。配对一次，它们就共用一个 Harness —— 人格、配置、记忆、技能、定时任务全部同步。
> 换一台电脑打开，还是同一个助手。

![助手](docs/screenshots/chat.png)

深色 / 浅色两种主题，侧栏一键切换：

| 深色 | 浅色 |
|---|---|
| ![深色](docs/screenshots/theme-dark.png) | ![浅色](docs/screenshots/theme-light.png) |

## 它解决什么问题

大多数 AI 助手是「一台机器上的一个会话」。你换台电脑，它就不认识你了；你让它去另一台电脑拿个文件，它做不到。

N0tsBot 换了个模型：

- **一个 Harness，多台设备。** Harness 是这个助手的「人格 + 记忆 + 配置」，不是某台机器上的进程。
- **两种组网方式。** 局域网直连（配对码，无服务器），或一台常开服务器（设备填「地址 + 密码」加入）。
- **局域网自动发现。** 两台电脑都打开后会自动出现在「附近设备」里，加入时点一下即可，不用记 IP。
- **设备本地执行。** 任务在目标电脑上跑，服务器只负责排队、转发、汇总。

## 两种用法

| | 局域网直连 | 服务器模式 |
|---|---|---|
| 适用 | 两台电脑在同一网络 | 有常开服务器 / 多设备 / 设备在 NAT 后 |
| 加入方式 | 配对码 | **地址 + 密码** |
| 需要公网 | 否 | 服务器需要（或用 Tailscale） |
| 任务路由 | 设备之间直连 | 服务器中继 |
| 部署 | 无 | `n0ts server --password ...` |
| **大脑位置** | 本机 | **服务器**（客户端只转发对话、本地执行设备操作） |
| **网页入口** | 仅本机窗口 | **服务器地址**（手机/其它电脑浏览器可访问） |

- 服务器模式下，客户端把 `/api/chat/*` 转发给服务器，回合只在服务器跑；对话事件经 `/link` 通道推回各设备，
  所以换哪台设备看到的都是同一条线程。审批也由服务器持有，任何一台在线设备都能批。
- 单机/客户端设备默认**只允许本机访问界面**（`N0TS_ALLOW_REMOTE_UI=1` 可以显式放开），
  远程网页入口只在服务器模式开放——避免一台随手开的电脑变成公网入口。

服务器部署完整步骤：[docs/server.md](docs/server.md)（systemd / Docker / HTTPS 反代 / 运维）。

## 数据放在哪

所有持久数据都跟着软件目录走，不写用户资料目录：

```
本地版（便携 exe / 解压目录）
  <软件目录>/harness.json      身份、密钥、uiToken
  <软件目录>/data/             op log、记忆、附件、任务、审计
  <软件目录>/agent/            身份的可读镜像（纯文本，可以直接给别的 AI 读）
  <软件目录>/electron/         Chromium 缓存/localStorage
  <软件目录>/logs/             日志

服务器版
  <启动目录>/harness.json
  <启动目录>/data/
  <启动目录>/agent/
```

- 本地版复制**整个软件目录**到另一台电脑即可继续使用；
- 服务器版在部署目录执行（例如 `cd /opt/n0ts && node bin/n0ts.js server ...`），复制整个部署目录即可换服务器；
- `--home <目录>` 或 `N0TS_HOME` 可显式覆盖；
- 不再默认使用 `~/.n0ts`，Chromium 的 `userData` 也重定向到软件目录。

### agent/：把「它是谁」写成文字

`data/memory.ops.jsonl` 是机器格式（append-only、带 HLC、可合并），不适合人读。所以每次状态变化后，
都会把它渲染成一份纯文本镜像：

```
agent/
  README.md       这个目录是什么、任何 AI 该怎么读
  AGENTS.md       它的名字、语气、边界、协作方式、能碰到哪些设备
  profile.md      你怎么称呼、长期偏好、习惯
  memory.md       长期事实（自动抽取，持续增长）
  journal/*.md    按月的对话与操作纪要
```

- **换 AI 时**：把这个目录交给任何模型，它读完就知道「你是谁、我是谁、我们怎么协作」；
- **不含密钥**：模型 Key、配对密钥、设备令牌只在 `harness.json`，不会写进这里；
- **只读派生**：op log 是唯一真相，手改 `agent/` 会被下次同步覆盖；要改身份就跟它说，或去设置页。


## 备份与迁移

设置页有「导出备份」按钮：一键把整个 Harness 导出到软件目录旁边，也可以在命令行做：

```bash
n0ts export --out D:\backup\n0ts-2026-10-28     # 备份整个 Harness
n0ts import --from D:\backup\n0ts-2026-10-28 --home D:\n0ts-new
```

导出包含身份密钥、op log、记忆、任务、审计、附件和模型缓存，**等同于密码**，请妥善保管。
单机模式用它带走 Agent；多设备模式在服务器上导出即可整体迁移。

## 对话

首页是一段连续的对话，不再是任务表单：

- 说一句话，模型自己决定是直接回答，还是先调用工具；
- **聊天式回复**：默认一句一个气泡，一次 1-3 句；不流式，生成时显示「...」，完整句子依次出现；工具调用以卡片形式出现在对话里，带设备、路径和结果；
- **图片**：粘贴、拖拽或选择图片，压缩后随消息发送；视觉模型可读截图（DeepSeek vision 实测红底白字识别）；
- **浏览器**：内置 Kimi 浏览器扩展桥，能打开网页、读 ARIA、点击、填表、截图；设置页只显示连接状态，未连接时引导到 Kimi 官方安装；
- **多设备**：`device.*` 工具可以指定在哪台电脑上读文件、写文件、执行命令、复制文件（单文件 2MB，文本和二进制都行）；
- **随时改人格**：直接说「以后叫你豆豆」「说话温柔点」「叫我阿泽」，模型会调用 `update_persona` 写进共享状态，所有设备下一轮对话一致；只在聊天里答应而没写盘的都不算数；
- 写文件 / 执行命令 / 跨设备复制会弹出审批卡片，可以「允许」或「本次会话都允许」，后者只对同类工具生效；
- 刷新/换设备后对话还在，消息存在共享 op log 里；向上可以「加载更早的消息」，「清空」只清界面、不动记忆；
- 首页只放对话；执行记录移到左侧独立页面，表格直接显示耗时，详情里有本地时间线和相对耗时。

![对话](docs/screenshots/chat.png)

多设备有两种组网：服务器模式（`n0ts server --password`，其它设备填地址+密码加入），
或局域网直连（配对码加入，设备之间直接 `/peer/rpc`）。两种模式都支持 `device.*` 工具。

## 手机、离线与排障

- **手机访问**：每个内核都自带网页版，设置页给出 `http://<地址>:<端口>/#t=<令牌>` 的链接，
  手机浏览器打开即登录，可以「添加到主屏幕」当 App 用（Electron 装不到手机上）；
- **离线任务**：服务器模式下，目标设备不在线时不报错，任务排进队列（`data/queue.json`），
  设备重新上线后自动下发；执行记录页能看到「等待设备上线」的条目，可以取消；
- **跨设备图片**：附件按内容寻址，本机没有时向集群里有的设备取回并缓存，换设备也能看到历史图片；
- **诊断**：设置页「诊断」会检查 Node 版本、记忆链、模型配置、设备在线数、日志文件，
  可以一键复制诊断信息或查看最近日志；日志落在 `<软件目录>/logs/n0ts-YYYY-MM-DD.log`（保留 7 天，5MB 轮转）；
- **备份**：设置页「导出备份」把整个 Harness 导出到软件目录旁边，等同于密码，别放公开网盘。

## IM：微信 / QQ / 飞书

同一个助手也能在聊天软件里找到，不用换一个「机器人」。

- **通用 webhook**：任何网关（LangBot、自建、n8n）按签名格式 POST 进来，回复原路返回；
- **Koishi 适配器**：`npm i koishi @koishijs/plugin-adapter-qq` 之后填凭据即可直连 QQ / OneBot / 飞书 / 企业微信 / Telegram；
- 渠道只在大脑设备上跑；消息进同一条个人线程，电脑上也能看到；
- 白名单 + 签名 + 时间窗 + 幂等；IM 里点不了批准，需要批准的工具会自动拒绝并提示去电脑确认。

完整接入步骤（含 curl、签名算法、各平台字段）：[docs/im.md](docs/im.md)。

## MCP、技能与自动化

助手对自己有管理权，不用去设置页点：

| 你说 | 它做什么 | 工具 |
|---|---|---|
| 「把这个做成技能」 | 存成技能（描述 + 步骤 + 执行器），所有设备可用 | `manage_skills` |
| 「每周五 9 点提醒我」 | 建定时任务（5 段 cron，按你的时区，落在你指定的设备） | `manage_schedule` |
| 「接一下这个 MCP：npx -y …」 | 写入 MCP 配置、连上、把工具并进对话 | `manage_mcp` |

- **MCP 真的能调**，不再只是存配置：支持 `stdio`（command + args）与 `http`（url），启动时自动连接并 `tools/list`；
  工具以 `mcp_<服务名>_<工具名>` 出现在对话工具表里。
- **审批分级**：MCP 工具默认需要批准；带 `readOnlyHint` 的只读工具免批。定时任务与 MCP 配置变更本身也要批准（持久化执行 / 能力升级）。
- 配置仍随 Harness 同步：一台电脑接的 MCP，其它设备也能用（各自本地起进程）。
- **按设备绑定**：`manage_mcp` 的 `device` 参数可以把 MCP 只装在某一台机器上；
  服务器的大脑会自动发现并远程调用它（工具名形如 `mcp_<设备>_<服务>_<工具>`），不需要在每台机器重复安装。

## 记忆与主动交互

- 每轮对话结束后，异步抽取「关于你、长期有效」的事实，写入 `fact/<槽位>`（默认开启，可用 `N0TS_MEMORY=0` 关闭）；
- 事实是**结构化**的：`{ text, kind, confidence, validFrom, validTo, source }`，同一个槽位（例如 `preference.conclusion_first`）再次写入就是覆盖，所以「喜欢简洁」和「偏好简洁」不会并存；
- 注入不是「取最近 N 条」，而是**按这句话召回**：相关度 0.55 + 新近度 0.30 + 重要度 0.15，预算 1500 字以内，换设备也记得；
- 抽取时同时生成 2–4 个同义词关键词（例如「摄影」配「拍照、照片、相机」），所以换一种说法也召得回来；
- 每天最多自动整理一次（也可在「记忆」页点「整理记忆」或 `POST /api/memory/tidy`）：重复事实归档、过期低置信度事实归档，**归档不是删除**，随时可回看；
- 主动交互按策略触发：默认开启、静默时段 23:00–08:00、最小间隔 90 分钟、每日上限 4 条；
- 多设备时只有一台（服务器或集群里 id 最小的在线设备）负责主动开口，避免同时说话；
- 模型可以返回 `SILENCE` 表示这次不说。

## 语音

按平台给能力，不假装每个系统都一样：

| 平台 | 唤醒词 | 按键说话 | 朗读 | 说明 |
|---|---|---|---|---|
| Windows | ✅ | ✅ | ✅ | System.Speech，离线中文 |
| macOS | 需配置 | 需配置 | ✅ | 自带 `say` 朗读；识别要外部引擎 |
| Linux | 需配置 | 需配置 | ✅/⚠️ | `spd-say` / `espeak-ng` / `espeak` |
| 任意平台 | ✅ | ✅ | ✅ | 配了 `sttCommand` / `ttsCommand` |

- 设置里开启「语音」后常驻监听唤醒词（默认「坚果」）；唤醒词可改成任意中文词，多个别名用逗号分隔（例如「贾维斯,加维斯」）；
- 先说唤醒词，8 秒内说指令；也可以按住聊天页的「🎤 按住说话」，或按住全局快捷键（默认 `Ctrl+Shift+Space`）直接说；
- **说话会打断朗读**：按键说话、或识别到新指令时，正在念的回复立即停止；
- 助手回复通过系统语音朗读（可关闭）；
- **跨平台识别**：设置里填「外部识别命令」，任何能持续输出的引擎都能接，例如 sherpa-onnx / whisper.cpp：
  - 输出格式选 **JSON 行**（`{"type":"text","text":"现在几点","grammar":"dictation"}`），或
  - 选 **纯文本行**（每行一句话），whisper.cpp 这类直接打印文本的引擎不用写适配脚本；
  - 环境变量 `N0TS_VOICE_MODE=wake|ptt` 告诉它这次是常驻监听还是一次按键说话；
  - 设置页会**探测本机已安装的识别器**并一键填入命令模板，还有「测试命令」跑 5 秒验证是否真的能出句子；
  朗读同理，文本从 stdin 进（`ttsCommand`，例如 `piper | aplay`）。
- **英文 Jarvis** 需要 Windows 安装 English (US) 语音识别包，并把识别语言切到 en-US；
- **声纹验证未做**：System.Speech 不提供说话人验证，需要额外声纹模型；目前只做唤醒词。

## 模型

内置 [models.dev](https://models.dev) 的完整供应商目录（232 家、近 9000 个模型，构建时打包，运行时自动刷新）：

- 搜索供应商或模型 → 点进去粘贴 API Key → 测试连接 → 保存为默认；
- 支持 DeepSeek / OpenAI / Anthropic / Google / OpenRouter / Groq / Moonshot / Ollama…；
- 也可以完全自定义：接口地址 + Key + 模型 ID，协议选 OpenAI 兼容 / Anthropic / Gemini；
- 页面上有个「试一句」，保存后直接验证 Key 和人格提示是否生效。

![模型](docs/screenshots/models.png)

配置随 Harness 同步，所以一台电脑配好，其它设备不用重复填。Key 在 API 里只返回掩码。

## 安装与配对

第一次打开是一个**一次一个问题的引导**：选择使用方式 → 助手名字 → 你的昵称 → 性格（四选一）
→ 是否允许主动找你（默认开启）→ 接入模型（可跳过）。这些答案随 Harness 同步，所以第二台电脑加入后看到的是同一个助手。

### 1. 安装

```bash
git clone https://github.com/N0tsLabs/N0tsBot.git
cd N0tsBot
npm install          # 只装 Electron，运行时零依赖
npm start            # 打开桌面应用
```

打包安装包：

```bash
npm run dist         # electron-builder：Windows NSIS/便携版、macOS dmg、Linux AppImage
```

产物在 `release/`。

### 2. 创建 Harness

引导第一步选择「创建新 Harness」，然后依次填写名字、昵称、性格、主动交互和模型。
模型那一步支持搜索供应商、粘贴 Key、测试连接，也可以先跳过，之后在「模型」页配置。

### 3. 配对第二台电脑

在第一台的「设备 → 配对一台新电脑」里生成配对码。第二台打开后选择「配对加入」，
引导会**优先列出同一局域网自动发现的设备**，点「选择」后填入配对码即可；找不到再手动填地址。

### 3'. 或者：用服务器（推荐多设备）

服务器上只要一个 Node 进程，**不需要 Docker、不需要 HTTPS、不需要域名**：

```bash
# 第一次：设置密码
node bin/n0ts.js server --password '至少16位的密码' \
  --public-url http://1.2.3.4:17890 --host 0.0.0.0 --port 17890

# 之后（PM2 常驻；不再需要密码）
pm2 start bin/n0ts.js --name n0ts -- server --host 0.0.0.0 --port 17890 \
  --public-url http://1.2.3.4:17890
pm2 save
```

在每台电脑上打开应用 →「连接服务器」→ 填 `http://1.2.3.4:17890` 和密码。
任务经服务器中继到目标设备，设备在 NAT 后也能收到。

> 直接 HTTP + IP 完全可用。若服务器暴露在不可信公网，建议套 Tailscale（免费、无需证书）
> 或一层 TLS 反代——见 [docs/server.md](docs/server.md)。systemd/Docker 也在 [deploy/](deploy/)。

配对是**端到端加密**的：新设备生成临时 X25519 密钥，两台设备用一次性配对码派生 AES-256-GCM 密钥，Harness 共享密钥只在密文里传输。之后所有同步请求都用 HMAC-SHA256 签名 + 时间戳/nonce 防重放。

> 两台电脑需要网络互通：同一局域网，或都加入同一个 Tailscale/WireGuard 网络。

### 4. 用起来

- 在任意一台电脑的输入框里写一句话，选目标设备，回车。
- 命令命中白名单直接执行；其它转「待批准」，在手机上也能批。
- 在设置里改人格/语气/边界，几秒内所有设备一致。

```bash
# 也可以无界面运行（NAS / 服务器）
n0ts serve --port 17890

# 命令行
n0ts task "git status" --wait
n0ts task "echo hi" --device <另一台设备 id>
n0ts devices
n0ts doctor
```

## 同步的到底是什么

全部共享状态都在**同一条 append-only 操作日志**里：

| 命名空间 | 内容 | 合并 |
|---|---|---|
| `harness/profile` | Harness 名字、创建时间 | LWW |
| `harness/persona` | 语气、边界、附加要求 | LWW（按字段整体） |
| `identity/profile` | 你的昵称、时区 | LWW |
| `proactive/config` | 主动交互开关、静默时段、频率上限 | LWW |
| `config/policy` | 白名单、黑名单、审批模式 | LWW |
| `config/agent` | agent 命令模板 | LWW |
| `device/<id>` | 设备名册（名称、地址、平台） | LWW |
| `skill/<name>` | 技能正文 | LWW |
| `schedule/<id>` | 定时任务 | LWW |
| `mcp/<name>` | MCP 配置 | LWW |
| `profile/* fact/* journal/*` | 长期记忆 | LWW / append 列表 |

长期记忆与主动交互的完整设计（分层、抽取、整理、主动唤醒）见 [docs/memory.md](docs/memory.md)。
对话优先的整体架构（协调者/设备、会话模型、工具协议、语音）见 [docs/assistant.md](docs/assistant.md)。
Agent 当前能力实测、Pi/OpenCode 对比与 computer use 选型见 [docs/agent-runtime-eval.md](docs/agent-runtime-eval.md)。
Kimi 浏览器扩展的安装、实测与接入方案见 [docs/kimi-browser.md](docs/kimi-browser.md)。
界面 token、primitive 与主题规则见 [docs/ui.md](docs/ui.md)。
记忆与知识库的边界、Obsidian 评估见 [docs/knowledge.md](docs/knowledge.md)。
知识库的存储、编辑器、图谱与 AI 接入设计见 [docs/kb-design.md](docs/kb-design.md)。

- 每条操作带 **HLC**（物理毫秒 + 逻辑计数 + 设备 ID），物理时钟回拨也不会乱序。
- 标量 key 用 last-write-wins；列表 key 按 HLC 排序、按 op id 去重 —— 两台设备离线各写各的日记，合并后两条都在。
- 日志带哈希链，启动时校验；`n0ts doctor` 可查。

**任务不复制。** 任务只在执行它的设备上存在，别的设备通过 `/peer/tasks` 代理创建、只读聚合展示。这样永远不会出现「两边任务状态不一致」。

## 架构

```
┌──────────────────── 设备 A（Electron） ────────────────────┐
│ 窗口（渲染进程）                                            │
│    │ http://127.0.0.1:<port>  (UI API + SSE)                │
│ 主进程（窗口/托盘/通知）                                     │
│    └─ utilityProcess：Harness 内核                          │
│         memory(op log) · state · tasks · scheduler          │
│         /peer/*  ←→ 设备 B / C（HMAC 签名）                 │
└────────────────────────────────────────────────────────────┘
```

- 内核跑在独立进程里：界面卡死/关闭不影响同步与定时任务。
- 内核默认监听 `0.0.0.0:<port>`，端口被占用自动顺延。
- 没有主从：任何设备都能改人格、建任务、配对第三台。

细节：[docs/architecture.md](docs/architecture.md)；协议：[docs/protocol.md](docs/protocol.md)；安全：[docs/security.md](docs/security.md)。

## 执行模型

| 执行器 | 做什么 | 场景 |
|---|---|---|
| `shell` | 在目标设备执行一条命令 | 构建、备份、拉代码 |
| `agent` | 调用该设备上的 agent CLI（Claude Code / Codex / DSH…） | 「重构这个模块」「总结文档」 |
| `noop` | 回显，验证链路 | 新设备冒烟测试 |

agent 用命令模板接入，加新 CLI 不用改代码：

```json
"agent": {
  "defaultProfile": "claude",
  "profiles": {
    "claude": ["claude", "-p", "{prompt}"],
    "codex": ["codex", "exec", "{prompt}"],
    "my-cli": ["/usr/local/bin/my-agent", "--task", "{prompt}", "--cwd", "{cwd}"]
  }
}
```

执行时会把「人格 + 同步记忆 + 技能」拼进提示词，所以同一句话在哪台设备跑，助手的表现一致。

## 安全默认值

- 策略默认 `allowlist`：白名单直接跑，未命中转人工批准，危险模式硬拦截；
- 配对码一次性、10 分钟过期、按 IP 限流；
- 共享密钥只存在软件目录的 `harness.json`，配对时加密传输；
- **中继端到端加密**：设备间调用用各自的 X25519 密钥做 ECDH + AES-256-GCM，
  服务器只转发密文（连路径都看不到），目标设备离线时才退回明文；
- 每次执行写审计（谁、哪台设备、什么命令、结果），令牌字段自动脱敏；
- 设备只信签名请求，UI API 用本机令牌。

**它不是防定向攻击的边界。** 公网部署请走 Tailscale/WireGuard；设备用低权限账号运行。细节见 [docs/security.md](docs/security.md)。

## 界面

![设备](docs/screenshots/devices.png)

![设置](docs/screenshots/settings.png)

## 项目结构

```
src/
├── desktop/        Electron 主进程、preload、内核服务进程
├── harness/        内核：state / tasks / peers / pairing / peer-server / scheduler / queue / mirror
│   └── executors/  shell / agent / noop
├── memory/         op log、物化视图、结构化事实、整理、内容寻址附件
├── core/           HLC、cron、时区、策略、配置、日志
└── web/            零框架控制台（含 PWA manifest）
test/               140 个测试（含双设备配对/同步/跨设备任务/离线队列/附件取回/时区）
docs/               架构、协议、安全、路线图、可行性
```

## 开发

```bash
npm test                     # 全部测试
npm run typecheck            # 纯 JS + JSDoc 的类型检查（CI 门禁）
npm run check                # typecheck + test
node --test test/sync.test.js # 双设备端到端
npm run dev                  # Electron + DevTools
n0ts doctor                  # 自检（身份/记忆链/在线设备）
```

> 如果 `npm start` 一闪而过：环境里可能设置了 `ELECTRON_RUN_AS_NODE=1`（某些终端/CI 会设），
> 先 `unset ELECTRON_RUN_AS_NODE`（PowerShell：`Remove-Item Env:ELECTRON_RUN_AS_NODE`）。

## 与其它项目的关系

- [OpenClaw](https://clawdocs.org/architecture/overview)：单机体验极强，但「一台主机一个 Gateway」，没有跨主机统一记忆与调度。
- [Happy](https://happy.engineering/docs/how-it-works/)：手机控 Claude Code + 自托管 relay，验证了「手机 + 自托管」的需求，但没有多机编排与长期记忆。
- Mem0 / Letta / Supermemory：记忆层，可未来作为检索后端接入。

完整分析见 [docs/feasibility.md](docs/feasibility.md)。

## License

MIT © N0ts
