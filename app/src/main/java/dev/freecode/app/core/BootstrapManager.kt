package dev.freecode.app.core

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.system.Os
import android.util.Log
import androidx.core.content.ContextCompat
import com.termux.shared.file.FileUtils
import com.termux.shared.termux.TermuxConstants
import com.termux.shared.termux.file.TermuxFileUtils
import com.termux.shared.termux.shell.command.environment.TermuxShellEnvironment
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream
import java.util.zip.ZipInputStream

/**
 * First-run bootstrap & provisioning coordinator for FREE-CODE:
 *  1. Extracts the embedded Termux core prefix from libtermux-bootstrap.so (reusing Termux's
 *     SYMLINKS.txt + staging atomic rename flow).
 *  2. Provisions Termux proot + Node.js v26 runtime packages for the device ABI with SHA-256 verification.
 *  3. Installs the vendored opencode headless server runtime into $PREFIX/lib/freecode-opencode.
 */
class BootstrapManager(private val context: Context) {

    enum class StepId(val label: String) {
        CHECK("Checking environment"),
        EXTRACT_PREFIX("Installing Termux execution core"),
        PROVISION_RUNTIME("Provisioning Node.js & proot runtime"),
        INSTALL_OPENCODE("Installing opencode agent engine"),
        READY("Ready"),
        ERROR("Bootstrap failed")
    }

    data class ProgressState(
        val step: StepId,
        val message: String,
        val progressPercent: Int,
        val ready: Boolean = false,
        val error: String? = null
    )

    private val prefixDir = File(TermuxConstants.TERMUX_PREFIX_DIR_PATH)
    private val stagingDir = File(TermuxConstants.TERMUX_STAGING_PREFIX_DIR_PATH)
    private val homeDir = File(TermuxConstants.TERMUX_HOME_DIR_PATH)
    private val runtimeMarker = File(prefixDir, ".freecode-runtime-v4")
    val workspaceDir = File(homeDir, "workspace")
    val storageDir = File(homeDir, "storage")
    val sharedStorageDir: File get() = Environment.getExternalStorageDirectory()
    private val workspacePrefs by lazy {
        context.getSharedPreferences("freecode_workspace", Context.MODE_PRIVATE)
    }
    private val runtimePrefs by lazy {
        context.getSharedPreferences("freecode_runtime", Context.MODE_PRIVATE)
    }

    /**
     * Resolves active shell runtime mode (`"virtual-termux"` or `"native-fast"`).
     * Mirrors `~/.config/opencode/runtime-mode.json` for bidirectional backend/frontend sync.
     */
    fun getRuntimeMode(): String {
        val fromPref = runtimePrefs.getString("mode", null)?.trim().orEmpty()
        if (fromPref == RUNTIME_MODE_VIRTUAL || fromPref == RUNTIME_MODE_NATIVE) return fromPref
        val jsonFile = File(homeDir, ".config/opencode/runtime-mode.json")
        if (jsonFile.exists()) {
            runCatching {
                val m = org.json.JSONObject(jsonFile.readText()).optString("mode", "").trim()
                if (m == RUNTIME_MODE_VIRTUAL || m == RUNTIME_MODE_NATIVE) {
                    runtimePrefs.edit().putString("mode", m).apply()
                    return m
                }
            }
        }
        return if (File(prefixDir, "bin/proot").exists()) RUNTIME_MODE_VIRTUAL else RUNTIME_MODE_NATIVE
    }

    fun getRuntimeProotNoSeccomp(): Boolean {
        return runtimePrefs.getBoolean("no_seccomp", false)
    }

    fun persistRuntimeMode(mode: String, noSeccomp: Boolean? = null, probeOk: Boolean? = null, error: String? = null): org.json.JSONObject {
        val normalized = if (mode == RUNTIME_MODE_NATIVE) RUNTIME_MODE_NATIVE else RUNTIME_MODE_VIRTUAL
        val edit = runtimePrefs.edit().putString("mode", normalized)
        if (noSeccomp != null) edit.putBoolean("no_seccomp", noSeccomp)
        if (probeOk != null) edit.putBoolean("probe_ok", probeOk)
        edit.apply()

        val effectiveNoSeccomp = noSeccomp ?: runtimePrefs.getBoolean("no_seccomp", false)
        val effectiveProbeOk = probeOk ?: runtimePrefs.getBoolean("probe_ok", normalized == RUNTIME_MODE_VIRTUAL)
        val prootAvail = File(prefixDir, "bin/proot").exists()

        val doc = org.json.JSONObject().apply {
            put("version", 1)
            put("mode", normalized)
            put("noSeccomp", effectiveNoSeccomp)
            put("prootAvailable", prootAvail)
            put("probeOk", effectiveProbeOk)
            put("innerPrefix", if (normalized == RUNTIME_MODE_VIRTUAL) TERMUX_VIRTUAL_PREFIX else prefixDir.absolutePath)
            put("activeRoot", getActiveWorkspaceDir().absolutePath)
            put("updatedAt", System.currentTimeMillis())
            if (!error.isNullOrBlank()) put("error", error)
        }
        runCatching {
            val cfgDir = File(homeDir, ".config/opencode").apply { mkdirs() }
            val jsonFile = File(cfgDir, "runtime-mode.json")
            val tmpFile = File(cfgDir, "runtime-mode.json.tmp")
            tmpFile.writeText(doc.toString(2) + "\n")
            if (!tmpFile.renameTo(jsonFile)) {
                jsonFile.writeText(doc.toString(2) + "\n")
                tmpFile.delete()
            }
        }
        return doc
    }

    fun setRuntimeMode(mode: String, noSeccomp: Boolean? = null): org.json.JSONObject {
        val target = if (mode == RUNTIME_MODE_NATIVE) RUNTIME_MODE_NATIVE else RUNTIME_MODE_VIRTUAL
        if (target == RUNTIME_MODE_VIRTUAL) {
            ensureFreecodeVterm()
            val probe = probeVirtualTermux()
            if (probe.ok) {
                restoreStockDpkgIfBackedUp(prefixDir)
                restoreStockPhpIfWrapped(prefixDir)
                return persistRuntimeMode(
                    RUNTIME_MODE_VIRTUAL,
                    noSeccomp = noSeccomp ?: probe.noSeccomp,
                    probeOk = true
                )
            }
            // Auto-fallback safely if proot fails on this kernel
            runCatching { ensurePackageManagerReady() }
            return persistRuntimeMode(
                RUNTIME_MODE_NATIVE,
                noSeccomp = noSeccomp ?: probe.noSeccomp,
                probeOk = false,
                error = probe.error ?: "Virtual Termux probe failed; fell back to native-fast"
            )
        }
        runCatching { ensurePackageManagerReady() }
        return persistRuntimeMode(RUNTIME_MODE_NATIVE, noSeccomp = noSeccomp, probeOk = true)
    }

    fun getRuntimeModeSnapshot(): org.json.JSONObject {
        val mode = getRuntimeMode()
        val probe = if (mode == RUNTIME_MODE_VIRTUAL) probeVirtualTermux() else null
        val prootAvail = File(prefixDir, "bin/proot").exists()
        val noSeccomp = probe?.noSeccomp ?: getRuntimeProotNoSeccomp()
        val probeOk = probe?.ok ?: (mode == RUNTIME_MODE_NATIVE)
        return persistRuntimeMode(mode, noSeccomp = noSeccomp, probeOk = probeOk, error = probe?.error)
    }

    /**
     * Resolves the user's currently selected root workspace directory (persisted in
     * SharedPreferences and mirrored with `~/.config/opencode/workspaces.json`).
     * Falls back safely to default `~/workspace` if the configured folder is missing or unreadable.
     */
    fun getActiveWorkspaceDir(): File {
        val rawPref = workspacePrefs.getString("active_root", null)?.trim().orEmpty()
        if (rawPref.isNotEmpty()) {
            val f = File(rawPref)
            if (f.exists() && f.isDirectory && f.canRead()) return f
        }
        val jsonFile = File(homeDir, ".config/opencode/workspaces.json")
        if (jsonFile.exists()) {
            runCatching {
                val root = org.json.JSONObject(jsonFile.readText()).optString("activeRoot", "").trim()
                if (root.isNotEmpty()) {
                    val f = File(root)
                    if (f.exists() && f.isDirectory && f.canRead()) {
                        workspacePrefs.edit().putString("active_root", f.absolutePath).apply()
                        return f
                    }
                }
            }
        }
        return workspaceDir.apply { mkdirs() }
    }

    fun getActiveWorkspaceName(): String {
        val saved = workspacePrefs.getString("active_name", null)?.trim().orEmpty()
        if (saved.isNotEmpty()) return saved
        return getActiveWorkspaceDir().name.ifBlank { "workspace" }
    }

    fun setActiveWorkspaceDir(dir: File, name: String? = null): Boolean {
        return runCatching {
            val target = dir.absoluteFile
            if (!target.exists()) target.mkdirs()
            if (!target.isDirectory || !target.canRead()) return false
            val label = name?.trim().takeIf { !it.isNullOrEmpty() } ?: target.name.ifBlank { "workspace" }
            workspacePrefs.edit()
                .putString("active_root", target.absolutePath)
                .putString("active_name", label)
                .putBoolean("first_run_completed", true)
                .apply()
            // Mirror activeRoot into ~/.config/opencode/workspaces.json without wiping user entries
            val cfgDir = File(homeDir, ".config/opencode").apply { mkdirs() }
            val jsonFile = File(cfgDir, "workspaces.json")
            val doc = if (jsonFile.exists() && jsonFile.readText().isNotBlank()) {
                runCatching { org.json.JSONObject(jsonFile.readText()) }.getOrElse { org.json.JSONObject() }
            } else {
                org.json.JSONObject()
            }
            doc.put("version", 1)
            doc.put("activeRoot", target.absolutePath)
            doc.put("activeName", label)
            doc.put("firstRunCompleted", true)
            doc.put("lastSelectedAt", System.currentTimeMillis())
            val tmp = File(cfgDir, "workspaces.json.tmp")
            tmp.writeText(doc.toString(2) + "\n")
            if (!tmp.renameTo(jsonFile)) {
                jsonFile.writeText(doc.toString(2) + "\n")
                tmp.delete()
            }
            ensureRuntimeEnvironmentGuide()
            true
        }.getOrDefault(false)
    }

    fun isFirstRunCompleted(): Boolean =
        workspacePrefs.getBoolean("first_run_completed", false)

    fun detectSecondaryStorageRoots(): List<String> {
        return runCatching {
            val storageRoot = File("/storage")
            val entries = storageRoot.listFiles().orEmpty()
            entries.filter { f ->
                f.isDirectory &&
                    f.name != "self" &&
                    f.name != "emulated" &&
                    f.name != "enc_emulated" &&
                    f.canRead()
            }.map { it.absolutePath }.sorted()
        }.getOrDefault(emptyList())
    }

    fun probeSharedStorageAccess(): Triple<Boolean, Boolean, String?> {
        val granted = hasAllFilesAccess()
        val shared = sharedStorageDir
        val readable = runCatching { shared.exists() && shared.canRead() }.getOrDefault(false)
        if (!granted && !readable) return Triple(false, false, "All-files storage permission not granted")
        return runCatching {
            val probe = File(shared, ".freecode_access_probe_${System.currentTimeMillis()}")
            probe.writeText("ok")
            val readBack = probe.readText()
            probe.delete()
            Triple(readable, readBack == "ok", null)
        }.getOrElse { err ->
            Triple(readable, false, err.message ?: "Write probe failed")
        }
    }

