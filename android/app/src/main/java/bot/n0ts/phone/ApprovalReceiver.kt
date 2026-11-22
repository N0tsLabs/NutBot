package bot.n0ts.phone

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject

/** 通知栏上的「允许 / 拒绝」按钮：不用打开 App 也能处理工具审批。 */
class ApprovalReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val approvalId = intent.getStringExtra("approvalId") ?: return
        val approved = intent.getBooleanExtra("approved", false)
        context.getSystemService(NotificationManager::class.java)?.cancel(APPROVAL_NOTIFY_ID)
        val prefs = context.getSharedPreferences("nutbot", Context.MODE_PRIVATE)
        val server = prefs.getString("server", "") ?: ""
        val phoneId = prefs.getString("phoneId", "") ?: ""
        val token = prefs.getString("token", "") ?: ""
        if (server.isEmpty() || phoneId.isEmpty() || token.isEmpty()) return
        Thread {
            runCatching {
                PhoneApi.panel(
                    server,
                    phoneId,
                    token,
                    "approve",
                    JSONObject().put("id", approvalId).put("approved", approved).put("scope", "once"),
                )
            }
        }.start()
    }

    companion object {
        const val APPROVAL_NOTIFY_ID = 42
    }
}
