# 语音

> 语音是助手的输入输出方式之一：唤醒词、按住说话、连续对话、随时插话、朗读。
> 状态机与规则在 `src/harness/voice.js`，引擎适配在 `src/harness/voice/engines.js`，
> 能力矩阵在 `GET /api/voice/status` 的 `capabilities` 里如实返回。

## 平台能力

| 平台 | 唤醒 | 按住说话 | 朗读 | 说明 |
|---|---|---|---|---|
| Windows | System.Speech 常驻监听 | `listen.ps1` | System.Speech + Edge 神经语音 | 开箱可用；中文需系统语音包 |
| macOS | ❌ | ❌ | `say` | 识别需配置 `voice.sttCommand` |
| Linux | ❌ | ❌ | `spd-say` / `espeak` | 识别需配置 `voice.sttCommand` |
| Android | ❌（只保留按住说话和朗读，不做后台监听） | 系统 SpeechRecognizer | 系统 TTS | 见 `docs/mobile.md` |

## 配置项（`voice/config`，随 op log 同步）

| 字段 | 说明 |
|---|---|
| `enabled` | 是否开启常驻监听（默认关闭） |
| `wakeWord` | 唤醒词，多个用逗号分隔，默认「坚果」；支持常见近音纠正（如「小坚果」） |
| `culture` | 识别语言，默认 `zh-CN` |
| `hotkey` | 按住说话快捷键，默认 `Ctrl+Shift+Space` |
| `inputDevice` | 固定麦克风；空 = 跟随系统默认 |
| `sttCommand` / `ttsCommand` | 非 Windows 平台接外部识别/朗读命令（whisper.cpp、piper 等） |
| `ttsProvider` | `edge`（默认，微软在线神经语音，需要联网）或 `system`（离线） |
| `edgeVoice` / `edgeRate` | Edge 音色与语速 |
| `chatEnabled` / `directChat` | 是否把识别结果送进对话 / 中控台主动对话模式 |
| `continuous` / `bargeIn` / `echoGuard` | 连续对话、随时插话、回声保护 |
| `voiceprintEnabled` / `voiceprintPrint` / `voiceprintThreshold` | 文字声纹（见下） |

## 回声保护与插话

- 用户开口时立即打断朗读（`interrupt()`）并中止当前模型回合，回答完不会立刻退出，可以接着聊。
- `echoGuard`：朗读期间把与助手刚才朗读内容高度相似的识别结果当作回声丢弃，避免“把助手自己的声音当指令”。

## 声纹（文字版，最小可用）

> 真实的**声学**声纹（说话人验证）需要录音、声学模型和声纹 embedding，当前运行时没有这类模型。
> 这里实现的是「**文字声纹**」：对识别出来的文字做字符 trigram 指纹，统计口头词与句式习惯，
> 用余弦相似度判断是不是同一个人/同类说话方式。

- 接口：`GET /api/voice/voiceprint`、`POST /api/voice/voiceprint/enroll`（录入一句话）、
  `POST /api/voice/voiceprint/verify`（校验一句）、`POST /api/voice/voiceprint/disable`。
- 开启后（`voiceprintEnabled`），`voice.handleText` 会先算相似度；低于 `voiceprintThreshold`（默认 0.6）
  的句子被忽略，并抛出 `voice.voiceprint` 事件，用于减少误唤醒。
- **它不是安全边界**：不用于批准敏感操作；真正的身份验证仍然依赖审批与设备密钥。
- 设置页 → 语音 →「声纹（文字版）」可以录入、关闭、校验相似度。

## 接口

| 接口 | 用途 |
|---|---|
| `GET /api/voice/status` | 当前状态与能力矩阵 |
| `PUT /api/voice/config` | 保存配置（开启/关闭会重启引擎） |
| `GET /api/voice/devices` | 录音设备列表 |
| `POST /api/voice/arm` / `/api/voice/ptt` | 按住说话 |
| `POST /api/voice/interrupt` | 打断朗读 |
| `POST /api/voice/tts` | Edge 神经语音合成（返回 MP3） |
| `GET /api/voice/engines` / `POST /api/voice/test` | 本机识别器检测与试跑 |

## 相关文档

- [assistant.md](assistant.md) §5 语音链路与取舍
- [security.md](security.md) §6 语音与麦克风
- [mobile.md](mobile.md) Android 端语音
