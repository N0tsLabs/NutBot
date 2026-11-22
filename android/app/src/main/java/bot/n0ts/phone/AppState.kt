package bot.n0ts.phone

/** 全局的「App 是否在前台」标记：后台收到回复时用系统通知提醒。 */
object AppState {
    @Volatile
    var foreground = false
}
