package dev.freecode.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import dev.freecode.app.core.BootstrapManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.nio.file.Files

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class BootstrapManagerUnitTest {

    @Test
    fun reportsNotBootstrappedOnCleanAppData() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val manager = BootstrapManager(ctx)
        assertFalse(manager.isBootstrapped())
        assertTrue(manager.workspaceDir.absolutePath.endsWith("/files/home/workspace"))
    }

    @Test
    fun configuresAptDpkgPkgAndPreservesExistingStatusDb() {
        val tmpRoot = File(System.getProperty("java.io.tmpdir"), "fcp").apply {
            deleteRecursively()
            mkdirs()
        }
        try {
            val dataDir = tmpRoot
            val prefixDir = File(dataDir, "files/usr").apply { mkdirs() }
            val homeDir = File(dataDir, "files/home").apply { mkdirs() }
            val binDir = File(prefixDir, "bin").apply { mkdirs() }
            File(binDir, "sh").writeText("#!/system/bin/sh\n")
            File(binDir, "bash").writeText("#!/system/bin/sh\n")

            // Verify exact 41-byte dpkg, 48-byte bash.bashrc & 44-byte profile NUL-padded lengths
            val oldBytes = "/data/data/com.termux/files/usr/etc/dpkg\u0000".toByteArray(Charsets.UTF_8)
            val prodNew = "/data/data/dev.freecode.app/f/etc/dpkg\u0000\u0000\u0000".toByteArray(Charsets.UTF_8)
            assertEquals(41, oldBytes.size)
            assertEquals(41, prodNew.size)

            val oldBashRc = "/data/data/com.termux/files/usr/etc/bash.bashrc\u0000".toByteArray(Charsets.UTF_8)
            val prodBashRc = "/data/data/dev.freecode.app/f/etc/bash.bashrc\u0000\u0000\u0000".toByteArray(Charsets.UTF_8)
            assertEquals(48, oldBashRc.size)
            assertEquals(48, prodBashRc.size)

            val oldBashProfile = "/data/data/com.termux/files/usr/etc/profile\u0000".toByteArray(Charsets.UTF_8)
            val prodBashProfile = "/data/data/dev.freecode.app/f/etc/profile\u0000\u0000\u0000".toByteArray(Charsets.UTF_8)
            assertEquals(44, oldBashProfile.size)
            assertEquals(44, prodBashProfile.size)

            // Seed pre-existing dpkg status record -> MUST NOT be wiped!
            val statusDb = File(prefixDir, "var/lib/dpkg/status").apply { parentFile?.mkdirs() }
            statusDb.writeText("Package: bash\nStatus: install ok installed\n\n")

            // Seed mock dpkg & bash ELF binaries containing compiled-in com.termux paths
            val mockDpkg = File(binDir, "dpkg")
            val header = byteArrayOf(0x7f, 'E'.code.toByte(), 'L'.code.toByte(), 'F'.code.toByte(), 0, 0)
            mockDpkg.writeBytes(header + oldBytes + byteArrayOf(1, 2, 3))

            val mockBash = File(binDir, "bash")
            val origBashBytes = header + oldBashRc + byteArrayOf(0x00) + oldBashProfile + byteArrayOf(4, 5)
            mockBash.writeBytes(origBashBytes)

            // Seed mock apt-key script with hardcoded com.termux paths + mock gpgv binary
            val mockAptKey = File(binDir, "apt-key")
            mockAptKey.writeText("#!/data/data/com.termux/files/usr/bin/sh\nTRUSTEDPARTS=\"/data/data/com.termux/files/usr/etc/apt/trusted.gpg.d\"\n")
            File(binDir, "gpgv").writeText("#!/system/bin/sh\n")

            // Seed stale sources.list with unsigned https line -> MUST be repaired!
            val sourcesFile = File(prefixDir, "etc/apt/sources.list").apply { parentFile?.mkdirs() }
            sourcesFile.writeText("deb https://packages-cf.termux.dev/apt/termux-main/ stable main\n")

            // Seed mock pkg script with in-body Termux references
            val origPkg = File(binDir, "pkg")
            origPkg.writeText("#!/data/data/com.termux/files/usr/bin/bash\n. /data/data/com.termux/files/usr/bin/helper\n")

            val health = BootstrapManager.ensurePackageManagerReady(prefixDir, homeDir, dataDir, "x86_64")
            assertTrue("Expected package manager ready: ${health.detail}", health.ready)
            assertTrue(health.aptKeyOk)
            assertTrue(health.bashPatched)
            assertEquals("x86_64", health.arch)
            assertEquals(1, health.dpkgPatchedCount)
            assertEquals(1, health.dpkgTotalCount)

            // Verify apt.conf correctness (Dir::Etc::main != Dir::Etc::sourcelist, Dir::Bin::apt-key, gpgv)
            val aptConf = File(prefixDir, "etc/apt/apt.conf").readText()
            assertTrue(aptConf.contains("APT::Architecture \"x86_64\""))
            assertTrue(aptConf.contains("Acquire::https::CaInfo"))
            assertTrue(aptConf.contains("DPkg::Path"))
            assertTrue(aptConf.contains("Dir::Bin::apt-key \"${prefixDir.absolutePath}/bin/apt-key\""))
            assertTrue(aptConf.contains("Dir::Bin::gzip \"${prefixDir.absolutePath}/bin/gzip\""))
            assertTrue(aptConf.contains("Dir::Etc::trustedparts \"${prefixDir.absolutePath}/etc/apt/trusted.gpg.d/\""))
            assertTrue(aptConf.contains("Apt::Key::gpgvcommand \"${prefixDir.absolutePath}/bin/gpgv\""))
            assertTrue(aptConf.contains("Dir::State::extended_states \"${prefixDir.absolutePath}/var/lib/apt/extended_states\""))
            assertTrue(aptConf.contains("Dir::Etc \"${prefixDir.absolutePath}/etc/apt/\""))
            assertTrue(aptConf.contains("Dir::Etc::main \"${prefixDir.absolutePath}/etc/apt/apt.conf-local\""))
            assertTrue(aptConf.contains("Dir::Etc::preferences \"${prefixDir.absolutePath}/etc/apt/preferences\""))
            assertTrue(aptConf.contains("Dir::Etc::preferencesparts \"${prefixDir.absolutePath}/etc/apt/preferences.d/\""))
            assertTrue(aptConf.contains("Dir::Etc::sourcelist \"${prefixDir.absolutePath}/etc/apt/sources.list\""))

            // Verify apt-key body rewritten & backup saved
            assertFalse(mockAptKey.readText().contains("/data/data/com.termux/files/usr"))
            assertTrue(File(binDir, "apt-key.freecode-orig").exists())

            // Verify stale sources.list was repaired
            assertTrue(sourcesFile.readText().contains("[trusted=yes]"))

            // Verify bash binary length preserved & SYS_BASHRC/SYS_PROFILE patched
            assertEquals(origBashBytes.size, mockBash.readBytes().size)
            val bashStr = String(mockBash.readBytes(), Charsets.ISO_8859_1)
            assertFalse(bashStr.contains("/data/data/com.termux/files/usr/etc/bash.bashrc"))
            assertFalse(bashStr.contains("/data/data/com.termux/files/usr/etc/profile"))
            assertTrue(File(dataDir, "f/etc/bash.bashrc").exists())
            assertTrue(File(dataDir, "f/etc/profile").exists())

            // Verify existing dpkg status was preserved
            assertTrue(statusDb.readText().contains("Package: bash"))

            // Verify dpkg binary length preserved & old pattern removed (idempotent)
            assertEquals((header + oldBytes + byteArrayOf(1, 2, 3)).size, mockDpkg.readBytes().size)
            assertFalse(String(mockDpkg.readBytes(), Charsets.ISO_8859_1).contains("/data/data/com.termux/files/usr/etc/dpkg"))

            // Verify pkg.termux-orig body rewritten & freecode-pkg wrapper surfaces apt-get errors
            val savedOrig = File(binDir, "pkg.termux-orig").readText()
            assertFalse(savedOrig.contains("/data/data/com.termux/files/usr"))
            val fcPkgText = File(binDir, "freecode-pkg").readText()
            assertTrue(fcPkgText.contains("relocate_deb"))
            assertTrue(fcPkgText.contains("fc-apt-err.log"))
            assertTrue(fcPkgText.contains("99-freecode.ini"))
            assertTrue(fcPkgText.contains("PHP_INI_SCAN_DIR"))
            assertTrue(fcPkgText.contains("install|add|reinstall"))
            assertTrue(fcPkgText.contains("md5sums"))
            assertTrue(fcPkgText.contains("#!/usr/bin/env "))
            assertTrue(File(prefixDir, "var/lock").isDirectory)
            assertTrue(File(prefixDir, "tmp/fc-exec-cache").isDirectory)

            // Verify freecode-shell exports PREFIX, HOME, TMPDIR, APT_CONFIG, DPKG_ADMINDIR, GIT_EXEC_PATH, BROWSER & unsets LD_PRELOAD
            BootstrapManager.ensureFreecodeShell(prefixDir, homeDir)
            val fcShellText = File(binDir, "freecode-shell").readText()
            assertTrue(fcShellText.contains("export PREFIX="))
            assertTrue(fcShellText.contains("export HOME="))
            assertTrue(fcShellText.contains("export TMPDIR="))
            assertTrue(fcShellText.contains("export APT_CONFIG="))
            assertTrue(fcShellText.contains("export DPKG_ADMINDIR="))
            assertTrue(fcShellText.contains("export GIT_EXEC_PATH="))
            assertTrue(fcShellText.contains("export BROWSER="))
            assertTrue(fcShellText.contains("unset LD_PRELOAD"))

            // Verify native clipboard, browser & noexec-safe shims replace Termux:API & am.apk (prevents exit 134 SIGABRT)
            for (shim in listOf("termux-clipboard-set", "termux-clipboard-get", "termux-open-url", "termux-open", "xdg-open", "fc-run-exec")) {
                val f = File(binDir, shim)
                assertTrue("Expected shim $shim to exist", f.exists())
                val txt = f.readText()
                assertTrue("Expected shim $shim marker", txt.contains("FREE-CODE native shim"))
                val codeOnly = txt.lineSequence().filterNot { it.trimStart().startsWith("#") }.joinToString("\n")
                assertFalse("Shim $shim must not call termux-api", codeOnly.contains("libexec/termux-api"))
                assertFalse("Shim $shim must not call am.apk", codeOnly.contains("am.apk"))
            }
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun buildSourcesListPrefersSignedKeyringOnlyWhenAptKeyAndGpgvReady() {
        val tmpRoot = Files.createTempDirectory("fc-src-test").toFile()
        try {
            val (fallbackLine, fallbackSigned) = BootstrapManager.buildSourcesListLine(tmpRoot)
            assertFalse(fallbackSigned)
            assertTrue(fallbackLine.contains("[trusted=yes]"))

            val keyring = File(tmpRoot, "etc/apt/trusted.gpg.d/termux-keyring.gpg")
            keyring.parentFile?.mkdirs()
            keyring.writeBytes(byteArrayOf(1, 2, 3, 4))

            // Without apt-key & gpgv -> MUST fall back to [trusted=yes]
            val (noToolsLine, noToolsSigned) = BootstrapManager.buildSourcesListLine(tmpRoot)
            assertFalse(noToolsSigned)
            assertTrue(noToolsLine.contains("[trusted=yes]"))

            // With unclean apt-key -> MUST fall back to [trusted=yes]
            val binDir = File(tmpRoot, "bin").apply { mkdirs() }
            val aptKey = File(binDir, "apt-key")
            aptKey.writeText("#!/data/data/com.termux/files/usr/bin/sh\n")
            File(binDir, "gpgv").writeText("#!/system/bin/sh\n")
            val (dirtyLine, dirtySigned) = BootstrapManager.buildSourcesListLine(tmpRoot)
            assertFalse(dirtySigned)
            assertTrue(dirtyLine.contains("[trusted=yes]"))

            // With clean apt-key + gpgv + keyring -> uses signed-by!
            aptKey.writeText("#!${binDir.absolutePath}/sh\n")
            val (signedLine, isSigned) = BootstrapManager.buildSourcesListLine(tmpRoot)
            assertTrue(isSigned)
            assertTrue(signedLine.contains("signed-by=${keyring.absolutePath}"))
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun resolvesPrimaryHomeSdCardAndDownloadsPaths() {
        val ext = "/storage/emulated/0"
        assertEquals(
            "$ext/Projects/my-app",
            BootstrapManager.resolveExternalStorageDocId(
                "com.android.externalstorage.documents",
                "primary:Projects/my-app",
                ext
            )
        )
        assertEquals(
            "$ext/Documents/notes",
            BootstrapManager.resolveExternalStorageDocId(
                "com.android.externalstorage.documents",
                "home:notes",
                ext
            )
        )
        assertEquals(
            "/storage/1234-5678/code",
            BootstrapManager.resolveExternalStorageDocId(
                "com.android.externalstorage.documents",
                "1234-5678:code",
                ext,
                checkExists = { it == "/storage/1234-5678/code" }
            )
        )
        assertEquals(
            "$ext/Download/archive",
            BootstrapManager.resolveExternalStorageDocId(
                "com.android.providers.downloads.documents",
                "raw:$ext/Download/archive",
                ext
            )
        )
    }

    @Test
    fun envGuideIncludesActiveRootStorageStatusAndRestrictedNote() {
        val tmpRoot = Files.createTempDirectory("fc-env-test").toFile()
        try {
            val prefix = File(tmpRoot, "usr").apply { mkdirs() }
            val home = File(tmpRoot, "home").apply { mkdirs() }
            val ws = File(tmpRoot, "my-custom-root").apply { mkdirs() }
            val envFile = BootstrapManager.ensureRuntimeEnvironmentGuide(
                prefixDir = prefix,
                homeDir = home,
                workspaceDir = ws,
                storageGranted = true,
                storageReadable = true,
                storageWritable = true,
                sdCardRoots = listOf("/storage/ABCD-1234"),
                runtimeMode = BootstrapManager.RUNTIME_MODE_VIRTUAL
            )
            val txt = envFile.readText()
            assertTrue(txt.contains("Active root workspace: `${ws.absolutePath}`"))
            assertTrue(txt.contains("Storage permission: `granted` (readable=`true`, writable=`true`)"))
            assertTrue(txt.contains("/storage/ABCD-1234"))
            assertTrue(txt.contains("OS-restricted"))
            assertTrue(txt.contains("token-optimizer"))
            assertTrue(txt.contains("Shell runtime mode: `virtual-termux`"))
            assertTrue(txt.contains("freecode-vterm"))
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun virtualTermuxPathMappingAndBindArgsWorkCleanly() {
        val realPrefix = "/data/data/dev.freecode.app/files/usr"
        val realHome = "/data/data/dev.freecode.app/files/home"
        assertEquals(
            BootstrapManager.TERMUX_VIRTUAL_PREFIX,
            BootstrapManager.mapHostToVirtualPath(realPrefix, realPrefix, realHome)
        )
        assertEquals(
            "${BootstrapManager.TERMUX_VIRTUAL_PREFIX}/bin/php",
            BootstrapManager.mapHostToVirtualPath("$realPrefix/bin/php", realPrefix, realHome)
        )
        assertEquals(
            "${BootstrapManager.TERMUX_VIRTUAL_HOME}/workspace",
            BootstrapManager.mapHostToVirtualPath("$realHome/workspace", realPrefix, realHome)
        )
        // Prefix boundary guard: `/home2` must NOT be rewritten
        assertEquals(
            "/data/data/dev.freecode.app/files/home2/app",
            BootstrapManager.mapHostToVirtualPath("/data/data/dev.freecode.app/files/home2/app", realPrefix, realHome)
        )
        // Shared storage stays verbatim
        assertEquals(
            "/storage/emulated/0/Download/gbazar-laravel",
            BootstrapManager.mapHostToVirtualPath("/storage/emulated/0/Download/gbazar-laravel", realPrefix, realHome)
        )

        val binds = BootstrapManager.buildProotBindArgs(
            realPrefix = realPrefix,
            realHome = realHome,
            sdCards = listOf("/storage/1234-5678", "/storage/missing-sd"),
            pathExists = { it in setOf("/dev", "/proc", "/system", "/linkerconfig", "/data/misc/apexdata", "/storage/emulated/0", "/storage/1234-5678") }
        )
        assertTrue(binds.contains("$realPrefix:${BootstrapManager.TERMUX_VIRTUAL_PREFIX}"))
        assertTrue(binds.contains("$realHome:${BootstrapManager.TERMUX_VIRTUAL_HOME}"))
        assertTrue(binds.contains("/storage/emulated/0:/storage/emulated/0"))
        assertTrue(binds.contains("/storage/1234-5678:/storage/1234-5678"))
        assertFalse(binds.contains("/storage/missing-sd:/storage/missing-sd"))
        assertFalse(binds.contains("/vendor:/vendor"))
        // SELinux-restricted Android 12+ dirs must never be bound unconditionally
        assertFalse(binds.contains("/linkerconfig:/linkerconfig"))
        assertFalse(binds.contains("/data/misc/apexdata:/data/misc/apexdata"))
    }

    @Test
    fun ensureFreecodeVtermWritesLauncherWithGuardsAndBridgePassthrough() {
        val tmpRoot = Files.createTempDirectory("fc-vterm-test").toFile()
        try {
            val prefix = File(tmpRoot, "usr").apply { mkdirs() }
            val home = File(tmpRoot, "home").apply { mkdirs() }
            val vterm = BootstrapManager.ensureFreecodeVterm(prefix, home, emptyList())
            assertTrue(vterm.exists())
            assertTrue(vterm.canExecute())
            val script = vterm.readText()
            assertTrue(script.contains("FREECODE_IN_PROOT"))
            assertTrue(script.contains("PROOT_TMP_DIR"))
            assertTrue(script.contains("PROOT_LOADER"))
            assertTrue(script.contains("PROOT_LOADER_32"))
            assertTrue(script.contains("libexec/proot/loader"))
            assertTrue(script.contains("ENV_BIN="))
            assertTrue(script.contains("VIRT_PREFIX/bin/env"))
            assertTrue(script.contains("FREECODE_PROOT_NO_SECCOMP"))
            assertTrue(script.contains("FREECODE_ANDROID_BRIDGE"))
            assertTrue(script.contains("FREECODE_ACTIVE_ROOT"))
            assertTrue(script.contains(BootstrapManager.TERMUX_VIRTUAL_PREFIX))
            assertTrue(script.contains(BootstrapManager.TERMUX_VIRTUAL_HOME))
            assertFalse(script.contains("/linkerconfig"))
            assertFalse(script.contains("/data/misc/apexdata"))
            assertTrue(File(prefix, "etc/freecode-vterm.bashrc").exists())
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun ensurePhpSandboxCompatWrapsElfAndRestoresCleanly() {
        val tmpRoot = Files.createTempDirectory("fc-php-compat").toFile()
        try {
            val prefix = File(tmpRoot, "usr").apply { mkdirs() }
            val home = File(tmpRoot, "home").apply { mkdirs() }
            val binDir = File(prefix, "bin").apply { mkdirs() }
            val phpBin = File(binDir, "php")
            val elfBytes = byteArrayOf(0x7f, 'E'.code.toByte(), 'L'.code.toByte(), 'F'.code.toByte(), 2, 1, 1, 0)
            phpBin.writeBytes(elfBytes)

            assertTrue(BootstrapManager.ensurePhpSandboxCompat(prefix, home))
            val iniFile = File(prefix, "etc/php/conf.d/99-freecode.ini")
            assertTrue(iniFile.exists())
            val iniText = iniFile.readText()
            assertTrue(iniText.contains("opcache.lockfile_path = \"${prefix.absolutePath}/tmp\""))
            assertTrue(iniText.contains("sys_temp_dir = \"${prefix.absolutePath}/tmp\""))
            assertTrue(iniText.contains("session.save_path = \"${prefix.absolutePath}/tmp\""))

            val wrapperText = phpBin.readText()
            assertTrue(wrapperText.contains("# FREE-CODE PHP native-fast wrapper"))
            assertTrue(wrapperText.contains("LD_LIBRARY_PATH=\"${prefix.absolutePath}/lib\""))
            assertTrue(wrapperText.contains("PHP_INI_SCAN_DIR="))
            assertTrue(File(binDir, "php.fc-real").exists())

            // Idempotent re-run must keep real ELF intact
            assertTrue(BootstrapManager.ensurePhpSandboxCompat(prefix, home))
            assertTrue(elfBytes.contentEquals(File(binDir, "php.fc-real").readBytes()))

            // Restoring stock PHP puts original ELF bytes back
            assertTrue(BootstrapManager.restoreStockPhpIfWrapped(prefix))
            assertFalse(File(binDir, "php.fc-real").exists())
            assertTrue(elfBytes.contentEquals(phpBin.readBytes()))
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun restoreStockDpkgIfBackedUpRestoresExecutableBinaries() {
        val tmpRoot = Files.createTempDirectory("fc-dpkg-restore").toFile()
        try {
            val binDir = File(tmpRoot, "usr/bin").apply { mkdirs() }
            val stockBytes = byteArrayOf(0x7f, 0x45, 0x4c, 0x46, 1, 2, 3)
            val patchedBytes = byteArrayOf(0x7f, 0x45, 0x4c, 0x46, 9, 9, 9)
            File(binDir, "dpkg.bak").writeBytes(stockBytes)
            File(binDir, "dpkg").writeBytes(patchedBytes)
            val count = BootstrapManager.restoreStockDpkgIfBackedUp(File(tmpRoot, "usr"))
            assertEquals(1, count)
            assertTrue(stockBytes.contentEquals(File(binDir, "dpkg").readBytes()))
            assertTrue(File(binDir, "dpkg").canExecute())
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun ensureFreecodePromptAndLsProvisionBothModesAndCleanOrder() {
        val tmpRoot = Files.createTempDirectory("fc-prompt-ls-test").toFile()
        try {
            val prefix = File(tmpRoot, "usr").apply { mkdirs() }
            val home = File(tmpRoot, "home").apply { mkdirs() }
            File(prefix, "bin").mkdirs()

            BootstrapManager.ensureFreecodeShell(prefix, home)
            BootstrapManager.ensureFreecodeVterm(prefix, home, emptyList())

            val promptFile = File(prefix, "etc/freecode-prompt.sh")
            val lsHelper = File(prefix, "bin/freecode-ls")
            assertTrue(promptFile.exists())
            assertTrue(lsHelper.exists())
            assertTrue(lsHelper.canExecute())

            val promptScript = promptFile.readText()
            assertTrue(promptScript.contains("""\[\033["""))
            assertTrue(promptScript.contains("--no-optional-locks"))
            assertTrue(promptScript.contains("terminal-style.json"))
            assertTrue(promptScript.contains("freecode-ls --all"))
            assertTrue(promptScript.contains("freecode-ls --grid"))
            assertTrue(promptScript.contains("p=\"\${p##*/}\""))
            assertTrue(promptScript.contains("PS1='freecode:\\W \\$ '"))

            val nativeRc = File(prefix, "etc/freecode.bashrc").readText()
            val vtermRc = File(prefix, "etc/freecode-vterm.bashrc").readText()
            assertTrue(nativeRc.contains("freecode-prompt.sh"))
            assertTrue(vtermRc.contains("freecode-prompt.sh"))

            val lsScript = lsHelper.readText()
            assertTrue(lsScript.contains("_lsd_args=(--group-dirs=first)"))
            assertTrue(lsScript.contains("--blocks name,size,date"))
            assertTrue(lsScript.contains("exec lsd"))
            assertTrue(lsScript.contains("exec ls"))
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun terminalStyleReadWriteIsAtomicAndPreservesDefaults() {
        val tmpRoot = Files.createTempDirectory("fc-tstyle-test").toFile()
        try {
            val home = File(tmpRoot, "home").apply { mkdirs() }
            val defaults = BootstrapManager.readTerminalStyle(home)
            assertEquals("powerline", defaults.promptStyle)
            assertTrue(defaults.nerdFontIcons)
            assertTrue(defaults.cleanLs)

            val saved = BootstrapManager.writeTerminalStyle(
                homeDir = home,
                promptStyle = "classic",
                nerdFontIcons = false,
                cleanLs = true
            )
            assertTrue(saved.exists())
            val reloaded = BootstrapManager.readTerminalStyle(home)
            assertEquals("classic", reloaded.promptStyle)
            assertFalse(reloaded.nerdFontIcons)
            assertTrue(reloaded.cleanLs)
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun fixEnvShebangsInDirRewritesScriptsSkipsElfAndSmartNpxWraps() {
        val tmpRoot = Files.createTempDirectory("fc-shebang-test").toFile()
        try {
            val prefix = File(tmpRoot, "usr").apply { mkdirs() }
            val home = File(tmpRoot, "home").apply { mkdirs() }
            val binDir = File(prefix, "bin").apply { mkdirs() }

            val jsScript = File(binDir, "mcp-demo")
            jsScript.writeText("#!/usr/bin/env node\nconsole.log('ok')\n")
            val elfFile = File(binDir, "native-elf")
            val elfBytes = byteArrayOf(0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0)
            elfFile.writeBytes(elfBytes)

            val patchedCount = BootstrapManager.fixEnvShebangsInDir(binDir, prefix)
            assertEquals(1, patchedCount)
            assertTrue(jsScript.readText().startsWith("#!${binDir.absolutePath}/node\n"))
            assertTrue(elfBytes.contentEquals(elfFile.readBytes()))

            val npxBin = BootstrapManager.ensureSmartNpxWrapper(prefix, home)
            assertTrue(npxBin.exists())
            assertTrue(npxBin.canExecute())
            val npxText = npxBin.readText()
            assertTrue(npxText.contains("npm_config_loglevel"))
            assertTrue(npxText.contains("npm_config_script_shell"))
            assertTrue(npxText.contains("_npx"))
            assertTrue(File(binDir, "freecode-npx-shell").exists())
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun devServerPackPathAndIdempotencyGuardsWork() {
        assertTrue(BootstrapManager.isSafePackRelPath("packages/apache2_2.4.63.deb"))
        assertTrue(BootstrapManager.isSafePackRelPath("dbui/adminer.php"))
        assertTrue(BootstrapManager.isSafePackRelPath("dbui/phpmyadmin.tar.gz"))
        assertFalse(BootstrapManager.isSafePackRelPath(""))
        assertFalse(BootstrapManager.isSafePackRelPath("/etc/passwd"))
        assertFalse(BootstrapManager.isSafePackRelPath("../escape.deb"))
        assertFalse(BootstrapManager.isSafePackRelPath("packages/../../escape.deb"))
        assertFalse(BootstrapManager.isSafePackRelPath("packages\\win.deb"))
        assertFalse(BootstrapManager.isSafePackRelPath("packages/a;rm.deb"))

        val sha = "a".repeat(64)
        assertTrue(BootstrapManager.shouldSkipDevServerPack(sha, sha))
        assertTrue(BootstrapManager.shouldSkipDevServerPack(sha.uppercase(), sha))
        assertFalse(BootstrapManager.shouldSkipDevServerPack(sha, "b".repeat(64)))
        assertFalse(BootstrapManager.shouldSkipDevServerPack(sha, null))
        assertFalse(BootstrapManager.shouldSkipDevServerPack("", ""))

        assertTrue(BootstrapManager.isValidSolidPackFormat("tar.zst"))
        assertTrue(BootstrapManager.isValidSolidPackFormat("tar.xz"))
        assertTrue(BootstrapManager.isValidSolidPackFormat("tar.gz"))
        assertFalse(BootstrapManager.isValidSolidPackFormat("zip"))
        assertFalse(BootstrapManager.isValidSolidPackFormat("../tar.zst"))

        val prefix = File.createTempFile("fc-pack-check-", "").apply { delete(); mkdirs() }
        try {
            val httpd = File(prefix, "bin/httpd").apply { parentFile?.mkdirs(); writeText("ok") }
            assertTrue(httpd.exists())
            assertTrue(BootstrapManager.missingRequiredPackBinaries(prefix, listOf("bin/httpd")).isEmpty())
            assertEquals(
                listOf("bin/nginx", "../evil"),
                BootstrapManager.missingRequiredPackBinaries(prefix, listOf("bin/httpd", "bin/nginx", "../evil"))
            )
        } finally {
            prefix.deleteRecursively()
        }
    }

    @Test
    fun modularV3ComponentDepsOwnershipAndSafeRemovalWork() {
        assertTrue(BootstrapManager.isSafeComponentId("shared-libs"))
        assertTrue(BootstrapManager.isSafeComponentId("php-core"))
        assertFalse(BootstrapManager.isSafeComponentId("../evil"))
        assertFalse(BootstrapManager.isSafeComponentId("PHP_CORE"))
        assertFalse(BootstrapManager.isSafeComponentId(""))

        // Protected DB data & user workspace paths must never be overwritten or removed
        assertTrue(BootstrapManager.isProtectedDataPath("var/lib/mysql/app/users.ibd"))
        assertTrue(BootstrapManager.isProtectedDataPath("var/lib/postgresql/data/PG_VERSION"))
        assertTrue(BootstrapManager.isProtectedDataPath("var/lib/redis/dump.rdb"))
        assertTrue(BootstrapManager.isProtectedDataPath("var/lib/valkey/dump.rdb"))
        assertTrue(BootstrapManager.isProtectedDataPath("var/lib/mongodb/WiredTiger"))
        assertTrue(BootstrapManager.isProtectedDataPath("var/lib/surreal/data.db"))
        assertTrue(BootstrapManager.isProtectedDataPath("var/lib/freecode/components/nginx.json"))
        assertTrue(BootstrapManager.isProtectedDataPath("home/workspace/app/index.php"))
        assertFalse(BootstrapManager.isProtectedDataPath("bin/nginx"))
        assertFalse(BootstrapManager.isProtectedDataPath("share/freecode-devserver/dbui/adminer/index.php"))

        val manifest = org.json.JSONObject(
            """
            {
              "schemaVersion": 3,
              "components": [
                { "id": "shared-libs", "dependsOn": [] },
                { "id": "php-core", "dependsOn": ["shared-libs"] },
                { "id": "adminer", "dependsOn": ["php-core"] },
                { "id": "nginx", "dependsOn": ["shared-libs"] }
              ]
            }
            """.trimIndent()
        )

        // Dependency resolution pulls missing transitive deps in order
        assertEquals(
            listOf("shared-libs", "php-core", "adminer"),
            BootstrapManager.resolveComponentInstallOrder("adminer", manifest) { false }
        )
        assertEquals(
            listOf("adminer"),
            BootstrapManager.resolveComponentInstallOrder("adminer", manifest) { it in setOf("shared-libs", "php-core") }
        )

        // Cycle guard throws cleanly
        val cyclic = org.json.JSONObject(
            """
            {
              "schemaVersion": 3,
              "components": [
                { "id": "a", "dependsOn": ["b"] },
                { "id": "b", "dependsOn": ["a"] }
              ]
            }
            """.trimIndent()
        )
        var threwCycle = false
        try {
            BootstrapManager.resolveComponentInstallOrder("a", cyclic) { false }
        } catch (_: IllegalStateException) {
            threwCycle = true
        }
        assertTrue("Expected circular dependency exception", threwCycle)

        // Ownership tracking + dependent refcount block + protected DB file preservation
        val prefix = Files.createTempDirectory("fc-mod-v3-test").toFile()
        try {
            val sharedSo = File(prefix, "lib/libpcre2.so").apply { parentFile?.mkdirs(); writeText("shared-so") }
            val nginxBin = File(prefix, "bin/nginx").apply { parentFile?.mkdirs(); writeText("nginx-bin") }
            val nginxCfg = File(prefix, "etc/nginx/sub/site.conf").apply { parentFile?.mkdirs(); writeText("server {}") }
            val dbFile = File(prefix, "var/lib/mysql/prod/data.ibd").apply { parentFile?.mkdirs(); writeText("IMPORTANT-DB") }

            BootstrapManager.writeComponentOwnershipManifest(
                prefixDir = prefix,
                componentId = "shared-libs",
                sha256 = "a".repeat(64),
                uncompressedBytes = 9L,
                files = listOf("lib/libpcre2.so")
            )
            // Verify writeComponentOwnershipManifest strips protected & traversal paths at write time
            BootstrapManager.writeComponentOwnershipManifest(
                prefixDir = prefix,
                componentId = "nginx",
                sha256 = "b".repeat(64),
                uncompressedBytes = 18L,
                files = listOf("bin/nginx", "etc/nginx/sub/site.conf", "var/lib/mysql/prod/data.ibd", "../escape")
            )
            val savedNginx = BootstrapManager.readComponentOwnershipManifest(prefix, "nginx")!!
            assertEquals(2, savedNginx.getJSONArray("files").length())

            // Also inject a tampered ownership JSON directly on disk to prove removeOwnedComponentFiles defends independently!
            val tamperedFile = File(prefix, "${BootstrapManager.COMPONENT_MANIFEST_REL_DIR}/nginx.json")
            tamperedFile.writeText(
                """
                {
                  "id": "nginx",
                  "sha256": "${"b".repeat(64)}",
                  "uncompressedBytes": 18,
                  "files": ["bin/nginx", "etc/nginx/sub/site.conf", "var/lib/mysql/prod/data.ibd", "../escape"]
                }
                """.trimIndent()
            )

            // Removing shared-libs MUST be blocked while nginx is installed
            val blocked = BootstrapManager.removeOwnedComponentFiles(prefix, "shared-libs", manifest)
            assertFalse(blocked.getBoolean("ok"))
            assertEquals("nginx", blocked.getJSONArray("blockedBy").getString(0))
            assertTrue(sharedSo.exists())

            // Removing nginx deletes ONLY owned non-protected files & keeps DB + shared-libs + top-level bin/
            val removed = BootstrapManager.removeOwnedComponentFiles(prefix, "nginx", manifest)
            assertTrue(removed.getBoolean("ok"))
            assertTrue(removed.getBoolean("removed"))
            assertEquals(2, removed.getInt("removedFiles"))
            assertEquals(2, removed.getInt("skippedProtected"))
            assertFalse(nginxBin.exists())
            assertFalse(nginxCfg.exists())
            assertFalse(File(prefix, "etc/nginx/sub").exists())
            assertTrue(File(prefix, "bin").exists())
            assertTrue(dbFile.exists())
            assertTrue(sharedSo.exists())
            assertTrue(BootstrapManager.readComponentOwnershipManifest(prefix, "nginx") == null)

            // Now that zero dependents remain, shared-libs CAN be removed safely
            val removedShared = BootstrapManager.removeOwnedComponentFiles(prefix, "shared-libs", manifest)
            assertTrue(removedShared.getBoolean("ok"))
            assertFalse(sharedSo.exists())
        } finally {
            prefix.deleteRecursively()
        }
    }
}
