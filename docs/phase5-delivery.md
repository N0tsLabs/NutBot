# 闃舵 5锛氫氦浠樼‖鍖栵紙杩涜涓級

> 2026-11-23銆傜洰鏍?`goal-4f58c250`銆?> 宸插畬鎴愶細assets 鑷姩鍚屾銆丟radle wrapper銆佸浘鏍囥€乺elease 绛惧悕閰嶇疆銆丆I Android 鏋勫缓銆?
## 宸插畬鎴?
### 1. assets 鑷姩鍚屾

- `scripts/sync-android-assets.mjs`锛?  - 鎶?`src/` 澶嶅埗鍒?`android/app/src/main/assets/harness/src`锛?  - `--check` 鍙牎楠屼笉鍐欙紝CI 鐢紱
- Gradle `preBuild` 渚濊禆 `syncHarnessAssets`锛屾瀯寤?APK 鍓嶈嚜鍔ㄥ悓姝ワ紱
- 棣栨杩愯灏辨姄鍒?`web/app.js` 鏈悓姝ャ€?
### 2. Gradle wrapper

- 鐢熸垚 `android/gradlew` / `gradlew.bat` / `gradle/wrapper/*`锛圙radle 8.7锛夛紱
- 鏈満 `./gradlew assembleDebug` 鏋勫缓鎴愬姛锛屼笉鍐嶄緷璧栧叏灞€ Gradle銆?
### 3. 鍥炬爣

- 浠?`assets/icon.png` 鐢熸垚 mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi 鐨?  `ic_launcher.png` 涓?`ic_launcher_round.png`锛?- `AndroidManifest` 璁剧疆 `android:icon` / `android:roundIcon`锛?- `aapt dump badging` 宸叉樉绀?`application-icon-*`銆?
### 4. release 绛惧悕

- `android/app/build.gradle.kts` 璇诲彇 `android/keystore.properties`锛堜笉杩涗粨搴擄級锛?- 鏀寔 `N0TS_VERSION_CODE` / `N0TS_VERSION_NAME` 鎴?keystore.properties 瑕嗙洊鐗堟湰锛?- 鐢ㄤ复鏃?keystore 瀹炴祴锛?  - `assembleRelease` 鎴愬姛锛?  - `apksigner` 璇佷功 `CN=NutBot Audit`锛?  - `versionCode=7`銆乣versionName=0.3.0-audit` 鐢熸晥锛?  - 娴嬭瘯鍚庡凡鍒犻櫎涓存椂 keystore 涓?properties銆?
### 5. CI

`.github/workflows/ci.yml` 鏂板 `android` job锛?
- checkout锛圠FS 鎷?native libs锛?- Node 22 + JDK 17
- `scripts/sync-android-assets.mjs --check`
- `chmod +x gradlew`
- `./gradlew assembleDebug`

鍚屾椂淇簡涓や釜 CI 鐜鐩稿叧娴嬭瘯锛?
- 娌℃湁 Microsoft Huihui / zh-CN 璇嗗埆鍣ㄦ椂锛學indows 璇煶鐪熸満鐢ㄤ緥鑷姩 skip锛?- 娌℃湁 adb 璁惧鏃讹紝鎵嬫満鐐瑰嚮鍗曟祴鐢?`phone.ensure` stub锛屼笉鍐嶄緷璧栫湡鏈恒€?
CI run [45069637280](https://github.com/N0tsLabs/NutBot/actions/runs/45069637280)锛?*check + android 鍏ㄧ豢**銆?
## 鏈缁х画瀹屾垚锛堝彲闈犳€э級

### 6. 鍚庡彴瀹℃壒閫氱煡

- `ApprovalReceiver`锛氶€氱煡鏍忋€屽厑璁?/ 鎷掔粷銆嶇洿鎺ヨ皟鐢?`/api/phone/panel approve`锛?- `PhoneConnectionService` 姣?10 绉掓煡鎵€鏈変細璇濈殑寰呮壒鍑嗚皟鐢紙鍚换鍔′細璇濓級锛?- 楂樹紭鍏堢骇閫氱煡閫氶亾 `nutbot-approval`锛屽墠鍙版椂鑷姩鏀惰捣锛?0 绉掓渶澶氶噸澶嶄竴娆★紱
- 淇簡浠诲姟浼氳瘽瀹℃壒涓嶅彲瑙侊細`SessionService.listApprovals/approve`锛岄潰鏉跨幇鍦ㄨ兘鐪嬪埌骞舵壒鍑嗕换鍔″鎵癸紱
- 鐪熸満璇佹嵁锛歚dumpsys notification` 鏄剧ず `channel=nutbot-approval`銆乣title=闇€瑕佹壒鍑嗭細run`銆乣actions=2`锛?  鐐广€屽厑璁搞€嶅悗浠诲姟鎭㈠杩愯锛岄€氱煡娑堝け銆?
### 7. 鏂繛 / 瓒呮椂 / 鍗囩骇

