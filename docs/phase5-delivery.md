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

CI run [45069637280](https://github.com/n0tssss/N0tsBot/actions/runs/45069637280)：**check + android 全绿**。

## 待补

- 审批后台通知（前台服务高优先级通知上直接允许/拒绝）；
- `poll` 指数退避、`latch.await` 超时、升级后自启（MY_PACKAGE_REPLACED）；
- 服务端单实例锁、端口冲突直接失败；
- TLS/限流部署示例、隐私说明、token 存储加固；
- Android 仪器测试（目前只有 Node 侧测试）。
