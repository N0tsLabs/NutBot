<div align="center">

<h1>NutBot / 坚果助手</h1>

<p><strong>本地优先的个人 AI 助理。一个共享的记忆，Windows、macOS、Android 都能用。</strong></p>

<p>
  <a href="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml"><img src="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/N0tsLabs/NutBot/releases/latest"><img src="https://img.shields.io/github/v/release/N0tsLabs/NutBot" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D20.11-339933?logo=node.js&amp;logoColor=white" alt="Node >= 20.11"></a>
</p>

<p><a href="https://github.com/N0tsLabs/NutBot/releases/latest">下载</a> · <a href="#快速开始">快速开始</a> · <a href="docs/">文档</a> · <a href="docs/security.md">安全</a></p>

</div>

## 这是什么

NutBot 不是网页聊天壳。它在本机运行一个 **Harness**（可以理解成助理的大脑）：人格、记忆、会话、任务和模型配置都保存在这里。

桌面和手机只是入口。你可以只在一台电脑上用，也可以让多台设备共享同一份记忆，并把任务派给其中任意一台执行。

它不只是聊天：

- 在目标设备上读写文件、跑命令、操作浏览器；
- Android 可以读屏、点击、输入（需要手动开启无障碍权限）；
- 可选接入 OpenCode；没有 OpenCode 时自动使用内置执行器。

## 下载

从 [Releases](https://github.com/N0tsLabs/NutBot/releases/latest) 下载对应平台：

| 平台 | 文件 |
|---|---|
| Windows | `NutBot-Portable-*.exe` |
| macOS Intel | `NutBot-*-mac-x64.dmg` |
| macOS Apple Silicon | `NutBot-*-mac-arm64.dmg` |
| Android | `NutBot-Android-*.apk` |

Windows 是**便携版**，不需要安装：放到一个可写目录，双击运行即可。删除文件夹就是卸载。

macOS 当前是未签名包，首次打开请右键 → 打开。Android 当前是 debug APK，可以直接安装。

> 版本号由维护者决定，以 Release 页面为准。

## 快速开始

1. 启动 NutBot。
2. 选择运行方式：

| 方式 | 含义 |
|---|---|
| **主机** | 这台电脑保存数据，其他设备连接它 |
| **连接主机** | 这台电脑连接已有的主机 |
| **单机** | 不连接其他主机，只在本机使用 |

3. 配置模型。
4. 开始对话。

如果选择「主机」，在「连接」页可以找到本机地址和加入密码；其他设备输入地址 + 密码即可接入。

## 能做什么

- **记得你**：长期记忆、用户画像、规则和事实；多设备同步。
- **多设备**：主机保存共享数据；笔记本、手机作为入口或执行端。
- **真执行**：读写文件、跑命令、跑测试、操作浏览器；不是只给建议。
- **自动化**：定时任务、技能、MCP 配置。
- **消息渠道**：QQ、飞书、企业微信、Telegram，任务完成和提醒可以主动推送。
- **手机控制**：Android App 可以在授权后读屏、点击、输入、截图。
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

目录内主要包括：

```text
harness.json     身份、密钥、UI token
data/            记忆、会话、任务、审计、附件
logs/            运行日志
electron/        Chromium 缓存、localStorage
```

整个目录就是备份。换电脑时复制整个目录即可。

> 旧安装版如果曾把数据放在 `%APPDATA%\N0tsBot`，首次启动新版会自动迁移到软件目录。
> macOS 如果放在 `/Applications` 这种只读目录，会回退到 `~/Library/Application Support/N0tsBot`；想完全便携，把 `.app` 放到 `~/Applications` 等可写目录。

## 从源码运行

需要 Node.js 20.11+（推荐 22）。

```bash
git clone https://github.com/N0tsLabs/NutBot.git
cd NutBot
npm ci
npm start
```

开发检查：

```bash
npm run check          # 类型检查 + 测试
npm run test:coverage  # 覆盖率门槛
npm run demo:multi     # 双设备任务演示
```

## 打包

```bash
npm run dist:win              # Windows 便携版
npm run dist:mac              # macOS Intel + Apple Silicon（需要 Mac）
npm run dist:android          # Android debug APK
npm run dist:android:release  # Android release APK（需要 keystore）
```

产物在 `release/`。签名、Android keystore 和 CI 三端构建见 [docs/build.md](docs/build.md)。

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
| [docs/protocol.md](docs/protocol.md) | 设备间协议 |

## 安全

- 写文件、执行命令、跨设备操作默认需要审批；`full` 模式只建议在隔离环境使用。
- 主机加入密码、共享密钥轮换、设备名册；公网部署请使用 HTTPS 或 Tailscale。
- `harness.json` 和备份等同于密码，不要提交到 Git、不要发到聊天里。
- 发现陌生设备立即移除并轮换密钥。
- 安全问题请开 Issue，但不要在 Issue 里贴任何真实密钥、token 或数据目录。

## License

[MIT](LICENSE)
