package dev.freecode.app

import dev.freecode.app.core.AppUpdateManager
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.nio.file.Files

@RunWith(RobolectricTestRunner::class)
class AppUpdateManagerUnitTest {

    @Test
    fun semverParsingAndComparisonHandleNumericAndPreReleaseOrdering() {
        assertTrue(AppUpdateManager.isNewerVersion("v1.0.10", "v1.0.9"))
        assertFalse(AppUpdateManager.isNewerVersion("v1.0.9", "v1.0.10"))
        assertFalse(AppUpdateManager.isNewerVersion("v1.0.51", "1.0.51"))
        assertTrue(AppUpdateManager.isNewerVersion("v1.0.52-beta.2", "v1.0.52-beta.1"))
        assertTrue(AppUpdateManager.isNewerVersion("v1.0.52", "v1.0.52-beta.2"))
        assertFalse(AppUpdateManager.isNewerVersion("v1.0.52-beta.1", "v1.0.52"))
        assertTrue(AppUpdateManager.isNewerVersion("v2.0.0+build.5", "v1.9.9"))
        assertNull(AppUpdateManager.parseSemver("not-a-version"))
        assertFalse(AppUpdateManager.isNewerVersion("invalid", "1.0.0"))
    }

    @Test
    fun allowlistAcceptsOnlyHttpsGitHubReleaseHosts() {
        assertTrue(AppUpdateManager.isAllowedDownloadUrl("https://github.com/dzshowrav/FREE-CODE/releases/download/v1.0.52/app-release.apk"))
        assertTrue(AppUpdateManager.isAllowedDownloadUrl("https://objects.githubusercontent.com/some/path/app-release.apk"))
        assertTrue(AppUpdateManager.isAllowedDownloadUrl("https://release-assets.githubusercontent.com/file.apk"))
        assertFalse(AppUpdateManager.isAllowedDownloadUrl("http://github.com/dzshowrav/FREE-CODE/releases/download/v1.0.52/app-release.apk"))
        assertFalse(AppUpdateManager.isAllowedDownloadUrl("https://evil.example.com/app-release.apk"))
        assertFalse(AppUpdateManager.isAllowedDownloadUrl("https://github.com.evil.example/app-release.apk"))
    }

    @Test
    fun parseSha256DigestAndFileHashWorkAccurately() {
        val validHex = "a".repeat(64)
        assertEquals(validHex, AppUpdateManager.parseSha256Digest("sha256:$validHex"))
        assertEquals(validHex, AppUpdateManager.parseSha256Digest("SHA256:${validHex.uppercase()}"))
        assertNull(AppUpdateManager.parseSha256Digest("md5:1234"))
        assertNull(AppUpdateManager.parseSha256Digest("sha256:short"))

        val tmp = Files.createTempFile("fc-sha-test", ".bin").toFile()
        try {
            tmp.writeText("hello", Charsets.UTF_8)
            assertEquals(
                "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
                AppUpdateManager.sha256File(tmp)
            )
        } finally {
            tmp.delete()
        }
    }

    @Test
    fun selectBestReleaseIncludesPreReleasesSkipsDraftsAndUntrustedAssets() {
        val releases = JSONArray().apply {
            // Draft release should be ignored even if highest version
            put(JSONObject().apply {
                put("tag_name", "v9.0.0")
                put("draft", true)
                put("prerelease", false)
                put("assets", JSONArray().apply {
                    put(JSONObject().apply {
                        put("name", "app-release.apk")
                        put("browser_download_url", "https://github.com/dzshowrav/FREE-CODE/releases/download/v9.0.0/app-release.apk")
                        put("size", 100L)
                    })
                })
            })
            // Stable v1.0.51
            put(JSONObject().apply {
                put("tag_name", "v1.0.51")
                put("draft", false)
                put("prerelease", false)
                put("body", "Stable notes")
                put("assets", JSONArray().apply {
                    put(JSONObject().apply {
                        put("name", "app-release.apk")
                        put("browser_download_url", "https://github.com/dzshowrav/FREE-CODE/releases/download/v1.0.51/app-release.apk")
                        put("size", 120L)
                    })
                })
            })
            // Newer pre-release v1.0.52-beta.1 (MUST be picked because user requested all releases)
            put(JSONObject().apply {
                put("tag_name", "v1.0.52-beta.1")
                put("name", "v1.0.52 Beta 1")
                put("draft", false)
                put("prerelease", true)
                put("body", "## What's Changed\n* beta feature")
                put("assets", JSONArray().apply {
                    put(JSONObject().apply {
                        put("name", "app-release.apk")
                        put("browser_download_url", "https://github.com/dzshowrav/FREE-CODE/releases/download/v1.0.52-beta.1/app-release.apk")
                        put("size", 130L)
                        put("digest", "sha256:${"b".repeat(64)}")
                    })
                })
            })
            // Higher release with untrusted host asset should be ignored
            put(JSONObject().apply {
                put("tag_name", "v1.0.99")
                put("draft", false)
                put("prerelease", false)
                put("assets", JSONArray().apply {
                    put(JSONObject().apply {
                        put("name", "app-release.apk")
                        put("browser_download_url", "https://evil.example.com/app-release.apk")
                        put("size", 130L)
                    })
                })
            })
        }

        val best = AppUpdateManager.selectBestRelease(releases, "1.0.50")
        assertNotNull(best)
        assertEquals("1.0.52-beta.1", best!!.version)
        assertTrue(best.isPreRelease)
        assertEquals(130L, best.assetSize)
        assertEquals("b".repeat(64), best.assetSha256)
    }

