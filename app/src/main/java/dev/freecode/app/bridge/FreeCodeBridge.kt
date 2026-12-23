package dev.freecode.app.bridge

import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import com.termux.shared.termux.TermuxConstants
import dev.freecode.app.core.BootstrapManager
import dev.freecode.app.security.ApiKeyVault
import dev.freecode.app.service.OpencodeAgentService
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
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
    private val onOpenFilePicker: () -> Unit,
    private val onOpenFolderPicker: () -> Unit,
    private val onRequestStorageAccess: () -> Unit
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
    fun openSystemFolderPicker() {
        onOpenFolderPicker()
    }

    @JavascriptInterface
    fun requestStorageAccess() {
        onRequestStorageAccess()
    }

    @JavascriptInterface
    fun getStorageStatus(): String {
        val granted = bootstrapManager.hasAllFilesAccess()
        if (granted) bootstrapManager.setupStorageSymlinks()
        return JSONObject().apply {
            put("granted", granted)
            put("sharedPath", bootstrapManager.sharedStorageDir.absolutePath)
            put("homeStoragePath", bootstrapManager.storageDir.absolutePath)
            put("homeDir", TermuxConstants.TERMUX_HOME_DIR_PATH)
            put("workspaceDir", bootstrapManager.workspaceDir.absolutePath)
            put("apiLevel", Build.VERSION.SDK_INT)
        }.toString()
    }

    @JavascriptInterface
    fun listLocalDirectory(dirPath: String?): String {
        val raw = (dirPath ?: "").trim()
        val resolvedPath = when {
            raw.isEmpty() -> bootstrapManager.workspaceDir.absolutePath
            raw == "~" -> TermuxConstants.TERMUX_HOME_DIR_PATH
            raw.startsWith("~/") -> File(TermuxConstants.TERMUX_HOME_DIR_PATH, raw.removePrefix("~/")).absolutePath
            else -> raw
        }
        val dir = File(resolvedPath)
        val entriesArr = JSONArray()
        val readable = dir.exists() && dir.isDirectory && dir.canRead()
        if (readable) {
            val children = dir.listFiles()?.toList().orEmpty()
                .sortedWith(compareBy<File>({ !it.isDirectory }, { it.name.lowercase() }))
                .take(250)
            for (child in children) {
                entriesArr.put(JSONObject().apply {
                    put("name", child.name)
                    put("path", child.absolutePath)
                    put("kind", if (child.isDirectory) "directory" else "file")
                    put("size", if (child.isFile) child.length() else 0L)
                })
            }
        }
        return JSONObject().apply {
            put("path", dir.absolutePath)
            put("parent", dir.parentFile?.absolutePath ?: "")
            put("readable", readable)
            put("entries", entriesArr)
        }.toString()
    }

    @JavascriptInterface
    fun resolveLocalPathAttachment(inputPath: String): String {
        val trimmed = inputPath.trim()
        val expanded = when {
            trimmed == "~" -> TermuxConstants.TERMUX_HOME_DIR_PATH
            trimmed.startsWith("~/") -> File(TermuxConstants.TERMUX_HOME_DIR_PATH, trimmed.removePrefix("~/")).absolutePath
            trimmed.startsWith("/") -> trimmed
            else -> File(bootstrapManager.workspaceDir, trimmed).absolutePath
        }
        val target = File(expanded)
        if (!target.exists() || !target.canRead()) {
            return JSONObject().apply {
                put("ok", false)
                put(
                    "error",
                    if (!target.exists()) "Path not found: ${target.absolutePath}"
                    else "Permission denied reading ${target.absolutePath} (grant Full File Access in Settings)"
                )
            }.toString()
        }
        val isDir = target.isDirectory
        val ext = target.extension.lowercase()
        val mime = if (isDir) {
            "application/x-directory"
        } else {
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        }
        val countOrSize = if (isDir) (target.listFiles()?.size?.toLong() ?: 0L) else target.length()
        return JSONObject().apply {
            put("ok", true)
            put("attachment", JSONObject().apply {
                put("name", target.name.ifEmpty { target.absolutePath })
                put("mime", mime)
                put("uri", Uri.fromFile(target).toString())
                put("path", target.absolutePath)
                put("kind", if (isDir) "directory" else "file")
                put("size", countOrSize)
                put("sourceMode", "path")
            })
        }.toString()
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
