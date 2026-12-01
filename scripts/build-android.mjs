#!/usr/bin/env node
/**
 * 打 Android APK。
 *
 *   npm run dist:android          # debug，可直接安装
 *   npm run dist:android:release  # release，需要 android/keystore.properties
 *
 * 产物统一放到 release/，文件名和桌面端保持一致。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(process.cwd());
const androidDir = join(root, 'android');
const release = process.argv.includes('--release');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = String(pkg.version || '0.0.1');

function fail(message) {
  console.error(`\n[Android] ${message}\n`);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || androidDir,
    stdio: 'inherit',
    env: { ...process.env, ...options.env },
    shell: options.shell || false,
  });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) fail(`${command} ${args.join(' ')} 退出码 ${result.status}`);
}

if (!existsSync(join(androidDir, 'gradlew.bat')) && !existsSync(join(androidDir, 'gradlew'))) {
  fail('找不到 android/gradlew，确认在仓库根目录执行');
}

const keystore = join(androidDir, 'keystore.properties');
if (release && !existsSync(keystore)) {
  fail(
    'release 构建需要 android/keystore.properties。\n'
    + '  先生成 keystore（只做一次）：\n'
    + '    keytool -genkeypair -v -keystore android/n0tsbot-release.jks -alias n0tsbot -keyalg RSA -keysize 4096 -validity 10000\n'
    + '  然后复制 android/keystore.properties.example 为 android/keystore.properties 并填写密码。\n'
    + '  只想安装到自己手机：npm run dist:android',
  );
}

// 先同步 Web/Harness 源码，避免 APK 里还是旧界面。
run(process.execPath, [join(root, 'scripts', 'sync-android-assets.mjs'), '--quiet'], { cwd: root });

const [major = 0, minor = 0, patch = 0] = version.split('.').map((part) => Number.parseInt(part, 10) || 0);
const versionCode = process.env.N0TS_VERSION_CODE || String(major * 10_000 + minor * 100 + patch);
const env = { N0TS_VERSION_NAME: version, N0TS_VERSION_CODE: versionCode };

if (process.platform === 'win32') {
  run(join(androidDir, 'gradlew.bat'), [release ? 'assembleRelease' : 'assembleDebug', '--console=plain'], { env, shell: true });
} else {
  // gradlew 在 Git 里没有可执行位，显式用 bash 调，Linux/macOS CI 不会 permission denied。
  run('bash', ['gradlew', release ? 'assembleRelease' : 'assembleDebug', '--console=plain'], { env });
}

const variant = release ? 'release' : 'debug';
const candidates = release
  ? [
      join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'),
      join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk'),
    ]
  : [join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')];
const apk = candidates.find((file) => existsSync(file));
if (!apk) fail(`构建完成但找不到 APK，检查 ${dirname(candidates[0])}`);

mkdirSync(join(root, 'release'), { recursive: true });
const output = join(root, 'release', release ? `NutBot-Android-${version}.apk` : `NutBot-Android-${version}-debug.apk`);
copyFileSync(apk, output);
const size = (statSync(output).size / 1024 / 1024).toFixed(1);
console.log(`\n[Android] ${output}  (${size} MB)`);
if (release && /unsigned/i.test(apk)) {
  console.warn('[Android] 这是未签名 APK，不能直接安装；检查 keystore.properties 后重跑。');
  process.exitCode = 2;
}
