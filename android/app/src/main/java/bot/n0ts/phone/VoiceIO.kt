package bot.n0ts.phone

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import java.util.Locale

/**
 * 手机语音：按住说话（流式识别）+ 朗读回复。
 *
 * 识别用系统 SpeechRecognizer（不依赖网络服务也能用离线包），TTS 用系统引擎。
 * 只做「听写」和「朗读」，对话仍然走同一个 ChatService。
 */
class VoiceIO(private val context: Context) : RecognitionListener {

    var onPartial: ((String) -> Unit)? = null
    var onFinal: ((String) -> Unit)? = null
    var onError: ((String) -> Unit)? = null
    var onState: ((String) -> Unit)? = null

    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    init {
        tts = TextToSpeech(context.applicationContext) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) {
                runCatching { tts?.language = Locale.CHINA }
            }
        }
    }

    fun available(): Boolean = SpeechRecognizer.isRecognitionAvailable(context)

    fun ttsAvailable(): Boolean = ttsReady

    fun start() {
        if (!available()) {
            onError?.invoke("这台手机没有可用的语音识别")
            return
        }
        recognizer?.destroy()
        recognizer = SpeechRecognizer.createSpeechRecognizer(context).apply {
            setRecognitionListener(this@VoiceIO)
        }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        onState?.invoke("正在听…")
        runCatching { recognizer?.startListening(intent) }
            .onFailure { onError?.invoke("启动语音识别失败：${it.message}") }
    }

    fun stop() {
        runCatching { recognizer?.stopListening() }
        onState?.invoke("识别中…")
    }

    fun speak(text: String): Boolean {
        val value = text.trim().take(600)
        if (!ttsReady || value.isEmpty()) return false
        return runCatching {
            tts?.speak(value, TextToSpeech.QUEUE_FLUSH, Bundle(), "n0ts-voice")
        }.isSuccess
    }

    fun stopSpeaking() {
        runCatching { tts?.stop() }
    }

    fun destroy() {
        runCatching { recognizer?.destroy() }
        recognizer = null
        runCatching { tts?.stop() }
        runCatching { tts?.shutdown() }
        tts = null
        ttsReady = false
    }

    private fun results(bundle: Bundle?, key: String): String? =
        bundle?.getStringArrayList(key)?.firstOrNull()?.trim()?.takeIf { it.isNotEmpty() }

    override fun onPartialResults(partialResults: Bundle?) {
        results(partialResults, SpeechRecognizer.RESULTS_RECOGNITION)?.let { onPartial?.invoke(it) }
    }

    override fun onResults(results: Bundle?) {
        val text = results(results, SpeechRecognizer.RESULTS_RECOGNITION)
        if (text != null) onFinal?.invoke(text) else onError?.invoke("没听清，再说一次")
    }

    override fun onError(error: Int) {
        onError?.invoke(when (error) {
            SpeechRecognizer.ERROR_NO_MATCH -> "没听清，再说一次"
            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "没听到声音"
            SpeechRecognizer.ERROR_AUDIO -> "录音失败，检查麦克风权限"
            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "没有麦克风权限"
            SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "语音识别网络错误"
            else -> "语音识别失败（$error）"
        })
    }

    override fun onReadyForSpeech(params: Bundle?) {}
    override fun onBeginningOfSpeech() {}
    override fun onRmsChanged(rmsdB: Float) {}
    override fun onBufferReceived(buffer: ByteArray?) {}
    override fun onEndOfSpeech() { onState?.invoke("识别中…") }
    override fun onEvent(eventType: Int, params: Bundle?) {}
}
