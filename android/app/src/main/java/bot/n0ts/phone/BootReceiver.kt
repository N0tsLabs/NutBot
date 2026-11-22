package bot.n0ts.phone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** 开机自启，避免重启后「助理联系不上手机」。 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = context.getSharedPreferences("nutbot", Context.MODE_PRIVATE)
        if (!prefs.getString("token", "").isNullOrEmpty()) {
            PhoneConnectionService.start(context)
        }
    }
}
