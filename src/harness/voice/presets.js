/**
 * 已知的离线识别器清单。
 *
 * 目的不是「替你装」，而是让 macOS/Linux 用户知道：装好其中任何一个，
 * 把命令填进设置页就能用语音。检测只做 `which/where`，不猜路径、不伪造结果。
 */
import { hasCommand } from './engines.js';

export const KNOWN_RECOGNIZERS = [
  {
    id: 'whisper-stream',
    name: 'whisper.cpp（whisper-stream）',
    format: 'lines',
    template: 'whisper-stream -m <模型路径> --step 0 -vth 0.6',
    note: '流式识别，输出纯文本行；把模型路径替换成你下载的 ggml 模型',
  },
  {
    id: 'whisper-cli',
    name: 'whisper.cpp（whisper-cli）',
    format: 'lines',
    template: 'whisper-cli -m <模型路径> -f <音频文件>',
    note: '一次处理一个音频文件，适合「录音后识别」而不是常驻监听',
  },
  {
    id: 'sherpa-onnx',
    name: 'sherpa-onnx',
    format: 'lines',
    template: 'sherpa-onnx -m <模型目录>',
    note: '离线流式识别；参数按你下载的模型调整',
  },
  {
    id: 'vosk-transcriber',
    name: 'Vosk（vosk-transcriber）',
    format: 'lines',
    template: 'vosk-transcriber -m <模型目录> -i <音频文件>',
    note: '离线识别，偏文件式；流式需要自己接 Vosk 的麦克风 demo',
  },
  {
    id: 'whisper',
    name: 'OpenAI whisper（Python 版）',
    format: 'lines',
    template: 'whisper <音频文件> --model small --output_format txt',
    note: '文件式识别，需要 Python 环境',
  },
];

/**
 * @param {(name: string, platform?: string) => boolean} [probe]
 * @param {string} [platform]
 */
export function detectRecognizers(probe = hasCommand, platform = process.platform) {
  return KNOWN_RECOGNIZERS.map((item) => ({
    ...item,
    found: Boolean(probe(item.id, platform)),
  }));
}