    @Test
    fun shouldAutoCheckUsesLaunchDebounceSafely() {
        assertTrue(AppUpdateManager.shouldAutoCheck(0L, 1_000L))
        assertFalse(AppUpdateManager.shouldAutoCheck(10_000L, 20_000L, 30_000L))
        assertTrue(AppUpdateManager.shouldAutoCheck(10_000L, 45_000L, 30_000L))
    }

    @Test
    fun atomFallbackRateLimitMessageAndVaultTokenExtractionWorkSafely() {
        val atomXml = """
            <feed>
              <entry>
                <id>tag:github.com,2008:Repository/1/v1.0.53</id>
                <updated>2026-12-28T16:28:00Z</updated>
                <title>v1.0.53</title>
              </entry>
              <entry>
                <id>tag:github.com,2008:Repository/1/v1.0.54-beta.1</id>
                <updated>2026-12-28T18:00:00Z</updated>
                <title>v1.0.54 Beta 1</title>
              </entry>
              <entry>
                <id>tag:github.com,2008:Repository/1/not-a-tag</id>
                <title>Invalid</title>
              </entry>
            </feed>
        """.trimIndent()
        val best = AppUpdateManager.selectBestAtomRelease(atomXml, edition = "lite")
        assertNotNull(best)
        assertEquals("1.0.54-beta.1", best!!.version)
        assertTrue(best.isPreRelease)
        assertEquals(
            "https://github.com/dzshowrav/FREE-CODE/releases/download/v1.0.54-beta.1/FREE-CODE-LITE-v1.0.54-beta.1.apk",
            best.downloadUrl
        )
        assertEquals("FREE-CODE-HYBRID-v1.0.65.apk", AppUpdateManager.expectedAssetName("hybrid", "v1.0.65"))
        assertEquals("FREE-CODE-v1.0.65.apk", AppUpdateManager.expectedAssetName("full", "v1.0.65"))

        val tieredAssets = JSONArray().apply {
            put(JSONObject().apply {
                put("name", "FREE-CODE-LITE-v2.0.0.apk")
                put("size", 95_000_000L)
                put("browser_download_url", "https://github.com/dzshowrav/FREE-CODE/releases/download/v2.0.0/FREE-CODE-LITE-v2.0.0.apk")
            })
            put(JSONObject().apply {
                put("name", "FREE-CODE-HYBRID-v2.0.0.apk")
                put("size", 128_000_000L)
                put("browser_download_url", "https://github.com/dzshowrav/FREE-CODE/releases/download/v2.0.0/FREE-CODE-HYBRID-v2.0.0.apk")
            })
            put(JSONObject().apply {
                put("name", "FREE-CODE-v2.0.0.apk")
                put("size", 172_000_000L)
                put("browser_download_url", "https://github.com/dzshowrav/FREE-CODE/releases/download/v2.0.0/FREE-CODE-v2.0.0.apk")
            })
        }
        assertEquals("FREE-CODE-LITE-v2.0.0.apk", AppUpdateManager.selectReleaseApkAsset(tieredAssets, "lite", "v2.0.0")?.optString("name"))
        assertEquals("FREE-CODE-HYBRID-v2.0.0.apk", AppUpdateManager.selectReleaseApkAsset(tieredAssets, "hybrid", "v2.0.0")?.optString("name"))
        assertEquals("FREE-CODE-v2.0.0.apk", AppUpdateManager.selectReleaseApkAsset(tieredAssets, "full", "v2.0.0")?.optString("name"))
        val editions = AppUpdateManager.extractAvailableEditions(tieredAssets, "v2.0.0", "https://github.com/dzshowrav/FREE-CODE/releases/tag/v2.0.0")
        assertEquals(3, editions.length())
        assertTrue(editions.getJSONObject(1).getBoolean("available"))
        assertEquals(128_000_000L, editions.getJSONObject(1).getLong("assetSize"))

        val nowMs = 1_700_000_000_000L
        assertEquals(
            "GitHub rate limit reached. Try again in 15 min.",
            AppUpdateManager.formatRateLimitMessage("1700000900", nowMs)
        )
        assertEquals(
            "GitHub rate limit reached. Try again later.",
            AppUpdateManager.formatRateLimitMessage(null, nowMs)
        )

        val vault = JSONObject().apply {
            put("activeAccountId", "acc_1")
            put("accounts", JSONArray().apply {
                put(JSONObject().apply {
                    put("id", "acc_1")
                    put("token", "gho_example_token_value")
                })
            })
        }.toString()
        assertEquals("gho_example_token_value", AppUpdateManager.extractActiveGithubToken(vault))
        assertNull(AppUpdateManager.extractActiveGithubToken("""{"activeAccountId":null,"accounts":[]}"""))
        assertNull(AppUpdateManager.extractActiveGithubToken("not json"))
    }
}
