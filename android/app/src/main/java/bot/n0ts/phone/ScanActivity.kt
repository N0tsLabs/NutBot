package bot.n0ts.phone

import com.journeyapps.barcodescanner.CaptureActivity

/**
 * 扫码配对：内置 ZXing（不依赖 Google Play 服务），扫到 nutbot://pair?... 后交给 MainActivity 自动配对。
 */
class ScanActivity : CaptureActivity()
