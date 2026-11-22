# NutBot 安卓端（手机控制）

这不是一个独立的助手——它是**同一套 Harness 的「手机手臂」**：
手机上跑一个常驻前台服务，把屏幕内容（无障碍元素树 / 截图）读给电脑，
并执行电脑发来的点击、输入、滑动。

## 为什么是「伴侣 App」而不是重新做一套

- 助手的大脑、记忆、模型、会话都在 Harness 里，手机只是又一个执行端（和桌面端一样）；
- 手机 UI 直接复用现有 Web 界面（WebView），改一处两端都生效；
- 真正需要原生能力的只有两件事：**读屏**和**注入手势**，这正是无障碍服务的职责。

所以架构是「1 个 APK = WebView 界面 + 无障碍执行器」，不是重写一个 App。

## 组成

```
app/
  MainActivity.kt              WebView 打开 Harness 地址 + 配对入口
  PhoneAccessibilityService.kt 读元素树、截图、点击、输入、滑动、系统键
  PhoneApi.kt                  HTTP 长轮询（领命令 / 回结果）
  BootReceiver.kt              开机自启前台服务
```

## 配对流程

1. 电脑：设置 → 手机控制 → 生成配对码（6 位，10 分钟有效）；
2. 手机：打开 App，填 Harness 地址（如 `http://192.168.1.48:17890`）和配对码；
3. 手机 POST `/api/phone/pair` 换取 `phoneId + token`，存在本地；
4. 之后循环 `GET /api/phone/poll?phoneId=&token=`（长轮询 20s），领到命令就执行并 POST `/api/phone/result`。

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
