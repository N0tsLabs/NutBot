package bot.n0ts.phone

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 令牌等敏感字段的本地加密：Android Keystore AES-GCM。
 *
 * 只加密 token/localToken/phoneId/server 四个 key，其它配置保持明文；
 * 旧版本明文值在启动时自动迁移。Keystore 不可用时退化为明文，保证 App 仍能用。
 */
object SecurePrefs {

    private const val PREFS = "nutbot"
    private const val ALIAS = "nutbot-prefs-key"
    private const val PREFIX = "enc:v1:"
    private val SENSITIVE = listOf("token", "localToken", "phoneId", "server")

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun get(context: Context, key: String): String {
        val raw = prefs(context).getString(key, "") ?: ""
        if (!raw.startsWith(PREFIX)) return raw
        return runCatching { decrypt(raw) }.getOrDefault("")
    }

    fun put(context: Context, key: String, value: String) {
        val editor = prefs(context).edit()
        if (value.isEmpty()) {
            editor.remove(key)
        } else {
            val stored = runCatching { encrypt(value) }.getOrElse { value }
            editor.putString(key, stored)
        }
        editor.apply()
    }

    /** 把旧版明文 token 一次性加密写回。 */
    fun migrate(context: Context) {
        val store = prefs(context)
        val editor = store.edit()
        var changed = false
        for (key in SENSITIVE) {
            val raw = store.getString(key, "") ?: ""
            if (raw.isEmpty() || raw.startsWith(PREFIX)) continue
            val encrypted = runCatching { encrypt(raw) }.getOrNull() ?: continue
            editor.putString(key, encrypted)
            changed = true
        }
        if (changed) editor.apply()
    }

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private fun encrypt(value: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        cipher.updateAAD("n0ts-prefs".toByteArray())
        val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
        val body = Base64.encodeToString(cipher.doFinal(value.toByteArray()), Base64.NO_WRAP)
        return "$PREFIX$iv:$body"
    }

    private fun decrypt(raw: String): String {
        val parts = raw.removePrefix(PREFIX).split(":")
        require(parts.size == 2) { "bad secure value" }
        val iv = Base64.decode(parts[0], Base64.NO_WRAP)
        val body = Base64.decode(parts[1], Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, iv))
        cipher.updateAAD("n0ts-prefs".toByteArray())
        return String(cipher.doFinal(body))
    }
}
