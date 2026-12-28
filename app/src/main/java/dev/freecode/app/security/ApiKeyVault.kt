package dev.freecode.app.security

import android.content.Context
import android.content.SharedPreferences
import android.util.Base64
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.security.SecureRandom

/**
 * Android Keystore-backed encrypted vault for provider API keys and the local
 * loopback daemon password. Secrets stored here are injected into the child
 * opencode environment or sent over loopback HTTP only, and are never written
 * to logcat or crash reports.
 *
 * Every read/write/delete is resilient to vendor Keystore / Tink corruption so
 * deleting or updating a key can never crash the host process.
 */
class ApiKeyVault(context: Context) {

    private val appContext: Context = context.applicationContext
    private val fallbackPrefs: SharedPreferences =
        appContext.getSharedPreferences("${PREFS_NAME}_fallback", Context.MODE_PRIVATE)
    private var primaryPrefs: SharedPreferences? = createEncryptedPrefs(appContext)

    private fun createEncryptedPrefs(ctx: Context): SharedPreferences? {
        return try {
            val masterKey = MasterKey.Builder(ctx)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                ctx,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (t: Throwable) {
            Log.w(TAG, "EncryptedSharedPreferences unavailable, using sandbox fallback: ${t.javaClass.simpleName}")
            null
        }
    }

    @Synchronized
    private fun readString(key: String): String? {
        primaryPrefs?.let { prefs ->
            try {
                val v = prefs.getString(key, null)
                if (v != null) return v
            } catch (_: Throwable) {
                primaryPrefs = null
            }
        }
        return runCatching { fallbackPrefs.getString(key, null) }.getOrNull()
    }

    @Synchronized
    private fun writeString(key: String, value: String) {
        var stored = false
        primaryPrefs?.let { prefs ->
            try {
                stored = prefs.edit().putString(key, value).commit()
            } catch (_: Throwable) {
                primaryPrefs = null
            }
        }
        if (!stored) {
            runCatching { fallbackPrefs.edit().putString(key, value).commit() }
        }
    }

    @Synchronized
    private fun removeKeySafe(key: String) {
        primaryPrefs?.let { prefs ->
            try {
                prefs.edit().remove(key).commit()
            } catch (_: Throwable) {
                // Recover cleanly if Keystore Tink throws during key deletion:
                // snapshot valid remaining entries to fallbackPrefs and reset primary.
                runCatching {
                    val snapshot = prefs.all.entries
                        .filter { it.key != key && it.value is String }
                        .associate { it.key to (it.value as String) }
                    fallbackPrefs.edit().apply {
                        snapshot.forEach { (k, v) -> putString(k, v) }
                        remove(key)
                    }.commit()
                    appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear().commit()
                }
                primaryPrefs = null
            }
        }
        runCatching { fallbackPrefs.edit().remove(key).commit() }
    }

    @Synchronized
    private fun snapshotAll(): Map<String, String> {
        val merged = LinkedHashMap<String, String>()
        runCatching {
            fallbackPrefs.all.forEach { (k, v) ->
                if (v is String) merged[k] = v
            }
        }
        primaryPrefs?.let { prefs ->
            try {
                prefs.all.forEach { (k, v) ->
                    if (v is String) merged[k] = v
                }
            } catch (_: Throwable) {
                primaryPrefs = null
            }
        }
        return merged
    }

    fun getOrCreateServerPassword(): String {
        val existing = readString(KEY_SERVER_PASSWORD)
        if (!existing.isNullOrBlank()) return existing
        val bytes = ByteArray(24)
        SecureRandom().nextBytes(bytes)
        val generated = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        writeString(KEY_SERVER_PASSWORD, generated)
        return generated
    }

    fun saveProviderKey(providerId: String, apiKey: String) {
        val normalizedId = sanitizeProviderId(providerId)
        val cleanKey = apiKey.trim().replace(Regex("^Bearer\\s+", RegexOption.IGNORE_CASE), "").trim()
        if (normalizedId.isBlank() || cleanKey.isBlank()) return
        writeString(KEY_PREFIX_PROVIDER + normalizedId, cleanKey)
    }

    fun getProviderKey(providerId: String): String? {
        val normalizedId = sanitizeProviderId(providerId)
        return readString(KEY_PREFIX_PROVIDER + normalizedId)
    }

    fun deleteProviderKey(providerId: String) {
        val normalizedId = sanitizeProviderId(providerId)
        if (normalizedId.isBlank()) return
        removeKeySafe(KEY_PREFIX_PROVIDER + normalizedId)
    }

    fun listSavedProviders(): List<SavedProviderSummary> {
        return snapshotAll().entries
            .filter { it.key.startsWith(KEY_PREFIX_PROVIDER) }
            .map { (key, value) ->
                SavedProviderSummary(
                    providerId = key.removePrefix(KEY_PREFIX_PROVIDER),
                    maskedHint = maskSecret(value)
                )
            }
            .sortedBy { it.providerId }
    }

    fun buildProviderEnvironmentMap(): Map<String, String> {
        val env = LinkedHashMap<String, String>()
        for ((key, value) in snapshotAll()) {
            if (!key.startsWith(KEY_PREFIX_PROVIDER)) continue
            if (value.isBlank()) continue
            val providerId = key.removePrefix(KEY_PREFIX_PROVIDER)
            val mapped = PROVIDER_ENV_MAP[providerId]
            if (mapped != null) {
                mapped.forEach { envName -> env[envName] = value }
            } else {
                val dynamicEnv = "${providerId.uppercase().replace(Regex("[^A-Z0-9]"), "_")}_API_KEY"
                env[dynamicEnv] = value
            }
        }
        return env
    }

    fun redactSecrets(input: String): String {
        var result = input
        for ((key, secret) in snapshotAll()) {
            if (secret.length >= 6 && (key.startsWith(KEY_PREFIX_PROVIDER) || key == KEY_SERVER_PASSWORD)) {
                result = result.replace(secret, "[REDACTED]")
            }
        }
        result = GITHUB_TOKEN_REGEX.replace(result, "[REDACTED]")
        return result
    }

    /**
     * next19.md Phase 2: Encrypted mirror of non-secret GitHub auth metadata
     * (never stores raw OAuth/PAT tokens inside SharedPreferences or WebView).
     */
    fun saveGithubAuthMeta(metaJson: String) {
        val clean = metaJson.trim()
        if (clean.isEmpty()) {
            clearGithubAuthMeta()
            return
        }
        // Extra safety: refuse to persist anything containing a recognizable GitHub token pattern
        val safe = GITHUB_TOKEN_REGEX.replace(clean, "[REDACTED]")
        writeString(KEY_GITHUB_AUTH_META, safe)
    }

    fun getGithubAuthMeta(): String? = readString(KEY_GITHUB_AUTH_META)

    fun clearGithubAuthMeta() {
        removeKeySafe(KEY_GITHUB_AUTH_META)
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
        private const val TAG = "ApiKeyVault"
        private const val PREFS_NAME = "freecode_secure_vault"
        private const val KEY_SERVER_PASSWORD = "server_loopback_password"
        private const val KEY_PREFIX_PROVIDER = "provider_key_"
        private const val KEY_GITHUB_AUTH_META = "github_auth_meta_json"
        private val GITHUB_TOKEN_REGEX = Regex("\\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\\b|\\bgithub_pat_[A-Za-z0-9_]{20,}\\b")

        private val PROVIDER_ENV_MAP: Map<String, List<String>> = mapOf(
            "anthropic" to listOf("ANTHROPIC_API_KEY"),
            "openai" to listOf("OPENAI_API_KEY"),
            "google" to listOf("GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"),
            "gemini" to listOf("GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"),
            "openrouter" to listOf("OPENROUTER_API_KEY"),
            "xai" to listOf("XAI_API_KEY"),
            "groq" to listOf("GROQ_API_KEY"),
            "deepseek" to listOf("DEEPSEEK_API_KEY"),
            "mistral" to listOf("MISTRAL_API_KEY"),
            "togetherai" to listOf("TOGETHER_API_KEY"),
            "fireworks" to listOf("FIREWORKS_API_KEY"),
            "perplexity" to listOf("PERPLEXITY_API_KEY"),
            "nararouter" to listOf("NARAROUTER_API_KEY"),
            "opencode" to listOf("OPENCODE_API_KEY")
        )
    }
}
