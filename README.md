<div align="center">

<img src="docs/brand/logo-512.png" width="84" height="84" alt="NutBot logo" />

<h1>NutBot / 坚果助手</h1>

<p><strong>以「个人助理」作为唯一总控层，帮你管理项目、记住一切，并统一调度你电脑上所有的 AI Agent。</strong></p>

<p>版本：<code>0.0.1</code> · Windows · macOS · Linux · Android 四端同源</p>

<p>
  <a href="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml"><img src="https://github.com/N0tsLabs/NutBot/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/N0tsLabs/NutBot/releases/latest"><img src="https://img.shields.io/github/v/release/N0tsLabs/NutBot" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
</p>

<p><a href="#核心架构">核心架构</a> · <a href="#中控台模式">中控台模式</a> · <a href="#下载">下载</a> · <a href="#快速开始">快速开始</a> · <a href="docs/">文档</a></p>

</div>

---

## 核心架构：你只管交代助理，助理替你管项目与所有 Agent

普通工具让你在十几个 CLI 和几十个聊天窗口之间疲于奔命；**坚果助手在最上层抽出了「个人助理」这一层**：

```text
               你（文字 / 语音中控台 / QQ / 飞书 / 手机）
                                  │
                                  ▼
                  ┌───────────────────────────────┐
                  │     坚果个人助理（总控层）      │
                  │  记忆画像 · 决策审批 · 项目统筹  │
                  └───────┬───────────────┬───────┘
                          │               │
                 简单日常任务            复杂长期项目
               （直接异步办完）      （建项目 + 多标签会话）
                          │               │
                          ▼               ▼
                  内置执行器        本机 29 款外部 Agent Harness
              文件 / 定时 / 浏览器   Claude Code · Codex · DeepSeek
              OpenCode Browse      Gemini · Kimi · Qwen · CodeBuddy…
```

- **以助理身份管理一切**：小事助理自己办，大事自动建 **「项目」**（绑定本地目录、支持置顶/归档、关联 Git 变更与代码浏览），并把所有后台进度汇总给你，只在真正需要决策时弹窗提醒。
- **在一个软件里统一操控所有外部 Agent**：无需重复折腾模型接入，直接调度你电脑已安装的 **29 款主流 Agent CLI**（Claude Code、Codex、DeepSeek Harness、Gemini CLI、Kimi Code、Qwen Code、CodeBuddy / WorkBuddy、OpenCode、GitHub Copilot CLI 等）。支持自动检测安装与登录状态、一键连通性测试、项目内按角色分工协作，并在同一界面多标签页实时查看执行过程与插话接管。

![工作台主界面](docs/assets/readme/workspace-chat.png)

![外部 Agent Harness 矩阵](docs/assets/readme/engines-harness.png)

---

## 中控台模式（Command Deck）

专为桌面语音与全局监控打造的 **全屏声学驾驶舱**：
- **语音即开即用**：自定义唤醒词、多级环境降噪、声纹锁人、实时音频频谱、流式边说边播，支持随时说话打断与口令退出监听（如「退下吧 / 没事了」）。
- **一屏掌控全局**：左侧实时呈现活跃项目、本机引擎矩阵、后台任务与工具流水，右侧监控本机算力遥测与多端互联状态。

![中控台模式](docs/assets/readme/command-deck.png)

---

## 更多特色

- **三层长期记忆 + 11 项标准化个人画像**：自动维护「关于你」画像（称呼、性别、工作、城市、习惯、偏好、作息、兴趣、爱好、目标、重要的人），按关键词与上下文预算按需召回，跨设备 OpLog 同步，既记得住又不浪费 Token。
- **可视化浏览器操作 + 随时接管**：AI 操作内置浏览器时自动从右侧平滑滑出，附带 **AI 虚拟鼠标、点击波纹、逐字输入与页面扫描光效**；默认只读防误触，悬停画面即可一键 **「接管操作」**；同时原生支持 **OpenCode Browse** 复用日常浏览器登录态。
- **独立「我的助理」配置**：自由定制助理名称、亲和度（实时预览内置提示词并联动说话风格）、行为规矩与语音音色。
- **跨设备 & IM 渠道**：Windows / macOS / Linux / Android 同源一体；支持 **QQ、飞书（扫码一键接入）、企业微信、Telegram** 与定时自动化任务。

<table>
  <tr>
    <td><img src="docs/assets/readme/memory-profile.png" alt="记忆画像" /></td>
    <td><img src="docs/assets/readme/assistant-persona.png" alt="我的助理" /></td>
  </tr>
  <tr>
    <td align="center"><sub>记忆管理与「关于你」标准化画像</sub></td>
    <td align="center"><sub>独立「我的助理」人设与内置提示词预览</sub></td>
  </tr>
</table>

---

## 下载

从 [Releases](https://github.com/N0tsLabs/NutBot/releases/latest) 获取安装包：

| 平台 | 文件 | 说明 |
| :--- | :--- | :--- |
| **Windows** | `NutBot-Portable-*.exe` / `NutBot-Setup-*.exe` | 便携版免安装，数据随 exe 目录走 |
| **macOS** | `NutBot-*-mac-arm64.dmg` / `x64.dmg` | 首次打开请右键 → 打开 |
| **Linux** | `NutBot-*-linux-*.AppImage` | 赋予执行权限后直接运行 |
| **Android** | `NutBot-Android-*.apk` | 已签名 APK，可直接安装 |

## 快速开始

1. 启动软件，选择 **仅本机使用** / **创建主机（多设备同步）** / **加入已有主机**。
2. 在 **「引擎」** 页面配置对话模型，并一键检测本机已安装的外部 Agent CLI（未安装的可直接点击安装与登录引导）。
3. 在 **「对话」** 或 **「中控台」** 直接向你的助理下达指令。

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

- 本地优先，所有记忆、密钥与配置均存于本机目录（`harness.json` 与 `data/`），不依赖云端账号。
- 写文件、命令执行、浏览器与跨设备动作默认需审批确认，支持单次放行或本对话放行。
- 详细文档：[打包与签名](docs/build.md) · [服务端部署](docs/server.md) · [安全模型](docs/security.md) · [系统架构](docs/architecture.md) · [Android 端](docs/mobile.md) · [IM 渠道](docs/im.md)

## License

[MIT](LICENSE)
