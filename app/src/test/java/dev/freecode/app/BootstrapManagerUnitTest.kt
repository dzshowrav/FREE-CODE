package dev.freecode.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import dev.freecode.app.core.BootstrapManager
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class BootstrapManagerUnitTest {

    @Test
    fun reportsNotBootstrappedOnCleanAppData() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val manager = BootstrapManager(ctx)
        assertFalse(manager.isBootstrapped())
        assertTrue(manager.workspaceDir.absolutePath.endsWith("/files/home/workspace"))
    }
}
