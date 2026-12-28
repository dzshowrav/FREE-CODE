package dev.freecode.app.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.FileObserver
import android.os.IBinder
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.ActionMode
import android.view.HapticFeedbackConstants
import android.view.ViewGroup
import android.widget.FrameLayout
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.termux.shared.termux.TermuxConstants
import dev.freecode.app.bridge.FreeCodeBridge
import dev.freecode.app.core.AppUpdateManager
import dev.freecode.app.core.BootstrapManager
import dev.freecode.app.security.ApiKeyVault
import dev.freecode.app.service.OpencodeAgentService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

class MainActivity : AppCompatActivity() {

    lateinit var webView: WebView
        private set

    private lateinit var bootstrapManager: BootstrapManager
    private lateinit var appUpdateManager: AppUpdateManager
    private lateinit var vault: ApiKeyVault
    private lateinit var bridge: FreeCodeBridge

    private var agentService: OpencodeAgentService? = null
    private var serviceBound = false
    private var observerJobStarted = false
    private val fileObservers = mutableListOf<FileObserver>()

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val binder = service as? OpencodeAgentService.LocalBinder ?: return
            val svc = binder.getService()
            agentService = svc
            serviceBound = true
            svc.setLogListener { line ->
                runOnUiThread {
                    if (this@MainActivity::webView.isInitialized) {
                        dispatchWebEvent(
                            "freecode:agent-log",
                            JSONObject().apply { put("line", line) }
                        )
                    }
                }
            }
            if (bootstrapManager.isBootstrapped()) {
                svc.ensureAgentStarted()
            }
            if (!observerJobStarted) {
                observerJobStarted = true
                lifecycleScope.launch {
                    svc.state.collectLatest { snap ->
                        val json = JSONObject().apply {
                            put("status", snap.status.name.lowercase())
                            put("label", snap.status.label)
                            put("detail", snap.detail)
                            put("port", snap.port)
                            put("wakeLockHeld", snap.wakeLockHeld)
                        }
                        dispatchWebEvent("freecode:service-status", json)
                    }
                }
            }
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            agentService?.setLogListener(null)
            agentService = null
            serviceBound = false
        }
    }

    // Multi-file SAF picker supporting any MIME type (documents, binaries, media, archives, source)
    private val filePickerLauncher = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris: List<Uri> ->
        if (uris.isEmpty()) return@registerForActivityResult
        lifecycleScope.launch(Dispatchers.IO) {
            for (uri in uris) {
                val payload = resolveOrStageFileAttachment(uri)
                withContext(Dispatchers.Main) {
                    if (payload.optBoolean("ok")) {
                        dispatchWebEvent("freecode:file-picked", payload.getJSONObject("attachment"))
                    } else {
                        dispatchWebEvent("freecode:attachment-error", payload)
                    }
                }
            }
        }
    }

    // Dedicated SAF root-folder picker for Workspace Welcome Screen & Root Switcher
    private val workspaceFolderPickerLauncher = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { treeUri: Uri? ->
        if (treeUri == null) return@registerForActivityResult
        runCatching {
            val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            contentResolver.takePersistableUriPermission(treeUri, flags)
        }
        lifecycleScope.launch(Dispatchers.IO) {
            val docId = runCatching { DocumentsContract.getTreeDocumentId(treeUri) }.getOrDefault("")
            val resolved = resolveExternalStorageDocId(treeUri.authority, docId)
            val payload = JSONObject().apply {
                put("uri", treeUri.toString())
                if (resolved != null) {
                    val dir = File(resolved)
                    val name = dir.name.ifBlank { docId.substringAfter(':').substringAfterLast('/').ifBlank { "storage" } }
                    put("ok", true)
                    put("path", dir.absolutePath)
                    put("name", name)
                    put("volume", docId.substringBefore(':', "primary"))
                    put("exists", dir.exists())
                    put("writable", dir.canWrite())
                } else {
                    put("ok", false)
                    put("error", "Could not resolve direct filesystem path — grant Full Storage Access or pick a folder inside Internal Storage / SD Card.")
                    put("name", docId.substringAfter(':').substringAfterLast('/').ifBlank { "folder" })
                }
            }
            withContext(Dispatchers.Main) {
                if (this@MainActivity::webView.isInitialized) {
                    dispatchWebEvent("freecode:workspace-root-picked", payload)
                }
            }
        }
    }

    // SAF folder picker supporting attaching any directory (mapped to real /storage path or staged)
    private val folderPickerLauncher = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { treeUri: Uri? ->
        if (treeUri == null) return@registerForActivityResult
        lifecycleScope.launch(Dispatchers.IO) {
            val payload = resolveOrStageFolderAttachment(treeUri)
            withContext(Dispatchers.Main) {
                if (payload.optBoolean("ok")) {
                    dispatchWebEvent("freecode:file-picked", payload.getJSONObject("attachment"))
                } else {
                    dispatchWebEvent("freecode:attachment-error", payload)
                }
            }
        }
    }

    private val storagePermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        syncStorageStatusToWeb()
    }

    private val allFilesAccessLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        syncStorageStatusToWeb()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.parseColor("#FAF7F2")
        window.navigationBarColor = Color.parseColor("#FAF7F2")
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }

        bootstrapManager = BootstrapManager(applicationContext)
        appUpdateManager = AppUpdateManager(applicationContext) { stateJson ->
            runOnUiThread {
                if (this@MainActivity::webView.isInitialized) {
                    dispatchWebEvent("freecode:update-state", stateJson)
                }
            }
        }
        appUpdateManager.cleanupIfAlreadyInstalled()
        vault = ApiKeyVault(applicationContext)

        val rootContainer = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#0B0C0F"))
        }

        webView = object : WebView(this) {
            override fun startActionMode(callback: ActionMode.Callback?): ActionMode? {
                notifyCustomSelectionMenu()
                return null
            }

            override fun startActionMode(callback: ActionMode.Callback?, type: Int): ActionMode? {
                notifyCustomSelectionMenu()
                return null
            }
        }.apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#0B0C0F"))
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = WebView.OVER_SCROLL_NEVER
            isFocusable = true
            isFocusableInTouchMode = true
        }
        rootContainer.addView(webView)

        // Resize the native container cleanly for soft keyboard (IME) & system navigation bar
        // so the composer smoothly tracks the top edge of the keyboard with zero gap/overlap.
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, insets ->
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val imeInsets = insets.getInsets(WindowInsetsCompat.Type.ime())
            val density = resources.displayMetrics.density
            val bottomPx = maxOf(sysBars.bottom, imeInsets.bottom)
            view.setPadding(sysBars.left, 0, sysBars.right, bottomPx)
            val topDp = sysBars.top / density
            val imeHeightDp = maxOf(0, imeInsets.bottom - sysBars.bottom) / density
            val imeOpen = if (imeInsets.bottom > sysBars.bottom + (40 * density)) "1" else "0"
            val js = """
                document.documentElement.style.setProperty('--fc-safe-top', '${topDp}px');
                document.documentElement.style.setProperty('--fc-safe-bottom', '0px');
                document.documentElement.style.setProperty('--fc-safe-left', '0px');
                document.documentElement.style.setProperty('--fc-safe-right', '0px');
                document.documentElement.style.setProperty('--fc-ime-height', '${imeHeightDp}px');
                document.documentElement.setAttribute('data-ime-open', '${imeOpen}');
            """.trimIndent()
            webView.post { webView.evaluateJavascript(js, null) }
            insets
        }

        setContentView(rootContainer)

        bridge = FreeCodeBridge(
            context = applicationContext,
            bootstrapManager = bootstrapManager,
            vault = vault,
            serviceProvider = { agentService },
            onStartBootstrap = { triggerBootstrap() },
            onRebootstrap = {
                agentService?.pauseForRebootstrap()
                bootstrapManager.resetRuntimeMarker()
                val initialState = BootstrapManager.ProgressState(
                    BootstrapManager.StepId.CHECK,
                    "Re-provisioning FREE-CODE local runtime",
                    5
                )
                bridge.latestBootstrapState = initialState
                runOnUiThread { dispatchWebEvent("freecode:bootstrap", bootstrapJson(initialState)) }
                triggerBootstrap()
            },
            onStartService = { startAndBindAgentService() },
            onOpenFilePicker = { runOnUiThread { filePickerLauncher.launch(arrayOf("*/*")) } },
            onOpenFolderPicker = { runOnUiThread { folderPickerLauncher.launch(null) } },
            onOpenWorkspaceFolderPicker = { runOnUiThread { workspaceFolderPickerLauncher.launch(null) } },
            onWorkspaceChanged = { runOnUiThread { startConfigFileObservers() } },
            onRequestStorageAccess = { runOnUiThread { launchStoragePermissionRequest() } },
            onSetSystemBarTheme = { theme -> runOnUiThread { applySystemBarTheme(theme) } },
            onTriggerHaptic = { kind -> runOnUiThread { performWebHaptic(kind) } },
            appUpdateManager = appUpdateManager,
            onInstallCppToolchain = {
                lifecycleScope.launch(Dispatchers.IO) {
                    val res = bootstrapManager.installOptionalCppToolchain { msg, pct ->
                        runOnUiThread {
                            if (this@MainActivity::webView.isInitialized) {
                                dispatchWebEvent(
                                    "freecode:toolchain-progress",
                                    JSONObject().apply {
                                        put("status", "installing")
                                        put("message", msg)
                                        put("progress", pct)
                                    }
                                )
                            }
                        }
                    }
                    runOnUiThread {
                        if (this@MainActivity::webView.isInitialized) {
                            if (res.isSuccess) {
                                dispatchWebEvent(
                                    "freecode:toolchain-progress",
                                    JSONObject().apply {
                                        put("status", "ready")
                                        put("message", "C/C++ toolchain ready (clang & make)")
                                        put("progress", 100)
                                    }
                                )
                                dispatchWebEvent(
                                    "freecode:config-file-changed",
                                    JSONObject().apply { put("file", "FREECODE_ENV.md") }
                                )
                            } else {
                                dispatchWebEvent(
                                    "freecode:toolchain-progress",
                                    JSONObject().apply {
                                        put("status", "error")
                                        put("message", res.exceptionOrNull()?.message ?: "Toolchain install failed")
                                        put("progress", 0)
                                    }
                                )
                            }
                        }
                    }
                }
            },
            onEmitWebEvent = { name, detail ->
                runOnUiThread {
                    if (this@MainActivity::webView.isInitialized) {
                        dispatchWebEvent(name, detail)
                    }
                }
            }
        )

        configureWebView(webView)
        startConfigFileObservers()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("window.__freeCodeHandleBack ? window.__freeCodeHandleBack() : false") { handled ->
                    if (handled != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })

        if (bootstrapManager.isBootstrapped()) {
            bootstrapManager.setupStorageSymlinks()
            runCatching { bootstrapManager.ensureRuntimeEnvironmentGuide() }
            lifecycleScope.launch(Dispatchers.IO) {
                val health = runCatching { bootstrapManager.ensurePackageManagerReady() }.getOrNull()
                if (health != null) {
                    runOnUiThread {
                        if (this@MainActivity::webView.isInitialized) {
                            dispatchWebEvent("freecode:pm-status", health.toJson())
                        }
                    }
                }
            }
            startAndBindAgentService()
        } else {
            bindService(Intent(this, OpencodeAgentService::class.java), serviceConnection, Context.BIND_AUTO_CREATE)
            triggerBootstrap()
        }
        // Check all non-draft GitHub releases silently on every app launch (ETag 304 = 0 quota)
        window.decorView.postDelayed({
            if (!isFinishing && !isDestroyed && this::appUpdateManager.isInitialized) {
                appUpdateManager.checkForUpdates(manual = false)
            }
        }, 1200L)
    }

    override fun onResume() {
        super.onResume()
        if (this::appUpdateManager.isInitialized) {
            appUpdateManager.onResumeMaybeContinueInstall()
        }
        if (this::bridge.isInitialized && this::webView.isInitialized) {
            syncStorageStatusToWeb()
        }
    }

    private fun performWebHaptic(kind: String) {
        if (!this@MainActivity::webView.isInitialized) return
        val constant = when (kind) {
            "tick" -> HapticFeedbackConstants.CLOCK_TICK
            "tap" -> HapticFeedbackConstants.KEYBOARD_TAP
            "confirm" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.CONFIRM
            } else {
                HapticFeedbackConstants.VIRTUAL_KEY
            }
            "reject" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.REJECT
            } else {
                HapticFeedbackConstants.LONG_PRESS
            }
            "long_press" -> HapticFeedbackConstants.LONG_PRESS
            else -> return
        }
        webView.performHapticFeedback(constant)
    }

    override fun onDestroy() {
        fileObservers.forEach { runCatching { it.stopWatching() } }
        fileObservers.clear()
        agentService?.setLogListener(null)
        if (serviceBound) {
            unbindService(serviceConnection)
            serviceBound = false
        }
        webView.destroy()
        super.onDestroy()
    }

    private fun notifyCustomSelectionMenu() {
        runOnUiThread {
            if (this::webView.isInitialized) {
                dispatchWebEvent("freecode:selection-menu", JSONObject())
            }
        }
    }

    private fun applySystemBarTheme(theme: String) {
        val isLight = theme != "dark"
        val bg = Color.parseColor(if (isLight) "#FAF7F2" else "#171310")
        window.statusBarColor = bg
        window.navigationBarColor = bg
        webView.setBackgroundColor(bg)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = isLight
        controller.isAppearanceLightNavigationBars = isLight
    }

    @Suppress("DEPRECATION")
    private fun startConfigFileObservers() {
        fileObservers.forEach { runCatching { it.stopWatching() } }
        fileObservers.clear()
        val activeWs = bootstrapManager.getActiveWorkspaceDir().apply { mkdirs() }
        val watchDirs = listOf(
            File(TermuxConstants.TERMUX_HOME_DIR_PATH, ".config/opencode").apply { mkdirs() },
            activeWs
        )
        val watchedNames = setOf("opencode.json", "FREECODE_INSTRUCTIONS.md", "mcp.json", ".mcp.json", "workspaces.json")
        val mask = FileObserver.CLOSE_WRITE or FileObserver.CREATE or FileObserver.DELETE or FileObserver.MOVED_TO
        for (dir in watchDirs) {
            runCatching {
                val obs = object : FileObserver(dir.absolutePath, mask) {
                    override fun onEvent(event: Int, path: String?) {
                        if (path == null) return
                        if (watchedNames.contains(path) || dir == activeWs) {
                            runOnUiThread {
                                if (this@MainActivity::webView.isInitialized) {
                                    val evName = if (watchedNames.contains(path)) "freecode:config-file-changed" else "freecode:workspace-changed"
                                    dispatchWebEvent(
                                        evName,
                                        JSONObject().apply {
                                            put("dir", dir.absolutePath)
                                            put("file", path)
                                        }
                                    )
                                }
                            }
                        }
                    }
                }
                obs.startWatching()
                fileObservers.add(obs)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(view: WebView) {
        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            // Scoped via res/xml/network_security_config.xml to 127.0.0.1 / localhost only
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
        }

        view.addJavascriptInterface(bridge, "FreeCodeNative")

        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val host = request.url.host ?: return false
                if (host == "appassets.androidplatform.net" || host == "127.0.0.1" || host == "localhost") {
                    return false
                }
                runCatching {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                dispatchWebEvent("freecode:bootstrap", bootstrapJson(bridge.latestBootstrapState))
                syncStorageStatusToWeb()
                agentService?.state?.value?.let { snap ->
                    val json = JSONObject().apply {
                        put("status", snap.status.name.lowercase())
                        put("label", snap.status.label)
                        put("detail", snap.detail)
                        put("port", snap.port)
                        put("wakeLockHeld", snap.wakeLockHeld)
                    }
                    dispatchWebEvent("freecode:service-status", json)
                }
            }
        }

        view.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
    }

    private fun startAndBindAgentService() {
        val intent = Intent(this, OpencodeAgentService::class.java).apply {
            action = OpencodeAgentService.ACTION_START
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
        bindService(Intent(this, OpencodeAgentService::class.java), serviceConnection, Context.BIND_AUTO_CREATE)
    }

    private fun triggerBootstrap() {
        lifecycleScope.launch(Dispatchers.IO) {
            val result = bootstrapManager.runBootstrap { state ->
                bridge.latestBootstrapState = state
                val json = bootstrapJson(state)
                runOnUiThread { dispatchWebEvent("freecode:bootstrap", json) }
            }
            if (result.isSuccess) {
                withContext(Dispatchers.Main) {
                    startAndBindAgentService()
                    agentService?.ensureAgentStarted()
                }
            }
        }
    }

    private fun bootstrapJson(state: BootstrapManager.ProgressState): JSONObject {
        return JSONObject().apply {
            put("step", state.step.name.lowercase())
            put("stepLabel", state.step.label)
            put("message", state.message)
            put("progress", state.progressPercent)
            put("ready", state.ready)
            put("error", state.error ?: JSONObject.NULL)
        }
    }

    private fun dispatchWebEvent(eventName: String, detail: JSONObject) {
        val script = "window.dispatchEvent(new CustomEvent(${JSONObject.quote(eventName)}, { detail: $detail }));"
        webView.evaluateJavascript(script, null)
    }

    private fun launchStoragePermissionRequest() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (Environment.isExternalStorageManager()) {
                syncStorageStatusToWeb()
                return
            }
            val appIntent = Intent(
                Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:$packageName")
            )
            val fallbackIntent = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
            runCatching {
                allFilesAccessLauncher.launch(appIntent)
            }.onFailure {
                runCatching { allFilesAccessLauncher.launch(fallbackIntent) }
            }
        } else {
            storagePermissionLauncher.launch(
                arrayOf(
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                )
            )
        }
    }

    private fun syncStorageStatusToWeb() {
        lifecycleScope.launch(Dispatchers.IO) {
            if (bootstrapManager.hasAllFilesAccess()) {
                bootstrapManager.setupStorageSymlinks()
            }
            runCatching { bootstrapManager.ensureRuntimeEnvironmentGuide() }
            val statusJson = JSONObject(bridge.getStorageStatus())
            withContext(Dispatchers.Main) {
                if (this@MainActivity::webView.isInitialized) {
                    dispatchWebEvent("freecode:storage-status", statusJson)
                }
            }
        }
    }

    private fun resolveOrStageFileAttachment(uri: Uri): JSONObject {
        return try {
            var name = "attachment"
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) name = cursor.getString(idx) ?: name
                }
            }
            val safeName = name.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val ext = safeName.substringAfterLast('.', "").lowercase()
            val mime = contentResolver.getType(uri)
                ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
                ?: "application/octet-stream"

            val directPath = resolveDocumentUriToPath(uri)
            if (directPath != null) {
                val directFile = File(directPath)
                if (directFile.exists() && directFile.isFile && directFile.canRead()) {
                    return JSONObject().apply {
                        put("ok", true)
                        put("attachment", JSONObject().apply {
                            put("name", directFile.name)
                            put("mime", mime)
                            put("uri", Uri.fromFile(directFile).toString())
                            put("path", directFile.absolutePath)
                            put("kind", "file")
                            put("size", directFile.length())
                            put("sourceMode", "path")
                        })
                    }
                }
            }

            // Stage SAF content:// files cleanly into workspace/.freecode-attachments/ (up to 20 MB opencode limit)
            val attachDir = File(bootstrapManager.getActiveWorkspaceDir(), ".freecode-attachments").apply { mkdirs() }
            val stagedFile = File(attachDir, "${System.currentTimeMillis()}-$safeName")
            var total = 0L
            val maxBytes = 20L * 1024L * 1024L
            contentResolver.openInputStream(uri)?.use { input ->
                FileOutputStream(stagedFile).use { output ->
                    val buf = ByteArray(16384)
                    while (true) {
                        val r = input.read(buf)
                        if (r == -1) break
                        total += r
                        if (total > maxBytes) {
                            output.close()
                            stagedFile.delete()
                            return JSONObject().apply {
                                put("ok", false)
                                put("error", "File exceeds opencode's 20 MB attachment limit: $name")
                            }
                        }
                        output.write(buf, 0, r)
                    }
                }
            } ?: return JSONObject().apply {
                put("ok", false)
                put("error", "Unable to open selected file: $name")
            }

            JSONObject().apply {
                put("ok", true)
                put("attachment", JSONObject().apply {
                    put("name", name)
                    put("mime", mime)
                    put("uri", Uri.fromFile(stagedFile).toString())
                    put("path", stagedFile.absolutePath)
                    put("kind", "file")
                    put("size", total)
                    put("sourceMode", "staged")
                })
            }
        } catch (t: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("error", t.message ?: "Failed to attach file")
            }
        }
    }

    private fun resolveOrStageFolderAttachment(treeUri: Uri): JSONObject {
        return try {
            val docId = DocumentsContract.getTreeDocumentId(treeUri)
            val directPath = resolveExternalStorageDocId(treeUri.authority, docId)
            if (directPath != null) {
                val directDir = File(directPath)
                if (directDir.exists() && directDir.isDirectory && directDir.canRead()) {
                    val count = directDir.listFiles()?.size?.toLong() ?: 0L
                    return JSONObject().apply {
                        put("ok", true)
                        put("attachment", JSONObject().apply {
                            put("name", directDir.name.ifEmpty { "folder" })
                            put("mime", "application/x-directory")
                            put("uri", Uri.fromFile(directDir).toString())
                            put("path", directDir.absolutePath)
                            put("kind", "directory")
                            put("size", count)
                            put("sourceMode", "path")
                        })
                    }
                }
            }

            // Fallback when All-Files permission isn't granted yet: copy folder contents (<=20 MB, <=200 files)
            val folderLabel = docId.substringAfter(':').substringAfterLast('/').ifBlank { "folder" }
            val safeLabel = folderLabel.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val stagingRoot = File(
                bootstrapManager.getActiveWorkspaceDir(),
                ".freecode-attachments/${System.currentTimeMillis()}-$safeLabel"
            ).apply { mkdirs() }
            val stats = StageStats()
            copyTreeIntoDir(treeUri, docId, stagingRoot, depth = 0, stats = stats)

            JSONObject().apply {
                put("ok", true)
                put("attachment", JSONObject().apply {
                    put("name", folderLabel)
                    put("mime", "application/x-directory")
                    put("uri", Uri.fromFile(stagingRoot).toString())
                    put("path", stagingRoot.absolutePath)
                    put("kind", "directory")
                    put("size", stats.files.toLong())
                    put("sourceMode", "staged")
                })
            }
        } catch (t: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("error", t.message ?: "Failed to attach folder")
            }
        }
    }

    private data class StageStats(var files: Int = 0, var bytes: Long = 0L)

    private fun copyTreeIntoDir(
        treeUri: Uri,
        docId: String,
        targetDir: File,
        depth: Int,
        stats: StageStats
    ) {
        if (depth > 5 || stats.files >= 200 || stats.bytes >= 20L * 1024L * 1024L) return
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId)
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE
        )
        contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
            val idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
            val nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
            val mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
            while (cursor.moveToNext()) {
                if (stats.files >= 200 || stats.bytes >= 20L * 1024L * 1024L) break
                val childId = if (idIdx >= 0) cursor.getString(idIdx) else continue
                val childName = (if (nameIdx >= 0) cursor.getString(nameIdx) else null) ?: "item"
                val childMime = if (mimeIdx >= 0) cursor.getString(mimeIdx) else ""
                val safeChild = childName.replace(Regex("[/\\\\]"), "_")
                if (childMime == DocumentsContract.Document.MIME_TYPE_DIR) {
                    val subDir = File(targetDir, safeChild).apply { mkdirs() }
                    copyTreeIntoDir(treeUri, childId, subDir, depth + 1, stats)
                } else {
                    val outFile = File(targetDir, safeChild)
                    val childUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, childId)
                    contentResolver.openInputStream(childUri)?.use { input ->
                        FileOutputStream(outFile).use { output ->
                            val buf = ByteArray(16384)
                            while (true) {
                                val r = input.read(buf)
                                if (r == -1) break
                                stats.bytes += r
                                if (stats.bytes > 20L * 1024L * 1024L) break
                                output.write(buf, 0, r)
                            }
                        }
                    }
                    stats.files += 1
                }
            }
        }
    }

    private fun resolveDocumentUriToPath(uri: Uri): String? {
        if (uri.scheme == "file") return uri.path
        if (DocumentsContract.isDocumentUri(this, uri)) {
            val docId = DocumentsContract.getDocumentId(uri)
            return resolveExternalStorageDocId(uri.authority, docId)
        }
        return null
    }

    private fun resolveExternalStorageDocId(authority: String?, docId: String): String? {
        return BootstrapManager.resolveExternalStorageDocId(
            authority = authority,
            docId = docId,
            extRoot = Environment.getExternalStorageDirectory().absolutePath
        )
    }
}
