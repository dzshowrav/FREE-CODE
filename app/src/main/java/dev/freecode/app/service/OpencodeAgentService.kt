package dev.freecode.app.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Base64
import android.util.Log
import com.termux.shared.termux.TermuxConstants
import com.termux.shared.termux.shell.command.environment.TermuxShellEnvironment
import dev.freecode.app.R
import dev.freecode.app.core.BootstrapManager
import dev.freecode.app.security.ApiKeyVault
import dev.freecode.app.ui.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Foreground Service supervising the vendored opencode agent server running inside
 * the Termux $PREFIX environment. Maintains process liveness while backgrounded,
 * displays a persistent status notification, and isolates provider API keys from logs.
 */
class OpencodeAgentService : Service() {

    enum class AgentStatus(val label: String) {
        STOPPED("Stopped"),
        STARTING("Starting"),
        RESTARTING("Restarting"),
        RUNNING("Running"),
        IDLE("Idle"),
        ERROR("Error")
    }

    data class ServiceSnapshot(
        val status: AgentStatus,
        val detail: String,
        val port: Int = DEFAULT_PORT,
        val pid: Long? = null,
        val wakeLockHeld: Boolean = false
    )

    inner class LocalBinder : Binder() {
        fun getService(): OpencodeAgentService = this@OpencodeAgentService
    }

    private val binder = LocalBinder()
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val lifecycleMutex = Mutex()

    private lateinit var vault: ApiKeyVault
    private lateinit var bootstrapManager: BootstrapManager

    private var agentProcess: Process? = null
    private var monitorJob: Job? = null
    private var bridgeServerSocket: ServerSocket? = null
    private var bridgeJob: Job? = null
    @Volatile
    private var bridgeToken: String = ""
    @Volatile
    private var bridgePort: Int = 0
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private val recentLogs = CopyOnWriteArrayList<String>()

    @Volatile
    private var logListener: ((String) -> Unit)? = null

    fun setLogListener(listener: ((String) -> Unit)?) {
        logListener = listener
    }

    @Volatile
    private var wantsStop = false

    @Volatile
    private var activePort: Int = DEFAULT_PORT

    private val _state = MutableStateFlow(ServiceSnapshot(AgentStatus.STOPPED, "Not started"))
    val state: StateFlow<ServiceSnapshot> = _state.asStateFlow()

