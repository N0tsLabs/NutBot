<div align="center">

<img src="docs/brand/logo-512.png" width="88" height="88" alt="NutBot logo" />

<h1>NutBot / 坚果助手</h1>

<p><strong>一个真正记得你、能统筹本机所有 AI Agent 替你干活的跨设备个人助理。</strong></p>

<p>版本：<code>0.0.1</code> · Windows · macOS · Linux · Android 同源一体</p>

<p>
  <a href="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml"><img src="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/N0tsLabs/NutBot/releases/latest"><img src="https://img.shields.io/github/v/release/N0tsLabs/NutBot" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
</p>

<p><a href="#下载">下载</a> · <a href="#核心特色">核心特色</a> · <a href="#快速开始">快速开始</a> · <a href="docs/">文档</a> · <a href="docs/security.md">安全</a></p>

</div>

---

![工作台主界面](docs/assets/readme/workspace-chat.png)

## 核心特色

### 1. 主助理统筹 + 调度本机 29 款外部 Agent Harness
你只需要对主助理交代目标：
- **简单任务**：直接由内置执行器快速完成（查资料、整理文件、定时提醒、操作浏览器）。
- **复杂项目**：建立项目上下文，自动或按 `@指定` 调度你电脑上已安装的 **Claude Code、Codex、DeepSeek Harness、Gemini CLI、Kimi Code、Qwen Code、CodeBuddy / WorkBuddy、OpenCode、GitHub Copilot CLI** 等 29 款国内外 CLI 工具执行，实时回传过程、工具调用与 Git Diff，并在同一界面多标签页接管对话。
- **开箱体检**：自动检测本机已安装与登录状态，支持一键安装、登录引导、单引擎/批量连通性实测与故障修复。

![模型与外部 Harness 管理](docs/assets/readme/engines-harness.png)

### 2. 三层长期记忆 + 自动维护「关于你」画像
- 记忆不是聊天记录，而是跨设备 OpLog 同步的长期档案：内置 **称呼、性别、工作、城市、习惯、偏好、作息、兴趣、爱好、目标、重要的人** 11 项标准化画像，随对话自动更新。
- 对话时按关键词与预算上限按需召回，既能长期记住你，又不浪费上下文 Token；支持今日记忆一键撤销与情景记忆沉淀。

![记忆管理与个人画像](docs/assets/readme/memory-profile.png)

### 3. 可视化浏览器自动化 + 随时接管
- **内置浏览器侧边栏**：AI 操作网页时自动从右侧平滑滑出，内置 **AI 虚拟光标、元素高亮、点击波纹、逐字输入与页面扫描光效**；默认只读防误触，鼠标悬停画面即可一键 **「接管操作」** 或交还 AI。
- **真实浏览器模式**：原生集成 **OpenCode Browse**（MCP + 浏览器扩展），直接复用日常浏览器登录态。

### 4. 专属助理人设 + 语音中控台
- 独立的 **「我的助理」** 页面：自定义助理名称、称呼、亲和度（实时预览内置提示词并联动说话风格）、行为规矩。
- **语音中控台**：支持自定义唤醒词、多级环境降噪、实时音频频谱、流式边说边播、随时语音打断与口令退出监听。

![我的助理与人设配置](docs/assets/readme/assistant-persona.png)

### 5. 跨设备互联与 IM 渠道
- **全端同源**：Windows、macOS、Linux、Android 共用同一套前端与内核，手机端自适应抽屉与单列排版；电脑与手机皆可作为执行端。
- **消息渠道**：支持 **QQ、飞书（扫码一键接入）、企业微信、Telegram、Webhook**，以及定时任务、SKILL.md 技能与 MCP 扩展。

---

## 下载

从 [Releases](https://github.com/N0tsLabs/NutBot/releases/latest) 获取对应平台安装包：

| 平台 | 文件 | 说明 |
| :--- | :--- | :--- |
| **Windows** | `NutBot-Portable-*.exe` / `NutBot-Setup-*.exe` | 便携版免安装，数据随 exe 目录走 |
| **macOS** | `NutBot-*-mac-arm64.dmg` / `x64.dmg` | 首次打开请右键 → 打开 |
| **Linux** | `NutBot-*-linux-*.AppImage` | 赋予执行权限后直接运行 |
| **Android** | `NutBot-Android-*.apk` | 已签名 APK，可直接安装 |

## 快速开始

1. 启动软件，选择运行模式：**仅本机使用** / **创建主机（多设备同步）** / **加入已有主机**。
2. 在 **「引擎」** 页面配置任意兼容 OpenAI / Anthropic / DeepSeek / Ollama 的模型服务商，或直接启用本机已安装的外部 Agent CLI。
3. 回到 **「对话」** 开始向你的助理下达任务。

## 从源码运行与打包

需要 Node.js 20.11+：

```bash
npm ci
npm run dev                  # 开发运行桌面端

npm run dist:win             # 打包 Windows
npm run dist:mac             # 打包 macOS
npm run dist:linux           # 打包 Linux AppImage
npm run dist:android         # 打包 Android APK
```

## 文档与安全

- 本地优先，所有记忆、密钥与配置均保存在本机目录（`harness.json` 与 `data/`），无需云端账号。
- 高风险操作（跨目录写文件、命令执行、浏览器操作、跨设备操作）默认需确认审批，支持单次放行或本对话放行。
- 详细文档：[打包与签名](docs/build.md) · [服务端部署](docs/server.md) · [安全模型](docs/security.md) · [系统架构](docs/architecture.md) · [Android 端](docs/mobile.md) · [IM 渠道](docs/im.md)

## License

[MIT](LICENSE)