- `PhoneApi.poll` 澶辫触鎸囨暟閫€閬匡紙鏈€澶?30s锛夛紝涓嶅啀绌鸿浆锛?- `latch.await(15s)` 瓒呮椂锛屾棤闅滅鏃犲搷搴斾細鎶ラ敊鑰屼笉鏄案涔呭崱姝伙紱
- `BootReceiver` 鍚屾椂澶勭悊 `MY_PACKAGE_REPLACED`锛岃鐩栧畨瑁呭悗鍓嶅彴鏈嶅姟鑷惎銆?
### 8. 鏈嶅姟绔崟瀹炰緥涓庝弗鏍肩鍙?
- `startHarness` 鍦?home 鍐?`n0ts.lock`锛圥ID锛夛紝鍚岀洰褰曠浜屼釜瀹炰緥鎶?`already_running`锛泂tale lock 鑷姩鎺ョ锛?- `n0ts server` 浣跨敤 `strictPort`锛岀鍙ｈ鍗犵敤鐩存帴鎶?`port_in_use`锛屼笉鍐嶉潤榛?+1銆?- 娴嬭瘯 `test/server-hardening.test.js` 瑕嗙洊鍗曞疄渚嬮攣銆佸叧闂悗閲嶅惎銆佷弗鏍肩鍙ｃ€?
### 9. 鐧诲綍/鍔犲叆/閰嶅闄愭祦

- 鏂板 `src/core/rate-limit.js` 鍐呭瓨闄愭祦鍣紙绐楀彛 + 閿佸畾鏈燂紝鍙敞鍏ユ椂閽燂級锛?- `/api/login`锛?0 娆?鍒嗛挓/IP锛岃繛缁?10 娆￠敊璇?token 閿?5 鍒嗛挓锛?- `/join/challenge`锛?0 娆?鍒嗛挓/IP锛岃秴闄愰攣 10 鍒嗛挓锛?- `/join/complete`锛氳繛缁?8 娆″け璐ラ攣 10 鍒嗛挓锛?- `/api/phone/pair`锛?0 娆?鍒嗛挓/IP锛岃秴闄愰攣 10 鍒嗛挓锛?- 瓒呴檺杩斿洖 429 `rate_limited`锛沗docs/server.md` 澧炲姞 Nginx `limit_req` 绀轰緥銆?
## 寰呰ˉ

- 鏃狅紙Android 浠櫒娴嬭瘯宸茶ˉ鍐掔儫锛夈€?
## 杩藉姞锛欰ndroid 浠櫒娴嬭瘯

- `androidTestImplementation`锛歛ndroidx.test core/runner/ext-junit/espresso锛?- `MainActivitySmokeTest`锛歚ActivityScenario` 鍚姩涓荤晫闈紝鏂█鏍瑰竷灞€瀛樺湪锛?- 鐪熸満 Android 真机 杩愯 `connectedDebugAndroidTest`锛?*1 test passed**锛?- CI 澧炲姞 `assembleDebugAndroidTest`锛屼繚璇佹祴璇曚唬鐮佸彲缂栬瘧銆?
## 杩藉姞锛歵oken 鏈湴鍔犲瘑

- 鏂板 `SecurePrefs`锛欰ndroid Keystore AES-GCM 鍔犲瘑 `token/localToken/phoneId/server`锛?- 鏃х増鏄庢枃鍊煎湪 App/鍓嶅彴鏈嶅姟鍚姩鏃惰嚜鍔ㄨ縼绉伙紱
- Keystore 涓嶅彲鐢ㄦ椂閫€鍖栦负鏄庢枃锛屼繚璇?App 浠嶅彲鐢紱
- 鐪熸満楠岃瘉锛歚shared_prefs/nutbot.xml` 涓洓涓€煎潎涓?`enc:v1:<iv>:<cipher>`锛孉pp 浠嶈兘姝ｅ父鍔犺浇鑱婂ぉ锛堣В瀵嗘垚鍔燂級銆?
## 杩藉姞锛氶殣绉佷笌鍚屾鐘舵€?
鎵嬫満璁剧疆椤垫柊澧烇細

- **鍚屾鐘舵€?*锛氭樉绀哄綋鍓嶆ā寮忥紙peer/client/server锛夈€丠arness銆佽澶囥€佹暟鎹洰褰曘€佹湇鍔″櫒銆佺鐐癸紝骞惰鏄庡啿绐佹寜 HLC 鏈€鍚庡啓鍏ュ悎骞讹紱
- **闅愮涓庣綉缁?*锛?  - 榛樿鏁版嵁鍙瓨鎵嬫満绉佹湁鐩綍锛?  - 閰嶆ā鍨?鏈嶅姟鍣?娓犻亾鏃跺垎鍒細鍙戝埌瀵瑰簲浣嶇疆锛?  - 鏄庢枃 HTTP 鍡呮帰椋庨櫓銆佸缓璁?HTTPS/Tailscale锛?  - 璇煶褰曢煶涓庣郴缁熻瘑鍒鏄庛€?