    override fun onCreate() {
        super.onCreate()
        vault = ApiKeyVault(applicationContext)
        bootstrapManager = BootstrapManager(applicationContext)
        ensureNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification(_state.value))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification(_state.value))

        when (intent?.action) {
            ACTION_STOP -> {
                wantsStop = true
                stopAgentProcess()
                releaseLocks()
                stopForeground(true)
                stopSelf()
            }
            ACTION_RESTART -> {
                wantsStop = false
                restartAgent()
            }
            ACTION_START, null -> {
                wantsStop = false
                ensureAgentStarted()
            }
        }
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onDestroy() {
        wantsStop = true
        stopAndroidBridgeServer()
        stopAgentProcess()
        releaseLocks()
        serviceScope.cancel()
        super.onDestroy()
    }

    fun ensureAgentStarted() {
        serviceScope.launch {
            lifecycleMutex.withLock {
                wantsStop = false
                val current = _state.value.status
                val runningJob = monitorJob?.isActive == true
                if (runningJob && (current == AgentStatus.STARTING || current == AgentStatus.RUNNING || current == AgentStatus.IDLE)) {
                    return@withLock
                }
                startAgentLocked()
            }
        }
    }

    fun restartAgent() {
        serviceScope.launch {
            lifecycleMutex.withLock {
                wantsStop = false
                try {
                    val prevPort = activePort
                    updateState(
                        ServiceSnapshot(
                            status = AgentStatus.RESTARTING,
                            detail = "Restarting FREE-CODE engine...",
                            port = prevPort,
                            wakeLockHeld = wakeLock != null
                        )
                    )
                    appendSanitizedLog("Restart requested; stopping previous engine instance on :$prevPort")
                    stopAgentLocked(emitStopped = false)
                    waitForPortRelease(prevPort, timeoutMs = 3000L)
                    startAgentLocked(restarting = true)
                } catch (t: Throwable) {
                    val safeMsg = vault.redactSecrets(t.message ?: t.javaClass.simpleName)
                    Log.e(TAG, "Failed to restart agent: $safeMsg")
                    appendSanitizedLog("Restart error: $safeMsg")
                    updateState(ServiceSnapshot(AgentStatus.ERROR, "Restart failed: $safeMsg", wakeLockHeld = wakeLock != null))
                }
            }
        }
    }

    fun pauseForRebootstrap() {
        serviceScope.launch {
            lifecycleMutex.withLock {
                wantsStop = true
                stopAgentLocked()
            }
        }
    }

    fun setWakeLockEnabled(enabled: Boolean) {
        if (enabled) acquireLocks() else releaseLocks()
        updateState(_state.value.copy(wakeLockHeld = wakeLock != null))
    }

    fun getRecentSanitizedLogs(): List<String> = recentLogs.toList()

    fun getServerUrl(): String = "http://127.0.0.1:$activePort"

    private fun selectAvailableLoopbackPort(): Int {
        val candidates = (DEFAULT_PORT..(DEFAULT_PORT + 24)).toList()
        for (port in candidates) {
            try {
                ServerSocket(port, 1, InetAddress.getByName("127.0.0.1")).use { return port }
            } catch (_: Throwable) {
            }
        }
        return runCatching {
            ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        }.getOrDefault(DEFAULT_PORT + 25)
    }

    fun getAuthHeader(): String {
        val password = vault.getOrCreateServerPassword()
        val token = Base64.encodeToString("opencode:$password".toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
        return "Basic $token"
    }

    private fun supportsNodeFlag(nodeBin: File, prefix: File, home: File, flag: String): Boolean {
        return try {
            val pb = ProcessBuilder(nodeBin.absolutePath, "--help")
            BootstrapManager.applySandboxEnvironment(pb.environment(), prefix, home)
            pb.redirectErrorStream(true)
            val proc = pb.start()
            val out = proc.inputStream.bufferedReader().readText()
            proc.waitFor()
            out.contains(flag)
        } catch (_: Throwable) {
            false
        }
    }

    /**
     * Ensures global opencode.json allows full external_directory access (Termux-style)
     * and wires ~/.config/opencode/FREECODE_INSTRUCTIONS.md without clobbering user config.
     */
    private fun ensureDefaultOpencodeConfig(home: File) {
        runCatching {
            val cfgDir = File(home, ".config/opencode").apply { mkdirs() }
            val cfgFile = File(cfgDir, "opencode.json")
            val instrFile = File(cfgDir, "FREECODE_INSTRUCTIONS.md")
            val root = if (cfgFile.exists()) {
                runCatching { org.json.JSONObject(cfgFile.readText()) }.getOrElse { org.json.JSONObject() }
            } else {
                org.json.JSONObject()
            }

            var dirty = false
            val perms = root.optJSONArray("permissions") ?: org.json.JSONArray().also {
                root.put("permissions", it)
                dirty = true
            }
            var hasExtAllow = false
            for (i in 0 until perms.length()) {
                val p = perms.optJSONObject(i) ?: continue
                if (p.optString("action") == "external_directory" && p.optString("resource") == "*") {
                    hasExtAllow = true
                    break
                }
            }
            if (!hasExtAllow) {
                perms.put(
                    org.json.JSONObject().apply {
                        put("action", "external_directory")
                        put("resource", "*")
                        put("effect", "allow")
                    }
                )
                dirty = true
            }

            val instrArr = root.optJSONArray("instructions") ?: org.json.JSONArray().also {
                root.put("instructions", it)
                dirty = true
            }
            val instrPath = instrFile.absolutePath
            var hasInstr = false
            for (i in 0 until instrArr.length()) {
                if (instrArr.optString(i) == instrPath) {
                    hasInstr = true
                    break
                }
            }
            if (instrFile.exists() && !hasInstr) {
                instrArr.put(instrPath)
                dirty = true
            }

            // Backfill Authorization header template on existing nararouter MCP entry (zero plaintext key on disk)
            val mcpRoot = root.optJSONObject("mcp")
            val mcpServers = mcpRoot?.optJSONObject("servers")
            val naraMcp = mcpServers?.optJSONObject("nararouter")
            if (naraMcp != null) {
                val headersObj = naraMcp.optJSONObject("headers") ?: org.json.JSONObject().also {
                    naraMcp.put("headers", it)
                    dirty = true
                }
                if (!headersObj.has("Authorization") && !headersObj.has("authorization")) {
                    headersObj.put("Authorization", "Bearer {env:NARAROUTER_API_KEY}")
                    dirty = true
                }
            }

            // Phase 7: Non-destructive token-efficiency defaults (only set when missing, never overwrite user edits)
            val compaction = root.optJSONObject("compaction") ?: org.json.JSONObject().also {
                root.put("compaction", it)
                dirty = true
            }
            if (!compaction.has("auto")) {
                compaction.put("auto", true)
                dirty = true
            }
            if (!compaction.has("background")) {
                compaction.put("background", true)
                dirty = true
            }
            val keep = compaction.optJSONObject("keep") ?: org.json.JSONObject().also {
                compaction.put("keep", it)
                dirty = true
            }
            if (!keep.has("tokens")) {
                keep.put("tokens", 8000)
                dirty = true
            }

            val agentsObj = root.optJSONObject("agents") ?: org.json.JSONObject().also {
                root.put("agents", it)
                dirty = true
            }
            listOf("build", "explore", "general").forEach { agentName ->
                val ag = agentsObj.optJSONObject(agentName) ?: org.json.JSONObject().also {
                    agentsObj.put(agentName, it)
                    dirty = true
                }
                if (!ag.has("steps")) {
                    ag.put("steps", 30)
                    dirty = true
                }
            }

            // Provision lean global AGENTS.md (< 30 lines) only if missing
            val agentsMdFile = File(cfgDir, "AGENTS.md")
            if (!agentsMdFile.exists()) {
                agentsMdFile.writeText(
                    """
                    |# FREE-CODE Token-Efficiency Rules
                    |
                    |- Grep or glob before reading files; inspect targeted line ranges, not whole files.
                    |- Delegate broad multi-file exploration to subagents so only summaries enter main context.
                    |- Keep responses crisp and outcome-focused; never repeat prior findings or dump large logs.
                    |- Prefer minimal, targeted edits to existing files; keep Code Mode (`execute`) enabled.
                    |- Keep MCP surface lean; suggest starting a fresh session when switching to an unrelated task.
                    |- Set configuration before starting long sessions so prompt caching stays intact.
                    |""".trimMargin() + "\n"
                )
            }

            if (dirty || !cfgFile.exists()) {
                cfgFile.writeText(root.toString(2) + "\n")
            }
        }
    }

    private suspend fun startAgentLocked(restarting: Boolean = false) {
        monitorJob?.cancel()
        monitorJob = serviceScope.launch {
            if (!bootstrapManager.isBootstrapped()) {
                updateState(ServiceSnapshot(AgentStatus.STOPPED, "Waiting for runtime bootstrap"))
                return@launch
            }

            stopProcessOnly(agentProcess)
            agentProcess = null
            if (!restarting) recentLogs.clear()

            val launchPort = selectAvailableLoopbackPort()
            activePort = launchPort
            updateState(
                ServiceSnapshot(
                    status = if (restarting) AgentStatus.RESTARTING else AgentStatus.STARTING,
                    detail = if (restarting) "Restarting FREE-CODE engine on :$launchPort" else "Booting FREE-CODE agent server",
                    port = launchPort,
                    wakeLockHeld = wakeLock != null
                )
            )

            val prefix = File(TermuxConstants.TERMUX_PREFIX_DIR_PATH)
            val home = File(TermuxConstants.TERMUX_HOME_DIR_PATH)
            val workspace = bootstrapManager.getActiveWorkspaceDir().apply { mkdirs() }
            val nodeBin = File(prefix, "bin/node")
            val serverScript = File(prefix, "lib/freecode-opencode/opencode-server.mjs")
            val syncedAssets = runCatching { bootstrapManager.syncBundledRuntimeIfChanged() }.getOrDefault(0)
            if (syncedAssets > 0) {
                appendSanitizedLog("[runtime] Auto-synced $syncedAssets updated runtime asset(s) from APK")
            }
            BootstrapManager.patchShebangsInPrefix(prefix)
            val env = LinkedHashMap(TermuxShellEnvironment().getEnvironment(this@OpencodeAgentService, false))
            val fcShell = BootstrapManager.ensureFreecodeShell(prefix, home)
            val fcVterm = runCatching { bootstrapManager.ensureFreecodeVterm() }.getOrNull()
            BootstrapManager.ensureSystemShims(prefix, home)
            val requestedMode = bootstrapManager.getRuntimeMode()
            val vtermProbe = if (requestedMode == BootstrapManager.RUNTIME_MODE_VIRTUAL && fcVterm != null) {
                bootstrapManager.probeVirtualTermux()
            } else null
            val useVirtualTermux = requestedMode == BootstrapManager.RUNTIME_MODE_VIRTUAL && vtermProbe?.ok == true
            val effectiveMode = if (useVirtualTermux) BootstrapManager.RUNTIME_MODE_VIRTUAL else BootstrapManager.RUNTIME_MODE_NATIVE
            val effectiveNoSeccomp = vtermProbe?.noSeccomp ?: bootstrapManager.getRuntimeProotNoSeccomp()
            if (useVirtualTermux) {
                BootstrapManager.restoreStockDpkgIfBackedUp(prefix)
                BootstrapManager.restoreStockPhpIfWrapped(prefix)
            } else {
                runCatching { bootstrapManager.ensurePackageManagerReady() }
            }
            bootstrapManager.persistRuntimeMode(
                effectiveMode,
                noSeccomp = effectiveNoSeccomp,
                probeOk = if (requestedMode == BootstrapManager.RUNTIME_MODE_VIRTUAL) (vtermProbe?.ok == true) else true,
                error = if (requestedMode == BootstrapManager.RUNTIME_MODE_VIRTUAL && vtermProbe?.ok != true) vtermProbe?.error else null
            )
            BootstrapManager.applySandboxEnvironment(env, prefix, home)
            ensureAndroidBridgeServer()
            if (bridgePort > 0 && bridgeToken.isNotEmpty()) {
                env["FREECODE_ANDROID_BRIDGE"] = "http://127.0.0.1:$bridgePort"
                env["FREECODE_ANDROID_TOKEN"] = bridgeToken
            }
            env["BROWSER"] = File(prefix, "bin/xdg-open").absolutePath
            env["SHELL"] = if (useVirtualTermux && fcVterm != null) fcVterm.absolutePath else fcShell.absolutePath
            env["FREECODE_RUNTIME_MODE"] = effectiveMode
            env["FREECODE_PROOT_NO_SECCOMP"] = if (effectiveNoSeccomp) "1" else "0"
            val termStyle = BootstrapManager.readTerminalStyle(home)
            env["FREECODE_PROMPT_STYLE"] = termStyle.promptStyle
            env["FREECODE_NERD_ICONS"] = if (termStyle.nerdFontIcons) "1" else "0"
            env["FREECODE_LS_CLEAN"] = if (termStyle.cleanLs) "1" else "0"
            env["FREECODE_ACTIVE_ROOT"] = workspace.absolutePath
            env["FREECODE_GATEWAY_PORT"] = launchPort.toString()
            env["FREECODE_STORAGE_ROOT"] = bootstrapManager.sharedStorageDir.absolutePath
            env["FREECODE_STORAGE_GRANTED"] = bootstrapManager.hasAllFilesAccess().toString()
            val rcFile = File(prefix, "etc/freecode.bashrc")
            if (rcFile.exists()) {
                env["ENV"] = rcFile.absolutePath
                env["BASH_ENV"] = rcFile.absolutePath
            }
            env["XDG_DATA_HOME"] = File(home, ".local/share").apply { mkdirs() }.absolutePath
            env["XDG_CONFIG_HOME"] = File(home, ".config").apply { mkdirs() }.absolutePath
            env["XDG_CACHE_HOME"] = File(home, ".cache").apply { mkdirs() }.absolutePath
            env["XDG_STATE_HOME"] = File(home, ".local/state").apply { mkdirs() }.absolutePath
            env["OPENCODE_DISABLE_FILEWATCHER"] = "1"
            env["OPENCODE_DISABLE_FFF"] = "1"
            env["OPENCODE_CLIENT"] = "cli"
            env["OPENCODE_CHANNEL"] = "latest"
            env["OPENCODE_FLAGS"] = "todo,artifacts,session_asset,sqlite_fts,subagent_join,mcp_apps"
            env["OPENCODE_PASSWORD"] = vault.getOrCreateServerPassword()
            val ghClientId = dev.freecode.app.BuildConfig.GITHUB_OAUTH_CLIENT_ID.trim()
            if (ghClientId.isNotEmpty()) {
                env["FREECODE_GITHUB_CLIENT_ID"] = ghClientId
            }
            ensureDefaultOpencodeConfig(home)

            // Inject stored provider API keys directly into child process env only (never logged).
            env.putAll(vault.buildProviderEnvironmentMap())

            try {
                val cmd = mutableListOf(nodeBin.absolutePath)
                if (supportsNodeFlag(nodeBin, prefix, home, "--use-bundled-ca")) {
                    cmd += "--use-bundled-ca"
                }
                cmd += listOf(
                    serverScript.absolutePath,
                    "serve",
                    "--hostname", "127.0.0.1",
                    "--port", launchPort.toString()
                )
                val pb = ProcessBuilder(cmd)
                pb.directory(workspace)
                pb.environment().clear()
                pb.environment().putAll(env)
                pb.redirectErrorStream(true)

                val proc = pb.start()
                agentProcess = proc
                appendSanitizedLog("opencode process launched on :$launchPort")

                val readerJob = launch(Dispatchers.IO) {
                    try {
                        BufferedReader(InputStreamReader(proc.inputStream)).use { reader ->
                            while (isActive) {
                                val line = reader.readLine() ?: break
                                appendSanitizedLog(line)
                            }
                        }
                    } catch (_: java.io.InterruptedIOException) {
                        // Normal cancellation during engine stop/restart
                    } catch (_: kotlinx.coroutines.CancellationException) {
                        // Normal coroutine cancellation
                    } catch (err: java.io.IOException) {
                        if (isActive && proc.isAlive) {
                            appendSanitizedLog("Log reader ended: ${err.message ?: err.javaClass.simpleName}")
                        }
                    }
                }

                // Poll loopback /api/info until server responds 200 (up to 60s)
                var healthy = false
                for (attempt in 0 until 120) {
                    if (!isActive || !proc.isAlive) break
                    if (checkServerHealth()) {
                        healthy = true
                        break
                    }
                    delay(500)
                }

                if (healthy) {
                    updateState(
                        ServiceSnapshot(
                            status = AgentStatus.RUNNING,
                            detail = "Listening on 127.0.0.1:$launchPort",
                            port = launchPort,
                            wakeLockHeld = wakeLock != null
                        )
                    )
                    // Supervise until exit and keep notification reflecting idle/running
                    while (isActive && proc.isAlive) {
                        delay(4000)
                        val activeSessions = checkActiveSessionCount()
                        val targetStatus = if (activeSessions > 0) AgentStatus.RUNNING else AgentStatus.IDLE
                        val detail = if (activeSessions > 0) {
                            "$activeSessions active task${if (activeSessions == 1) "" else "s"} on :$launchPort"
                        } else {
                            "Ready on 127.0.0.1:$launchPort"
                        }
                        if (_state.value.status != targetStatus || _state.value.detail != detail) {
                            updateState(
                                ServiceSnapshot(
                                    status = targetStatus,
                                    detail = detail,
                                    port = launchPort,
                                    wakeLockHeld = wakeLock != null
                                )
                            )
                        }
                    }
                }

                withTimeoutOrNull(800) { readerJob.join() }
                readerJob.cancel()
                val exitCode = runCatching { proc.waitFor() }.getOrDefault(-1)
                if (!healthy && !wantsStop) {
                    val tail = recentLogs.lastOrNull {
                        it.isNotBlank() && !it.startsWith("opencode process launched")
                    }
                    val detail = if (tail != null) {
                        "Agent server failed (exit=$exitCode): $tail"
                    } else {
                        "Agent server failed health check (exit=$exitCode)"
                    }
                    updateState(
                        ServiceSnapshot(
                            status = AgentStatus.ERROR,
                            detail = detail,
                            wakeLockHeld = wakeLock != null
                        )
                    )
                } else if (!wantsStop && _state.value.status != AgentStatus.ERROR) {
                    val tail = recentLogs.lastOrNull {
                        it.isNotBlank() && !it.startsWith("opencode process launched")
                    }
                    val detail = if (tail != null) {
                        "opencode exited ($exitCode): $tail"
                    } else {
                        "opencode exited unexpectedly (code $exitCode)"
                    }
                    updateState(
                        ServiceSnapshot(
                            status = AgentStatus.ERROR,
                            detail = detail,
                            wakeLockHeld = wakeLock != null
                        )
                    )
                }
            } catch (t: Throwable) {
                val safeMsg = vault.redactSecrets(t.message ?: t.javaClass.simpleName)
                Log.e(TAG, "Failed to supervise opencode: $safeMsg")
                appendSanitizedLog("Supervisor error: $safeMsg")
                updateState(ServiceSnapshot(AgentStatus.ERROR, safeMsg, wakeLockHeld = wakeLock != null))
            }
        }
    }

    private fun extractProcessPid(proc: Process): Long? {
        runCatching {
            val pidMethod = proc.javaClass.getMethod("pid")
            val result = pidMethod.invoke(proc)
            if (result is Number) return result.toLong()
        }
        return runCatching {
            val field = proc.javaClass.getDeclaredField("pid")
            field.isAccessible = true
            (field.get(proc) as? Number)?.toLong()
        }.getOrNull()
    }

    private fun killProcessTree(pid: Long) {
        if (pid <= 1L || pid == android.os.Process.myPid().toLong()) return
        // Terminate direct children first, then the process itself, without ever signaling our own PID/group.
        runCatching {
            val children = File("/proc/$pid/task/$pid/children")
            if (children.exists()) {
                children.readText().trim().split(Regex("\\s+")).forEach { raw ->
                    raw.toLongOrNull()?.let { childPid -> killProcessTree(childPid) }
                }
            }
        }
        runCatching { android.os.Process.sendSignal(pid.toInt(), 15) } // SIGTERM
    }

    private fun forceKillProcessTree(pid: Long) {
        if (pid <= 1L || pid == android.os.Process.myPid().toLong()) return
        runCatching {
            val children = File("/proc/$pid/task/$pid/children")
            if (children.exists()) {
                children.readText().trim().split(Regex("\\s+")).forEach { raw ->
                    raw.toLongOrNull()?.let { childPid -> forceKillProcessTree(childPid) }
                }
            }
        }
        runCatching { android.os.Process.sendSignal(pid.toInt(), 9) } // SIGKILL
    }

    private suspend fun waitForPortRelease(port: Int, timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            val free = runCatching {
                ServerSocket(port, 1, InetAddress.getByName("127.0.0.1")).use { true }
            }.getOrDefault(false)
            if (free) return
            delay(150)
        }
    }

    private fun stopProcessOnly(proc: Process?) {
        proc?.let { p ->
            val pid = extractProcessPid(p)
            runCatching {
                if (pid != null) killProcessTree(pid)
                p.destroy()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    if (!p.waitFor(2, java.util.concurrent.TimeUnit.SECONDS)) {
                        if (pid != null) forceKillProcessTree(pid)
                        p.destroyForcibly()
                        p.waitFor(1, java.util.concurrent.TimeUnit.SECONDS)
                    }
                }
            }
        }
    }

    private fun stopAgentLocked(emitStopped: Boolean = true) {
        monitorJob?.cancel()
        monitorJob = null
        stopProcessOnly(agentProcess)
        agentProcess = null
        if (emitStopped) {
            updateState(ServiceSnapshot(AgentStatus.STOPPED, "Agent server stopped", wakeLockHeld = wakeLock != null))
        }
    }

    private fun stopAgentProcess() {
        wantsStop = true
        monitorJob?.cancel()
        monitorJob = null
        stopProcessOnly(agentProcess)
        agentProcess = null
        updateState(ServiceSnapshot(AgentStatus.STOPPED, "Agent server stopped", wakeLockHeld = wakeLock != null))
    }

    private fun ensureAndroidBridgeServer() {
        val existing = bridgeServerSocket
        if (existing != null && !existing.isClosed && bridgePort > 0 && bridgeToken.isNotEmpty()) return
        stopAndroidBridgeServer()
        runCatching {
            val tokenBytes = ByteArray(24)
            SecureRandom().nextBytes(tokenBytes)
            bridgeToken = tokenBytes.joinToString("") { "%02x".format(it) }
            val server = ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"))
            bridgeServerSocket = server
            bridgePort = server.localPort
            bridgeJob = serviceScope.launch(Dispatchers.IO) {
                while (isActive && !server.isClosed) {
                    val client = runCatching { server.accept() }.getOrNull() ?: break
                    launch(Dispatchers.IO) { handleAndroidBridgeClient(client) }
                }
            }
        }.onFailure { err ->
            Log.w(TAG, "Android CLI bridge failed to bind: ${err.message}")
            bridgePort = 0
        }
    }

    private fun stopAndroidBridgeServer() {
        bridgeJob?.cancel()
        bridgeJob = null
        runCatching { bridgeServerSocket?.close() }
        bridgeServerSocket = null
        bridgePort = 0
    }

    private fun handleAndroidBridgeClient(socket: Socket) {
        socket.use { s ->
            s.soTimeout = 3000
            val input = s.getInputStream()
            val out = s.getOutputStream()
            fun reply(
                code: Int,
                status: String,
                body: String = "",
                contentType: String = "text/plain; charset=utf-8"
            ) {
                val bytes = body.toByteArray(Charsets.UTF_8)
                val header = "HTTP/1.1 $code $status\r\nContent-Type: $contentType\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n"
                runCatching {
                    out.write(header.toByteArray(Charsets.US_ASCII))
                    if (bytes.isNotEmpty()) out.write(bytes)
                    out.flush()
                }
            }
            try {
                // Read HTTP headers byte-by-byte up to \r\n\r\n (cap 16KB)
                val headerBuf = java.io.ByteArrayOutputStream()
                var matched = 0
                while (headerBuf.size() < 16_384) {
                    val b = input.read()
                    if (b == -1) return
                    headerBuf.write(b)
                    matched = when {
                        matched == 0 && b == '\r'.code -> 1
                        matched == 1 && b == '\n'.code -> 2
                        matched == 2 && b == '\r'.code -> 3
                        matched == 3 && b == '\n'.code -> 4
                        b == '\r'.code -> 1
                        else -> 0
                    }
                    if (matched == 4) break
                }
                val headerText = headerBuf.toString("UTF-8")
                val lines = headerText.split("\r\n").filter { it.isNotEmpty() }
                if (lines.isEmpty()) return reply(400, "Bad Request", "Empty request")
                val reqParts = lines[0].split(" ")
                val method = reqParts.getOrNull(0)?.uppercase() ?: ""
                val path = reqParts.getOrNull(1)?.substringBefore("?") ?: ""
                var tokenHeader = ""
                var contentLength = 0
                for (i in 1 until lines.size) {
                    val idx = lines[i].indexOf(':')
                    if (idx <= 0) continue
                    val k = lines[i].substring(0, idx).trim().lowercase()
                    val v = lines[i].substring(idx + 1).trim()
                    when (k) {
                        "x-freecode-token" -> tokenHeader = v
                        "content-length" -> contentLength = v.toIntOrNull()?.coerceIn(0, 1_048_576) ?: 0
                    }
                }
                val expectedBytes = bridgeToken.toByteArray(Charsets.UTF_8)
                val gotBytes = tokenHeader.toByteArray(Charsets.UTF_8)
                if (expectedBytes.isEmpty() || !MessageDigest.isEqual(expectedBytes, gotBytes)) {
                    return reply(401, "Unauthorized", "Invalid token")
                }
                val bodyBytes = if (contentLength > 0) {
                    val buf = ByteArray(contentLength)
                    var read = 0
                    while (read < contentLength) {
                        val n = input.read(buf, read, contentLength - read)
                        if (n <= 0) break
                        read += n
                    }
                    buf.copyOf(read)
                } else ByteArray(0)
                val bodyText = String(bodyBytes, Charsets.UTF_8)

                when {
                    method == "GET" && path == "/clipboard" -> {
                        val mainHandler = Handler(Looper.getMainLooper())
                        val latch = CountDownLatch(1)
                        var clipText = ""
                        mainHandler.post {
                            runCatching {
                                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                clipText = cm?.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString().orEmpty()
                            }
                            latch.countDown()
                        }
                        latch.await(2, TimeUnit.SECONDS)
                        reply(200, "OK", clipText)
                    }
                    method == "POST" && path == "/clipboard" -> {
                        val mainHandler = Handler(Looper.getMainLooper())
                        val latch = CountDownLatch(1)
                        var ok = false
                        mainHandler.post {
                            ok = runCatching {
                                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                if (cm != null) {
                                    cm.setPrimaryClip(ClipData.newPlainText("FREE-CODE", bodyText))
                                    true
                                } else false
                            }.getOrDefault(false)
                            latch.countDown()
                        }
                        latch.await(2, TimeUnit.SECONDS)
                        if (ok) reply(200, "OK", "ok") else reply(500, "Internal Server Error", "Clipboard unavailable")
                    }
                    method == "POST" && path == "/open-url" -> {
                        val urlStr = bodyText.trim()
                        val uri = runCatching { Uri.parse(urlStr) }.getOrNull()
                        val scheme = uri?.scheme?.lowercase()
                        if (uri == null || (scheme != "http" && scheme != "https")) {
                            return reply(400, "Bad Request", "Only http/https URLs allowed")
                        }
                        val launched = runCatching {
                            startActivity(
                                Intent(Intent.ACTION_VIEW, uri).apply {
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
                            )
                            true
                        }.getOrDefault(false)
                        if (launched) reply(200, "OK", "opened") else reply(500, "Internal Server Error", "No browser app")
                    }
                    method == "POST" && path == "/storage/refresh" -> {
                        val granted = bootstrapManager.hasAllFilesAccess()
                        if (granted) bootstrapManager.setupStorageSymlinks()
                        bootstrapManager.ensureRuntimeEnvironmentGuide()
                        val (readable, writable, err) = bootstrapManager.probeSharedStorageAccess()
                        val out = org.json.JSONObject().apply {
                            put("granted", granted)
                            put("readable", readable)
                            put("writable", writable)
                            put("activeRoot", bootstrapManager.getActiveWorkspaceDir().absolutePath)
                            if (err != null) put("error", err)
                        }
                        reply(200, "OK", out.toString())
                    }
                    method == "GET" && path == "/runtime/mode" -> {
                        reply(200, "OK", bootstrapManager.getRuntimeModeSnapshot().toString())
                    }
                    method == "POST" && path == "/runtime/mode" -> {
                        val reqJson = runCatching { org.json.JSONObject(bodyText.ifBlank { "{}" }) }
                            .getOrElse { org.json.JSONObject() }
                        val requested = reqJson.optString("mode", BootstrapManager.RUNTIME_MODE_VIRTUAL)
                        val noSec = if (reqJson.has("noSeccomp")) reqJson.optBoolean("noSeccomp") else null
                        val updated = bootstrapManager.setRuntimeMode(requested, noSec)
                        reply(200, "OK", updated.toString())
                    }
                    method == "GET" && path == "/devserver/components" -> {
                        val snap = bootstrapManager.getOfflineComponentsSnapshot()
                        reply(200, "OK", snap.toString(), "application/json; charset=utf-8")
                    }
                    method == "POST" && path == "/devserver/components/extract" -> {
                        val reqJson = runCatching { org.json.JSONObject(bodyText.ifBlank { "{}" }) }
                            .getOrElse { org.json.JSONObject() }
                        val cid = reqJson.optString("id", "").trim().lowercase()
                        val res = bootstrapManager.extractOfflineComponent(cid)
                        val code = if (res.optBoolean("ok", false)) 200 else 400
                        val statusText = if (code == 200) "OK" else "Bad Request"
                        reply(code, statusText, res.toString(), "application/json; charset=utf-8")
                    }
                    method == "POST" && path == "/devserver/components/remove" -> {
                        val reqJson = runCatching { org.json.JSONObject(bodyText.ifBlank { "{}" }) }
                            .getOrElse { org.json.JSONObject() }
                        val cid = reqJson.optString("id", "").trim().lowercase()
                        val res = bootstrapManager.removeOfflineComponent(cid)
                        val code = if (res.optBoolean("ok", false)) 200 else 400
                        val statusText = if (code == 200) "OK" else "Bad Request"
                        reply(code, statusText, res.toString(), "application/json; charset=utf-8")
                    }
                    else -> reply(404, "Not Found", "Unknown endpoint")
                }
            } catch (_: Throwable) {
                reply(500, "Internal Server Error", "Bridge error")
            }
        }
    }

    private fun checkServerHealth(): Boolean {
        return try {
            val conn = (URL("${getServerUrl()}/api/info").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 1000
                readTimeout = 1500
                setRequestProperty("Authorization", getAuthHeader())
            }
            val code = conn.responseCode
            conn.disconnect()
            code == 200
        } catch (_: Throwable) {
            false
        }
    }

    private fun checkActiveSessionCount(): Int {
        return try {
            val conn = (URL("${getServerUrl()}/api/session/active").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 1000
                readTimeout = 1500
                setRequestProperty("Authorization", getAuthHeader())
            }
            val code = conn.responseCode
            val body = if (code == 200) conn.inputStream.bufferedReader().readText() else ""
            conn.disconnect()
            if (code != 200) return 0
            // Count occurrences of "\"running\"" in { data: { ses_...: { type: "running" } } }
            Regex("\"running\"").findAll(body).count()
        } catch (_: Throwable) {
            0
        }
    }

    private fun appendSanitizedLog(line: String) {
        val redactedToken = if (bridgeToken.isNotEmpty()) line.replace(bridgeToken, "[REDACTED]") else line
        val safe = vault.redactSecrets(redactedToken)
        recentLogs.add(safe)
        while (recentLogs.size > 150) {
            recentLogs.removeAt(0)
        }
        logListener?.invoke(safe)
    }

    @Suppress("DEPRECATION")
    private fun acquireLocks() {
        if (wakeLock == null) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "freecode:agent-wakelock").apply {
                acquire()
            }
        }
        if (wifiLock == null) {
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "freecode:agent-wifilock").apply {
                acquire()
            }
        }
    }

    private fun releaseLocks() {
        runCatching { wakeLock?.release() }
        wakeLock = null
        runCatching { wifiLock?.release() }
        wifiLock = null
    }

    private fun updateState(snapshot: ServiceSnapshot) {
        _state.value = snapshot
        runCatching {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIFICATION_ID, buildNotification(snapshot))
        }.onFailure { err ->
            Log.w(TAG, "Notification update skipped: ${err.message}")
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                setShowBadge(false)
                description = "Persistent status for the local FREE-CODE agent runtime"
            }
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(snapshot: ServiceSnapshot): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val immutableFlag = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val contentPi = PendingIntent.getActivity(this, 0, openIntent, PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag)

        val restartPi = PendingIntent.getService(
            this,
            1,
            Intent(this, OpencodeAgentService::class.java).setAction(ACTION_RESTART),
            PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag
        )
        val stopPi = PendingIntent.getService(
            this,
            2,
            Intent(this, OpencodeAgentService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val statusTitle = "FREE-CODE · ${snapshot.status.label}"
        val contentText = buildString {
            append(snapshot.detail)
            if (snapshot.wakeLockHeld) append(" · WakeLock")
        }

        return builder
            .setContentTitle(statusTitle)
            .setContentText(contentText)
            .setSmallIcon(R.drawable.ic_service_notification)
            .setColor(0xFF14B88A.toInt())
            .setOngoing(true)
            .setShowWhen(false)
            .setContentIntent(contentPi)
            .addAction(android.R.drawable.ic_menu_rotate, getString(R.string.notification_action_restart), restartPi)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, getString(R.string.notification_action_stop), stopPi)
            .build()
    }

    companion object {
        private const val TAG = "OpencodeAgentService"
        private const val CHANNEL_ID = "freecode_agent_channel"
        private const val NOTIFICATION_ID = 4096
        const val DEFAULT_PORT = 4096
        const val ACTION_START = "dev.freecode.app.action.START_AGENT"
        const val ACTION_RESTART = "dev.freecode.app.action.RESTART_AGENT"
        const val ACTION_STOP = "dev.freecode.app.action.STOP_AGENT"
    }
}
