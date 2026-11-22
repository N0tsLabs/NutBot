package bot.n0ts.phone

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.SweepGradient
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextPaint
import android.text.TextUtils
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import kotlin.math.max
import kotlin.math.min

/**
 * 「灵动岛 + 全屏辉光」：AI 操作手机时，一个 overlay 窗口同时画顶部胶囊和屏幕四边彩色辉光。
 *
 * 只维护一个 View，避免两个窗口的层级/生命周期竞态；窗口不可触摸、不抢焦点，
 * 显示时淡入、结束后淡出，AI 连续操作时通过重置隐藏定时器保持常亮。
 */
object AgentOverlay {

    private const val TAG = "AgentOverlay"

    private val handler = Handler(Looper.getMainLooper())
    private var overlay: GlowView? = null
    private var wm: WindowManager? = null
    private var appContext: Context? = null
    private var hideTask: Runnable? = null
    private var fadeAnim: ValueAnimator? = null
    private var pulseAnim: ValueAnimator? = null

    @Volatile
    var lastText: String = ""
        private set

    @Volatile
    var lastAt: Long = 0L
        private set

    fun canDraw(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)

    /** 跳到系统「显示在其他应用上层」页面，只针对本 App。 */
    fun requestPermission(context: Context) {
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${context.packageName}"),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
            .onFailure { Log.e(TAG, "打开悬浮窗设置失败", it) }
    }

    /**
     * 显示/更新胶囊；sticky 时不自动消失（AI 连续操作期间保持）。
     * 每次调用都会把隐藏倒计时重置，所以一串 phone_* 命令看起来是连续的。
     */
    fun show(context: Context, text: String, sticky: Boolean = false) {
        if (!canDraw(context)) {
            Log.w(TAG, "没有悬浮窗权限，跳过：$text")
            return
        }
        appContext = context.applicationContext
        lastText = text
        lastAt = System.currentTimeMillis()
        handler.post {
            val ctx = appContext ?: return@post
            val view = ensureView(ctx)
            view.text = text
            view.visibility = View.VISIBLE
            hideTask?.let { handler.removeCallbacks(it) }
            hideTask = null
            if (view.alpha < 0.99f) fadeTo(1f, 180L) { startPulse() } else startPulse()
            if (!sticky) scheduleHide(2600L)
        }
    }

    fun hideSoon(delayMs: Long = 1200) {
        handler.post { scheduleHide(max(0L, delayMs)) }
    }

    fun hide() {
        handler.post { fadeOut() }
    }

    private fun scheduleHide(delayMs: Long) {
        hideTask?.let { handler.removeCallbacks(it) }
        hideTask = Runnable { fadeOut() }
        handler.postDelayed(hideTask!!, delayMs)
    }

    private fun ensureView(ctx: Context): GlowView {
        overlay?.let { return it }
        val manager = wm ?: (ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager).also { wm = it }
        val view = GlowView(ctx).apply { alpha = 0f }
        runCatching { manager.addView(view, layoutParams()) }
            .onFailure { Log.e(TAG, "addView failed", it) }
        overlay = view
        return view
    }

    private fun fadeOut() {
        hideTask = null
        val view = overlay ?: return
        fadeTo(0f, 420L) { removeNow() }
    }

    private fun removeNow() {
        val view = overlay ?: return
        overlay = null
        hideTask?.let { handler.removeCallbacks(it) }
        hideTask = null
        stopPulse()
        runCatching { wm?.removeViewImmediate(view) }
        view.alpha = 0f
    }

    private fun fadeTo(target: Float, duration: Long, onEnd: (() -> Unit)? = null) {
        val view = overlay ?: return
        fadeAnim?.cancel()
        if (kotlin.math.abs(view.alpha - target) < 0.01f) {
            view.alpha = target
            onEnd?.invoke()
            return
        }
        fadeAnim = ValueAnimator.ofFloat(view.alpha, target).apply {
            this.duration = duration
            interpolator = DecelerateInterpolator()
            addUpdateListener { view.alpha = it.animatedValue as Float }
            addListener(object : AnimatorListenerAdapter() {
                private var canceled = false
                override fun onAnimationCancel(animation: Animator) {
                    canceled = true
                }

                override fun onAnimationEnd(animation: Animator) {
                    if (!canceled) onEnd?.invoke()
                }
            })
            start()
        }
    }

