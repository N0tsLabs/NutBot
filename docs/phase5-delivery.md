# 阶段 5：交付硬化（进行中）

> 2026-11-23。目标 `goal-4f58c250`。
> 已完成：assets 自动同步、Gradle wrapper、图标、release 签名配置、CI Android 构建。

## 已完成

### 1. assets 自动同步

- `scripts/sync-android-assets.mjs`：
  - 把 `src/` 复制到 `android/app/src/main/assets/harness/src`；
  - `--check` 只校验不写，CI 用；
- Gradle `preBuild` 依赖 `syncHarnessAssets`，构建 APK 前自动同步；
- 首次运行就抓到 `web/app.js` 未同步。

### 2. Gradle wrapper

- 生成 `android/gradlew` / `gradlew.bat` / `gradle/wrapper/*`（Gradle 8.7）；
- 本机 `./gradlew assembleDebug` 构建成功，不再依赖全局 Gradle。

### 3. 图标

- 从 `assets/icon.png` 生成 mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi 的
  `ic_launcher.png` 与 `ic_launcher_round.png`；
- `AndroidManifest` 设置 `android:icon` / `android:roundIcon`；
- `aapt dump badging` 已显示 `application-icon-*`。

### 4. release 签名

- `android/app/build.gradle.kts` 读取 `android/keystore.properties`（不进仓库）；
- 支持 `N0TS_VERSION_CODE` / `N0TS_VERSION_NAME` 或 keystore.properties 覆盖版本；
- 用临时 keystore 实测：
  - `assembleRelease` 成功；
  - `apksigner` 证书 `CN=NutBot Audit`；
  - `versionCode=7`、`versionName=0.3.0-audit` 生效；
  - 测试后已删除临时 keystore 与 properties。

### 5. CI

`.github/workflows/ci.yml` 新增 `android` job：

- checkout（LFS 拉 native libs）
- Node 22 + JDK 17
- `scripts/sync-android-assets.mjs --check`
- `chmod +x gradlew`
- `./gradlew assembleDebug`

同时修了两个 CI 环境相关测试：

- 没有 Microsoft Huihui / zh-CN 识别器时，Windows 语音真机用例自动 skip；
- 没有 adb 设备时，手机点击单测用 `phone.ensure` stub，不再依赖真机。

CI run [45069637280](https://github.com/N0tsLabs/NutBot/actions/runs/45069637280)：**check + android 全绿**。

## 本次继续完成（可靠性）

### 6. 后台审批通知

- `ApprovalReceiver`：通知栏「允许 / 拒绝」直接调用 `/api/phone/panel approve`；
- `PhoneConnectionService` 每 10 秒查所有会话的待批准调用（含任务会话）；
- 高优先级通知通道 `nutbot-approval`，前台时自动收起，60 秒最多重复一次；
- 修了任务会话审批不可见：`SessionService.listApprovals/approve`，面板现在能看到并批准任务审批；
- 真机证据：`dumpsys notification` 显示 `channel=nutbot-approval`、`title=需要批准：run`、`actions=2`；
  点「允许」后任务恢复运行，通知消失。

### 7. 断连 / 超时 / 升级

- `PhoneApi.poll` 失败指数退避（最多 30s），不再空转；
- `latch.await(15s)` 超时，无障碍无响应会报错而不是永久卡死；
- `BootReceiver` 同时处理 `MY_PACKAGE_REPLACED`，覆盖安装后前台服务自启。

### 8. 服务端单实例与严格端口

- `startHarness` 在 home 写 `n0ts.lock`（PID），同目录第二个实例报 `already_running`；stale lock 自动接管；
- `n0ts server` 使用 `strictPort`，端口被占用直接报 `port_in_use`，不再静默 +1。
- 测试 `test/server-hardening.test.js` 覆盖单实例锁、关闭后重启、严格端口。

### 9. 登录/加入/配对限流

- 新增 `src/core/rate-limit.js` 内存限流器（窗口 + 锁定期，可注入时钟）；
- `/api/login`：30 次/分钟/IP，连续 10 次错误 token 锁 5 分钟；
- `/join/challenge`：30 次/分钟/IP，超限锁 10 分钟；
- `/join/complete`：连续 8 次失败锁 10 分钟；
- `/api/phone/pair`：10 次/分钟/IP，超限锁 10 分钟；
- 超限返回 429 `rate_limited`；`docs/server.md` 增加 Nginx `limit_req` 示例。

## 待补

- 无（Android 仪器测试已补冒烟）。

## 追加：Android 仪器测试

- `androidTestImplementation`：androidx.test core/runner/ext-junit/espresso；
- `MainActivitySmokeTest`：`ActivityScenario` 启动主界面，断言根布局存在；
- 真机 Android 真机 运行 `connectedDebugAndroidTest`：**1 test passed**；
- CI 增加 `assembleDebugAndroidTest`，保证测试代码可编译。

## 追加：token 本地加密

- 新增 `SecurePrefs`：Android Keystore AES-GCM 加密 `token/localToken/phoneId/server`；
- 旧版明文值在 App/前台服务启动时自动迁移；
- Keystore 不可用时退化为明文，保证 App 仍可用；
- 真机验证：`shared_prefs/nutbot.xml` 中四个值均为 `enc:v1:<iv>:<cipher>`，App 仍能正常加载聊天（解密成功）。

## 追加：隐私与同步状态

手机设置页新增：

- **同步状态**：显示当前模式（peer/client/server）、Harness、设备、数据目录、服务器、端点，并说明冲突按 HLC 最后写入合并；
- **隐私与网络**：
  - 默认数据只存手机私有目录；
  - 配模型/服务器/渠道时分别会发到对应位置；
  - 明文 HTTP 嗅探风险、建议 HTTPS/Tailscale；
  - 语音录音与系统识别说明。


