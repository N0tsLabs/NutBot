package bot.n0ts.phone

import android.content.Intent
import android.view.LayoutInflater
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.RecyclerView

/** 一条消息：id 用于 DiffUtil，images 是已拼好地址的图片列表。 */
data class Message(
    val id: Long,
    val text: String,
    val me: Boolean,
    val typing: Boolean = false,
    val images: List<String> = emptyList(),
)

class MessageAdapter : RecyclerView.Adapter<RecyclerView.ViewHolder>() {

    companion object {
        private const val TYPE_OTHER = 0
        private const val TYPE_ME = 1
        private const val TYPE_TYPING = 2
        private const val TYPE_IMAGE = 3
    }

    private val items = mutableListOf<Message>()

    class BubbleHolder(val row: android.widget.LinearLayout, val bubble: TextView) : RecyclerView.ViewHolder(row)
    class TypingHolder(row: android.widget.LinearLayout) : RecyclerView.ViewHolder(row)
    class ImageHolder(val row: android.widget.LinearLayout, val image: ImageView, val meta: TextView) : RecyclerView.ViewHolder(row)

    fun submit(next: List<Message>) {
        val diff = DiffUtil.calculateDiff(object : DiffUtil.Callback() {
            override fun getOldListSize() = items.size
            override fun getNewListSize() = next.size
            override fun areItemsTheSame(oldItem: Int, newItem: Int) = items[oldItem].id == next[newItem].id
            override fun areContentsTheSame(oldItem: Int, newItem: Int) = items[oldItem] == next[newItem]
        })
        items.clear()
        items.addAll(next)
        diff.dispatchUpdatesTo(this)
    }

    fun append(message: Message) {
        items.add(message)
        notifyItemInserted(items.size - 1)
    }

    fun removeTyping() {
        val index = items.indexOfFirst { it.typing }
        if (index < 0) return
        items.removeAt(index)
        notifyItemRemoved(index)
    }

    fun lastId(): Long = items.lastOrNull()?.id ?: 0L

    /** 末尾消息的指纹：轮询同步时用来判断有没有新内容。 */
    fun signature(): String = items.lastOrNull()?.let { "${it.text}|${it.images.size}" } ?: ""

    override fun getItemCount() = items.size

    override fun getItemViewType(position: Int): Int {
        val item = items[position]
        return when {
            item.typing -> TYPE_TYPING
            item.images.isNotEmpty() -> TYPE_IMAGE
            item.me -> TYPE_ME
            else -> TYPE_OTHER
        }
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): RecyclerView.ViewHolder {
        val inflater = LayoutInflater.from(parent.context)
        return when (viewType) {
            TYPE_TYPING -> TypingHolder(inflater.inflate(R.layout.item_typing, parent, false).findViewById(R.id.row))
            TYPE_IMAGE -> {
                val view = inflater.inflate(R.layout.item_message_image, parent, false)
                ImageHolder(view.findViewById(R.id.row), view.findViewById(R.id.image), view.findViewById(R.id.image_meta))
            }
            else -> {
                val view = inflater.inflate(R.layout.item_message, parent, false)
                BubbleHolder(view.findViewById(R.id.row), view.findViewById(R.id.bubble))
            }
        }
    }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
        val item = items[position]
        when (holder) {
            is TypingHolder -> Unit
            is ImageHolder -> {
                val url = item.images.first()
                ImageLoader.load(url, holder.image)
                holder.meta.text = item.text
                holder.image.setOnClickListener {
                    val context = holder.image.context
                    val intent = Intent(context, ImageViewerActivity::class.java)
                    intent.putStringArrayListExtra("urls", ArrayList(item.images))
                    intent.putExtra("index", 0)
                    context.startActivity(intent)
                }
            }
            is BubbleHolder -> {
                holder.bubble.text = item.text
                holder.bubble.setBackgroundResource(if (item.me) R.drawable.bubble_me else R.drawable.bubble_other)
                holder.row.gravity = if (item.me) android.view.Gravity.END else android.view.Gravity.START
            }
        }
    }
}
