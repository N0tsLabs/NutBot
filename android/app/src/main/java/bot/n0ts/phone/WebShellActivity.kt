package bot.n0ts.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.json.JSONObject

/**
 * 手机端主界面：直接加载 Harness 自带的 Web UI。
 *
 * 这样桌面和手机是同一套页面、同一套设计（侧栏、设置、卡片、开关），
 * 不再维护一份功能更少的原生 UI。Android 独有的能力（无障碍、通知、
 * 悬浮窗、语音唤醒）通过 [NativeBridge] 暴露给网页。
 */
class WebShellActivity : AppCompatActivity() {

    companion object {
        const val WEBVIEW_ID = 1001
        const val LOADING_ID = 1002
    }

    private lateinit var webView: WebView
    private var pendingRoute: String? = null
    private var pendingSession: String = ""
    private lateinit var loading: FrameLayout
    private lateinit var loadingHint: TextView
    private var voiceIO: VoiceIO? = null
    private var voiceBusy = false
    private var pendingVoiceStart = false
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    private val filePicker = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        val callback = fileCallback
        fileCallback = null
        callback?.onReceiveValue(if (uri == null) null else arrayOf(uri))
    }

    /** Android 独有能力：导入自签/公司 CA。网页设置只负责触发，文件选择留在原生。 */
    private val importCaLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@registerForActivityResult
        try {
            val pem = contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (!pem.contains("BEGIN CERTIFICATE")) {
                toast("这不是有效的 PEM 证书")
                return@registerForActivityResult
            }
            NodeRuntime.setCustomCa(this, pem)
            toast("已导入 CA，正在重启内核…")
            restartHarnessAndReload()
        } catch (err: Exception) {
            toast("导入失败：${err.message}")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if ((applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        android.util.Log.i("NutBotWeb", "WebShell onCreate")
        consumeRoute(intent)
        voiceIO = VoiceIO(this)
        val root = FrameLayout(this)
        webView = WebView(this)
        webView.id = WEBVIEW_ID
        webView.contentDescription = "NutBot 网页界面"
        root.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        loading = FrameLayout(this).apply {
            id = LOADING_ID
            setBackgroundColor(0xFF131511.toInt())
        }
        val spinner = ProgressBar(this).apply {
            indeterminateTintList = android.content.res.ColorStateList.valueOf(0xFFD9855C.toInt())
        }
        loading.addView(spinner, FrameLayout.LayoutParams(72, 72, android.view.Gravity.CENTER))
        loadingHint = TextView(this).apply {
            text = "正在启动本地内核…"
            setTextColor(0xFFA7ABA1.toInt())
            textSize = 13f
        }
        loading.addView(loadingHint, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            android.view.Gravity.CENTER,
        ).apply { topMargin = 120 })
        root.addView(loading, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        configureWebView()
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 23)
        }
        bootLocalHarness()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        consumeRoute(intent)
        applyPendingRoute()
    }

    /** 通知点进来时带上路由：审批收件箱，或某个会话。 */
    private fun consumeRoute(intent: Intent?) {
        val route = intent?.getStringExtra("nutbot_route") ?: return
        pendingRoute = route
        pendingSession = intent.getStringExtra("nutbot_session") ?: ""
        intent.removeExtra("nutbot_route")
        intent.removeExtra("nutbot_session")
    }

    private fun applyPendingRoute() {
        val route = pendingRoute ?: return
        if (!::webView.isInitialized) return
        pendingRoute = null
        webView.postDelayed({
            val script = when (route) {
                "approvals" -> "window.NutBotOpenApprovals && window.NutBotOpenApprovals()"
                "session" -> "window.NutBotOpenSession && window.NutBotOpenSession(${JSONObject.quote(pendingSession.ifEmpty { "main" })})"
                else -> ""
            }
            if (script.isNotEmpty()) webView.evaluateJavascript(script, null)
        }, 1200)
    }

    private fun bootLocalHarness() {
        Thread {
            android.util.Log.i("NutBotWeb", "boot: running=${NodeRuntime.running}")
            if (!NodeRuntime.running) NodeRuntime.startHarness(this)
            var ready = false
            for (attempt in 0 until 120) {
                if (LocalHarness.get("/api/health").contains("\"ok\":true")) {
                    ready = true
                    break
                }
                try {
                    Thread.sleep(500)
                } catch (err: InterruptedException) {
                    return@Thread
                }
            }
            val token = LocalHarness.ensureToken(this)
            android.util.Log.i("NutBotWeb", "boot: ready=$ready token=${token.isNotEmpty()}")
            runOnUiThread {
                if (!ready) {
                    loadingHint.text = "本地内核没有启动。点这里重试，或打开系统设置检查。"
                    loadingHint.setOnClickListener { recreate() }
                    return@runOnUiThread
                }
                if (token.isNotEmpty()) {
                    // 已初始化：先把手机自己配回本地内核，再启动连接服务。
                    Thread {
                        LocalHarness.selfPair(this)
                        runOnUiThread { PhoneConnectionService.start(this) }
                    }.start()
                }
                // 没 token 也直接进 Web UI：首次创建/加入集群由网页向导完成。
                val url = if (token.isNotEmpty()) {
                    "http://127.0.0.1:17890/#t=${Uri.encode(token)}"
                } else {
                    "http://127.0.0.1:17890/"
                }
                android.util.Log.i("NutBotWeb", "loading $url")
                webView.loadUrl(url)
            }
        }.start()
    }

    /** 重新加载网页主界面：仅换掉 WebView，不重建 Activity。 */
    private fun reloadMain() {
        val token = LocalHarness.ensureToken(this)
        loadingHint.text = "正在重新连接本地内核…"
        loading.visibility = View.VISIBLE
        webView.loadUrl(if (token.isNotEmpty()) {
            "http://127.0.0.1:17890/#t=${Uri.encode(token)}"
        } else {
            "http://127.0.0.1:17890/"
        })
    }

    private fun restartHarnessAndReload() {
        NodeRuntime.stop()
        Thread {
            NodeRuntime.startHarness(this)
            var ready = false
            for (attempt in 0 until 40) {
                if (LocalHarness.get("/api/health").contains("\"ok\":true")) {
                    ready = true
                    break
                }
                try {
                    Thread.sleep(250)
                } catch (err: InterruptedException) {
                    return@Thread
                }
            }
            runOnUiThread {
                if (!ready) {
                    loadingHint.text = "本地内核没有启动。点这里重试，或打开系统设置检查。"
                    loadingHint.setOnClickListener { recreate() }
                    loading.visibility = View.VISIBLE
                    return@runOnUiThread
                }
                reloadMain()
            }
        }.start()
    }

    private fun copyText(text: String) {
        val clipboard = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
        clipboard.setPrimaryClip(android.content.ClipData.newPlainText("NutBot", text))
        toast("已复制")
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.setBackgroundColor(0xFF131511.toInt())
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            // 页面来自本机内核，不需要读 file://；关掉可以降低 JS 注入后的文件读取面。
            allowFileAccess = false
            allowContentAccess = false
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        webView.addJavascriptInterface(NativeBridge(), "NutBotNative")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val host = request.url.host ?: ""
                if (host == "127.0.0.1" || host == "localhost") return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                loading.visibility = View.GONE
                applyPendingRoute()
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                // 只信任本机内核页面，绝不把摄像头/麦克风权限授予任意第三方页面。
                val host = request.origin?.host ?: ""
                if (host != "127.0.0.1" && host != "localhost") {
                    request.deny()
                    return
                }
                runOnUiThread { request.grant(request.resources) }
            }

            override fun onShowFileChooser(
                webView: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams,
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return runCatching {
                    filePicker.launch("*/*")
                    true
                }.getOrDefault(false)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        AppState.foreground = true
        val wake = getSharedPreferences("nutbot", MODE_PRIVATE).getBoolean("wakeWord", false)
        if (wake && ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            voiceIO?.startWake {
                runOnUiThread {
                    if (!voiceBusy) {
                        toast("我在，请说")
                        startVoice()
                    }
                }
            }
        }
    }

    override fun onPause() {
        super.onPause()
        AppState.foreground = false
        voiceIO?.stopWake()
    }

    override fun onDestroy() {
        voiceIO?.destroy()
        voiceIO = null
        runCatching { webView.destroy() }
        super.onDestroy()
    }

    private fun startVoice() {
        if (voiceIO?.available() != true) {
            toast("这台手机没有可用的语音识别")
            return
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingVoiceStart = true
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 21)
            return
        }
        voiceBusy = true
        voiceIO?.onFinal = { text ->
            voiceBusy = false
            if (text.isNotBlank()) sendVoiceText(text)
        }
        voiceIO?.onError = { message ->
            voiceBusy = false
            toast(message)
        }
        voiceIO?.onState = { state -> if (state.isNotEmpty()) toast(state) }
        voiceIO?.start()
    }

    private fun stopVoice() {
        voiceIO?.stop()
    }

    private fun sendVoiceText(text: String) {
        val quoted = JSONObject.quote(text)
        webView.post {
            webView.evaluateJavascript("window.NutBotVoice && window.NutBotVoice($quoted)", null)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 21 && pendingVoiceStart) {
            pendingVoiceStart = false
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) startVoice() else toast("没有麦克风权限")
        }
        if (requestCode == 22) {
            toast(if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) "相机已授权" else "没有相机权限")
        }
    }

    private fun toast(message: String) {
        runOnUiThread { android.widget.Toast.makeText(this, message, android.widget.Toast.LENGTH_SHORT).show() }
    }

    override fun onBackPressed() {
        if (!::webView.isInitialized) {
            super.onBackPressed()
            return
        }
        // 先让网页关掉弹窗 / 侧栏，再走 WebView 路由历史；否则按返回键会把
        // 打开着的抽屉和弹窗直接带走，看起来像“点返回就退出页面”。
        webView.evaluateJavascript("window.NutBotHandleBack ? window.NutBotHandleBack() : false") { result ->
            if (result == "true") return@evaluateJavascript
            if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
        }
    }

    /** 网页通过 window.NutBotNative 调用的 Android 能力。 */
    inner class NativeBridge {
        @JavascriptInterface
        fun permissions(): String {
            val notifications = (getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager).areNotificationsEnabled()
            val battery = (getSystemService(POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(packageName)
            return JSONObject()
                .put("accessibility", accessibilityEnabled())
                .put("notifications", notifications)
                .put("battery", battery)
                .put("camera", ContextCompat.checkSelfPermission(this@WebShellActivity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
                .put("overlay", Settings.canDrawOverlays(this@WebShellActivity))
                .put("voice", voiceIO?.available() == true)
                .toString()
        }

        @JavascriptInterface
        fun accessibilityEnabled(): Boolean {
            if (PhoneAccessibilityService.instance != null) return true
            val raw = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
            return raw.split(':').any { it.startsWith("$packageName/") }
        }

        @JavascriptInterface
        fun openSettings() {
            webView.post {
                webView.evaluateJavascript("window.NutBotOpenSettings && window.NutBotOpenSettings()", null)
            }
        }

        /** 网页完成创建/加入向导后通知原生：可以启动手机连接服务了。 */
        @JavascriptInterface
        fun onReady() {
            Thread {
                LocalHarness.selfPair(this@WebShellActivity)
                runOnUiThread { PhoneConnectionService.start(this@WebShellActivity) }
            }.start()
        }

        @JavascriptInterface
        fun openSystem(kind: String) {
            val intent = when (kind) {
                "accessibility" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                "notification" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                "battery" -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))
                "overlay" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
                "camera" -> Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
                else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
            }
            runCatching { startActivity(intent) }
        }

        @JavascriptInterface
        fun startVoice() = this@WebShellActivity.startVoice()

        @JavascriptInterface
        fun stopVoice() = this@WebShellActivity.stopVoice()

        @JavascriptInterface
        fun notifyApproval(tool: String, detail: String) {
            runCatching {
                android.util.Log.i("NutBotWeb", "notifyApproval $tool")
                val manager = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    manager.createNotificationChannel(
                        android.app.NotificationChannel(
                            "nutbot-approval",
                            "工具审批",
                            android.app.NotificationManager.IMPORTANCE_HIGH,
                        ),
                    )
                }
                val intent = Intent(this@WebShellActivity, WebShellActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra("nutbot_route", "approvals")
                }
                val pending = android.app.PendingIntent.getActivity(
                    this@WebShellActivity,
                    42,
                    intent,
                    android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
                )
                val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    android.app.Notification.Builder(this@WebShellActivity, "nutbot-approval")
                } else {
                    android.app.Notification.Builder(this@WebShellActivity)
                }
                manager.notify(
                    42,
                    builder
                        .setContentTitle("需要批准：${tool.ifBlank { "工具调用" }}")
                        .setContentText(detail.take(80))
                        .setSmallIcon(android.R.drawable.stat_notify_sync)
                        .setPriority(android.app.Notification.PRIORITY_HIGH)
                        .setContentIntent(pending)
                        .setAutoCancel(true)
                        .build(),
                )
                android.util.Log.i("NutBotWeb", "notifyApproval sent")
            }.onFailure { android.util.Log.e("NutBotWeb", "notifyApproval failed", it) }
        }

        @JavascriptInterface
        fun cancelApproval() {
            runCatching {
                (getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager).cancel(42)
            }
        }

        @JavascriptInterface
        fun toast(message: String) = this@WebShellActivity.toast(message)

        @JavascriptInterface
        fun copyText(text: String) = this@WebShellActivity.copyText(text)

        @JavascriptInterface
        fun importCa() = runOnUiThread {
            importCaLauncher.launch(arrayOf("application/x-pem-file", "text/plain", "*/*"))
        }

        @JavascriptInterface
        fun restartKernel() = runOnUiThread { restartHarnessAndReload() }

        @JavascriptInterface
        fun startPhoneService() = runOnUiThread {
            PhoneConnectionService.start(this@WebShellActivity)
            toast("已尝试启动手机连接服务")
        }

        @JavascriptInterface
        fun requestCamera() = runOnUiThread {
            requestPermissions(arrayOf(Manifest.permission.CAMERA), 22)
        }

        @JavascriptInterface
        fun healAccessibility(): Boolean = AccessibilityHealer.ensure(this@WebShellActivity)

        @JavascriptInterface
        fun accessibilityHealCommand(): String = "adb shell pm grant $packageName android.permission.WRITE_SECURE_SETTINGS"
    }
}
