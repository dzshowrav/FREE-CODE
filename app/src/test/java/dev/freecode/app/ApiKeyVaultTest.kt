package dev.freecode.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import dev.freecode.app.security.ApiKeyVault
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class ApiKeyVaultTest {

    @Test
    fun savesMasksAndRedactsProviderKeys() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val vault = ApiKeyVault(ctx)

        val secret = "sk-ant-test-super-secret-value-9876"
        vault.saveProviderKey("anthropic", secret)

        val summaries = vault.listSavedProviders()
        assertEquals(1, summaries.size)
        assertEquals("anthropic", summaries[0].providerId)
        assertFalse(summaries[0].maskedHint.contains(secret))
        assertTrue(summaries[0].maskedHint.endsWith("9876"))

        val env = vault.buildProviderEnvironmentMap()
        assertEquals(secret, env["ANTHROPIC_API_KEY"])

        val logLine = "Crash in request with header $secret and password ${vault.getOrCreateServerPassword()}"
        val redacted = vault.redactSecrets(logLine)
        assertFalse(redacted.contains(secret))
        assertFalse(redacted.contains(vault.getOrCreateServerPassword()))
        assertTrue(redacted.contains("[REDACTED]"))
    }

    @Test
    fun generatesStableLoopbackPassword() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val vault = ApiKeyVault(ctx)
        val p1 = vault.getOrCreateServerPassword()
        val p2 = vault.getOrCreateServerPassword()
        assertTrue(p1.length >= 24)
        assertEquals(p1, p2)

        vault.saveProviderKey("openai", "sk-openai-12345678")
        vault.deleteProviderKey("openai")
        assertEquals(null, vault.getProviderKey("openai"))
        assertNotEquals("", p1)
    }
}
