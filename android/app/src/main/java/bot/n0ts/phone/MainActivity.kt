package bot.n0ts.phone

import android.Manifest
import android.app.NotificationManager
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONArray
import org.json.JSONObject

/**
 * 手机端主界面：底部三个页签（聊天 / 设备 / 设置）。
 * 设计 token 与桌面一致；设置页展示真实权限状态和诊断信息。
 */
class MainActivity : AppCompatActivity() {

    private var server = ""
    private var phoneId = ""
    private var token = ""

    private var adapter: MessageAdapter? = null
    private var recycler: RecyclerView? = null
    private var typingBar: View? = null
    private var overview: JSONObject? = null
    private var approvalPolling: java.util.concurrent.atomic.AtomicBoolean? = null
    private var approvalDialogOpen = false
    private var currentPage = "chat"
    private var messagePolling: java.util.concurrent.atomic.AtomicBoolean? = null
    private var currentSid = "main"
    private var currentTitle = "主会话"
    private lateinit var drawer: androidx.drawerlayout.widget.DrawerLayout

    private var serverInput: EditText? = null
    private var codeInput: EditText? = null
    private var statusText: TextView? = null

    private val scanLauncher = registerForActivityResult(ScanContract()) { result ->
        val contents = result.contents ?: return@registerForActivityResult
        handleDeepLink(Uri.parse(contents))
    }

