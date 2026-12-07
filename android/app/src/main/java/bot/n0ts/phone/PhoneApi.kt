package bot.n0ts.phone

import android.security.NetworkSecurityPolicy
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** 手机和 Harness 之间唯一的通道：HTTP 长轮询。 */
object PhoneApi {

    fun pair(server: String, code: String, name: String, model: String, deviceKey: String = ""): JSONObject {
        val body = JSONObject()
            .put("code", code)
            .put("name", name)
            .put("model", model)
            .put("deviceKey", deviceKey)
            .put("capabilities", listOf("tree", "click", "text", "swipe", "key", "launch", "current", "screenshot"))
        return post("$server/api/phone/pair", body, null)
    }

    /** 手机面板：概览 / 模型 / 设备 / 策略（令牌鉴权，单机模式也可用）。 */
    fun panel(server: String, phoneId: String, token: String, action: String, extra: JSONObject? = null): JSONObject {
        val body = JSONObject()
            .put("phoneId", phoneId)
            .put("token", token)
            .put("action", action)
        extra?.keys()?.forEach { key -> body.put(key, extra.get(key)) }
        return post("$server/api/phone/panel", body, null)
    }

    /** 长轮询领命令；没命令时服务端会挂住最多 20 秒。 */
    /** 手机渠道：发一句话，回复由电脑上的同一个助理产生。 */
    fun chat(server: String, phoneId: String, token: String, text: String): JSONObject {
        val body = JSONObject()
            .put("phoneId", phoneId)
            .put("token", token)
            .put("text", text)
        return post("$server/api/phone/inbound", body, null)
    }

    fun poll(server: String, phoneId: String, token: String, waitMs: Int = 20000): JSONObject {
        return try {
            val url = URL("$server/api/phone/poll?phoneId=$phoneId&token=$token&wait=$waitMs")
            val conn = openConnection(url).apply {
                requestMethod = "GET"
                connectTimeout = (waitMs + 8000)
                readTimeout = (waitMs + 8000)
            }
            try {
                val text = conn.inputStream.bufferedReader().use { it.readText() }
                JSONObject(text)
            } finally {
                conn.disconnect()
            }
        } catch (err: Exception) {
            JSONObject().put("ok", false).put("error", err.message ?: "网络错误")
        }
    }

    fun result(server: String, phoneId: String, token: String, commandId: String, ok: Boolean, result: JSONObject?, error: String?): JSONObject {
        val body = JSONObject()
            .put("phoneId", phoneId)
            .put("token", token)
            .put("commandId", commandId)
            .put("ok", ok)
            .put("result", result ?: JSONObject())
            .put("error", error)
        return post("$server/api/phone/result", body, null)
    }

    private fun openConnection(url: URL): HttpURLConnection {
        // NetworkSecurityPolicy 与 network_security_config.xml 保持一致；
        // 提前拦截能给出可操作的错误，而不是一个笼统的 CLEARTEXT_NOT_PERMITTED。
        if (url.protocol.equals("http", ignoreCase = true)
            && !NetworkSecurityPolicy.getInstance().isCleartextTrafficPermitted(url.host)
        ) {
            throw IOException("Android 只允许本机 127.0.0.1 使用 HTTP；连接局域网/公网主机请使用 HTTPS")
        }
        return url.openConnection() as HttpURLConnection
    }

    private fun post(url: String, body: JSONObject, token: String?): JSONObject {
        return try {
            val conn = openConnection(URL(url)).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 10_000
                readTimeout = 30_000
                setRequestProperty("content-type", "application/json")
                if (token != null) setRequestProperty("authorization", "Bearer $token")
            }
            try {
                conn.outputStream.use { it.write(body.toString().toByteArray()) }
                val text = conn.inputStream.bufferedReader().use { it.readText() }
                JSONObject(text)
            } finally {
                conn.disconnect()
            }
        } catch (err: Exception) {
            JSONObject().put("ok", false).put("error", err.message ?: "网络错误")
        }
    }
}
