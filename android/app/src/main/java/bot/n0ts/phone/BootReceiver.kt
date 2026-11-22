package bot.n0ts.phone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** 开机 / 升级后自启，避免重启或覆盖安装后「助理联系不上手机」。 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (SecurePrefs.get(context, "token").isNotEmpty()) {
            PhoneConnectionService.start(context)
        }
    }
}
