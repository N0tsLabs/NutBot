package bot.n0ts.phone

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 真机冒烟：统一 WebShell 能启动，不崩。
 * 只验证生命周期与根布局；首次连接/网页加载由运行时完成。
 */
@RunWith(AndroidJUnit4::class)
class WebShellSmokeTest {

    @Test
    fun launchesWebShell() {
        ActivityScenario.launch(WebShellActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                assertNotNull(activity)
                assertNotNull(activity.findViewById(android.R.id.content))
            }
        }
    }
}
