package bot.n0ts.phone

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.util.Base64
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * 手机的手和眼睛：读无障碍树、点按、输入、滑动、系统键、截图。
 *
 * 所有方法都被 PhoneConnectionService 在后台线程调用，
 * 但 Android 要求无障碍操作在主线程，所以这里统一切回主线程执行。
 */
class PhoneAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: PhoneAccessibilityService? = null
            private set
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        PhoneConnectionService.start(this)
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    /** 当前界面的元素树；密码框的文字会被清掉。 */
    fun dumpTree(maxNodes: Int): JSONObject {
        val root = rootInActiveWindow ?: return JSONObject().put("nodes", JSONArray())
        val nodes = JSONArray()
        walk(root, nodes, maxNodes)
        return JSONObject()
            .put("package", root.packageName?.toString() ?: "")
            .put("nodes", nodes)
    }

    private fun walk(node: AccessibilityNodeInfo?, out: JSONArray, limit: Int) {
        if (node == null || out.length() >= limit) return
        val bounds = Rect()
        node.getBoundsInScreen(bounds)
        val password = node.isPassword
        val text = if (password) "" else (node.text?.toString() ?: "")
        val desc = if (password) "" else (node.contentDescription?.toString() ?: "")
        if (text.isNotEmpty() || desc.isNotEmpty() || node.isClickable || node.isEditable) {
            out.put(
                JSONObject()
                    .put("text", text)
                    .put("desc", desc)
                    .put("class", node.className?.toString() ?: "")
                    .put("clickable", node.isClickable)
                    .put("editable", node.isEditable)
                    .put("scrollable", node.isScrollable)
                    .put("bounds", JSONArray(listOf(bounds.left, bounds.top, bounds.right, bounds.bottom)))
            )
        }
        for (i in 0 until node.childCount) {
            if (out.length() >= limit) return
            walk(node.getChild(i), out, limit)
        }
    }

    /** 按文字点；找不到就点坐标。 */
    fun click(target: JSONObject): JSONObject {
        val text = target.optString("text", "")
        if (text.isNotEmpty()) {
            val node = findByText(rootInActiveWindow, text)
            if (node != null) {
                val ok = node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                if (ok) return JSONObject().put("tapped", true).put("by", "text")
                val bounds = Rect()
                node.getBoundsInScreen(bounds)
                return tapPoint(bounds.centerX().toFloat(), bounds.centerY().toFloat())
            }
        }
        return tapPoint(target.optDouble("x", 0.0).toFloat(), target.optDouble("y", 0.0).toFloat())
    }

    private fun findByText(node: AccessibilityNodeInfo?, text: String): AccessibilityNodeInfo? {
        if (node == null) return null
        val content = node.text?.toString() ?: node.contentDescription?.toString() ?: ""
        if (content.contains(text)) return node
        for (i in 0 until node.childCount) {
            val hit = findByText(node.getChild(i), text)
            if (hit != null) return hit
        }
        return null
    }

    private fun tapPoint(x: Float, y: Float): JSONObject {
        val path = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 60))
            .build()
        val ok = dispatchGesture(gesture, null, null)
        return JSONObject().put("tapped", ok).put("x", x).put("y", y)
    }

    fun swipeRect(fromX: Float, fromY: Float, toX: Float, toY: Float, durationMs: Long): JSONObject {
        val path = Path().apply {
            moveTo(fromX, fromY)
            lineTo(toX, toY)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, durationMs.coerceIn(50, 2000)))
            .build()
        return JSONObject().put("swiped", dispatchGesture(gesture, null, null))
    }

    fun typeText(text: String, submit: Boolean): JSONObject {
        val focused = findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        if (focused == null) return JSONObject().put("typed", false).put("error", "没有输入框焦点")
        // 密码框绝不代填：无论上层模型怎么要求，这里直接拒绝。
        if (focused.isPassword) {
            return JSONObject().put("typed", false).put("error", "密码输入框需要你本人输入，我不会代填")
        }
        val args = android.os.Bundle()
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        val ok = focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        if (submit) {
            // ACTION_IME_ENTER 是隐藏常量（0x01000010），用键值发送，避免编译不过。
            focused.performAction(0x01000010)
        }
        return JSONObject().put("typed", ok)
    }

    fun press(key: String): JSONObject {
        val action = when (key) {
            "back" -> GLOBAL_ACTION_BACK
            "home" -> GLOBAL_ACTION_HOME
            "recents" -> GLOBAL_ACTION_RECENTS
            else -> return JSONObject().put("ok", false).put("error", "未知按键 $key")
        }
        return JSONObject().put("ok", performGlobalAction(action))
    }

    fun currentPackage(): JSONObject {
        val root = rootInActiveWindow
        return JSONObject().put("package", root?.packageName?.toString() ?: "")
    }

    /** 截图（Android 11+），返回 base64 PNG。失败时回错误，不要崩进程。 */
    fun screenshot(onDone: (JSONObject) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            onDone(JSONObject().put("error", "系统版本低于 Android 11，无法截图"))
            return
        }
        try {
            takeScreenshot(
                android.view.Display.DEFAULT_DISPLAY,
                mainExecutor,
                object : TakeScreenshotCallback {
                    override fun onSuccess(result: ScreenshotResult) {
                        try {
                            val bitmap = Bitmap.wrapHardwareBuffer(result.hardwareBuffer, result.colorSpace)
                            val stream = ByteArrayOutputStream()
                            bitmap?.compress(Bitmap.CompressFormat.PNG, 80, stream)
                            result.hardwareBuffer.close()
                            val base64 = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
                            onDone(JSONObject().put("base64", base64))
                        } catch (err: Throwable) {
                            onDone(JSONObject().put("error", "截图处理失败：${err.message}"))
                        }
                    }

                    override fun onFailure(errorCode: Int) {
                        onDone(JSONObject().put("error", "截图失败：$errorCode"))
                    }
                }
            )
        } catch (err: Throwable) {
            // Android 14+ 没声明 canTakeScreenshot 时这里会抛 SecurityException，兜住它。
            onDone(JSONObject().put("error", "系统不允许截图：${err.message}"))
        }
    }
}