    fun hasAllFilesAccess(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
        } else {
            val readOk = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
            val writeOk = ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
            readOk && writeOk
        }
    }

    /**
     * Mirrors original Termux's ~/storage symlinks into /storage/emulated/0 so
     * tools and agents can access shared storage cleanly from $HOME/storage.
     */
    fun setupStorageSymlinks(): Boolean {
        return runCatching {
            val shared = sharedStorageDir
            if (!storageDir.exists()) storageDir.mkdirs()
            val links = mutableListOf(
                "shared" to shared,
                "downloads" to File(shared, Environment.DIRECTORY_DOWNLOADS),
                "dcim" to File(shared, Environment.DIRECTORY_DCIM),
                "pictures" to File(shared, Environment.DIRECTORY_PICTURES),
                "music" to File(shared, Environment.DIRECTORY_MUSIC),
                "movies" to File(shared, Environment.DIRECTORY_MOVIES),
                "documents" to File(shared, Environment.DIRECTORY_DOCUMENTS)
            )
            detectSecondaryStorageRoots().forEachIndexed { idx, sdPath ->
                links.add((if (idx == 0) "sdcard" else "sdcard${idx + 1}") to File(sdPath))
            }
            for ((name, target) in links) {
                val linkFile = File(storageDir, name)
                if (isSymlink(linkFile) || linkFile.exists()) {
                    runCatching { linkFile.delete() }
                }
                runCatching { Os.symlink(target.absolutePath, linkFile.absolutePath) }
            }
            hasAllFilesAccess()
        }.getOrDefault(false)
    }

    data class VirtualTermuxProbeResult(
        val ok: Boolean,
        val prootAvailable: Boolean,
        val noSeccomp: Boolean,
        val error: String? = null
    )

    fun ensureFreecodeVterm(): File {
        return ensureFreecodeVterm(prefixDir, homeDir, detectSecondaryStorageRoots())
    }

    /**
     * Runs a fast self-test of the standalone `proot` Virtual-Termux wrapper.
     * Retries once with `FREECODE_PROOT_NO_SECCOMP=1` if the host kernel rejects seccomp acceleration.
     */
    fun probeVirtualTermux(): VirtualTermuxProbeResult {
        val prootBin = File(prefixDir, "bin/proot")
        if (!prootBin.exists()) {
            return VirtualTermuxProbeResult(
                ok = false,
                prootAvailable = false,
                noSeccomp = false,
                error = "proot binary missing at ${prootBin.absolutePath}"
            )
        }
        val vterm = ensureFreecodeVterm()
        fun runOnce(noSeccomp: Boolean): Pair<Boolean, String> {
            return runCatching {
                val pb = ProcessBuilder(
                    vterm.absolutePath,
                    "-c",
                    "test -d $TERMUX_VIRTUAL_PREFIX/bin && echo FC_VTERM_OK"
                )
                val env = pb.environment()
                env["PREFIX"] = prefixDir.absolutePath
                env["HOME"] = homeDir.absolutePath
                env["TMPDIR"] = File(prefixDir, "tmp").apply { mkdirs() }.absolutePath
                env["LD_LIBRARY_PATH"] = File(prefixDir, "lib").absolutePath
                env["PATH"] = "${File(prefixDir, "bin").absolutePath}:/system/bin:/system/xbin"
                env["FREECODE_PROOT_NO_SECCOMP"] = if (noSeccomp) "1" else "0"
                env.remove("FREECODE_IN_PROOT")
                pb.redirectErrorStream(true)
                val proc = pb.start()
                val outBuf = StringBuilder()
                val reader = Thread {
                    runCatching {
                        proc.inputStream.bufferedReader().use { outBuf.append(it.readText()) }
                    }
                }.apply { isDaemon = true; start() }
                val finished = proc.waitFor(6, TimeUnit.SECONDS)
                if (!finished) {
                    proc.destroyForcibly()
                    return@runCatching false to "proot self-test timed out"
                }
                reader.join(500)
                val text = outBuf.toString().trim()
                val ok = proc.exitValue() == 0 && text.contains("FC_VTERM_OK")
                ok to text.take(240)
            }.getOrElse { err ->
                false to (err.message ?: "proot self-test failed")
            }
        }

        val (okSec, msgSec) = runOnce(noSeccomp = false)
        if (okSec) {
            return VirtualTermuxProbeResult(ok = true, prootAvailable = true, noSeccomp = false)
        }
        val (okNoSec, msgNoSec) = runOnce(noSeccomp = true)
        if (okNoSec) {
            return VirtualTermuxProbeResult(ok = true, prootAvailable = true, noSeccomp = true)
        }
        return VirtualTermuxProbeResult(
            ok = false,
            prootAvailable = true,
            noSeccomp = true,
            error = msgNoSec.ifBlank { msgSec }.ifBlank { "proot virtual-termux probe failed" }
        )
    }

    fun isBootstrapped(): Boolean {
        val bash = File(prefixDir, "bin/bash")
        val node = File(prefixDir, "bin/node")
        val proot = File(prefixDir, "bin/proot")
        val server = File(prefixDir, "lib/freecode-opencode/opencode-server.mjs")
        val wasm = File(prefixDir, "lib/freecode-opencode/photon_rs_bg.wasm")
        val launcher = File(prefixDir, "bin/freecode-opencode")
        return bash.exists() && node.exists() && proot.exists() && server.exists() && wasm.exists() && launcher.exists() && runtimeMarker.exists()
    }

    /**
     * Automatically syncs bundled APK runtime assets (`opencode-server.mjs`, `package.json`,
     * `photon_rs_bg.wasm`) and lightweight shell/npx/memory helpers whenever the APK is updated,
     * so users never hit stale backend `404`s (e.g. `ui-guide`, `runtime/mode`, `mcp/repair`)
     * after installing a newer APK. Manual Re-bootstrap remains available for full clean resets.
     */
    fun syncBundledRuntimeIfChanged(): Int {
        val runtimeDir = File(prefixDir, "lib/freecode-opencode").apply { mkdirs() }
        var updatedCount = 0
        val assets = listOf(
            "runtime/opencode-server.mjs" to File(runtimeDir, "opencode-server.mjs"),
            "runtime/package.json" to File(runtimeDir, "package.json"),
            "runtime/photon_rs_bg.wasm" to File(runtimeDir, "photon_rs_bg.wasm")
        )
        for ((assetPath, target) in assets) {
            runCatching {
                val assetSha = context.assets.open(assetPath).use { sha256Hex(it) }
                val existingSha = if (target.exists() && target.isFile) {
                    target.inputStream().use { sha256Hex(it) }
                } else {
                    ""
                }
                if (assetSha != existingSha) {
                    val tmp = File(target.parentFile, "${target.name}.tmp")
                    copyAsset(assetPath, tmp)
                    if (!tmp.renameTo(target)) {
                        tmp.copyTo(target, overwrite = true)
                        tmp.delete()
                    }
                    updatedCount++
                }
            }.onFailure { err ->
                Log.w(TAG, "Auto-sync skipped for $assetPath: ${err.message}")
            }
        }
        runCatching { ensureFreecodeShell(prefixDir, homeDir) }
        runCatching { ensureFreecodeVterm() }
        runCatching {
            if (File(prefixDir, "lib/node_modules/npm/bin/npx-cli.js").exists()) {
                ensureSmartNpxWrapper(prefixDir, homeDir)
            }
        }
        runCatching { ensureZeroTokenMemoryPlugin() }
        runCatching {
            if (extractDevServerPackIfPresent()) {
                patchShebangsInPrefix(prefixDir)
                updatedCount++
            }
        }.onFailure { err ->
            Log.w(TAG, "Auto-sync skipped for DevServer pack: ${err.message}", err)
        }
        return updatedCount
    }

    private fun sha256Hex(input: java.io.InputStream): String {
        val md = java.security.MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(16 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            md.update(buf, 0, n)
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    fun ensureRuntimeEnvironmentGuide(): File {
        ensurePreinstalledSkills()
        ensureZeroTokenMemoryPlugin()
        val (readable, writable, _) = probeSharedStorageAccess()
        val sdCards = detectSecondaryStorageRoots()
        return ensureRuntimeEnvironmentGuide(
            prefixDir = prefixDir,
            homeDir = homeDir,
            workspaceDir = getActiveWorkspaceDir(),
            storageGranted = hasAllFilesAccess(),
            storageReadable = readable,
            storageWritable = writable,
            sdCardRoots = sdCards,
            runtimeMode = getRuntimeMode()
        )
    }

    /**
     * Installs bundled permanent skills (e.g. `token-optimizer`) from APK assets into
     * `~/.config/opencode/skills/<name>/SKILL.md` so every fresh install, repair, and upgrade
     * keeps them active automatically (idempotent restore if deleted).
     */
    fun ensurePreinstalledSkills(): List<File> {
        val installed = mutableListOf<File>()
        val bundled = listOf("token-optimizer")
        val skillsRoot = File(homeDir, ".config/opencode/skills").apply { mkdirs() }
        for (skillName in bundled) {
            runCatching {
                val assetPath = "skills/$skillName/SKILL.md"
                val content = context.assets.open(assetPath).bufferedReader().use { it.readText() }
                if (content.isNotBlank()) {
                    val destDir = File(skillsRoot, skillName).apply { mkdirs() }
                    val destFile = File(destDir, "SKILL.md")
                    if (!destFile.exists() || destFile.readText() != content) {
                        destFile.writeText(content)
                    }
                    installed.add(destFile)
                }
            }
        }
        // Ensure ~/.config/opencode/skills is listed in opencode.json `skills.paths` without disturbing user entries
        if (installed.isNotEmpty()) {
            val cfgFile = File(homeDir, ".config/opencode/opencode.json")
            runCatching {
                val root = if (cfgFile.exists() && cfgFile.readText().isNotBlank()) {
                    org.json.JSONObject(cfgFile.readText())
                } else {
                    org.json.JSONObject()
                }
                val rawSkills = root.opt("skills")
                val targetPath = skillsRoot.absolutePath
                when (rawSkills) {
                    is org.json.JSONArray -> {
                        val exists = (0 until rawSkills.length()).any { rawSkills.optString(it) == targetPath }
                        if (!exists) rawSkills.put(targetPath)
                        root.put("skills", rawSkills)
                    }
                    is org.json.JSONObject -> {
                        val paths = rawSkills.optJSONArray("paths") ?: org.json.JSONArray()
                        val exists = (0 until paths.length()).any { paths.optString(it) == targetPath }
                        if (!exists) paths.put(targetPath)
                        rawSkills.put("paths", paths)
                        root.put("skills", rawSkills)
                    }
                    else -> {
                        val paths = org.json.JSONArray().put(targetPath)
                        root.put("skills", org.json.JSONObject().put("paths", paths))
                    }
                }
                cfgFile.parentFile?.mkdirs()
                cfgFile.writeText(root.toString(2) + "\n")
            }
        }
        return installed
    }

    /**
     * Copies the bundled Zero-Token Memory promise plugin (`freecode-memory-plugin.mjs`)
     * into `~/.config/opencode/plugins/` and registers its absolute path in `opencode.json`
     * `plugins` without disturbing user entries or editing the `opencode/` submodule.
     */
    fun ensureZeroTokenMemoryPlugin(): File? {
        return runCatching {
            val content = context.assets.open("plugins/freecode-memory-plugin.mjs")
                .bufferedReader()
                .use { it.readText() }
            if (content.isBlank()) return@runCatching null
            val pluginsDir = File(homeDir, ".config/opencode/plugins").apply { mkdirs() }
            val destFile = File(pluginsDir, "freecode-memory-plugin.mjs")
            if (!destFile.exists() || destFile.readText() != content) {
                destFile.writeText(content)
            }
            val cfgFile = File(homeDir, ".config/opencode/opencode.json")
            val root = if (cfgFile.exists() && cfgFile.readText().isNotBlank()) {
                org.json.JSONObject(cfgFile.readText())
            } else {
                org.json.JSONObject()
            }
            val plugins = root.optJSONArray("plugins") ?: org.json.JSONArray()
            val targetPath = destFile.absolutePath
            val exists = (0 until plugins.length()).any { plugins.optString(it) == targetPath }
            if (!exists) {
                plugins.put(targetPath)
                root.put("plugins", plugins)
                cfgFile.parentFile?.mkdirs()
                cfgFile.writeText(root.toString(2) + "\n")
            }
            destFile
        }.getOrNull()
    }

    fun getPackageManagerHealth(): PackageManagerHealth {
        val dataDir = File(context.applicationInfo.dataDir)
        return getPackageManagerHealth(prefixDir, dataDir, detectTermuxArch())
    }

    fun ensurePackageManagerReady(): PackageManagerHealth {
        val dataDir = File(context.applicationInfo.dataDir)
        return ensurePackageManagerReady(prefixDir, homeDir, dataDir, detectTermuxArch())
    }

    /**
     * Installs optional C/C++ build toolchain (`clang`, `make`, and `pkg-config`)
     * on demand so default first-run bootstrap stays lightweight (~300 MB smaller).
     */
    fun installOptionalCppToolchain(onProgress: (String, Int) -> Unit): Result<Unit> {
        return try {
            onProgress("Checking Termux package index for clang & make...", 5)
            val arch = detectTermuxArch()
            val mirrorBase = TERMUX_MIRRORS.firstOrNull { isReachable("$it/dists/stable/Release") }
                ?: TERMUX_MIRRORS.first()
            val packagesText = try {
                downloadText("$mirrorBase/dists/stable/main/binary-$arch/Packages")
            } catch (_: Throwable) {
                downloadGzipText("$mirrorBase/dists/stable/main/binary-$arch/Packages.gz")
            }
            val index = parseAptPackagesIndex(packagesText)
            val roots = buildList {
                if (index.containsKey("clang")) add("clang")
                if (index.containsKey("make")) add("make")
                if (index.containsKey("pkg-config")) add("pkg-config")
            }
            if (roots.isEmpty()) {
                throw IllegalStateException("clang/make packages unavailable in mirror index for $arch")
            }
            val needed = resolvePackageClosure(roots, index)
            val stagingExtract = File(prefixDir, "tmp/deb-extract-cpp").apply {
                deleteRecursively()
                mkdirs()
            }
            val total = needed.size.coerceAtLeast(1)
            needed.forEachIndexed { idx, pkgName ->
                val pkg = index[pkgName] ?: return@forEachIndexed
                val pct = 10 + ((idx + 1) * 80) / total
                onProgress("Installing $pkgName (${pkg.version})", pct)
                val debFile = File(stagingExtract, "$pkgName.deb")
                downloadFileWithSha256("$mirrorBase/${pkg.filename}", debFile, pkg.sha256)
                extractDebIntoPrefix(debFile, stagingExtract)
                debFile.delete()
            }
            stagingExtract.deleteRecursively()
            onProgress("Patching shebangs & updating FREECODE_ENV.md...", 95)
            patchShebangsInPrefix(prefixDir)
            ensureRuntimeEnvironmentGuide()
            onProgress("C/C++ toolchain ready (clang & make)", 100)
            Result.success(Unit)
        } catch (t: Throwable) {
            Log.e(TAG, "Optional C/C++ toolchain install failed", t)
            Result.failure(t)
        }
    }

    /**
     * Repairs and syncs bundled runtime assets and offline Dev Server pack without deleting
     * `bin/node`, `bin/proot`, installed packages, or `$PREFIX/opt/` caches (0 MB download).
     */
    fun repairRuntimePreservingPackages(): Int {
        ensureBaseDirectories()
        val updated = syncBundledRuntimeIfChanged()
        patchShebangsInPrefix(prefixDir)
        return updated
    }

    fun resetRuntimeMarker() {
        runCatching { runtimeMarker.delete() }
        runCatching { File(prefixDir, "bin/node").delete() }
        runCatching { File(prefixDir, "bin/proot").delete() }
    }

    fun runBootstrap(onProgress: (ProgressState) -> Unit): Result<Unit> {
        return try {
            onProgress(ProgressState(StepId.CHECK, "Checking Termux core and agent runtime", 5))
            ensureBaseDirectories()

            if (!File(prefixDir, "bin/bash").exists() || TermuxFileUtils.isTermuxPrefixDirectoryEmpty()) {
                onProgress(ProgressState(StepId.EXTRACT_PREFIX, "Extracting Termux core filesystem", 18))
                extractEmbeddedPrefix()
                onProgress(ProgressState(StepId.EXTRACT_PREFIX, "Termux execution core installed", 40))
            }

            if (!File(prefixDir, "bin/node").exists() || !File(prefixDir, "bin/proot").exists() || !runtimeMarker.exists()) {
                onProgress(ProgressState(StepId.PROVISION_RUNTIME, "Resolving Node.js & proot packages", 48))
                provisionRuntimePackages { msg, pct ->
                    onProgress(ProgressState(StepId.PROVISION_RUNTIME, msg, pct))
                }
            }

            onProgress(ProgressState(StepId.INSTALL_OPENCODE, "Deploying opencode agent runtime", 85))
            installOpencodeRuntime()
            ensureNpmCliInstalled()
            ensurePipIfMissing()
            runCatching {
                extractDevServerPackIfPresent { msg, pct ->
                    onProgress(ProgressState(StepId.INSTALL_OPENCODE, msg, pct))
                }
            }.onFailure { err ->
                Log.w(TAG, "Optional devserver pack extraction skipped: ${err.message}")
            }
            patchShebangsInPrefix(prefixDir)
            ensurePackageManagerReady()
            verifyNodeExecutable()
            setupStorageSymlinks()
            ensureRuntimeEnvironmentGuide()
            runtimeMarker.writeText("ok-v2\n")

            onProgress(ProgressState(StepId.READY, "Runtime provisioned", 100, ready = true))
            Result.success(Unit)
        } catch (t: Throwable) {
            Log.e(TAG, "Bootstrap failed", t)
            val errMsg = t.message ?: t.javaClass.simpleName
            onProgress(ProgressState(StepId.ERROR, errMsg, 0, ready = false, error = errMsg))
            Result.failure(t)
        }
    }

    private fun ensureBaseDirectories() {
        TermuxFileUtils.isTermuxFilesDirectoryAccessible(context, true, true)?.let {
            throw IllegalStateException("Files directory inaccessible: ${it.message}")
        }
        if (!homeDir.exists()) homeDir.mkdirs()
        if (!workspaceDir.exists()) workspaceDir.mkdirs()
        val tmpDir = File(TermuxConstants.TERMUX_TMP_PREFIX_DIR_PATH)
        if (!tmpDir.exists()) tmpDir.mkdirs()
    }

    private fun extractEmbeddedPrefix() {
        FileUtils.deleteFile("staging prefix", stagingDir.absolutePath, true)
        FileUtils.deleteFile("prefix", prefixDir.absolutePath, true)
        TermuxFileUtils.isTermuxPrefixStagingDirectoryAccessible(true, true)?.let {
            throw IllegalStateException("Staging directory inaccessible: ${it.message}")
        }

        val zipBytes = BootstrapNative.getZip()
        val symlinks = ArrayList<Pair<String, String>>(64)
        val buffer = ByteArray(16384)

        ZipInputStream(ByteArrayInputStream(zipBytes)).use { zis ->
            while (true) {
                val entry = zis.nextEntry ?: break
                val name = entry.name
                if (name == "SYMLINKS.txt") {
                    val reader = InputStreamReader(zis).buffered()
                    var line: String?
                    while (reader.readLine().also { line = it } != null) {
                        val parts = line!!.split("←")
                        if (parts.size != 2) throw IllegalStateException("Malformed SYMLINKS.txt line")
                        val target = parts[0]
                        val linkPath = File(stagingDir, parts[1]).absolutePath
                        File(linkPath).parentFile?.mkdirs()
                        symlinks.add(target to linkPath)
                    }
                } else {
                    val outFile = File(stagingDir, name)
                    if (entry.isDirectory) {
                        outFile.mkdirs()
                    } else {
                        outFile.parentFile?.mkdirs()
                        FileOutputStream(outFile).use { fos ->
                            while (true) {
                                val read = zis.read(buffer)
                                if (read == -1) break
                                fos.write(buffer, 0, read)
                            }
                        }
                        if (name.startsWith("bin/") ||
                            name.startsWith("libexec") ||
                            name.startsWith("lib/apt/apt-helper") ||
                            name.startsWith("lib/apt/methods")
                        ) {
                            Os.chmod(outFile.absolutePath, 448) // 0700
                        }
                    }
                }
            }
        }

        if (symlinks.isEmpty()) {
            throw IllegalStateException("Bootstrap archive missing SYMLINKS.txt")
        }
        for ((target, linkPath) in symlinks) {
            try {
                File(linkPath).delete()
                Os.symlink(target, linkPath)
            } catch (e: Exception) {
                Log.w(TAG, "Symlink warning for $linkPath -> $target: ${e.message}")
            }
        }

        if (!stagingDir.renameTo(prefixDir)) {
            throw IllegalStateException("Failed to rename staging prefix to $prefixDir")
        }

        File(prefixDir, "tmp").mkdirs()
        TermuxShellEnvironment.writeEnvironmentToFile(context)
    }

    private fun provisionRuntimePackages(onProgress: (String, Int) -> Unit) {
        val arch = detectTermuxArch()
        val mirrorBase = TERMUX_MIRRORS.firstOrNull { isReachable("$it/dists/stable/Release") }
            ?: TERMUX_MIRRORS.first()

        onProgress("Fetching Termux $arch package index", 54)
        val packagesText = try {
            downloadText("$mirrorBase/dists/stable/main/binary-$arch/Packages")
        } catch (_: Throwable) {
            downloadGzipText("$mirrorBase/dists/stable/main/binary-$arch/Packages.gz")
        }
        val index = parseAptPackagesIndex(packagesText)

        val rootPackages = buildList {
            add("ca-certificates")
            add("nodejs")
            if (index.containsKey("npm")) add("npm")
            add("proot")
            add("ripgrep")
            if (index.containsKey("git")) add("git")
            if (index.containsKey("python")) add("python")
            if (index.containsKey("curl")) add("curl")
            // Common lightweight CLI utilities so fresh installs match Termux expectations
            for (extra in listOf("openssl-tool", "sqlite", "wget", "zip", "unzip", "bzip2", "openssh")) {
                if (index.containsKey(extra)) add(extra)
            }
        }
        val needed = resolvePackageClosure(rootPackages, index)
        val stagingExtract = File(prefixDir, "tmp/deb-extract").apply {
            deleteRecursively()
            mkdirs()
        }

        val total = needed.size.coerceAtLeast(1)
        needed.forEachIndexed { idx, pkgName ->
            val pkg = index[pkgName] ?: return@forEachIndexed
            val pct = 58 + ((idx + 1) * 24) / total
            onProgress("Installing $pkgName (${pkg.version})", pct)
            val debFile = File(stagingExtract, "${pkgName}.deb")
            downloadFileWithSha256("$mirrorBase/${pkg.filename}", debFile, pkg.sha256)
            extractDebIntoPrefix(debFile, stagingExtract)
            debFile.delete()
        }
        stagingExtract.deleteRecursively()
    }

    private fun ensurePipIfMissing() {
        val python3 = File(prefixDir, "bin/python3")
        val pip = File(prefixDir, "bin/pip")
        val pip3 = File(prefixDir, "bin/pip3")
        if (!python3.exists() || pip.exists() || pip3.exists()) return
        runCatching {
            val pb = ProcessBuilder(python3.absolutePath, "-m", "ensurepip", "--upgrade")
            applySandboxEnvironment(pb.environment(), prefixDir, homeDir)
            pb.redirectErrorStream(true)
            val proc = pb.start()
            proc.inputStream.bufferedReader().readText()
            proc.waitFor(45, TimeUnit.SECONDS)
        }.onFailure { err ->
            Log.w(TAG, "ensurepip skipped: ${err.message}")
        }
    }

    private fun extractDebIntoPrefix(debFile: File, workDir: File) {
        val dataTar = extractDataMemberFromAr(debFile, workDir)
            ?: throw IllegalStateException("No data.tar.* found in ${debFile.name}")
        val unpackDir = File(workDir, "unpacked").apply {
            deleteRecursively()
            mkdirs()
        }

        val tarBin = File(prefixDir, "bin/tar").absolutePath
        val pb = ProcessBuilder(tarBin, "-xf", dataTar.absolutePath, "-C", unpackDir.absolutePath)
        applySandboxEnvironment(pb.environment(), prefixDir, homeDir)
        pb.redirectErrorStream(true)
        val proc = pb.start()
        val output = proc.inputStream.bufferedReader().readText()
        val code = proc.waitFor()
        dataTar.delete()
        if (code != 0) {
            throw IllegalStateException("tar extraction failed ($code): $output")
        }

        val embeddedUsr = File(unpackDir, "data/data/com.termux/files/usr")
        val relocatedUsr = File(unpackDir, "data/data/dev.freecode.app/files/usr")
        when {
            embeddedUsr.exists() -> mergeDirectory(embeddedUsr, prefixDir)
            relocatedUsr.exists() -> mergeDirectory(relocatedUsr, prefixDir)
        }
        unpackDir.deleteRecursively()
    }

    private val devServerPackLock = Any()

    private fun hasMissingBundledDevServerItem(manifest: org.json.JSONObject): Boolean {
        val required = linkedSetOf<String>()
        val bundled = manifest.optJSONArray("bundled")
        if (bundled != null) {
            for (i in 0 until bundled.length()) {
                val item = bundled.optString(i, "").trim().lowercase()
                if (item.isNotEmpty()) required.add(item)
            }
        }
        val dbUi = manifest.optJSONArray("dbUi")
        if (dbUi != null) {
            for (i in 0 until dbUi.length()) {
                val item = dbUi.optString(i, "").trim().lowercase()
                if (item.isNotEmpty()) required.add(item)
            }
        }
        for (item in required) {
            val present = when (item) {
                "apache2" -> File(prefixDir, "bin/httpd").exists()
                "php-fpm" -> File(prefixDir, "bin/php-fpm").exists() || File(prefixDir, "sbin/php-fpm").exists()
                "mariadb" -> File(prefixDir, "bin/mariadbd").exists() || File(prefixDir, "bin/mysqld").exists()
                "composer" -> File(prefixDir, "bin/composer").exists()
                "openssl-tool" -> File(prefixDir, "bin/openssl").exists()
                "adminer" -> File(prefixDir, "share/freecode-devserver/dbui/adminer/index.php").exists()
                "phpmyadmin" -> File(prefixDir, "share/freecode-devserver/dbui/phpmyadmin/index.php").exists()
                else -> true
            }
            if (!present) {
                Log.i(TAG, "DevServer pack item missing on disk: $item — triggering re-extraction")
                return true
            }
        }
        return false
    }

    /**
     * Extracts pre-bundled offline Dev Server packages and DB UI tools from APK assets
     * (`assets/devserver/devserver-pack.json`) into `$PREFIX` on Hybrid and Full editions.
     * Idempotent via SHA-256 stamp plus primary binary verification, and never deletes
     * existing packages on edition downgrade.
     */
    fun extractDevServerPackIfPresent(onProgress: (String, Int) -> Unit = { _, _ -> }): Boolean =
        synchronized(devServerPackLock) {
            val manifestText = runCatching {
                context.assets.open("devserver/devserver-pack.json").bufferedReader().use { it.readText() }
            }.getOrNull() ?: return@synchronized false
            if (manifestText.isBlank()) return@synchronized false

            // Always sync devserver-pack.json so freecode-devserver.ts reads true edition & bundled list
            runCatching {
                val metaDst = File(prefixDir, "share/freecode-devserver/devserver-pack.json")
                metaDst.parentFile?.mkdirs()
                val metaTmp = File(metaDst.parentFile, "${metaDst.name}.tmp")
                metaTmp.writeText(manifestText)
                if (!metaTmp.renameTo(metaDst)) {
                    metaDst.writeText(manifestText)
                    metaTmp.delete()
                }
            }

            val manifest = org.json.JSONObject(manifestText)
            val schemaVersion = manifest.optInt("schemaVersion", 1)
            // Schema v3 modular packs NEVER auto-extract during bootstrap or APK upgrade:
            // users or AI extract only the specific components they need on demand.
            if (schemaVersion >= 3) {
                Log.i(TAG, "DevServer pack schema v$schemaVersion detected — metadata synced only (0 MB auto-extracted)")
                return@synchronized false
            }
            val archiveRel = manifest.optString("archive", "").trim()
            val packages = manifest.optJSONArray("packages") ?: org.json.JSONArray()
            val dbUiAssets = manifest.optJSONArray("dbUiAssets") ?: org.json.JSONArray()
            if (schemaVersion >= 2 && archiveRel.isNotEmpty()) {
                val archiveSha = manifest.optString("archiveSha256", manifest.optString("bundleSha256", "")).trim().lowercase()
                val packFormat = manifest.optString("format", "").trim().lowercase()
                val reqArr = manifest.optJSONArray("requiredBinaries") ?: org.json.JSONArray()
                val requiredBins = (0 until reqArr.length()).mapNotNull { idx ->
                    reqArr.optString(idx, "").trim().takeIf { it.isNotEmpty() }
                }
                if (!isSafePackRelPath(archiveRel) || archiveSha.length != 64 || !isValidSolidPackFormat(packFormat)) {
                    throw IllegalStateException("Invalid schema v2 devserver solid pack manifest")
                }
                val stampFile = File(prefixDir, "var/lib/freecode/devserver-pack.sha256")
                val existingStamp = runCatching {
                    if (stampFile.exists()) stampFile.readText().trim().lowercase() else null
                }.getOrNull()
                val missingReqs = missingRequiredPackBinaries(prefixDir, requiredBins)
                if (shouldSkipDevServerPack(archiveSha, existingStamp) &&
                    missingReqs.isEmpty() &&
                    !hasMissingBundledDevServerItem(manifest)
                ) {
                    return@synchronized false
                }
                if (missingReqs.isNotEmpty()) {
                    Log.i(TAG, "DevServer solid pack missing binaries: ${missingReqs.joinToString(", ")} — re-extracting")
                }

                val staging = File(prefixDir, "tmp/devserver-pack-staging").apply {
                    deleteRecursively()
                    mkdirs()
                }
                try {
                    val archiveFile = File(staging, "solid_pack.$packFormat")
                    onProgress("Verifying offline Dev Server archive...", 87)
                    context.assets.open("devserver/$archiveRel").use { input ->
                        BufferedOutputStream(FileOutputStream(archiveFile)).use { out ->
                            input.copyTo(out, 32 * 1024)
                        }
                    }
                    val actualSha = FileInputStream(archiveFile).use { sha256Hex(it) }.lowercase()
                    if (actualSha != archiveSha) {
                        archiveFile.delete()
                        throw IllegalStateException("SHA-256 mismatch for $archiveRel")
                    }

                    val unpackDir = File(staging, "solid_unpack").apply {
                        deleteRecursively()
                        mkdirs()
                    }
                    val tarBin = File(prefixDir, "bin/tar").absolutePath
                    val cmd = when (packFormat) {
                        "tar.zst" -> {
                            val zstdBin = File(prefixDir, "bin/zstd")
                            if (!zstdBin.exists()) {
                                throw IllegalStateException("zstd binary missing at ${zstdBin.absolutePath}")
                            }
                            listOf(
                                tarBin,
                                "--use-compress-program=${zstdBin.absolutePath}",
                                "--no-same-owner",
                                "--no-same-permissions",
                                "-xf",
                                archiveFile.absolutePath,
                                "-C",
                                unpackDir.absolutePath
                            )
                        }
                        "tar.xz" -> listOf(
                            tarBin,
                            "--no-same-owner",
                            "--no-same-permissions",
                            "-xJf",
                            archiveFile.absolutePath,
                            "-C",
                            unpackDir.absolutePath
                        )
                        else -> listOf(
                            tarBin,
                            "--no-same-owner",
                            "--no-same-permissions",
                            "-xzf",
                            archiveFile.absolutePath,
                            "-C",
                            unpackDir.absolutePath
                        )
                    }
                    onProgress("Extracting Dev Server offline stack...", 90)
                    val pb = ProcessBuilder(cmd)
                    applySandboxEnvironment(pb.environment(), prefixDir, homeDir)
                    pb.redirectErrorStream(true)
                    val proc = pb.start()
                    val out = proc.inputStream.bufferedReader().readText()
                    val code = proc.waitFor()
                    archiveFile.delete()
                    if (code != 0) {
                        throw IllegalStateException("Solid pack extract failed ($code): ${out.takeLast(800)}")
                    }
                    onProgress("Finalizing Dev Server binaries...", 93)
                    mergeDirectory(unpackDir, prefixDir)
                    unpackDir.deleteRecursively()

                    val stillMissing = missingRequiredPackBinaries(prefixDir, requiredBins)
                    if (stillMissing.isNotEmpty()) {
                        throw IllegalStateException("Dev Server pack incomplete after extract; missing: ${stillMissing.joinToString(", ")}")
                    }
                    stampFile.parentFile?.mkdirs()
                    val tmpStamp = File(stampFile.parentFile, "${stampFile.name}.tmp")
                    tmpStamp.writeText(archiveSha + "\n")
                    if (!tmpStamp.renameTo(stampFile)) {
                        stampFile.writeText(archiveSha + "\n")
                        tmpStamp.delete()
                    }
                    return@synchronized true
                } finally {
                    staging.deleteRecursively()
                }
            }
            if (packages.length() == 0 && dbUiAssets.length() == 0) return@synchronized false

            val bundleSha = manifest.optString("bundleSha256", "").trim().lowercase()
            val stampFile = File(prefixDir, "var/lib/freecode/devserver-pack.sha256")
            val existingStamp = runCatching {
                if (stampFile.exists()) stampFile.readText().trim().lowercase() else null
            }.getOrNull()
            if (shouldSkipDevServerPack(bundleSha, existingStamp) && !hasMissingBundledDevServerItem(manifest)) {
                return@synchronized false
            }

            val staging = File(prefixDir, "tmp/devserver-pack-staging").apply {
                deleteRecursively()
                mkdirs()
            }
            val total = (packages.length() + dbUiAssets.length()).coerceAtLeast(1)
            var done = 0
            try {
                for (i in 0 until packages.length()) {
                    val entry = packages.optJSONObject(i) ?: continue
                    val relPath = entry.optString("path", "").trim()
                    val expectedSha = entry.optString("sha256", "").trim().lowercase()
                    val pkgName = entry.optString("name", relPath)
                    if (!isSafePackRelPath(relPath) || expectedSha.length != 64) {
                        throw IllegalStateException("Invalid devserver package entry: $pkgName")
                    }
                    val debFile = File(staging, "${i}_${pkgName.replace(Regex("[^A-Za-z0-9._+-]"), "_")}.deb")
                    context.assets.open("devserver/$relPath").use { input ->
                        BufferedOutputStream(FileOutputStream(debFile)).use { out ->
                            input.copyTo(out, 16 * 1024)
                        }
                    }
                    val actualSha = FileInputStream(debFile).use { sha256Hex(it) }.lowercase()
                    if (actualSha != expectedSha) {
                        debFile.delete()
                        throw IllegalStateException("SHA-256 mismatch for bundled $pkgName")
                    }
                    done++
                    val pct = 86 + (done * 6) / total
                    onProgress("Extracting Dev Server: $pkgName", pct.coerceAtMost(93))
                    extractDebIntoPrefix(debFile, staging)
                    debFile.delete()
                }

                val dbUiRoot = File(prefixDir, "share/freecode-devserver/dbui").apply { mkdirs() }
                val tarBin = File(prefixDir, "bin/tar").absolutePath
                for (i in 0 until dbUiAssets.length()) {
                    val entry = dbUiAssets.optJSONObject(i) ?: continue
                    val id = entry.optString("id", "").trim().lowercase()
                    val relPath = entry.optString("path", "").trim()
                    val kind = entry.optString("kind", "file").trim().lowercase()
                    val expectedSha = entry.optString("sha256", "").trim().lowercase()
                    if (!id.matches(Regex("[a-z0-9_-]+")) || !isSafePackRelPath(relPath) || expectedSha.length != 64) {
                        throw IllegalStateException("Invalid devserver DB UI entry: $id")
                    }
                    val stagedFile = File(staging, "dbui_${id}")
                    context.assets.open("devserver/$relPath").use { input ->
                        BufferedOutputStream(FileOutputStream(stagedFile)).use { out ->
                            input.copyTo(out, 16 * 1024)
                        }
                    }
                    val actualSha = FileInputStream(stagedFile).use { sha256Hex(it) }.lowercase()
                    if (actualSha != expectedSha) {
                        stagedFile.delete()
                        throw IllegalStateException("SHA-256 mismatch for bundled DB UI $id")
                    }
                    done++
                    val pct = 86 + (done * 6) / total
                    onProgress("Extracting DB UI: $id", pct.coerceAtMost(93))

                    if (kind == "file") {
                        val outDir = File(dbUiRoot, id).apply { mkdirs() }
                        val outFile = File(outDir, "index.php")
                        stagedFile.copyTo(outFile, overwrite = true)
                        runCatching { Os.chmod(outFile.absolutePath, 420) } // 0644
                    } else if (kind == "tar.gz") {
                        val extractTmp = File(staging, "dbui_unpack_$id").apply {
                            deleteRecursively()
                            mkdirs()
                        }
                        val pb = ProcessBuilder(
                            tarBin,
                            "-xzf",
                            stagedFile.absolutePath,
                            "--no-same-owner",
                            "--no-same-permissions",
                            "-C",
                            extractTmp.absolutePath
                        )
                        applySandboxEnvironment(pb.environment(), prefixDir, homeDir)
                        pb.redirectErrorStream(true)
                        val proc = pb.start()
                        val out = proc.inputStream.bufferedReader().readText()
                        val code = proc.waitFor()
                        if (code != 0) {
                            throw IllegalStateException("DB UI $id tar extract failed ($code): $out")
                        }
                        val topDirs = extractTmp.listFiles().orEmpty()
                        val sourceDir = if (topDirs.size == 1 && topDirs[0].isDirectory) topDirs[0] else extractTmp
                        stripSymlinksRecursively(sourceDir)
                        val dstDir = File(dbUiRoot, id)
                        if (!dstDir.canonicalPath.startsWith(dbUiRoot.canonicalPath + File.separator)) {
                            throw IllegalStateException("Unsafe DB UI destination path for $id")
                        }
                        dstDir.deleteRecursively()
                        mergeDirectory(sourceDir, dstDir)
                        extractTmp.deleteRecursively()
                    }
                    stagedFile.delete()
                }

                if (bundleSha.isNotEmpty()) {
                    stampFile.parentFile?.mkdirs()
                    val tmpStamp = File(stampFile.parentFile, "${stampFile.name}.tmp")
                    tmpStamp.writeText(bundleSha + "\n")
                    if (!tmpStamp.renameTo(stampFile)) {
                        stampFile.writeText(bundleSha + "\n")
                        tmpStamp.delete()
                    }
                }
                return@synchronized true
            } finally {
                staging.deleteRecursively()
            }
        }

    private fun readDevServerPackManifest(): org.json.JSONObject? {
        val assetText = runCatching {
            context.assets.open("devserver/devserver-pack.json").bufferedReader().use { it.readText() }
        }.getOrNull()
        val raw = if (!assetText.isNullOrBlank()) {
            runCatching {
                val metaDst = File(prefixDir, "share/freecode-devserver/devserver-pack.json")
                metaDst.parentFile?.mkdirs()
                val metaTmp = File(metaDst.parentFile, "${metaDst.name}.tmp")
                metaTmp.writeText(assetText)
                if (!metaTmp.renameTo(metaDst)) {
                    metaDst.writeText(assetText)
                    metaTmp.delete()
                }
            }
            assetText
        } else {
            val diskFile = File(prefixDir, "share/freecode-devserver/devserver-pack.json")
            if (diskFile.exists()) runCatching { diskFile.readText() }.getOrNull() else null
        }
        if (raw.isNullOrBlank()) return null
        return runCatching { org.json.JSONObject(raw) }.getOrNull()
    }

    private fun isComponentInstalledOnDisk(compObj: org.json.JSONObject): Pair<Boolean, Boolean> {
        val cid = compObj.optString("id", "").trim().lowercase()
        val own = readComponentOwnershipManifest(prefixDir, cid)
        val reqArr = compObj.optJSONArray("requiredBinaries") ?: org.json.JSONArray()
        val reqBins = (0 until reqArr.length()).mapNotNull { idx ->
            reqArr.optString(idx, "").trim().takeIf { it.isNotEmpty() }
        }
        val binsOk = reqBins.isEmpty() || missingRequiredPackBinaries(prefixDir, reqBins).isEmpty()
        if (own != null) {
            return binsOk to true
        }
        if (reqBins.isNotEmpty() && binsOk) {
            return true to false
        }
        return false to false
    }

    private fun totalInstalledComponentBytes(): Long {
        val dir = File(prefixDir, COMPONENT_MANIFEST_REL_DIR)
        if (!dir.exists() || !dir.isDirectory) return 0L
        var total = 0L
        dir.listFiles().orEmpty().forEach { f ->
            if (f.isFile && f.name.endsWith(".json")) {
                runCatching {
                    val obj = org.json.JSONObject(f.readText())
                    total += obj.optLong("uncompressedBytes", 0L).coerceAtLeast(0L)
                }
            }
        }
        return total
    }

    /**
     * Lists all modular offline Dev Server components declared in schema v3 `devserver-pack.json`
     * along with live disk installation state, ownership bytes, and active dependents.
     */
    fun listOfflineComponents(): org.json.JSONArray = synchronized(devServerPackLock) {
        val out = org.json.JSONArray()
        val manifest = readDevServerPackManifest() ?: return@synchronized out
        val comps = manifest.optJSONArray("components") ?: return@synchronized out
        val installedSet = mutableSetOf<String>()
        for (i in 0 until comps.length()) {
            val c = comps.optJSONObject(i) ?: continue
            val cid = c.optString("id", "").trim().lowercase()
            if (cid.isEmpty()) continue
            if (isComponentInstalledOnDisk(c).first) installedSet.add(cid)
        }
        for (i in 0 until comps.length()) {
            val c = comps.optJSONObject(i) ?: continue
            val cid = c.optString("id", "").trim().lowercase()
            if (!isSafeComponentId(cid)) continue
            val (installed, managed) = isComponentInstalledOnDisk(c)
            val own = if (managed) readComponentOwnershipManifest(prefixDir, cid) else null
            val ownFiles = own?.optJSONArray("files")
            val blockedBy = findInstalledDependents(cid, manifest) { it in installedSet }
            val entry = org.json.JSONObject().apply {
                put("id", cid)
                put("label", c.optString("label", cid))
                put("category", c.optString("category", "other"))
                put("archive", c.optString("archive", ""))
                put("compressedBytes", c.optLong("compressedBytes", 0L))
                put("uncompressedBytes", c.optLong("uncompressedBytes", 0L))
                put("dependsOn", c.optJSONArray("dependsOn") ?: org.json.JSONArray())
                put("requiredBinaries", c.optJSONArray("requiredBinaries") ?: org.json.JSONArray())
                put("hidden", c.optBoolean("hidden", false))
                put("installed", installed)
                put("managed", managed)
                put("bundledInApk", c.optString("archive", "").isNotBlank())
                put("installedFiles", ownFiles?.length() ?: 0)
                put("installedBytes", own?.optLong("uncompressedBytes", 0L) ?: 0L)
                put("installedAt", own?.optLong("installedAt", 0L) ?: 0L)
                put("blockedBy", org.json.JSONArray(blockedBy))
            }
            out.put(entry)
        }
        out
    }

    /**
     * Returns full snapshot metadata including edition, schema version, total installed disk bytes,
     * and every modular component entry.
     */
    fun getOfflineComponentsSnapshot(): org.json.JSONObject = synchronized(devServerPackLock) {
        val manifest = readDevServerPackManifest()
        val edition = manifest?.optString("edition", "lite").orEmpty().ifBlank { "lite" }
        val schemaVersion = manifest?.optInt("schemaVersion", 1) ?: 0
        val components = listOfflineComponents()
        org.json.JSONObject().apply {
            put("ok", true)
            put("edition", edition)
            put("schemaVersion", schemaVersion)
            put("format", manifest?.optString("format", "tar.zst").orEmpty())
            put("totalInstalledBytes", totalInstalledComponentBytes())
            put("components", components)
        }
    }

    /**
     * Extracts a single modular offline component (plus any missing `dependsOn` components)
     * from APK assets with SHA-256 verification and writes exact owned-file manifests into
     * `$PREFIX/var/lib/freecode/components/<id>.json` for safe removal later.
     */
    fun extractOfflineComponent(
        componentId: String,
        onProgress: (String, Int) -> Unit = { _, _ -> }
    ): org.json.JSONObject = synchronized(devServerPackLock) {
        val targetId = componentId.trim().lowercase()
        if (!isSafeComponentId(targetId)) {
            return@synchronized org.json.JSONObject()
                .put("ok", false)
                .put("id", targetId)
                .put("error", "Invalid component id: $componentId")
        }
        val manifest = readDevServerPackManifest()
            ?: return@synchronized org.json.JSONObject()
                .put("ok", false)
                .put("id", targetId)
                .put("error", "No devserver-pack.json manifest found in APK assets")
        val schemaVersion = manifest.optInt("schemaVersion", 1)
        if (schemaVersion < 3) {
            return@synchronized org.json.JSONObject()
                .put("ok", false)
                .put("id", targetId)
                .put("error", "APK uses schema v$schemaVersion; modular extract requires schema v3")
        }
        val packFormat = manifest.optString("format", "tar.zst").trim().lowercase()
        if (!isValidSolidPackFormat(packFormat)) {
            return@synchronized org.json.JSONObject()
                .put("ok", false)
                .put("id", targetId)
                .put("error", "Unsupported archive format: $packFormat")
        }
        val compsArr = manifest.optJSONArray("components") ?: org.json.JSONArray()
        val compMap = LinkedHashMap<String, org.json.JSONObject>()
        for (i in 0 until compsArr.length()) {
            val c = compsArr.optJSONObject(i) ?: continue
            val cid = c.optString("id", "").trim().lowercase()
            if (isSafeComponentId(cid)) compMap[cid] = c
        }
        if (!compMap.containsKey(targetId)) {
            return@synchronized org.json.JSONObject()
                .put("ok", false)
                .put("id", targetId)
                .put("error", "Component '$targetId' is not bundled in this APK edition")
        }

        val order = try {
            resolveComponentInstallOrder(targetId, manifest) { cid ->
                val obj = compMap[cid] ?: return@resolveComponentInstallOrder false
                isComponentInstalledOnDisk(obj).first
            }
        } catch (err: Throwable) {
            return@synchronized org.json.JSONObject()
                .put("ok", false)
                .put("id", targetId)
                .put("error", err.message ?: "Failed to resolve component dependencies")
        }
        if (order.isEmpty()) {
            return@synchronized org.json.JSONObject().apply {
                put("ok", true)
                put("id", targetId)
                put("alreadyInstalled", true)
                put("extracted", org.json.JSONArray())
                put("totalInstalledBytes", totalInstalledComponentBytes())
            }
        }

        val staging = File(prefixDir, "tmp/devserver-component-staging").apply {
            deleteRecursively()
            mkdirs()
        }
        val tarBin = File(prefixDir, "bin/tar").absolutePath
        val extractedIds = mutableListOf<String>()
        var extractedBytes = 0L
        try {
            order.forEachIndexed { idx, cid ->
                val c = compMap[cid] ?: throw IllegalStateException("Missing component metadata: $cid")
                val archiveRel = c.optString("archive", "").trim()
                val expectedSha = c.optString("sha256", "").trim().lowercase()
                val label = c.optString("label", cid)
                val reqArr = c.optJSONArray("requiredBinaries") ?: org.json.JSONArray()
                val requiredBins = (0 until reqArr.length()).mapNotNull { r ->
                    reqArr.optString(r, "").trim().takeIf { it.isNotEmpty() }
                }
                if (!isSafePackRelPath(archiveRel) || expectedSha.length != 64) {
                    throw IllegalStateException("Invalid manifest entry for component '$cid'")
                }
                val basePct = (idx * 90) / order.size.coerceAtLeast(1)
                onProgress("Verifying $label...", basePct + 5)

                val archiveFile = File(staging, "${cid}.$packFormat")
                context.assets.open("devserver/$archiveRel").use { input ->
                    BufferedOutputStream(FileOutputStream(archiveFile)).use { out ->
                        input.copyTo(out, 32 * 1024)
                    }
                }
                val actualSha = FileInputStream(archiveFile).use { sha256Hex(it) }.lowercase()
                if (actualSha != expectedSha) {
                    archiveFile.delete()
                    throw IllegalStateException("SHA-256 mismatch for component '$cid'")
                }

                val unpackDir = File(staging, "unpack_$cid").apply {
                    deleteRecursively()
                    mkdirs()
                }
                val cmd = when (packFormat) {
                    "tar.zst" -> {
                        val zstdBin = File(prefixDir, "bin/zstd")
                        if (!zstdBin.exists()) {
                            throw IllegalStateException("zstd binary missing at ${zstdBin.absolutePath}")
                        }
                        listOf(
                            tarBin,
                            "--use-compress-program=${zstdBin.absolutePath}",
                            "--no-same-owner",
                            "--no-same-permissions",
                            "-xf",
                            archiveFile.absolutePath,
                            "-C",
                            unpackDir.absolutePath
                        )
                    }
                    "tar.xz" -> listOf(
                        tarBin,
                        "--no-same-owner",
                        "--no-same-permissions",
                        "-xJf",
                        archiveFile.absolutePath,
                        "-C",
                        unpackDir.absolutePath
                    )
                    else -> listOf(
                        tarBin,
                        "--no-same-owner",
                        "--no-same-permissions",
                        "-xzf",
                        archiveFile.absolutePath,
                        "-C",
                        unpackDir.absolutePath
                    )
                }
                onProgress("Extracting $label...", basePct + 40)
                val pb = ProcessBuilder(cmd)
                applySandboxEnvironment(pb.environment(), prefixDir, homeDir)
                pb.redirectErrorStream(true)
                val proc = pb.start()
                val out = proc.inputStream.bufferedReader().readText()
                val code = proc.waitFor()
                archiveFile.delete()
                if (code != 0) {
                    throw IllegalStateException("Component '$cid' extract failed ($code): ${out.takeLast(800)}")
                }

                val ownedFiles = collectRelativeFiles(unpackDir)
                val declaredBytes = c.optLong("uncompressedBytes", 0L).coerceAtLeast(0L)
                val measuredBytes = if (declaredBytes > 0L) declaredBytes else computeDirectoryFileBytes(unpackDir)
                mergeDirectory(unpackDir, prefixDir)
                unpackDir.deleteRecursively()

                val stillMissing = missingRequiredPackBinaries(prefixDir, requiredBins)
                if (stillMissing.isNotEmpty()) {
                    throw IllegalStateException("Component '$cid' incomplete; missing: ${stillMissing.joinToString(", ")}")
                }
                writeComponentOwnershipManifest(prefixDir, cid, expectedSha, measuredBytes, ownedFiles)
                extractedIds.add(cid)
                extractedBytes += measuredBytes
            }
            onProgress("Patching shebangs...", 95)
            patchShebangsInPrefix(prefixDir)
            onProgress("Ready", 100)
            org.json.JSONObject().apply {
                put("ok", true)
                put("id", targetId)
                put("alreadyInstalled", false)
                put("extracted", org.json.JSONArray(extractedIds))
                put("extractedBytes", extractedBytes)
                put("totalInstalledBytes", totalInstalledComponentBytes())
            }
        } catch (err: Throwable) {
            Log.e(TAG, "Modular component extract failed for $targetId", err)
            org.json.JSONObject().apply {
                put("ok", false)
                put("id", targetId)
                put("error", err.message ?: "Component extraction failed")
                put("extracted", org.json.JSONArray(extractedIds))
                put("totalInstalledBytes", totalInstalledComponentBytes())
            }
        } finally {
            staging.deleteRecursively()
        }
    }

    /**
     * Safely removes a previously extracted modular component using its ownership JSON manifest.
     * Refuses removing dependencies still required by installed components and never touches
     * database data directories or user workspaces.
     */
    fun removeOfflineComponent(componentId: String): org.json.JSONObject = synchronized(devServerPackLock) {
        val manifest = readDevServerPackManifest()
        val result = removeOwnedComponentFiles(prefixDir, componentId, manifest)
        result.put("totalInstalledBytes", totalInstalledComponentBytes())
        result
    }

    private fun mergeDirectory(src: File, dst: File) {
        if (!dst.exists()) dst.mkdirs()
        val children = src.listFiles() ?: return
        for (child in children) {
            val target = File(dst, child.name)
            if (isSymlink(child)) {
                val linkTarget = Os.readlink(child.absolutePath)
                if (target.isDirectory && !isSymlink(target)) target.deleteRecursively() else target.delete()
                Os.symlink(linkTarget, target.absolutePath)
            } else if (child.isDirectory) {
                if (isSymlink(target) || (target.exists() && !target.isDirectory)) target.delete()
                mergeDirectory(child, target)
            } else {
                if (target.isDirectory && !isSymlink(target)) target.deleteRecursively() else target.delete()
                child.copyTo(target, overwrite = true)
                if (child.canExecute() || dst.absolutePath.endsWith("/bin") || dst.absolutePath.contains("/libexec")) {
                    try {
                        Os.chmod(target.absolutePath, 493) // 0755
                    } catch (_: Throwable) {
                    }
                }
            }
        }
    }

    private fun stripSymlinksRecursively(dir: File) {
        val children = dir.listFiles() ?: return
        for (child in children) {
            if (isSymlink(child)) {
                child.delete()
            } else if (child.isDirectory) {
                stripSymlinksRecursively(child)
            }
        }
    }

    private fun isSymlink(file: File): Boolean {
        return try {
            val stat = Os.lstat(file.absolutePath)
            (stat.st_mode and 61440) == 40960 // S_ISLNK
        } catch (_: Throwable) {
            false
        }
    }

    /**
     * Minimal POSIX `ar` archive reader extracting `data.tar.xz` / `data.tar.gz` / `data.tar.zst` / `data.tar`.
     */
    private fun extractDataMemberFromAr(arFile: File, outDir: File): File? {
        BufferedInputStream(FileInputStream(arFile)).use { input ->
            val magic = ByteArray(8)
            if (input.read(magic) != 8 || String(magic) != "!<arch>\n") {
                throw IllegalStateException("Invalid .deb ar header in ${arFile.name}")
            }
            val header = ByteArray(60)
            while (true) {
                var readTotal = 0
                while (readTotal < 60) {
                    val r = input.read(header, readTotal, 60 - readTotal)
                    if (r == -1) return null
                    readTotal += r
                }
                val rawName = String(header, 0, 16).trim().trimEnd('/')
                val sizeStr = String(header, 48, 10).trim()
                val size = sizeStr.toLongOrNull() ?: return null
                if (rawName.startsWith("data.tar")) {
                    val outFile = File(outDir, rawName)
                    BufferedOutputStream(FileOutputStream(outFile)).use { out ->
                        var remaining = size
                        val buf = ByteArray(16384)
                        while (remaining > 0) {
                            val toRead = minOf(buf.size.toLong(), remaining).toInt()
                            val r = input.read(buf, 0, toRead)
                            if (r <= 0) break
                            out.write(buf, 0, r)
                            remaining -= r
                        }
                    }
                    return outFile
                } else {
                    var toSkip = size + (size % 2)
                    while (toSkip > 0) {
                        val skipped = input.skip(toSkip)
                        if (skipped <= 0) {
                            if (input.read() == -1) break
                            toSkip -= 1
                        } else {
                            toSkip -= skipped
                        }
                    }
                }
            }
        }
    }

    private fun installOpencodeRuntime() {
        val runtimeDir = File(prefixDir, "lib/freecode-opencode").apply { mkdirs() }
        copyAsset("runtime/opencode-server.mjs", File(runtimeDir, "opencode-server.mjs"))
        copyAsset("runtime/package.json", File(runtimeDir, "package.json"))
        copyAsset("runtime/photon_rs_bg.wasm", File(runtimeDir, "photon_rs_bg.wasm"))

        val binDir = File(prefixDir, "bin").apply { mkdirs() }
        val launcher = File(binDir, "freecode-opencode")
        launcher.writeText(
            """
            |#!${prefixDir.absolutePath}/bin/sh
            |export PREFIX="${prefixDir.absolutePath}"
            |export HOME="${homeDir.absolutePath}"
            |export TMPDIR="${prefixDir.absolutePath}/tmp"
            |export LD_LIBRARY_PATH="${prefixDir.absolutePath}/lib"
            |export PATH="${prefixDir.absolutePath}/bin:/system/bin:/system/xbin"
            |export OPENCODE_DISABLE_FILEWATCHER="1"
            |export OPENCODE_DISABLE_FFF="1"
            |export OPENSSL_MODULES="${prefixDir.absolutePath}/lib/ossl-modules"
            |export OPENSSL_ENGINES="${prefixDir.absolutePath}/lib/engines-3"
            |if [ -f "${prefixDir.absolutePath}/etc/tls/openssl.cnf" ]; then
            |  export OPENSSL_CONF="${prefixDir.absolutePath}/etc/tls/openssl.cnf"
            |else
            |  export OPENSSL_CONF="/dev/null"
            |fi
            |if [ -f "${prefixDir.absolutePath}/etc/tls/cert.pem" ]; then
            |  export SSL_CERT_FILE="${prefixDir.absolutePath}/etc/tls/cert.pem"
            |  export NODE_EXTRA_CA_CERTS="${prefixDir.absolutePath}/etc/tls/cert.pem"
            |  export CURL_CA_BUNDLE="${prefixDir.absolutePath}/etc/tls/cert.pem"
            |fi
            |if [ -d "${prefixDir.absolutePath}/etc/tls/certs" ]; then
            |  export SSL_CERT_DIR="${prefixDir.absolutePath}/etc/tls/certs"
            |fi
            |CA_FLAG=""
            |if "${prefixDir.absolutePath}/bin/node" --help 2>/dev/null | grep -q -- '--use-bundled-ca'; then
            |  CA_FLAG="--use-bundled-ca"
            |elif [ -f "${prefixDir.absolutePath}/etc/tls/cert.pem" ] && "${prefixDir.absolutePath}/bin/node" --help 2>/dev/null | grep -q -- '--use-system-ca'; then
            |  CA_FLAG="--use-system-ca"
            |fi
            |exec "${prefixDir.absolutePath}/bin/node" ${'$'}CA_FLAG "${runtimeDir.absolutePath}/opencode-server.mjs" "$@"
            """.trimMargin() + "\n"
        )
        Os.chmod(launcher.absolutePath, 493) // 0755

        val fcExecBindBlock = formatProotBindBlock(
            buildProotBindArgs(
                prefixDir.absolutePath,
                homeDir.absolutePath,
                detectSecondaryStorageRoots()
            )
        )
        val fcExecEnvSnippet = buildProotEnvShellSnippet(
            realPrefixExpr = "\$REAL_PREFIX",
            tmpDirPath = "${prefixDir.absolutePath}/tmp"
        )
        ensureProotLoaderExecutable(prefixDir)

        val execWrapper = File(binDir, "fc-exec")
        execWrapper.writeText(
            """
            |#!${prefixDir.absolutePath}/bin/sh
            |REAL_PREFIX="${prefixDir.absolutePath}"
            |REAL_HOME="${homeDir.absolutePath}"
            |export PREFIX="${'$'}REAL_PREFIX"
            |export HOME="${'$'}REAL_HOME"
            |export TMPDIR="${'$'}REAL_PREFIX/tmp"
            |export LD_LIBRARY_PATH="${'$'}REAL_PREFIX/lib"
            |export PATH="${'$'}REAL_PREFIX/bin:/system/bin:/system/xbin"
            |export OPENSSL_MODULES="${'$'}REAL_PREFIX/lib/ossl-modules"
            |export OPENSSL_ENGINES="${'$'}REAL_PREFIX/lib/engines-3"
            |if [ -f "${'$'}REAL_PREFIX/etc/tls/openssl.cnf" ]; then
            |  export OPENSSL_CONF="${'$'}REAL_PREFIX/etc/tls/openssl.cnf"
            |else
            |  export OPENSSL_CONF="/dev/null"
            |fi
            |if [ -f "${'$'}REAL_PREFIX/etc/tls/cert.pem" ]; then
            |  export SSL_CERT_FILE="${'$'}REAL_PREFIX/etc/tls/cert.pem"
            |  export NODE_EXTRA_CA_CERTS="${'$'}REAL_PREFIX/etc/tls/cert.pem"
            |  export CURL_CA_BUNDLE="${'$'}REAL_PREFIX/etc/tls/cert.pem"
            |fi
            |if [ -x "${'$'}REAL_PREFIX/bin/proot" ]; then
            |$fcExecEnvSnippet
            |  exec "${'$'}REAL_PREFIX/bin/proot" \
            |$fcExecBindBlock \
            |    "$@"
            |fi
            |exec "$@"
            """.trimMargin() + "\n"
        )
        Os.chmod(execWrapper.absolutePath, 493) // 0755
        ensureFreecodeShell(prefixDir, homeDir)
    }

    private fun ensureNpmCliInstalled() {
        val npmBin = File(prefixDir, "bin/npm")
        val npxBin = File(prefixDir, "bin/npx")
        val npmCli = File(prefixDir, "lib/node_modules/npm/bin/npm-cli.js")
        val npxCli = File(prefixDir, "lib/node_modules/npm/bin/npx-cli.js")
        if (npmBin.exists() && npxBin.exists() && npmCli.exists()) {
            // Always refresh smart npx + freecode-npx-shell wrappers on existing installs (next13.md Phase 3)
            ensureSmartNpxWrapper(prefixDir, homeDir)
            return
        }

        runCatching {
            if (!npmCli.exists()) {
                val tgz = File(prefixDir, "tmp/npm-pkg.tgz").apply { parentFile?.mkdirs() }
                val conn = (URL(NPM_FALLBACK_URL).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15000
                    readTimeout = 60000
                    setRequestProperty("User-Agent", "FREE-CODE/1.0")
                }
                try {
                    if (conn.responseCode in 200..299) {
                        conn.inputStream.use { inp ->
                            FileOutputStream(tgz).use { out -> inp.copyTo(out) }
                        }
                        val modDir = File(prefixDir, "lib/node_modules/npm").apply {
                            deleteRecursively()
                            mkdirs()
                        }
                        val tarBin = File(prefixDir, "bin/tar").absolutePath
                        val pb = ProcessBuilder(tarBin, "-xzf", tgz.absolutePath, "--strip-components=1", "-C", modDir.absolutePath)
                        applySandboxEnvironment(pb.environment(), prefixDir, homeDir)
                        pb.start().waitFor()
                    }
                } finally {
                    conn.disconnect()
                    tgz.delete()
                }
            }
            if (npmCli.exists()) {
                val binDir = File(prefixDir, "bin").apply { mkdirs() }
                val nodeAbs = File(binDir, "node").absolutePath
                npmBin.writeText("#!${nodeAbs}\nrequire('../lib/node_modules/npm/bin/npm-cli.js');\n")
                Os.chmod(npmBin.absolutePath, 493)
                if (npxCli.exists()) {
                    ensureSmartNpxWrapper(prefixDir, homeDir)
                }
            }
        }.onFailure { err ->
            Log.w(TAG, "Optional npm provisioning skipped: ${err.message}")
        }
    }

    private fun copyAsset(assetPath: String, target: File) {
        context.assets.open(assetPath).use { input ->
            FileOutputStream(target).use { output ->
                input.copyTo(output)
            }
        }
    }

    private fun detectTermuxArch(): String {
        for (abi in Build.SUPPORTED_ABIS) {
            when (abi) {
                "arm64-v8a" -> return "aarch64"
                "armeabi-v7a" -> return "arm"
                "x86_64" -> return "x86_64"
                "x86" -> return "i686"
            }
        }
        return "aarch64"
    }

    private data class AptPkg(
        val name: String,
        val version: String,
        val filename: String,
        val sha256: String,
        val depends: List<String>
    )

    private fun parseAptPackagesIndex(text: String): Map<String, AptPkg> {
        val map = HashMap<String, AptPkg>(4096)
        var name = ""
        var version = ""
        var filename = ""
        var sha256 = ""
        var depends = emptyList<String>()

        fun commit() {
            if (name.isNotEmpty() && filename.isNotEmpty() && sha256.isNotEmpty()) {
                map[name] = AptPkg(name, version, filename, sha256, depends)
            }
            name = ""
            version = ""
            filename = ""
            sha256 = ""
            depends = emptyList()
        }

        for (line in text.lineSequence()) {
            when {
                line.isBlank() -> commit()
                line.startsWith("Package: ") -> name = line.removePrefix("Package: ").trim()
                line.startsWith("Version: ") -> version = line.removePrefix("Version: ").trim()
                line.startsWith("Filename: ") -> filename = line.removePrefix("Filename: ").trim()
                line.startsWith("SHA256: ") -> sha256 = line.removePrefix("SHA256: ").trim()
                line.startsWith("Depends: ") -> {
                    depends = line.removePrefix("Depends: ")
                        .split(",")
                        .mapNotNull { dep ->
                            dep.trim().split("|").firstOrNull()?.trim()?.substringBefore(" ")?.takeIf { it.isNotEmpty() }
                        }
                }
            }
        }
        commit()
        return map
    }

    private fun verifyNodeExecutable() {
        val nodeBin = File(prefixDir, "bin/node")
        val pb = ProcessBuilder(
            nodeBin.absolutePath,
            "-e",
            "import('node:crypto').then(() => process.stdout.write(process.version))"
        )
        applySandboxEnvironment(pb.environment(), prefixDir, homeDir)
        pb.redirectErrorStream(true)
        val proc = pb.start()
        val output = proc.inputStream.bufferedReader().readText().trim()
        val code = proc.waitFor()
        if (code != 0) {
            throw IllegalStateException("Node runtime self-check failed (exit=$code): $output")
        }
    }

    private fun resolvePackageClosure(roots: List<String>, index: Map<String, AptPkg>): List<String> {
        val ordered = LinkedHashSet<String>()
        val queue = ArrayDeque(roots)
        while (queue.isNotEmpty()) {
            val pkg = queue.removeFirst()
            if (ordered.contains(pkg)) continue
            val entry = index[pkg] ?: continue
            ordered.add(pkg)
            for (dep in entry.depends) {
                if (!ordered.contains(dep)) queue.addLast(dep)
            }
        }
        // Extract base shared libraries before root executables.
        return ordered.toList().reversed()
    }

    private fun isReachable(urlStr: String): Boolean {
        return try {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "HEAD"
                connectTimeout = 5000
                readTimeout = 5000
                setRequestProperty("User-Agent", APT_USER_AGENT)
            }
            val code = conn.responseCode
            conn.disconnect()
            code in 200..399
        } catch (_: Throwable) {
            false
        }
    }

    private fun downloadText(urlStr: String): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15000
            readTimeout = 30000
            setRequestProperty("User-Agent", APT_USER_AGENT)
        }
        try {
            if (conn.responseCode !in 200..299) {
                throw IllegalStateException("HTTP ${conn.responseCode} fetching $urlStr")
            }
            return conn.inputStream.bufferedReader().readText()
        } finally {
            conn.disconnect()
        }
    }

    private fun downloadGzipText(urlStr: String): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15000
            readTimeout = 30000
            setRequestProperty("User-Agent", APT_USER_AGENT)
        }
        try {
            if (conn.responseCode !in 200..299) {
                throw IllegalStateException("HTTP ${conn.responseCode} fetching $urlStr")
            }
            return GZIPInputStream(conn.inputStream).bufferedReader().readText()
        } finally {
            conn.disconnect()
        }
    }

    private fun downloadFileWithSha256(urlStr: String, target: File, expectedSha256: String) {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15000
            readTimeout = 60000
            setRequestProperty("User-Agent", APT_USER_AGENT)
        }
        try {
            if (conn.responseCode !in 200..299) {
                throw IllegalStateException("HTTP ${conn.responseCode} downloading $urlStr")
            }
            val digest = MessageDigest.getInstance("SHA-256")
            val buf = ByteArray(16384)
            conn.inputStream.use { input ->
                FileOutputStream(target).use { out ->
                    while (true) {
                        val r = input.read(buf)
                        if (r == -1) break
                        digest.update(buf, 0, r)
                        out.write(buf, 0, r)
                    }
                }
            }
            val actual = digest.digest().joinToString("") { "%02x".format(it) }
            if (!actual.equals(expectedSha256, ignoreCase = true)) {
                target.delete()
                throw SecurityException("SHA-256 mismatch for ${target.name}: expected $expectedSha256 got $actual")
            }
        } finally {
            conn.disconnect()
        }
    }

    companion object {
        private const val TAG = "BootstrapManager"
        private const val APT_USER_AGENT = "Debian APT-HTTP/1.3 (2.9.8)"
        private const val NPM_FALLBACK_URL = "https://registry.npmjs.org/npm/-/npm-10.9.2.tgz"
        private val TERMUX_MIRRORS = listOf(
            "https://packages-cf.termux.dev/apt/termux-main",
            "https://mirror.accum.se/mirror/termux.dev/termux-main",
            "https://grimler.se/termux/termux-main"
        )
        private val DPKG_BINARIES = listOf(
            "dpkg", "dpkg-deb", "dpkg-query", "dpkg-divert", "dpkg-split", "dpkg-trigger"
        )
        private const val OLD_DPKG_CFG_STR = "/data/data/com.termux/files/usr/etc/dpkg\u0000"
        private const val OLD_BASH_RC_STR = "/data/data/com.termux/files/usr/etc/bash.bashrc\u0000"
        private const val OLD_BASH_PROFILE_STR = "/data/data/com.termux/files/usr/etc/profile\u0000"
        private const val TERMUX_PREFIX_STR = "/data/data/com.termux/files/usr"
        private const val TERMUX_HOME_STR = "/data/data/com.termux/files/home"

        data class PackageManagerHealth(
            val ready: Boolean,
            val arch: String,
            val aptConfOk: Boolean,
            val sourcesListOk: Boolean,
            val statusDbOk: Boolean,
            val pkgWrapperOk: Boolean,
            val dpkgPatchedCount: Int,
            val dpkgTotalCount: Int,
            val trustedKeyring: Boolean,
            val detail: String,
            val aptKeyOk: Boolean = true,
            val bashPatched: Boolean = true,
        ) {
            fun toJson(): org.json.JSONObject = org.json.JSONObject().apply {
                put("ready", ready)
                put("arch", arch)
                put("aptConfOk", aptConfOk)
                put("sourcesListOk", sourcesListOk)
                put("statusDbOk", statusDbOk)
                put("pkgWrapperOk", pkgWrapperOk)
                put("dpkgPatchedCount", dpkgPatchedCount)
                put("dpkgTotalCount", dpkgTotalCount)
                put("trustedKeyring", trustedKeyring)
                put("aptKeyOk", aptKeyOk)
                put("bashPatched", bashPatched)
                put("detail", detail)
            }
        }

        fun buildAptConfigText(prefixDir: File, arch: String): String {
            val p = prefixDir.absolutePath
            val gpgvLine = when {
                File(prefixDir, "bin/gpgv").exists() -> "Apt::Key::gpgvcommand \"$p/bin/gpgv\";\n"
                File(prefixDir, "bin/gpgv2").exists() -> "Apt::Key::gpgvcommand \"$p/bin/gpgv2\";\n"
                else -> ""
            }
            return """
                |Dir "/";
                |Dir::State "$p/var/lib/apt/";
                |Dir::State::lists "$p/var/lib/apt/lists/";
                |Dir::State::extended_states "$p/var/lib/apt/extended_states";
                |Dir::State::status "$p/var/lib/dpkg/status";
                |Dir::Cache "$p/var/cache/apt/";
                |Dir::Cache::archives "$p/var/cache/apt/archives/";
                |Dir::Etc "$p/etc/apt/";
                |Dir::Etc::main "$p/etc/apt/apt.conf-local";
                |Dir::Etc::parts "$p/etc/apt/apt.conf.d/";
                |Dir::Etc::preferences "$p/etc/apt/preferences";
                |Dir::Etc::preferencesparts "$p/etc/apt/preferences.d/";
                |Dir::Etc::sourcelist "$p/etc/apt/sources.list";
                |Dir::Etc::sourceparts "$p/etc/apt/sources.list.d/";
                |Dir::Etc::trusted "$p/etc/apt/trusted.gpg";
                |Dir::Etc::trustedparts "$p/etc/apt/trusted.gpg.d/";
                |Dir::Bin::methods "$p/lib/apt/methods";
                |Dir::Bin::solvers "$p/lib/apt/solvers";
                |Dir::Bin::planners "$p/lib/apt/planners";
                |Dir::Bin::dpkg "$p/bin/dpkg";
                |Dir::Bin::apt-key "$p/bin/apt-key";
                |Dir::Bin::gzip "$p/bin/gzip";
                |Dir::Bin::bzip2 "$p/bin/bzip2";
                |Dir::Bin::xz "$p/bin/xz";
                |Dir::Bin::lz4 "$p/bin/lz4";
                |Dir::Bin::zstd "$p/bin/zstd";
                |Dir::Bin::lzma "$p/bin/xz";
                |Dir::Log "$p/var/log/apt/";
                |DPkg::Path "$p/bin:/system/bin:/system/xbin";
                |APT::Architecture "$arch";
                |APT::Architectures { "$arch"; };
                |Acquire::https::CaInfo "$p/etc/tls/cert.pem";
                |Acquire::http::Timeout "30";
                |Acquire::https::Timeout "30";
                |Acquire::Retries "3";
                |""".trimMargin() + "\n" + gpgvLine
        }

        fun buildSourcesListLine(prefixDir: File, mirrorUrl: String = TERMUX_MIRRORS.first()): Pair<String, Boolean> {
            val keyringCandidates = listOf(
                File(prefixDir, "etc/apt/trusted.gpg.d/termux-keyring.gpg"),
                File(prefixDir, "etc/apt/trusted.gpg.d/termux.gpg"),
                File(prefixDir, "share/keyrings/termux-archive-keyring.gpg"),
            )
            val keyring = keyringCandidates.firstOrNull { it.exists() && it.length() > 0L }
            val aptKeyFile = File(prefixDir, "bin/apt-key")
            val aptKeyReady = aptKeyFile.exists() && aptKeyFile.isFile && runCatching {
                !aptKeyFile.readText(Charsets.UTF_8).contains(TERMUX_PREFIX_STR)
            }.getOrDefault(false)
            val gpgvReady = File(prefixDir, "bin/gpgv").exists() || File(prefixDir, "bin/gpgv2").exists()
            val cleanMirror = mirrorUrl.trimEnd('/')
            return if (keyring != null && aptKeyReady && gpgvReady) {
                "deb [signed-by=${keyring.absolutePath}] $cleanMirror/ stable main\n" to true
            } else {
                "deb [trusted=yes] $cleanMirror/ stable main\n" to false
            }
        }

        fun patchBinaryPrefixAtomic(file: File, oldBytes: ByteArray, newBytes: ByteArray): Boolean {
            if (!file.exists() || !file.isFile) return false
            if (newBytes.size != oldBytes.size) return false
            val data = runCatching { file.readBytes() }.getOrNull() ?: return false
            var matchCount = 0
            val out = data.copyOf()
            var i = 0
            while (i <= out.size - oldBytes.size) {
                var matched = true
                for (j in oldBytes.indices) {
                    if (out[i + j] != oldBytes[j]) {
                        matched = false
                        break
                    }
                }
                if (matched) {
                    System.arraycopy(newBytes, 0, out, i, newBytes.size)
                    matchCount++
                    i += oldBytes.size
                } else {
                    i++
                }
            }
            if (matchCount == 0) return true // Already patched / clean
            val backup = File(file.parentFile, "${file.name}.freecode-orig")
            if (!backup.exists()) {
                runCatching { file.copyTo(backup, overwrite = false) }
            }
            val tmp = File(file.parentFile, "${file.name}.fc-tmp")
            return runCatching {
                tmp.writeBytes(out)
                runCatching { Os.chmod(tmp.absolutePath, 493) }
                tmp.setExecutable(true, false)
                if (!tmp.renameTo(file)) {
                    out.inputStream().use { inp -> file.outputStream().use { inp.copyTo(it) } }
                    tmp.delete()
                }
                runCatching { Os.chmod(file.absolutePath, 493) }
                file.setExecutable(true, false)
                true
            }.getOrDefault(false)
        }

        fun patchDpkgBinaries(prefixDir: File, dataDir: File): Pair<Int, Int> {
            val oldBytes = OLD_DPKG_CFG_STR.toByteArray(Charsets.UTF_8)
            val newCfgBase = "${dataDir.absolutePath}/f/etc/dpkg"
            val newCfgBytes = newCfgBase.toByteArray(Charsets.UTF_8)
            if (newCfgBytes.size >= oldBytes.size) return 0 to 0
            val paddedNew = ByteArray(oldBytes.size)
            System.arraycopy(newCfgBytes, 0, paddedNew, 0, newCfgBytes.size)
            File(dataDir, "f/etc/dpkg/dpkg.cfg.d").mkdirs()

            val binDir = File(prefixDir, "bin")
            var total = 0
            var patchedOk = 0
            for (name in DPKG_BINARIES) {
                val f = File(binDir, name)
                if (!f.exists() || !f.isFile) continue
                total++
                if (patchBinaryPrefixAtomic(f, oldBytes, paddedNew)) patchedOk++
            }
            return patchedOk to total
        }

        fun patchAptKeyScript(prefixDir: File, homeDir: File): Boolean {
            val aptKey = File(prefixDir, "bin/apt-key")
            if (!aptKey.exists() || !aptKey.isFile) return true
            val backup = File(aptKey.parentFile, "apt-key.freecode-orig")
            runCatching {
                val txt = aptKey.readText(Charsets.UTF_8)
                if (!backup.exists() && txt.contains(TERMUX_PREFIX_STR)) {
                    aptKey.copyTo(backup, overwrite = false)
                }
            }
            rewritePrefixInTextScripts(aptKey, prefixDir, homeDir)
            runCatching { Os.chmod(aptKey.absolutePath, 493) }
            aptKey.setExecutable(true, false)
            return runCatching {
                !aptKey.readText(Charsets.UTF_8).contains(TERMUX_PREFIX_STR)
            }.getOrDefault(false)
        }

        fun patchBashBinary(prefixDir: File, dataDir: File): Boolean {
            val bashFile = File(prefixDir, "bin/bash")
            if (!bashFile.exists() || !bashFile.isFile) return true

            val etcDir = File(dataDir, "f/etc").apply { mkdirs() }
            val sysBashRc = File(etcDir, "bash.bashrc")
            val sysProfile = File(etcDir, "profile")
            if (!sysBashRc.exists()) sysBashRc.writeText("# FREE-CODE isolated SYS_BASHRC\n", Charsets.UTF_8)
            if (!sysProfile.exists()) sysProfile.writeText("# FREE-CODE isolated SYS_PROFILE\n", Charsets.UTF_8)

            val oldRc = OLD_BASH_RC_STR.toByteArray(Charsets.UTF_8)
            val newRcRaw = sysBashRc.absolutePath.toByteArray(Charsets.UTF_8)
            val oldProf = OLD_BASH_PROFILE_STR.toByteArray(Charsets.UTF_8)
            val newProfRaw = sysProfile.absolutePath.toByteArray(Charsets.UTF_8)
            if (newRcRaw.size >= oldRc.size || newProfRaw.size >= oldProf.size) return false

            val paddedRc = ByteArray(oldRc.size).also { System.arraycopy(newRcRaw, 0, it, 0, newRcRaw.size) }
            val paddedProf = ByteArray(oldProf.size).also { System.arraycopy(newProfRaw, 0, it, 0, newProfRaw.size) }

            val rcOk = patchBinaryPrefixAtomic(bashFile, oldRc, paddedRc)
            val profOk = patchBinaryPrefixAtomic(bashFile, oldProf, paddedProf)
            return rcOk && profOk
        }

        private fun fileContainsBytes(file: File, needle: ByteArray): Boolean {
            if (!file.exists() || !file.isFile) return false
            return runCatching {
                val b = file.readBytes()
                var i = 0
                while (i <= b.size - needle.size) {
                    var matched = true
                    for (j in needle.indices) {
                        if (b[i + j] != needle[j]) { matched = false; break }
                    }
                    if (matched) return@runCatching true
                    i++
                }
                false
            }.getOrDefault(false)
        }

        fun rewriteSymlinksInDir(targetDir: File, prefixDir: File) {
            if (!targetDir.exists()) return
            val targetPrefix = prefixDir.absolutePath
            targetDir.walkTopDown().forEach { f ->
                runCatching {
                    val linkTarget = Os.readlink(f.absolutePath)
                    if (linkTarget.startsWith(TERMUX_PREFIX_STR)) {
                        val updated = targetPrefix + linkTarget.removePrefix(TERMUX_PREFIX_STR)
                        f.delete()
                        Os.symlink(updated, f.absolutePath)
                    }
                }
            }
        }

        fun rewritePrefixInTextScripts(targetDir: File, prefixDir: File, homeDir: File) {
            if (!targetDir.exists()) return
            val binDir = File(prefixDir, "bin")
            val candidates = if (targetDir.isFile) sequenceOf(targetDir) else targetDir.walkTopDown().filter { it.isFile }
            for (file in candidates) {
                runCatching {
                    if (file.length() == 0L || file.length() > 512_000L) return@runCatching
                    val bytes = file.readBytes()
                    // Skip ELF / binary files (contain NUL byte in first 256 bytes)
                    val probeLen = bytes.size.coerceAtMost(256)
                    for (k in 0 until probeLen) {
                        if (bytes[k] == 0.toByte()) return@runCatching
                    }
                    val text = String(bytes, Charsets.UTF_8)
                    var updated = text
                    if (updated.contains(TERMUX_PREFIX_STR)) {
                        updated = updated.replace(TERMUX_PREFIX_STR, prefixDir.absolutePath)
                    }
                    if (updated.contains(TERMUX_HOME_STR)) {
                        updated = updated.replace(TERMUX_HOME_STR, homeDir.absolutePath)
                    }
                    if (updated.startsWith("#!/usr/bin/env ")) {
                        val nl = updated.indexOf('\n')
                        val first = if (nl == -1) updated else updated.substring(0, nl)
                        val rest = if (nl == -1) "" else updated.substring(nl)
                        val cmd = first.removePrefix("#!/usr/bin/env ").trim()
                        val newFirst = if (cmd.startsWith("node")) {
                            "#!${binDir.absolutePath}/node"
                        } else {
                            "#!${binDir.absolutePath}/env $cmd"
                        }
                        updated = newFirst + rest
                    }
                    if (updated != text) {
                        file.writeText(updated, Charsets.UTF_8)
                    }
                }
            }
        }

        fun ensureFreecodePkgTools(prefixDir: File, homeDir: File, dataDir: File): File {
            val binDir = File(prefixDir, "bin").apply { mkdirs() }
            val shBin = File(binDir, "sh").let { if (it.exists()) it.absolutePath else "/system/bin/sh" }
            val fcPkg = File(binDir, "freecode-pkg")
            val pkgWrapper = File(binDir, "pkg")
            val origPkg = File(binDir, "pkg.termux-orig")

            if (pkgWrapper.exists() && !origPkg.exists()) {
                runCatching {
                    val txt = pkgWrapper.readText()
                    if (!txt.contains("FREE-CODE relocating package manager")) {
                        pkgWrapper.copyTo(origPkg, overwrite = false)
                        rewritePrefixInTextScripts(origPkg, prefixDir, homeDir)
                    }
                }
            }

            val p = prefixDir.absolutePath
            val h = homeDir.absolutePath
            val d = dataDir.absolutePath
            val script = """
                |#!$shBin
                |# FREE-CODE relocating package manager (safe Termux .deb installer)
                |export PREFIX="$p"
                |export HOME="$h"
                |export TMPDIR="$p/tmp"
                |export LD_LIBRARY_PATH="$p/lib"
                |export PATH="$p/bin:/system/bin:/system/xbin"
                |export APT_CONFIG="$p/etc/apt/apt.conf"
                |export DPKG_ADMINDIR="$p/var/lib/dpkg"
                |export SSL_CERT_FILE="$p/etc/tls/cert.pem"
                |export CURL_CA_BUNDLE="$p/etc/tls/cert.pem"
                |export GIT_EXEC_PATH="$p/libexec/git-core"
                |export GIT_TEMPLATE_DIR="$p/share/git-core/templates"
                |export GIT_SSL_CAINFO="$p/etc/tls/cert.pem"
                |export GIT_CONFIG_NOSYSTEM=1
                |export COMPOSER_HOME="$h/.composer"
                |unset LD_PRELOAD
                |mkdir -p "$p/tmp/stage" "$p/tmp/fc-pkg-cache" "$p/var/lib/dpkg/info" "$d/f/etc/dpkg/dpkg.cfg.d"
                |[ -f "$p/var/lib/dpkg/status" ] || : > "$p/var/lib/dpkg/status"
                |CMD="${'$'}1"
                |shift || true
                |
                |relocate_deb() {
                |  DEB_FILE="${'$'}1"
                |  STAGE="$p/tmp/stage"
                |  rm -rf "${'$'}STAGE"
                |  mkdir -p "${'$'}STAGE"
                |  if ! dpkg-deb -x "${'$'}DEB_FILE" "${'$'}STAGE"; then
                |    echo "FREE-CODE: failed to extract ${'$'}DEB_FILE" >&2
                |    rm -rf "${'$'}STAGE"
                |    return 1
                |  fi
                |  PKG_NAME="${'$'}(dpkg-deb -f "${'$'}DEB_FILE" Package 2>/dev/null || basename "${'$'}DEB_FILE" .deb)"
                |  case "${'$'}PKG_NAME" in
                |    dpkg|apt)
                |      echo "FREE-CODE: guarding core package ${'$'}PKG_NAME to preserve sandbox patches." >&2
                |      rm -rf "${'$'}STAGE"
                |      return 0
                |      ;;
                |  esac
                |  if [ -d "${'$'}STAGE/data/data/com.termux/files/usr" ]; then
                |    ROOT="${'$'}STAGE/data/data/com.termux/files/usr"
                |  else
                |    ROOT="${'$'}STAGE"
                |  fi
                |  # Record installed file list for clean removal
                |  (cd "${'$'}ROOT" && find . -mindepth 1 | sed 's|^\./|/|') > "$p/var/lib/dpkg/info/${'$'}PKG_NAME.list" 2>/dev/null || true
                |  # Rewrite absolute Termux symlinks & script prefixes inside stage before moving
                |  find "${'$'}ROOT" -type l 2>/dev/null | while IFS= read -r LNK; do
                |    TGT="${'$'}(readlink "${'$'}LNK" 2>/dev/null || true)"
                |    case "${'$'}TGT" in
                |      /data/data/com.termux/files/usr*)
                |        NEW_TGT="$p${'$'}{TGT#/data/data/com.termux/files/usr}"
                |        rm -f "${'$'}LNK"
                |        ln -s "${'$'}NEW_TGT" "${'$'}LNK" 2>/dev/null || true
                |        ;;
                |    esac
                |  done
                |  find "${'$'}ROOT/bin" "${'$'}ROOT/libexec" "${'$'}ROOT/lib/apt/methods" -type f 2>/dev/null | while IFS= read -r BIN; do
                |    chmod 0755 "${'$'}BIN" 2>/dev/null || true
                |  done
                |  # Rewrite text script paths & /usr/bin/env shebangs inside staged tree before copying into prefix
                |  for SUB in bin libexec share lib/pkgconfig; do
                |    [ -d "${'$'}ROOT/${'$'}SUB" ] || continue
                |    grep -rlI "/data/data/com.termux/files/usr" "${'$'}ROOT/${'$'}SUB" 2>/dev/null | while IFS= read -r TXT; do
                |      sed -i 's|/data/data/com.termux/files/usr|'"$p"'|g' "${'$'}TXT" 2>/dev/null || true
                |    done
                |  done
                |  for SUB in bin libexec; do
                |    [ -d "${'$'}ROOT/${'$'}SUB" ] || continue
                |    grep -rlI "^#!/usr/bin/env " "${'$'}ROOT/${'$'}SUB" 2>/dev/null | while IFS= read -r EBIN; do
                |      sed -i '1s|^#!/usr/bin/env node\([[:space:]]*${'$'}\)|#!'"$p"'/bin/node\1|; 1s|^#!/usr/bin/env |#!'"$p"'/bin/env |' "${'$'}EBIN" 2>/dev/null || true
                |    done
                |    grep -rlI "^#!/bin/" "${'$'}ROOT/${'$'}SUB" 2>/dev/null | while IFS= read -r BBIN; do
                |      sed -i '1s|^#!/bin/|#!'"$p"'/bin/|' "${'$'}BBIN" 2>/dev/null || true
                |    done
                |  done
                |  # Copy relocated tree into ${'$'}PREFIX
                |  cp -af "${'$'}ROOT"/. "$p/" 2>/dev/null || cp -a "${'$'}ROOT"/* "$p/"
                |  # Harden PHP in native-fast mode (OPcache/temp paths + child-process LD_LIBRARY_PATH)
                |  if [ -f "$p/bin/php" ] && [ ! -L "$p/bin/php" ]; then
                |    mkdir -p "$p/etc/php/conf.d" "$p/tmp" 2>/dev/null || true
                |    cat > "$p/etc/php/conf.d/99-freecode.ini" <<'FC_PHP_INI'
                |; FREE-CODE native-fast PHP sandbox overrides
                |sys_temp_dir = "$p/tmp"
                |opcache.lockfile_path = "$p/tmp"
                |session.save_path = "$p/tmp"
                |upload_tmp_dir = "$p/tmp"
                |FC_PHP_INI
                |    if ! head -c 2 "$p/bin/php" 2>/dev/null | grep -q '#!'; then
                |      mv -f "$p/bin/php" "$p/bin/php.fc-real"
                |      chmod 0755 "$p/bin/php.fc-real" 2>/dev/null || true
                |      cat > "$p/bin/php" <<'FC_PHP_WRAP'
                |#!$shBin
                |# FREE-CODE PHP native-fast wrapper
                |export PREFIX="$p"
                |export HOME="$h"
                |export TMPDIR="$p/tmp"
                |mkdir -p "$p/tmp" 2>/dev/null || true
                |export LD_LIBRARY_PATH="$p/lib"
                |export PHP_INI_SCAN_DIR="${'$'}{PHP_INI_SCAN_DIR:-$p/etc/php/conf.d}"
                |exec "$p/bin/php.fc-real" "${'$'}@"
                |FC_PHP_WRAP
                |      chmod 0755 "$p/bin/php" 2>/dev/null || true
                |    fi
                |  fi
                |  # Copy control metadata (md5sums) so dpkg audit stays clean
                |  STAGE_CTRL="$p/tmp/stage-ctrl"
                |  rm -rf "${'$'}STAGE_CTRL" && mkdir -p "${'$'}STAGE_CTRL"
                |  if dpkg-deb -e "${'$'}DEB_FILE" "${'$'}STAGE_CTRL" 2>/dev/null && [ -f "${'$'}STAGE_CTRL/md5sums" ] && [ -n "${'$'}PKG_NAME" ]; then
                |    cp -f "${'$'}STAGE_CTRL/md5sums" "$p/var/lib/dpkg/info/${'$'}PKG_NAME.md5sums" 2>/dev/null || true
                |  fi
                |  rm -rf "${'$'}STAGE_CTRL"
                |  # Replace control stanza cleanly in dpkg status DB (literal match, safe on upgrade)
                |  CTRL="${'$'}(dpkg-deb -f "${'$'}DEB_FILE" 2>/dev/null || true)"
                |  if [ -n "${'$'}CTRL" ] && [ -n "${'$'}PKG_NAME" ]; then
                |    awk -v drop="${'$'}PKG_NAME" 'BEGIN{RS="";ORS="\n\n"} index(${'$'}0, "Package: " drop "\n") != 1' "$p/var/lib/dpkg/status" > "$p/tmp/status.new" 2>/dev/null && mv "$p/tmp/status.new" "$p/var/lib/dpkg/status" || true
                |    printf '%s\nStatus: install ok installed\n\n' "${'$'}CTRL" >> "$p/var/lib/dpkg/status"
                |  fi
                |  rm -rf "${'$'}STAGE"
                |}
                |
                |case "${'$'}CMD" in
                |  update)
                |    exec apt-get update "${'$'}@"
                |    ;;
                |  search)
                |    exec apt-cache search "${'$'}@"
                |    ;;
                |  list-installed|list)
                |    awk '/^Package: /{pkg=${'$'}2} /^Status: install ok installed/{if(pkg) print pkg; pkg=""}' "$p/var/lib/dpkg/status" | sort -u
                |    ;;
                |  install|add|reinstall)
                |    PKGS=""
                |    for A in "${'$'}@"; do
                |      case "${'$'}A" in
                |        -y|--yes|-q|--quiet) ;;
                |        *) PKGS="${'$'}PKGS ${'$'}A" ;;
                |      esac
                |    done
                |    if [ -z "${'$'}PKGS" ]; then
                |      echo "Usage: pkg install [-y] <package...>" >&2
                |      exit 1
                |    fi
                |    APT_ERR_LOG="$p/tmp/fc-apt-err.log"
                |    : > "${'$'}APT_ERR_LOG"
                |    URIS="${'$'}(apt-get install --print-uris -y ${'$'}PKGS 2>"${'$'}APT_ERR_LOG" | sed -n "s/^'\([^']*\)'.*/\1/p")"
                |    if [ -z "${'$'}URIS" ]; then
                |      if [ -s "${'$'}APT_ERR_LOG" ]; then
                |        cat "${'$'}APT_ERR_LOG" >&2
                |      fi
                |      echo "FREE-CODE: no packages resolved — try 'pkg update' first." >&2
                |      exit 1
                |    fi
                |    CACHE="$p/tmp/fc-pkg-cache"
                |    rm -rf "${'$'}CACHE" && mkdir -p "${'$'}CACHE"
                |    COUNT=0
                |    for U in ${'$'}URIS; do
                |      F="${'$'}CACHE/${'$'}(basename "${'$'}U")"
                |      echo "Fetching ${'$'}(basename "${'$'}U")..."
                |      if ! curl -fsSL --retry 2 "${'$'}U" -o "${'$'}F"; then
                |        echo "FREE-CODE: download failed for ${'$'}U" >&2
                |        exit 1
                |      fi
                |      relocate_deb "${'$'}F" || exit 1
                |      rm -f "${'$'}F"
                |      COUNT=$((COUNT + 1))
                |    done
                |    rm -rf "${'$'}CACHE"
                |    echo "FREE-CODE: installed/updated ${'$'}COUNT package archive(s)."
                |    ;;
                |  remove|uninstall)
                |    for P in "${'$'}@"; do
                |      LIST="$p/var/lib/dpkg/info/${'$'}P.list"
                |      if [ -f "${'$'}LIST" ]; then
                |        while IFS= read -r REL; do
                |          [ -n "${'$'}REL" ] || continue
                |          case "${'$'}REL" in
                |            /*) TARGET="$p${'$'}REL" ;;
                |            *) continue ;;
                |          esac
                |          if [ -f "${'$'}TARGET" ] || [ -L "${'$'}TARGET" ]; then
                |            rm -f "${'$'}TARGET"
                |          fi
                |        done < "${'$'}LIST"
                |        rm -f "${'$'}LIST"
                |      fi
                |      awk -v drop="${'$'}P" 'BEGIN{RS="";ORS="\n\n"} index(${'$'}0, "Package: " drop "\n") != 1' "$p/var/lib/dpkg/status" > "$p/tmp/status.new" 2>/dev/null && mv "$p/tmp/status.new" "$p/var/lib/dpkg/status" || true
                |      echo "FREE-CODE: removed ${'$'}P"
                |    done
                |    ;;
                |  upgrade|up)
                |    apt-get update && echo "Run 'pkg install <pkg>' to safely upgrade packages in sandbox."
                |    ;;
                |  *)
                |    echo "FREE-CODE package manager: pkg {update|install|remove|search|list-installed}"
                |    exit 1
                |    ;;
                |esac
                |""".trimMargin() + "\n"

            fcPkg.writeText(script, Charsets.UTF_8)
            pkgWrapper.writeText(script, Charsets.UTF_8)
            runCatching { Os.chmod(fcPkg.absolutePath, 493) }
            runCatching { Os.chmod(pkgWrapper.absolutePath, 493) }
            fcPkg.setExecutable(true, false)
            pkgWrapper.setExecutable(true, false)
            return fcPkg
        }

        fun getPackageManagerHealth(prefixDir: File, dataDir: File, arch: String): PackageManagerHealth {
            val aptConf = File(prefixDir, "etc/apt/apt.conf")
            val sourcesList = File(prefixDir, "etc/apt/sources.list")
            val statusDb = File(prefixDir, "var/lib/dpkg/status")
            val fcPkg = File(prefixDir, "bin/freecode-pkg")
            val pkgBin = File(prefixDir, "bin/pkg")
            val aptConfOk = aptConf.exists() && runCatching {
                val txt = aptConf.readText()
                txt.contains("Dir::Etc::sourcelist") &&
                    txt.contains("Dir::Bin::apt-key") &&
                    txt.contains("Acquire::https::CaInfo") &&
                    txt.contains("DPkg::Path")
            }.getOrDefault(false)
            val aptKeyFile = File(prefixDir, "bin/apt-key")
            val aptKeyOk = !aptKeyFile.exists() || !aptKeyFile.isFile || runCatching {
                !aptKeyFile.readText(Charsets.UTF_8).contains(TERMUX_PREFIX_STR)
            }.getOrDefault(false)
            val bashFile = File(prefixDir, "bin/bash")
            val bashPatched = !bashFile.exists() || !bashFile.isFile || !fileContainsBytes(
                bashFile,
                OLD_BASH_RC_STR.toByteArray(Charsets.UTF_8),
            )
            val sourcesText = runCatching { if (sourcesList.exists()) sourcesList.readText() else "" }.getOrDefault("")
            val trustedKeyring = sourcesText.contains("signed-by=")
            val gpgvReady = File(prefixDir, "bin/gpgv").exists() || File(prefixDir, "bin/gpgv2").exists()
            val sourcesListOk = sourcesText.contains("https://") &&
                !sourcesText.contains("/data/data/com.termux") &&
                ((trustedKeyring && aptKeyFile.exists() && aptKeyOk && gpgvReady) || sourcesText.contains("trusted=yes"))
            val statusDbOk = statusDb.exists()
            val pkgWrapperOk = fcPkg.exists() && pkgBin.exists() && runCatching {
                pkgBin.readText().contains("FREE-CODE relocating package manager")
            }.getOrDefault(false)

            val oldBytes = OLD_DPKG_CFG_STR.toByteArray(Charsets.UTF_8)
            val binDir = File(prefixDir, "bin")
            var dpkgTotal = 0
            var dpkgPatched = 0
            for (name in DPKG_BINARIES) {
                val f = File(binDir, name)
                if (!f.exists() || !f.isFile) continue
                dpkgTotal++
                if (!fileContainsBytes(f, oldBytes)) dpkgPatched++
            }
            val cfgDirOk = File(dataDir, "f/etc/dpkg/dpkg.cfg.d").exists()
            val ready = aptConfOk && aptKeyOk && bashPatched && sourcesListOk && statusDbOk && pkgWrapperOk && cfgDirOk && (dpkgTotal == 0 || dpkgPatched == dpkgTotal)
            val detail = if (ready) {
                "Ready ($arch · $dpkgPatched/$dpkgTotal dpkg · apt-key & bash isolated)"
            } else {
                "Needs repair (apt=${if (aptConfOk) "ok" else "fix"}, apt-key=${if (aptKeyOk) "ok" else "fix"}, bash=${if (bashPatched) "ok" else "fix"}, src=${if (sourcesListOk) "ok" else "fix"}, pkg=${if (pkgWrapperOk) "ok" else "fix"}, dpkg=$dpkgPatched/$dpkgTotal)"
            }
            return PackageManagerHealth(
                ready = ready,
                arch = arch,
                aptConfOk = aptConfOk,
                sourcesListOk = sourcesListOk,
                statusDbOk = statusDbOk,
                pkgWrapperOk = pkgWrapperOk,
                dpkgPatchedCount = dpkgPatched,
                dpkgTotalCount = dpkgTotal,
                trustedKeyring = trustedKeyring,
                detail = detail,
                aptKeyOk = aptKeyOk,
                bashPatched = bashPatched,
            )
        }

        fun ensurePackageManagerReady(
            prefixDir: File,
            homeDir: File,
            dataDir: File,
            arch: String = "aarch64",
        ): PackageManagerHealth {
            val requiredDirs = listOf(
                "var/lib/apt/lists/partial",
                "var/cache/apt/archives/partial",
                "var/lib/dpkg/updates",
                "var/lib/dpkg/info",
                "etc/dpkg/dpkg.cfg.d",
                "etc/apt/apt.conf.d",
                "etc/apt/preferences.d",
                "etc/apt/sources.list.d",
                "var/log/apt",
                "var/lock",
                "tmp/stage",
                "tmp/fc-exec-cache",
            )
            for (rel in requiredDirs) {
                File(prefixDir, rel).mkdirs()
            }
            File(dataDir, "f/etc/dpkg/dpkg.cfg.d").mkdirs()
            File(homeDir, ".composer").mkdirs()

            // Create empty dpkg status ONLY when absent (never wipe installed package records!)
            val statusDb = File(prefixDir, "var/lib/dpkg/status")
            if (!statusDb.exists()) {
                statusDb.writeText("")
            }

            // Rewrite dangling Termux symlinks in keyring, bin, libexec & patch apt-key BEFORE writing sources.list
            rewriteAptTrustedKeyringSymlinks(prefixDir)
            rewritePrefixSymlinksInDir(prefixDir, "bin")
            rewritePrefixSymlinksInDir(prefixDir, "libexec")
            patchAptKeyScript(prefixDir, homeDir)

            // Write exact apt.conf & ensure apt.conf-local exists
            val aptConf = File(prefixDir, "etc/apt/apt.conf")
            aptConf.writeText(buildAptConfigText(prefixDir, arch), Charsets.UTF_8)
            val aptConfLocal = File(prefixDir, "etc/apt/apt.conf-local")
            if (!aptConfLocal.exists()) aptConfLocal.writeText("")

            // Write or repair sources.list (also downgrade signed-by -> [trusted=yes] if apt-key/gpgv unavailable)
            val sourcesList = File(prefixDir, "etc/apt/sources.list")
            val (desiredSourcesLine, canUseSignedBy) = buildSourcesListLine(prefixDir)
            val shouldWriteSources = !sourcesList.exists() || runCatching {
                val txt = sourcesList.readText()
                txt.isBlank() ||
                    txt.contains("/data/data/com.termux") ||
                    (!txt.contains("signed-by=") && !txt.contains("trusted=yes")) ||
                    (txt.contains("signed-by=") && !canUseSignedBy)
            }.getOrDefault(true)
            if (shouldWriteSources) {
                sourcesList.writeText(desiredSourcesLine, Charsets.UTF_8)
            }

            // Ensure apt methods stay executable
            val methodsDir = File(prefixDir, "lib/apt/methods")
            methodsDir.listFiles()?.forEach { f ->
                if (f.isFile) {
                    runCatching { Os.chmod(f.absolutePath, 493) }
                    f.setExecutable(true, false)
                }
            }

            // Atomically binary-patch dpkg* cfg.d path & bash SYS_BASHRC/SYS_PROFILE (idempotent, ETXTBSY-safe)
            patchDpkgBinaries(prefixDir, dataDir)
            patchBashBinary(prefixDir, dataDir)

            // Provision relocating freecode-pkg, smart pkg wrapper, PHP native-fast compat & native CLI shims
            ensureFreecodePkgTools(prefixDir, homeDir, dataDir)
            ensurePhpSandboxCompat(prefixDir, homeDir)
            ensureSystemShims(prefixDir, homeDir)

            // Rewrite any remaining Termux refs inside $PREFIX/bin/pkg helper scripts (non-binary)
            val pkgOrig = File(prefixDir, "bin/pkg.termux-orig")
            if (pkgOrig.exists()) {
                rewritePrefixInTextScripts(pkgOrig, prefixDir, homeDir)
            }

            return getPackageManagerHealth(prefixDir, dataDir, arch)
        }

        fun resolveExternalStorageDocId(
            authority: String?,
            docId: String,
            extRoot: String,
            checkExists: (String) -> Boolean = { File(it).exists() }
        ): String? {
            if (authority == "com.android.externalstorage.documents") {
                val parts = docId.split(":", limit = 2)
                val vol = parts[0]
                val rel = parts.getOrElse(1) { "" }
                if (vol.equals("primary", ignoreCase = true)) {
                    return if (rel.isEmpty()) extRoot else "$extRoot/$rel"
                }
                if (vol.equals("home", ignoreCase = true)) {
                    val docsRoot = File(extRoot, "Documents").path
                    return if (rel.isEmpty()) docsRoot else "$docsRoot/$rel"
                }
                // Secondary removable SD card / USB volume (e.g., "1234-5678:Projects/app")
                if (vol.isNotBlank() && !vol.contains("/") && !vol.contains("..")) {
                    val candidate = if (rel.isEmpty()) "/storage/$vol" else "/storage/$vol/$rel"
                    if (checkExists(candidate)) return candidate
                }
            } else if (authority == "com.android.providers.downloads.documents") {
                if (docId.startsWith("raw:")) return docId.removePrefix("raw:")
                if (docId.startsWith("msf:")) {
                    val dlDir = "$extRoot/Download"
                    if (checkExists(dlDir)) return dlDir
                }
            }
            return null
        }

        fun ensureRuntimeEnvironmentGuide(
            prefixDir: File,
            homeDir: File,
            workspaceDir: File,
            storageGranted: Boolean = false,
            storageReadable: Boolean = false,
            storageWritable: Boolean = false,
            sdCardRoots: List<String> = emptyList(),
            runtimeMode: String = RUNTIME_MODE_NATIVE
        ): File {
            val cfgDir = File(homeDir, ".config/opencode").apply { mkdirs() }
            val envFile = File(cfgDir, "FREECODE_ENV.md")
            val available = listOf(
                "node" to File(prefixDir, "bin/node").exists(),
                "npm" to File(prefixDir, "bin/npm").exists(),
                "npx" to File(prefixDir, "bin/npx").exists(),
                "python3" to (File(prefixDir, "bin/python3").exists() || File(prefixDir, "bin/python").exists()),
                "git" to File(prefixDir, "bin/git").exists(),
                "curl" to File(prefixDir, "bin/curl").exists(),
                "rg" to File(prefixDir, "bin/rg").exists(),
                "proot" to File(prefixDir, "bin/proot").exists(),
                "clang" to File(prefixDir, "bin/clang").exists(),
                "make" to File(prefixDir, "bin/make").exists(),
            )
            val toolLines = available.joinToString("\n") { (name, ok) ->
                "- `$name`: ${if (ok) "installed" else "not installed"}"
            }
            val content = """
                |# FREE-CODE Android Runtime Environment
                |
                |You are running inside **FREE-CODE** (`dev.freecode.app`) on Android (non-rooted Linux sandbox).
                |When asked what app, harness, or environment you are running in, always answer **FREE-CODE** (never call yourself OpenCode).
                |
                |## Paths & Storage Access
                |- Prefix (`${'$'}PREFIX`): `${prefixDir.absolutePath}`
                |- Home (`${'$'}HOME`): `${homeDir.absolutePath}`
                |- Active root workspace: `${workspaceDir.absolutePath}`
                |- Shared device storage: `/storage/emulated/0` (also symlinked at `${homeDir.absolutePath}/storage`)
                |- Storage permission: `${if (storageGranted) "granted" else "not granted"}` (readable=`$storageReadable`, writable=`$storageWritable`)
                |${if (sdCardRoots.isNotEmpty()) "- Removable storage roots: ${sdCardRoots.joinToString(", ") { "`$it`" }}\n" else ""}- OS-restricted (non-root Android FUSE/SELinux): `/data/data/<other-app>`, Android 11+ `/storage/emulated/0/Android/data/<other-app>`, and `Android/obb/<other-app>`. Do not waste turns retrying `EACCES` there.
                |- Shell runtime mode: `$runtimeMode` (${if (runtimeMode == RUNTIME_MODE_VIRTUAL) "`proot` Virtual-Termux bind-mount — stock `/data/data/com.termux/files/usr` inside shell, zero conflict with real Termux; `opencode-server.mjs` runs native outside `proot`" else "native fast direct execution — switch to Virtual Termux in Settings if `apt`/`dpkg`/`php artisan serve` hits path or `RUNPATH` issues"})
                |- Shell wrapper: `${if (runtimeMode == RUNTIME_MODE_VIRTUAL) "${prefixDir.absolutePath}/bin/freecode-vterm" else "${prefixDir.absolutePath}/bin/freecode-shell"}` (avoid `bash -l`)
                |- Package manager: ${if (runtimeMode == RUNTIME_MODE_VIRTUAL) "stock `pkg` / `apt` / `dpkg` inside `proot` Virtual-Termux (`apt update`, `pkg install php composer git`, `php artisan serve` work unmodified with real GPG verification)." else "`pkg` / `freecode-pkg` (`update`, `install`, `remove`, `search`, `list-installed`) — safely relocates Termux `.deb` packages into `${'$'}PREFIX` with symlink/shebang rewrite & `dpkg` DB tracking."}
                |
                |## Currently Detected Tools
                |$toolLines
                |
                |## Android Quirks & Limits (Important)
                |- `/usr/bin/env` does **not** exist on Android root `/`. In `native-fast` mode use `${prefixDir.absolutePath}/bin/env <cmd>`, `node <script>`, or `python3 <script>`. (`virtual-termux` mode maps `/data/data/com.termux/files/usr` transparently.)
                |- Shared storage (`/storage/emulated/0`) is mounted **`noexec`** by the Android FUSE kernel. To execute scripts or binaries located there, run `fc-run-exec /storage/.../script [args...]` (stages into `${prefixDir.absolutePath}/tmp/fc-exec-cache` with `0755`).
                |- Do **not** assume Docker, systemd, or native X11/Wayland GUI apps work locally. Use remote servers or GitHub Actions CI for heavy builds (Gradle/APK/Docker).
                |- Never hardcode `/data/data/com.termux/...` paths — always use `${'$'}PREFIX` (`${prefixDir.absolutePath}`) and `${'$'}HOME` (`${homeDir.absolutePath}`).
                |
                |## Unified GitHub & Git Tools
                |- Frontend Sidebar (`GitHub` rail icon), AI tools, `git`, and `gh` CLI share **one** live-synced login vault (`github-auth.json`, mode `0600`) and loopback credential helper (`freecode-git-cred`). Never print or ask for raw GitHub tokens.
                |- Use the built-in `freecode-core` Git/GitHub tools instead of raw shell `curl` calls:
                |  - Read: `github_auth_status`, `git_status`, `git_diff`, `git_log`, `github_repos`, `github_pr_list`, `github_pr_get`, `github_issue_list`, `github_ci_runs`, `github_ci_logs`, `github_releases`
                |  - Write (gated in `Read Only` mode): `git_stage`, `git_commit`, `git_push`, `git_pull`, `git_branch`, `github_pr_create`, `github_pr_comment`, `github_issue_create`, `github_issue_comment`, `github_ci_rerun`, `github_release_create`
                |  - Destructive (always requires `confirm: true`): `git_discard`, `git_force_push`, `git_branch_delete`, `github_pr_merge`, `github_pr_close`
                |
                |## Cross-Session Memory
                |- Check `memory_list` before assuming past project facts; save durable decisions/fixes with `memory_write` / `memory_append`.
                |
                |## Token Discipline (Permanent)
                |- Always apply the pre-installed `token-optimizer` skill (`${homeDir.absolutePath}/.config/opencode/skills/token-optimizer/SKILL.md`) on every coding task: map/search before reading, read line ranges, patch instead of rewrite, run narrow tests first, and never sacrifice correctness, security, or completeness.
                |
                |## Rich Diagrams & Interactive UI
                |- Before writing ` ```mermaid ` or ` ```freecode-ui ` blocks, call `ui_guide({ topic: "mermaid" | "freecode-ui" })` for exact syntax & tags (kept on-demand to save tokens on coding turns).
                |""".trimMargin() + "\n"
            envFile.writeText(content)

            // Register FREECODE_ENV.md inside ~/.config/opencode/opencode.json `instructions` without disturbing user entries
            val cfgFile = File(cfgDir, "opencode.json")
            runCatching {
                val root = if (cfgFile.exists() && cfgFile.readText().isNotBlank()) {
                    org.json.JSONObject(cfgFile.readText())
                } else {
                    org.json.JSONObject()
                }
                val existing = root.optJSONArray("instructions") ?: org.json.JSONArray()
                val next = org.json.JSONArray()
                val target = envFile.absolutePath
                var found = false
                for (i in 0 until existing.length()) {
                    val item = existing.optString(i)
                    if (item.isNotBlank()) {
                        if (item == target) found = true
                        next.put(item)
                    }
                }
                if (!found) next.put(target)
                root.put("instructions", next)
                cfgFile.writeText(root.toString(2) + "\n")
            }
            return envFile
        }

        /**
         * Configures Termux binaries and OpenSSL inside FREE-CODE's own $PREFIX sandbox
         * so they never probe /data/data/com.termux/files/usr/etc/tls/openssl.cnf (which
         * raises EACCES / exit=13 when real com.termux is installed side-by-side).
         */
        fun applySandboxEnvironment(env: MutableMap<String, String>, prefixDir: File, homeDir: File) {
            env["PREFIX"] = prefixDir.absolutePath
            env["HOME"] = homeDir.absolutePath
            env["TMPDIR"] = File(prefixDir, "tmp").apply { mkdirs() }.absolutePath
            env["LD_LIBRARY_PATH"] = File(prefixDir, "lib").absolutePath
            env["PATH"] = "${File(prefixDir, "bin").absolutePath}:/system/bin:/system/xbin"
            val opensslCnf = File(prefixDir, "etc/tls/openssl.cnf")
            env["OPENSSL_CONF"] = if (opensslCnf.exists()) opensslCnf.absolutePath else "/dev/null"
            env["OPENSSL_MODULES"] = File(prefixDir, "lib/ossl-modules").absolutePath
            env["OPENSSL_ENGINES"] = File(prefixDir, "lib/engines-3").absolutePath
            val certPem = File(prefixDir, "etc/tls/cert.pem")
            if (certPem.exists()) {
                env["SSL_CERT_FILE"] = certPem.absolutePath
                env["NODE_EXTRA_CA_CERTS"] = certPem.absolutePath
                env["CURL_CA_BUNDLE"] = certPem.absolutePath
            }
            val certDir = File(prefixDir, "etc/tls/certs")
            if (certDir.exists()) {
                env["SSL_CERT_DIR"] = certDir.absolutePath
            }
            // Also pass sanitized npm/node globals config so global npm installs work cleanly inside $PREFIX
            env["npm_config_prefix"] = prefixDir.absolutePath
            env["npm_config_cache"] = File(homeDir, ".npm").apply { mkdirs() }.absolutePath
            // Package manager & child toolchain sandbox env (never set LD_PRELOAD=libtermux-exec.so)
            env.remove("LD_PRELOAD")
            val aptConf = File(prefixDir, "etc/apt/apt.conf")
            env["APT_CONFIG"] = aptConf.absolutePath
            env["DPKG_ADMINDIR"] = File(prefixDir, "var/lib/dpkg").absolutePath
            env["GIT_EXEC_PATH"] = File(prefixDir, "libexec/git-core").absolutePath
            env["GIT_TEMPLATE_DIR"] = File(prefixDir, "share/git-core/templates").absolutePath
            if (certPem.exists()) {
                env["GIT_SSL_CAINFO"] = certPem.absolutePath
            }
            env["GIT_CONFIG_NOSYSTEM"] = "1"
            env["COMPOSER_HOME"] = File(homeDir, ".composer").apply { mkdirs() }.absolutePath
            env["BROWSER"] = File(prefixDir, "bin/xdg-open").absolutePath
            val rcFile = File(prefixDir, "etc/freecode.bashrc")
            val fcShell = File(prefixDir, "bin/freecode-shell")
            val terminfoDir = File(prefixDir, "share/terminfo")
            env["TERMINFO"] = terminfoDir.absolutePath
            env["TERMINFO_DIRS"] = "${terminfoDir.absolutePath}:${File(prefixDir, "etc/terminfo").absolutePath}:/system/etc/terminfo"
            if (fcShell.exists()) {
                env["SHELL"] = fcShell.absolutePath
            }
            if (rcFile.exists()) {
                env["ENV"] = rcFile.absolutePath
                env["BASH_ENV"] = rcFile.absolutePath
            }
        }

        /**
         * Provisions an isolated FREE-CODE shell wrapper & bashrc so PTY / terminal sessions
         * never launch bash with `-l` (which hardcodes `/data/data/com.termux/files/usr/etc/profile`
         * and fails with EACCES under `dev.freecode.app`).
         */
        fun ensureFreecodeShell(prefixDir: File, homeDir: File): File {
            val etcDir = File(prefixDir, "etc").apply { mkdirs() }
            val binDir = File(prefixDir, "bin").apply { mkdirs() }
            val rcFile = File(etcDir, "freecode.bashrc")
            val fcShell = File(binDir, "freecode-shell")
            val promptFile = ensureFreecodePrompt(prefixDir)
            ensureFreecodeLs(prefixDir)
            val bashBin = File(binDir, "bash").let { if (it.exists()) it else File(binDir, "sh") }
            val opensslCnf = File(prefixDir, "etc/tls/openssl.cnf")
            val opensslConfValue = if (opensslCnf.exists()) opensslCnf.absolutePath else "/dev/null"

            rcFile.writeText(
                """
                |# FREE-CODE interactive shell profile
                |export PREFIX="${prefixDir.absolutePath}"
                |export HOME="${homeDir.absolutePath}"
                |export TMPDIR="${prefixDir.absolutePath}/tmp"
                |export LD_LIBRARY_PATH="${prefixDir.absolutePath}/lib"
                |export PATH="${prefixDir.absolutePath}/bin:/system/bin:/system/xbin"
                |export OPENSSL_CONF="$opensslConfValue"
                |export OPENSSL_MODULES="${prefixDir.absolutePath}/lib/ossl-modules"
                |export OPENSSL_ENGINES="${prefixDir.absolutePath}/lib/engines-3"
                |export TERMINFO="${prefixDir.absolutePath}/share/terminfo"
                |export TERMINFO_DIRS="${prefixDir.absolutePath}/share/terminfo:${prefixDir.absolutePath}/etc/terminfo:/system/etc/terminfo"
                |export APT_CONFIG="${prefixDir.absolutePath}/etc/apt/apt.conf"
                |export DPKG_ADMINDIR="${prefixDir.absolutePath}/var/lib/dpkg"
                |export SSL_CERT_FILE="${prefixDir.absolutePath}/etc/tls/cert.pem"
                |export CURL_CA_BUNDLE="${prefixDir.absolutePath}/etc/tls/cert.pem"
                |export NODE_EXTRA_CA_CERTS="${prefixDir.absolutePath}/etc/tls/cert.pem"
                |export GIT_EXEC_PATH="${prefixDir.absolutePath}/libexec/git-core"
                |export GIT_TEMPLATE_DIR="${prefixDir.absolutePath}/share/git-core/templates"
                |export GIT_SSL_CAINFO="${prefixDir.absolutePath}/etc/tls/cert.pem"
                |export GIT_CONFIG_NOSYSTEM=1
                |export COMPOSER_HOME="${homeDir.absolutePath}/.composer"
                |export BROWSER="${prefixDir.absolutePath}/bin/xdg-open"
                |unset LD_PRELOAD
                |export TERM="${'$'}{TERM:-xterm-256color}"
                |case "${'$'}-" in
                |  *i*) stty onlcr 2>/dev/null || true ;;
                |esac
                |export PS1='freecode:\w \$ '
                |if [ -f "${promptFile.absolutePath}" ]; then
                |  . "${promptFile.absolutePath}"
                |fi
                |if [ -f "${homeDir.absolutePath}/.freecode_bashrc" ]; then
                |  . "${homeDir.absolutePath}/.freecode_bashrc"
                |fi
                |if [ -n "${'$'}PS1" ] && [ -z "${'$'}FREECODE_BANNER_SHOWN" ]; then
                |  export FREECODE_BANNER_SHOWN=1
                |  printf '\033[38;5;244mFREE-CODE · %s\033[0m\n' "${'$'}PWD"
                |fi
                """.trimMargin() + "\n"
            )

            fcShell.writeText(
                """
                |#!${File(binDir, "sh").absolutePath}
                |# Strip -l / --login so bash never probes /data/data/com.termux/files/usr/etc/profile
                |HAS_C=0
                |COUNT=$#
                |i=0
                |while [ "${'$'}i" -lt "${'$'}COUNT" ]; do
                |  arg="$1"
                |  shift
                |  i=$((i + 1))
                |  case "${'$'}arg" in
                |    -l|--login|-i|--interactive) ;;
                |    -c) HAS_C=1; set -- "$@" "${'$'}arg" ;;
                |    *) set -- "$@" "${'$'}arg" ;;
                |  esac
                |done
                |export PREFIX="${prefixDir.absolutePath}"
                |export HOME="${homeDir.absolutePath}"
                |export TMPDIR="${prefixDir.absolutePath}/tmp"
                |mkdir -p "${prefixDir.absolutePath}/tmp" 2>/dev/null || true
                |export TERM="${'$'}{TERM:-xterm-256color}"
                |export TERMINFO="${prefixDir.absolutePath}/share/terminfo"
                |export TERMINFO_DIRS="${prefixDir.absolutePath}/share/terminfo:${prefixDir.absolutePath}/etc/terminfo:/system/etc/terminfo"
                |export APT_CONFIG="${prefixDir.absolutePath}/etc/apt/apt.conf"
                |export DPKG_ADMINDIR="${prefixDir.absolutePath}/var/lib/dpkg"
                |export LD_LIBRARY_PATH="${prefixDir.absolutePath}/lib"
                |export SSL_CERT_FILE="${prefixDir.absolutePath}/etc/tls/cert.pem"
                |export CURL_CA_BUNDLE="${prefixDir.absolutePath}/etc/tls/cert.pem"
                |export NODE_EXTRA_CA_CERTS="${prefixDir.absolutePath}/etc/tls/cert.pem"
                |export GIT_EXEC_PATH="${prefixDir.absolutePath}/libexec/git-core"
                |export GIT_TEMPLATE_DIR="${prefixDir.absolutePath}/share/git-core/templates"
                |export GIT_SSL_CAINFO="${prefixDir.absolutePath}/etc/tls/cert.pem"
                |export GIT_CONFIG_NOSYSTEM=1
                |export COMPOSER_HOME="${homeDir.absolutePath}/.composer"
                |export BROWSER="${prefixDir.absolutePath}/bin/xdg-open"
                |unset LD_PRELOAD
                |export ENV="${rcFile.absolutePath}"
                |export BASH_ENV="${rcFile.absolutePath}"
                |if [ "${bashBin.name}" = "bash" ]; then
                |  if [ "${'$'}HAS_C" -eq 1 ]; then
                |    exec "${bashBin.absolutePath}" --noprofile --norc "$@"
                |  fi
                |  exec "${bashBin.absolutePath}" --noprofile --rcfile "${rcFile.absolutePath}" -i "$@"
                |fi
                |exec "${bashBin.absolutePath}" "$@"
                """.trimMargin() + "\n"
            )
            runCatching { Os.chmod(fcShell.absolutePath, 493) } // 0755
            return fcShell
        }

        const val TERMUX_VIRTUAL_PREFIX = "/data/data/com.termux/files/usr"
        const val TERMUX_VIRTUAL_HOME = "/data/data/com.termux/files/home"
        const val RUNTIME_MODE_VIRTUAL = "virtual-termux"
        const val RUNTIME_MODE_NATIVE = "native-fast"

        private val DPKG_BIN_NAMES = listOf(
            "dpkg",
            "dpkg-deb",
            "dpkg-query",
            "dpkg-divert",
            "dpkg-split",
            "dpkg-trigger"
        )

        /**
         * Restores stock Termux `dpkg*` binaries from `.bak` backups created by `next6.md`
         * so stock `dpkg`/`apt` runs unmodified inside the `proot` Virtual-Termux namespace.
         */
        fun restoreStockDpkgIfBackedUp(prefixDir: File): Int {
            val binDir = File(prefixDir, "bin")
            if (!binDir.exists()) return 0
            var restored = 0
            for (name in DPKG_BIN_NAMES) {
                val bak = File(binDir, "$name.bak")
                val target = File(binDir, name)
                if (!bak.exists() || bak.length() <= 0L) continue
                runCatching {
                    val tmp = File(binDir, "$name.restore-tmp")
                    bak.copyTo(tmp, overwrite = true)
                    tmp.setExecutable(true, false)
                    runCatching { Os.chmod(tmp.absolutePath, 493) } // 0755
                    if (tmp.renameTo(target) || runCatching { tmp.copyTo(target, overwrite = true); tmp.delete(); true }.getOrDefault(false)) {
                        runCatching { Os.chmod(target.absolutePath, 493) }
                        restored++
                    }
                }
            }
            return restored
        }

        /**
         * Rewrites absolute symlinks under `<prefix>/<relDir>` that still point to
         * `/data/data/com.termux/files/usr/...` so binaries (`bzcmp`, `bzless`, `zipinfo`)
         * and apt keyring links (`trusted.gpg.d` `.gpg` files) resolve inside `dev.freecode.app`.
         */
        fun rewritePrefixSymlinksInDir(prefixDir: File, relDir: String): Int {
            val targetDir = File(prefixDir, relDir)
            if (!targetDir.isDirectory) return 0
            val p = prefixDir.absolutePath.trimEnd('/')
            var rewritten = 0
            targetDir.listFiles()?.forEach { entry ->
                val target = runCatching { Os.readlink(entry.absolutePath) }.getOrNull() ?: return@forEach
                if (target.startsWith(TERMUX_PREFIX_STR)) {
                    val newTarget = p + target.removePrefix(TERMUX_PREFIX_STR)
                    runCatching {
                        entry.delete()
                        Os.symlink(newTarget, entry.absolutePath)
                        rewritten++
                    }
                }
            }
            return rewritten
        }

        /**
         * Rewrites absolute symlinks in `etc/apt/trusted.gpg.d/` that still point to
         * `/data/data/com.termux/files/usr/...` so `apt` can verify repo signatures inside
         * `dev.freecode.app` without `NO_PUBKEY` errors.
         */
        fun rewriteAptTrustedKeyringSymlinks(prefixDir: File): Int {
            return rewritePrefixSymlinksInDir(prefixDir, "etc/apt/trusted.gpg.d")
        }

        private fun isElfBinaryFile(file: File): Boolean {
            if (!file.exists() || !file.isFile) return false
            val magic = ByteArray(4)
            return runCatching {
                file.inputStream().use { inp ->
                    inp.read(magic) == 4 &&
                        magic[0] == 0x7f.toByte() &&
                        magic[1] == 'E'.code.toByte() &&
                        magic[2] == 'L'.code.toByte() &&
                        magic[3] == 'F'.code.toByte()
                }
            }.getOrDefault(false)
        }

        /**
         * Configures PHP for `native-fast` mode: points temp/opcache/session paths into
         * `$PREFIX/tmp` via `etc/php/conf.d/99-freecode.ini` and wraps an ELF `bin/php`
         * so child processes (e.g. Laravel `php artisan serve` via Symfony Process) keep
         * `LD_LIBRARY_PATH`, `TMPDIR`, and `PHP_INI_SCAN_DIR`.
         */
        fun ensurePhpSandboxCompat(prefixDir: File, homeDir: File): Boolean {
            val binDir = File(prefixDir, "bin")
            val phpBin = File(binDir, "php")
            val phpEtcDir = File(prefixDir, "etc/php")
            if (!phpBin.exists() && !phpEtcDir.exists()) return false

            val p = prefixDir.absolutePath
            val h = homeDir.absolutePath
            val tmpDir = File(prefixDir, "tmp").apply { mkdirs() }
            val confDir = File(prefixDir, "etc/php/conf.d").apply { mkdirs() }
            val iniFile = File(confDir, "99-freecode.ini")
            iniFile.writeText(
                """
                |; FREE-CODE native-fast PHP sandbox overrides
                |sys_temp_dir = "${tmpDir.absolutePath}"
                |opcache.lockfile_path = "${tmpDir.absolutePath}"
                |session.save_path = "${tmpDir.absolutePath}"
                |upload_tmp_dir = "${tmpDir.absolutePath}"
                """.trimMargin() + "\n",
                Charsets.UTF_8
            )

            if (phpBin.exists() && !phpBin.isDirectory && isElfBinaryFile(phpBin)) {
                val realPhp = File(binDir, "php.fc-real")
                val shBin = File(binDir, "sh").let { if (it.exists()) it.absolutePath else "/system/bin/sh" }
                if (realPhp.exists()) realPhp.delete()
                if (!phpBin.renameTo(realPhp)) {
                    runCatching {
                        phpBin.copyTo(realPhp, overwrite = true)
                        phpBin.delete()
                    }.onFailure { return false }
                }
                runCatching { realPhp.setExecutable(true, false) }
                runCatching { Os.chmod(realPhp.absolutePath, 493) }
                phpBin.writeText(
                    """
                    |#!$shBin
                    |# FREE-CODE PHP native-fast wrapper
                    |export PREFIX="$p"
                    |export HOME="$h"
                    |export TMPDIR="${tmpDir.absolutePath}"
                    |mkdir -p "${tmpDir.absolutePath}" 2>/dev/null || true
                    |export LD_LIBRARY_PATH="$p/lib"
                    |export PHP_INI_SCAN_DIR="${'$'}{PHP_INI_SCAN_DIR:-${confDir.absolutePath}}"
                    |exec "${realPhp.absolutePath}" "$@"
                    """.trimMargin() + "\n",
                    Charsets.UTF_8
                )
                runCatching { phpBin.setExecutable(true, false) }
                runCatching { Os.chmod(phpBin.absolutePath, 493) }
            }
            return true
        }

        /**
         * Restores stock ELF `bin/php` when switching back to `proot` Virtual-Termux mode.
         */
        fun restoreStockPhpIfWrapped(prefixDir: File): Boolean {
            val binDir = File(prefixDir, "bin")
            val phpBin = File(binDir, "php")
            val realPhp = File(binDir, "php.fc-real")
            if (!realPhp.exists() || !realPhp.isFile) return false
            val isWrapper = phpBin.exists() && runCatching {
                phpBin.readText(Charsets.UTF_8).contains("# FREE-CODE PHP native-fast wrapper")
            }.getOrDefault(false)
            if (!isWrapper && phpBin.exists()) return false
            return runCatching {
                if (phpBin.exists()) phpBin.delete()
                if (!realPhp.renameTo(phpBin)) {
                    realPhp.copyTo(phpBin, overwrite = true)
                    realPhp.delete()
                }
                phpBin.setExecutable(true, false)
                runCatching { Os.chmod(phpBin.absolutePath, 493) }
                true
            }.getOrDefault(false)
        }

        // Excludes SELinux-restricted Android 12+ paths (/linkerconfig, /data/misc/apexdata)
        // that trigger `proot warning: can't sanitize binding ...: Permission denied`.
        private val PROOT_SYSTEM_BINDS = listOf(
            "/dev",
            "/proc",
            "/sys",
            "/system",
            "/vendor",
            "/apex",
            "/odm",
            "/product",
            "/system_ext",
            "/property_contexts",
            "/storage/emulated/0",
            "/sdcard"
        )

        private fun isProotBindAccessible(path: String): Boolean {
            return try {
                val f = File(path)
                f.exists() && f.canRead()
            } catch (_: Throwable) {
                false
            }
        }

        /**
         * Ensures Termux `proot` unbundled loader binaries (`loader`, `loader32`) remain
         * executable (`0755`) inside FREE-CODE's private prefix so `PROOT_LOADER` works
         * without touching `/data/data/com.termux`.
         */
        fun ensureProotLoaderExecutable(prefixDir: File) {
            val loaderDir = File(prefixDir, "libexec/proot")
            for (name in listOf("loader", "loader32")) {
                val loaderFile = File(loaderDir, name)
                if (loaderFile.exists() && loaderFile.isFile) {
                    runCatching { loaderFile.setExecutable(true, false) }
                    runCatching { Os.chmod(loaderFile.absolutePath, 493) } // 0755
                }
            }
        }

        /**
         * Shared shell snippet exporting `PROOT_TMP_DIR`, `PROOT_LOADER`, `PROOT_LOADER_32`,
         * optional `PROOT_NO_SECCOMP`, and `LD_LIBRARY_PATH` while unsetting `LD_PRELOAD`.
         */
        fun buildProotEnvShellSnippet(
            realPrefixExpr: String,
            tmpDirPath: String
        ): String {
            return listOf(
                "mkdir -p \"$tmpDirPath\" 2>/dev/null || true",
                "export PROOT_TMP_DIR=\"$tmpDirPath\"",
                "export LD_LIBRARY_PATH=\"$realPrefixExpr/lib\"",
                "if [ -x \"$realPrefixExpr/libexec/proot/loader\" ]; then",
                "  export PROOT_LOADER=\"$realPrefixExpr/libexec/proot/loader\"",
                "fi",
                "if [ -x \"$realPrefixExpr/libexec/proot/loader32\" ]; then",
                "  export PROOT_LOADER_32=\"$realPrefixExpr/libexec/proot/loader32\"",
                "fi",
                "if [ \"\${FREECODE_PROOT_NO_SECCOMP:-0}\" = \"1\" ]; then",
                "  export PROOT_NO_SECCOMP=1",
                "fi",
                "unset LD_PRELOAD"
            ).joinToString("\n")
        }

        /**
         * Formats `proot -b` argument pairs into shell-quoted continuation lines.
         */
        fun formatProotBindBlock(bindArgs: List<String>): String {
            return bindArgs.chunked(2).joinToString(" \\\n") { pair ->
                val spec = pair[1].replace("'", "'\\''")
                "  -b '$spec'"
            }
        }

        /**
         * Pure path mapper from FREE-CODE host paths to the virtual Termux namespace inside `proot`.
         * Leaves shared storage paths (e.g. `/storage/emulated/0/...`) unchanged.
         */
        fun mapHostToVirtualPath(path: String, realPrefix: String, realHome: String): String {
            val cleanPrefix = realPrefix.trimEnd('/')
            val cleanHome = realHome.trimEnd('/')
            val cleanPath = path.trim()
            if (cleanPath.isEmpty()) return TERMUX_VIRTUAL_HOME
            if (cleanPrefix.isNotEmpty() && (cleanPath == cleanPrefix || cleanPath.startsWith("$cleanPrefix/"))) {
                return TERMUX_VIRTUAL_PREFIX + cleanPath.removePrefix(cleanPrefix)
            }
            if (cleanHome.isNotEmpty() && (cleanPath == cleanHome || cleanPath.startsWith("$cleanHome/"))) {
                return TERMUX_VIRTUAL_HOME + cleanPath.removePrefix(cleanHome)
            }
            return cleanPath
        }

        /**
         * Builds existence- and readability-checked `proot -b` bind-mount arguments mapping
         * FREE-CODE's private prefix & home to `/data/data/com.termux/files/{usr,home}` solely
         * inside the `proot` ptrace namespace — zero conflict with any real Termux app.
         */
        fun buildProotBindArgs(
            realPrefix: String,
            realHome: String,
            sdCards: List<String> = emptyList(),
            pathExists: (String) -> Boolean = { isProotBindAccessible(it) }
        ): List<String> {
            val args = mutableListOf<String>()
            val seen = mutableSetOf<String>()
            fun addBind(src: String, dst: String) {
                val cleanSrc = src.trimEnd('/').ifEmpty { src }
                val cleanDst = dst.trimEnd('/').ifEmpty { dst }
                val key = "$cleanSrc:$cleanDst"
                if (seen.add(key)) {
                    args.add("-b")
                    args.add(key)
                }
            }
            addBind(realPrefix, TERMUX_VIRTUAL_PREFIX)
            addBind(realHome, TERMUX_VIRTUAL_HOME)
            for (sysPath in PROOT_SYSTEM_BINDS) {
                if (pathExists(sysPath)) {
                    addBind(sysPath, sysPath)
                }
            }
            for (sd in sdCards) {
                val trimmed = sd.trim()
                if (trimmed.isNotEmpty() && pathExists(trimmed)) {
                    addBind(trimmed, trimmed)
                }
            }
            return args
        }

        /**
         * Generates `$PREFIX/etc/freecode-prompt.sh` (next12.md Phase 1) — Screenshot-3 pure bash
         * prompt shared by both `native-fast` (`freecode.bashrc`) and `virtual-termux`
         * (`freecode-vterm.bashrc`). Features smart path truncation, fast Git branch/`!`/`?`
         * indicator, flush-right `✓`/`✗` exit status, strict `\[ ... \]` escaping, live config
         * reading from `~/.config/opencode/terminal-style.json`, and ASCII/`NO_COLOR` fallbacks.
         */
        fun ensureFreecodePrompt(prefixDir: File): File {
            val etcDir = File(prefixDir, "etc").apply { mkdirs() }
            val promptFile = File(etcDir, "freecode-prompt.sh")
            val script = """
                |# FREE-CODE shared Screenshot-3 bash prompt (next12.md Phase 1)
                |# Pure bash, interactive-only, zero zsh/oh-my-zsh/p10k overhead.
                |case "${'$'}-" in
                |  *i*) ;;
                |  *) return 0 2>/dev/null || exit 0 ;;
                |esac
                |
                |_fc_read_terminal_style() {
                |  _FC_STYLE="${'$'}{FREECODE_PROMPT_STYLE:-powerline}"
                |  _FC_ICONS="${'$'}{FREECODE_NERD_ICONS:-1}"
                |  _FC_LS_CLEAN="${'$'}{FREECODE_LS_CLEAN:-1}"
                |  local cfg="${'$'}{OPENCODE_CONFIG_DIR:-${'$'}{XDG_CONFIG_HOME:-${'$'}HOME/.config}/opencode}/terminal-style.json"
                |  if [ -r "${'$'}cfg" ]; then
                |    local json=""
                |    json="$(< "${'$'}cfg")"
                |    if [[ "${'$'}json" =~ \"promptStyle\"[[:space:]]*:[[:space:]]*\"classic\" ]]; then _FC_STYLE="classic"; fi
                |    if [[ "${'$'}json" =~ \"promptStyle\"[[:space:]]*:[[:space:]]*\"powerline\" ]]; then _FC_STYLE="powerline"; fi
                |    if [[ "${'$'}json" =~ \"nerdFontIcons\"[[:space:]]*:[[:space:]]*false ]]; then _FC_ICONS="0"; fi
                |    if [[ "${'$'}json" =~ \"nerdFontIcons\"[[:space:]]*:[[:space:]]*true ]]; then _FC_ICONS="1"; fi
                |    if [[ "${'$'}json" =~ \"cleanLs\"[[:space:]]*:[[:space:]]*false ]]; then _FC_LS_CLEAN="0"; fi
                |    if [[ "${'$'}json" =~ \"cleanLs\"[[:space:]]*:[[:space:]]*true ]]; then _FC_LS_CLEAN="1"; fi
                |  fi
                |}
                |
                |_fc_short_path() {
                |  local p="${'$'}1"
                |  local max_len="${'$'}2"
                |  # Strip trailing slashes (except root "/")
                |  while [ "${'$'}{#p}" -gt 1 ] && [ "${'$'}{p: -1}" = "/" ]; do
                |    p="${'$'}{p%/}"
                |  done
                |  if [ -n "${'$'}HOME" ] && [ "${'$'}p" = "${'$'}HOME" ]; then
                |    _FC_PATH_OUT="~"
                |    return 0
                |  fi
                |  if [ -n "$TERMUX_VIRTUAL_HOME" ] && [ "${'$'}p" = "$TERMUX_VIRTUAL_HOME" ]; then
                |    _FC_PATH_OUT="~"
                |    return 0
                |  fi
                |  if [ "${'$'}p" = "/" ] || [ -z "${'$'}p" ]; then
                |    _FC_PATH_OUT="/"
                |    return 0
                |  fi
                |  # Show current folder name only (never the full directory path)
                |  p="${'$'}{p##*/}"
                |  if [ -z "${'$'}p" ]; then p="/"; fi
                |  if [ -n "${'$'}max_len" ] && [ "${'$'}{#p}" -gt "${'$'}max_len" ]; then
                |    local keep=$((max_len - 2))
                |    if [ "${'$'}keep" -lt 8 ]; then keep=8; fi
                |    p="..${'$'}{p: -${'$'}keep}"
                |  fi
                |  _FC_PATH_OUT="${'$'}p"
                |}
                |
                |_fc_git_info() {
                |  _FC_GIT_BRANCH=""
                |  _FC_GIT_DIRTY=0
                |  _FC_GIT_UNTRACKED=0
                |  command -v git >/dev/null 2>&1 || return 0
                |  local status_out=""
                |  status_out="$(command git --no-optional-locks status --porcelain -b 2>/dev/null)" || return 0
                |  [ -n "${'$'}status_out" ] || return 0
                |  local line=""
                |  local first=1
                |  while IFS= read -r line; do
                |    if [ "${'$'}first" -eq 1 ]; then
                |      first=0
                |      case "${'$'}line" in
                |        '## No commits yet on '*)
                |          _FC_GIT_BRANCH="${'$'}{line#'## No commits yet on '}"
                |          _FC_GIT_BRANCH="${'$'}{_FC_GIT_BRANCH%%...*}"
                |          ;;
                |        '## HEAD (no branch)'*)
                |          _FC_GIT_BRANCH="HEAD"
                |          ;;
                |        '## '*)
                |          _FC_GIT_BRANCH="${'$'}{line#'## '}"
                |          _FC_GIT_BRANCH="${'$'}{_FC_GIT_BRANCH%%...*}"
                |          _FC_GIT_BRANCH="${'$'}{_FC_GIT_BRANCH%% *}"
                |          ;;
                |      esac
                |    elif [[ "${'$'}line" == '?? '* ]]; then
                |      _FC_GIT_UNTRACKED=1
                |    elif [ -n "${'$'}line" ]; then
                |      _FC_GIT_DIRTY=1
                |    fi
                |  done <<< "${'$'}status_out"
                |}
                |
                |_fc_build_prompt() {
                |  local _fc_rc=${'$'}?
                |  _fc_read_terminal_style
                |
                |  if [ "${'$'}_FC_STYLE" = "classic" ]; then
                |    PS1='freecode:\W \$ '
                |    return 0
                |  fi
                |
                |  local cols="${'$'}{COLUMNS:-60}"
                |  case "${'$'}cols" in
                |    ''|*[!0-9]*) cols=60 ;;
                |  esac
                |  if [ "${'$'}cols" -lt 32 ]; then cols=32; fi
                |
                |  local max_path=$((cols - 16))
                |  if [ "${'$'}max_path" -lt 16 ]; then max_path=16; fi
                |  if [ "${'$'}max_path" -gt 48 ]; then max_path=48; fi
                |  _fc_short_path "${'$'}PWD" "${'$'}max_path"
                |  local short_p="${'$'}_FC_PATH_OUT"
                |  _fc_git_info
                |
                |  local use_color=1
                |  if [ -n "${'$'}{NO_COLOR:-}" ]; then use_color=0; fi
                |
                |  local g_folder="" g_git="" g_cap_r="" g_cap_l="" g_ok="✓" g_err="✗"
                |  local g_tl="┌─" g_ml="├─" g_bl="└─" g_arr=">"
                |  local icon_w=0 cap_w=0
                |  if [ "${'$'}_FC_ICONS" = "1" ]; then
                |    printf -v g_folder '\uf07b '
                |    printf -v g_git '\ue0a0 '
                |    printf -v g_cap_r '\ue0b0'
                |    printf -v g_cap_l '\ue0b2'
                |    icon_w=2
                |    cap_w=1
                |  fi
                |
                |  local status_glyph="${'$'}g_ok"
                |  if [ "${'$'}_fc_rc" -ne 0 ]; then
                |    status_glyph="${'$'}g_err"
                |  fi
                |
                |  # Compute exact visual widths (immune to LC_ALL=C UTF-8 byte counting)
                |  local left_vis=$((2 + icon_w + 1 + ${'$'}{#short_p} + 1 + cap_w))
                |  local right_vis=$((cap_w + 3))
                |  if [ "${'$'}use_color" -eq 0 ]; then
                |    cap_w=0
                |    left_vis=$((3 + icon_w + ${'$'}{#short_p}))
                |    right_vis=3
                |  fi
                |  local pad=$((cols - left_vis - right_vis))
                |  if [ "${'$'}pad" -lt 1 ]; then pad=1; fi
                |  local spaces=""
                |  printf -v spaces '%*s' "${'$'}pad" ''
                |
                |  if [ "${'$'}use_color" -eq 0 ]; then
                |    local _git_line=""
                |    if [ -n "${'$'}_FC_GIT_BRANCH" ]; then
                |      local _gf=""
                |      [ "${'$'}_FC_GIT_DIRTY" -eq 1 ] && _gf="${'$'}_gf !"
                |      [ "${'$'}_FC_GIT_UNTRACKED" -eq 1 ] && _gf="${'$'}_gf ?"
                |      _git_line="${'$'}g_ml ${'$'}g_git${'$'}_FC_GIT_BRANCH${'$'}_gf\n"
                |    fi
                |    PS1="${'$'}g_tl ${'$'}g_folder${'$'}short_p${'$'}spaces[${'$'}status_glyph]\n${'$'}_git_line${'$'}g_bl${'$'}g_arr "
                |    return 0
                |  fi
                |
                |  local rst='\[\033[0m\]'
                |  local c_line='\[\033[38;5;242m\]'
                |  local c_bg='\[\033[48;5;236m\]'
                |  local c_cap='\[\033[38;5;236m\]'
                |  local c_path='\[\033[38;5;75m\]'
                |  local c_git='\[\033[38;5;78m\]'
                |  local c_branch='\[\033[38;5;220m\]'
                |  local c_status='\[\033[38;5;78m\]'
                |  local c_arr='\[\033[1;38;5;78m\]'
                |  if [ "${'$'}_fc_rc" -ne 0 ]; then
                |    c_status='\[\033[38;5;203m\]'
                |    c_arr='\[\033[1;38;5;203m\]'
                |  fi
                |
                |  local line1="${'$'}c_line${'$'}g_tl${'$'}rst${'$'}c_bg${'$'}c_path ${'$'}g_folder${'$'}short_p ${'$'}rst"
                |  if [ "${'$'}_FC_ICONS" = "1" ]; then
                |    line1="${'$'}line1${'$'}c_cap${'$'}g_cap_r${'$'}rst"
                |  fi
                |  line1="${'$'}line1${'$'}spaces"
                |  if [ "${'$'}_FC_ICONS" = "1" ]; then
                |    line1="${'$'}line1${'$'}c_cap${'$'}g_cap_l${'$'}rst"
                |  fi
                |  line1="${'$'}line1${'$'}c_bg${'$'}c_status ${'$'}status_glyph ${'$'}rst"
                |
                |  local line2=""
                |  if [ -n "${'$'}_FC_GIT_BRANCH" ]; then
                |    local _flags=""
                |    if [ "${'$'}_FC_GIT_DIRTY" -eq 1 ]; then _flags="${'$'}_flags !"; fi
                |    if [ "${'$'}_FC_GIT_UNTRACKED" -eq 1 ]; then _flags="${'$'}_flags ?"; fi
                |    line2="${'$'}c_line${'$'}g_ml${'$'}rst${'$'}c_bg ${'$'}c_git${'$'}g_git${'$'}c_branch${'$'}_FC_GIT_BRANCH${'$'}_flags ${'$'}rst"
                |    if [ "${'$'}_FC_ICONS" = "1" ]; then
                |      line2="${'$'}line2${'$'}c_cap${'$'}g_cap_r${'$'}rst"
                |    fi
                |    line2="${'$'}line2\n"
                |  fi
                |
                |  PS1="${'$'}line1\n${'$'}line2${'$'}c_line${'$'}g_bl${'$'}c_arr${'$'}g_arr${'$'}rst "
                |}
                |
                |PROMPT_COMMAND='_fc_build_prompt'
                |
                |# Interactive-only clean ls/la/ll bindings (next12.md Phase 2).
                |# Pipes, scripts, AI subshells, and `command ls` stay 100% raw.
                |ls() {
                |  if [ -t 1 ] && command -v freecode-ls >/dev/null 2>&1; then
                |    freecode-ls --grid "${'$'}@"
                |  else
                |    command ls --color=auto "${'$'}@"
                |  fi
                |}
                |la() {
                |  if [ -t 1 ] && command -v freecode-ls >/dev/null 2>&1; then
                |    freecode-ls --all "${'$'}@"
                |  else
                |    command ls -la "${'$'}@"
                |  fi
                |}
                |ll() {
                |  if [ -t 1 ] && command -v freecode-ls >/dev/null 2>&1; then
                |    freecode-ls "${'$'}@"
                |  else
                |    command ls -lh "${'$'}@"
                |  fi
                |}
                """.trimMargin() + "\n"
            promptFile.writeText(script)
            runCatching { Os.chmod(promptFile.absolutePath, 420) } // 0644
            return promptFile
        }

        /**
         * Generates executable `$PREFIX/bin/freecode-ls` (0755) (next12.md Phase 2).
         * Renders exact `Name -> Size -> Date` order hiding BOTH `drwx` permissions and
         * `u0_a*` owner/group columns, with Nerd Font icons, colors, full long-name wrapping
         * on narrow phone screens, `lsd` preference when installed, and zero-dependency `awk`
         * fallback. Passes through verbatim to `command ls` for non-TTY pipes or `cleanLs=false`.
         */
        fun ensureFreecodeLs(prefixDir: File): File {
            val binDir = File(prefixDir, "bin").apply { mkdirs() }
            val shBin = File(binDir, "bash").let {
                if (it.exists()) it.absolutePath
                else File(binDir, "sh").let { s -> if (s.exists()) s.absolutePath else "/system/bin/sh" }
            }
            val lsHelper = File(binDir, "freecode-ls")
            val script = """
                |#!$shBin
                |# FREE-CODE clean ls/la/ll renderer (next12.md Phase 2)
                |# Exact order: Name (with icon) -> Size -> Date. No drwx, no owner/group.
                |
                |_FC_CLEAN="${'$'}{FREECODE_LS_CLEAN:-1}"
                |_FC_ICONS="${'$'}{FREECODE_NERD_ICONS:-1}"
                |_FC_CFG="${'$'}{OPENCODE_CONFIG_DIR:-${'$'}{XDG_CONFIG_HOME:-${'$'}HOME/.config}/opencode}/terminal-style.json"
                |if [ -r "${'$'}_FC_CFG" ]; then
                |  _FC_JSON="$(< "${'$'}_FC_CFG")"
                |  if [[ "${'$'}_FC_JSON" =~ \"cleanLs\"[[:space:]]*:[[:space:]]*false ]]; then _FC_CLEAN="0"; fi
                |  if [[ "${'$'}_FC_JSON" =~ \"cleanLs\"[[:space:]]*:[[:space:]]*true ]]; then _FC_CLEAN="1"; fi
                |  if [[ "${'$'}_FC_JSON" =~ \"nerdFontIcons\"[[:space:]]*:[[:space:]]*false ]]; then _FC_ICONS="0"; fi
                |  if [[ "${'$'}_FC_JSON" =~ \"nerdFontIcons\"[[:space:]]*:[[:space:]]*true ]]; then _FC_ICONS="1"; fi
                |fi
                |
                |_FC_MODE="detail"
                |_FC_ALL=0
                |_FC_RAW=0
                |_FC_PATHS=""
                |_FC_AFTER_DD=0
                |
                |for _arg in "${'$'}@"; do
                |  if [ "${'$'}_FC_AFTER_DD" -eq 1 ]; then
                |    continue
                |  fi
                |  case "${'$'}_arg" in
                |    --) _FC_AFTER_DD=1 ;;
                |    --grid) _FC_MODE="grid" ;;
                |    --all|-a|-A) _FC_ALL=1 ;;
                |    -la|-al|-lA|-Al|-lah|-lha|-alh|-ahl|-lh|-hl|-l|-h)
                |      case "${'$'}_arg" in *a*|*A*) _FC_ALL=1 ;; esac
                |      ;;
                |    --color|--color=*|--group-directories-first) ;;
                |    -*) _FC_RAW=1 ;;
                |  esac
                |done
                |
                |# Filter wrapper-only flags for clean pass-through
                |_fc_strip_args() {
                |  _FC_CLEAN_ARGS=()
                |  local dd=0
                |  for _a in "${'$'}@"; do
                |    if [ "${'$'}dd" -eq 1 ]; then
                |      _FC_CLEAN_ARGS+=("${'$'}_a")
                |      continue
                |    fi
                |    case "${'$'}_a" in
                |      --) dd=1; _FC_CLEAN_ARGS+=("${'$'}_a") ;;
                |      --grid) ;;
                |      *) _FC_CLEAN_ARGS+=("${'$'}_a") ;;
                |    esac
                |  done
                |}
                |
                |_fc_targets=()
                |_dd=0
                |for _a in "${'$'}@"; do
                |  if [ "${'$'}_dd" -eq 1 ]; then
                |    _fc_targets+=("${'$'}_a")
                |    continue
                |  fi
                |  case "${'$'}_a" in
                |    --) _dd=1 ;;
                |    -*) ;;
                |    *) _fc_targets+=("${'$'}_a") ;;
                |  esac
                |done
                |
                |# Non-TTY pipes, cleanLs=false, or advanced flags -> raw standard ls
                |if { [ ! -t 1 ] && [ "${'$'}{FREECODE_LS_FORCE_TTY:-0}" != "1" ]; } || [ "${'$'}_FC_CLEAN" = "0" ] || [ "${'$'}_FC_RAW" -eq 1 ]; then
                |  _fc_strip_args "${'$'}@"
                |  exec ls "${'$'}{_FC_CLEAN_ARGS[@]}"
                |fi
                |
                |_FC_COLOR=1
                |if [ -n "${'$'}{NO_COLOR:-}" ]; then _FC_COLOR=0; fi
                |
                |# Prefer lsd when installed (supports exact name,size,date order natively)
                |if command -v lsd >/dev/null 2>&1; then
                |  _lsd_args=(--group-dirs=first)
                |  if [ "${'$'}_FC_ICONS" = "1" ]; then _lsd_args+=(--icon=always); else _lsd_args+=(--icon=never); fi
                |  if [ "${'$'}_FC_COLOR" = "1" ]; then _lsd_args+=(--color=always); else _lsd_args+=(--color=never); fi
                |  if [ "${'$'}_FC_ALL" -eq 1 ]; then _lsd_args+=(-A); fi
                |  if [ "${'$'}_FC_MODE" = "grid" ]; then
                |    _lsd_args+=(--blocks name)
                |  else
                |    _lsd_args+=(--long --blocks name,size,date)
                |  fi
                |  exec lsd "${'$'}{_lsd_args[@]}" "${'$'}{_fc_targets[@]}"
                |fi
                |
                |# Zero-dependency built-in renderer (GNU coreutils ls + awk)
                |_FC_COLS="${'$'}{COLUMNS:-60}"
                |case "${'$'}_FC_COLS" in
                |  ''|*[!0-9]*) _FC_COLS=60 ;;
                |esac
                |if [ "${'$'}_FC_COLS" -lt 36 ]; then _FC_COLS=36; fi
                |
                |_ls_flags=(-lh --group-directories-first "--time-style=+%b %d %H:%M")
                |if [ "${'$'}_FC_ALL" -eq 1 ]; then _ls_flags+=(-A); fi
                |
                |command ls "${'$'}{_ls_flags[@]}" -- "${'$'}{_fc_targets[@]}" 2>&1 | LC_ALL=C awk \
                |  -v mode="${'$'}_FC_MODE" \
                |  -v icons="${'$'}_FC_ICONS" \
                |  -v color="${'$'}_FC_COLOR" \
                |  -v cols="${'$'}_FC_COLS" '
                |function fmt_size(s,    n, u) {
                |  if (s ~ /^[0-9]+(\.[0-9]+)?[KMGT]${'$'}/) {
                |    n = substr(s, 1, length(s) - 1)
                |    u = substr(s, length(s), 1)
                |    return n " " u "B"
                |  }
                |  if (s ~ /^[0-9]+${'$'}/) return s " B"
                |  return s
                |}
                |function pick_icon(kind, base,    low, ext) {
                |  if (icons != "1") return ""
                |  if (kind == "d") return "\xef\x81\xbb "
                |  if (kind == "l") return "\xef\x83\x81 "
                |  if (kind == "x") return "\xef\x92\x89 "
                |  low = tolower(base)
                |  if (low ~ /^\.(env|gitignore|gitattributes|editorconfig)${'$'}/) return "\xef\x80\x93 "
                |  if (low ~ /^\.(bashrc|zshrc|profile|bash_history|zsh_history|freecode_bashrc)${'$'}/) return "\xef\x80\x93 "
                |  if (match(low, /\.[^.]+${'$'}/)) ext = substr(low, RSTART + 1)
                |  else ext = ""
                |  if (ext == "php") return "\xee\x98\x88 "
                |  if (ext == "js" || ext == "mjs" || ext == "cjs") return "\xee\x9e\x81 "
                |  if (ext == "ts" || ext == "tsx" || ext == "jsx") return "\xee\x98\xa8 "
                |  if (ext == "py") return "\xee\x9c\xbc "
                |  if (ext == "kt" || ext == "kts" || ext == "java") return "\xee\x9c\xb8 "
                |  if (ext == "json" || ext == "yml" || ext == "yaml" || ext == "toml" || ext == "xml" || ext == "ini" || ext == "conf") return "\xef\x80\x93 "
                |  if (ext == "sh" || ext == "bash") return "\xef\x92\x89 "
                |  if (ext == "md" || ext == "txt" || ext == "log") return "\xef\x85\x9c "
                |  if (ext == "png" || ext == "jpg" || ext == "jpeg" || ext == "webp" || ext == "svg" || ext == "gif") return "\xef\x80\xbe "
                |  if (ext == "zip" || ext == "tar" || ext == "gz" || ext == "xz" || ext == "7z" || ext == "apk" || ext == "deb") return "\xef\x87\x86 "
                |  if (ext == "html" || ext == "css" || ext == "scss") return "\xef\x84\xa1 "
                |  if (ext == "db" || ext == "sqlite" || ext == "sql") return "\xef\x87\x80 "
                |  return "\xef\x85\x9b "
                |}
                |function pick_color(kind, base,    low) {
                |  if (color != "1") return ""
                |  if (kind == "d") return "\033[1;34m"
                |  if (kind == "l") return "\033[1;36m"
                |  if (kind == "x") return "\033[1;32m"
                |  low = tolower(base)
                |  if (low ~ /\.(zip|tar|gz|xz|7z|apk|deb)${'$'}/) return "\033[31m"
                |  if (low ~ /\.(png|jpg|jpeg|webp|svg|gif)${'$'}/) return "\033[35m"
                |  return "\033[37m"
                |}
                |BEGIN {
                |  rst = (color == "1") ? "\033[0m" : ""
                |  dim = (color == "1") ? "\033[38;5;245m" : ""
                |  c_sz = (color == "1") ? "\033[38;5;222m" : ""
                |  count = 0
                |  max_name = 0
                |  icon_w = (icons == "1") ? 2 : 0
                |}
                |/^total / { next }
                |/^ls: / { print > "/dev/stderr"; next }
                |/:${'$'}/ && NF == 1 { print; next }
                |{
                |  if (NF < 9) next
                |  perm = ${'$'}1
                |  raw_sz = ${'$'}5
                |  date_str = ${'$'}6 " " sprintf("%2s", ${'$'}7) " " ${'$'}8
                |  if (!match(${'$'}0, /^([^ \t]+[ \t]+){8}/)) next
                |  name = substr(${'$'}0, RLENGTH + 1)
                |  ftype = substr(perm, 1, 1)
                |  kind = "f"
                |  display = name
                |  base = name
                |  if (ftype == "d") {
                |    kind = "d"
                |    if (substr(display, length(display), 1) != "/") display = display "/"
                |  } else if (ftype == "l") {
                |    kind = "l"
                |    pos = index(name, " -> ")
                |    if (pos > 0) base = substr(name, 1, pos - 1)
                |  } else if (index(perm, "x") > 0) {
                |    kind = "x"
                |  }
                |  count++
                |  names[count] = display
                |  bases[count] = base
                |  kinds[count] = kind
                |  sizes[count] = fmt_size(raw_sz)
                |  dates[count] = date_str
                |  vis = icon_w + length(display)
                |  if (vis > max_name) max_name = vis
                |}
                |END {
                |  if (count == 0) exit 0
                |  if (mode == "grid") {
                |    cell_w = max_name + 2
                |    if (cell_w > cols) cell_w = cols
                |    if (cell_w < 12) cell_w = 12
                |    ncols = int((cols + 2) / cell_w)
                |    if (ncols < 1) ncols = 1
                |    if (ncols == 1) cell_w = max_name
                |    for (i = 1; i <= count; i++) {
                |      ic = pick_icon(kinds[i], bases[i])
                |      cl = pick_color(kinds[i], bases[i])
                |      vis = icon_w + length(names[i])
                |      pad = (i % ncols == 0 || i == count) ? 0 : (cell_w - vis)
                |      if (pad < 0) pad = 0
                |      printf "%s%s%s%s%*s", cl, ic, names[i], rst, pad, ""
                |      if (i % ncols == 0 || i == count) printf "\n"
                |    }
                |    exit 0
                |  }
                |  # Detail mode: strict Name -> Size -> Date (zero drwx, zero owner/group)
                |  meta_w = 24
                |  name_col = cols - meta_w
                |  if (name_col < 18) name_col = 18
                |  if (name_col > 42) name_col = 42
                |  if (max_name < name_col && max_name >= 18) name_col = max_name + 2
                |  for (i = 1; i <= count; i++) {
                |    ic = pick_icon(kinds[i], bases[i])
                |    cl = pick_color(kinds[i], bases[i])
                |    vis = icon_w + length(names[i])
                |    if (vis <= name_col) {
                |      pad = name_col - vis
                |      printf "%s%s%s%s%*s  %s%7s%s  %s%s%s\n", cl, ic, names[i], rst, pad, "", c_sz, sizes[i], rst, dim, dates[i], rst
                |    } else {
                |      # Never silently truncate long filenames on narrow phones
                |      printf "%s%s%s%s\n", cl, ic, names[i], rst
                |      printf "%*s  %s%7s%s  %s%s%s\n", name_col, "", c_sz, sizes[i], rst, dim, dates[i], rst
                |    }
                |  }
                |}
                |'
                """.trimMargin() + "\n"
            lsHelper.writeText(script)
            runCatching { lsHelper.setExecutable(true, false) }
            runCatching { Os.chmod(lsHelper.absolutePath, 493) } // 0755
            return lsHelper
        }

        /**
         * next12.md Phase 4: Shared atomic terminal-style.json helpers (pure Kotlin — safe in JVM unit tests).
         */
        data class TerminalStyleState(
            val promptStyle: String = "powerline",
            val nerdFontIcons: Boolean = true,
            val cleanLs: Boolean = true
        )

        fun terminalStyleFile(homeDir: File): File =
            File(homeDir, ".config/opencode/terminal-style.json")

        fun readTerminalStyle(homeDir: File): TerminalStyleState {
            val f = terminalStyleFile(homeDir)
            if (!f.exists()) return TerminalStyleState()
            return runCatching {
                val txt = f.readText()
                val style = if (Regex(""""promptStyle"\s*:\s*"classic"""").containsMatchIn(txt)) {
                    "classic"
                } else {
                    "powerline"
                }
                val icons = !Regex(""""nerdFontIcons"\s*:\s*false""").containsMatchIn(txt)
                val clean = !Regex(""""cleanLs"\s*:\s*false""").containsMatchIn(txt)
                TerminalStyleState(promptStyle = style, nerdFontIcons = icons, cleanLs = clean)
            }.getOrDefault(TerminalStyleState())
        }

        fun writeTerminalStyle(
            homeDir: File,
            promptStyle: String = "powerline",
            nerdFontIcons: Boolean = true,
            cleanLs: Boolean = true
        ): File {
            val normalizedStyle = if (promptStyle == "classic") "classic" else "powerline"
            val target = terminalStyleFile(homeDir)
            target.parentFile?.mkdirs()
            val tmp = File(target.parentFile, "${target.name}.tmp")
            val json = """
                |{
                |  "version": 1,
                |  "promptStyle": "$normalizedStyle",
                |  "nerdFontIcons": $nerdFontIcons,
                |  "cleanLs": $cleanLs,
                |  "lsColumnOrder": "name-size-date",
                |  "updatedAt": ${System.currentTimeMillis()}
                |}
                """.trimMargin() + "\n"
            tmp.writeText(json)
            if (!tmp.renameTo(target)) {
                target.writeText(json)
                tmp.delete()
            }
            return target
        }

        /**
         * Creates `$PREFIX/etc/freecode-vterm.bashrc` and `$PREFIX/bin/freecode-vterm` (0755)
         * running stock Termux binaries inside a per-process `proot` virtual bind-mount.
         * Zero edits to real `/data/data/com.termux`, zero ELF binary patching needed.
         */
        fun ensureFreecodeVterm(
            prefixDir: File,
            homeDir: File,
            sdCards: List<String> = emptyList()
        ): File {
            val etcDir = File(prefixDir, "etc").apply { mkdirs() }
            val binDir = File(prefixDir, "bin").apply { mkdirs() }
            val tmpDir = File(prefixDir, "tmp").apply { mkdirs() }
            ensureFreecodePrompt(prefixDir)
            ensureFreecodeLs(prefixDir)
            val rcFile = File(etcDir, "freecode-vterm.bashrc")
            val vterm = File(binDir, "freecode-vterm")
            val shBin = File(binDir, "sh").let { if (it.exists()) it.absolutePath else "/system/bin/sh" }
            val realPrefix = prefixDir.absolutePath
            val realHome = homeDir.absolutePath
            val innerRc = "$TERMUX_VIRTUAL_PREFIX/etc/freecode-vterm.bashrc"

            rcFile.writeText(
                """
                |# FREE-CODE Virtual-Termux (proot) interactive bashrc
                |export PREFIX="$TERMUX_VIRTUAL_PREFIX"
                |export HOME="$TERMUX_VIRTUAL_HOME"
                |export TMPDIR="$TERMUX_VIRTUAL_PREFIX/tmp"
                |export LD_LIBRARY_PATH="$TERMUX_VIRTUAL_PREFIX/lib"
                |export PATH="$TERMUX_VIRTUAL_PREFIX/bin:/system/bin:/system/xbin"
                |export COMPOSER_HOME="$TERMUX_VIRTUAL_HOME/.composer"
                |export BROWSER="$TERMUX_VIRTUAL_PREFIX/bin/xdg-open"
                |export TERM="${'$'}{TERM:-xterm-256color}"
                |unset LD_PRELOAD APT_CONFIG DPKG_ADMINDIR GIT_CONFIG_NOSYSTEM
                |case "${'$'}-" in
                |  *i*) stty onlcr 2>/dev/null || true ;;
                |esac
                |export PS1='freecode:\w \$ '
                |if [ -f "$TERMUX_VIRTUAL_PREFIX/etc/bash.bashrc" ]; then
                |  . "$TERMUX_VIRTUAL_PREFIX/etc/bash.bashrc" 2>/dev/null || true
                |fi
                |if [ -f "$TERMUX_VIRTUAL_PREFIX/etc/freecode-prompt.sh" ]; then
                |  . "$TERMUX_VIRTUAL_PREFIX/etc/freecode-prompt.sh"
                |fi
                |if [ -f "$TERMUX_VIRTUAL_HOME/.freecode_bashrc" ]; then
                |  . "$TERMUX_VIRTUAL_HOME/.freecode_bashrc"
                |fi
                |if [ -n "${'$'}PS1" ] && [ -z "${'$'}FREECODE_BANNER_SHOWN" ]; then
                |  export FREECODE_BANNER_SHOWN=1
                |  printf '\033[38;5;244mFREE-CODE [vTerm] · %s\033[0m\n' "${'$'}PWD"
                |fi
                """.trimMargin() + "\n"
            )

            // Ensure Termux unbundled proot loader binaries are executable inside our prefix
            ensureProotLoaderExecutable(prefixDir)

            // Build shell-quoted static bind args computed cleanly at generation time
            val bindArgs = buildProotBindArgs(realPrefix, realHome, sdCards)
            val bindBlock = formatProotBindBlock(bindArgs)
            val prootEnvSnippet = buildProotEnvShellSnippet(
                realPrefixExpr = "\$REAL_PREFIX",
                tmpDirPath = tmpDir.absolutePath
            )

            vterm.writeText(
                """
                |#!$shBin
                |# FREE-CODE Virtual-Termux (proot) launcher — next11.md Phase 1
                |REAL_PREFIX="$realPrefix"
                |REAL_HOME="$realHome"
                |VIRT_PREFIX="$TERMUX_VIRTUAL_PREFIX"
                |VIRT_HOME="$TERMUX_VIRTUAL_HOME"
                |
                |HAS_C=0
                |COUNT=$#
                |i=0
                |while [ "${'$'}i" -lt "${'$'}COUNT" ]; do
                |  arg="$1"
                |  shift
                |  i=$((i + 1))
                |  case "${'$'}arg" in
                |    -l|--login|-i|--interactive) ;;
                |    -c) HAS_C=1; set -- "$@" "${'$'}arg" ;;
                |    *) set -- "$@" "${'$'}arg" ;;
                |  esac
                |done
                |
                |# Recursion guard: already inside proot virtual-termux namespace
                |if [ "${'$'}{FREECODE_IN_PROOT:-0}" = "1" ]; then
                |  if [ "${'$'}HAS_C" -eq 1 ]; then
                |    exec "${'$'}VIRT_PREFIX/bin/bash" --noprofile --norc "$@"
                |  fi
                |  exec "${'$'}VIRT_PREFIX/bin/bash" --noprofile --rcfile "$innerRc" -i "$@"
                |fi
                |
                |# Fallback cleanly to native freecode-shell if proot binary is unavailable
                |if [ ! -x "${'$'}REAL_PREFIX/bin/proot" ]; then
                |  if [ "${'$'}HAS_C" -eq 1 ]; then
                |    exec "${'$'}REAL_PREFIX/bin/freecode-shell" "$@"
                |  fi
                |  exec "${'$'}REAL_PREFIX/bin/freecode-shell" "$@"
                |fi
                |
                |# Map host working directory to virtual namespace; keep shared storage verbatim
                |HOST_PWD="${'$'}{PWD:-${'$'}REAL_HOME}"
                |case "${'$'}HOST_PWD" in
                |  "${'$'}REAL_PREFIX") INNER_PWD="${'$'}VIRT_PREFIX" ;;
                |  "${'$'}REAL_PREFIX"/*) INNER_PWD="${'$'}VIRT_PREFIX${'$'}{HOST_PWD#${'$'}REAL_PREFIX}" ;;
                |  "${'$'}REAL_HOME") INNER_PWD="${'$'}VIRT_HOME" ;;
                |  "${'$'}REAL_HOME"/*) INNER_PWD="${'$'}VIRT_HOME${'$'}{HOST_PWD#${'$'}REAL_HOME}" ;;
                |  *) INNER_PWD="${'$'}HOST_PWD" ;;
                |esac
                |
                |$prootEnvSnippet
                |
                |ENV_BIN="/system/bin/env"
                |if [ -x "${'$'}REAL_PREFIX/bin/env" ]; then
                |  ENV_BIN="${'$'}VIRT_PREFIX/bin/env"
                |fi
                |
                |INNER_BASH_ARGS="--noprofile --rcfile $innerRc -i"
                |if [ "${'$'}HAS_C" -eq 1 ]; then
                |  INNER_BASH_ARGS="--noprofile --norc"
                |fi
                |
                |exec "${'$'}REAL_PREFIX/bin/proot" \
                |$bindBlock \
                |  -w "${'$'}INNER_PWD" \
                |  "${'$'}ENV_BIN" \
                |    FREECODE_IN_PROOT=1 \
                |    PREFIX="${'$'}VIRT_PREFIX" \
                |    HOME="${'$'}VIRT_HOME" \
                |    TMPDIR="${'$'}VIRT_PREFIX/tmp" \
                |    LD_LIBRARY_PATH="${'$'}VIRT_PREFIX/lib" \
                |    PATH="${'$'}VIRT_PREFIX/bin:/system/bin:/system/xbin" \
                |    TERM="${'$'}{TERM:-xterm-256color}" \
                |    COLORTERM="${'$'}{COLORTERM:-truecolor}" \
                |    TERMINFO="${'$'}VIRT_PREFIX/share/terminfo" \
                |    COMPOSER_HOME="${'$'}VIRT_HOME/.composer" \
                |    BROWSER="${'$'}VIRT_PREFIX/bin/xdg-open" \
                |    FREECODE_ANDROID_BRIDGE="${'$'}{FREECODE_ANDROID_BRIDGE:-}" \
                |    FREECODE_ANDROID_TOKEN="${'$'}{FREECODE_ANDROID_TOKEN:-}" \
                |    FREECODE_GATEWAY_PORT="${'$'}{FREECODE_GATEWAY_PORT:-}" \
                |    OPENCODE_PASSWORD="${'$'}{OPENCODE_PASSWORD:-}" \
                |    FREECODE_ACTIVE_ROOT="${'$'}{FREECODE_ACTIVE_ROOT:-}" \
                |    FREECODE_PROMPT_STYLE="${'$'}{FREECODE_PROMPT_STYLE:-}" \
                |    FREECODE_NERD_ICONS="${'$'}{FREECODE_NERD_ICONS:-}" \
                |    FREECODE_LS_CLEAN="${'$'}{FREECODE_LS_CLEAN:-}" \
                |    NO_COLOR="${'$'}{NO_COLOR:-}" \
                |    ENV="$innerRc" \
                |    BASH_ENV="$innerRc" \
                |    "${'$'}VIRT_PREFIX/bin/bash" ${'$'}INNER_BASH_ARGS "$@"
                """.trimMargin() + "\n"
            )
            runCatching { vterm.setExecutable(true, false) }
            runCatching { Os.chmod(vterm.absolutePath, 493) } // 0755
            return vterm
        }

        fun ensureSystemShims(prefixDir: File, homeDir: File) {
            val binDir = File(prefixDir, "bin").apply { mkdirs() }
            val shBin = File(binDir, "sh").let { if (it.exists()) it.absolutePath else "/system/bin/sh" }
            val curlBin = File(binDir, "curl").let { if (it.exists()) it.absolutePath else "curl" }
            val base64Bin = File(binDir, "base64").let { if (it.exists()) it.absolutePath else "base64" }

            fun backupAndWrite(name: String, content: String) {
                val target = File(binDir, name)
                val backup = File(binDir, "$name.termux-orig")
                runCatching {
                    if (target.exists() && !backup.exists()) {
                        val existing = target.readText(Charsets.UTF_8)
                        if (!existing.contains("FREE-CODE native shim")) {
                            target.copyTo(backup, overwrite = false)
                        }
                    }
                    // Replace symlinks (e.g. xdg-open -> termux-open) cleanly
                    if (runCatching { Os.lstat(target.absolutePath); true }.getOrDefault(false)) {
                        target.delete()
                    }
                    target.writeText(content, Charsets.UTF_8)
                    runCatching { Os.chmod(target.absolutePath, 493) }
                    target.setExecutable(true, false)
                }
            }

            val clipSet = """
                |#!$shBin
                |# FREE-CODE native shim: termux-clipboard-set (no Termux:API required)
                |if [ "${'$'}#" -gt 0 ]; then
                |  DATA="${'$'}*"
                |  if [ -n "${'$'}FREECODE_ANDROID_BRIDGE" ] && [ -n "${'$'}FREECODE_ANDROID_TOKEN" ]; then
                |    printf '%s' "${'$'}DATA" | "$curlBin" -fsS --max-time 3 -X POST -H "X-FreeCode-Token: ${'$'}FREECODE_ANDROID_TOKEN" --data-binary @- "${'$'}FREECODE_ANDROID_BRIDGE/clipboard" >/dev/null 2>&1 && exit 0
                |  fi
                |  if command -v "$base64Bin" >/dev/null 2>&1; then
                |    B64="${'$'}(printf '%s' "${'$'}DATA" | "$base64Bin" | tr -d '\n\r')"
                |    printf '\033]52;c;%s\007' "${'$'}B64"
                |    exit 0
                |  fi
                |else
                |  if [ -n "${'$'}FREECODE_ANDROID_BRIDGE" ] && [ -n "${'$'}FREECODE_ANDROID_TOKEN" ]; then
                |    "$curlBin" -fsS --max-time 3 -X POST -H "X-FreeCode-Token: ${'$'}FREECODE_ANDROID_TOKEN" --data-binary @- "${'$'}FREECODE_ANDROID_BRIDGE/clipboard" >/dev/null 2>&1 && exit 0
                |  fi
                |  if command -v "$base64Bin" >/dev/null 2>&1; then
                |    B64="${'$'}("$base64Bin" | tr -d '\n\r')"
                |    printf '\033]52;c;%s\007' "${'$'}B64"
                |    exit 0
                |  fi
                |fi
                |exit 0
                |""".trimMargin() + "\n"

            val clipGet = """
                |#!$shBin
                |# FREE-CODE native shim: termux-clipboard-get (no Termux:API required)
                |if [ -n "${'$'}FREECODE_ANDROID_BRIDGE" ] && [ -n "${'$'}FREECODE_ANDROID_TOKEN" ]; then
                |  exec "$curlBin" -fsS --max-time 3 -H "X-FreeCode-Token: ${'$'}FREECODE_ANDROID_TOKEN" "${'$'}FREECODE_ANDROID_BRIDGE/clipboard"
                |fi
                |exit 1
                |""".trimMargin() + "\n"

            val openUrl = """
                |#!$shBin
                |# FREE-CODE native shim: safe Android browser opener (avoids am.apk SIGABRT exit 134)
                |TARGET=""
                |while [ "${'$'}#" -gt 0 ]; do
                |  case "${'$'}1" in
                |    --view|--send|--chooser) shift ;;
                |    --content-type) shift; [ "${'$'}#" -gt 0 ] && shift ;;
                |    -h|--help) echo "Usage: ${'$'}(basename "${'$'}0") <url>"; exit 0 ;;
                |    --) shift; [ "${'$'}#" -gt 0 ] && TARGET="${'$'}1"; break ;;
                |    *) TARGET="${'$'}1"; break ;;
                |  esac
                |done
                |[ -n "${'$'}TARGET" ] || exit 1
                |case "${'$'}TARGET" in
                |  http://*|https://*)
                |    if [ -n "${'$'}FREECODE_ANDROID_BRIDGE" ] && [ -n "${'$'}FREECODE_ANDROID_TOKEN" ]; then
                |      if printf '%s' "${'$'}TARGET" | "$curlBin" -fsS --max-time 3 -X POST -H "X-FreeCode-Token: ${'$'}FREECODE_ANDROID_TOKEN" --data-binary @- "${'$'}FREECODE_ANDROID_BRIDGE/open-url" >/dev/null 2>&1; then
                |        exit 0
                |      fi
                |    fi
                |    printf 'Open URL: %s\n' "${'$'}TARGET"
                |    exit 0
                |    ;;
                |  *)
                |    printf 'Open target: %s\n' "${'$'}TARGET"
                |    exit 0
                |    ;;
                |esac
                |""".trimMargin() + "\n"

            backupAndWrite("termux-clipboard-set", clipSet)
            backupAndWrite("termux-clipboard-get", clipGet)
            backupAndWrite("termux-open-url", openUrl)
            backupAndWrite("termux-open", openUrl)
            backupAndWrite("xdg-open", openUrl)

            val runExec = """
                |#!$shBin
                |# FREE-CODE native shim: executes scripts/binaries from noexec /storage via private cache
                |SRC="${'$'}1"
                |if [ -z "${'$'}SRC" ] || [ ! -f "${'$'}SRC" ]; then
                |  echo "Usage: fc-run-exec <path-to-script-or-binary> [args...]" >&2
                |  exit 1
                |fi
                |shift || true
                |CACHE="${prefixDir.absolutePath}/tmp/fc-exec-cache"
                |mkdir -p "${'$'}CACHE" 2>/dev/null || true
                |DST="${'$'}CACHE/${'$'}(basename "${'$'}SRC")"
                |cp -f "${'$'}SRC" "${'$'}DST" || exit 1
                |chmod 0755 "${'$'}DST" || exit 1
                |export TMPDIR="${prefixDir.absolutePath}/tmp"
                |export LD_LIBRARY_PATH="${prefixDir.absolutePath}/lib"
                |exec "${'$'}DST" "${'$'}@"
                |""".trimMargin() + "\n"
            backupAndWrite("fc-run-exec", runExec)
            ensureGitCredentialHelper(prefixDir)
        }

        /**
         * next19.md Phase 2: Provisions executable `$PREFIX/bin/freecode-git-cred` (0755),
         * a loopback-only Git credential helper for `github.com` that reads the active token
         * from the local FREE-CODE gateway (zero plaintext token stored in `.git/config`)
         * and gracefully falls back to `gh auth git-credential get` when the gateway is stopped.
         */
        fun ensureGitCredentialHelper(prefixDir: File): File {
            val binDir = File(prefixDir, "bin").apply { mkdirs() }
            val shBin = File(binDir, "sh").let { if (it.exists()) it.absolutePath else "/system/bin/sh" }
            val curlBin = File(binDir, "curl").let { if (it.exists()) it.absolutePath else "curl" }
            val nodeBin = File(binDir, "node").let { if (it.exists()) it.absolutePath else "node" }
            val target = File(binDir, "freecode-git-cred")
            val script = """
                |#!$shBin
                |# FREE-CODE native shim: freecode-git-cred (loopback GitHub credential helper)
                |[ "${'$'}1" = "get" ] || exit 0
                |HOST=""
                |PROTO=""
                |while IFS='=' read -r KEY VAL; do
                |  case "${'$'}KEY" in
                |    host) HOST="${'$'}VAL" ;;
                |    protocol) PROTO="${'$'}VAL" ;;
                |  esac
                |done
                |[ "${'$'}PROTO" = "https" ] || exit 0
                |case "${'$'}HOST" in
                |  *[!A-Za-z0-9.-]*) exit 0 ;;
                |  github.com|*.github.com) ;;
                |  *) exit 0 ;;
                |esac
                |if [ -n "${'$'}FREECODE_GATEWAY_PORT" ] && [ -n "${'$'}OPENCODE_PASSWORD" ]; then
                |  RESP="${'$'}(printf 'user = "opencode:%s"\n' "${'$'}OPENCODE_PASSWORD" | "$curlBin" -fsS --max-time 3 --config - "http://127.0.0.1:${'$'}{FREECODE_GATEWAY_PORT}/api/experimental/github/auth/cred?host=${'$'}{HOST}" 2>/dev/null || true)"
                |  if [ -n "${'$'}RESP" ] && command -v "$nodeBin" >/dev/null 2>&1; then
                |    PARSED="${'$'}(printf '%s' "${'$'}RESP" | "$nodeBin" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);const d=j&&j.data;if(d&&d.token){process.stdout.write("username="+(d.username||"x-access-token")+"\npassword="+d.token+"\n");}}catch{}});' 2>/dev/null || true)"
                |    if [ -n "${'$'}PARSED" ]; then
                |      printf '%s\n' "${'$'}PARSED"
                |      exit 0
                |    fi
                |  fi
                |fi
                |if command -v gh >/dev/null 2>&1; then
                |  printf 'protocol=%s\nhost=%s\n\n' "${'$'}PROTO" "${'$'}HOST" | exec gh auth git-credential get
                |fi
                |exit 0
                |""".trimMargin() + "\n"
            runCatching {
                target.writeText(script, Charsets.UTF_8)
                runCatching { Os.chmod(target.absolutePath, 493) } // 0755
                target.setExecutable(true, false)
            }
            return target
        }

        /**
         * next13.md Phase 3: Rewrites `#!/usr/bin/env <cmd>` and hardcoded Termux shebangs inside
         * a single directory. Safely skips ELF binaries and files over 512 KB.
         */
        fun fixEnvShebangsInDir(dir: File, prefixDir: File): Int {
            if (!dir.exists() || !dir.isDirectory) return 0
            val binDir = File(prefixDir, "bin")
            val termuxBinPrefix = "#!/data/data/com.termux/files/usr/bin/"
            val localBinPrefix = "#!${binDir.absolutePath}/"
            var patched = 0

            val children = dir.listFiles() ?: return 0
            for (file in children) {
                runCatching {
                    val resolved = file.canonicalFile
                    if (!resolved.exists() || !resolved.isFile || resolved.length() > 512_000L) return@runCatching
                    // Fast binary/ELF guard: only inspect files whose first 2 bytes are "#!"
                    val header = ByteArray(2)
                    val readCount = resolved.inputStream().use { it.read(header) }
                    if (readCount < 2 || header[0] != '#'.code.toByte() || header[1] != '!'.code.toByte()) {
                        return@runCatching
                    }
                    val text = resolved.readText(Charsets.UTF_8)
                    val newlineIdx = text.indexOf('\n')
                    val firstLine = if (newlineIdx == -1) text else text.substring(0, newlineIdx)
                    val rest = if (newlineIdx == -1) "" else text.substring(newlineIdx)
                    val newFirstLine = when {
                        firstLine.startsWith(termuxBinPrefix) ->
                            localBinPrefix + firstLine.removePrefix(termuxBinPrefix)
                        firstLine.startsWith("#!/usr/bin/env ") -> {
                            val cmd = firstLine.removePrefix("#!/usr/bin/env ").trim()
                            if (cmd == "node" || cmd.startsWith("node ")) {
                                "#!${binDir.absolutePath}/node"
                            } else {
                                "#!${binDir.absolutePath}/env $cmd"
                            }
                        }
                        else -> firstLine
                    }
                    if (newFirstLine != firstLine) {
                        resolved.writeText(newFirstLine + rest, Charsets.UTF_8)
                        resolved.setExecutable(true, false)
                        runCatching { Os.chmod(resolved.absolutePath, 493) }
                        patched++
                    }
                }
            }
            return patched
        }

        /**
         * next13.md Phase 3: Provisions smart `$PREFIX/bin/npx` and `$PREFIX/bin/freecode-npx-shell`
         * so even brand-new `npx -y <pkg>` commands downloaded on the fly never fail with
         * `exit code 127` / `/usr/bin/env: bad interpreter` when `LD_PRELOAD` is stripped.
         */
        fun ensureSmartNpxWrapper(prefixDir: File, homeDir: File): File {
            val binDir = File(prefixDir, "bin").apply { mkdirs() }
            val shBin = File(binDir, "sh").let { if (it.exists()) it.absolutePath else "/system/bin/sh" }
            val nodeBin = File(binDir, "node").absolutePath
            val npxCli = File(prefixDir, "lib/node_modules/npm/bin/npx-cli.js").absolutePath
            val npxShell = File(binDir, "freecode-npx-shell")
            val npxBin = File(binDir, "npx")

            npxShell.writeText(
                """
                |#!$shBin
                |# FREE-CODE npx script-shell wrapper (next13.md Phase 3)
                |# Fixes #!/usr/bin/env node on freshly downloaded npx binaries without LD_PRELOAD.
                |PREFIX_BIN="${binDir.absolutePath}"
                |NODE_BIN="$nodeBin"
                |if [ "$1" = "-c" ] && [ -n "$2" ]; then
                |  CMD_STR="$2"
                |  # Rewrite first word's broken #!/usr/bin/env node if it resolves to an executable script in PATH
                |  FIRST_TOK="${'$'}(printf '%s' "${'$'}CMD_STR" | sed -n "s/^[[:space:]]*'\([^']*\)'.*/\1/p; t; s/^[[:space:]]*\([^[:space:]]*\).*/\1/p")"
                |  if [ -n "${'$'}FIRST_TOK" ]; then
                |    TARGET="${'$'}(command -v "${'$'}FIRST_TOK" 2>/dev/null || true)"
                |    if [ -n "${'$'}TARGET" ] && [ -f "${'$'}TARGET" ]; then
                |      SHEBANG="${'$'}(head -n 1 "${'$'}TARGET" 2>/dev/null || true)"
                |      case "${'$'}SHEBANG" in
                |        '#!/usr/bin/env node'*|'#!/usr/bin/env -S node'*)
                |          REST="${'$'}(printf '%s' "${'$'}CMD_STR" | sed "s/^[[:space:]]*'[^']*'[[:space:]]*//; t; s/^[[:space:]]*[^[:space:]]*[[:space:]]*//")"
                |          exec "$shBin" -c "exec \"${'$'}NODE_BIN\" \"${'$'}TARGET\" ${'$'}REST"
                |          ;;
                |      esac
                |    fi
                |  fi
                |fi
                |exec "$shBin" "$@"
                """.trimMargin() + "\n"
            )
            runCatching { npxShell.setExecutable(true, false) }
            runCatching { Os.chmod(npxShell.absolutePath, 493) }

            npxBin.writeText(
                """
                |#!$nodeBin
                |// FREE-CODE smart npx wrapper (next13.md Phase 3)
                |const fs = require('fs');
                |const path = require('path');
                |const PREFIX = ${"\""}${prefixDir.absolutePath}${"\""};
                |const HOME = process.env.HOME || ${"\""}${homeDir.absolutePath}${"\""};
                |const NODE_BIN = path.join(PREFIX, 'bin', 'node');
                |const ENV_BIN = path.join(PREFIX, 'bin', 'env');
                |const fixDir = (dir) => {
                |  try {
                |    if (!fs.existsSync(dir)) return;
                |    for (const name of fs.readdirSync(dir)) {
                |      try {
                |        const full = fs.realpathSync(path.join(dir, name));
                |        const st = fs.statSync(full);
                |        if (!st.isFile() || st.size > 512000) continue;
                |        const buf = Buffer.alloc(2);
                |        const fd = fs.openSync(full, 'r');
                |        const n = fs.readSync(fd, buf, 0, 2, 0);
                |        fs.closeSync(fd);
                |        if (n < 2 || buf[0] !== 35 || buf[1] !== 33) continue;
                |        const txt = fs.readFileSync(full, 'utf8');
                |        const nl = txt.indexOf('\n');
                |        const first = nl === -1 ? txt : txt.slice(0, nl);
                |        if (!first.startsWith('#!/usr/bin/env ')) continue;
                |        const cmd = first.slice('#!/usr/bin/env '.length).trim();
                |        const next = (cmd === 'node' || cmd.startsWith('node ')) ? ('#!' + NODE_BIN) : ('#!' + ENV_BIN + ' ' + cmd);
                |        fs.writeFileSync(full, next + (nl === -1 ? '' : txt.slice(nl)));
                |        fs.chmodSync(full, 0o755);
                |      } catch {}
                |    }
                |  } catch {}
                |};
                |fixDir(path.join(PREFIX, 'bin'));
                |fixDir(path.join(PREFIX, 'lib', 'node_modules', '.bin'));
                |const npxCache = path.join(HOME, '.npm', '_npx');
                |try {
                |  if (fs.existsSync(npxCache)) {
                |    for (const sub of fs.readdirSync(npxCache)) {
                |      fixDir(path.join(npxCache, sub, 'node_modules', '.bin'));
                |    }
                |  }
                |} catch {}
                |delete process.env.LD_PRELOAD;
                |const _fcArgs = process.argv.slice(2);
                |if (_fcArgs.length === 1 && (_fcArgs[0] === '--version' || _fcArgs[0] === '-v')) {
                |  try {
                |    const npmPkg = JSON.parse(fs.readFileSync(path.join(PREFIX, 'lib', 'node_modules', 'npm', 'package.json'), 'utf8'));
                |    if (npmPkg && npmPkg.version) { console.log(npmPkg.version); process.exit(0); }
                |  } catch {}
                |}
                |if (!process.env.npm_config_loglevel) process.env.npm_config_loglevel = 'error';
                |if (!process.env.npm_config_script_shell && fs.existsSync(${"\""}${npxShell.absolutePath}${"\""})) {
                |  process.env.npm_config_script_shell = ${"\""}${npxShell.absolutePath}${"\""};
                |}
                |require(${"\""}$npxCli${"\""});
                """.trimMargin() + "\n"
            )
            runCatching { npxBin.setExecutable(true, false) }
            runCatching { Os.chmod(npxBin.absolutePath, 493) }
            return npxBin
        }

        /**
         * Validates that a relative asset path inside `devserver-pack.json` cannot escape
         * the `assets/devserver/` root via traversal, absolute paths, or backslashes.
         */
        fun isSafePackRelPath(relPath: String): Boolean {
            if (relPath.isBlank() || relPath.startsWith("/") || relPath.contains("\\") || relPath.contains('\u0000')) {
                return false
            }
            val segments = relPath.split("/")
            if (segments.any { it.isEmpty() || it == "." || it == ".." }) return false
            return relPath.matches(Regex("[A-Za-z0-9._+\\-/]+"))
        }

        /**
         * Returns true when the on-disk stamp already matches the APK's bundled SHA-256 hash.
         */
        fun shouldSkipDevServerPack(bundleSha256: String, stampedSha256: String?): Boolean {
            val cleanBundle = bundleSha256.trim().lowercase()
            val cleanStamp = stampedSha256?.trim()?.lowercase().orEmpty()
            return cleanBundle.length == 64 && cleanBundle == cleanStamp
        }

        /**
         * Returns true for supported schema v2 solid offline Dev Server archive formats.
         */
        fun isValidSolidPackFormat(format: String): Boolean {
            return format.trim().lowercase() in setOf("tar.zst", "tar.xz", "tar.gz")
        }

        /** Relative directory inside `$PREFIX` storing per-component ownership JSON files. */
        const val COMPONENT_MANIFEST_REL_DIR = "var/lib/freecode/components"

        private val PROTECTED_DATA_PREFIXES = listOf(
            "var/lib/mysql",
            "var/lib/postgresql",
            "var/lib/redis",
            "var/lib/valkey",
            "var/lib/mongodb",
            "var/lib/surreal",
            "var/lib/freecode",
            "home",
            "storage"
        )

        private val PRESERVED_TOP_DIRS = setOf(
            "bin", "sbin", "lib", "libexec", "etc", "share", "var", "var/lib", "tmp", "opt"
        )

        /**
         * Validates that a modular component ID is strictly lowercase alphanumeric with `-` or `_`.
         */
        fun isSafeComponentId(id: String): Boolean {
            return id.matches(Regex("[a-z0-9][a-z0-9_-]{0,47}"))
        }

        /**
         * Returns true when a relative path points into a protected database data directory,
         * ownership metadata store, or user workspace path that must never be overwritten or removed.
         */
        fun isProtectedDataPath(relPath: String): Boolean {
            val clean = relPath.trim().removePrefix("./").replace('\\', '/')
            if (clean.isEmpty()) return true
            for (prefix in PROTECTED_DATA_PREFIXES) {
                if (clean == prefix || clean.startsWith("$prefix/")) return true
            }
            return false
        }

        private fun isSymlinkCompat(file: File): Boolean {
            return try {
                val stat = Os.lstat(file.absolutePath)
                (stat.st_mode and 61440) == 40960
            } catch (_: Throwable) {
                runCatching {
                    val parentCanon = file.parentFile?.canonicalFile ?: return false
                    val candidate = File(parentCanon, file.name)
                    candidate.canonicalPath != candidate.absolutePath
                }.getOrDefault(false)
            }
        }

        /**
         * Collects sorted safe relative paths for all regular files and symlinks inside `rootDir`
         * without following symlinks and skipping protected data directories.
         */
        fun collectRelativeFiles(rootDir: File): List<String> {
            val out = mutableListOf<String>()
            val rootAbs = rootDir.absolutePath
            val rootPrefix = if (rootAbs.endsWith(File.separator)) rootAbs else "$rootAbs${File.separator}"
            fun walk(dir: File) {
                val children = dir.listFiles() ?: return
                for (child in children) {
                    val abs = child.absolutePath
                    if (!abs.startsWith(rootPrefix)) continue
                    val rel = abs.removePrefix(rootPrefix).replace('\\', '/')
                    if (!isSafePackRelPath(rel) || isProtectedDataPath(rel)) continue
                    if (isSymlinkCompat(child) || child.isFile) {
                        out.add(rel)
                    } else if (child.isDirectory) {
                        walk(child)
                    }
                }
            }
            walk(rootDir)
            out.sort()
            return out
        }

        /**
         * Computes total byte size of regular files inside `rootDir` without following symlinks.
         */
        fun computeDirectoryFileBytes(rootDir: File): Long {
            var total = 0L
            fun walk(dir: File) {
                val children = dir.listFiles() ?: return
                for (child in children) {
                    if (isSymlinkCompat(child)) continue
                    if (child.isFile) total += child.length().coerceAtLeast(0L)
                    else if (child.isDirectory) walk(child)
                }
            }
            walk(rootDir)
            return total
        }

        /**
         * Resolves topological extraction order for `componentId`, skipping already-installed
         * dependencies and rejecting unknown IDs or dependency cycles.
         */
        fun resolveComponentInstallOrder(
            componentId: String,
            manifest: org.json.JSONObject,
            isInstalled: (String) -> Boolean
        ): List<String> {
            val target = componentId.trim().lowercase()
            if (!isSafeComponentId(target)) {
                throw IllegalArgumentException("Invalid component id: $componentId")
            }
            val compsArr = manifest.optJSONArray("components") ?: org.json.JSONArray()
            val compMap = LinkedHashMap<String, org.json.JSONObject>()
            for (i in 0 until compsArr.length()) {
                val c = compsArr.optJSONObject(i) ?: continue
                val cid = c.optString("id", "").trim().lowercase()
                if (isSafeComponentId(cid)) compMap[cid] = c
            }
            if (!compMap.containsKey(target)) {
                throw IllegalArgumentException("Unknown component: $target")
            }
            val ordered = mutableListOf<String>()
            val visited = mutableSetOf<String>()
            val visiting = mutableSetOf<String>()
            fun visit(cid: String) {
                if (cid in visited) return
                if (!isSafeComponentId(cid) || !compMap.containsKey(cid)) {
                    throw IllegalStateException("Missing dependency component: $cid")
                }
                if (isInstalled(cid)) {
                    visited.add(cid)
                    return
                }
                if (!visiting.add(cid)) {
                    throw IllegalStateException("Circular component dependency detected at '$cid'")
                }
                val deps = compMap[cid]?.optJSONArray("dependsOn")
                if (deps != null) {
                    for (i in 0 until deps.length()) {
                        val dep = deps.optString(i, "").trim().lowercase()
                        if (dep.isNotEmpty()) visit(dep)
                    }
                }
                visiting.remove(cid)
                visited.add(cid)
                ordered.add(cid)
            }
            visit(target)
            return ordered
        }

        /**
         * Returns sorted IDs of currently installed components that depend on `componentId`.
         */
        fun findInstalledDependents(
            componentId: String,
            manifest: org.json.JSONObject,
            isInstalled: (String) -> Boolean
        ): List<String> {
            val target = componentId.trim().lowercase()
            val compsArr = manifest.optJSONArray("components") ?: return emptyList()
            val dependents = mutableListOf<String>()
            for (i in 0 until compsArr.length()) {
                val c = compsArr.optJSONObject(i) ?: continue
                val cid = c.optString("id", "").trim().lowercase()
                if (cid.isEmpty() || cid == target || !isInstalled(cid)) continue
                val deps = c.optJSONArray("dependsOn") ?: continue
                for (d in 0 until deps.length()) {
                    if (deps.optString(d, "").trim().lowercase() == target) {
                        dependents.add(cid)
                        break
                    }
                }
            }
            return dependents.sorted()
        }

        /**
         * Writes exact owned-file metadata atomically to `$PREFIX/var/lib/freecode/components/<id>.json`.
         */
        fun writeComponentOwnershipManifest(
            prefixDir: File,
            componentId: String,
            sha256: String,
            uncompressedBytes: Long,
            files: List<String>
        ): File {
            val cid = componentId.trim().lowercase()
            if (!isSafeComponentId(cid)) {
                throw IllegalArgumentException("Invalid component id: $componentId")
            }
            val dir = File(prefixDir, COMPONENT_MANIFEST_REL_DIR).apply { mkdirs() }
            val dst = File(dir, "$cid.json")
            val tmp = File(dir, "$cid.json.tmp")
            val safeFiles = files.filter { isSafePackRelPath(it) && !isProtectedDataPath(it) }
            val doc = org.json.JSONObject().apply {
                put("id", cid)
                put("sha256", sha256.trim().lowercase())
                put("uncompressedBytes", uncompressedBytes.coerceAtLeast(0L))
                put("installedAt", System.currentTimeMillis())
                put("files", org.json.JSONArray(safeFiles))
            }
            tmp.writeText(doc.toString(2) + "\n")
            if (!tmp.renameTo(dst)) {
                dst.writeText(doc.toString(2) + "\n")
                tmp.delete()
            }
            return dst
        }

        /**
         * Reads a component ownership manifest from `$PREFIX/var/lib/freecode/components/<id>.json`.
         */
        fun readComponentOwnershipManifest(prefixDir: File, componentId: String): org.json.JSONObject? {
            val cid = componentId.trim().lowercase()
            if (!isSafeComponentId(cid)) return null
            val f = File(prefixDir, "$COMPONENT_MANIFEST_REL_DIR/$cid.json")
            if (!f.exists() || !f.isFile) return null
            return runCatching { org.json.JSONObject(f.readText()) }.getOrNull()
        }

        /**
         * Safely removes only the owned files recorded in `<id>.json`, blocking removal when
         * dependent components remain installed and protecting database data paths.
         */
        fun removeOwnedComponentFiles(
            prefixDir: File,
            componentId: String,
            manifest: org.json.JSONObject? = null
        ): org.json.JSONObject {
            val cid = componentId.trim().lowercase()
            if (!isSafeComponentId(cid)) {
                return org.json.JSONObject()
                    .put("ok", false)
                    .put("id", cid)
                    .put("removed", false)
                    .put("error", "Invalid component id: $componentId")
            }
            if (manifest != null) {
                val blockedBy = findInstalledDependents(cid, manifest) { depId ->
                    readComponentOwnershipManifest(prefixDir, depId) != null
                }
                if (blockedBy.isNotEmpty()) {
                    return org.json.JSONObject().apply {
                        put("ok", false)
                        put("id", cid)
                        put("removed", false)
                        put("blockedBy", org.json.JSONArray(blockedBy))
                        put("error", "Cannot remove '$cid' while required by: ${blockedBy.joinToString(", ")}")
                    }
                }
            }
            val ownFile = File(prefixDir, "$COMPONENT_MANIFEST_REL_DIR/$cid.json")
            val own = readComponentOwnershipManifest(prefixDir, cid)
                ?: return org.json.JSONObject()
                    .put("ok", false)
                    .put("id", cid)
                    .put("removed", false)
                    .put("error", "Component '$cid' is not tracked as installed")

            val prefixCanon = prefixDir.canonicalPath
            val prefixCanonSep = if (prefixCanon.endsWith(File.separator)) prefixCanon else "$prefixCanon${File.separator}"
            val filesArr = own.optJSONArray("files") ?: org.json.JSONArray()
            var removedFiles = 0
            var freedBytes = 0L
            var skippedProtected = 0
            val parentDirs = linkedSetOf<File>()

            for (i in 0 until filesArr.length()) {
                val rel = filesArr.optString(i, "").trim()
                if (!isSafePackRelPath(rel) || isProtectedDataPath(rel)) {
                    skippedProtected++
                    continue
                }
                val target = File(prefixDir, rel)
                val parentCanon = runCatching { target.parentFile?.canonicalPath }.getOrNull() ?: continue
                if (parentCanon != prefixCanon && !parentCanon.startsWith(prefixCanonSep)) {
                    skippedProtected++
                    continue
                }
                val isLink = isSymlinkCompat(target)
                if (isLink || target.isFile) {
                    val sz = if (isLink) 0L else target.length().coerceAtLeast(0L)
                    if (runCatching { target.delete() }.getOrDefault(false)) {
                        removedFiles++
                        freedBytes += sz
                        target.parentFile?.let { parentDirs.add(it) }
                    }
                }
            }

            // Prune empty child directories bottom-up while preserving standard prefix roots
            val sortedDirs = parentDirs.sortedByDescending { it.absolutePath.length }
            for (startDir in sortedDirs) {
                var cur: File? = startDir
                while (cur != null) {
                    val curCanon = runCatching { cur.canonicalPath }.getOrNull() ?: break
                    if (curCanon == prefixCanon || !curCanon.startsWith(prefixCanonSep)) break
                    val relDir = curCanon.removePrefix(prefixCanonSep).replace('\\', '/')
                    if (relDir in PRESERVED_TOP_DIRS) break
                    val entries = cur.listFiles()
                    if (entries != null && entries.isEmpty()) {
                        if (!cur.delete()) break
                        cur = cur.parentFile
                    } else {
                        break
                    }
                }
            }

            ownFile.delete()
            return org.json.JSONObject().apply {
                put("ok", true)
                put("id", cid)
                put("removed", true)
                put("removedFiles", removedFiles)
                put("freedBytes", freedBytes)
                put("skippedProtected", skippedProtected)
            }
        }

        /**
         * Returns any required relative binary/file paths from `devserver-pack.json` schema v2
         * that are missing on disk or contain unsafe traversal characters.
         */
        fun missingRequiredPackBinaries(prefixDir: File, requiredRelPaths: List<String>): List<String> {
            val missing = mutableListOf<String>()
            for (rel in requiredRelPaths) {
                val clean = rel.trim()
                if (!isSafePackRelPath(clean)) {
                    missing.add(clean)
                    continue
                }
                if (!File(prefixDir, clean).exists()) {
                    missing.add(clean)
                }
            }
            return missing
        }

        /**
         * Rewrites hardcoded `/data/data/com.termux/files/usr/...` or `/usr/bin/env <cmd>` shebangs inside
         * `$PREFIX/bin` and `$PREFIX/lib/node_modules` so `npm`, `npx`, and globally installed Node/Python
         * MCP servers execute cleanly under `dev.freecode.app` without failing ENOENT on `/usr/bin/env`.
         */
        fun patchShebangsInPrefix(prefixDir: File) {
            val binDir = File(prefixDir, "bin")

            // Ensure `$PREFIX/bin/env` exists if scripts invoke `$PREFIX/bin/env node`
            val envBin = File(binDir, "env")
            if (!envBin.exists() && File(binDir, "sh").exists()) {
                runCatching {
                    envBin.writeText("#!${binDir.absolutePath}/sh\nexec \"$@\"\n")
                    Os.chmod(envBin.absolutePath, 493)
                }
            }

            fixEnvShebangsInDir(binDir, prefixDir)
            fixEnvShebangsInDir(File(prefixDir, "libexec"), prefixDir)
            fixEnvShebangsInDir(File(prefixDir, "lib/node_modules/.bin"), prefixDir)
            fixEnvShebangsInDir(File(prefixDir, "lib/node_modules/npm/bin"), prefixDir)
        }
    }
}
