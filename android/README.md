# NutBot 安卓端（手机控制）

手机是**集群里的一台普通设备**：连接页只填「集群地址 + 加入密码」，加入后和电脑一样同步人格、记忆和会话；同时它还能被助理操作（读屏、截图、点击、输入）。

## 为什么是「伴侣 App」而不是重新做一套

- 助手的大脑、记忆、模型、会话都在 Harness 里，手机只是又一个执行端（和桌面端一样）；
- 手机 UI 直接复用现有 Web 界面（WebView），改一处两端都生效；
- 真正需要原生能力的只有两件事：**读屏**和**注入手势**，这正是无障碍服务的职责。
- 手机上的内核用 `127.0.0.1:17890` 给自己做本地配对，电脑通过集群把 `phone_*` 命令转给手机执行。

所以架构是「1 个 APK = WebView 界面 + 无障碍执行器」，不是重写一个 App。

## 组成

```
app/
  MainActivity.kt              WebView 界面 + 地址/密码加入 + 设置
  LocalHarness.kt              手机本地内核客户端（初始化、自配对）
  PhoneAccessibilityService.kt 读元素树、截图、点击、输入、滑动、系统键
  PhoneConnectionService.kt    前台服务：连本机内核、领命令、回结果
  PhoneApi.kt                  HTTP 长轮询（领命令 / 回结果）
  BootReceiver.kt              开机自启前台服务
```

## 加入流程

1. 电脑（或服务器）：在「设备」页设置/确认「集群加入密码」；
2. 手机：打开 App，填集群地址（如 `http://192.168.1.10:17890`）和加入密码；
3. 加入后手机按 client 模式同步；本地内核自配对，助理就能通过 `phone_*` 工具操作这台手机；
4. 不需要二维码、配对码或深链。

## 协议

| 命令 | 参数 | 返回 |
|---|---|---|
| `tree` | `maxNodes` | `{ nodes: [{text, desc, class, bounds, clickable, editable}] }` |
| `screenshot` | — | `{ base64 }`（PNG） |
| `click` | `x,y` 或 `text` | `{ tapped, bounds }` |
| `text` | `text, submit` | `{ typed }` |
| `swipe` | `fromX,fromY,toX,toY,durationMs` | `{ swiped }` |
| `key` | `back/home/recents` | `{ ok }` |
| `launch` | `app`（应用名或包名） | `{ package }` |
| `current` | — | `{ package }` |

## 权限

- 无障碍服务（必须，手动开启）：读屏 + 手势；
- 前台服务 + 通知（保活）；
- 电池优化白名单（建议，否则后台被冻结）；
- 截图走 `AccessibilityService.takeScreenshot`（Android 11+）。

## 构建

```bash
# 需要 JDK 17+、Android SDK（platform 34、build-tools 34）
# 首次运行 Gradle wrapper 会自动下载 Gradle 8.7
cd android
./gradlew assembleDebug
# 产物：app/build/outputs/apk/debug/app-debug.apk
```

- 默认包含 `arm64-v8a` 和 `armeabi-v7a`；老设备（Android 8.1 / LX04）也能安装。
- Web JS 会在构建前由 `scripts/sync-android-assets.mjs` 转译到 Chrome 61，并加载 `polyfills.js`。
- 局域网私有地址可直接 HTTP；公网地址必须 HTTPS。测试自签证书时把 CA PEM 放到 `files/runtime/home/custom-ca.pem` 后重启。
- 升级/覆盖安装后，部分 MIUI 设备需要重启一次才会重新绑定无障碍服务。

构建前会自动执行 `scripts/sync-android-assets.mjs`，把 `src/` 同步到
`android/app/src/main/assets/harness/src`，不再手工复制。

发布签名：复制 `android/keystore.properties.example` 为
`android/keystore.properties` 并填 keystore（该文件已被 .gitignore 排除）。
没有 keystore 时 release 保持未签名，debug 不受影响。

```bash
./gradlew assembleRelease
# 产物：app/build/outputs/apk/release/app-release.apk
```

版本号可用环境变量覆盖：`N0TS_VERSION_CODE=8 N0TS_VERSION_NAME=0.1.0 ./gradlew assembleRelease`。
CI 的 `android` job 会跑 assets 同步校验 + `assembleDebug`。

## 安全边界

- 令牌只存在手机本地；电脑端「解除」立即失效；
- 所有写操作（点击/输入/滑动/启动 App）默认要电脑端批准，可「本次都允许」；
- 助手看不到密码框内容（无障碍树里 `password=true` 的节点会被清空文字）。
