package dev.freecode.app.ui

import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.provider.OpenableColumns
import android.util.Base64
import android.view.ViewGroup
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
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import dev.freecode.app.bridge.FreeCodeBridge
import dev.freecode.app.core.BootstrapManager
import dev.freecode.app.security.ApiKeyVault
import dev.freecode.app.service.OpencodeAgentService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    lateinit var webView: WebView
        private set

    private lateinit var bootstrapManager: BootstrapManager
    private lateinit var vault: ApiKeyVault
    private lateinit var bridge: FreeCodeBridge

    private var agentService: OpencodeAgentService? = null
    private var serviceBound = false
    private var observerJobStarted = false

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val binder = service as? OpencodeAgentService.LocalBinder ?: return
            val svc = binder.getService()
            agentService = svc
            serviceBound = true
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
            agentService = null
            serviceBound = false
        }
    }

    // Explicitly allowed OS security-boundary file picker (Android Storage Access Framework)
    private val filePickerLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        lifecycleScope.launch(Dispatchers.IO) {
            val payload = readPickedFileAsAttachment(uri) ?: return@launch
            withContext(Dispatchers.Main) {
                dispatchWebEvent("freecode:file-picked", payload)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.parseColor("#0E1116")
        window.navigationBarColor = Color.parseColor("#0E1116")

        bootstrapManager = BootstrapManager(applicationContext)
        vault = ApiKeyVault(applicationContext)

        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#0E1116"))
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = WebView.OVER_SCROLL_NEVER
        }

        // Apply safe-area padding via CSS variables on root if needed + adjustResize keyboard insets
        ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            val density = resources.displayMetrics.density
            val topDp = (sysBars.top / density)
            val bottomDp = (sysBars.bottom / density)
            val leftDp = (sysBars.left / density)
            val rightDp = (sysBars.right / density)
            val js = """
                document.documentElement.style.setProperty('--fc-safe-top', '${topDp}px');
                document.documentElement.style.setProperty('--fc-safe-bottom', '${bottomDp}px');
                document.documentElement.style.setProperty('--fc-safe-left', '${leftDp}px');
                document.documentElement.style.setProperty('--fc-safe-right', '${rightDp}px');
            """.trimIndent()
            webView.post { webView.evaluateJavascript(js, null) }
            insets
        }

        setContentView(webView)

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
                    "Re-provisioning Termux & opencode runtime",
                    5
                )
                bridge.latestBootstrapState = initialState
                runOnUiThread { dispatchWebEvent("freecode:bootstrap", bootstrapJson(initialState)) }
                triggerBootstrap()
            },
            onStartService = { startAndBindAgentService() },
            onOpenFilePicker = { runOnUiThread { filePickerLauncher.launch(arrayOf("*/*")) } }
        )

        configureWebView(webView)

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
            startAndBindAgentService()
        } else {
            bindService(Intent(this, OpencodeAgentService::class.java), serviceConnection, Context.BIND_AUTO_CREATE)
            triggerBootstrap()
        }
    }

    override fun onDestroy() {
        if (serviceBound) {
            unbindService(serviceConnection)
            serviceBound = false
        }
        webView.destroy()
        super.onDestroy()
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

    private fun readPickedFileAsAttachment(uri: Uri): JSONObject? {
        return try {
            val mime = contentResolver.getType(uri) ?: "application/octet-stream"
            var name = "attachment"
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) name = cursor.getString(idx) ?: name
                }
            }
            val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
            if (bytes.size > 4 * 1024 * 1024) return null
            val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
            JSONObject().apply {
                put("filename", name)
                put("mime", mime)
                put("url", "data:$mime;base64,$b64")
                put("size", bytes.size)
            }
        } catch (_: Throwable) {
            null
        }
    }
}