    /** 语音输入：走系统识别，识别完填进输入框，不自动发送。 */
    private val pickImageLauncher = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) sendPickedImage(uri)
    }

    private var pendingCameraUri: android.net.Uri? = null
    private val cameraLauncher = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.TakePicture()) { ok ->
        val uri = pendingCameraUri
        if (ok && uri != null) sendPickedImage(uri)
    }

    private val speechLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode != RESULT_OK) return@registerForActivityResult
        val spoken = result.data?.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        if (!spoken.isNullOrBlank()) chatInputView?.setText(spoken)
    }

    /** 导入公司/自签根证书，替代「信任所有证书」这种全局关校验的做法。 */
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
            NodeRuntime.stop()
            Thread { NodeRuntime.startHarness(this) }.start()
            showSettings()
        } catch (err: Exception) {
            toast("导入失败：${err.message}")
        }
    }
    private var chatInputView: EditText? = null
    private var voiceIO: VoiceIO? = null
    private var voiceReplyPending = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        voiceIO = VoiceIO(this)
        SecurePrefs.migrate(this)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        loadSession()
        if (token.isNotEmpty()) {
            PhoneConnectionService.start(this)
            showShell()
        } else {
            showConnect()
        }
        intent?.data?.let { handleDeepLink(it) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        intent?.data?.let { handleDeepLink(it) }
    }

    private fun deviceKey(): String =
        Settings.Secure.getString(contentResolver, Settings.Secure.ANDROID_ID) ?: "${Build.MANUFACTURER}-${Build.MODEL}"

    private fun loadSession() {
        server = SecurePrefs.get(this, "server")
        phoneId = SecurePrefs.get(this, "phoneId")
        token = SecurePrefs.get(this, "token")
    }

    /* ------------------------------ 连接页 ------------------------------ */

    private fun showConnect() {
        setContentView(R.layout.activity_connect)
        applyInsets(findViewById<View>(R.id.status).rootView)
        serverInput = findViewById(R.id.server)
        codeInput = findViewById(R.id.code)
        statusText = findViewById(R.id.status)
        if (server.isNotEmpty()) serverInput?.setText(server)
        findViewById<View>(R.id.btn_scan).setOnClickListener { startScan() }
        findViewById<View>(R.id.btn_paste).setOnClickListener { pasteLink() }
        findViewById<View>(R.id.btn_connect).setOnClickListener { pair() }
        findViewById<View>(R.id.btn_local).setOnClickListener { startLocalMode() }
    }

    /** 首次使用本机模式：启动内嵌内核 → 没模型就配置 → 自配对 → 进聊天。 */
    private fun startLocalMode() {
        getSharedPreferences("nutbot", MODE_PRIVATE).edit().putBoolean("useLocal", true).apply()
        toast("正在启动本机内核…")
        Thread {
            val ok = NodeRuntime.startHarness(this)
            if (ok) {
                var tries = 0
                while (tries < 20 && !NodeRuntime.health().contains("\"ok\":true")) {
                    Thread.sleep(300)
                    tries += 1
                }
            }
            val health = NodeRuntime.health()
            runOnUiThread {
                if (!ok) {
                    toast("本机内核启动失败，检查日志")
                } else if (health.contains("\"initialized\":true")) {
                    completeLocalSetup()
                } else {
                    promptLocalModel(health)
                }
            }
        }.start()
    }

    /** 本机 Harness 已初始化：自配对拿手机 token，然后进聊天。 */
    private fun completeLocalSetup() {
        Thread {
            val paired = LocalHarness.selfPair(this)
            runOnUiThread {
                if (!paired) {
                    toast("本机配对失败，检查内核是否在运行")
                    return@runOnUiThread
                }
                loadSession()
                PhoneConnectionService.start(this)
                showShell()
                toast("本机模式已就绪")
            }
        }.start()
    }

    private fun pasteLink() {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val raw = clipboard.primaryClip?.getItemAt(0)?.text?.toString()?.trim().orEmpty()
        if (raw.isEmpty()) return toast("剪贴板是空的")
        handleDeepLink(Uri.parse(raw))
    }

    private fun startScan() {
        scanLauncher.launch(
            ScanOptions()
                .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                .setPrompt("对准电脑上的配对二维码")
                .setBeepEnabled(false)
                .setOrientationLocked(true)
                .setCaptureActivity(ScanActivity::class.java)
        )
    }

    private fun pair() {
        val typedServer = serverInput?.text?.toString()?.trim()?.trimEnd('/').orEmpty()
        val code = codeInput?.text?.toString()?.trim().orEmpty()
        if (typedServer.isEmpty() || code.length != 6) return toast("地址和 6 位配对码都要填")
        pairWith(typedServer, code)
    }

    private fun pairWith(typedServer: String, code: String) {
        statusText?.text = "正在连接…"
        Thread {
            var used = typedServer
            var result = PhoneApi.pair(used, code, "${Build.MANUFACTURER} ${Build.MODEL}", Build.MODEL, deviceKey())
            if (!result.optBoolean("ok") && !typedServer.contains("127.0.0.1") && !typedServer.contains("localhost")) {
                val local = PhoneApi.pair("http://127.0.0.1:17890", code, "${Build.MANUFACTURER} ${Build.MODEL}", Build.MODEL, deviceKey())
                if (local.optBoolean("ok")) {
                    used = "http://127.0.0.1:17890"
                    result = local
                }
            }
            val ok = result.optBoolean("ok")
            runOnUiThread {
                if (ok) {
                    SecurePrefs.put(this, "server", used)
                    SecurePrefs.put(this, "phoneId", result.optString("phoneId"))
                    SecurePrefs.put(this, "token", result.optString("token"))
                    loadSession()
                    PhoneConnectionService.start(this)
                    showShell()
                } else {
                    statusText?.text = "连接失败：${result.optJSONObject("error")?.optString("message") ?: result.optString("error")}"
                }
            }
        }.start()
    }

    private fun handleDeepLink(uri: Uri) {
        var linkServer = uri.getQueryParameter("server")
        var code = uri.getQueryParameter("code")
        if (linkServer == null && uri.fragment?.startsWith("pair=") == true) {
            code = uri.fragment?.removePrefix("pair=")
            linkServer = "${uri.scheme}://${uri.authority}"
        }
        if (code.isNullOrEmpty()) return
        if (!linkServer.isNullOrEmpty()) server = linkServer.trimEnd('/')
        serverInput?.setText(server)
        codeInput?.setText(code)
        if (server.isNotEmpty()) pairWith(server, code)
    }

    /* ------------------------------ 主界面 ------------------------------ */

    private fun showShell() {
        setContentView(R.layout.activity_main)
        applyInsets(findViewById(R.id.content))
        drawer = findViewById(R.id.drawer)
        val navView = findViewById<com.google.android.material.navigation.NavigationView>(R.id.nav_view)
        val header = layoutInflater.inflate(R.layout.view_drawer_header, navView, false)
        navView.addHeaderView(header)
        header.findViewById<android.widget.TextView>(R.id.drawer_device).text = server.ifEmpty { "未连接" }
        navView.setNavigationItemSelectedListener { item ->
            when (item.itemId) {
                R.id.tab_chat -> showPage("chat")
                R.id.tab_devices -> showPage("devices")
                R.id.tab_tasks -> showPage("tasks")
                R.id.tab_settings -> showPage("settings")
            }
            drawer.closeDrawers()
            true
        }
        showPage("chat")
        // 上次选了「本机」：后台把本地内核拉起来
        if (getSharedPreferences("nutbot", MODE_PRIVATE).getBoolean("useLocal", false) && !NodeRuntime.running) {
            Thread { NodeRuntime.startHarness(this) }.start()
        }
        refreshOverview()
    }

    private fun showPage(page: String) {
        currentPage = page
        if (page != "chat") stopWakeLoop()
        findViewById<com.google.android.material.navigation.NavigationView>(R.id.nav_view)?.setCheckedItem(
            when (page) {
                "devices" -> R.id.tab_devices
                "tasks" -> R.id.tab_tasks
                "settings" -> R.id.tab_settings
                else -> R.id.tab_chat
            }
        )
        when (page) {
            "devices" -> showDevices()
            "tasks" -> showTasks()
            "settings" -> showSettings()
            else -> showChat()
        }
    }

    override fun onBackPressed() {
        if (::drawer.isInitialized && drawer.isDrawerOpen(androidx.core.view.GravityCompat.START)) {
            drawer.closeDrawers()
            return
        }
        if (currentPage != "chat") {
            showPage("chat")
            return
        }
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }

    /** 从「显示在其他应用上层」返回：复查结果，授权成功就当场弹一次悬浮条。 */
    private fun finishOverlayRequestIfNeeded() {
        val prefs = getSharedPreferences("nutbot", MODE_PRIVATE)
        if (!prefs.getBoolean("overlayPending", false)) return
        prefs.edit().putBoolean("overlayPending", false).apply()
        if (AgentOverlay.canDraw(this)) {
            AgentOverlay.show(this, "悬浮提示已开启 · AI 操作时会亮起", sticky = true)
            AgentOverlay.hideSoon(4200)
            toast("悬浮提示已开启")
        } else {
            toast("还没授权成功，悬浮提示暂时不会显示")
        }
    }

    /** 从系统设置/别的 App 回来时重画当前页，权限状态才是最新的。 */
    override fun onResume() {
        super.onResume()
        AppState.foreground = true
        finishOverlayRequestIfNeeded()
        if (token.isNotEmpty()) flushOutbox()
        if (token.isEmpty() || !::drawer.isInitialized) return
        when (currentPage) {
            "settings" -> showSettings()
            "devices" -> showDevices()
            else -> {
                val chatView = findViewById<View>(R.id.chat_page)
                chatView?.findViewById<View>(R.id.permission_banner)?.visibility =
                    if (accessibilityEnabled()) View.GONE else View.VISIBLE
                startWakeLoop()
            }
        }
    }

    override fun onPause() {
        super.onPause()
        AppState.foreground = false
        stopWakeLoop()
    }

    override fun onDestroy() {
        voiceIO?.destroy()
        voiceIO = null
        super.onDestroy()
    }

    private fun container(): FrameLayout = findViewById(R.id.content)

    private fun inflate(layout: Int): View =
        LayoutInflater.from(this).inflate(layout, container(), false)

    /* ------------------------------ 聊天 ------------------------------ */

    private fun showChat() {
        val view = inflate(R.layout.view_chat)
        container().removeAllViews()
        container().addView(view)

        adapter = MessageAdapter()
        recycler = view.findViewById<RecyclerView>(R.id.messages).apply {
            layoutManager = LinearLayoutManager(this@MainActivity)
            adapter = this@MainActivity.adapter
            itemAnimator = androidx.recyclerview.widget.DefaultItemAnimator().apply {
                addDuration = 180
                changeDuration = 140
            }
        }
        typingBar = view.findViewById(R.id.typing_bar)
        renderHistory()
        val input = view.findViewById<EditText>(R.id.input)
        chatInputView = input
        view.findViewById<ImageButton>(R.id.send).setOnClickListener { sendMessage(input) }
        view.findViewById<ImageButton>(R.id.mic).setOnTouchListener { _, event ->
            when (event.action) {
                android.view.MotionEvent.ACTION_DOWN -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 2)
                    } else {
                        beginPushToTalk()
                    }
                    true
                }
                android.view.MotionEvent.ACTION_UP, android.view.MotionEvent.ACTION_CANCEL -> {
                    voiceIO?.stop()
                    true
                }
                else -> false
            }
        }
        view.findViewById<ImageButton>(R.id.pick_image).setOnClickListener { chooseImageSource() }
        view.findViewById<ImageButton>(R.id.menu_button).setOnClickListener {
            drawer.openDrawer(androidx.core.view.GravityCompat.START)
        }
        renderSessionTabs()
        view.findViewById<TextView>(R.id.subtitle)?.text =
            if (readHarnessConfig()?.optString("mode").orEmpty() == "client") "执行在服务器上"
            else if (usingLocal()) "本机运行" else "执行在电脑上"
        val banner = view.findViewById<View>(R.id.permission_banner)
        banner.visibility = if (accessibilityEnabled()) View.GONE else View.VISIBLE
        banner.setOnClickListener { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        // 键盘弹出时把输入框顶上来：只给聊天页加 IME 底部留白，别动整个容器。
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(view) { v, insets ->
            val ime = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.ime()).bottom
            v.setPadding(v.paddingLeft, v.paddingTop, v.paddingRight, ime)
            insets
        }
        input.setOnFocusChangeListener { _, focused ->
            if (focused) recycler?.post { recycler?.smoothScrollToPosition((adapter?.itemCount ?: 1) - 1) }
        }
        startApprovalPolling()
        startMessagePolling()
        startAgentStatusLoop()
        startWakeLoop()
        flushOutbox()
    }

    /** 顶栏第二行：当前会话 + 点击切换。 */
    /** 顶部会话标签：和电脑端一样横向排列，点一下就切。 */
    private fun renderSessionTabs() {
        val box = findViewById<LinearLayout>(R.id.session_tabs) ?: return
        Thread {
            val data = PhoneApi.panel(server, phoneId, token, "sessions")
            runOnUiThread {
                box.removeAllViews()
                addSessionChip(box, "主会话", "main")
                val tasks = data.optJSONArray("tasks") ?: JSONArray()
                for (index in 0 until tasks.length()) {
                    val task = tasks.optJSONObject(index) ?: continue
                    addSessionChip(box, task.optString("title"), task.optString("id"))
                }
                addSessionChip(box, "＋", "__new__")
            }
        }.start()
    }

    private fun addSessionChip(box: LinearLayout, title: String, id: String) {
        val selected = id == currentSid
        val chip = TextView(this).apply {
            text = title
            textSize = 13f
            setPadding(dp(14), dp(8), dp(14), dp(8))
            setTextColor(if (selected) android.graphics.Color.WHITE else android.graphics.Color.parseColor("#a1a1a6"))
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(16).toFloat()
                setColor(if (selected) android.graphics.Color.parseColor("#2997ff") else android.graphics.Color.parseColor("#1d1d1f"))
            }
            setOnClickListener {
                when (id) {
                    "__new__" -> promptNewTask()
                    else -> switchSession(id, title)
                }
            }
            setOnLongClickListener { showSessionSheet(); true }
        }
        box.addView(chip, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { marginEnd = dp(8) })
    }

    /** 手机在 Wi-Fi 下的 IPv4，用于设置页展示局域网地址。 */
    private fun lanAddress(): String = try {
        val interfaces = java.net.NetworkInterface.getNetworkInterfaces()
        var found = "手机IP"
        while (interfaces.hasMoreElements()) {
            val addresses = interfaces.nextElement().inetAddresses
            while (addresses.hasMoreElements()) {
                val address = addresses.nextElement()
                if (!address.isLoopbackAddress && address is java.net.Inet4Address) {
                    found = address.hostAddress ?: found
                    break
                }
            }
            if (found != "手机IP") break
        }
        found
    } catch (err: Exception) {
        "手机IP"
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun switchSession(id: String, title: String) {
        if (id == currentSid) return
        currentSid = id
        currentTitle = title
        adapter?.submit(mutableListOf())
        renderSessionTabs()
        renderHistory()
    }

    /** 会话切换：主会话 + 所有任务 + 新建。 */
    private fun showSessionSheet() {
        Thread {
            val data = PhoneApi.panel(server, phoneId, token, "sessions")
            runOnUiThread {
                val labels = mutableListOf<String>()
                val ids = mutableListOf<String>()
                val main = data.optJSONObject("main")
                labels.add("主会话 · 当前")
                ids.add("main")
                val tasks = data.optJSONArray("tasks") ?: JSONArray()
                for (index in 0 until tasks.length()) {
                    val task = tasks.optJSONObject(index) ?: continue
                    val status = when (task.optString("status")) {
                        "running" -> "进行中"
                        "waiting" -> "等你决定"
                        "review" -> "待验收"
                        "done" -> "已完成"
                        "blocked" -> "卡住了"
                        "cancelled" -> "已取消"
                        else -> "空闲"
                    }
                    labels.add("${task.optString("title")} · $status")
                    ids.add(task.optString("id"))
                }
                labels.add("＋ 新建任务")
                ids.add("__new__")
                MaterialAlertDialogBuilder(this)
                    .setTitle("切换会话")
                    .setItems(labels.toTypedArray()) { _, which ->
                        val id = ids[which]
                        if (id == "__new__") {
                            promptNewTask()
                        } else {
                            currentSid = id
                            currentTitle = if (id == "main") "主会话" else labels[which].substringBefore(" ·")
                            adapter?.submit(mutableListOf())
                            renderSessionTabs()
                            renderHistory()
                        }
                    }
                    .show()
            }
        }.start()
    }

    private fun promptNewTask() {
        val input = EditText(this).apply { hint = "这个任务要做什么？" }
        MaterialAlertDialogBuilder(this)
            .setTitle("新建任务")
            .setView(input)
            .setPositiveButton("创建") { _, _ ->
                val title = input.text.toString().trim().ifEmpty { "新任务" }
                Thread {
                    val created = PhoneApi.panel(server, phoneId, token, "create-session", JSONObject().put("title", title).put("objective", title))
                    val session = created.optJSONObject("session")
                    runOnUiThread {
                        if (session != null) {
                            currentSid = session.optString("id")
                            currentTitle = session.optString("title")
                            adapter?.submit(mutableListOf())
                            renderSessionTabs()
                            renderHistory()
                            toast("任务已创建")
                        } else {
                            toast(created.optJSONObject("error")?.optString("message") ?: "创建失败")
                        }
                    }
                }.start()
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun wakeEnabled(): Boolean =
        getSharedPreferences("nutbot", MODE_PRIVATE).getBoolean("wakeWord", false)

    private fun startWakeLoop() {
        if (currentPage != "chat" || !wakeEnabled()) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return
        voiceIO?.startWake {
            runOnUiThread {
                toast("我在，请说")
                beginPushToTalk()
            }
        }
    }

    private fun stopWakeLoop() {
        voiceIO?.stopWake()
    }

    private fun resumeWakeIfEnabled() {
        if (wakeEnabled()) startWakeLoop()
    }

    /** 按住麦克风：流式显示识别文字，松手后自动发送；回复会被朗读。 */
    private fun beginPushToTalk() {
        stopWakeLoop()
        val input = chatInputView ?: return
        val voice = voiceIO ?: return
        voiceReplyPending = true
        voice.onPartial = { text ->
            input.setText(text)
            input.setSelection(text.length)
        }
        voice.onState = { state -> if (state.isNotEmpty()) toast(state) }
        voice.onError = { message ->
            voiceReplyPending = false
            toast(message)
            resumeWakeIfEnabled()
        }
        voice.onFinal = { text ->
            input.setText(text)
            if (text.isNotEmpty()) sendMessage(input)
            resumeWakeIfEnabled()
        }
        voice.start()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 2) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
                beginPushToTalk()
            } else {
                toast("没有麦克风权限，语音输入不可用")
            }
        }
        if (requestCode == 3) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
                startWakeLoop()
            } else {
                getSharedPreferences("nutbot", MODE_PRIVATE).edit().putBoolean("wakeWord", false).apply()
                toast("没有麦克风权限，语音唤醒不可用")
            }
        }
    }

    private fun startVoiceInput() {
        val intent = Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "zh-CN")
            putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "说话，我听着")
        }
        try {
            speechLauncher.launch(intent)
        } catch (err: Exception) {
            toast("这台手机没有可用的语音识别")
        }
    }

    /** 等电脑回复：轮询到出现新的助手消息为止。 */
    private fun pollUntilReply(timeoutMs: Long): Boolean {
        val started = System.currentTimeMillis()
        while (System.currentTimeMillis() - started < timeoutMs) {
            try {
                Thread.sleep(2000)
            } catch (err: InterruptedException) {
                return false
            }
            val list = fetchMessages()
            if (list.isNotEmpty() && !list.last().me && list.last().text.isNotEmpty()) {
                val shown = adapter?.lastId() ?: 0
                if (list.last().id != shown) {
                    runOnUiThread {
                        showTyping(false)
                        adapter?.submit(list)
                        recycler?.post { recycler?.scrollToPosition((adapter?.itemCount ?: 1) - 1) }
                        if (voiceReplyPending) {
                            voiceReplyPending = false
                            voiceIO?.speak(list.last().text)
                        }
                    }
                    return true
                }
            }
        }
        return false
    }

    /** 相册/相机选一张图，压缩后发到电脑上的同一个会话。 */
    /** 选图：相册或现拍。 */
    private fun chooseImageSource() {
        MaterialAlertDialogBuilder(this)
            .setTitle("发图片")
            .setItems(arrayOf("从相册选择", "拍一张")) { _, which ->
                if (which == 0) {
                    pickImageLauncher.launch("image/*")
                } else {
                    val dir = java.io.File(cacheDir, "shots").apply { mkdirs() }
                    val file = java.io.File(dir, "shot-${System.currentTimeMillis()}.jpg")
                    val uri = androidx.core.content.FileProvider.getUriForFile(this, "$packageName.files", file)
                    pendingCameraUri = uri
                    try {
                        cameraLauncher.launch(uri)
                    } catch (err: Exception) {
                        toast("这台手机没有可用的相机")
                    }
                }
            }
            .show()
    }

    private fun sendPickedImage(uri: android.net.Uri) {
        showTyping(true)
        Thread {
            val base64 = runCatching { readImageBase64(uri) }.getOrNull()
            if (base64.isNullOrEmpty()) {
                runOnUiThread {
                    showTyping(false)
                    toast("读不到这张图片")
                }
                return@Thread
            }
            val sent = PhoneApi.panel(
                server, phoneId, token, "send-image",
                JSONObject().put("base64", base64).put("sid", currentSid).put("caption", ""),
            )
            if (!sent.optBoolean("ok")) {
                AgentOverlay.hideSoon(0)
                val error = sent.optJSONObject("error")?.optString("message") ?: "图片没发出去"
                runOnUiThread {
                    showTyping(false)
                    toast(error)
                }
                return@Thread
            }
            pollUntilReply(180_000)
        }.start()
    }

    /** 读图并压到 1600px / JPEG 80，避免 base64 太大。 */
    private fun readImageBase64(uri: android.net.Uri): String? {
        val options = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        contentResolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it, null, options) }
        var sample = 1
        while (options.outWidth / sample > 1600 || options.outHeight / sample > 1600) sample *= 2
        val decodeOptions = android.graphics.BitmapFactory.Options().apply { inSampleSize = sample }
        val bitmap = contentResolver.openInputStream(uri)?.use {
            android.graphics.BitmapFactory.decodeStream(it, null, decodeOptions)
        } ?: return null
        val stream = java.io.ByteArrayOutputStream()
        bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 80, stream)
        bitmap.recycle()
        return android.util.Base64.encodeToString(stream.toByteArray(), android.util.Base64.NO_WRAP)
    }

    /** 连不上电脑时把消息存起来，恢复后补发。 */
    private fun enqueueOutbox(text: String) {
        val prefs = getSharedPreferences("nutbot", MODE_PRIVATE)
        val queue = runCatching { JSONArray(prefs.getString("outbox", "[]")) }.getOrDefault(JSONArray())
        queue.put(JSONObject().put("text", text).put("sid", currentSid).put("at", System.currentTimeMillis()))
        prefs.edit().putString("outbox", queue.toString()).apply()
    }

    /** 补发离线消息；成功一条就少一条。 */
    private fun flushOutbox() {
        val prefs = getSharedPreferences("nutbot", MODE_PRIVATE)
        val queue = runCatching { JSONArray(prefs.getString("outbox", "[]")) }.getOrDefault(JSONArray())
        if (queue.length() == 0) return
        Thread {
            val remaining = JSONArray()
            for (index in 0 until queue.length()) {
                val item = queue.optJSONObject(index) ?: continue
                val text = item.optString("text")
                if (text.isEmpty()) continue
                val sent = PhoneApi.panel(
                    server, phoneId, token, "send",
                    JSONObject().put("text", text).put("sid", item.optString("sid", "main")),
                )
                if (sent.optBoolean("ok")) {
                    runOnUiThread { saveMessage(text, true) }
                } else {
                    remaining.put(item)
                }
            }
            prefs.edit().putString("outbox", remaining.toString()).apply()
            if (remaining.length() < queue.length()) {
                runOnUiThread {
                    toast("离线消息已补发")
                    if (currentPage == "chat") renderHistory()
                }
            }
        }.start()
    }

    private fun sendMessage(input: EditText) {
        val content = input.text.toString().trim()
        if (content.isEmpty()) return
        if (content.startsWith("/")) {
            input.setText("")
            handleSlash(content)
            return
        }
        input.setText("")
        addMessage(content, me = true)
        saveMessage(content, true)
        showTyping(true)
        AgentOverlay.show(this, "正在思考…", sticky = true)
        val waiting = java.util.concurrent.atomic.AtomicBoolean(true)
        startApprovalWatcher(waiting)
        Thread {
            // 发到电脑上的同一个会话，回复和历史都由电脑维护
            val sent = if (usingLocal()) {
                runCatching {
                    JSONObject(
                        LocalHarness.postWithToken(
                            this, "/api/chat/messages",
                            JSONObject().put("text", content).put("sid", currentSid),
                        )
                    )
                }.getOrDefault(JSONObject().put("ok", false))
            } else {
                PhoneApi.panel(server, phoneId, token, "send", JSONObject().put("text", content).put("sid", currentSid))
            }
            if (!sent.optBoolean("ok")) {
                val error = sent.optJSONObject("error")?.optString("message") ?: "发送失败"
                waiting.set(false)
                AgentOverlay.hideSoon(0)
                // 连不上电脑时先存起来，回到前台或下次发送成功后再补发
                if (sent.optJSONObject("error") == null) {
                    enqueueOutbox(content)
                    runOnUiThread {
                        showTyping(false)
                        addMessage("没连上电脑，这条先存着，连上后自动发。", me = false)
                    }
                } else {
                    runOnUiThread {
                        showTyping(false)
                        addMessage(error, me = false)
                    }
                }
                return@Thread
            }
            val finished = pollUntilReply(180_000)
            waiting.set(false)
            AgentOverlay.hideSoon(0)
            if (!finished) {
                runOnUiThread {
                    showTyping(false)
                    addMessage("电脑那边还没回，可能卡住了。稍后可以下拉刷新或再问一次。", me = false)
                }
            }
        }.start()
    }

    /** 本地内核是否可用：可用就走手机自己，不用电脑。 */
    private fun usingLocal(): Boolean =
        getSharedPreferences("nutbot", MODE_PRIVATE).getBoolean("useLocal", false) && LocalHarness.ensureToken(this).isNotEmpty()

    /** 从当前后端拉主会话历史（本地内核或电脑，同一套解析）。 */
    private fun fetchMessages(): List<Message> {
        val raw = if (usingLocal()) {
            LocalHarness.getWithToken(this, "/api/chat/messages?limit=80&sid=${android.net.Uri.encode(currentSid)}")
        } else {
            PhoneApi.panel(server, phoneId, token, "messages", JSONObject().put("limit", 80).put("sid", currentSid)).toString()
        }
        val data = runCatching { JSONObject(raw) }.getOrDefault(JSONObject())
        val array = data.optJSONArray("messages") ?: return emptyList()
        val list = mutableListOf<Message>()
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            if (item.optString("kind") == "image") {
                val images = mutableListOf<String>()
                val imgs = item.optJSONArray("images") ?: org.json.JSONArray()
                for (i in 0 until imgs.length()) {
                    val entry = imgs.opt(i)
                    val sha = if (entry is String) entry else (entry as? JSONObject)?.optString("sha").orEmpty()
                    if (sha.isNotEmpty()) images.add(blobUrl(sha))
                }
                if (images.isNotEmpty()) {
                    list.add(Message(index + 1L, item.optString("text"), false, images = images))
                }
                continue
            }
            val role = item.optString("role")
            if (role != "user" && role != "assistant") continue
            val text = item.optString("text").trim()
            if (text.isEmpty()) continue
            list.add(Message(index + 1L, text, role == "user"))
        }
        return list
    }

    private fun blobUrl(sha: String): String =
        "$server/api/phone/blob?phoneId=${android.net.Uri.encode(phoneId)}&token=${android.net.Uri.encode(token)}&sha=$sha"

    private fun refreshHistoryFromServer() {
        Thread {
            val list = fetchMessages()
            if (list.isEmpty()) return@Thread
            runOnUiThread {
                adapter?.submit(list)
                saveServerCache(list)
                recycler?.post { recycler?.scrollToPosition((adapter?.itemCount ?: 1) - 1) }
            }
        }.start()
    }

    /** 等回复期间轮询：需要你批准的工具调用，直接在手机上弹卡片。 */
    private fun startApprovalWatcher(waiting: java.util.concurrent.atomic.AtomicBoolean) {
        Thread {
            var shown = false
            while (waiting.get()) {
                if (!shown && pollAndShowApproval()) shown = true
                try {
                    Thread.sleep(1200)
                } catch (err: InterruptedException) {
                    break
                }
            }
        }.start()
    }

    /** 聊天页常驻轮询：别人（比如电脑上的你）触发的审批，手机上也能处理。 */
    /** 顶部「AI 正在做什么」提示：直接读 AgentOverlay 的最近动作。 */
    private fun startAgentStatusLoop() {
        val handler = android.os.Handler(mainLooper)
        val tick = object : Runnable {
            override fun run() {
                val view = findViewById<TextView>(R.id.agent_status)
                if (view != null && currentPage == "chat") {
                    val text = AgentOverlay.lastText
                    val fresh = System.currentTimeMillis() - AgentOverlay.lastAt < 4000
                    if (fresh && text.isNotEmpty()) {
                        view.text = "AI 正在操作手机 · $text"
                        view.visibility = View.VISIBLE
                    } else {
                        view.visibility = View.GONE
                    }
                }
                handler.postDelayed(this, 800)
            }
        }
        handler.post(tick)
    }

    /** 聊天页常驻同步：电脑上产生的新消息，手机上 3 秒内出现。 */
    private fun startMessagePolling() {
        messagePolling?.set(false)
        val flag = java.util.concurrent.atomic.AtomicBoolean(true)
        messagePolling = flag
        Thread {
            while (flag.get()) {
                try {
                    Thread.sleep(3000)
                } catch (err: InterruptedException) {
                    break
                }
                if (!AppState.foreground || currentPage != "chat") continue
                val list = fetchMessages()
                if (list.isEmpty()) continue
                val signature = list.last().let { "${it.text}|${it.images.size}" }
                if (signature == adapter?.signature()) continue
                runOnUiThread {
                    val rv = recycler ?: return@runOnUiThread
                    val atBottom = !rv.canScrollVertically(1)
                    adapter?.submit(list)
                    if (atBottom) rv.post { rv.scrollToPosition((adapter?.itemCount ?: 1) - 1) }
                }
            }
        }.start()
    }

    private fun startApprovalPolling() {
        approvalPolling?.set(false)
        val flag = java.util.concurrent.atomic.AtomicBoolean(true)
        approvalPolling = flag
        Thread {
            var shown = false
            while (flag.get()) {
                if (!shown && pollAndShowApproval()) shown = true
                try {
                    Thread.sleep(2500)
                } catch (err: InterruptedException) {
                    break
                }
            }
        }.start()
    }

    private fun stopApprovalPolling() {
        approvalPolling?.set(false)
        approvalPolling = null
    }

    private fun pollAndShowApproval(): Boolean {
        if (approvalDialogOpen) return false
        val data = PhoneApi.panel(server, phoneId, token, "approvals")
        val approvals = data.optJSONArray("approvals") ?: return false
        if (approvals.length() == 0) return false
        val item = approvals.optJSONObject(0) ?: return false
        val id = item.optString("id")
        if (id.isEmpty()) return false
        approvalDialogOpen = true
        runOnUiThread { showApprovalDialog(item, id) { approvalDialogOpen = false } }
        return true
    }

    private fun showApprovalDialog(item: JSONObject, id: String, onDone: () -> Unit) {
        val tool = item.optString("tool")
        val digest = digestArgs(item.optJSONObject("args"))
        MaterialAlertDialogBuilder(this)
            .setTitle("需要你确认")
            .setMessage("助理要执行：$tool\n\n$digest")
            .setPositiveButton("允许") { _, _ -> resolveApproval(id, true, "once", onDone) }
            .setNeutralButton("本轮都允许") { _, _ -> resolveApproval(id, true, "session", onDone) }
            .setNegativeButton("拒绝") { _, _ -> resolveApproval(id, false, "once", onDone) }
            .setOnCancelListener { onDone() }
            .show()
    }

    private fun resolveApproval(id: String, approved: Boolean, scope: String, onDone: () -> Unit) {
        Thread {
            val extra = JSONObject().put("id", id).put("approved", approved).put("scope", scope)
            PhoneApi.panel(server, phoneId, token, "approve", extra)
            runOnUiThread {
                toast(if (approved) "已允许" else "已拒绝")
                onDone()
            }
        }.start()
    }

    private fun digestArgs(args: JSONObject?): String {
        if (args == null) return ""
        val parts = mutableListOf<String>()
        for (key in args.keys()) {
            val value = args.opt(key)?.toString().orEmpty()
            parts.add("$key = ${if (value.length > 60) value.take(60) + "…" else value}")
        }
        return parts.joinToString("\n")
    }

    /** 手机上也要有的几个斜杠命令。 */
    private fun handleSlash(command: String) {
        when {
            command.startsWith("/clear") -> {
                getSharedPreferences("nutbot", MODE_PRIVATE).edit().putString("chat", "[]").apply()
                adapter?.submit(mutableListOf())
                addMessage("本地聊天记录已清空", me = false)
            }
            command.startsWith("/new") -> {
                getSharedPreferences("nutbot", MODE_PRIVATE).edit().putString("chat", "[]").apply()
                adapter?.submit(mutableListOf())
                addMessage("新对话开始，之前的本地记录已清空（电脑上的记忆不受影响）", me = false)
            }
            command.startsWith("/model") -> showModelPicker()
            command.startsWith("/device") -> showPage("devices")
            command.startsWith("/help") -> addMessage(
                "可用命令：\n/clear 清空本地记录\n/new 新对话\n/model 切换模型\n/device 查看在线设备\n/help 帮助",
                me = false
            )
            else -> addMessage("没这个命令。发 /help 看看有哪些。", me = false)
        }
    }

    private fun showChatMenu() {
        val options = arrayOf("切换模型", "查看在线设备", "清空本地记录", "扫码重新配对", "开启无障碍权限")
        MaterialAlertDialogBuilder(this)
            .setTitle("更多")
            .setItems(options) { _, which ->
                when (which) {
                    0 -> showModelPicker()
                    1 -> showPage("devices")
                    2 -> {
                        getSharedPreferences("nutbot", MODE_PRIVATE).edit().putString("chat", "[]").apply()
                        renderHistory()
                    }
                    3 -> startScan()
                    4 -> startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                }
            }
            .show()
    }

    private fun showTyping(visible: Boolean) {
        val bar = typingBar ?: return
        bar.visibility = if (visible) View.VISIBLE else View.GONE
    }

    private fun addMessage(text: String, me: Boolean) {
        val current = adapter ?: return
        current.append(Message(id = System.nanoTime(), text = text, me = me))
        recycler?.post { recycler?.smoothScrollToPosition(current.itemCount - 1) }
    }

    private fun renderHistory() {
        val history = loadHistory()
        val list = mutableListOf<Message>()
        if (history.length() == 0) {
            val cached = loadServerCache()
            if (cached.isNotEmpty()) {
                list.addAll(cached)
            } else {
                list.add(Message(1, "连上了。你可以直接说话，也可以让我操作这台手机（读屏、点按、输入）。发 /help 看命令。", false))
            }
        } else {
            for (index in 0 until history.length()) {
                val item = history.optJSONObject(index) ?: continue
                list.add(Message(index + 1L, item.optString("text"), item.optBoolean("me")))
            }
        }
        adapter?.submit(list)
        recycler?.post { recycler?.scrollToPosition((adapter?.itemCount ?: 1) - 1) }
        // 本地缓存先顶上，随后用电脑上的真实历史替换
        refreshHistoryFromServer()
    }

    /** 服务端历史缓存：断网时也能看到上次的对话。 */
    private fun saveServerCache(list: List<Message>) {
        val array = JSONArray()
        for (item in list) {
            array.put(JSONObject().put("text", item.text).put("me", item.me).put("images", org.json.JSONArray(item.images)))
        }
        getSharedPreferences("nutbot", MODE_PRIVATE).edit().putString("chatCache:$currentSid", array.toString()).apply()
    }

    private fun loadServerCache(): List<Message> {
        val raw = getSharedPreferences("nutbot", MODE_PRIVATE).getString("chatCache:$currentSid", "[]") ?: "[]"
        val array = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        val list = mutableListOf<Message>()
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            val images = mutableListOf<String>()
            val imgs = item.optJSONArray("images") ?: JSONArray()
            for (i in 0 until imgs.length()) images.add(imgs.optString(i))
            list.add(Message(index + 1L, item.optString("text"), item.optBoolean("me"), images = images))
        }
        return list
    }

    private fun loadHistory(): JSONArray {
        val raw = getSharedPreferences("nutbot", MODE_PRIVATE).getString("chat", "[]") ?: "[]"
        return runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
    }

    private fun saveMessage(content: String, me: Boolean) {
        val history = loadHistory()
        history.put(JSONObject().put("text", content).put("me", me))
        val trimmed = JSONArray()
        for (index in maxOf(0, history.length() - 200) until history.length()) trimmed.put(history.get(index))
        getSharedPreferences("nutbot", MODE_PRIVATE).edit().putString("chat", trimmed.toString()).apply()
    }

    /* ------------------------------ 设备 ------------------------------ */

    private fun showDevices() {
        stopApprovalPolling()
        val view = inflate(R.layout.view_devices)
        container().removeAllViews()
        container().addView(view)
        view.findViewById<ImageButton>(R.id.back_button).setOnClickListener { showPage("chat") }
        val list = view.findViewById<LinearLayout>(R.id.device_list)
        list.removeAllViews()
        Thread {
            val data = PhoneApi.panel(server, phoneId, token, "overview")
            runOnUiThread {
                overview = data
                val devices = data.optJSONArray("devices") ?: JSONArray()
                val phones = data.optJSONArray("phones") ?: JSONArray()
                if (devices.length() == 0 && phones.length() == 0) {
                    list.addView(row("还没有设备", "在电脑上配对后这里会出现", ""))
                    return@runOnUiThread
                }
                for (index in 0 until devices.length()) {
                    val device = devices.optJSONObject(index) ?: continue
                    val self = device.optBoolean("self")
                    list.addView(
                        row(
                            device.optString("name"),
                            if (self) "这台电脑 · 运行中" else "电脑 · ${if (device.optBoolean("online")) "在线" else "离线"}",
                            if (device.optBoolean("online")) "在线" else "离线",
                        )
                    )
                }
                for (index in 0 until phones.length()) {
                    val phone = phones.optJSONObject(index) ?: continue
                    list.addView(
                        row(
                            phone.optString("name"),
                            "手机 · ${phone.optString("model")}",
                            if (phone.optBoolean("online")) "在线" else "离线",
                        )
                    )
                }
            }
        }.start()
    }

    /* ------------------------------ 执行记录 ------------------------------ */

    private fun showTasks() {
        stopApprovalPolling()
        val view = inflate(R.layout.view_tasks)
        container().removeAllViews()
        container().addView(view)
        view.findViewById<ImageButton>(R.id.back_button).setOnClickListener { showPage("chat") }
        val list = view.findViewById<LinearLayout>(R.id.task_list)
        list.removeAllViews()
        Thread {
            val data = PhoneApi.panel(server, phoneId, token, "tasks", JSONObject().put("limit", 30))
            val empty = (data.optJSONArray("tasks")?.length() ?: 0) == 0
            // 网络调用要在后台线程：任务表为空时再取一次会话，别在 UI 线程发请求
            val sessions = if (empty) PhoneApi.panel(server, phoneId, token, "sessions") else JSONObject()
            runOnUiThread {
                val tasks = data.optJSONArray("tasks") ?: JSONArray()
                if (tasks.length() == 0) {
                    val main = sessions.optJSONObject("main")
                    val rows = mutableListOf<View>()
                    if (main != null) rows.add(taskRow("主会话", main.optString("lastLine"), "会话", "muted"))
                    val list2 = sessions.optJSONArray("tasks") ?: JSONArray()
                    for (i in 0 until list2.length()) {
                        val s2 = list2.optJSONObject(i) ?: continue
                        val label = when (s2.optString("status")) {
                            "running" -> "进行中"
                            "waiting" -> "等你决定"
                            "review" -> "待验收"
                            "done" -> "完成"
                            "blocked" -> "卡住"
                            "cancelled" -> "取消"
                            else -> "空闲"
                        }
                        val tone = if (s2.optString("status") == "done") "ok" else if (s2.optString("status") == "blocked") "bad" else "muted"
                        rows.add(taskRow(s2.optString("title"), s2.optString("lastLine"), label, tone))
                    }
                    if (rows.isEmpty()) rows.add(taskRow("还没有记录", "在电脑或手机上下个任务试试", "", "muted"))
                    rows.forEach { list.addView(it) }
                    return@runOnUiThread
                }
                for (index in 0 until tasks.length()) {
                    val task = tasks.optJSONObject(index) ?: continue
                    val status = task.optString("status")
                    val (label, tone) = when (status) {
                        "completed", "done", "success" -> "完成" to "ok"
                        "failed", "error" -> "失败" to "bad"
                        "running" -> "进行中" to "muted"
                        "review" -> "待验收" to "muted"
                        "queued", "pending" -> "排队中" to "muted"
                        "cancelled" -> "已取消" to "muted"
                        else -> status to "muted"
                    }
                    list.addView(taskRow(task.optString("title"), task.optString("deviceName"), label, tone))
                }
            }
        }.start()
    }

    private fun taskRow(title: String, device: String, status: String, tone: String): View {
        val row = LayoutInflater.from(this).inflate(R.layout.item_setting, null, false)
        row.findViewById<TextView>(R.id.setting_title).text = title
        row.findViewById<TextView>(R.id.setting_sub).text = device
        styleStatus(row.findViewById(R.id.setting_status), status, tone)
        return row
    }

    /* ------------------------------ 设置 ------------------------------ */

    /** 读取本地内核配置（不展示 token）。 */
    private fun readHarnessConfig(): JSONObject? = runCatching {
        val file = java.io.File(NodeRuntime.root(this), "home/harness.json")
        if (!file.exists()) null else JSONObject(file.readText())
    }.getOrNull()

    private fun showSyncDetails(harnessConfig: JSONObject?) {
        val mode = when (harnessConfig?.optString("mode").orEmpty()) {
            "client" -> "client（同步到服务器）"
            "server" -> "server（本机是服务器）"
            else -> "peer（本机 / 局域网）"
        }
        val server = listOf(
            harnessConfig?.optString("serverName").orEmpty(),
            harnessConfig?.optString("serverUrl").orEmpty(),
        ).filter { it.isNotEmpty() }.joinToString(" · ").ifEmpty { "无" }
        val message = buildString {
            appendLine("模式：$mode")
            appendLine("Harness：${harnessConfig?.optString("harnessId").orEmpty().ifEmpty { "-" }}")
            appendLine("设备：${harnessConfig?.optJSONObject("device")?.optString("name").orEmpty().ifEmpty { "-" }}")
            appendLine("数据目录：${NodeRuntime.root(this@MainActivity)}/home")
            appendLine("服务器：$server")
            appendLine("端点：${harnessConfig?.optString("endpoint").orEmpty().ifEmpty { "-" }}")
            appendLine()
            append("同步：peer 走局域网 /peer/sync；client 走服务器。冲突按 HLC 最后写入合并，暂无手动冲突界面。")
        }
        MaterialAlertDialogBuilder(this)
            .setTitle("同步状态")
            .setMessage(message)
            .setPositiveButton("关闭", null)
            .show()
    }

    private fun showSyncConflicts() {
        Thread {
            val raw = LocalHarness.getWithToken(this, "/api/sync/conflicts?limit=20")
            val data = runCatching { JSONObject(raw) }.getOrDefault(JSONObject())
            val list = data.optJSONArray("conflicts") ?: org.json.JSONArray()
            val lines = buildList {
                for (index in 0 until list.length()) {
                    val item = list.optJSONObject(index) ?: continue
                    val winner = item.optJSONObject("winner") ?: JSONObject()
                    val loser = item.optJSONObject("loser") ?: JSONObject()
                    add(
                        "• ${item.optString("key")}\n" +
                            "  ${loser.optString("deviceId")}: ${loser.optString("value").take(80)}\n" +
                            "  → ${winner.optString("deviceId")}: ${winner.optString("value").take(80)}",
                    )
                }
            }
            runOnUiThread {
                val dialog = MaterialAlertDialogBuilder(this)
                    .setTitle("同步冲突（最近 ${list.length()} 条）")
                    .setMessage(if (lines.isEmpty()) "没有并发覆盖记录。\n两台设备同时改同一个 key 时才会出现。" else lines.joinToString("\n\n"))
                    .setPositiveButton("关闭", null)
                if (lines.isNotEmpty()) {
                    dialog.setNegativeButton("清空记录") { _, _ ->
                        Thread {
                            LocalHarness.deleteWithToken(this, "/api/sync/conflicts")
                            runOnUiThread { toast("冲突记录已清空") }
                        }.start()
                    }
                }
                dialog.show()
            }
        }.start()
    }

    private fun showPrivacyNotice() {
        val message = """
            默认：对话、记忆、配置只存在手机私有目录，不会主动上传。

            会联网的情况：
            • 配了模型 → 对话上下文发给模型供应商
            • 配了服务器 → 数据同步到该服务器
            • 配了渠道 → 任务完成/提醒推到对应渠道

            风险：
            • 局域网/公网 HTTP 是明文，同一 Wi-Fi 上可能被嗅探；公网请用 HTTPS 或 Tailscale
            • 手机令牌已用 Android Keystore AES-GCM 加密存储（旧版本自动迁移）
            • 语音唤醒/按住说话会录音，识别由系统语音服务处理
        """.trimIndent()
        MaterialAlertDialogBuilder(this)
            .setTitle("隐私与网络")
            .setMessage(message)
            .setPositiveButton("知道了", null)
            .show()
    }

    /** 手机已有数据时加入服务器：先推本地状态，再重启内核切 client。 */
    private fun showMergeServerDialog() {
        val address = EditText(this).apply { hint = "服务器地址，如 https://bot.example.com" }
        val password = EditText(this).apply { hint = "服务器密码"; setSingleLine(true) }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(address)
            addView(password)
        }
        MaterialAlertDialogBuilder(this)
            .setTitle("加入服务器并合并本机数据")
            .setMessage("会把手机本地的记忆、会话、配置打成 op 推到服务器，成功后重启内嵌内核并切到 client 模式。密码只用于这一次请求。")
            .setView(box)
            .setPositiveButton("合并并重启") { _, _ ->
                val url = address.text.toString().trim().trimEnd('/')
                val pass = password.text.toString()
                if (url.isEmpty() || pass.isEmpty()) {
                    toast("地址和密码都要填")
                    return@setPositiveButton
                }
                toast("正在合并…")
                Thread {
                    val body = JSONObject().put("serverUrl", url).put("password", pass)
                    val result = runCatching {
                        JSONObject(LocalHarness.postWithToken(this, "/api/server/merge", body))
                    }.getOrDefault(JSONObject())
                    val ok = result.optBoolean("ok")
                    runOnUiThread {
                        if (!ok) {
                            val error = result.optJSONObject("error")?.optString("message") ?: "合并失败"
                            toast(error)
                            return@runOnUiThread
                        }
                        val merged = result.optInt("mergedEntries")
                        val accepted = result.optInt("accepted")
                        toast("已合并 $merged 条，服务器接受 $accepted 条；正在重启内核…")
                        Thread {
                            val restarted = NodeRuntime.restartHarness(this)
                            if (restarted) Thread.sleep(2500)
                            runOnUiThread {
                                toast(if (restarted) "内核已切到服务器模式" else "合并成功，但内核重启失败")
                                showSettings()
                            }
                        }.start()
                    }
                }.start()
            }
            .setNegativeButton("取消", null)
            .show()
    }

    /** 悬浮权限引导：解释用途 → 跳系统页 → 返回后由 onResume 复查。 */
    private fun showOverlayGuide() {
        MaterialAlertDialogBuilder(this)
            .setTitle("开启悬浮提示")
            .setMessage(
                "AI 操作手机时，顶部会显示它正在做什么，屏幕四边会亮起彩色辉光。\n\n" +
                    "下一步：在系统页面找到「NutBot」，打开「显示在其他应用上层」；" +
                    "如果列表里没有它，点右上角 ⋮ 选「显示系统应用」再找。\n\n" +
                    "授权后返回本页，我会立即复查并弹一次提示。",
            )
            .setPositiveButton("去授权") { _, _ ->
                getSharedPreferences("nutbot", MODE_PRIVATE)
                    .edit()
                    .putBoolean("overlayPending", true)
                    .apply()
                AgentOverlay.requestPermission(this)
            }
            .setNegativeButton("稍后", null)
            .show()
    }

    private fun showSettings(fromRefresh: Boolean = false) {
        stopApprovalPolling()
        val view = inflate(R.layout.view_settings)
        container().removeAllViews()
        container().addView(view)
        view.findViewById<ImageButton>(R.id.back_button).setOnClickListener { showPage("chat") }
        val permissionList = view.findViewById<LinearLayout>(R.id.permission_list)
        val connectionList = view.findViewById<LinearLayout>(R.id.connection_list)
        val assistantList = view.findViewById<LinearLayout>(R.id.assistant_list)
        val dataList = view.findViewById<LinearLayout>(R.id.data_list)
        val harnessConfig = readHarnessConfig()
        val syncing = harnessConfig?.optString("mode").orEmpty() == "client"
        val displayServer = if (syncing) {
            harnessConfig?.optString("serverUrl").orEmpty().ifEmpty { server }
        } else {
            server
        }
        // 首次进设置页时 overview 可能还没回来，先占位再刷新，避免一直显示「未连接」；
        // fromRefresh 防止请求失败时刷新回调又触发刷新，形成死循环。
        if (!fromRefresh && overview?.optJSONObject("harness") == null) refreshOverview(rerender = true)

        // 真实的权限状态，不是写死的；绿色=已具备，红色=缺失
        addSetting(permissionList, "无障碍服务", "让我读取屏幕、点击和输入（必须）", if (accessibilityEnabled()) "已开启" else "未开启", if (accessibilityEnabled()) "ok" else "bad") {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
        addSetting(permissionList, "通知", "前台服务需要通知才能长期存活", if (notificationsEnabled()) "已开启" else "未开启", if (notificationsEnabled()) "ok" else "bad") {
            openAppSettings()
        }
        addSetting(permissionList, "电池优化", "关闭优化，避免后台被冻结", if (ignoringBattery()) "已忽略" else "未忽略", if (ignoringBattery()) "ok" else "bad") {
            requestBatteryWhitelist()
        }
        addSetting(permissionList, "相机", "用于扫码配对", if (cameraGranted()) "已授权" else "未授权", if (cameraGranted()) "ok" else "bad") { startScan() }
        addSetting(permissionList, "前台服务", "保持和电脑的长连接", if (token.isNotEmpty()) "运行中" else "未启动", if (token.isNotEmpty()) "ok" else "bad") {
            PhoneConnectionService.start(this)
            toast("已尝试启动")
        }
        val canHeal = AccessibilityHealer.canWrite(this)
        addSetting(
            permissionList,
            "无障碍自愈",
            if (canHeal) "掉线后会自动写回设置" else "点一下复制一次性 adb 授权命令",
            if (canHeal) "已授权" else "未授权",
            if (canHeal) "ok" else "bad",
        ) {
            if (canHeal) {
                toast(if (AccessibilityHealer.ensure(this)) "已尝试重新开启" else "写入失败")
                showSettings()
            } else {
                copyToClipboard("adb shell pm grant ${packageName} android.permission.WRITE_SECURE_SETTINGS")
                toast("命令已复制，插上数据线在电脑上执行一次即可")
            }
        }
        val overlayOk = AgentOverlay.canDraw(this)
        addSetting(
            permissionList,
            "悬浮提示",
            "AI 操作手机时：顶部胶囊显示动作，屏幕四边亮起彩色辉光",
            if (overlayOk) "已开启" else "未授权",
            if (overlayOk) "ok" else "bad",
        ) {
            if (overlayOk) {
                AgentOverlay.show(this, "AI 操作手机时会显示在这里")
                AgentOverlay.hideSoon(3200)
                toast("已开启，AI 操作时会亮起")
            } else {
                showOverlayGuide()
            }
        }

        addSetting(connectionList, "服务器 / 电脑地址", displayServer, "复制", "muted") { copyToClipboard(displayServer) }
        addSetting(connectionList, "连接状态", "点一下重新检测", if (overview?.optJSONObject("harness") != null) "已连接" else "未连接", if (overview?.optJSONObject("harness") != null) "ok" else "bad") {
            refreshOverview(rerender = true)
            toast("正在重新检测…")
        }
        addSetting(connectionList, "允许助理直接操作手机", "关闭后每次操作都要确认", if (overview?.optJSONObject("policy")?.optBoolean("autoApprove") == true) "已允许" else "需确认", if (overview?.optJSONObject("policy")?.optBoolean("autoApprove") == true) "ok" else "muted") {
            toggleAutoApprove()
        }
        val policy = overview?.optJSONObject("policy")
        val allowList = jsonArrayToStrings(policy?.optJSONArray("allow"))
        val denyList = jsonArrayToStrings(policy?.optJSONArray("deny"))
        addSetting(
            connectionList,
            "App 白名单",
            if (allowList.isEmpty()) "空 = 不限制" else allowList.joinToString(", "),
            if (allowList.isEmpty()) "未设置" else "${allowList.size} 个",
            if (allowList.isEmpty()) "muted" else "ok",
        ) { editPolicyList("allow", allowList) }
        addSetting(
            connectionList,
            "App 黑名单",
            if (denyList.isEmpty()) "空 = 不限制" else denyList.joinToString(", "),
            if (denyList.isEmpty()) "未设置" else "${denyList.size} 个",
            if (denyList.isEmpty()) "muted" else "bad",
        ) { editPolicyList("deny", denyList) }

        val model = overview?.optJSONObject("model")
        val modelLabel = if (model == null) "未配置" else "${model.optString("provider")} · ${model.optString("model")}"
        addSetting(assistantList, "模型", "点一下切换", modelLabel, "muted") { showModelPicker() }
        addSetting(assistantList, "助手名字", "在电脑端「设置 → 你的助理」里改", overview?.optJSONObject("harness")?.optString("name") ?: "-", "muted") {}
        addSetting(assistantList, "版本", "NutBot 手机端", "0.0.1", "muted") {}
        addSetting(
            assistantList,
            "运行位置",
            if (syncing) "服务器大脑：" + displayServer
            else if (usingLocal()) "本机内核（不依赖电脑）" else ("电脑：" + server),
            if (syncing) "服务器" else if (usingLocal()) "本机" else "电脑",
            if (syncing || usingLocal()) "ok" else "muted",
        ) { showModeDialog() }
        val serverLabel = harnessConfig?.optString("serverName").orEmpty()
            .ifEmpty { harnessConfig?.optString("serverUrl").orEmpty() }
        addSetting(
            assistantList,
            "同步状态",
            if (syncing) "数据同步到服务器：" + serverLabel.ifEmpty { "已连服务器" }
            else "只在本机；可开局域网 peer 或加入服务器",
            if (syncing) "已同步" else "本机",
            if (syncing) "ok" else "muted",
        ) { showSyncDetails(harnessConfig) }
        addSetting(
            assistantList,
            "同步冲突",
            "并发覆盖按 HLC 自动合并，这里看最近谁覆盖了谁",
            "查看",
            "muted",
        ) { showSyncConflicts() }
        addSetting(
            assistantList,
            "隐私与网络",
            "本地存什么、什么时候联网、明文 HTTP 风险",
            "查看",
            "muted",
        ) { showPrivacyNotice() }
        val customCa = NodeRuntime.customCaFile(this)
        addSetting(
            assistantList,
            "自定义 CA 证书",
            "网络被 TLS 拦截时，导入公司/自签根证书（PEM）",
            if (customCa.exists()) "已导入" else "未导入",
            if (customCa.exists()) "ok" else "muted",
        ) {
            if (customCa.exists()) {
                MaterialAlertDialogBuilder(this)
                    .setTitle("自定义 CA 证书")
                    .setMessage("当前已导入。可以重新导入，或删除后只使用系统根证书。")
                    .setPositiveButton("重新导入") { _, _ ->
                        importCaLauncher.launch(arrayOf("application/x-pem-file", "application/x-x509-ca-cert", "text/plain", "application/octet-stream"))
                    }
                    .setNeutralButton("删除") { _, _ ->
                        NodeRuntime.clearCustomCa(this)
                        toast("已删除，正在重启内核…")
                        NodeRuntime.stop()
                        Thread { NodeRuntime.startHarness(this) }.start()
                        showSettings()
                    }
                    .setNegativeButton("取消", null)
                    .show()
            } else {
                MaterialAlertDialogBuilder(this)
                    .setTitle("导入 CA 证书")
                    .setMessage("选择 .pem / .crt 文件。导入后内核会重启，只增加信任，不关闭 TLS 校验。")
                    .setPositiveButton("选择文件") { _, _ ->
                        importCaLauncher.launch(arrayOf("application/x-pem-file", "application/x-x509-ca-cert", "text/plain", "application/octet-stream"))
                    }
                    .setNegativeButton("取消", null)
                    .show()
            }
        }
        addSetting(
            assistantList,
            "本地模型",
            "给手机上的内核配模型（本机模式必填）",
            if (LocalHarness.ensureToken(this).isEmpty()) "未配置" else "已配置",
            if (LocalHarness.ensureToken(this).isEmpty()) "bad" else "ok",
        ) {
            promptLocalModel(LocalHarness.get("/api/health"))
        }
        val lanAccess = getSharedPreferences("nutbot", MODE_PRIVATE).getBoolean("lanAccess", false)
        addSetting(
            assistantList,
            "局域网访问（实验）",
            if (lanAccess) "内核对同一 Wi-Fi 开放：http://${lanAddress()}:17890" else "只允许手机本机访问内核",
            if (lanAccess) "已开启" else "已关闭",
            if (lanAccess) "bad" else "muted",
        ) {
            MaterialAlertDialogBuilder(this)
                .setTitle(if (lanAccess) "关闭局域网访问" else "开启局域网访问")
                .setMessage(
                    "开启后，同一 Wi-Fi 下的设备可以用手机令牌访问手机内核（17890）。" +
                        "只在可信网络使用；重启内核约 2 秒，期间对话会短暂中断。",
                )
                .setPositiveButton(if (lanAccess) "关闭" else "开启") { _, _ ->
                    getSharedPreferences("nutbot", MODE_PRIVATE)
                        .edit()
                        .putBoolean("lanAccess", !lanAccess)
                        .apply()
                    toast("正在重启内核…")
                    Thread {
                        val ok = NodeRuntime.restartHarness(this)
                        if (ok) Thread.sleep(1500)
                        runOnUiThread {
                            toast(if (ok) "内核已重启" else "重启失败，请重试")
                            showSettings()
                        }
                    }.start()
                }
                .setNegativeButton("取消", null)
                .show()
        }
        addSetting(
            assistantList,
            "加入服务器（合并本机数据）",
            "把手机本地记忆/会话推到服务器，重启内核后按 client 模式同步",
            "去设置",
            "muted",
        ) { showMergeServerDialog() }
        val wakeOn = wakeEnabled()
        addSetting(
            assistantList,
            "语音唤醒（前台）",
            if (wakeOn) "说「坚果 / 小豆 / 贾维斯」唤醒；只在 App 前台监听" else "关闭（省电）",
            if (wakeOn) "已开启" else "已关闭",
            if (wakeOn) "bad" else "muted",
        ) {
            MaterialAlertDialogBuilder(this)
                .setTitle(if (wakeOn) "关闭语音唤醒" else "开启语音唤醒")
                .setMessage(
                    if (wakeOn) "关闭后不再后台听唤醒词。"
                    else "只在 App 前台、聊天页时循环监听唤醒词；会持续使用麦克风并增加耗电。唤醒后自动开始一次按住说话。",
                )
                .setPositiveButton(if (wakeOn) "关闭" else "开启") { _, _ ->
                    if (wakeOn) {
                        getSharedPreferences("nutbot", MODE_PRIVATE).edit().putBoolean("wakeWord", false).apply()
                        stopWakeLoop()
                        toast("语音唤醒已关闭")
                    } else {
                        getSharedPreferences("nutbot", MODE_PRIVATE).edit().putBoolean("wakeWord", true).apply()
                        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                            toast("语音唤醒已开启，说「坚果」试试")
                            startWakeLoop()
                        } else {
                            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 3)
                        }
                    }
                    showSettings()
                }
                .setNegativeButton("取消", null)
                .show()
        }
        val speechOk = voiceIO?.available() == true
        val ttsOk = voiceIO?.ttsAvailable() == true
        addSetting(
            assistantList,
            "语音朗读测试",
            "点一下让手机读出测试句；聊天里按住麦克风可语音输入",
            if (ttsOk) "可用" else if (speechOk) "仅识别" else "不可用",
            if (ttsOk) "ok" else if (speechOk) "muted" else "bad",
        ) {
            val spoke = voiceIO?.speak("你好，我是坚果，这是语音朗读测试。") == true
            toast(if (spoke) "正在朗读测试句" else "这台手机没有语音朗读引擎（可安装系统 TTS）")
        }
        if (lanAccess) {
            addSetting(
                assistantList,
                "把手机加为电脑",
                "在电脑「设备 → 配对」输入配对码，加入同一 Harness 并同步数据",
                "生成",
                "muted",
            ) {                Thread {
                    val result = runCatching {
                        JSONObject(LocalHarness.postWithToken(this, "/api/pair/start", JSONObject()))
                    }.getOrDefault(JSONObject())
                    val code = result.optString("code")
                    runOnUiThread {
                        if (code.isEmpty()) {
                            toast("生成失败，先确认本地内核在运行")
                        } else {
                            MaterialAlertDialogBuilder(this)
                                .setTitle("配对码  $code")
                                .setMessage(
                                    "电脑地址：http://${lanAddress()}:17890\n\n" +
                                        "电脑上打开「设备 → 配对一台新电脑」，输入这个配对码。\n" +
                                        "10 分钟内有效；配对后两台设备的记忆、会话会双向同步。",
                                )
                                .setPositiveButton("复制地址") { _, _ -> copyToClipboard("http://${lanAddress()}:17890") }
                                .setNegativeButton("关闭", null)
                                .show()
                        }
                    }
                }.start()
            }
        }
        addSetting(
            assistantList,
            "本地内核（实验）",
            "在手机上直接跑内嵌 Node 运行时",
            if (NodeRuntime.running) "运行中" else "点一下测试",
            if (NodeRuntime.running) "ok" else "muted",
        ) {
            toast("正在启动本地内核…")
            Thread {
                val ok = NodeRuntime.startHarness(this)
                Thread.sleep(6000)
                val health = NodeRuntime.health()
                val log = runCatching { NodeRuntime.logFile(this).readText() }.getOrDefault("")
                runOnUiThread {
                    if (ok && health.contains("\"ok\":true")) {
                        if (health.contains("\"initialized\":false")) promptLocalModel(health) else showLocalStatus(health)
                    } else {
                        MaterialAlertDialogBuilder(this)
                            .setTitle("启动失败")
                            .setMessage("健康检查：\n$health\n\n日志：\n" + log.takeLast(1200))
                            .setPositiveButton("好", null)
                            .show()
                    }
                }
            }.start()
        }

        // 会话与记忆：手机上也能看
        addSetting(dataList, "会话", "点开看最近的会话", "查看", "muted") { showSessions() }
        addSetting(dataList, "记忆", "它记住的关于你的事", "查看", "muted") { showMemory() }
    }

    private fun addSetting(
        parent: LinearLayout,
        title: String,
        sub: String,
        status: String,
        tone: String = "muted",
        action: () -> Unit,
    ) {
        val row = LayoutInflater.from(this).inflate(R.layout.item_setting, parent, false)
        row.findViewById<TextView>(R.id.setting_title).text = title
        row.findViewById<TextView>(R.id.setting_sub).text = sub
        styleStatus(row.findViewById(R.id.setting_status), status, tone)
        row.setOnClickListener { action() }
        parent.addView(row)
    }

    /** 状态用颜色区分：绿=已具备，红=缺失，灰=普通信息。 */
    private fun styleStatus(view: TextView, text: String, tone: String) {
        view.text = text
        when (tone) {
            "ok" -> {
                view.setBackgroundResource(R.drawable.chip_ok)
                view.setTextColor(android.graphics.Color.parseColor("#7ee2a8"))
            }
            "bad" -> {
                view.setBackgroundResource(R.drawable.chip_bad)
                view.setTextColor(android.graphics.Color.parseColor("#ff9a8f"))
            }
            else -> {
                view.setBackgroundResource(R.drawable.chip_muted)
                view.setTextColor(android.graphics.Color.parseColor("#a1a1a6"))
            }
        }
    }

    private fun row(title: String, sub: String, status: String): View {
        val row = LayoutInflater.from(this).inflate(R.layout.item_setting, null, false)
        row.findViewById<TextView>(R.id.setting_title).text = title
        row.findViewById<TextView>(R.id.setting_sub).text = sub
        styleStatus(row.findViewById(R.id.setting_status), status, if (status == "在线") "ok" else "muted")
        return row
    }

    private fun jsonArrayToStrings(array: org.json.JSONArray?): List<String> {
        if (array == null) return emptyList()
        val list = mutableListOf<String>()
        for (index in 0 until array.length()) array.optString(index).takeIf { it.isNotEmpty() }?.let { list.add(it) }
        return list
    }

    /** 手机上直接改 App 白/黑名单：包名逗号分隔，留空表示不限制。 */
    private fun editPolicyList(kind: String, current: List<String>) {
        val input = EditText(this).apply {
            setText(current.joinToString(", "))
            hint = "com.tencent.mm, com.sankuai.meituan"
            setSingleLine(false)
        }
        val title = if (kind == "allow") "App 白名单" else "App 黑名单"
        MaterialAlertDialogBuilder(this)
            .setTitle(title)
            .setMessage("包名，逗号分隔；黑名单优先，白名单非空时只能操作名单内的 App。")
            .setView(input)
            .setPositiveButton("保存") { _, _ ->
                val list = input.text.toString().split(',', '，').map { it.trim() }.filter { it.isNotEmpty() }
                Thread {
                    // 只提交这一项，autoApprove 由服务端保留，避免互相覆盖
                    val extra = JSONObject()
                    extra.put(kind, org.json.JSONArray(list))
                    PhoneApi.panel(server, phoneId, token, "set-policy", extra)
                    val data = PhoneApi.panel(server, phoneId, token, "overview")
                    runOnUiThread {
                        overview = data
                        toast("已保存")
                        showSettings()
                    }
                }.start()
            }
            .setNegativeButton("取消", null)
            .show()
        input.requestFocus()
        input.postDelayed({
            val imm = getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
            imm.showSoftInput(input, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
        }, 250)
    }

    private fun toggleAutoApprove() {
        val next = !(overview?.optJSONObject("policy")?.optBoolean("autoApprove") ?: false)
        Thread {
            val extra = JSONObject().put("autoApprove", next)
            PhoneApi.panel(server, phoneId, token, "set-policy", extra)
            val data = PhoneApi.panel(server, phoneId, token, "overview")
            runOnUiThread {
                overview = data
                toast(if (next) "已允许助理直接操作手机" else "改回每次确认")
                showSettings()
            }
        }.start()
    }

    private fun showSessions() {
        Thread {
            val data = PhoneApi.panel(server, phoneId, token, "sessions")
            runOnUiThread {
                val entries = mutableListOf<Pair<String, String>>()
                data.optJSONObject("main")?.let { main ->
                    entries.add("${main.optString("title")} · 主会话" to main.optString("lastLine"))
                }
                val tasks = data.optJSONArray("tasks") ?: JSONArray()
                for (index in 0 until tasks.length()) {
                    val task = tasks.optJSONObject(index) ?: continue
                    val status = when (task.optString("status")) {
                        "running" -> "进行中"
                        "waiting" -> "等你决定"
                        "review" -> "待验收"
                        "done" -> "已完成"
                        "blocked" -> "卡住了"
                        "cancelled" -> "已取消"
                        else -> "空闲"
                    }
                    entries.add("${task.optString("title")} · $status" to task.optString("lastLine"))
                }
                if (entries.isEmpty()) return@runOnUiThread toast("还没有会话")
                MaterialAlertDialogBuilder(this)
                    .setTitle("会话（${entries.size}）")
                    .setItems(entries.map { it.first }.toTypedArray()) { _, which ->
                        val (title, line) = entries[which]
                        MaterialAlertDialogBuilder(this)
                            .setTitle(title)
                            .setMessage(line.ifEmpty { "（还没有内容）" })
                            .setPositiveButton("知道了", null)
                            .show()
                    }
                    .setPositiveButton("关闭", null)
                    .show()
            }
        }.start()
    }

    private fun showMemory() {
        Thread {
            val data = PhoneApi.panel(server, phoneId, token, "memory")
            runOnUiThread {
                val items = data.optJSONArray("items") ?: JSONArray()
                val labels = mutableListOf<String>()
                val keys = mutableListOf<String>()
                for (index in 0 until items.length()) {
                    val item = items.optJSONObject(index) ?: continue
                    val text = item.optString("value").replace("\n", " ")
                    labels.add("${item.optString("label")}：${if (text.length > 26) text.take(26) + "…" else text}")
                    keys.add(item.optString("key"))
                }
                MaterialAlertDialogBuilder(this)
                    .setTitle("记忆（${labels.size}）")
                    .setItems(labels.toTypedArray()) { _, which -> editMemory(keys[which], labels[which].substringAfter("：")) }
                    .setPositiveButton("＋ 新增") { _, _ -> promptNewMemory() }
                    .setNegativeButton("关闭", null)
                    .show()
            }
        }.start()
    }

    /** 点一条记忆可以改内容或删掉。 */
    private fun editMemory(key: String, current: String) {
        val input = EditText(this).apply { setText(current); hint = "记忆内容" }
        MaterialAlertDialogBuilder(this)
            .setTitle("编辑记忆")
            .setView(input)
            .setPositiveButton("保存") { _, _ ->
                val value = input.text.toString().trim()
                if (value.isEmpty()) return@setPositiveButton
                Thread {
                    PhoneApi.panel(server, phoneId, token, "memory-save", JSONObject().put("key", key).put("value", value))
                    runOnUiThread { toast("已保存"); showMemory() }
                }.start()
            }
            .setNeutralButton("删除") { _, _ ->
                Thread {
                    PhoneApi.panel(server, phoneId, token, "memory-delete", JSONObject().put("key", key))
                    runOnUiThread { toast("已删除"); showMemory() }
                }.start()
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun promptNewMemory() {
        val input = EditText(this).apply { hint = "比如：我住在北京 / 回答先给结论" }
        MaterialAlertDialogBuilder(this)
            .setTitle("记住一件事")
            .setView(input)
            .setPositiveButton("保存") { _, _ ->
                val value = input.text.toString().trim()
                if (value.isEmpty()) return@setPositiveButton
                Thread {
                    val key = "fact/manual-${System.currentTimeMillis()}"
                    PhoneApi.panel(server, phoneId, token, "memory-save", JSONObject().put("key", key).put("value", value))
                    runOnUiThread { toast("记住了"); showMemory() }
                }.start()
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun showModelPicker() {
        toast("正在读取模型…")
        Thread {
            val data = PhoneApi.panel(server, phoneId, token, "models")
            runOnUiThread {
                val options = data.optJSONArray("options") ?: JSONArray()
                val labels = mutableListOf<String>()
                val values = mutableListOf<Pair<String, String>>()
                val currentModel = data.optJSONObject("default")?.optString("model").orEmpty()
                for (index in 0 until options.length()) {
                    val option = options.optJSONObject(index) ?: continue
                    val mark = if (option.optString("model") == currentModel) "（当前）" else ""
                    labels.add("${option.optString("providerName")} · ${option.optString("name")}$mark")
                    values.add(option.optString("provider") to option.optString("model"))
                }
                if (labels.isEmpty()) return@runOnUiThread toast("还没有可用的模型，先在电脑上配置")
                MaterialAlertDialogBuilder(this)
                    .setTitle("选择模型")
                    .setItems(labels.toTypedArray()) { _, which ->
                        val (providerId, modelId) = values[which]
                        Thread {
                            val extra = JSONObject().put("provider", providerId).put("model", modelId)
                            val result = PhoneApi.panel(server, phoneId, token, "set-model", extra)
                            runOnUiThread {
                                if (result.optBoolean("ok")) {
                                    toast("已切到 $modelId")
                                    refreshOverview()
                                    showSettings()
                                } else {
                                    toast(result.optJSONObject("error")?.optString("message") ?: "切换失败")
                                }
                            }
                        }.start()
                    }
                    .show()
            }
        }.start()
    }

    private fun refreshOverview(rerender: Boolean = false) {
        if (token.isEmpty()) return
        Thread {
            val data = PhoneApi.panel(server, phoneId, token, "overview")
            runOnUiThread {
                overview = data
                val harness = data.optJSONObject("harness")
                findViewById<android.widget.TextView>(R.id.drawer_name)?.text = harness?.optString("name") ?: "NutBot"
                findViewById<android.widget.TextView>(R.id.drawer_status)?.apply {
                    text = if (harness != null) "已连接" else "未连接"
                    setTextColor(android.graphics.Color.parseColor(if (harness != null) "#7ee2a8" else "#ff9a8f"))
                }
                if (rerender && currentPage == "settings") showSettings(fromRefresh = true)
            }
        }.start()
    }

    /* ------------------------------ 权限检查 ------------------------------ */

    private fun accessibilityEnabled(): Boolean {
        val raw = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        return raw.split(':').any { it.startsWith("$packageName/") }
    }

    private fun notificationsEnabled(): Boolean {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        return manager.areNotificationsEnabled()
    }

    private fun ignoringBattery(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val power = getSystemService(Context.POWER_SERVICE) as PowerManager
        return power.isIgnoringBatteryOptimizations(packageName)
    }

    private fun cameraGranted(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    private fun openAppSettings() {
        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).setData(Uri.parse("package:$packageName")))
    }

    private fun requestBatteryWhitelist() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        startActivity(
            Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                .setData(Uri.parse("package:$packageName"))
        )
    }

    private fun copyToClipboard(value: String) {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(android.content.ClipData.newPlainText("NutBot", value))
        toast("已复制")
    }

    private fun applyInsets(root: View) {
        val baseTop = root.paddingTop
        val baseBottom = root.paddingBottom
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            // 只用系统栏留白；键盘交给 adjustResize 缩窗口，否则会重复挤压内容。
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(view.paddingLeft, baseTop + bars.top, view.paddingRight, baseBottom + bars.bottom)
            insets
        }
    }

    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()

    /** 切到电脑：把手机当电脑的设备用（电脑变成可选后端）。 */
    private fun connectToComputer(addr: String, code: String) {
        Thread {
            val url = java.net.URL(addr.trimEnd('/') + "/api/phone/pair")
            val body = JSONObject()
                .put("code", code)
                .put("name", android.os.Build.MODEL)
                .put("model", android.os.Build.MODEL)
                .put("deviceKey", android.provider.Settings.Secure.getString(contentResolver, android.provider.Settings.Secure.ANDROID_ID) ?: "")
            val result = runCatching {
                val conn = (url.openConnection() as java.net.HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 6000
                    readTimeout = 15000
                    doOutput = true
                    setRequestProperty("content-type", "application/json")
                }
                conn.outputStream.use { it.write(body.toString().toByteArray()) }
                val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
                val raw = stream?.bufferedReader()?.use { it.readText() } ?: ""
                JSONObject(raw)
            }.getOrNull()
            val phoneId = result?.optString("phoneId").orEmpty()
            val token = result?.optString("token").orEmpty()
            runOnUiThread {
                if (phoneId.isEmpty() || token.isEmpty()) {
                    val msg = result?.optJSONObject("error")?.optString("message") ?: "配对码或地址不对"
                    toast("连接失败：" + msg)
                    return@runOnUiThread
                }
                SecurePrefs.put(this, "server", addr.trimEnd('/'))
                SecurePrefs.put(this, "phoneId", phoneId)
                SecurePrefs.put(this, "token", token)
                getSharedPreferences("nutbot", MODE_PRIVATE).edit()
                    .putBoolean("useLocal", false)
                    .apply()
                runCatching { stopService(android.content.Intent(this, PhoneConnectionService::class.java)) }
                PhoneConnectionService.start(this)
                toast("已切到电脑：" + addr)
                adapter?.submit(mutableListOf())
                renderHistory()
                showSettings()
            }
        }.start()
    }

    /** 切回本机：用手机自己的内核。 */
    private fun switchToLocal() {
        getSharedPreferences("nutbot", MODE_PRIVATE).edit().putBoolean("useLocal", true).apply()
        Thread {
            NodeRuntime.startHarness(this)
            LocalHarness.selfPair(this)
            runOnUiThread {
                runCatching { stopService(android.content.Intent(this, PhoneConnectionService::class.java)) }
                PhoneConnectionService.start(this)
                toast("已切回本机")
                adapter?.submit(mutableListOf())
                renderHistory()
                showSettings()
            }
        }.start()
    }

    private fun showModeDialog() {
        val addr = EditText(this).apply { hint = "电脑地址，如 http://192.168.1.48:17890"; setText(server) }
        val code = EditText(this).apply { hint = "电脑上生成的 6 位配对码" }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(addr)
            addView(code)
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(if (usingLocal()) "连到电脑（电脑变成可选后端）" else "当前已连电脑")
            .setView(box)
            .setPositiveButton("连接") { _, _ ->
                val a = addr.text.toString().trim()
                val c = code.text.toString().trim()
                if (a.isEmpty() || c.isEmpty()) {
                    toast("地址和配对码都要填")
                } else {
                    connectToComputer(a, c)
                }
            }
            .setNeutralButton("切回本机") { _, _ -> switchToLocal() }
            .setNegativeButton("取消", null)
            .show()
    }

    /** 本地内核第一次启动：填模型三件套。 */
    private fun promptLocalModel(health: String) {
        val baseURL = EditText(this).apply { hint = "https://api.openai.com/v1"; setText("https://api.openai.com/v1") }
        val model = EditText(this).apply { hint = "模型名，如 gpt-4o-mini" }
        val key = EditText(this).apply { hint = "API Key"; setSingleLine(true) }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(baseURL); addView(model); addView(key)
        }
        MaterialAlertDialogBuilder(this)
            .setTitle("配置本地模型")
            .setView(box)
            .setPositiveButton("保存并初始化") { _, _ ->
                val base = baseURL.text.toString().trim()
                val name = model.text.toString().trim()
                val apiKey = key.text.toString().trim()
                if (name.isEmpty() || apiKey.isEmpty()) { toast("模型名和 Key 都要填"); return@setPositiveButton }
                toast("正在初始化…")
                Thread {
                    val before = LocalHarness.get("/api/health")
                    val response = if (before.contains("\"initialized\":true")) "已初始化，跳过 init" else LocalHarness.initialize(this, "坚果", base, name, apiKey)
                    val saved = LocalHarness.configureModel(this, base, name, apiKey)
                    val check = LocalHarness.get("/api/health")
                    val ready = check.contains("\"initialized\":true")
                    if (ready) {
                        getSharedPreferences("nutbot", MODE_PRIVATE).edit().putBoolean("useLocal", true).apply()
                    }
                    val paired = if (ready) LocalHarness.selfPair(this) else false
                    runOnUiThread {
                        if (ready && paired) {
                            loadSession()
                            PhoneConnectionService.start(this)
                            showShell()
                            toast("本机模式已就绪")
                        } else {
                            MaterialAlertDialogBuilder(this)
                                .setTitle(if (ready) "本机配对失败" else "初始化失败")
                                .setMessage("初始化：${response.take(200)}\n模型写入：${saved.take(300)}\n\n健康检查：\n$check")
                                .setPositiveButton("好", null)
                                .show()
                        }
                    }
                }.start()
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun showLocalStatus(health: String) {
        // 手动启动本地内核 = 用本机
        Thread {
            if (NodeRuntime.running && LocalHarness.selfPair(this)) {
                Thread.sleep(500)
                PhoneConnectionService.start(this)
            }
        }.start()
        getSharedPreferences("nutbot", MODE_PRIVATE).edit().putBoolean("useLocal", true).apply()
        MaterialAlertDialogBuilder(this)
            .setTitle("本地内核运行中")
            .setMessage("健康检查：\n$health")
            .setPositiveButton("好", null)
            .setNeutralButton("停止") { _, _ -> NodeRuntime.stop() }
            .show()
    }
}
