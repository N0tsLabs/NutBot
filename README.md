<div align="center">

<img src="docs/brand/logo-512.png" width="96" height="96" alt="NutBot logo" />

<h1>NutBot / 坚果助手</h1>

<p><strong>真正记得你，也能替你动手的个人助理。</strong></p>

<p>当前版本：<code>0.0.2</code></p>

<p>记忆永久保留，在所有设备同步；Windows、macOS、Android 都能执行。</p>

<p>
  <a href="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml"><img src="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/N0tsLabs/NutBot/releases/latest"><img src="https://img.shields.io/github/v/release/N0tsLabs/NutBot" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
</p>

<p><a href="https://github.com/N0tsLabs/NutBot/releases/latest">下载</a> · <a href="docs/">文档</a> · <a href="docs/security.md">安全</a></p>

</div>

## 它和普通聊天助手有什么不同

### 1. 记忆不是聊天记录

你说过的偏好、工作、城市、习惯，会进入长期记忆并永久保留。不是聊天记录，也不是会话摘要。

不随会话结束消失，不按设备分开；主机、笔记本、手机看到的是同一份记忆。

![记忆在所有设备同步](docs/assets/readme/memory-sync.png)

### 2. 能操作任意设备

不是只给建议。助理可以在目标设备上直接动手：

- **电脑**：读写文件、跑命令、跑测试、操作浏览器；
- **Android**：读屏、点击、输入、滑动、截图；不是投屏，是在手机上本地执行，每一步都可以审批；
- 每台设备都能执行，服务器只负责协调。

![电脑和 Android 都是执行端](docs/assets/readme/device-control.svg)

## 下载

