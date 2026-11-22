package bot.n0ts.phone

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Matrix
import android.graphics.drawable.Drawable
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import androidx.appcompat.widget.AppCompatImageView
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * 可缩放图片：
 * - 单击退出（查看器的习惯）
 * - 双击在 1x / 2.5x 之间切换
 * - 双指缩放（以手指为中心）
 * - 放大后拖动平移，带边界；小图自动居中
 * - 未放大时左右滑切换上一张/下一张
 */
class ZoomImageView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : AppCompatImageView(context, attrs) {

    private val matrix = Matrix()
    private var baseScale = 1f
    private var currentScale = 1f

    var onExit: (() -> Unit)? = null
    var onSwipe: ((Int) -> Unit)? = null

    private val scaleDetector = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScaleBegin(detector: ScaleGestureDetector): Boolean = true

        override fun onScale(detector: ScaleGestureDetector): Boolean {
            val factor = detector.scaleFactor.coerceIn(0.8f, 1.25f)
            val target = (currentScale * factor).coerceIn(baseScale * 0.9f, baseScale * 6f)
            val applied = target / currentScale
            currentScale = target
            matrix.postScale(applied, applied, detector.focusX, detector.focusY)
            clamp()
            imageMatrix = matrix
            return true
        }
    })

    private val gestureDetector = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent): Boolean = true

        override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
            onExit?.invoke()
            return true
        }

        override fun onDoubleTap(e: MotionEvent): Boolean {
            val target = if (isZoomed()) baseScale else baseScale * 2.5f
            animateScale(target, e.x, e.y)
            return true
        }

        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, distanceX: Float, distanceY: Float): Boolean {
            if (scaleDetector.isInProgress || !isZoomed()) return false
            matrix.postTranslate(-distanceX, -distanceY)
            clamp()
            imageMatrix = matrix
            return true
        }

        override fun onFling(e1: MotionEvent?, e2: MotionEvent, velocityX: Float, velocityY: Float): Boolean {
            if (e1 == null || isZoomed()) return false
            val dx = e2.x - e1.x
            if (abs(dx) > 80 && abs(velocityX) > 500) {
                onSwipe?.invoke(if (dx < 0) 1 else -1)
                return true
            }
            return false
        }
    })

    init {
        scaleType = ScaleType.MATRIX
    }

    override fun setImageDrawable(drawable: Drawable?) {
        super.setImageDrawable(drawable)
        post { fitCenter() }
    }

    fun fitCenter() {
        val d = drawable ?: return
        val vw = width.toFloat()
        val vh = height.toFloat()
        if (vw <= 0 || vh <= 0) return
        val iw = d.intrinsicWidth.toFloat()
        val ih = d.intrinsicHeight.toFloat()
        if (iw <= 0 || ih <= 0) return
        val scale = min(vw / iw, vh / ih)
        baseScale = scale
        currentScale = scale
        matrix.reset()
        matrix.postScale(scale, scale)
        matrix.postTranslate((vw - iw * scale) / 2f, (vh - ih * scale) / 2f)
        imageMatrix = matrix
    }

    private fun animateScale(target: Float, focusX: Float, focusY: Float) {
        val from = currentScale
        ValueAnimator.ofFloat(from, target).apply {
            duration = 180
            addUpdateListener { animator ->
                val value = animator.animatedValue as Float
                val factor = value / currentScale
                currentScale = value
                matrix.postScale(factor, factor, focusX, focusY)
                clamp()
                imageMatrix = matrix
            }
            start()
        }
    }

    private fun clamp() {
        val d = drawable ?: return
        val rect = android.graphics.RectF(0f, 0f, d.intrinsicWidth.toFloat(), d.intrinsicHeight.toFloat())
        matrix.mapRect(rect)
        val vw = width.toFloat()
        val vh = height.toFloat()
        var dx = 0f
        var dy = 0f
        if (rect.width() <= vw) dx = (vw - rect.width()) / 2f - rect.left
        else if (rect.left > 0) dx = -rect.left
        else if (rect.right < vw) dx = vw - rect.right
        if (rect.height() <= vh) dy = (vh - rect.height()) / 2f - rect.top
        else if (rect.top > 0) dy = -rect.top
        else if (rect.bottom < vh) dy = vh - rect.bottom
        if (dx != 0f || dy != 0f) matrix.postTranslate(dx, dy)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        fitCenter()
    }

    @Suppress("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        scaleDetector.onTouchEvent(event)
        gestureDetector.onTouchEvent(event)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> parent?.requestDisallowInterceptTouchEvent(true)
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> parent?.requestDisallowInterceptTouchEvent(false)
        }
        return true
    }

    fun resetZoom() = fitCenter()
    fun isZoomed(): Boolean = currentScale > baseScale * 1.05f
    fun maxScaleLimit(): Float = baseScale * 6f
}
