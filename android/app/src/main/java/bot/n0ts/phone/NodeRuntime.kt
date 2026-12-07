package bot.n0ts.phone

import android.content.Context
import java.io.File

/**
 * 内嵌 Node 运行时：首次启动把 assets/node 解压到 files/runtime，
 * 之后用 ProcessBuilder 直接跑 node（应用私有目录里执行在本机已验证可行）。
 */
object NodeRuntime {

    private const val VERSION = "26.13.1"
    private const val ASSET_ROOT = "node"

    @Volatile
    private var process: Process? = null

    @Volatile
    var running: Boolean = false
        private set

    /** 启动中：MainActivity 和前台服务会同时拉内核，必须串行化，避免起两个实例抢同一端口。 */
    @Volatile
    private var starting: Boolean = false

    /** 重启中：避免 UI 和前台服务同时拉内核。 */
    @Volatile
    private var restarting: Boolean = false

    fun root(context: Context): File = File(context.filesDir, "runtime")

    /** node 与依赖库由 APK 的 lib 目录提供（只有那里能 exec）。 */
    fun nativeDir(context: Context): File = File(context.applicationInfo.nativeLibraryDir)

    fun logFile(context: Context): File = File(context.filesDir, "node.log")

    /** 解压并准备运行时；已准备好就跳过。返回 node 可执行文件。 */
    fun ensure(context: Context): File {
        val root = root(context)
        val node = File(nativeDir(context), "libnode.so")
        val marker = File(root, ".ready-$VERSION")
        if (marker.exists() && node.exists()) return node

        root.mkdirs()
        File(root, "home").mkdirs()

        node.setExecutable(true, false)


        marker.createNewFile()
        return node
    }

    private fun copyAsset(context: Context, asset: String, target: File) {
        context.assets.open(asset).use { input ->
            target.outputStream().use { output -> input.copyTo(output, 1 shl 16) }
        }
    }

    /** 启动一个脚本，日志写到 files/node.log。 */
    fun start(context: Context, script: String, extraArgs: List<String> = emptyList()): Boolean {
        if (running) return true
        val root = root(context)
        val node = ensure(context)
        if (!script.startsWith("/") && !File(script).exists()) {
            // 脚本来自 assets/node
            val target = File(root, "app/${File(script).name}")
            target.parentFile?.mkdirs()
            runCatching { copyAsset(context, "$ASSET_ROOT/$script", target) }
        }
        val scriptFile = if (File(script).isAbsolute) File(script) else File(root, "app/${File(script).name}")
        val env = mapOf(
            "LD_LIBRARY_PATH" to nativeDir(context).absolutePath,
            "HOME" to File(root, "home").absolutePath,
            "TMPDIR" to File(root, "home").absolutePath,
            "N0TS_ANDROID" to "1",
            "NODE_OPTIONS" to "--no-warnings --dns-result-order=ipv4first",
        )
        val command = mutableListOf(node.absolutePath, scriptFile.absolutePath)
        command.addAll(extraArgs)
        val builder = ProcessBuilder(command)
        builder.directory(File(root, "home"))
        builder.environment().putAll(env)
        builder.redirectErrorStream(true)
        return runCatching {
            val proc = builder.start()
            process = proc
            running = true
            val log = logFile(context)
            Thread {
                runCatching {
                    proc.inputStream.bufferedReader().use { reader ->
                        log.outputStream().bufferedWriter().use { writer ->
                            reader.forEachLine { line ->
                                writer.write(line)
                                writer.newLine()
                                writer.flush()
                            }
                        }
                    }
                }
                running = false
            }.start()
            true
        }.getOrElse { err ->
            logFile(context).appendText("start failed: ${err.message}\n")
            false
        }
    }

    fun stop() {
        runCatching { process?.destroy() }
        process = null
        running = false
    }

    /** 把 assets/harness 整个复制到 files/runtime/app，返回入口文件。 */
    private fun copyTree(context: Context, assetDir: String, target: File) {
        val children = context.assets.list(assetDir) ?: return
        if (children.isEmpty()) {
            // 文件
            target.parentFile?.mkdirs()
            copyAsset(context, assetDir, target)
            return
        }
        target.mkdirs()
        for (name in children) copyTree(context, "$assetDir/$name", File(target, name))
    }

    /** 用户导入的根证书（PEM）；没有就只用系统 CA。 */
    fun customCaFile(context: Context): File = File(root(context), "home/custom-ca.pem")

    fun setCustomCa(context: Context, pem: String) {
        val file = customCaFile(context)
        file.parentFile?.mkdirs()
        file.writeText(pem)
        // 删掉旧 bundle，下次启动重新拼系统 CA + 自定义 CA。
        File(root(context), "home/ca-bundle.pem").delete()
    }

