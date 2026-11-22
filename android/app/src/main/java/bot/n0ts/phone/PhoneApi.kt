package bot.n0ts.phone

import org.json.JSONObject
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
        val url = URL("$server/api/phone/poll?phoneId=$phoneId&token=$token&wait=$waitMs")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = (waitMs + 8000)
            readTimeout = (waitMs + 8000)
        }
        return try {
            val text = conn.inputStream.bufferedReader().use { it.readText() }
            JSONObject(text)
        } catch (err: Exception) {
            JSONObject().put("ok", false).put("error", err.message ?: "网络错误")
        } finally {
            conn.disconnect()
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

    private fun post(url: String, body: JSONObject, token: String?): JSONObject {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 10_000
            readTimeout = 30_000
            setRequestProperty("content-type", "application/json")
            if (token != null) setRequestProperty("authorization", "Bearer $token")
        }
        return try {
            conn.outputStream.use { it.write(body.toString().toByteArray()) }
            val text = conn.inputStream.bufferedReader().use { it.readText() }
            JSONObject(text)
        } catch (err: Exception) {
            JSONObject().put("ok", false).put("error", err.message ?: "网络错误")
        } finally {
            conn.disconnect()
        }
    }
}
