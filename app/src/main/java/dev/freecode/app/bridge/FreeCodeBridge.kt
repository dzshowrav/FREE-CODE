package dev.freecode.app.bridge

import android.content.Context
import android.provider.Settings
import android.webkit.JavascriptInterface
import dev.freecode.app.core.BootstrapManager
import dev.freecode.app.security.ApiKeyVault
import dev.freecode.app.service.OpencodeAgentService
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Bridge exposed as `window.FreeCodeNative` inside the WebView.
 * Never logs secrets or API keys.
 */
class FreeCodeBridge(
    private val context: Context,
    private val bootstrapManager: BootstrapManager,
    private val vault: ApiKeyVault,
    private val serviceProvider: () -> OpencodeAgentService?,
    private val onStartBootstrap: () -> Unit,
    private val onRebootstrap: () -> Unit,
    private val onStartService: () -> Unit,
    private val onOpenFilePicker: () -> Unit
) {

    @Volatile
    var latestBootstrapState: BootstrapManager.ProgressState =
        if (bootstrapManager.isBootstrapped()) {
            BootstrapManager.ProgressState(
                BootstrapManager.StepId.READY,
                "Runtime provisioned",
                100,
                ready = true
            )
        } else {
            BootstrapManager.ProgressState(
                BootstrapManager.StepId.CHECK,
                "Waiting to initialize",
                0,
                ready = false
            )
        }

    @JavascriptInterface
    fun getBootstrapState(): String {
        val s = latestBootstrapState
        return JSONObject().apply {
            put("step", s.step.name.lowercase())
            put("stepLabel", s.step.label)
            put("message", s.message)
            put("progress", s.progressPercent)
            put("ready", s.ready)
            put("error", s.error ?: JSONObject.NULL)
        }.toString()
    }

    @JavascriptInterface
    fun startBootstrap() {
        onStartBootstrap()
    }

    @JavascriptInterface
    fun rebootstrap() {
        onRebootstrap()
    }

    @JavascriptInterface
    fun ensureAgentStarted() {
        val svc = serviceProvider()
        if (svc != null) {
            svc.ensureAgentStarted()
        } else {
            onStartService()
        }
    }

    @JavascriptInterface
    fun getServerConnectionInfo(): String {
        val svc = serviceProvider()
        val snap = svc?.state?.value
        val url = svc?.getServerUrl() ?: "http://127.0.0.1:${OpencodeAgentService.DEFAULT_PORT}"
        val authHeader = svc?.getAuthHeader() ?: run {
            val pw = vault.getOrCreateServerPassword()
            val encoded = android.util.Base64.encodeToString("opencode:$pw".toByteArray(), android.util.Base64.NO_WRAP)
            "Basic $encoded"
        }
        return JSONObject().apply {
            put("url", url)
            put("authHeader", authHeader)
            put("workspaceDir", bootstrapManager.workspaceDir.absolutePath)
            put("status", (snap?.status ?: OpencodeAgentService.AgentStatus.STOPPED).name.lowercase())
            put("detail", snap?.detail ?: "Starting service")
            put("wakeLockHeld", snap?.wakeLockHeld ?: false)
        }.toString()
    }

    @JavascriptInterface
    fun getServiceStatus(): String {
        val snap = serviceProvider()?.state?.value
        return JSONObject().apply {
            put("status", (snap?.status ?: OpencodeAgentService.AgentStatus.STOPPED).name.lowercase())
            put("label", snap?.status?.label ?: "Stopped")
            put("detail", snap?.detail ?: "Service disconnected")
            put("port", snap?.port ?: OpencodeAgentService.DEFAULT_PORT)
            put("wakeLockHeld", snap?.wakeLockHeld ?: false)
        }.toString()
    }

    @JavascriptInterface
    fun restartAgentServer() {
        val svc = serviceProvider()
        if (svc != null) {
            svc.restartAgent()
        } else {
            onStartService()
        }
    }

    @JavascriptInterface
    fun setWakeLockEnabled(enabled: Boolean) {
        serviceProvider()?.setWakeLockEnabled(enabled)
    }

    @JavascriptInterface
    fun saveProviderKey(providerId: String, apiKey: String): String {
        vault.saveProviderKey(providerId, apiKey)
        val synced = syncKeyToLoopbackOpencode(providerId, apiKey)
        return JSONObject().apply {
            put("ok", true)
            put("syncedLive", synced)
            put("maskedHint", vault.maskSecret(apiKey))
        }.toString()
    }

    @JavascriptInterface
    fun deleteProviderKey(providerId: String): String {
        vault.deleteProviderKey(providerId)
        serviceProvider()?.restartAgent()
        return JSONObject().apply { put("ok", true) }.toString()
    }

    @JavascriptInterface
    fun listSavedProviders(): String {
        val arr = JSONArray()
        vault.listSavedProviders().forEach { item ->
            arr.put(JSONObject().apply {
                put("providerId", item.providerId)
                put("maskedHint", item.maskedHint)
            })
        }
        return arr.toString()
    }

    @JavascriptInterface
    fun getRecentLogs(): String {
        val logs = serviceProvider()?.getRecentSanitizedLogs() ?: emptyList()
        return JSONArray(logs).toString()
    }

    @JavascriptInterface
    fun openSystemFilePicker() {
        onOpenFilePicker()
    }

    @JavascriptInterface
    fun isSystemReduceAnimationsEnabled(): Boolean {
        return try {
            val scale = Settings.Global.getFloat(
                context.contentResolver,
                Settings.Global.ANIMATOR_DURATION_SCALE,
                1.0f
            )
            scale == 0f
        } catch (_: Throwable) {
            false
        }
    }

    private fun syncKeyToLoopbackOpencode(providerId: String, apiKey: String): Boolean {
        val svc = serviceProvider() ?: return false
        return try {
            val cleanId = providerId.trim().lowercase()
            val url = URL("${svc.getServerUrl()}/api/integration/$cleanId/connect/key")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 2000
                readTimeout = 4000
                setRequestProperty("Authorization", svc.getAuthHeader())
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty(
                    "x-opencode-directory",
                    URLEncoder.encode(bootstrapManager.workspaceDir.absolutePath, "UTF-8")
                )
            }
            val payload = JSONObject().apply {
                put("key", apiKey.trim())
                put("label", "FREE-CODE Keystore")
            }.toString()
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload) }
            val code = conn.responseCode
            conn.disconnect()
            code in 200..299
        } catch (_: Throwable) {
            false
        }
    }
}