    fun clearCustomCa(context: Context) {
        customCaFile(context).delete()
        File(root(context), "home/ca-bundle.pem").delete()
    }

    /** 把系统 CA + 用户导入的 CA 拼成一个 PEM 包：内嵌 Node 用 Termux 的 OpenSSL，默认证书路径在手机上不存在。 */
    private fun ensureCaBundle(context: Context): File {
        val target = File(root(context), "home/ca-bundle.pem")
        val out = StringBuilder()
        val dirs = listOf(
            File("/system/etc/security/cacerts"),
            File("/apex/com.android.conscrypt/cacerts"),
        )
        for (dir in dirs) {
            val files = dir.listFiles() ?: continue
            for (file in files) {
                if (!file.isFile) continue
                runCatching {
                    val text = file.readText()
                    if (text.contains("BEGIN CERTIFICATE")) out.append(text.trimEnd()).append('\n')
                }
            }
        }
        val custom = customCaFile(context)
        if (custom.exists()) {
            runCatching {
                val text = custom.readText()
                if (text.contains("BEGIN CERTIFICATE")) out.append(text.trimEnd()).append('\n')
            }
        }
        target.writeText(out.toString())
        return target
    }

    /** 以本地模式启动 harness（127.0.0.1:17890）。 */
    @Synchronized
    fun startHarness(context: Context): Boolean {
        if (running || starting || restarting) return true
        starting = true
        try {
            return startHarnessLocked(context)
        } finally {
            starting = false
        }
    }

    /** 切换局域网访问后重启内核；调用方负责等端口释放。 */
    @Synchronized
    fun restartHarness(context: Context): Boolean {
        if (restarting) return false
        restarting = true
        try {
            stop()
            try {
                Thread.sleep(600)
            } catch (err: InterruptedException) {
                Thread.currentThread().interrupt()
            }
            return startHarnessLocked(context)
        } finally {
            restarting = false
        }
    }

    private fun startHarnessLocked(context: Context): Boolean {
        val root = root(context)
        val home = File(root, "home").apply { mkdirs() }
        val app = File(root, "app")
        val entry = File(app, "boot.mjs")
        // 每次启动都同步一次资源，避免升级后仍在跑旧 JS
        copyTree(context, "harness", app)
        val node = File(nativeDir(context), "libnode.so")
        val env = mapOf(
            "LD_LIBRARY_PATH" to nativeDir(context).absolutePath,
            "HOME" to home.absolutePath,
            "TMPDIR" to home.absolutePath,
            "N0TS_HOME" to home.absolutePath,
            "N0TS_ANDROID" to "1",
            "N0TS_PORT" to "17890",
            "N0TS_HOST" to if (context.getSharedPreferences("nutbot", Context.MODE_PRIVATE).getBoolean("lanAccess", false)) "0.0.0.0" else "127.0.0.1",
            // 内嵌 Node 用 Termux 的 OpenSSL，自带证书路径在手机上不存在，指到系统 CA 包；
            // 不在代码里关闭 TLS 校验，需要信任内网自签证书时由用户导入自定义 CA。
            "SSL_CERT_FILE" to ensureCaBundle(context).absolutePath,
            "NODE_EXTRA_CA_CERTS" to ensureCaBundle(context).absolutePath,
            "NODE_OPTIONS" to "--no-warnings --dns-result-order=ipv4first",
        )
        val builder = ProcessBuilder(node.absolutePath, entry.absolutePath)
        builder.directory(home)
        builder.environment().putAll(env)
        builder.redirectErrorStream(true)
        return runCatching {
            val proc = builder.start()
            process = proc
            running = true
            val log = logFile(context)
            Thread {
                runCatching {
                    proc.inputStream.bufferedReader().use { reader ->
                        log.outputStream().bufferedWriter().use { writer ->
                            reader.forEachLine { line ->
                                writer.write(line); writer.newLine(); writer.flush()
                            }
                        }
                    }
                }
                running = false
            }.start()
            true
        }.getOrElse { err ->
            logFile(context).appendText("harness start failed: ${err.message}\n")
            false
        }
    }

    /** 本地 harness 健康检查，返回响应文本。 */
    fun health(): String = runCatching {
        val conn = (java.net.URL("http://127.0.0.1:17890/api/health").openConnection() as java.net.HttpURLConnection).apply {
            connectTimeout = 3000
            readTimeout = 3000
        }
        conn.inputStream.bufferedReader().use { it.readText() }
    }.getOrElse { "ERR ${it.message}" }
}
