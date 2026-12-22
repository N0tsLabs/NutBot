# 本地唤醒词模型

- 模型：`sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01`
- 来源（官方 Release）：<https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01.tar.bz2>
- 上游说明：wenetspeech L 约 10000 小时数据训练的 3.3M 拼音关键词模型，Apache License 2.0；支持自定义唤醒词。
- 压缩包 SHA-256：`b2f7c89690dc8ce4c6ed6afeab7cd800c36ad1421fb6b6302b4a4b194cf7f35f`

这份目录只保留了运行时用到的 epoch-99 int8 encoder / decoder / joiner 和词表，共约 5 MB；
上游包里的其它训练轮次、fp32 文件与测试音频没有打包。

运行时由 `src/voice/kws-keywords.mjs` 把设置里的中文唤醒词编码为模型词表中的拼音 token
（例如 `小坚果` → `x iǎo j iān g uǒ @小坚果`），不需要联网下载词表或上传语音。
