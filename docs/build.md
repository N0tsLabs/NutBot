# 打包三端

桌面端用 Electron + electron-builder，手机端用 Android Gradle。产物统一放在 `release/`。

## 先看平台限制

| 目标 | 推荐构建机 | 说明 |
|---|---|---|
| Windows exe | Windows | 便携版单文件 |
| macOS dmg/zip | macOS | DMG 依赖 macOS 自带的 `hdiutil`，Windows 不能直接出 DMG |
| Android APK | Windows / macOS / Linux | 需要 JDK 21 + Android SDK 34 |

**没有 Mac 也能出 macOS 包**：把仓库推到 GitHub，用 `.github/workflows/release.yml` 的 macOS runner 构建，或者在 Mac 上执行下面的命令。

## 0. 准备

```bash
npm ci
```

- Node.js 22+
- Windows 打包：Windows 10/11
- macOS 打包：macOS 12+
- Android：JDK 21、Android SDK platform 34、build-tools 34

版本号只改一个地方：`package.json` 的 `version`。Android 的 `versionName` 会自动跟随；`versionCode` 按 `x.y.z` 自动算，也可以用 `N0TS_VERSION_CODE` 覆盖。

## 1. Windows

```bash
npm run dist:win
```

产物：

```text
release/NutBot-Portable-0.0.1.exe
```

说明：

- 只出便携版，不再生成 NSIS 安装包；
- 打包前先退出正在运行的 NutBot，否则 exe 可能被占用；
- 所有数据都在 exe 同目录：`harness.json`、`data/`、`logs/`、`electron/`；
- 没配置代码签名证书时 electron-builder 会跳过签名，Windows SmartScreen 可能提示“未知发布者”；
- 正式分发可配置 `CSC_LINK` / `CSC_KEY_PASSWORD` 做 Authenticode 签名。

## 2. macOS

必须在 macOS 上执行：

```bash
npm run dist:mac
```

产物：

```text
release/NutBot-0.0.1-mac-x64.dmg
release/NutBot-0.0.1-mac-arm64.dmg
release/NutBot-0.0.1-mac-x64.zip
release/NutBot-0.0.1-mac-arm64.zip
```

Intel 和 Apple Silicon 都会出包。`.zip` 是给 `electron-updater` 自动更新用的，不要只发 `.dmg`。

macOS 默认把数据放在 `.app` 所在目录（`harness.json`、`data/`、`logs/`、`electron/` 会和 `.app` 同级）。如果放在 `/Applications` 这种只读目录，会回退到 `~/Library/Application Support/N0tsBot`。

想保持目录干净，可以把 `NutBot.app` 放进单独的文件夹再运行，例如 `~/Applications/NutBot/NutBot.app`，数据就会落在 `~/Applications/NutBot/`。

未签名包可以运行，但 macOS 自动更新通常要求签名；个人使用建议手动下载新 DMG。

### 没有 Apple 开发者证书

默认允许未签名构建：

```bash
npm run dist:mac:unsigned
```

未签名包首次打开会被 Gatekeeper 拦截。个人使用可以：

1. 右键 App → 打开；
2. 或者执行：

```bash
xattr -dr com.apple.quarantine /Applications/NutBot.app
```

正式分发建议配置 Developer ID 并公证：

```bash
export CSC_LINK=/path/to/developer-id.p12
export CSC_KEY_PASSWORD='证书密码'
export APPLE_ID='you@example.com'
export APPLE_APP_SPECIFIC_PASSWORD='xxxx-xxxx-xxxx-xxxx'
export APPLE_TEAM_ID='XXXXXXXXXX'
npm run dist:mac
```

## 3. Android

调试包，直接安装：

```bash
npm run dist:android
```

产物：

```text
release/NutBot-Android-0.0.1-debug.apk
```

正式 release：

1. 生成 keystore（只做一次）：

```bash
keytool -genkeypair -v \
  -keystore android/n0tsbot-release.jks \
  -alias n0tsbot \
  -keyalg RSA -keysize 4096 -validity 10000
```

2. 复制配置模板并填写：

```bash
cp android/keystore.properties.example android/keystore.properties
```

```properties
storeFile=n0tsbot-release.jks
storePassword=你的密码
keyAlias=n0tsbot
keyPassword=你的密码
```

3. 构建：

```bash
npm run dist:android:release
```

产物：

```text
release/NutBot-Android-0.0.1.apk
```

`android/keystore.properties` 和 `*.jks` 已在 `.gitignore` 里，不要提交。

## 4. 一次出三端

本机只有 Windows 时：

```bash
npm run dist:win
npm run dist:android
```

macOS 需要 Mac 或 CI：

```bash
npm run dist:mac
```

推荐直接用 GitHub Actions：

- 打开 Actions → **Build releases** → Run workflow；
- 或者推一个 `v*` tag：

```bash
git tag v0.0.1
git push origin v0.0.1
```

CI 会并行构建 Windows、macOS、Android，并在 tag 构建时自动创建 GitHub Release。

默认产物：

- Windows：未签名 exe；
- macOS：未签名 dmg/zip（CI 里 `CSC_IDENTITY_AUTO_DISCOVERY=false`）；
- Android：debug APK。

要出 Android 正式签名包，在仓库 Secrets 里配置：

```text
ANDROID_KEYSTORE_BASE64     # keystore 文件的 base64
ANDROID_STORE_PASSWORD
ANDROID_KEY_ALIAS
ANDROID_KEY_PASSWORD
```

生成 base64：

```bash
base64 -w0 android/n0tsbot-release.jks
```

配置后 CI 会自动改跑 `dist:android:release`。Windows/macOS 正式签名同理，需要把对应证书 secrets 接入 workflow，并把 macOS 的 `CSC_IDENTITY_AUTO_DISCOVERY` 改成 `true`。

## 5. 产物与更新

需要一起上传到 Release 的文件：

```text
Windows:  NutBot-Portable-*.exe
macOS:    NutBot-*-mac-*.dmg, NutBot-*-mac-*.zip, latest-mac.yml
Android:  NutBot-Android-*.apk
```

Windows 便携版不原地更新，只提示下载新 exe；macOS 的 dmg/zip 在签名后可走自动更新。

## 6. 常见问题

**Windows 上能直接打 macOS 包吗？**

不能可靠地出 DMG。electron-builder 的 macOS 打包依赖 macOS 工具链；用 Mac 或 GitHub Actions 的 macOS runner。

**macOS 提示“无法验证开发者”？**

未签名包的正常行为。个人使用右键打开，或 `xattr -dr com.apple.quarantine`；正式分发要 Developer ID + 公证。

**Android release 报未签名？**

没有 `android/keystore.properties`。先用 `npm run dist:android` 出 debug 包，或按上面的步骤配置 release 签名。

**Android 构建找不到 SDK？**

设置 `ANDROID_HOME`，或者确认 `android/local.properties` 里的 `sdk.dir` 指向本机 SDK。CI 用 `android-actions/setup-android` 自动配置。

**构建前数据会丢吗？**

`npm run dist:*` 会先执行 `scripts/backup-before-build.mjs`，把当前数据备份到 `release-backups/`；它不会清空你的 Harness。
