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

            // Verify exact 41-byte dev.freecode.app NUL-padded replacement length
            val oldBytes = "/data/data/com.termux/files/usr/etc/dpkg\u0000".toByteArray(Charsets.UTF_8)
            val prodNew = "/data/data/dev.freecode.app/f/etc/dpkg\u0000\u0000\u0000".toByteArray(Charsets.UTF_8)
            assertEquals(41, oldBytes.size)
            assertEquals(41, prodNew.size)

            // Seed pre-existing dpkg status record -> MUST NOT be wiped!
            val statusDb = File(prefixDir, "var/lib/dpkg/status").apply { parentFile?.mkdirs() }
            statusDb.writeText("Package: bash\nStatus: install ok installed\n\n")

            // Seed mock dpkg binary containing exact 41-byte com.termux cfg path
            val mockDpkg = File(binDir, "dpkg")
            val header = byteArrayOf(0x7f, 'E'.code.toByte(), 'L'.code.toByte(), 'F'.code.toByte(), 0, 0)
            mockDpkg.writeBytes(header + oldBytes + byteArrayOf(1, 2, 3))

            // Seed mock pkg script with in-body Termux references
            val origPkg = File(binDir, "pkg")
            origPkg.writeText("#!/data/data/com.termux/files/usr/bin/bash\n. /data/data/com.termux/files/usr/bin/helper\n")

            val health = BootstrapManager.ensurePackageManagerReady(prefixDir, homeDir, dataDir, "x86_64")
            assertTrue("Expected package manager ready: ${health.detail}", health.ready)
            assertEquals("x86_64", health.arch)
            assertEquals(1, health.dpkgPatchedCount)
            assertEquals(1, health.dpkgTotalCount)

            // Verify apt.conf correctness (Dir::Etc::main != Dir::Etc::sourcelist)
            val aptConf = File(prefixDir, "etc/apt/apt.conf").readText()
            assertTrue(aptConf.contains("APT::Architecture \"x86_64\""))
            assertTrue(aptConf.contains("Acquire::https::CaInfo"))
            assertTrue(aptConf.contains("DPkg::Path"))
            assertTrue(aptConf.contains("Dir::Etc::main \"${prefixDir.absolutePath}/etc/apt/apt.conf-local\""))
            assertTrue(aptConf.contains("Dir::Etc::sourcelist \"${prefixDir.absolutePath}/etc/apt/sources.list\""))

            // Verify existing dpkg status was preserved
            assertTrue(statusDb.readText().contains("Package: bash"))

            // Verify dpkg binary length preserved & old pattern removed (idempotent)
            assertEquals((header + oldBytes + byteArrayOf(1, 2, 3)).size, mockDpkg.readBytes().size)
            assertFalse(String(mockDpkg.readBytes(), Charsets.ISO_8859_1).contains("/data/data/com.termux/files/usr/etc/dpkg"))

            // Verify pkg.termux-orig body rewritten & freecode-pkg wrapper created
            val savedOrig = File(binDir, "pkg.termux-orig").readText()
            assertFalse(savedOrig.contains("/data/data/com.termux/files/usr"))
            assertTrue(File(binDir, "freecode-pkg").readText().contains("relocate_deb"))

            // Verify freecode-shell exports APT_CONFIG, DPKG_ADMINDIR, GIT_EXEC_PATH & unsets LD_PRELOAD
            BootstrapManager.ensureFreecodeShell(prefixDir, homeDir)
            val fcShellText = File(binDir, "freecode-shell").readText()
            assertTrue(fcShellText.contains("export APT_CONFIG="))
            assertTrue(fcShellText.contains("export DPKG_ADMINDIR="))
            assertTrue(fcShellText.contains("export GIT_EXEC_PATH="))
            assertTrue(fcShellText.contains("unset LD_PRELOAD"))
        } finally {
            tmpRoot.deleteRecursively()
        }
    }

    @Test
    fun buildSourcesListPrefersSignedKeyringWhenPresent() {
        val tmpRoot = Files.createTempDirectory("fc-src-test").toFile()
        try {
            val (fallbackLine, fallbackSigned) = BootstrapManager.buildSourcesListLine(tmpRoot)
            assertFalse(fallbackSigned)
            assertTrue(fallbackLine.contains("[trusted=yes]"))

            val keyring = File(tmpRoot, "etc/apt/trusted.gpg.d/termux-keyring.gpg")
            keyring.parentFile?.mkdirs()
            keyring.writeBytes(byteArrayOf(1, 2, 3, 4))
            val (signedLine, isSigned) = BootstrapManager.buildSourcesListLine(tmpRoot)
            assertTrue(isSigned)
            assertTrue(signedLine.contains("signed-by=${keyring.absolutePath}"))
        } finally {
            tmpRoot.deleteRecursively()
        }
    }
}
