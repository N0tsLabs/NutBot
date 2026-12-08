package bot.n0ts.phone

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.os.IBinder
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 前台服务：保持长轮询，把 Harness 发来的命令交给无障碍服务执行。
 * 进程被杀后由系统按前台服务策略恢复，开机时由 BootReceiver 拉起。
 */
class PhoneConnectionService : Service() {

    companion object {
        private const val CHANNEL_ID = "nutbot-phone"
        private const val NOTIFY_ID = 41
        private val running = AtomicBoolean(false)

        fun start(context: Context) {
            val intent = Intent(context, PhoneConnectionService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }

    private var thread: Thread? = null
    private var lastApprovalCheck = 0L
    private var lastApprovalKey = ""
    private var lastApprovalAt = 0L

    override fun onCreate() {
        super.onCreate()
        SecurePrefs.migrate(this)
        startForeground(NOTIFY_ID, buildNotification())
        if (!running.compareAndSet(false, true)) return
        thread = Thread { loop() }.apply { isDaemon = true; start() }
    }

    override fun onDestroy() {
        running.set(false)
        thread?.interrupt()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun loop() {
        val prefs = getSharedPreferences("nutbot", MODE_PRIVATE)
        // 本机模式：控制服务必须连本机内核（127.0.0.1）。
        // 内核如果刚被系统杀掉，这里先拉起来、等它就绪、再把自己配回去。
        if (prefs.getBoolean("useLocal", false)) {
            if (!NodeRuntime.running) Thread { NodeRuntime.startHarness(this) }.start()
            for (attempt in 0 until 30) {
                if (!running.get()) return
                if (LocalHarness.get("/api/health").contains("\"ok\":true")) break
                try {
                    Thread.sleep(500)
                } catch (err: InterruptedException) {
                    return
                }
            }
            if (!LocalHarness.selfPair(this)) {
                retryLater()
                return
            }
        }
        val server = SecurePrefs.get(this, "server")
        val phoneId = SecurePrefs.get(this, "phoneId")
        val token = SecurePrefs.get(this, "token")
        if (server.isEmpty() || phoneId.isEmpty() || token.isEmpty()) {
            retryLater()
            return
        }

        var lastMessageCheck = 0L
        var lastHarnessCheck = 0L
        var pollFailures = 0
        while (running.get()) {
            // 内核看门狗：挂了自己拉回来（30 秒一次）
            val nowMs = System.currentTimeMillis()
            if (nowMs - lastHarnessCheck > 30_000) {
                lastHarnessCheck = nowMs
                if (prefs.getBoolean("useLocal", false) && !NodeRuntime.running) {
                    Thread { NodeRuntime.startHarness(this) }.start()
                }
            }
            // 后台时每 8 秒看一眼有没有新回复，有就发通知
            val now = System.currentTimeMillis()
            if (now - lastMessageCheck > 8000) {
                lastMessageCheck = now
                checkNewMessages(server, phoneId, token)
            }
            if (now - lastApprovalCheck > 10_000) {
                lastApprovalCheck = now
                checkApprovals(server, phoneId, token)
            }
            // 看门狗：无障碍被系统摘掉时，用一次性授权的 WRITE_SECURE_SETTINGS 写回去
            if (PhoneAccessibilityService.instance == null) {
                val healed = AccessibilityHealer.ensure(this)
                if (healed) Thread.sleep(1500)
            }
            val response = PhoneApi.poll(server, phoneId, token)
            if (!response.optBoolean("ok", true)) {
                pollFailures += 1
                val delayMs = kotlin.math.min(30_000L, 1_000L shl kotlin.math.min(pollFailures, 5))
                try {
                    Thread.sleep(delayMs)
                } catch (err: InterruptedException) {
                    break
                }
                continue
            }
            pollFailures = 0
            val command = response.optJSONObject("command")
            if (command == null) continue
            val id = command.optString("id")
            val action = command.optString("action")
            val args = command.optJSONObject("args") ?: JSONObject()
            AgentOverlay.show(this, describe(action, args))
            try {
                val result = execute(action, args)
                PhoneApi.result(server, phoneId, token, id, true, result, null)
                AgentOverlay.hideSoon()
            } catch (err: Exception) {
                PhoneApi.result(server, phoneId, token, id, false, null, err.message)
                AgentOverlay.hideSoon(600)
            }
        }
    }

    /** 配置还没准备好（内核启动中/刚重新配对）：等一会儿再开一条轮询线程。 */
    private fun retryLater() {
        try {
            Thread.sleep(5000)
        } catch (err: InterruptedException) {
            return
        }
        if (running.get()) Thread { loop() }.apply { isDaemon = true; start() }
    }

    /** 把动作翻译成一句人话，显示在悬浮提示里。 */
    private fun describe(action: String, args: JSONObject): String {
        val actionText = when (action) {
            "tree" -> "正在读取屏幕"
            "screenshot" -> "正在截屏"
            "click" -> {
                val text = args.optString("text", "")
                if (text.isNotEmpty()) "正在点击「$text」" else "正在点击"
            }
            "text" -> {
                val text = args.optString("text", "")
                if (text.isNotEmpty()) "正在输入「${text.take(12)}」" else "正在输入"
            }
            "swipe" -> "正在滑动屏幕"
            "key" -> "正在按${args.optString("key", "键")}"
            "launch" -> "正在打开 ${args.optString("app", "App")}"
            "current" -> "正在看当前界面"
            else -> "正在操作手机"
        }
        return "AI 接管 · $actionText"
    }

    /** 无障碍操作必须在主线程，所以这里用 runBlocking 风格等待主线程结果。 */
    private fun execute(action: String, args: JSONObject): JSONObject {
        val service = PhoneAccessibilityService.instance
            ?: throw IllegalStateException(accessibilityProblem())

        if (action == "screenshot") {
            val latch = java.util.concurrent.CountDownLatch(1)
            var out = JSONObject()
            android.os.Handler(mainLooper).post {
                try {
                    service.screenshot { value -> out = value; latch.countDown() }
                } catch (err: Throwable) {
                    out = JSONObject().put("error", "截图异常：${err.message}")
                    latch.countDown()
                }
            }
            // 有些界面（安全窗口/硬件合成）回调永远不来，别把电脑端吊死。
            if (!latch.await(8, java.util.concurrent.TimeUnit.SECONDS)) {
                throw IllegalStateException("截图超时（可能是安全窗口或系统限制）")
            }
            return out
        }
        val latch = java.util.concurrent.CountDownLatch(1)
        var out = JSONObject()
        var error: Exception? = null
        android.os.Handler(mainLooper).post {
            try {
                out = when (action) {
                    "tree" -> service.dumpTree(args.optInt("maxNodes", 80))
                    "click" -> service.click(args)
                    "text" -> service.typeText(args.optString("text", ""), args.optBoolean("submit", false))
                    "swipe" -> service.swipeRect(
                        args.optDouble("fromX", 0.0).toFloat(),
                        args.optDouble("fromY", 0.0).toFloat(),
                        args.optDouble("toX", 0.0).toFloat(),
                        args.optDouble("toY", 0.0).toFloat(),
                        args.optLong("durationMs", 300)
                    )
                    "key" -> service.press(args.optString("key", "back"))
                    "current" -> service.currentPackage()
                    "launch" -> launchApp(args.optString("app", ""))
                    else -> throw IllegalArgumentException("不支持的动作：$action")
                }
            } catch (err: Exception) {
                error = err
            } finally {
                latch.countDown()
            }
        }
        latch.await(15, java.util.concurrent.TimeUnit.SECONDS)
        if (latch.count > 0) {
            throw IllegalStateException("操作超时：无障碍服务没有响应，先切回 NutBot 再试一次")
        }
        error?.let { throw it }
        return out
    }

    /** 区分「没开」和「开着但没连上」，别让用户白找。 */
    private fun accessibilityProblem(): String {
        val enabled = android.provider.Settings.Secure.getString(
            contentResolver,
            android.provider.Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
        ) ?: ""
        val listed = enabled.split(':').any { it.startsWith("$packageName/") }
        return if (listed) {
            "无障碍服务已开启，但还没和 App 连上：把 NutBot 切到前台再试一次"
        } else {
            "无障碍服务没开启，请在系统设置里打开 NutBot 的无障碍权限"
        }
    }

    private fun launchApp(query: String): JSONObject {
        if (query.isEmpty()) throw IllegalArgumentException("要指定应用名或包名")
        val pm = packageManager
        val target = pm.getInstalledApplications(0).firstOrNull { app ->
            app.packageName.equals(query, true) ||
                pm.getApplicationLabel(app).toString().contains(query, ignoreCase = true)
        } ?: throw IllegalArgumentException("没找到应用：$query")
        val intent = pm.getLaunchIntentForPackage(target.packageName)
            ?: throw IllegalStateException("这个应用没有启动入口")
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        startActivity(intent)
        return JSONObject().put("package", target.packageName)
    }

    private fun buildNotification(): Notification {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            val channel = NotificationChannel(CHANNEL_ID, "NutBot 连接", NotificationManager.IMPORTANCE_LOW)
            manager.createNotificationChannel(channel)
        }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("NutBot 在线")
            .setContentText("助理可以在这台手机上帮你操作")
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setOngoing(true)
            .build()
    }

    /** 后台收到电脑的新回复就发通知；App 在前台时不打扰。 */
    private fun checkNewMessages(server: String, phoneId: String, token: String) {
        if (AppState.foreground) return
        val data = runCatching {
            PhoneApi.panel(server, phoneId, token, "messages", JSONObject().put("limit", 3).put("sid", "main"))
        }.getOrNull() ?: return
        val messages = data.optJSONArray("messages") ?: return
        if (messages.length() == 0) return
        val last = messages.optJSONObject(messages.length() - 1) ?: return
        var message = last
        var title = "小豆"
        var text = last.optString("text").ifEmpty { if (last.optJSONArray("images")?.length() ?: 0 > 0) "发来一张图片" else "" }
        var isDecision = false
        for (index in messages.length() - 1 downTo maxOf(0, messages.length() - 3)) {
            val item = messages.optJSONObject(index) ?: continue
            val roundtable = item.optJSONObject("roundtable") ?: continue
            if (!roundtable.optBoolean("needsUser")) continue
            message = item
            title = "需要你拍板"
            text = "建议：" + roundtable.optString("recommendation").ifEmpty { roundtable.optString("question") }
            isDecision = true
            break
        }
        if (!isDecision && last.optString("role") != "assistant") return
        val id = message.optString("id")
        if (id.isEmpty() || text.isEmpty()) return
        val prefs = getSharedPreferences("nutbot", MODE_PRIVATE)
        if (prefs.getString("lastNotified", "") == id) return
        prefs.edit().putString("lastNotified", id).apply()

        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel("nutbot-messages", "助理消息", NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val intent = Intent(this, WebShellActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("nutbot_route", "session")
            putExtra("nutbot_session", data.optString("sessionId", "main").ifEmpty { "main" })
        }
        val pending = android.app.PendingIntent.getActivity(
            this, 0, intent,
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, "nutbot-messages") else Notification.Builder(this)
        manager.notify(
            77,
            builder
                .setContentTitle(title)
                .setContentText(text.take(60))
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentIntent(pending)
                .setAutoCancel(true)
                .build(),
        )
    }

    /** 后台有待批准的工具调用时，发一条带「允许/拒绝」按钮的高优先级通知。 */
    private fun checkApprovals(server: String, phoneId: String, token: String) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (AppState.foreground) {
            manager.cancel(ApprovalReceiver.APPROVAL_NOTIFY_ID)
            lastApprovalKey = ""
            return
        }
        val data = runCatching {
            PhoneApi.panel(server, phoneId, token, "approvals")
        }.getOrNull() ?: return
        val approvals = data.optJSONArray("approvals") ?: return
        if (approvals.length() == 0) {
            manager.cancel(ApprovalReceiver.APPROVAL_NOTIFY_ID)
            lastApprovalKey = ""
            return
        }
        val item = approvals.optJSONObject(0) ?: return
        val id = item.optString("id")
        val tool = item.optString("tool").ifEmpty { "工具调用" }
        if (id.isEmpty()) return
        val key = "$id:$tool"
        val now = System.currentTimeMillis()
        if (key == lastApprovalKey && now - lastApprovalAt < 60_000) return
        lastApprovalKey = key
        lastApprovalAt = now

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel("nutbot-approval", "工具审批", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        val content = Intent(this, WebShellActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("nutbot_route", "approvals")
        }
        val contentPending = PendingIntent.getActivity(
            this, 0, content,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        fun action(approved: Boolean, label: String): Notification.Action {
            val intent = Intent(this, ApprovalReceiver::class.java).apply {
                putExtra("approvalId", id)
                putExtra("approved", approved)
            }
            val pending = PendingIntent.getBroadcast(
                this,
                id.hashCode() + if (approved) 1 else 2,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            return Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_menu_edit),
                label,
                pending,
            ).build()
        }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, "nutbot-approval")
        } else {
            Notification.Builder(this)
        }
        manager.notify(
            ApprovalReceiver.APPROVAL_NOTIFY_ID,
            builder
                .setContentTitle("需要批准：$tool")
                .setContentText("电脑上的助理请求操作手机；点允许或拒绝，也可以打开 NutBot 处理")
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setPriority(Notification.PRIORITY_HIGH)
                .setContentIntent(contentPending)
                .setAutoCancel(true)
                .addAction(action(true, "允许"))
                .addAction(action(false, "拒绝"))
                .build(),
        )
    }
}
