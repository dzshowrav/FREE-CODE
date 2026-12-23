package dev.freecode.app.security

import android.content.Context
import android.content.SharedPreferences
import android.util.Base64
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.security.SecureRandom

/**
 * Android Keystore-backed encrypted vault for provider API keys and the local
 * loopback daemon password. Secrets stored here are injected into the child
 * opencode environment or sent over loopback HTTP only, and are never written
 * to logcat or crash reports.
 */
class ApiKeyVault(context: Context) {

    private val prefs: SharedPreferences = createEncryptedPrefs(context.applicationContext)

    private fun createEncryptedPrefs(appContext: Context): SharedPreferences {
        return try {
            val masterKey = MasterKey.Builder(appContext)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                appContext,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (_: Throwable) {
            // Fallback only if Keystore is unavailable on a broken/headless test device;
            // still isolated to MODE_PRIVATE app sandbox and never logged.
            appContext.getSharedPreferences("${PREFS_NAME}_fallback", Context.MODE_PRIVATE)
        }
    }

    fun getOrCreateServerPassword(): String {
        val existing = prefs.getString(KEY_SERVER_PASSWORD, null)
        if (!existing.isNullOrBlank()) return existing
        val bytes = ByteArray(24)
        SecureRandom().nextBytes(bytes)
        val generated = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        prefs.edit().putString(KEY_SERVER_PASSWORD, generated).apply()
        return generated
    }

    fun saveProviderKey(providerId: String, apiKey: String) {
        val normalizedId = sanitizeProviderId(providerId)
        if (normalizedId.isBlank() || apiKey.isBlank()) return
        prefs.edit().putString(KEY_PREFIX_PROVIDER + normalizedId, apiKey.trim()).apply()
    }

    fun getProviderKey(providerId: String): String? {
        val normalizedId = sanitizeProviderId(providerId)
        return prefs.getString(KEY_PREFIX_PROVIDER + normalizedId, null)
    }

    fun deleteProviderKey(providerId: String) {
        val normalizedId = sanitizeProviderId(providerId)
        prefs.edit().remove(KEY_PREFIX_PROVIDER + normalizedId).apply()
    }

    fun listSavedProviders(): List<SavedProviderSummary> {
        return prefs.all.entries
            .filter { it.key.startsWith(KEY_PREFIX_PROVIDER) }
            .mapNotNull { entry ->
                val value = entry.value as? String ?: return@mapNotNull null
                val id = entry.key.removePrefix(KEY_PREFIX_PROVIDER)
                SavedProviderSummary(providerId = id, maskedHint = maskSecret(value))
            }
            .sortedBy { it.providerId }
    }

    fun buildProviderEnvironmentMap(): Map<String, String> {
        val env = LinkedHashMap<String, String>()
        for ((key, rawValue) in prefs.all) {
            if (!key.startsWith(KEY_PREFIX_PROVIDER)) continue
            val value = rawValue as? String ?: continue
            if (value.isBlank()) continue
            val providerId = key.removePrefix(KEY_PREFIX_PROVIDER)
            PROVIDER_ENV_MAP[providerId]?.forEach { envName ->
                env[envName] = value
            }
        }
        return env
    }

    fun redactSecrets(input: String): String {
        var result = input
        for ((key, rawValue) in prefs.all) {
            val secret = rawValue as? String ?: continue
            if (secret.length >= 6 && (key.startsWith(KEY_PREFIX_PROVIDER) || key == KEY_SERVER_PASSWORD)) {
                result = result.replace(secret, "[REDACTED]")
            }
        }
        return result
    }

    fun maskSecret(secret: String): String {
        val trimmed = secret.trim()
        if (trimmed.length <= 8) return "••••••••"
        return "${trimmed.take(4)}••••${trimmed.takeLast(4)}"
    }

    private fun sanitizeProviderId(providerId: String): String =
        providerId.trim().lowercase().replace(Regex("[^a-z0-9_-]"), "")

    data class SavedProviderSummary(
        val providerId: String,
        val maskedHint: String
    )

    companion object {
        private const val PREFS_NAME = "freecode_secure_vault"
        private const val KEY_SERVER_PASSWORD = "server_loopback_password"
        private const val KEY_PREFIX_PROVIDER = "provider_key_"

        private val PROVIDER_ENV_MAP: Map<String, List<String>> = mapOf(
            "anthropic" to listOf("ANTHROPIC_API_KEY"),
            "openai" to listOf("OPENAI_API_KEY"),
            "google" to listOf("GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"),
            "openrouter" to listOf("OPENROUTER_API_KEY"),
            "mistral" to listOf("MISTRAL_API_KEY"),
            "groq" to listOf("GROQ_API_KEY"),
            "xai" to listOf("XAI_API_KEY"),
            "deepseek" to listOf("DEEPSEEK_API_KEY"),
            "togetherai" to listOf("TOGETHER_AI_API_KEY"),
            "opencode" to listOf("OPENCODE_API_KEY")
        )
    }
}
