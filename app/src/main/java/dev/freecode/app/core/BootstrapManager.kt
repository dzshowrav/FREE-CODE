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
            val links = listOf(
                "shared" to shared,
                "downloads" to File(shared, Environment.DIRECTORY_DOWNLOADS),
                "dcim" to File(shared, Environment.DIRECTORY_DCIM),
                "pictures" to File(shared, Environment.DIRECTORY_PICTURES),
                "music" to File(shared, Environment.DIRECTORY_MUSIC),
                "movies" to File(shared, Environment.DIRECTORY_MOVIES),
                "documents" to File(shared, Environment.DIRECTORY_DOCUMENTS)
            )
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

    fun ensureRuntimeEnvironmentGuide(): File =
        ensureRuntimeEnvironmentGuide(prefixDir, homeDir, workspaceDir)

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

        fun ensureRuntimeEnvironmentGuide(prefixDir: File, homeDir: File, workspaceDir: File): File {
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
                |## Paths
                |- Prefix (`${'$'}PREFIX`): `${prefixDir.absolutePath}`
                |- Home (`${'$'}HOME`): `${homeDir.absolutePath}`
                |- Default workspace: `${workspaceDir.absolutePath}`
                |- Shared device storage: `/storage/emulated/0` (also symlinked at `${homeDir.absolutePath}/storage`)
                |- Shell wrapper: `${prefixDir.absolutePath}/bin/freecode-shell` (avoid `bash -l`)
                |
                |## Currently Detected Tools
                |$toolLines
                |
                |## Android Quirks & Limits (Important)
                |- `/usr/bin/env` does **not** exist on Android. Invoke scripts via `node <script>`, `python3 <script>`, or rewrite shebangs to `${prefixDir.absolutePath}/bin/...`.
                |- Do **not** assume Docker, systemd, or native X11/Wayland GUI apps work locally. Use remote servers or GitHub Actions CI for heavy builds (Gradle/APK/Docker).
                |- Never hardcode `/data/data/com.termux/...` paths — always use `${'$'}PREFIX` (`${prefixDir.absolutePath}`) and `${'$'}HOME` (`${homeDir.absolutePath}`).
                |
                |## Rich Diagrams & Interactive UI
                |- Use ` ```mermaid ` fences for flowcharts, sequence, class, state, or ER diagrams (rendered inline with Source/Diagram toggle).
                |- Use ` ```freecode-ui ` fences with declarative XML tags (`Card`, `Stack`, `Grid`, `RadioCards`, `CheckboxGroup`, `Slider`, `Toggle`, `Select`, `Input`, `Button`, `Table`, `BarChart`, `LineChart`, `FolderTree`, `ArchFlow`, `GeoCard`, `Tabs`, `Callout`) for interactive pickers or calculators.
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
                |  printf '\033[38;5;208mFREE-CODE\033[0m local shell ready (%s)\n' "${'$'}PWD"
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
