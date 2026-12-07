package bot.n0ts.phone

import android.content.Intent
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 真机冒烟：统一 WebShell 能启动，不崩，通知路由参数能被消费。
 */
@RunWith(AndroidJUnit4::class)
class WebShellSmokeTest {

    @Test
    fun launchesWebShell() {
        ActivityScenario.launch(WebShellActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                assertNotNull(activity)
                assertNotNull(activity.findViewById(android.R.id.content))
                assertNotNull(activity.findViewById(WebShellActivity.WEBVIEW_ID))
                assertNotNull(activity.findViewById(WebShellActivity.LOADING_ID))
            }
        }
    }

    @Test
    fun acceptsNotificationRoute() {
        val intent = Intent(ApplicationProvider.getApplicationContext(), WebShellActivity::class.java).apply {
            putExtra("nutbot_route", "approvals")
        }
        ActivityScenario.launch<WebShellActivity>(intent).use { scenario ->
            scenario.onActivity { activity ->
                assertNotNull(activity.findViewById(WebShellActivity.WEBVIEW_ID))
                assertEquals(false, activity.isFinishing)
            }
        }
    }
}
