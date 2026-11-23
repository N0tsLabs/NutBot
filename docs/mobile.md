# 手机端方案（安卓）

## 结论先说

**不需要重写一套 APP。** 手机是同一个 Harness 的又一个执行端，和桌面端平级：

```
              ┌──────────── Harness（大脑：模型/记忆/会话/工具）────────────┐
              │                                                          │
   桌面 App ──┤  同一份 op log、同一套人格、同一批会话                     ├── 安卓 App
  (Electron)  │                                                          │  (WebView + 无障碍)
              └──────────────────────────────────────────────────────────┘
```

安卓端只做两件桌面做不到的事：**读屏**（无障碍元素树 / 截图）和**注入手势**（点击、输入、滑动）。
界面直接复用现有 Web UI，改一处两端同步。

## 为什么是这个形态

| 方案 | 评价 |
|---|---|
| 完全重写原生 App | 要把对话、记忆、模型、任务全部重做一遍，且两套 UI 会分叉；不做 |
| 纯浏览器（现在这条「手机访问」） | 能聊天，但**碰不到系统**：读不了别的 App、点不了别人的按钮 |
| **WebView + 无障碍伴生服务**（选中） | 界面复用，原生能力只补「手和眼」；一个 APK 两件事都干 |

## 协议（已实现，服务端可测）

手机和电脑之间只有 HTTP 长轮询，没有 WebSocket：

| 接口 | 用途 |
|---|---|
| `POST /api/phone/pair` | 用 6 位配对码换 `phoneId + token` |
| `GET /api/phone/poll` | 长轮询领命令（最多挂 20 秒） |
| `POST /api/phone/result` | 回传执行结果 |

命令集：`tree` / `screenshot` / `click` / `text` / `swipe` / `key` / `launch` / `current`。

为什么不用 WebSocket：安卓后台冻结时，长轮询断开重连更便宜，也不依赖前台常驻连接。

## 为什么用无障碍而不是「截图 + 视觉」

两种都能做，但优先元素树：

- **元素树**：结构化、便宜（几百 token）、点击精确到控件，不依赖分辨率；
- **截图**：兜底。元素树拿不到文字（自绘 UI、游戏、Flutter 渲染）时，让模型看图判断。

所以工具默认走 `phone_tree`，需要时再 `phone_screenshot`（存成文件，不塞进上下文）。

## 已实测（真机 OnePlus 5T / Android 15）

- APK 已编译并安装：`android/app/build/outputs/apk/debug/app-debug.apk`（SDK 34 + Gradle 8.7）
- **扫码/深链绑定**：二维码内容是 `nutbot://pair?code=…&server=…`，扫到直接打开 App 并自动配对（`adb shell am start -a VIEW -d "nutbot://…"` 等价验证通过）
- 读屏：`phone_tree` 读出配对页 / 设置页 / 酷安 的真实控件与文字
- 多步操作（系统）：设置 → 「网络和互联网」→ 读到 Wi-Fi 页（`N0tsWIFI_5G`）→ 返回两次 → 桌面
- 多步操作（真实 App）：打开酷安 → 识别「温馨提示」弹窗 → 点「不再提醒」→ 读信息流 → 上滑读到「【酷周报•2646】英伟达 CEO 黄仁勋辞职…」摘要
- **中文输入**：adb `input text` 不支持中文；APK 走无障碍 `ACTION_SET_TEXT`，实测把「你好，测试中文输入」写进输入框
- 手机聊天：App 里发「hello, who are you?」，回复由电脑上的小豆生成并显示
- 调试接口：`POST /api/phone/exec {action,args}` 可直接让手机执行一次动作（和助理工具同一条通道）
- **界面稳定检测**：点击/滑动/按键之后等界面连续不变再返回，避免读到动画中间态
- **障碍识别**：登录墙 / 人机验证 / 权限弹窗会在 `phone_tree` 结果里标成 `obstacle`，并提示先问用户；
  实测美团外卖 H5：打开 → 定位授权（点允许）→ 搜索跳登录 → 助理回复「我不会代你登录；你完成登录后告诉我一声」
- **截图兜底（视觉）**：`phone_screenshot` 的图片会作为图片消息进入模型上下文，模型据此判断坐标；
  实测 App 截图超时后自动退回 adb，模型准确描述「美团外卖网页登录页，手机号栏填着 13800000000」
- **双通道互补**：App 被系统冻结/截图失败时，只要 USB 还连着就自动改用 adb 执行（`via: adb-fallback`）
- **自主操作**：设置里打开「允许助理直接操作手机」后，助理可以连续执行
  打开 App → 滑动 → 截图 → 读内容（实测读到「酷周报•2646：英伟达 CEO 黄仁勋辞职…」，`phone_current` 确认前台是酷安）
- **外卖平台边界**：美团外卖 / 肯德基 H5 全链路都要登录，助理识别到登录墙就停下请你登录，不代登录、不代付款

## 目前做到哪一步

服务端（本仓库，已测试）：

- `src/harness/phone.js`：配对码、令牌、命令队列、长轮询、超时（`test/phone.test.js`）
- 工具：`phone_status` / `phone_tree` / `phone_screenshot` / `phone_tap` / `phone_type` / `phone_swipe` / `phone_key` / `phone_open_app` / `phone_current`
- 设置页「手机控制」：生成配对码、看在线手机、解除配对
- 审批：写操作（点击/输入/滑动/按键/启动 App）默认要你批准，可「本次都允许」

安卓端（`android/` 目录，已在真机编译运行）：

- `PhoneAccessibilityService`：元素树、按文字/坐标点击、输入、滑动、系统键、截图（Android 11+）
- `PhoneConnectionService`：前台服务 + 长轮询 + 开机自启 + 无障碍自愈
- `LocalHarness` + 内嵌 Node：手机可独立运行本地 Harness，也可加入电脑/服务器
- `MainActivity`：聊天、设备、设置、连接页；`WebActivity`：复用 Harness Web 界面
- 一键出包：`cd android && ./gradlew assembleDebug`（CI 会同步 assets 并编译 debug + 仪器测试）
- TLS：内嵌 Node 使用系统 CA + 用户导入的 PEM 根证书；设置页「自定义 CA 证书」可导入/删除，不再提供关闭校验的开关

## 编译前提

- JDK 17+（本机用 JDK 21）
- Android SDK：platform 34、build-tools 34
- `./gradlew assembleDebug` 一次即可验证；APK 在 `android/app/build/outputs/apk/`

## 风险与边界

| 风险 | 现状 / 对策 |
|---|---|
| 后台被国产 ROM 杀 | 前台服务 + 电池白名单；仍可能被冻结，靠长轮询重连兜底 |
| 无障碍权限很敏感 | 只在你手动开启后工作；所有写操作默认需你批准 |
| 看不到密码框 | `password=true` 的节点文字不返回 |
| 截图权限 | Android 11+ 才支持；低版本退回纯元素树 |
| 误点造成不可逆操作 | 建议：涉及支付/删除的界面，由助理先描述再等你确认 |

## 下一步（按价值排序）

1. 在装有 Android SDK 的机器上编译一次，跑通「配对 → 读树 → 点击」；
2. 加「界面变化检测」：点完等界面稳定再读下一次，避免连续操作打空；
3. 加操作录制回放：常用流程（点外卖、打卡）存成技能，下次直接跑；
4. iOS 暂不支持——系统不开放同等能力，只能做到「浏览器里聊天」。
