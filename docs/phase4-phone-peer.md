# 阶段 4：手机同步与语音（进行中）

> 2026-11-23。目标 `goal-4f58c250`。
> 已完成：手机局域网 peer 绑定、手机生成配对码；服务器全量同步与语音待做。

## 已完成

### 1. 局域网 peer 绑定

- `boot.mjs` 支持 `N0TS_HOST`；
- `NodeRuntime` 根据设置 `lanAccess` 传 `0.0.0.0` 或 `127.0.0.1`；
- 设置页新增「局域网访问（实验）」开关，开启/关闭会重启内嵌内核；
- 默认关闭，只在可信局域网使用；令牌鉴权不变。

真机证据：

```text
开启后 /proc/net/tcp: 00000000:45E2 LISTEN
PC 访问 http://192.168.1.132:17890/peer/pair → 400（可到达，不是 403/拒绝）
关闭后恢复: 0100007F:45E2 LISTEN
```

### 2. 手机生成配对码

- 设置页「把手机加为电脑」：调用本地 `/api/pair/start`，显示 6 位配对码与手机地址；
- 电脑在「设备 → 配对一台新电脑」输入配对码后，加入手机这个 Harness；
- 加入后走既有 `/peer/sync` 双向同步（HLC + last-write-wins）；
- 真机生成示例：`M9SZ-MYSJ`，endpoint `http://192.168.1.132:17890`。

### 3. 真实 peer 双向同步验证

用临时设备（`审计电脑`，临时 home）加入手机 Harness：

```text
initialized_before false
joined 坚果 memory 9
pushed 11 accepted 11
```

- 加入时从手机拉到了 9 条记忆；
- 在临时设备写入 `fact/audit/sync-test`（「来自审计电脑的同步测试」），推 11 条 op，手机接受 11 条；
- 在手机上查 `/api/memory?q=同步测试`，返回 `fact/audit/sync-test`，说明双向同步成立；
- 测试后删除了手机上的测试记忆、临时设备与临时 home，局域网访问已关回默认。

## 追加：手机语音 PTT

- `VoiceIO.kt`：系统 `SpeechRecognizer` 流式识别（partial results）+ 系统 TTS；
- 聊天页麦克风改为**按住说话**：
  - 按下开始识别，partial 实时填进输入框；
  - 松手 stopListening，final 结果自动发送；
  - 回复到达后自动朗读（如果有 TTS 引擎）；
- 首次使用请求 `RECORD_AUDIO` 权限；
- 设置页「语音朗读测试」显示状态：
  - 本机真机结果：识别服务可用、TTS 引擎缺失 → 状态「仅识别」，点击提示「这台手机没有语音朗读引擎（可安装系统 TTS）」；
- 系统识别服务：`com.tencent.android.qqdownloader` 的 `SpeechService`；本机 `tts_default_synth=null`、无 TTS_SERVICE。

## 追加：手机前台语音唤醒

- 设置页「语音唤醒（前台）」开关，默认关闭；
- 只在 App 前台、聊天页时循环调用系统 `SpeechRecognizer`；
- 匹配唤醒词「坚果 / 小豆 / 贾维斯」后：
  - 自动 toast「我在，请说」；
  - 自动开始一次按住说话，识别结果直接发送；
- 离开聊天页/App 退到后台立即停止，避免后台耗电；
- 真机验证：
  - 开启后 `cmd appops get bot.n0ts.phone RECORD_AUDIO` → `foreground`
  - `dumpsys audio` 出现 recording activity
  - 关闭后 `wakeWord=false`
- 限制：离线唤醒依赖系统识别服务（本机是腾讯应用宝的 `SpeechService`）；真人说唤醒词未自动化验证。

## 追加：首次本机模式引导

- 连接页新增「只用这台手机（本机模式）」；
- 流程：启动内嵌内核 → 未初始化则弹「配置本地模型」→ 自配对 → 进聊天；
- 之前全新安装只能连电脑，本机模式入口缺失；现在首次安装即可独立使用。

## 追加：同步冲突记录

- `MemoryStore` 在远端 op 覆盖本机 60 秒内改过的同一 key 时回调冲突；
- `MemoryService` 保留最近 100 条 winner/loser（值截断 500 字），只在内存；
- API：`GET /api/sync/conflicts?limit=20`、`DELETE /api/sync/conflicts`；
- 手机设置页「同步冲突」可查看谁覆盖了谁，并清空记录；
- 冲突仍是 HLC 自动合并，不提供手动二选一。

## 待做

- 手机本地已有数据时加入服务器的合并/迁移；
- 手机 UI 同步进度、冲突提示；
- 语音：PTT 流式对话、离线唤醒词；
- 相册读取/发送工具。

## 追加：本机数据合并到服务器

- `core.mergeIntoServer`：
  - 用当前设备身份完成服务器加入（密码 + 挑战）；
  - 把本地物化条目转成带 HLC 的 op（跳过 `harness/`、`server/`、`phone/`、`link/`、`config/uiToken`、`config/models`）；
  - 分批推给服务器 `/peer/sync`（500 条/批）；
  - 写入 client 配置（serverUrl/token/harnessId/key），返回 `restartRequired: true`；
- `POST /api/server/merge` admin 接口；
- 手机设置页「加入服务器（合并本机数据）」：输入地址+密码 → 合并 → 重启内嵌内核切到 client；
- 测试 `test/server-merge.test.js`：本地 fact 合并后服务器可查，手机 harness.json 变 client。
