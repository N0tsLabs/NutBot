<div align="center">

<h1>NutBot</h1>

<p><strong>一个 Harness，所有设备。</strong></p>

<p>装在电脑和手机上的个人 AI 助理：加入同一集群后共享人格、记忆和任务；<br>
每台设备都能本地执行，也能互相派活。</p>

<p>
  <a href="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml"><img src="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D20.11-339933?logo=node.js&amp;logoColor=white" alt="Node >= 20.11"></a>
</p>

<p><a href="docs/">文档</a> · <a href="#快速开始">快速开始</a> · <a href="docs/server.md">服务端部署</a> · <a href="docs/architecture.md">架构</a></p>

</div>

![NutBot 聊天界面](docs/screenshots/chat.png)

## 特性

- **一个助手，多台设备**：人格、记忆、技能、定时任务和对话历史走同一份 Harness，换设备不用重新认识你。
- **多设备任务编排**：把任务按设备拆分并行执行，`wait_tasks` 汇总后逐条验收；也支持 `parallel:false` 排队串行。
- **设备本地执行**：读写文件、跑命令、操作浏览器都在目标设备上完成；服务器只负责协调和转发。
- **手机也能用**：Android App + 手机网页，支持局域网 peer、加入服务器、按住说话和前台语音唤醒。
- **IM 渠道**：通过 webhook 或 Koishi 接入 QQ / 飞书 / 企业微信 / Telegram，任务完成和提醒主动推送。
- **自动更新**：桌面安装版从 GitHub Releases 检查更新；服务端提供更新脚本。
- **可靠优先**：HLC 双向同步、断点恢复、模型 429/5xx 自动 fallback、工具审批、写入前记忆确认、定期备份（默认每天，保留 5 份）。
- **安全补全**：集群加入密码、共享密钥轮换、TLS 自定义 CA 导入；任务产物可直接预览/下载。

## 快速开始

需要 **Node.js 20.11+**（推荐 22）。

```bash
git clone https://github.com/N0tsLabs/NutBot.git
cd NutBot
npm ci
npm start
```

首次启动按引导选择模型、创建 Harness，然后就可以对话。

### 局域网直连

一台电脑创建 Harness 时设置「集群加入密码」（之后可在「设备」页修改），然后运行：

```bash
node bin/n0ts.js serve
```

另一台电脑打开应用，选择「连接主机」；同一局域网会自动发现设备，选中后输入地址 + 加入密码即可。
不需要主机，也不需要配对码。

### 主机模式（服务器模式）

适合多设备、手机或设备在 NAT 后面。界面里的「主机」就是原来的「服务器模式」，命令行子命令仍叫 `server`：

```bash
# 主机
node bin/n0ts.js server --password 'change-me' --port 17890

# 其它设备
node bin/n0ts.js join --server http://SERVER:17890 --password 'change-me'
```

主机部署、HTTPS、systemd、Docker 和限流见 [docs/server.md](docs/server.md)。

### 打包

```bash
npm run dist:win              # Windows 安装版 + 便携版
npm run dist:mac              # macOS Intel + Apple Silicon（需要 Mac）
npm run dist:android          # Android debug APK
npm run dist:android:release  # Android release APK（需要 keystore）
```

产物统一在 `release/`。macOS 签名、Android keystore 和 CI 三端构建见 [docs/build.md](docs/build.md)。

### Android

```bash
cd android
./gradlew assembleDebug
```

APK 输出在 `android/app/build/outputs/apk/`。需要 JDK 21 和 Android SDK。

## 架构

```text
┌──────────────────┐        /api/chat         ┌─────────────────────┐
│ Desktop / Phone  │ ───────────────────────> │ Harness             │
│ UI               │ <─────────────────────── │ persona · memory    │
└──────────────────┘        events            │ tasks · models      │
        │                                      └─────────────────────┘
        │ /peer/rpc（局域网设备直连）
        └────────────────> 其它设备
```

- **Harness** 是唯一身份：配置、记忆、任务和 op log 都在这里。
- **peer** 模式设备之间直连；**server/client** 模式由服务器持有大脑，客户端只转发对话和本地工具调用。
- 同步基于 HLC + append-only op log，冲突自动合并（可在手机「同步冲突」里查看记录）。

更多设计见 [docs/architecture.md](docs/architecture.md) 和 [docs/assistant.md](docs/assistant.md)。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/server.md](docs/server.md) | 服务器部署、HTTPS、PM2/systemd、限流 |
| [docs/architecture.md](docs/architecture.md) | Harness、同步、任务路由 |
| [docs/assistant.md](docs/assistant.md) | 人格、记忆、语音、模型 |
| [docs/mobile.md](docs/mobile.md) | 手机端与 Android |
| [docs/build.md](docs/build.md) | Windows / macOS / Android 三端打包 |
| [docs/security.md](docs/security.md) | 安全默认值与威胁模型 |
| [docs/goal-complete-gaps.md](docs/goal-complete-gaps.md) | 2026-11-24 补齐缺口的目标、进度与验证 |
| [docs/roadmap-complete.md](docs/roadmap-complete.md) | 已完成的能力清单 |

## 开发

```bash
npm run check          # 类型检查 + Node 测试
npm run test:coverage  # 测试 + 覆盖率门槛（行 80% / 分支 65%）
npm run demo:multi     # 双 Harness 多设备任务演示
```

Android 仪器测试：

```bash
cd android
./gradlew connectedDebugAndroidTest
```

> 注意：`connectedDebugAndroidTest` 会卸载 App，测试前请备份手机本地数据。

## 安全

- 写文件、执行命令、跨设备操作默认需要审批；IM 渠道里无法审批时会自动拒绝。
- 数据默认只存本机；手机 token 使用 Android Keystore 加密。
- 移除设备或怀疑共享密钥泄漏时，用设置页「轮换密钥」或 `n0ts rotate`；旧密钥立即失效。
- 局域网/公网 HTTP 是明文，公网部署请使用 HTTPS 或 Tailscale；手机需要信任自签根证书时导入 CA，而不是关闭 TLS 校验。
- 不要把 Harness 目录或备份文件提交到公开仓库——它们等同密码。

## License

[MIT](LICENSE)
