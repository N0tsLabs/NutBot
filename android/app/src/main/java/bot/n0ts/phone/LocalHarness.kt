package bot.n0ts.phone

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** 跟手机本地 harness（127.0.0.1:17890）说话的最小客户端。 */
object LocalHarness {

    private const val BASE = "http://127.0.0.1:17890"

    fun token(context: Context): String = SecurePrefs.get(context, "localToken")

    /** 本地内核初始化后 token 写在 harness.json 里，读出来缓存。 */
    fun ensureToken(context: Context): String {
        // 重新加入集群/初始化会换 uiToken；以 harness.json 为准，不能一直用旧缓存。
        val file = java.io.File(NodeRuntime.root(context), "home/harness.json")
        val value = runCatching { JSONObject(file.readText()).optString("uiToken") }.getOrDefault("")
        if (value.isNotEmpty()) {
            saveToken(context, value)
            return value
        }
        return token(context)
    }

    fun saveToken(context: Context, value: String) {
        SecurePrefs.put(context, "localToken", value)
    }

    fun get(path: String): String = request("GET", path, null)

    fun getWithToken(context: Context, path: String): String = request("GET", path, null, token(context))

    fun post(path: String, body: JSONObject): String = request("POST", path, body.toString())

    fun postWithToken(context: Context, path: String, body: JSONObject): String =
        request("POST", path, body.toString(), token(context))

    fun deleteWithToken(context: Context, path: String): String =
        request("DELETE", path, null, token(context))

    private fun request(method: String, path: String, body: String?, bearer: String = ""): String = runCatching {
        val conn = (URL(BASE + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 4000
            readTimeout = 60000
            setRequestProperty("content-type", "application/json")
            if (bearer.isNotEmpty()) setRequestProperty("authorization", "Bearer $bearer")
        }
        if (body != null) {
            conn.doOutput = true
            conn.outputStream.use { it.write(body.toByteArray()) }
        }
        val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
        stream?.bufferedReader()?.use { it.readText() } ?: ""
    }.getOrElse { "ERR ${it.message}" }

    fun putWithToken(context: Context, path: String, body: JSONObject): String =
        request("PUT", path, body.toString(), token(context))

    /** 用自定义供应商写入模型并设为默认（本地内核认 catalog 形状，不能直接塞 model）。 */
    fun configureModel(context: Context, baseURL: String, model: String, apiKey: String): String {
        val provider = JSONObject()
            .put("id", "custom_phone")
            .put("name", "自定义")
            .put("baseURL", baseURL)
            .put("kind", "openai")
            .put("custom", true)
            .put("apiKey", apiKey)
            .put(
                "models",
                org.json.JSONArray().put(JSONObject().put("id", model).put("name", model)),
            )
        val body = JSONObject().put("provider", provider).put("model", model)
        return putWithToken(context, "/api/models", body)
    }

    /**
     * 本地模式：把自己配给自己，phone_* 工具才能落到这台手机上。
     *
     * 注意：手机控制服务必须连本机内核（127.0.0.1），不是集群服务器。
     * 已配对且内核里还有这台手机时直接复用，避免每次启动都重新配对、把服务打断。
     */
    fun selfPair(context: Context): Boolean {
        val token = ensureToken(context)
        if (token.isEmpty()) return false
        SecurePrefs.put(context, "server", "http://127.0.0.1:17890")
        val existingId = SecurePrefs.get(context, "phoneId")
        val existingToken = SecurePrefs.get(context, "token")
        if (existingId.isNotEmpty() && existingToken.isNotEmpty()) {
            val reuse = runCatching {
                val status = JSONObject(getWithToken(context, "/api/phone/status"))
                val phones = status.optJSONArray("phones") ?: org.json.JSONArray()
                (0 until phones.length()).any { phones.optJSONObject(it)?.optString("id") == existingId }
            }.getOrDefault(false)
            if (reuse) {
                context.getSharedPreferences("nutbot", Context.MODE_PRIVATE).edit()
                    .putBoolean("useLocal", true)
                    .apply()
                return true
            }
        }
        return runCatching {
            val start = JSONObject(postWithToken(context, "/api/phone/pair/start", JSONObject()))
            val code = start.optString("code")
            if (code.isEmpty()) return false
            val deviceKey = android.provider.Settings.Secure.getString(
                context.contentResolver,
                android.provider.Settings.Secure.ANDROID_ID,
            ) ?: ""
            val paired = JSONObject(
                post(
                    "/api/phone/pair",
                    JSONObject()
                        .put("code", code)
                        .put("name", android.os.Build.MODEL)
                        .put("model", android.os.Build.MODEL)
                        .put("deviceKey", deviceKey),
                ),
            )
            val phoneId = paired.optString("phoneId")
            val phoneToken = paired.optString("token")
            if (phoneId.isEmpty() || phoneToken.isEmpty()) return false
            SecurePrefs.put(context, "phoneId", phoneId)
            SecurePrefs.put(context, "token", phoneToken)
            context.getSharedPreferences("nutbot", Context.MODE_PRIVATE).edit()
                .putBoolean("useLocal", true)
                .apply()
            true
        }.getOrDefault(false)
    }

    /** 首次初始化：写入名字与模型，成功后记住 uiToken。 */
    fun initialize(context: Context, name: String, baseURL: String, model: String, apiKey: String): String {
        val modelConfig = JSONObject()
            .put("provider", "custom")
            .put("providerName", "自定义")
            .put("apiKey", apiKey)
            .put("model", model)
            .put("baseURL", baseURL)
            .put("kind", "openai")
        val body = JSONObject()
            .put("name", name)
            .put("deviceName", android.os.Build.MODEL)
            .put("model", modelConfig)
        val response = post("/api/harness/init", body)
        runCatching {
            val json = JSONObject(response)
            val token = json.optString("uiToken")
            if (token.isNotEmpty()) saveToken(context, token)
        }
        return response
    }
}
