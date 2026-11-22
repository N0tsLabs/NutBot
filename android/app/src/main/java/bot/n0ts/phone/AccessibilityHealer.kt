package bot.n0ts.phone

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Settings

/**
 * 无障碍自愈：Android 崩溃/被强杀后会摘掉无障碍，普通用户只能手动去设置里点。
 * 只要用一次 adb 授予 WRITE_SECURE_SETTINGS，App 就能自己把这行设置写回去。
 *
 * 一次性授权命令（插着 USB 时执行一次即可，重启不失效）：
 *   adb shell pm grant bot.n0ts.phone android.permission.WRITE_SECURE_SETTINGS
 */
object AccessibilityHealer {

    private fun component(context: Context): String =
        "${context.packageName}/${PhoneAccessibilityService::class.java.name}"

    fun canWrite(context: Context): Boolean =
        context.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

    fun isEnabled(context: Context): Boolean {
        val raw = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        return raw.split(':').any { it.equals(component(context), ignoreCase = true) }
    }

    /** 尝试把无障碍服务重新写回系统设置；成功返回 true。 */
    fun ensure(context: Context): Boolean {
        if (!canWrite(context)) return false
        val component = component(context)
        val resolver = context.contentResolver
        val raw = Settings.Secure.getString(resolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
        val services = raw.split(':').filter { it.isNotBlank() }.toMutableList()
        if (services.none { it.equals(component, ignoreCase = true) }) {
            services.add(component)
            Settings.Secure.putString(
                resolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
                services.joinToString(":"),
            )
        }
        Settings.Secure.putInt(resolver, Settings.Secure.ACCESSIBILITY_ENABLED, 1)
        return true
    }
}
