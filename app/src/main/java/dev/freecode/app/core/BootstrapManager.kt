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

    fun isBootstrapped(): Boolean {
        val bash = File(prefixDir, "bin/bash")
        val node = File(prefixDir, "bin/node")
        val proot = File(prefixDir, "bin/proot")
        val server = File(prefixDir, "lib/freecode-opencode/opencode-server.mjs")
        val wasm = File(prefixDir, "lib/freecode-opencode/photon_rs_bg.wasm")
        val launcher = File(prefixDir, "bin/freecode-opencode")
        return bash.exists() && node.exists() && proot.exists() && server.exists() && wasm.exists() && launcher.exists() && runtimeMarker.exists()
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
            sdCardRoots = sdCards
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
        if (embeddedUsr.exists()) {
            mergeDirectory(embeddedUsr, prefixDir)
        }
        unpackDir.deleteRecursively()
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

        val execWrapper = File(binDir, "fc-exec")
        execWrapper.writeText(
            """
            |#!${prefixDir.absolutePath}/bin/sh
            |export PREFIX="${prefixDir.absolutePath}"
            |export HOME="${homeDir.absolutePath}"
            |export TMPDIR="${prefixDir.absolutePath}/tmp"
            |export LD_LIBRARY_PATH="${prefixDir.absolutePath}/lib"
            |export PATH="${prefixDir.absolutePath}/bin:/system/bin:/system/xbin"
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
            |if [ -x "${prefixDir.absolutePath}/bin/proot" ]; then
            |  exec "${prefixDir.absolutePath}/bin/proot" -b "${prefixDir.absolutePath}:/data/data/com.termux/files/usr" -b "${homeDir.absolutePath}:/data/data/com.termux/files/home" "$@"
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
        if (npmBin.exists() && npxBin.exists() && npmCli.exists()) return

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
                    npxBin.writeText("#!${nodeAbs}\nrequire('../lib/node_modules/npm/bin/npx-cli.js');\n")
                    Os.chmod(npxBin.absolutePath, 493)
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
                |Dir::State::status "$p/var/lib/dpkg/status";
                |Dir::Cache "$p/var/cache/apt/";
                |Dir::Cache::archives "$p/var/cache/apt/archives/";
                |Dir::Etc::main "$p/etc/apt/apt.conf-local";
                |Dir::Etc::parts "$p/etc/apt/apt.conf.d/";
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
                |  grep -rlI "^#!/usr/bin/env node" "${'$'}ROOT/bin" 2>/dev/null | while IFS= read -r NBIN; do
                |    sed -i '1s|^#!/usr/bin/env node|#!'"$p"'/bin/node|' "${'$'}NBIN" 2>/dev/null || true
                |  done
                |  # Copy relocated tree into ${'$'}PREFIX
                |  cp -af "${'$'}ROOT"/. "$p/" 2>/dev/null || cp -a "${'$'}ROOT"/* "$p/"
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
                |  install|add)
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
                "tmp/stage",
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

            // Rewrite hardcoded Termux paths inside $PREFIX/bin/apt-key BEFORE writing sources.list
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

            // Provision relocating freecode-pkg, smart pkg wrapper & native clipboard/browser CLI shims
            ensureFreecodePkgTools(prefixDir, homeDir, dataDir)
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
            sdCardRoots: List<String> = emptyList()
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
                |- Shell wrapper: `${prefixDir.absolutePath}/bin/freecode-shell` (avoid `bash -l`)
                |- Package manager: `pkg` / `freecode-pkg` (`update`, `install`, `remove`, `search`, `list-installed`) — safely relocates Termux `.deb` packages into `${'$'}PREFIX` with symlink/shebang rewrite & `dpkg` DB tracking.
                |
                |## Currently Detected Tools
                |$toolLines
                |
                |## Android Quirks & Limits (Important)
                |- `/usr/bin/env` does **not** exist on Android. Invoke scripts via `node <script>`, `python3 <script>`, or rewrite shebangs to `${prefixDir.absolutePath}/bin/...`.
                |- Do **not** assume Docker, systemd, or native X11/Wayland GUI apps work locally. Use remote servers or GitHub Actions CI for heavy builds (Gradle/APK/Docker).
                |- Never hardcode `/data/data/com.termux/...` paths — always use `${'$'}PREFIX` (`${prefixDir.absolutePath}`) and `${'$'}HOME` (`${homeDir.absolutePath}`).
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
                |if [ -f "${homeDir.absolutePath}/.freecode_bashrc" ]; then
                |  . "${homeDir.absolutePath}/.freecode_bashrc"
                |fi
                |if [ -n "${'$'}PS1" ] && [ -z "${'$'}FREECODE_BANNER_SHOWN" ]; then
                |  export FREECODE_BANNER_SHOWN=1
                |  _FC_TOOLS=""
                |  for _t in node git php python3 gh; do
                |    command -v "${'$'}_t" >/dev/null 2>&1 && _FC_TOOLS="${'$'}_FC_TOOLS ${'$'}_t"
                |  done
                |  printf '\033[38;5;208m╭─ FREE-CODE\033[0m \033[38;5;244m%s\033[0m\n' "${'$'}PWD"
                |  printf '\033[38;5;208m╰─\033[0m ready:%s\n' "${'$'}{_FC_TOOLS:- sh}"
                |  unset _FC_TOOLS _t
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
        }

        /**
         * Rewrites hardcoded `/data/data/com.termux/files/usr/...` or `/usr/bin/env <cmd>` shebangs inside
         * `$PREFIX/bin` and `$PREFIX/lib/node_modules` so `npm`, `npx`, and globally installed Node/Python
         * MCP servers execute cleanly under `dev.freecode.app` without failing ENOENT on `/usr/bin/env`.
         */
        fun patchShebangsInPrefix(prefixDir: File) {
            val binDir = File(prefixDir, "bin")
            val dirs = listOf(binDir, File(prefixDir, "lib/node_modules/.bin"))
            val termuxBinPrefix = "#!/data/data/com.termux/files/usr/bin/"
            val localBinPrefix = "#!${binDir.absolutePath}/"

            // Ensure `$PREFIX/bin/env` exists if scripts invoke `$PREFIX/bin/env node`
            val envBin = File(binDir, "env")
            if (!envBin.exists() && File(binDir, "sh").exists()) {
                runCatching {
                    envBin.writeText("#!${binDir.absolutePath}/sh\nexec \"$@\"\n")
                    Os.chmod(envBin.absolutePath, 493)
                }
            }

            // Rewrite npm/npx symlinks if they point with broken /usr/bin/env
            val candidateFiles = ArrayList<File>()
            dirs.forEach { d ->
                d.listFiles()?.forEach { f -> candidateFiles.add(f) }
            }
            listOf(
                File(prefixDir, "lib/node_modules/npm/bin/npm-cli.js"),
                File(prefixDir, "lib/node_modules/npm/bin/npx-cli.js")
            ).forEach { if (it.exists()) candidateFiles.add(it) }

            for (file in candidateFiles) {
                runCatching {
                    val resolved = file.canonicalFile
                    if (!resolved.exists() || !resolved.isFile || resolved.length() > 512_000L) return@runCatching
                    val text = resolved.readText()
                    if (!text.startsWith("#!")) return@runCatching
                    val newlineIdx = text.indexOf('\n')
                    val firstLine = if (newlineIdx == -1) text else text.substring(0, newlineIdx)
                    val rest = if (newlineIdx == -1) "" else text.substring(newlineIdx)
                    val newFirstLine = when {
                        firstLine.startsWith(termuxBinPrefix) ->
                            localBinPrefix + firstLine.removePrefix(termuxBinPrefix)
                        firstLine.startsWith("#!/usr/bin/env ") -> {
                            val cmd = firstLine.removePrefix("#!/usr/bin/env ").trim()
                            if (cmd.startsWith("node")) "#!${binDir.absolutePath}/node"
                            else "#!${binDir.absolutePath}/env $cmd"
                        }
                        else -> firstLine
                    }
                    if (newFirstLine != firstLine) {
                        resolved.writeText(newFirstLine + rest)
                        Os.chmod(resolved.absolutePath, 493)
                    }
                }
            }
        }
    }
}
