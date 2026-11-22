package bot.n0ts.phone

import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/** 全屏看图：左右滑切换、双指缩放、拖动、双击放大、点击关闭按钮退出。 */
class ImageViewerActivity : AppCompatActivity() {

    private lateinit var zoom: ZoomImageView
    private lateinit var progress: ProgressBar
    private lateinit var counter: TextView
    private var urls: List<String> = emptyList()
    private var index = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        urls = intent.getStringArrayListExtra("urls") ?: listOfNotNull(intent.getStringExtra("url"))
        if (urls.isEmpty()) return finish()
        index = intent.getIntExtra("index", 0).coerceIn(0, urls.size - 1)

        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        zoom = ZoomImageView(this).apply {
            onSwipe = { direction -> switchTo(index + direction) }
            onExit = { finish() }
        }
        root.addView(zoom, FrameLayout.LayoutParams(-1, -1))

        progress = ProgressBar(this).apply {
            visibility = View.VISIBLE
            indeterminateTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#2997ff"))
        }
        root.addView(progress, FrameLayout.LayoutParams(dp(42), dp(42)).apply { gravity = Gravity.CENTER })

        counter = TextView(this).apply {
            setTextColor(Color.parseColor("#a1a1a6"))
            textSize = 12f
            setPadding(dp(12), dp(6), dp(12), dp(6))
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(Color.parseColor("#CC1d1d1f"))
            }
        }
        root.addView(counter, FrameLayout.LayoutParams(-2, -2).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            topMargin = dp(24)
        })

        val close = TextView(this).apply {
            text = "×"
            textSize = 24f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setOnClickListener { finish() }
            background = android.graphics.drawable.GradientDrawable().apply {
                shape = android.graphics.drawable.GradientDrawable.OVAL
                setColor(Color.parseColor("#661d1d1f"))
            }
        }
        root.addView(close, FrameLayout.LayoutParams(dp(40), dp(40)).apply {
            gravity = Gravity.TOP or Gravity.END
            topMargin = dp(20)
            marginEnd = dp(20)
        })

        val save = TextView(this).apply {
            text = "保存"
            textSize = 13f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(dp(16), dp(8), dp(16), dp(8))
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(16).toFloat()
                setColor(Color.parseColor("#CC1d1d1f"))
            }
            setOnClickListener { saveCurrent() }
        }
        root.addView(save, FrameLayout.LayoutParams(-2, -2).apply {
            gravity = Gravity.BOTTOM or Gravity.END
            bottomMargin = dp(28)
            marginEnd = dp(20)
        })

        setContentView(root)
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, false)
        androidx.core.view.WindowInsetsControllerCompat(window, root).apply {
            hide(androidx.core.view.WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        showCurrent()
    }

    private fun showCurrent() {
        counter.text = if (urls.size > 1) "${index + 1} / ${urls.size}" else ""
        counter.visibility = if (urls.size > 1) View.VISIBLE else View.GONE
        progress.visibility = View.VISIBLE
        ImageLoader.load(urls[index], zoom) { ok ->
            progress.visibility = View.GONE
            if (ok) zoom.fitCenter()
        }
    }

    private fun switchTo(target: Int) {
        if (zoom.isZoomed()) return
        if (target !in urls.indices) return
        index = target
        zoom.setImageDrawable(null)
        showCurrent()
    }

    override fun onBackPressed() {
        finish()
    }

    /** 把当前图片存进系统相册。 */
    private fun saveCurrent() {
        val url = urls.getOrNull(index) ?: return
        Thread {
            val bitmap = runCatching {
                val conn = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 10_000
                    readTimeout = 20_000
                }
                conn.inputStream.use { android.graphics.BitmapFactory.decodeStream(it) }
            }.getOrNull()
            if (bitmap == null) {
                runOnUiThread { android.widget.Toast.makeText(this, "保存失败", android.widget.Toast.LENGTH_SHORT).show() }
                return@Thread
            }
            val values = android.content.ContentValues().apply {
                put(android.provider.MediaStore.Images.Media.DISPLAY_NAME, "nutbot-${System.currentTimeMillis()}.png")
                put(android.provider.MediaStore.Images.Media.MIME_TYPE, "image/png")
                put(android.provider.MediaStore.Images.Media.RELATIVE_PATH, "Pictures/NutBot")
            }
            val uri = contentResolver.insert(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
            val ok = uri != null && runCatching {
                contentResolver.openOutputStream(uri!!)?.use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
                true
            }.getOrDefault(false)
            runOnUiThread {
                android.widget.Toast.makeText(this, if (ok) "已保存到相册" else "保存失败", android.widget.Toast.LENGTH_SHORT).show()
            }
        }.start()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
