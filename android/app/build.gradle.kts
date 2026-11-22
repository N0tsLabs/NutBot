import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 发布签名：android/keystore.properties（不进仓库）；没有时 release 保持未签名，debug 不受影响。
val keystoreFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystoreFile.exists()) FileInputStream(keystoreFile).use { load(it) }
}
val releaseStoreFile = keystoreProps.getProperty("storeFile")?.let { rootProject.file(it) }
val hasReleaseKey = releaseStoreFile != null && releaseStoreFile.exists()

android {
    namespace = "bot.n0ts.phone"
    compileSdk = 34

    defaultConfig {
        applicationId = "bot.n0ts.phone"
        minSdk = 26          // 截图需要 API 30，低版本会自动降级为「无截图」
        targetSdk = 34
        versionCode = (System.getenv("N0TS_VERSION_CODE")
            ?: keystoreProps.getProperty("versionCode")
            ?: "1").toInt()
        versionName = System.getenv("N0TS_VERSION_NAME")
            ?: keystoreProps.getProperty("versionName")
            ?: "0.0.1"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = releaseStoreFile
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseKey) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    // 内嵌 Node：库要解压到 nativeLibraryDir 才能 exec
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
}

// 构建前自动把 src/ 同步到 assets/harness/src，避免手工复制导致两端不一致。
val syncHarnessAssets by tasks.registering(Exec::class) {
    workingDir = rootProject.projectDir.parentFile ?: rootProject.projectDir
    commandLine("node", "scripts/sync-android-assets.mjs", "--quiet")
}
tasks.named("preBuild") { dependsOn(syncHarnessAssets) }

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    // 内置 ZXing：不依赖 Google Play 服务，去 GMS 的机器也能扫码
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.drawerlayout:drawerlayout:1.2.0")

    androidTestImplementation("androidx.test:core:1.6.1")
    androidTestImplementation("androidx.test:runner:1.6.1")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.6.1")
}