    /** 辉光轻微呼吸，像素级动画只改一个 float，开销很小。 */
    private fun startPulse() {
        if (pulseAnim?.isRunning == true) return
        pulseAnim = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1600L
            repeatMode = ValueAnimator.REVERSE
            repeatCount = ValueAnimator.INFINITE
            addUpdateListener {
                overlay?.pulse = it.animatedValue as Float
                overlay?.invalidate()
            }
            start()
        }
    }

    private fun stopPulse() {
        pulseAnim?.cancel()
        pulseAnim = null
    }

    private fun layoutParams(): WindowManager.LayoutParams =
        WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            else WindowManager.LayoutParams.TYPE_PHONE,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 0
            y = 0
        }

    /** 自绘视图：四边扫掠渐变辉光 + 顶部居中胶囊。 */
    private class GlowView(context: Context) : View(context) {

        var text: String = ""
        var pulse: Float = 0.35f

        private val density = resources.displayMetrics.density
        private val pillHeight = dp(34f)
        private val pillRadius = pillHeight / 2f
        private val pillPadding = dp(14f)
        private val dotRadius = dp(3.5f)
        private val dotGap = dp(8f)

        private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        private val pillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = Color.parseColor("#E6111113")
        }
        private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = dp(1f)
            color = Color.parseColor("#33FFFFFF")
        }
        private val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#2997FF")
        }
        private val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#F5F5F7")
            textSize = dp(13f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        }
        private val pillRect = RectF()
        private val glowRect = RectF()

        private var shaderWidth = 0
        private var shaderHeight = 0
        private var sweep: SweepGradient? = null

        private val statusBarHeight: Int by lazy {
            val id = resources.getIdentifier("status_bar_height", "dimen", "android")
            if (id > 0) resources.getDimensionPixelSize(id) else dp(24f).toInt()
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val w = width.toFloat()
            val h = height.toFloat()
            if (w <= 0f || h <= 0f) return
            drawGlow(canvas, w, h)
            drawPill(canvas, w)
        }

        /** 同心圆角描边 + 扫掠渐变：四边颜色不同，由外向内淡出。 */
        private fun drawGlow(canvas: Canvas, w: Float, h: Float) {
            val shader = ensureShader(w, h)
            glowPaint.shader = shader
            val depth = dp(34f) * (0.9f + 0.18f * pulse)
            val radius = dp(22f)
            val steps = 7
            for (index in 0 until steps) {
                val t = index / (steps - 1f)
                val alpha = (170f * (1f - t) * (1f - t) * (0.72f + 0.28f * pulse)).toInt()
                if (alpha <= 0) continue
                glowPaint.alpha = min(255, alpha)
                glowPaint.strokeWidth = dp(1.2f) + depth * t
                val inset = -dp(4f) + depth * t
                glowRect.set(inset, inset, w - inset, h - inset)
                canvas.drawRoundRect(glowRect, radius, radius, glowPaint)
            }
            glowPaint.alpha = 255
            glowPaint.shader = null
        }

        private fun ensureShader(w: Float, h: Float): SweepGradient {
            val iw = w.toInt()
            val ih = h.toInt()
            sweep?.let { if (shaderWidth == iw && shaderHeight == ih) return it }
            shaderWidth = iw
            shaderHeight = ih
            return SweepGradient(
                w / 2f,
                h / 2f,
                intArrayOf(
                    Color.parseColor("#2997FF"),
                    Color.parseColor("#8B5CF6"),
                    Color.parseColor("#FF375F"),
                    Color.parseColor("#FF9F0A"),
                    Color.parseColor("#2997FF"),
                ),
                floatArrayOf(0f, 0.28f, 0.52f, 0.76f, 1f),
            ).also { sweep = it }
        }

        private fun drawPill(canvas: Canvas, w: Float) {
            val maxTextWidth = max(dp(120f), w - dp(96f))
            val shown = TextUtils.ellipsize(
                text.ifEmpty { "AI 正在操作手机" },
                textPaint,
                maxTextWidth,
                TextUtils.TruncateAt.END,
            ).toString()
            val textWidth = textPaint.measureText(shown)
            val contentWidth = dotRadius * 2f + dotGap + textWidth
            val pillWidth = min(w - dp(24f), contentWidth + pillPadding * 2f)
            val left = (w - pillWidth) / 2f
            val top = statusBarHeight + dp(10f)
            pillRect.set(left, top, left + pillWidth, top + pillHeight)

            canvas.drawRoundRect(pillRect, pillRadius, pillRadius, pillPaint)
            canvas.drawRoundRect(pillRect, pillRadius, pillRadius, strokePaint)

            val centerY = top + pillHeight / 2f
            dotPaint.alpha = ((0.55f + 0.45f * pulse) * 255f).toInt().coerceIn(0, 255)
            canvas.drawCircle(left + pillPadding + dotRadius, centerY, dotRadius, dotPaint)

            textPaint.alpha = 255
            val baseline = centerY - (textPaint.descent() + textPaint.ascent()) / 2f
            canvas.drawText(shown, left + pillPadding + dotRadius * 2f + dotGap, baseline, textPaint)
        }

        private fun dp(value: Float): Float = value * density
    }
}
