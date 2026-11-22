# 悬浮提示 + 辉光 + QQ 真机链路 + 工具裁剪：验收记录

> 设备：Android 真机（Android，720×1440）
> APK：`android/app/build/outputs/apk/debug/app-debug.apk`（2026-11-23 03:04 安装）
> 内核：手机本地 harness `127.0.0.1:17890`

## 1. 悬浮窗持久授权引导

设置 → 权限与状态 →「悬浮提示」：

- 未授权时点一下会先解释用途，再跳系统「显示在其他应用上层」页；
- 从系统页返回后 `onResume` 复查权限；
- 授权成功当场弹一次胶囊，并把设置页状态刷新为「已开启」。

真机证据：

| 步骤 | 截图 |
|---|---|
| 引导弹窗 | ![引导](../release/step3-dialog.png) |
| 系统授权页 | ![系统页](../release/step4-system.png) |
| 返回后立即弹一次 | ![授权成功](../release/step5-granted.png) |

## 2. 顶部胶囊 + 全屏四边彩色辉光

`AgentOverlay` 已重写为**单个 overlay 窗口自绘**（`TYPE_APPLICATION_OVERLAY`，不可触摸、不抢焦点）：

- 顶部居中胶囊：状态圆点 + 当前动作文字（自动省略）；
- 屏幕四边：同一窗口用 `SweepGradient` + 多层圆角描边画出彩色辉光，向内淡出；
- 出现淡入、结束淡出，AI 连续操作时重置定时器保持常亮；
- 胶囊与辉光使用同一个窗格，不会出现两个窗口互相盖住的问题。

真机证据（最终包，设置页测试按钮）：

![最终辉光](../release/final-settings-overlay.png)

AI 操作 QQ 时（`phone_tree` 执行瞬间，胶囊显示「正在读取屏幕」）：

![QQ 上的辉光](../release/qq3-11.png)

## 3. 打开 QQ → 读最近消息 → 汇报

手机默认模型为完成本次验证切到 `opencode-go / deepseek-v4.1-flash`（原 Pollinations 免费接口有单 IP 并发限制，读屏时反复 429/400），验证后保留，可在设置 → 模型里随时换回。自动批准临时打开，完成后已恢复为「需确认」。

真实会话 `task_mws74b32102cl4ld`（《QQ 完整链路》）过程：

1. 模型调用 `phone_open_app` 打开 `com.tencent.mobileqq`；
2. 调用 `phone_tree` 读取消息列表；
3. 汇报：
   - 腾讯新闻 3 条未读（02:52，iPhone20 Pro 曝光）
   - 公众号·生活精选 1 条未读（02:50）
   - QQ 游戏中心 1 条未读（昨天 18:08）
   - QQ 安全中心：账号登录通知（昨天 00:54）
   - N0ts：只有一条自己发的「测试」（昨天 00:51）
   - 结论：全是订阅号/系统通知，没有真人新消息。

证据：

| 内容 | 截图 |
|---|---|
| QQ 已打开（消息列表） | ![QQ 列表](../release/qq-opened.png) |
| 进入 N0ts 会话读取 | ![QQ 会话](../release/qq5-06.png) |
| 操作时胶囊 + 辉光 | ![读取中](../release/qq3-11.png) |

## 4. 工具裁剪 + 构建 + 测试

### 手机内核工具白名单

主会话（`Android 工具裁剪` 设备日志，共 17 个）：

```
copy_file, list_dir, manage_schedule, phone_current, phone_key,
phone_open_app, phone_screenshot, phone_status, phone_swipe,
phone_tap, phone_tree, phone_type, read_file, run, send_photo,
update_persona, write_file
```

即：`phone_*` + 文件四件套 + `run` + `update_persona` / `manage_schedule` / `send_photo`。

任务会话额外保留 `finish_task`（否则模型无法把任务标成 done/blocked），主会话仍然看不到它。自检任务 `task_mws76ex7astr0itu` 已成功调用 `finish_task`，状态变为 `done`。

### 同时修掉的两个真机问题

1. `NodeRuntime.startHarness` 被 UI 和前台服务并发调用，会起两个 Node 实例抢 17890（第二个落到 17891，UI 还在用旧实例，且两个进程同时写同一份记忆）。已用 `@Synchronized` + `starting` 标记串行化。
2. 设置页的「连接状态」在 overview 尚未返回时一直显示「未连接」。现在进设置页会补一次刷新，并在刷新完成后重绘。

### 测试与回归

- `npm test`：**255 passed / 0 failed**（137.5s）
- `node scripts/regression.mjs`：**16 组 / 255 通过 / 0 失败**（137.5s），已写入 `docs/regression.md`
- `tsc -p jsconfig.json --noEmit`：0 错误
- `gradle assembleDebug`：BUILD SUCCESSFUL

日志：

- `release/test-run-20261123.log`
- `release/regression-20261123.log`
