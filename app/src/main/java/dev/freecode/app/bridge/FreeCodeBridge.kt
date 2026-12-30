package dev.freecode.app.bridge

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import android.net.Uri
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import com.termux.shared.termux.TermuxConstants
import dev.freecode.app.core.AppUpdateManager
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
    private val onRequestStorageAccess: () -> Unit,
    private val onSetSystemBarTheme: (String) -> Unit = {},
    private val onInstallCppToolchain: () -> Unit = {},
    private val onEmitWebEvent: (String, JSONObject) -> Unit = { _, _ -> },
    private val onOpenWorkspaceFolderPicker: () -> Unit = onOpenFolderPicker,
    private val onWorkspaceChanged: (File) -> Unit = {},
    private val onTriggerHaptic: (String) -> Unit = {},
    private val appUpdateManager: AppUpdateManager? = null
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
    fun repairRuntime(): String {
        return try {
            val updated = bootstrapManager.repairRuntimePreservingPackages()
            serviceProvider()?.restartAgentServer()
            JSONObject().apply {
                put("ok", true)
                put("updatedCount", updated)
                put(
                    "message",
                    if (updated > 0) "Synced $updated runtime asset(s) (0 MB download). Restarting engine..."
                    else "Runtime already healthy (0 MB download). Restarting engine..."
                )
            }.toString()
        } catch (t: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("updatedCount", 0)
                put("message", t.message ?: "Runtime repair failed.")
            }.toString()
        }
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
            put("workspaceDir", bootstrapManager.getActiveWorkspaceDir().absolutePath)
            put("workspaceName", bootstrapManager.getActiveWorkspaceName())
            put("firstRunCompleted", bootstrapManager.isFirstRunCompleted())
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
        runCatching {
            val svc = serviceProvider()
            if (svc != null) {
                svc.restartAgent()
            } else {
                onStartService()
            }
        }.onFailure { err ->
            android.util.Log.e("FreeCodeBridge", "restartAgentServer failed: ${err.message}")
        }
    }

    @JavascriptInterface
    fun getLastCrashReport(): String {
        return runCatching {
            val file = File(context.filesDir, "last_crash.txt")
            if (file.exists()) vault.redactSecrets(file.readText().take(4000)) else ""
        }.getOrDefault("")
    }

    @JavascriptInterface
    fun getPackageManagerStatus(): String {
        return runCatching {
            bootstrapManager.getPackageManagerHealth().toJson().toString()
        }.getOrElse { err ->
            JSONObject().apply {
                put("ready", false)
                put("detail", err.message ?: "Unable to inspect package manager")
            }.toString()
        }
    }

    @JavascriptInterface
    fun repairPackageManager(): String {
        Thread {
            val json = runCatching {
                bootstrapManager.ensurePackageManagerReady().toJson()
            }.getOrElse { err ->
                JSONObject().apply {
                    put("ready", false)
                    put("detail", err.message ?: "Package manager repair failed")
                }
            }
            onEmitWebEvent("freecode:pm-status", json)
        }.start()
        return JSONObject().apply {
            put("started", true)
            put("ready", false)
            put("detail", "Repairing package manager...")
        }.toString()
    }

    @JavascriptInterface
    fun setWakeLockEnabled(enabled: Boolean) {
        serviceProvider()?.setWakeLockEnabled(enabled)
    }

    @JavascriptInterface
    fun saveProviderKey(providerId: String, apiKey: String): String {
        return runCatching {
            vault.saveProviderKey(providerId, apiKey)
            syncLiveKeyToExtensionGateway(providerId, apiKey)
            val synced = syncKeyToLoopbackOpencode(providerId, apiKey)
            onEmitWebEvent(
                "freecode:keystore-changed",
                JSONObject().apply {
                    put("action", "saved")
                    put("providerId", providerId.trim().lowercase())
                    put("syncedLive", synced)
                }
            )
            JSONObject().apply {
                put("ok", true)
                put("syncedLive", synced)
                put("maskedHint", vault.maskSecret(apiKey))
            }.toString()
        }.getOrElse { err ->
            JSONObject().apply {
                put("ok", false)
                put("syncedLive", false)
                put("error", err.message ?: "Failed to save key")
            }.toString()
        }
    }

    @JavascriptInterface
    fun deleteProviderKey(providerId: String): String {
        return runCatching {
            vault.deleteProviderKey(providerId)
            removeLiveKeyFromExtensionGateway(providerId)
            val disconnected = removeCredentialsFromLoopbackOpencode(providerId)
            onEmitWebEvent(
                "freecode:keystore-changed",
                JSONObject().apply {
                    put("action", "removed")
                    put("providerId", providerId.trim().lowercase())
                    put("disconnectedLive", disconnected)
                }
            )
            JSONObject().apply {
                put("ok", true)
                put("disconnectedLive", disconnected)
            }.toString()
        }.getOrElse { err ->
            JSONObject().apply {
                put("ok", false)
                put("error", err.message ?: "Failed to remove key")
            }.toString()
        }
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
    fun openWorkspaceFolderPicker() {
        onOpenWorkspaceFolderPicker()
    }

    @JavascriptInterface
    fun getActiveWorkspace(): String {
        val dir = bootstrapManager.getActiveWorkspaceDir()
        return JSONObject().apply {
            put("path", dir.absolutePath)
            put("name", bootstrapManager.getActiveWorkspaceName())
            put("exists", dir.exists())
            put("writable", dir.canWrite())
            put("firstRunCompleted", bootstrapManager.isFirstRunCompleted())
        }.toString()
    }

    @JavascriptInterface
    fun setActiveWorkspace(path: String, name: String?): String {
        val clean = path.trim()
        val expanded = when {
            clean == "~" -> TermuxConstants.TERMUX_HOME_DIR_PATH
            clean.startsWith("~/") -> File(TermuxConstants.TERMUX_HOME_DIR_PATH, clean.removePrefix("~/")).absolutePath
            else -> clean
        }
        if (expanded.isEmpty()) {
            return JSONObject().apply { put("ok", false); put("error", "Workspace path required") }.toString()
        }
        val dir = File(expanded)
        val ok = bootstrapManager.setActiveWorkspaceDir(dir, name)
        if (!ok) {
            return JSONObject().apply {
                put("ok", false)
                put("error", "Cannot access directory: ${dir.absolutePath} (grant Full Storage Access if needed)")
            }.toString()
        }
        onWorkspaceChanged(dir)
        val res = JSONObject().apply {
            put("ok", true)
            put("path", dir.absolutePath)
            put("name", bootstrapManager.getActiveWorkspaceName())
            put("firstRunCompleted", true)
        }
        onEmitWebEvent("freecode:workspace-root-changed", res)
        return res.toString()
    }

    @JavascriptInterface
    fun createWorkspaceDirectory(parentPath: String, name: String): String {
        return runCatching {
            val cleanName = name.trim().replace(Regex("[/\\\\]"), "")
            if (cleanName.isEmpty() || cleanName == "." || cleanName == "..") {
                return JSONObject().apply { put("ok", false); put("error", "Valid folder name required") }.toString()
            }
            val parent = File(parentPath.trim().ifEmpty { bootstrapManager.getActiveWorkspaceDir().absolutePath })
            val target = File(parent, cleanName)
            val created = target.exists() || target.mkdirs()
            JSONObject().apply {
                put("ok", created && target.isDirectory)
                put("path", target.absolutePath)
                put("name", target.name)
                if (!created) put("error", "Permission denied creating ${target.absolutePath}")
            }.toString()
        }.getOrElse { err ->
            JSONObject().apply { put("ok", false); put("error", err.message ?: "Failed to create folder") }.toString()
        }
    }

    @JavascriptInterface
    fun getFullStorageReport(): String {
        return getStorageStatus()
    }

    @JavascriptInterface
    fun requestStorageAccess() {
        onRequestStorageAccess()
    }

    @JavascriptInterface
    fun getStorageStatus(): String {
        val granted = bootstrapManager.hasAllFilesAccess()
        if (granted) bootstrapManager.setupStorageSymlinks()
        val (readable, writable, probeError) = bootstrapManager.probeSharedStorageAccess()
        val sdArr = JSONArray()
        bootstrapManager.detectSecondaryStorageRoots().forEach { sdArr.put(it) }
        val restrictedArr = JSONArray().apply {
            put("/data/data/<other-app>")
            put("/storage/emulated/0/Android/data/<other-app> (Android 11+)")
            put("/storage/emulated/0/Android/obb/<other-app> (Android 11+)")
        }
        return JSONObject().apply {
            put("granted", granted)
            put("readable", readable)
            put("writable", writable)
            if (probeError != null) put("error", probeError)
            put("sharedPath", bootstrapManager.sharedStorageDir.absolutePath)
            put("homeStoragePath", bootstrapManager.storageDir.absolutePath)
            put("homeDir", TermuxConstants.TERMUX_HOME_DIR_PATH)
            put("workspaceDir", bootstrapManager.getActiveWorkspaceDir().absolutePath)
            put("workspaceName", bootstrapManager.getActiveWorkspaceName())
            put("sdCards", sdArr)
            put("osRestricted", restrictedArr)
            put("apiLevel", Build.VERSION.SDK_INT)
        }.toString()
    }

    @JavascriptInterface
    fun listLocalDirectory(dirPath: String?): String {
        val raw = (dirPath ?: "").trim()
        val resolvedPath = when {
            raw.isEmpty() -> bootstrapManager.getActiveWorkspaceDir().absolutePath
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
            else -> File(bootstrapManager.getActiveWorkspaceDir(), trimmed).absolutePath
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

    @JavascriptInterface
    fun copyIntoWorkspace(sourcePath: String): String {
        return runCatching {
            val trimmed = sourcePath.trim()
            val expanded = when {
                trimmed == "~" -> TermuxConstants.TERMUX_HOME_DIR_PATH
                trimmed.startsWith("~/") -> File(TermuxConstants.TERMUX_HOME_DIR_PATH, trimmed.removePrefix("~/")).absolutePath
                trimmed.startsWith("/") -> trimmed
                else -> File(bootstrapManager.getActiveWorkspaceDir(), trimmed).absolutePath
            }
            val src = File(expanded)
            if (!src.exists() || !src.canRead()) {
                return JSONObject().apply {
                    put("ok", false)
                    put("error", "Cannot read source path: ${src.absolutePath}")
                }.toString()
            }
            val wsDir = bootstrapManager.getActiveWorkspaceDir().apply { mkdirs() }
            val dest = File(wsDir, src.name.ifEmpty { "imported" })
            if (src.canonicalPath == dest.canonicalPath) {
                return JSONObject().apply {
                    put("ok", true)
                    put("path", dest.absolutePath)
                    put("name", dest.name)
                    put("kind", if (dest.isDirectory) "directory" else "file")
                }.toString()
            }
            if (src.isDirectory) {
                src.copyRecursively(dest, overwrite = true)
            } else {
                src.copyTo(dest, overwrite = true)
            }
            val isDir = dest.isDirectory
            val mime = if (isDir) "application/x-directory" else (MimeTypeMap.getSingleton().getMimeTypeFromExtension(dest.extension.lowercase()) ?: "application/octet-stream")
            JSONObject().apply {
                put("ok", true)
                put("path", dest.absolutePath)
                put("name", dest.name)
                put("kind", if (isDir) "directory" else "file")
                put("attachment", JSONObject().apply {
                    put("name", dest.name)
                    put("mime", mime)
                    put("uri", Uri.fromFile(dest).toString())
                    put("path", dest.absolutePath)
                    put("kind", if (isDir) "directory" else "file")
                    put("size", if (isDir) (dest.listFiles()?.size?.toLong() ?: 0L) else dest.length())
                    put("sourceMode", "staged")
                })
            }.also {
                onEmitWebEvent(
                    "freecode:workspace-changed",
                    JSONObject().apply {
                        put("action", "copied")
                        put("path", dest.absolutePath)
                        put("name", dest.name)
                    }
                )
            }.toString()
        }.getOrElse { err ->
            JSONObject().apply {
                put("ok", false)
                put("error", err.message ?: "Failed to copy into workspace")
            }.toString()
        }
    }

    @JavascriptInterface
    fun saveGlobalInstructions(content: String): String {
        return runCatching {
            val home = File(TermuxConstants.TERMUX_HOME_DIR_PATH)
            val cfgDir = File(home, ".config/opencode").apply { mkdirs() }
            val instrFile = File(cfgDir, "FREECODE_INSTRUCTIONS.md")
            val trimmed = content.trim()
            if (trimmed.isEmpty()) {
                if (instrFile.exists()) instrFile.delete()
            } else {
                instrFile.writeText(content + if (content.endsWith("\n")) "" else "\n")
            }
            val cfgFile = File(cfgDir, "opencode.json")
            val root = if (cfgFile.exists()) {
                runCatching { JSONObject(cfgFile.readText()) }.getOrElse { JSONObject() }
            } else {
                JSONObject()
            }
            val instrArr = root.optJSONArray("instructions") ?: JSONArray()
            val nextArr = JSONArray()
            val targetPath = instrFile.absolutePath
            for (i in 0 until instrArr.length()) {
                val p = instrArr.optString(i)
                if (p.isNotBlank() && p != targetPath) nextArr.put(p)
            }
            if (trimmed.isNotEmpty()) {
                nextArr.put(targetPath)
            }
            root.put("instructions", nextArr)
            cfgFile.writeText(root.toString(2) + "\n")
            onEmitWebEvent(
                "freecode:config-file-changed",
                JSONObject().apply {
                    put("file", "FREECODE_INSTRUCTIONS.md")
                    put("active", trimmed.isNotEmpty())
                }
            )
            JSONObject().apply {
                put("ok", true)
                put("path", targetPath)
                put("active", trimmed.isNotEmpty())
            }.toString()
        }.getOrElse { err ->
            JSONObject().apply {
                put("ok", false)
                put("error", err.message ?: "Failed to save global instructions")
            }.toString()
        }
    }

    @JavascriptInterface
    fun setSystemBarTheme(theme: String) {
        onSetSystemBarTheme(theme)
    }

    @JavascriptInterface
    fun readClipboard(): String {
        return runCatching {
            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            val clip = cm?.primaryClip
            if (clip != null && clip.itemCount > 0) {
                clip.getItemAt(0).coerceToText(context)?.toString() ?: ""
            } else {
                ""
            }
        }.getOrDefault("")
    }

    @JavascriptInterface
    fun writeClipboard(text: String): Boolean {
        return runCatching {
            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return false
            cm.setPrimaryClip(ClipData.newPlainText("FREE-CODE", text))
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun saveTerminalPreferences(json: String): Boolean {
        return runCatching {
            val prefs = context.getSharedPreferences(TERMINAL_PREFS_NAME, Context.MODE_PRIVATE)
            val saved = prefs.edit().putString(KEY_TERMINAL_PREFS_JSON, json).commit()
            if (saved) {
                val detail = runCatching { JSONObject(json) }.getOrElse { JSONObject() }
                // next12.md Phase 4: Mirror prompt & clean-ls settings to ~/.config/opencode/terminal-style.json
                runCatching {
                    val homeDir = File(context.filesDir, "home")
                    val cur = BootstrapManager.readTerminalStyle(homeDir)
                    val style = detail.optString("promptStyle", cur.promptStyle)
                        .let { if (it == "classic" || it == "powerline") it else cur.promptStyle }
                    val icons = if (detail.has("nerdFontIcons")) detail.optBoolean("nerdFontIcons", cur.nerdFontIcons) else cur.nerdFontIcons
                    val clean = if (detail.has("cleanLs")) detail.optBoolean("cleanLs", cur.cleanLs) else cur.cleanLs
                    BootstrapManager.writeTerminalStyle(homeDir, style, icons, clean)
                }
                onEmitWebEvent("freecode:terminal-prefs-changed", detail)
            }
            saved
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun getTerminalPreferences(): String {
        return runCatching {
            val prefs = context.getSharedPreferences(TERMINAL_PREFS_NAME, Context.MODE_PRIVATE)
            prefs.getString(KEY_TERMINAL_PREFS_JSON, null) ?: DEFAULT_TERMINAL_PREFS_JSON
        }.getOrDefault(DEFAULT_TERMINAL_PREFS_JSON)
    }

    @JavascriptInterface
    fun installCppToolchain() {
        onInstallCppToolchain()
    }

    private fun resolveShareableFile(path: String): File? {
        val f = File(path)
        if (!f.exists() || !f.isFile) return null
        val lower = f.name.lowercase()
        if (lower == ".env" || lower.startsWith(".env.") || lower.endsWith(".keystore") || lower.endsWith(".jks") || lower.endsWith(".pem")) {
            return null
        }
        return f.canonicalFile
    }

    @JavascriptInterface
    fun shareLocalFile(path: String, mime: String): Boolean {
        return runCatching {
            val file = resolveShareableFile(path) ?: return false
            val authority = "${context.packageName}.fileprovider"
            val uri = FileProvider.getUriForFile(context, authority, file)
            val safeMime = mime.ifBlank { "application/octet-stream" }
            val send = Intent(Intent.ACTION_SEND).apply {
                type = safeMime
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, file.name).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(chooser)
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun openLocalFile(path: String, mime: String): Boolean {
        return runCatching {
            val file = resolveShareableFile(path) ?: return false
            val authority = "${context.packageName}.fileprovider"
            val uri = FileProvider.getUriForFile(context, authority, file)
            val safeMime = mime.ifBlank { "application/octet-stream" }
            val view = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, safeMime)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(view)
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun saveFileToDownloads(path: String): String {
        return runCatching {
            val file = resolveShareableFile(path) ?: return JSONObject().apply {
                put("ok", false); put("error", "File unavailable or blocked")
            }.toString()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, file.name)
                    put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/FREE-CODE")
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = context.contentResolver
                val destUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: return JSONObject().apply { put("ok", false); put("error", "Downloads insert failed") }.toString()
                resolver.openOutputStream(destUri)?.use { out ->
                    file.inputStream().use { inp -> inp.copyTo(out) }
                }
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                resolver.update(destUri, values, null, null)
                JSONObject().apply {
                    put("ok", true)
                    put("location", "Downloads/FREE-CODE/${file.name}")
                }.toString()
            } else {
                val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "FREE-CODE").apply { mkdirs() }
                val dest = File(dir, file.name)
                file.copyTo(dest, overwrite = true)
                JSONObject().apply {
                    put("ok", true)
                    put("location", dest.absolutePath)
                }.toString()
            }
        }.getOrElse { err ->
            JSONObject().apply {
                put("ok", false)
                put("error", err.message ?: "Save failed")
            }.toString()
        }
    }

    @JavascriptInterface
    fun getRuntimeDiagnostics(): String {
        return runCatching {
            val prefix = File(TermuxConstants.TERMUX_PREFIX_DIR_PATH)
            val home = File(TermuxConstants.TERMUX_HOME_DIR_PATH)
            val rt = Runtime.getRuntime()
            val svc = serviceProvider()
            val snap = svc?.state?.value
            JSONObject().apply {
                put("prefix", prefix.absolutePath)
                put("home", home.absolutePath)
                put("workspace", bootstrapManager.getActiveWorkspaceDir().absolutePath)
                put("freeDiskBytes", home.freeSpace)
                put("jvmUsedBytes", rt.totalMemory() - rt.freeMemory())
                put("jvmMaxBytes", rt.maxMemory())
                put("status", snap?.status?.name?.lowercase() ?: "stopped")
                put("port", snap?.port ?: 0)
                put("hasNode", File(prefix, "bin/node").exists())
                put("hasNpm", File(prefix, "bin/npm").exists())
                put("hasNpx", File(prefix, "bin/npx").exists())
                put("hasProot", File(prefix, "bin/proot").exists())
                put("hasRipgrep", File(prefix, "bin/rg").exists())
                put("hasPython", File(prefix, "bin/python3").exists() || File(prefix, "bin/python").exists())
                put("hasGit", File(prefix, "bin/git").exists())
                put("hasCurl", File(prefix, "bin/curl").exists())
                put("hasClang", File(prefix, "bin/clang").exists())
                put("hasMake", File(prefix, "bin/make").exists())
                put("hasEnvGuide", File(home, ".config/opencode/FREECODE_ENV.md").exists())
            }.toString()
        }.getOrElse { "{}" }
    }

    @JavascriptInterface
    fun readLocalFileText(filePath: String): String {
        return runCatching {
            val trimmed = filePath.trim()
            val expanded = when {
                trimmed == "~" -> TermuxConstants.TERMUX_HOME_DIR_PATH
                trimmed.startsWith("~/") -> File(TermuxConstants.TERMUX_HOME_DIR_PATH, trimmed.removePrefix("~/")).absolutePath
                trimmed.startsWith("/") -> trimmed
                else -> File(bootstrapManager.getActiveWorkspaceDir(), trimmed).absolutePath
            }
            val file = File(expanded)
            if (!file.exists() || !file.isFile || !file.canRead() || file.length() > 1_048_576L) {
                JSONObject().apply { put("ok", false) }.toString()
            } else {
                JSONObject().apply {
                    put("ok", true)
                    put("path", file.absolutePath)
                    put("content", file.readText())
                }.toString()
            }
        }.getOrElse {
            JSONObject().apply { put("ok", false) }.toString()
        }
    }

    @JavascriptInterface
    fun getAppUpdateState(): String {
        return runCatching {
            appUpdateManager?.getStateJson()?.toString() ?: "{}"
        }.getOrElse { "{}" }
    }

    @JavascriptInterface
    fun checkForAppUpdate(manual: Boolean): String {
        return runCatching {
            appUpdateManager?.checkForUpdates(manual)?.toString() ?: "{}"
        }.getOrElse { "{}" }
    }

    @JavascriptInterface
    fun downloadAppUpdate(): Boolean {
        return runCatching { appUpdateManager?.downloadUpdate() ?: false }.getOrDefault(false)
    }

    @JavascriptInterface
    fun cancelAppUpdateDownload(): Boolean {
        return runCatching { appUpdateManager?.cancelDownload() ?: false }.getOrDefault(false)
    }

    @JavascriptInterface
    fun installAppUpdate(): String {
        return runCatching {
            appUpdateManager?.installCachedApk() ?: "error:unavailable"
        }.getOrElse { "error:${it.message ?: "install_failed"}" }
    }

    @JavascriptInterface
    fun openInstallPermissionSettings(): Boolean {
        return runCatching { appUpdateManager?.openInstallPermissionSettings() ?: false }.getOrDefault(false)
    }

    @JavascriptInterface
    fun setAutoCheckAppUpdates(enabled: Boolean): Boolean {
        return runCatching {
            appUpdateManager?.setAutoCheck(enabled)
            appUpdateManager != null
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun skipAppUpdateVersion(version: String): Boolean {
        return runCatching {
            appUpdateManager?.skipVersion(version)
            appUpdateManager != null
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun clearSkippedAppUpdateVersion(): Boolean {
        return runCatching {
            appUpdateManager?.clearSkippedVersion()
            appUpdateManager != null
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun clearAppUpdateCache(): Boolean {
        return runCatching {
            appUpdateManager?.clearCache()
            appUpdateManager != null
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun getEditionInfo(): String {
        return runCatching {
            appUpdateManager?.getEditionInfoJson()?.toString() ?: "{}"
        }.getOrElse { "{}" }
    }

    @JavascriptInterface
    fun switchAppEdition(targetEdition: String): Boolean {
        return runCatching {
            appUpdateManager?.switchEdition(targetEdition) ?: false
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun extractDevServerPack(): String {
        return try {
            val extracted = bootstrapManager.extractDevServerPackIfPresent()
            val prefix = File(TermuxConstants.TERMUX_PREFIX_DIR_PATH)
            if (extracted) {
                BootstrapManager.patchShebangsInPrefix(prefix)
            }
            JSONObject().apply {
                put("ok", true)
                put("extracted", extracted)
                put("message", if (extracted) "Offline Dev Server pack extracted." else "Offline pack already up to date (or Lite edition).")
            }.toString()
        } catch (t: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("extracted", false)
                put("message", t.message ?: "Offline Dev Server pack extraction failed.")
            }.toString()
        }
    }

    @JavascriptInterface
    fun listOfflineComponents(): String {
        return try {
            bootstrapManager.getOfflineComponentsSnapshot().toString()
        } catch (t: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("error", t.message ?: "Failed to list offline components.")
                put("components", org.json.JSONArray())
                put("totalInstalledBytes", 0L)
            }.toString()
        }
    }

    @JavascriptInterface
    fun extractOfflineComponent(componentId: String): String {
        return try {
            bootstrapManager.extractOfflineComponent(componentId).toString()
        } catch (t: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("id", componentId)
                put("error", t.message ?: "Offline component extraction failed.")
            }.toString()
        }
    }

    @JavascriptInterface
    fun removeOfflineComponent(componentId: String): String {
        return try {
            bootstrapManager.removeOfflineComponent(componentId).toString()
        } catch (t: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("id", componentId)
                put("removed", false)
                put("error", t.message ?: "Offline component removal failed.")
            }.toString()
        }
    }

    private fun syncLiveKeyToExtensionGateway(providerId: String, apiKey: String): Boolean {
        val svc = serviceProvider() ?: return false
        return try {
            val cleanId = providerId.trim().lowercase()
            val url = URL("${svc.getServerUrl()}/api/experimental/provider/custom/key")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 2000
                readTimeout = 3000
                setRequestProperty("Authorization", svc.getAuthHeader())
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("id", cleanId)
                put("apiKey", apiKey.trim())
            }.toString()
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload) }
            val code = conn.responseCode
            conn.disconnect()
            code in 200..299
        } catch (_: Throwable) {
            false
        }
    }

    private fun removeLiveKeyFromExtensionGateway(providerId: String): Boolean {
        val svc = serviceProvider() ?: return false
        return try {
            val cleanId = providerId.trim().lowercase()
            val url = URL("${svc.getServerUrl()}/api/experimental/provider/custom/key/${URLEncoder.encode(cleanId, "UTF-8")}")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "DELETE"
                connectTimeout = 2000
                readTimeout = 3000
                setRequestProperty("Authorization", svc.getAuthHeader())
            }
            val code = conn.responseCode
            conn.disconnect()
            code in 200..299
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
                    URLEncoder.encode(bootstrapManager.getActiveWorkspaceDir().absolutePath, "UTF-8")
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

    private fun removeCredentialsFromLoopbackOpencode(providerId: String): Boolean {
        val svc = serviceProvider() ?: return false
        return try {
            val cleanId = providerId.trim().lowercase()
            val listUrl = URL("${svc.getServerUrl()}/api/credential")
            val conn = (listUrl.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 2000
                readTimeout = 4000
                setRequestProperty("Authorization", svc.getAuthHeader())
            }
            val code = conn.responseCode
            val body = if (code in 200..299) conn.inputStream.bufferedReader().readText() else ""
            conn.disconnect()
            if (code !in 200..299 || body.isBlank()) return false

            val arr = JSONObject(body).optJSONArray("data") ?: JSONArray()
            var removedAny = false
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val credId = item.optString("id")
                val integId = item.optString("integrationID").lowercase()
                if (credId.isNotEmpty() && integId == cleanId) {
                    val delUrl = URL("${svc.getServerUrl()}/api/credential/${URLEncoder.encode(credId, "UTF-8")}")
                    val delConn = (delUrl.openConnection() as HttpURLConnection).apply {
                        requestMethod = "DELETE"
                        connectTimeout = 2000
                        readTimeout = 4000
                        setRequestProperty("Authorization", svc.getAuthHeader())
                    }
                    val delCode = delConn.responseCode
                    delConn.disconnect()
                    if (delCode in 200..299) removedAny = true
                }
            }
            removedAny
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun triggerHaptic(kind: String) {
        val clean = kind.trim().lowercase()
        if (clean.isEmpty()) return
        onTriggerHaptic(clean)
    }

    @JavascriptInterface
    fun syncGithubAuthMeta(json: String): Boolean {
        return runCatching {
            val trimmed = json.trim()
            if (trimmed.isEmpty()) {
                vault.clearGithubAuthMeta()
                return@runCatching true
            }
            val parsed = JSONObject(trimmed)
            val safe = JSONObject().apply {
                put("connected", parsed.optBoolean("connected", false))
                put("status", parsed.optString("status", "disconnected"))
                put("oauthConfigured", parsed.optBoolean("oauthConfigured", false))
                put("updatedAt", parsed.optLong("updatedAt", System.currentTimeMillis()))
                parsed.optJSONObject("activeAccount")?.let { acc ->
                    put("activeAccount", JSONObject().apply {
                        put("id", acc.optString("id"))
                        put("login", acc.optString("login"))
                        put("name", acc.optString("name"))
                        put("email", acc.optString("email"))
                        put("avatarUrl", acc.optString("avatarUrl"))
                        put("source", acc.optString("source"))
                        put("status", acc.optString("status"))
                        acc.optJSONArray("scopes")?.let { put("scopes", it) }
                    })
                }
            }
            vault.saveGithubAuthMeta(safe.toString())
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun getGithubAuthMeta(): String {
        return vault.getGithubAuthMeta() ?: ""
    }

    @JavascriptInterface
    fun clearGithubAuthMeta(): Boolean {
        return runCatching {
            vault.clearGithubAuthMeta()
            true
        }.getOrDefault(false)
    }

    companion object {
        private const val TERMINAL_PREFS_NAME = "freecode_terminal_prefs"
        private const val KEY_TERMINAL_PREFS_JSON = "prefs_json"
        private const val DEFAULT_TERMINAL_PREFS_JSON =
            """{"logLevel":"normal","keyLogging":false,"pluginErrorNotifications":true,"crashReportNotifications":true,"softKeyboardEnabled":true,"softKeyboardOnlyIfNoHardware":false,"marginAdjustment":true,"fontSize":7,"themePreset":"ember-dark","cursorStyle":"underline","cursorBlink":true,"promptStyle":"powerline","nerdFontIcons":true,"cleanLs":true}"""
    }
}
