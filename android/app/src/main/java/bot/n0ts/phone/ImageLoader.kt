package bot.n0ts.phone

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.widget.ImageView
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** 极简图片加载：内存缓存 + 后台线程 + 完成回调。 */
object ImageLoader {
    private val cache = object : LruCache<String, Bitmap>(16 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }
    private val pool = Executors.newFixedThreadPool(3)
    private val main = Handler(Looper.getMainLooper())

    fun load(url: String, view: ImageView, onDone: ((Boolean) -> Unit)? = null) {
        view.tag = url
        cache.get(url)?.let {
            view.setImageBitmap(it)
            onDone?.invoke(true)
            return
        }
        pool.execute {
            val bitmap = runCatching {
                val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 10_000
                    readTimeout = 20_000
                }
                conn.inputStream.use { BitmapFactory.decodeStream(it) }
            }.getOrNull()
            if (bitmap == null) {
                main.post { onDone?.invoke(false) }
                return@execute
            }
            cache.put(url, bitmap)
            main.post {
                if (view.tag == url) {
                    view.setImageBitmap(bitmap)
                    onDone?.invoke(true)
                }
            }
        }
    }
}