从 [Releases](https://github.com/N0tsLabs/NutBot/releases/latest) 下载：

| 平台 | 文件 |
|---|---|
| Windows | `NutBot-Portable-*.exe` |
| macOS Intel | `NutBot-*-mac-x64.dmg` |
| macOS Apple Silicon | `NutBot-*-mac-arm64.dmg` |
| Android | `NutBot-Android-*.apk` |

Windows 是便携版，不需要安装；数据在 exe 同目录。macOS 首次打开请右键 → 打开。Android 使用已签名 release APK，可直接安装。

> 版本号由维护者决定，以 Release 页面为准。

## 快速开始

1. 启动 NutBot。
2. 选择运行方式：

| 方式 | 含义 |
|---|---|
| **仅本机使用** | 数据只在这台电脑，不需要配置其他设备 |
| **创建主机** | 这台电脑保存数据；设置加入密码后，其他设备可加入 |
| **加入另一台设备** | 连接已有的主机，共用同一份人格、记忆和会话 |

3. 配置模型（可以先用本机 Ollama / LM Studio，也可以稍后再配）。
4. 开始对话。

「仅本机使用」不需要加入密码；之后想加设备，到「连接」页设置密码，其他设备输入地址 + 密码即可加入。没设置密码时其他设备不能加入。连接页也能看到本机地址和已经接入的电脑和手机：

![连接页](docs/assets/readme/devices.png)

## 其他能力

- **多设备任务**：把任务派给任意设备，并行执行，再统一验收。
- **固定员工**：给不同岗位绑定不同模型、提示词和工具；一个员工可以同时做多个任务，模型被限流时自动排队。
- **子 Agent**：每个任务会话可以自己拆出临时子 Agent 并行做事，只把摘要回给父会话，不占办公室工位。
- **自动化**：定时任务、事件触发、技能、MCP 配置。
- **简报与复盘**：每天 08:30 早晨简报、21:00 每日复盘、周日 18:00 每周复盘；只在固定时间或事件发生时找你，不随机闲聊。
- **审批收件箱**：电脑、浏览器、手机看到同一个审批队列；手机通知可以直接允许或拒绝。
- **文件时光机**：写入/编辑文件前保存快照，可查看 diff 并恢复。
- **权限中心**：按设备和能力查看读写文件、命令、浏览器、手机操作分别需要什么授权。
- **内置员工**：通用、开发、设计、杂务；杂务默认优先挑便宜模型。
- **决策圆桌**：遇到高风险、信息不足或方案冲突的决策，让 2-3 个模型独立判断、互相质疑，再由裁判收敛；参与模型在「模型 → 员工 → 决策圆桌」里选。结果卡片会按席位列出各自结论、理由、风险和置信度，再给裁判汇总；确实需要你拍板时，卡片和输入框上方都会出现「需要你决定」，可以直接按推荐执行，也可以告诉助理“这类以后你定 / 先问我”。
- **技能规范**：兼容 SKILL.md / Agent Skills，可导入导出。
- **消息渠道**：QQ、飞书、企业微信、Telegram。
- **浏览器自动化**：`real` 模式通过 OpenCode Browse 扩展操作已登录的真实浏览器；`builtin` 模式用桌面内置浏览器，并在小窗里实时显示 AI 的操作过程。没有添加浏览器插件时，到 <https://opencode.ai/product/browse> 添加。
- **设计模式**：内置浏览器里点「⌖」再点页面元素，会把 HTML、关键 CSS、尺寸和元素截图直接附加到对话输入框，适合让设计师/前端员工按真实组件改样式。
- **可选 OpenCode**：检测到就用，没装或关掉就回退到内置执行器。
- **本地优先**：不需要云端账号；模型 Key 和记忆都在自己的机器上。

## 数据在哪

桌面版的数据跟着软件目录走：

| 平台 | 数据位置 |
|---|---|
| Windows 便携版 | exe 同目录 |
| macOS | `.app` 同目录 |
| Linux AppImage | AppImage 文件同目录 |
| Android | 系统应用私有目录 |

```text
harness.json     身份、密钥、UI token
data/            记忆、会话、任务、审计、附件
logs/            运行日志
electron/        Chromium 缓存、localStorage
```

整个目录就是备份，换电脑时复制整个目录即可。

> 旧安装版如果曾把数据放在 `%APPDATA%\N0tsBot`，首次启动新版会自动迁移。
> macOS 放在 `/Applications` 这种只读目录时会回退到 `~/Library/Application Support/N0tsBot`；想完全便携，把 `.app` 放到可写目录。

## 从源码运行 / 打包

```bash
npm ci
npm start        # 开发运行

npm run dist:win              # Windows 便携版
npm run dist:mac              # macOS Intel + Apple Silicon（需要 Mac）
npm run dist:android          # Android debug APK
npm run dist:android:release  # Android release APK（需要 keystore）
```

需要 Node.js 20.11+。完整打包和签名见 [docs/build.md](docs/build.md)。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/build.md](docs/build.md) | Windows / macOS / Android 打包与签名 |
| [docs/server.md](docs/server.md) | 主机部署、HTTPS、PM2/systemd、限流 |
| [docs/security.md](docs/security.md) | 安全模型、威胁与边界 |
| [docs/architecture.md](docs/architecture.md) | Harness、同步、任务路由 |
| [docs/assistant.md](docs/assistant.md) | 人格、记忆、语音、模型 |
| [docs/mobile.md](docs/mobile.md) | Android 端与手机控制 |
| [docs/im.md](docs/im.md) | QQ / 飞书 / 企业微信 / Telegram 渠道 |

## 安全

- 任务在自身工作区内可以自动执行；跨工作区写文件、跨设备操作、手机操作和配置变更默认需要审批；`full` 模式只建议在隔离环境使用。
- 内置浏览器使用独立 profile，默认不带真实登录态；只有 `real` 模式会使用你日常浏览器的登录态。
- 主机加入密码、共享密钥轮换、设备名册；公网部署请使用 HTTPS 或 Tailscale。
- Android 端只允许本机 `127.0.0.1` 使用 HTTP；连接其它电脑/服务器必须使用 HTTPS（网络配置和 Node 侧会双重校验）。
- `harness.json` 和备份等同于密码，不要提交到 Git、不要发到聊天里。
- 发现陌生设备立即移除并轮换密钥。

## License

[MIT](LICENSE)
