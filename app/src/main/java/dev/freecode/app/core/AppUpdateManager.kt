package dev.freecode.app.core

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.os.StatFs
import android.provider.Settings
import android.util.Log
import androidx.core.content.FileProvider
import dev.freecode.app.BuildConfig
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Bulletproof GitHub-Releases-powered In-App Self-Updater (next18.md Phase 1).
 *
 * - Checks ALL non-draft releases (stable + pre-release) on every app launch using ETag
 *   (`If-None-Match` -> `304 Not Modified` costs 0 GitHub API rate-limit quota) plus a 30s
 *   debounce against rapid activity recreations.
 * - Downloads resumable `.part` APKs strictly from allowlisted HTTPS GitHub hosts with
 *   `StatFs` free-space checks.
 * - Performs triple verification before install: exact size, SHA-256 digest, and Android
 *   `PackageInfo` + signing-certificate SHA-256 match.
 */
class AppUpdateManager(
    private val context: Context,
    private val onStateChanged: ((JSONObject) -> Unit)? = null
) {
    private val prefs by lazy {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }
    private val executor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "fc-app-updater").apply { isDaemon = true }
    }
    private val cancelRequested = AtomicBoolean(false)
    private val downloadActive = AtomicBoolean(false)
    private val checkActive = AtomicBoolean(false)

    private val updatesDir: File
        get() = File(context.cacheDir, "updates").apply { mkdirs() }
    private val apkFile: File
        get() = File(updatesDir, APK_FILE_NAME)
    private val partFile: File
        get() = File(updatesDir, "$APK_FILE_NAME.part")

    @Volatile
    private var lastProgressEmitAt = 0L

    @Volatile
    private var pendingInstallAfterPermission = false

    @Volatile
    private var state: UpdateSnapshot = loadPersistedState()

    data class Semver(
        val major: Int,
        val minor: Int,
        val patch: Int,
        val preRelease: List<String> = emptyList()
    ) : Comparable<Semver> {
        override fun compareTo(other: Semver): Int {
            if (major != other.major) return major.compareTo(other.major)
            if (minor != other.minor) return minor.compareTo(other.minor)
            if (patch != other.patch) return patch.compareTo(other.patch)
            if (preRelease.isEmpty() && other.preRelease.isEmpty()) return 0
            if (preRelease.isEmpty()) return 1
            if (other.preRelease.isEmpty()) return -1
            val maxLen = maxOf(preRelease.size, other.preRelease.size)
            for (i in 0 until maxLen) {
                if (i >= preRelease.size) return -1
                if (i >= other.preRelease.size) return 1
                val a = preRelease[i]
                val b = other.preRelease[i]
                if (a == b) continue
                val aNum = a.toLongOrNull()
                val bNum = b.toLongOrNull()
                return when {
                    aNum != null && bNum != null -> aNum.compareTo(bNum)
                    aNum != null -> -1
                    bNum != null -> 1
                    else -> a.compareTo(b)
                }
            }
            return 0
        }
    }

    data class ReleaseCandidate(
        val tagName: String,
        val version: String,
        val releaseName: String,
        val releaseUrl: String,
        val publishedAt: String,
        val changelog: String,
        val isPreRelease: Boolean,
        val assetName: String,
        val assetSize: Long,
        val assetSha256: String?,
        val downloadUrl: String,
        val availableEditionsJson: String = "[]"
    )

    private data class UpdateSnapshot(
        val status: String = STATUS_IDLE,
        val currentVersion: String = BuildConfig.FREECODE_VERSION_NAME.ifBlank { BuildConfig.VERSION_NAME ?: "1.0.0" },
        val currentEdition: String = normalizeEdition(BuildConfig.APP_EDITION),
        val targetEdition: String = "",
        val availableEditionsJson: String = "[]",
        val latestVersion: String = "",
        val releaseName: String = "",
        val releaseUrl: String = "",
        val publishedAt: String = "",
        val changelog: String = "",
        val isPreRelease: Boolean = false,
        val assetName: String = "",
        val assetSize: Long = 0L,
        val assetSha256: String = "",
        val downloadUrl: String = "",
        val downloadedBytes: Long = 0L,
        val speedBytesPerSec: Long = 0L,
        val etaSeconds: Long = -1L,
        val lastCheckedAt: Long = 0L,
        val autoCheck: Boolean = true,
        val skippedVersion: String = "",
        val cachedApkVersion: String = "",
        val cachedApkSize: Long = 0L,
        val canInstallUnknownApps: Boolean = true,
        val error: String? = null,
        val errorCode: String? = null
    ) {
        fun toJson(): JSONObject = JSONObject().apply {
            put("status", status)
            put("currentVersion", currentVersion)
            put("currentEdition", currentEdition)
            put("targetEdition", targetEdition)
            put("availableEditions", runCatching { JSONArray(availableEditionsJson) }.getOrElse { JSONArray() })
            put("latestVersion", latestVersion)
            put("releaseName", releaseName)
            put("releaseUrl", releaseUrl)
            put("publishedAt", publishedAt)
            put("changelog", changelog)
            put("isPreRelease", isPreRelease)
            put("assetName", assetName)
            put("assetSize", assetSize)
            put("assetSha256", assetSha256)
            put("downloadUrl", downloadUrl)
            put("downloadedBytes", downloadedBytes)
            put("speedBytesPerSec", speedBytesPerSec)
            put("etaSeconds", etaSeconds)
            put("lastCheckedAt", lastCheckedAt)
            put("autoCheck", autoCheck)
            put("skippedVersion", skippedVersion)
            put("cachedApkVersion", cachedApkVersion)
            put("cachedApkSize", cachedApkSize)
            put("canInstallUnknownApps", canInstallUnknownApps)
            if (!error.isNullOrBlank()) put("error", error) else put("error", JSONObject.NULL)
            if (!errorCode.isNullOrBlank()) put("errorCode", errorCode) else put("errorCode", JSONObject.NULL)
        }
    }

    private fun currentVersionName(): String {
        return BuildConfig.FREECODE_VERSION_NAME.ifBlank {
            BuildConfig.VERSION_NAME ?: "1.0.0"
        }.trim().removePrefix("v").removePrefix("V")
    }

    private fun canRequestInstalls(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching { context.packageManager.canRequestPackageInstalls() }.getOrDefault(false)
        } else {
            true
        }
    }

    private fun loadPersistedState(): UpdateSnapshot {
        val current = currentVersionName()
        val cachedVer = prefs.getString("cached_apk_version", "").orEmpty()
        val cachedExists = apkFile.exists() && apkFile.length() > 0L
        val effectiveCachedVer = if (cachedExists && cachedVer.isNotBlank()) cachedVer else ""
        val effectiveCachedSize = if (cachedExists && effectiveCachedVer.isNotBlank()) apkFile.length() else 0L
        val latest = prefs.getString("latest_version", "").orEmpty()
        val hasNewer = latest.isNotBlank() && isNewerVersion(latest, current)
        val initialStatus = when {
            hasNewer && effectiveCachedVer == latest -> STATUS_READY_TO_INSTALL
            hasNewer -> STATUS_AVAILABLE
            latest.isNotBlank() -> STATUS_UP_TO_DATE
            else -> STATUS_IDLE
        }
        return UpdateSnapshot(
            status = initialStatus,
            currentVersion = current,
            currentEdition = currentEdition(),
            targetEdition = prefs.getString("target_edition", "").orEmpty(),
            availableEditionsJson = prefs.getString("available_editions_json", "[]").orEmpty().ifBlank { "[]" },
            latestVersion = latest,
            releaseName = prefs.getString("release_name", "").orEmpty(),
            releaseUrl = prefs.getString("release_url", "").orEmpty(),
            publishedAt = prefs.getString("published_at", "").orEmpty(),
            changelog = prefs.getString("changelog", "").orEmpty(),
            isPreRelease = prefs.getBoolean("is_prerelease", false),
            assetName = prefs.getString("asset_name", "").orEmpty(),
            assetSize = prefs.getLong("asset_size", 0L),
            assetSha256 = prefs.getString("asset_sha256", "").orEmpty(),
            downloadUrl = prefs.getString("download_url", "").orEmpty(),
            downloadedBytes = if (effectiveCachedSize > 0L) effectiveCachedSize else if (partFile.exists()) partFile.length() else 0L,
            lastCheckedAt = prefs.getLong("last_checked_at", 0L),
            autoCheck = prefs.getBoolean("auto_check", true),
            skippedVersion = prefs.getString("skipped_version", "").orEmpty(),
            cachedApkVersion = effectiveCachedVer,
            cachedApkSize = effectiveCachedSize,
            canInstallUnknownApps = canRequestInstalls()
        )
    }

    private fun savePersistedMeta(snap: UpdateSnapshot, etag: String? = null, lastAttemptAt: Long? = null) {
        val edit = prefs.edit()
            .putString("target_edition", snap.targetEdition)
            .putString("available_editions_json", snap.availableEditionsJson)
            .putString("latest_version", snap.latestVersion)
            .putString("release_name", snap.releaseName)
            .putString("release_url", snap.releaseUrl)
            .putString("published_at", snap.publishedAt)
            .putString("changelog", snap.changelog)
            .putBoolean("is_prerelease", snap.isPreRelease)
            .putString("asset_name", snap.assetName)
            .putLong("asset_size", snap.assetSize)
            .putString("asset_sha256", snap.assetSha256)
            .putString("download_url", snap.downloadUrl)
            .putLong("last_checked_at", snap.lastCheckedAt)
            .putBoolean("auto_check", snap.autoCheck)
            .putString("skipped_version", snap.skippedVersion)
            .putString("cached_apk_version", snap.cachedApkVersion)
        if (etag != null) edit.putString("etag", etag)
        if (lastAttemptAt != null) edit.putLong("last_attempt_at", lastAttemptAt)
        edit.apply()
    }

    private fun updateState(next: UpdateSnapshot, forceEmit: Boolean = true, persist: Boolean = false, etag: String? = null, lastAttemptAt: Long? = null) {
        val enriched = next.copy(
            currentVersion = currentVersionName(),
            currentEdition = currentEdition(),
            canInstallUnknownApps = canRequestInstalls()
        )
        state = enriched
        if (persist) {
            savePersistedMeta(enriched, etag = etag, lastAttemptAt = lastAttemptAt)
        }
        val now = System.currentTimeMillis()
        if (forceEmit || (now - lastProgressEmitAt) >= PROGRESS_THROTTLE_MS) {
            lastProgressEmitAt = now
            runCatching { onStateChanged?.invoke(enriched.toJson()) }
        }
    }

    fun getStateJson(): JSONObject {
        val fresh = state.copy(
            currentVersion = currentVersionName(),
            canInstallUnknownApps = canRequestInstalls()
        )
        state = fresh
        return fresh.toJson()
    }

    fun setAutoCheck(enabled: Boolean): JSONObject {
        updateState(state.copy(autoCheck = enabled), forceEmit = true, persist = true)
        return getStateJson()
    }

    fun skipVersion(version: String): JSONObject {
        val clean = version.trim().removePrefix("v").removePrefix("V")
        updateState(state.copy(skippedVersion = clean), forceEmit = true, persist = true)
        return getStateJson()
    }

    fun clearSkippedVersion(): JSONObject {
        updateState(state.copy(skippedVersion = ""), forceEmit = true, persist = true)
        return getStateJson()
    }

    fun clearCache(): JSONObject {
        cancelRequested.set(true)
        runCatching { if (apkFile.exists()) apkFile.delete() }
        runCatching { if (partFile.exists()) partFile.delete() }
        val nextStatus = if (state.latestVersion.isNotBlank() && isNewerVersion(state.latestVersion, currentVersionName())) {
            STATUS_AVAILABLE
        } else if (state.latestVersion.isNotBlank()) {
            STATUS_UP_TO_DATE
        } else {
            STATUS_IDLE
        }
        updateState(
            state.copy(
                status = nextStatus,
                cachedApkVersion = "",
                cachedApkSize = 0L,
                downloadedBytes = 0L,
                speedBytesPerSec = 0L,
                etaSeconds = -1L,
                error = null,
                errorCode = null
            ),
            forceEmit = true,
            persist = true
        )
        return getStateJson()
    }

    /**
     * Deletes stale cached APK files once the app has already been updated to that version or newer.
     */
    fun cleanupIfAlreadyInstalled() {
        val cachedVer = prefs.getString("cached_apk_version", "").orEmpty()
        val current = currentVersionName()
        if (cachedVer.isNotBlank() && !isNewerVersion(cachedVer, current)) {
            runCatching { if (apkFile.exists()) apkFile.delete() }
            runCatching { if (partFile.exists()) partFile.delete() }
            val clearedSkipped = if (state.skippedVersion.isNotBlank() && !isNewerVersion(state.skippedVersion, current)) {
                ""
            } else {
                state.skippedVersion
            }
            updateState(
                state.copy(
                    status = STATUS_UP_TO_DATE,
                    targetEdition = "",
                    cachedApkVersion = "",
                    cachedApkSize = 0L,
                    downloadedBytes = 0L,
                    skippedVersion = clearedSkipped,
                    error = null,
                    errorCode = null
                ),
                forceEmit = true,
                persist = true
            )
        }
    }

    /**
     * Returns current edition metadata (`lite`, `hybrid`, or `full`), pre-bundled pack contents
     * from `assets/devserver/devserver-pack.json`, and available APK assets from the latest release.
     */
    fun getEditionInfoJson(): JSONObject {
        val curEd = currentEdition()
        var bundled = JSONArray()
        var dbUi = JSONArray()
        runCatching {
            val raw = context.assets.open("devserver/devserver-pack.json").bufferedReader().use { it.readText() }
            if (raw.isNotBlank()) {
                val pack = JSONObject(raw)
                bundled = pack.optJSONArray("bundled") ?: JSONArray()
                dbUi = pack.optJSONArray("dbUi") ?: JSONArray()
            }
        }
        val available = runCatching { JSONArray(state.availableEditionsJson) }.getOrElse { JSONArray() }
        return JSONObject().apply {
            put("currentEdition", curEd)
            put("currentVersion", currentVersionName())
            put("latestVersion", state.latestVersion)
            put("bundled", bundled)
            put("dbUi", dbUi)
            put("availableEditions", available)
        }
    }

    /**
     * Initiates an in-place edition switch (`lite`, `hybrid`, or `full`) using the exact same
     * triple-verified download and signing-cert install pipeline (same applicationId, zero data loss).
     */
    fun switchEdition(targetEditionRaw: String): Boolean {
        val target = targetEditionRaw.trim().lowercase()
        if (target !in VALID_EDITIONS) {
            updateState(
                state.copy(
                    status = STATUS_ERROR,
                    error = "Unsupported edition: $targetEditionRaw",
                    errorCode = "invalid_edition"
                ),
                forceEmit = true,
                persist = false
            )
            return false
        }
        if (downloadActive.get() || checkActive.get()) return false
        val available = runCatching { JSONArray(state.availableEditionsJson) }.getOrElse { JSONArray() }
        var matched: JSONObject? = null
        for (i in 0 until available.length()) {
            val item = available.optJSONObject(i) ?: continue
            if (item.optString("edition", "").equals(target, ignoreCase = true) && item.optBoolean("available", false)) {
                matched = item
                break
            }
        }
        if (matched == null) {
            val label = target.replaceFirstChar { it.uppercase() }
            updateState(
                state.copy(
                    status = STATUS_ERROR,
                    error = "$label edition APK is not published in the latest release yet.",
                    errorCode = "edition_unavailable"
                ),
                forceEmit = true,
                persist = false
            )
            return false
        }
        val nextAssetName = matched.optString("assetName", "").trim()
        val nextUrl = matched.optString("downloadUrl", "").trim()
        val nextSize = matched.optLong("assetSize", 0L)
        val nextSha = matched.optString("assetSha256", "").trim()
        if (nextAssetName.isEmpty() || !isAllowedDownloadUrl(nextUrl)) {
            updateState(
                state.copy(
                    status = STATUS_ERROR,
                    error = "Invalid download URL for $target edition.",
                    errorCode = "invalid_url"
                ),
                forceEmit = true,
                persist = false
            )
            return false
        }
        if (state.assetName != nextAssetName) {
            runCatching { if (partFile.exists()) partFile.delete() }
            runCatching { if (apkFile.exists()) apkFile.delete() }
        }
        updateState(
            state.copy(
                status = STATUS_AVAILABLE,
                targetEdition = target,
                assetName = nextAssetName,
                assetSize = nextSize,
                assetSha256 = nextSha,
                downloadUrl = nextUrl,
                downloadedBytes = if (partFile.exists()) partFile.length() else 0L,
                cachedApkVersion = "",
                cachedApkSize = 0L,
                speedBytesPerSec = 0L,
                etaSeconds = -1L,
                error = null,
                errorCode = null
            ),
            forceEmit = true,
            persist = true
        )
        return downloadUpdate()
    }

    /**
     * Checks GitHub Releases API asynchronously for all non-draft releases (stable + pre-release).
     * Automatic launch checks respect `autoCheck` and a tiny 30s rapid-recreate debounce.
     */
    fun checkForUpdates(manual: Boolean): JSONObject {
        if (!manual && !state.autoCheck) {
            return getStateJson()
        }
        if (downloadActive.get() || checkActive.get()) {
            return getStateJson()
        }
        val now = System.currentTimeMillis()
        val lastAttempt = prefs.getLong("last_attempt_at", 0L)
        if (!manual && !shouldAutoCheck(lastAttempt, now)) {
            return getStateJson()
        }
        if (!checkActive.compareAndSet(false, true)) {
            return getStateJson()
        }

        val prevStatus = state.status
        updateState(
            state.copy(
                status = STATUS_CHECKING,
                error = null,
                errorCode = null
            ),
            forceEmit = true,
            persist = false
        )

        executor.execute {
            try {
                runCheckBlocking(manual = manual, prevStatus = prevStatus)
            } finally {
                checkActive.set(false)
            }
        }
        return getStateJson()
    }

    private fun runCheckBlocking(manual: Boolean, prevStatus: String) {
        val now = System.currentTimeMillis()
        val authToken = readActiveGithubToken()
        var conn: HttpURLConnection? = null
        try {
            val savedEtag = prefs.getString("etag", "").orEmpty()
            var code = 0
            var activeConn: HttpURLConnection? = null

            // Try authenticated first (5,000 req/hr); if stale token gets 401, retry unauthenticated once.
            val attempts = if (!authToken.isNullOrBlank()) listOf(authToken, null) else listOf(null)
            for (token in attempts) {
                activeConn?.disconnect()
                val nextConn = (URL(RELEASES_API_URL).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 12_000
                    readTimeout = 15_000
                    requestMethod = "GET"
                    setRequestProperty("Accept", "application/vnd.github+json")
                    setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
                    setRequestProperty("User-Agent", "FREE-CODE-Android/${currentVersionName()}")
                    if (!token.isNullOrBlank()) {
                        setRequestProperty("Authorization", "Bearer $token")
                    }
                    // Always send saved ETag when available so 304 Not Modified costs 0 quota even while up_to_date.
                    if (savedEtag.isNotBlank()) {
                        setRequestProperty("If-None-Match", savedEtag)
                    }
                }
                activeConn = nextConn
                code = nextConn.responseCode
                if (code != HttpURLConnection.HTTP_UNAUTHORIZED || token.isNullOrBlank()) {
                    break
                }
            }
            conn = activeConn ?: throw IllegalStateException("Could not open update connection")

            if (code == HttpURLConnection.HTTP_NOT_MODIFIED) {
                val current = currentVersionName()
                val hasNewer = state.latestVersion.isNotBlank() && isNewerVersion(state.latestVersion, current)
                val cachedReady = hasNewer && state.cachedApkVersion == state.latestVersion && apkFile.exists()
                val nextStatus = when {
                    cachedReady -> STATUS_READY_TO_INSTALL
                    hasNewer -> STATUS_AVAILABLE
                    else -> STATUS_UP_TO_DATE
                }
                updateState(
                    state.copy(
                        status = nextStatus,
                        lastCheckedAt = now,
                        error = null,
                        errorCode = null
                    ),
                    forceEmit = true,
                    persist = true,
                    lastAttemptAt = now
                )
                return
            }

            if (code == 403 || code == 429) {
                val resetHeader = conn.getHeaderField("X-RateLimit-Reset")
                if (tryAtomFallback(now)) {
                    return
                }
                val msg = if (manual) formatRateLimitMessage(resetHeader, now) else null
                updateState(
                    state.copy(
                        status = if (manual) STATUS_ERROR else prevStatus,
                        error = msg,
                        errorCode = if (manual) "rate_limited" else null
                    ),
                    forceEmit = true,
                    persist = true,
                    lastAttemptAt = now
                )
                return
            }

            if (code !in 200..299) {
                updateState(
                    state.copy(
                        status = if (manual) STATUS_ERROR else prevStatus,
                        error = if (manual) "Update check failed (HTTP $code)" else null,
                        errorCode = if (manual) "http_$code" else null
                    ),
                    forceEmit = true,
                    persist = true,
                    lastAttemptAt = now
                )
                return
            }

            val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            val newEtag = conn.getHeaderField("ETag")?.trim().orEmpty()
            val releases = JSONArray(body)
            val current = currentVersionName()
            val candidate = selectBestRelease(releases, current, currentEdition())

            if (candidate == null) {
                updateState(
                    state.copy(
                        status = STATUS_UP_TO_DATE,
                        lastCheckedAt = now,
                        error = null,
                        errorCode = null
                    ),
                    forceEmit = true,
                    persist = true,
                    etag = newEtag,
                    lastAttemptAt = now
                )
                return
            }

            val newer = isNewerVersion(candidate.version, current)
            val cachedMatches = newer && state.cachedApkVersion == candidate.version && apkFile.exists() && apkFile.length() > 0L
            val nextStatus = when {
                cachedMatches -> STATUS_READY_TO_INSTALL
                newer -> STATUS_AVAILABLE
                else -> STATUS_UP_TO_DATE
            }
            // Reset partial download if target release changed
            if (state.latestVersion.isNotBlank() && state.latestVersion != candidate.version) {
                runCatching { if (partFile.exists()) partFile.delete() }
                if (state.cachedApkVersion != candidate.version) {
                    runCatching { if (apkFile.exists()) apkFile.delete() }
                }
            }
            updateState(
                state.copy(
                    status = nextStatus,
                    targetEdition = "",
                    availableEditionsJson = candidate.availableEditionsJson,
                    latestVersion = candidate.version,
                    releaseName = candidate.releaseName,
                    releaseUrl = candidate.releaseUrl,
                    publishedAt = candidate.publishedAt,
                    changelog = candidate.changelog,
                    isPreRelease = candidate.isPreRelease,
                    assetName = candidate.assetName,
                    assetSize = candidate.assetSize,
                    assetSha256 = candidate.assetSha256.orEmpty(),
                    downloadUrl = candidate.downloadUrl,
                    downloadedBytes = if (cachedMatches) apkFile.length() else if (partFile.exists()) partFile.length() else 0L,
                    cachedApkVersion = if (cachedMatches) candidate.version else "",
                    cachedApkSize = if (cachedMatches) apkFile.length() else 0L,
                    lastCheckedAt = now,
                    speedBytesPerSec = 0L,
                    etaSeconds = -1L,
                    error = null,
                    errorCode = null
                ),
                forceEmit = true,
                persist = true,
                etag = newEtag,
                lastAttemptAt = now
            )
        } catch (err: Throwable) {
            Log.w(TAG, "Update check failed: ${err.message}")
            updateState(
                state.copy(
                    status = if (manual) STATUS_ERROR else prevStatus,
                    error = if (manual) (err.message ?: "Unable to reach GitHub Releases") else null,
                    errorCode = if (manual) "network" else null
                ),
                forceEmit = true,
                persist = true,
                lastAttemptAt = now
            )
        } finally {
            conn?.disconnect()
        }
    }

    private fun readActiveGithubToken(): String? {
        return runCatching {
            val vaultFile = File(context.filesDir, "home/.config/opencode/github-auth.json")
            if (!vaultFile.exists() || !vaultFile.isFile) return@runCatching null
            extractActiveGithubToken(vaultFile.readText(Charsets.UTF_8))
        }.getOrNull()
    }

    /**
     * Zero-API-quota fallback via GitHub's public Atom feed when REST API hits 403/429.
     */
    private fun tryAtomFallback(now: Long): Boolean {
        var atomConn: HttpURLConnection? = null
        return runCatching {
            atomConn = (URL(RELEASES_ATOM_URL).openConnection() as HttpURLConnection).apply {
                connectTimeout = 10_000
                readTimeout = 12_000
                requestMethod = "GET"
                setRequestProperty("Accept", "application/atom+xml, application/xml, text/xml")
                setRequestProperty("User-Agent", "FREE-CODE-Android/${currentVersionName()}")
            }
            if (atomConn!!.responseCode !in 200..299) return@runCatching false
            val xml = atomConn!!.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            val best = selectBestAtomRelease(xml, currentEdition()) ?: return@runCatching false
            val current = currentVersionName()
            val newer = isNewerVersion(best.version, current)
            val cachedMatches = newer && state.cachedApkVersion == best.version && apkFile.exists() && apkFile.length() > 0L
            val nextStatus = when {
                cachedMatches -> STATUS_READY_TO_INSTALL
                newer -> STATUS_AVAILABLE
                else -> STATUS_UP_TO_DATE
            }
            val keepExistingMetadata = state.latestVersion == best.version
            if (!keepExistingMetadata) {
                runCatching { if (partFile.exists()) partFile.delete() }
                if (state.cachedApkVersion != best.version) {
                    runCatching { if (apkFile.exists()) apkFile.delete() }
                }
            }
            updateState(
                state.copy(
                    status = nextStatus,
                    latestVersion = best.version,
                    releaseName = if (keepExistingMetadata && state.releaseName.isNotBlank()) state.releaseName else best.releaseName,
                    releaseUrl = best.releaseUrl,
                    publishedAt = best.publishedAt.ifBlank { if (keepExistingMetadata) state.publishedAt else "" },
                    changelog = if (keepExistingMetadata && state.changelog.isNotBlank()) state.changelog else best.changelog,
                    isPreRelease = best.isPreRelease,
                    assetName = if (keepExistingMetadata && state.assetName.isNotBlank()) state.assetName else best.assetName,
                    assetSize = if (keepExistingMetadata) state.assetSize else 0L,
                    assetSha256 = if (keepExistingMetadata) state.assetSha256 else "",
                    downloadUrl = if (keepExistingMetadata && isAllowedDownloadUrl(state.downloadUrl)) state.downloadUrl else best.downloadUrl,
                    downloadedBytes = if (cachedMatches) apkFile.length() else if (keepExistingMetadata && partFile.exists()) partFile.length() else 0L,
                    cachedApkVersion = if (cachedMatches) best.version else if (keepExistingMetadata) state.cachedApkVersion else "",
                    cachedApkSize = if (cachedMatches) apkFile.length() else if (keepExistingMetadata) state.cachedApkSize else 0L,
                    lastCheckedAt = now,
                    error = null,
                    errorCode = null
                ),
                forceEmit = true,
                persist = true,
                lastAttemptAt = now
            )
            true
        }.getOrElse { false }.also {
            atomConn?.disconnect()
        }
    }

    fun downloadUpdate(): Boolean {
        val url = state.downloadUrl
        val targetVersion = state.latestVersion
        if (url.isBlank() || targetVersion.isBlank()) {
            updateState(
                state.copy(status = STATUS_ERROR, error = "No update package URL available", errorCode = "no_url")
            )
            return false
        }
        if (!isAllowedDownloadUrl(url)) {
            updateState(
                state.copy(status = STATUS_ERROR, error = "Blocked untrusted download URL", errorCode = "untrusted_url")
            )
            return false
        }
        if (!downloadActive.compareAndSet(false, true)) {
            return true
        }
        cancelRequested.set(false)
        executor.execute {
            try {
                runDownloadAndVerifyBlocking(url, targetVersion)
            } finally {
                downloadActive.set(false)
            }
        }
        return true
    }

    fun cancelDownload(): Boolean {
        cancelRequested.set(true)
        return true
    }

    private fun openAllowedConnection(startUrl: String, rangeStart: Long): HttpURLConnection {
        var currentUrl = startUrl
        repeat(MAX_REDIRECTS + 1) {
            if (!isAllowedDownloadUrl(currentUrl)) {
                throw SecurityException("Blocked redirect to untrusted host")
            }
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 15_000
                readTimeout = 30_000
                requestMethod = "GET"
                setRequestProperty("Accept", "application/octet-stream")
                setRequestProperty("User-Agent", "FREE-CODE-Android/${currentVersionName()}")
                if (rangeStart > 0L) {
                    setRequestProperty("Range", "bytes=$rangeStart-")
                }
            }
            val code = conn.responseCode
            if (code in 301..308 && code != 304) {
                val loc = conn.getHeaderField("Location").orEmpty()
                conn.disconnect()
                if (loc.isBlank()) throw IllegalStateException("Redirect missing Location header")
                currentUrl = URI(currentUrl).resolve(loc).toString()
            } else {
                return conn
            }
        }
        throw IllegalStateException("Too many redirects while downloading update")
    }

    private fun runDownloadAndVerifyBlocking(startUrl: String, targetVersion: String) {
        var conn: HttpURLConnection? = null
        try {
            updatesDir.mkdirs()
            val expectedSize = state.assetSize
            val existingBytes = if (partFile.exists()) partFile.length() else 0L
            val resumeOffset = if (expectedSize > 0L && existingBytes in 1 until expectedSize) existingBytes else 0L

            // StatFs free-space check: require remaining bytes + 250 MB safety headroom
            val freeBytes = runCatching { StatFs(updatesDir.absolutePath).availableBytes }.getOrDefault(Long.MAX_VALUE)
            val neededBytes = if (expectedSize > 0L) (expectedSize - resumeOffset).coerceAtLeast(0L) else 150L * 1024L * 1024L
            if (freeBytes < neededBytes + MIN_FREE_HEADROOM_BYTES) {
                val needMb = (neededBytes + MIN_FREE_HEADROOM_BYTES) / (1024L * 1024L)
                updateState(
                    state.copy(
                        status = STATUS_ERROR,
                        error = "Not enough storage space (need ~${needMb} MB free).",
                        errorCode = "low_space"
                    )
                )
                return
            }

            updateState(
                state.copy(
                    status = STATUS_DOWNLOADING,
                    downloadedBytes = resumeOffset,
                    speedBytesPerSec = 0L,
                    etaSeconds = -1L,
                    error = null,
                    errorCode = null
                )
            )

            conn = openAllowedConnection(startUrl, resumeOffset)
            val code = conn.responseCode
            val isPartial = code == HttpURLConnection.HTTP_PARTIAL && resumeOffset > 0L
            if (code !in 200..299 && code != HttpURLConnection.HTTP_PARTIAL) {
                if (code == 416) {
                    // Range invalid -> restart clean
                    runCatching { partFile.delete() }
                    updateState(
                        state.copy(
                            status = STATUS_ERROR,
                            downloadedBytes = 0L,
                            error = "Partial download reset. Tap Retry to download fresh.",
                            errorCode = "range_reset"
                        )
                    )
                    return
                }
                throw IllegalStateException("Download failed (HTTP $code)")
            }

            val totalBytes = when {
                expectedSize > 0L -> expectedSize
                isPartial -> resumeOffset + conn.contentLengthLong.coerceAtLeast(0L)
                else -> conn.contentLengthLong.coerceAtLeast(0L)
            }
            var received = if (isPartial) resumeOffset else 0L
            val startedAt = System.currentTimeMillis()
            val startBytes = received
            val buf = ByteArray(64 * 1024)

            conn.inputStream.use { inp ->
                FileOutputStream(partFile, isPartial).use { out ->
                    while (true) {
                        if (cancelRequested.get()) {
                            updateState(
                                state.copy(
                                    status = STATUS_AVAILABLE,
                                    speedBytesPerSec = 0L,
                                    etaSeconds = -1L,
                                    error = null,
                                    errorCode = null
                                )
                            )
                            return
                        }
                        val read = inp.read(buf)
                        if (read <= 0) break
                        out.write(buf, 0, read)
                        received += read
                        val elapsedSec = ((System.currentTimeMillis() - startedAt) / 1000.0).coerceAtLeast(0.25)
                        val speed = ((received - startBytes) / elapsedSec).toLong().coerceAtLeast(0L)
                        val eta = if (totalBytes > received && speed > 0L) (totalBytes - received) / speed else -1L
                        updateState(
                            state.copy(
                                status = STATUS_DOWNLOADING,
                                assetSize = if (totalBytes > 0L) totalBytes else state.assetSize,
                                downloadedBytes = received,
                                speedBytesPerSec = speed,
                                etaSeconds = eta
                            ),
                            forceEmit = false
                        )
                    }
                    out.fd.sync()
                }
            }

            // Triple verification: size -> SHA-256 -> Android PackageInfo + signing cert
            updateState(
                state.copy(
                    status = STATUS_VERIFYING,
                    downloadedBytes = partFile.length(),
                    speedBytesPerSec = 0L,
                    etaSeconds = 0L
                )
            )

            val actualSize = partFile.length()
            if (expectedSize > 0L && actualSize != expectedSize) {
                partFile.delete()
                throw IllegalStateException("Downloaded APK size mismatch ($actualSize != $expectedSize)")
            }

            val expectedSha = state.assetSha256.trim().lowercase()
            if (expectedSha.isNotEmpty()) {
                val actualSha = sha256File(partFile)
                if (actualSha != expectedSha) {
                    partFile.delete()
                    throw SecurityException("SHA-256 verification failed. Update rejected for safety.")
                }
            }

            val archiveError = verifyApkArchive(partFile)
            if (archiveError != null) {
                partFile.delete()
                throw SecurityException(archiveError)
            }

            if (apkFile.exists()) apkFile.delete()
            if (!partFile.renameTo(apkFile)) {
                partFile.copyTo(apkFile, overwrite = true)
                partFile.delete()
            }

            val nextStatus = if (canRequestInstalls()) STATUS_READY_TO_INSTALL else STATUS_PERMISSION_NEEDED
            updateState(
                state.copy(
                    status = nextStatus,
                    cachedApkVersion = targetVersion,
                    cachedApkSize = apkFile.length(),
                    downloadedBytes = apkFile.length(),
                    speedBytesPerSec = 0L,
                    etaSeconds = -1L,
                    error = null,
                    errorCode = null
                ),
                forceEmit = true,
                persist = true
            )
        } catch (err: Throwable) {
            Log.w(TAG, "Update download failed: ${err.message}")
            updateState(
                state.copy(
                    status = STATUS_ERROR,
                    speedBytesPerSec = 0L,
                    etaSeconds = -1L,
                    error = err.message ?: "Update download failed",
                    errorCode = if (err is SecurityException) "verify_failed" else "download_failed"
                )
            )
        } finally {
            conn?.disconnect()
        }
    }

    @Suppress("DEPRECATION")
    private fun verifyApkArchive(file: File): String? {
        return try {
            val pm = context.packageManager
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageManager.GET_SIGNING_CERTIFICATES
            } else {
                PackageManager.GET_SIGNATURES
            }
            val archiveInfo = pm.getPackageArchiveInfo(file.absolutePath, flags)
                ?: return "Downloaded file is not a valid Android APK."
            if (archiveInfo.packageName != context.packageName) {
                return "APK package mismatch (${archiveInfo.packageName})."
            }
            val installedInfo = pm.getPackageInfo(context.packageName, flags)
            val installedCerts = extractCertSha256Set(installedInfo)
            val archiveCerts = extractCertSha256Set(archiveInfo)
            if (installedCerts.isNotEmpty() && archiveCerts.isNotEmpty() && installedCerts.intersect(archiveCerts).isEmpty()) {
                return "Signing certificate mismatch. Cannot update in-place."
            }
            val archiveCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                archiveInfo.longVersionCode
            } else {
                archiveInfo.versionCode.toLong()
            }
            val installedCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                installedInfo.longVersionCode
            } else {
                installedInfo.versionCode.toLong()
            }
            if (archiveCode < installedCode) {
                return "Update versionCode ($archiveCode) is older than installed ($installedCode)."
            }
            null
        } catch (err: Throwable) {
            "APK verification error: ${err.message}"
        }
    }

    @Suppress("DEPRECATION")
    private fun extractCertSha256Set(info: PackageInfo): Set<String> {
        val sigs: Array<Signature> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val si = info.signingInfo
            if (si == null) emptyArray()
            else if (si.hasMultipleSigners()) (si.apkContentsSigners ?: emptyArray())
            else (si.signingCertificateHistory ?: emptyArray())
        } else {
            info.signatures ?: emptyArray()
        }
        return sigs.map { sig ->
            val md = MessageDigest.getInstance("SHA-256")
            md.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
        }.toSet()
    }

    fun openInstallPermissionSettings(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
        return runCatching {
            pendingInstallAfterPermission = true
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        }.getOrDefault(false)
    }

    fun installCachedApk(): String {
        if (!apkFile.exists() || apkFile.length() <= 0L) {
            updateState(
                state.copy(
                    status = STATUS_AVAILABLE,
                    cachedApkVersion = "",
                    cachedApkSize = 0L,
                    error = "Cached APK not found. Please download again.",
                    errorCode = "missing_apk"
                ),
                persist = true
            )
            return "error:missing_apk"
        }
        if (!canRequestInstalls()) {
            pendingInstallAfterPermission = true
            updateState(state.copy(status = STATUS_PERMISSION_NEEDED, error = null, errorCode = null))
            return "permission_needed"
        }
        return runCatching {
            val authority = "${context.packageName}.fileprovider"
            val uri = FileProvider.getUriForFile(context, authority, apkFile)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            pendingInstallAfterPermission = false
            context.startActivity(intent)
            "launched"
        }.getOrElse { err ->
            val msg = err.message ?: "Unable to launch system installer"
            updateState(state.copy(status = STATUS_ERROR, error = msg, errorCode = "install_intent_failed"))
            "error:$msg"
        }
    }

    /**
     * Automatically resumes APK installation when the user returns from enabling
     * "Install unknown apps" in Android Settings.
     */
    fun onResumeMaybeContinueInstall() {
        val granted = canRequestInstalls()
        if (pendingInstallAfterPermission && granted && apkFile.exists() && apkFile.length() > 0L) {
            pendingInstallAfterPermission = false
            installCachedApk()
        } else if (state.status == STATUS_PERMISSION_NEEDED && granted && apkFile.exists()) {
            updateState(state.copy(status = STATUS_READY_TO_INSTALL, error = null, errorCode = null))
        }
    }

    companion object {
        private const val TAG = "AppUpdateManager"
        private const val PREFS_NAME = "freecode_updater"
        private const val APK_FILE_NAME = "app-release.apk"
        val VALID_EDITIONS = setOf("lite", "hybrid", "full")
        const val RELEASES_API_URL = "https://api.github.com/repos/dzshowrav/FREE-CODE/releases?per_page=10"
        const val RELEASES_ATOM_URL = "https://github.com/dzshowrav/FREE-CODE/releases.atom"
        const val AUTO_CHECK_DEBOUNCE_MS = 30_000L
        private const val PROGRESS_THROTTLE_MS = 120L
        private const val MAX_REDIRECTS = 5
        private const val MIN_FREE_HEADROOM_BYTES = 250L * 1024L * 1024L

        const val STATUS_IDLE = "idle"
        const val STATUS_CHECKING = "checking"
        const val STATUS_UP_TO_DATE = "up_to_date"
        const val STATUS_AVAILABLE = "available"
        const val STATUS_DOWNLOADING = "downloading"
        const val STATUS_VERIFYING = "verifying"
        const val STATUS_PERMISSION_NEEDED = "permission_needed"
        const val STATUS_READY_TO_INSTALL = "ready_to_install"
        const val STATUS_ERROR = "error"

        private val ALLOWED_HOSTS = setOf(
            "github.com",
            "objects.githubusercontent.com",
            "release-assets.githubusercontent.com"
        )

        fun shouldAutoCheck(lastAttemptAt: Long, now: Long, minDebounceMs: Long = AUTO_CHECK_DEBOUNCE_MS): Boolean {
            if (lastAttemptAt <= 0L) return true
            return (now - lastAttemptAt) >= minDebounceMs
        }

        fun parseSemver(raw: String): Semver? {
            val cleaned = raw.trim()
                .removePrefix("v")
                .removePrefix("V")
                .substringBefore("+")
            if (cleaned.isEmpty()) return null
            val core = cleaned.substringBefore("-")
            val prePart = if (cleaned.contains("-")) cleaned.substringAfter("-") else ""
            val parts = core.split(".")
            if (parts.size < 2 || parts.size > 3) return null
            val major = parts[0].toIntOrNull() ?: return null
            val minor = parts[1].toIntOrNull() ?: return null
            val patch = if (parts.size == 3) (parts[2].toIntOrNull() ?: return null) else 0
            if (major < 0 || minor < 0 || patch < 0) return null
            val pre = if (prePart.isBlank()) emptyList() else prePart.split(".").filter { it.isNotBlank() }
            return Semver(major, minor, patch, pre)
        }

        fun isNewerVersion(candidate: String, current: String): Boolean {
            val c = parseSemver(candidate) ?: return false
            val cur = parseSemver(current) ?: return false
            return c > cur
        }

        fun isAllowedDownloadUrl(rawUrl: String): Boolean {
            return runCatching {
                val uri = URI(rawUrl.trim())
                if (!uri.scheme.equals("https", ignoreCase = true)) return@runCatching false
                val host = uri.host?.lowercase() ?: return@runCatching false
                host in ALLOWED_HOSTS
            }.getOrDefault(false)
        }

        fun parseSha256Digest(raw: String?): String? {
            if (raw.isNullOrBlank()) return null
            val stripped = raw.trim().lowercase().removePrefix("sha256:")
            return if (stripped.length == 64 && stripped.all { it in '0'..'9' || it in 'a'..'f' }) {
                stripped
            } else {
                null
            }
        }

        fun normalizeEdition(raw: String?): String {
            return when (raw?.trim()?.lowercase()) {
                "hybrid" -> "hybrid"
                "full" -> "full"
                else -> "lite"
            }
        }

        fun currentEdition(): String = normalizeEdition(BuildConfig.APP_EDITION)

        /**
         * Returns the canonical release APK asset name for the given edition and tag.
         */
        fun expectedAssetName(edition: String, tag: String): String {
            val cleanTag = tag.trim()
            return when (normalizeEdition(edition)) {
                "lite" -> "FREE-CODE-LITE-$cleanTag.apk"
                "hybrid" -> "FREE-CODE-HYBRID-$cleanTag.apk"
                else -> "FREE-CODE-$cleanTag.apk"
            }
        }

        fun selectReleaseApkAsset(
            assets: JSONArray?,
            edition: String = "full",
            tagName: String = ""
        ): JSONObject? {
            if (assets == null || assets.length() == 0) return null
            val normEd = normalizeEdition(edition)
            val exactName = if (tagName.isNotBlank()) expectedAssetName(normEd, tagName) else ""
            var prefixMatch: JSONObject? = null
            var legacyApk: JSONObject? = null
            var fallbackApk: JSONObject? = null
            for (i in 0 until assets.length()) {
                val asset = assets.optJSONObject(i) ?: continue
                val name = asset.optString("name", "").trim()
                val upper = name.uppercase()
                val url = asset.optString("browser_download_url", "").trim()
                if (!name.lowercase().endsWith(".apk") || !isAllowedDownloadUrl(url)) continue
                if (exactName.isNotEmpty() && name.equals(exactName, ignoreCase = true)) return asset
                if (prefixMatch == null && !name.lowercase().contains("debug")) {
                    val matchesTier = when (normEd) {
                        "lite" -> upper.startsWith("FREE-CODE-LITE-")
                        "hybrid" -> upper.startsWith("FREE-CODE-HYBRID-")
                        else -> upper.startsWith("FREE-CODE-") && !upper.startsWith("FREE-CODE-LITE-") && !upper.startsWith("FREE-CODE-HYBRID-")
                    }
                    if (matchesTier) prefixMatch = asset
                }
                if (legacyApk == null && name.equals("app-release.apk", ignoreCase = true)) {
                    legacyApk = asset
                }
                if (!name.lowercase().contains("debug") && fallbackApk == null) {
                    fallbackApk = asset
                }
            }
            return prefixMatch ?: legacyApk ?: fallbackApk
        }

        /**
         * Builds the available-editions matrix (`lite`, `hybrid`, `full`) for a GitHub release object.
         */
        fun extractAvailableEditions(assets: JSONArray?, tagName: String, releaseUrl: String): JSONArray {
            val out = JSONArray()
            val specs = listOf(
                Triple("lite", "Lite", "Core AI IDE + Node + Python + Git"),
                Triple("hybrid", "Hybrid", "Core + Apache2, PHP-FPM, Composer, Adminer"),
                Triple("full", "Full", "Offline LAMP + MariaDB & phpMyAdmin")
            )
            for ((ed, label, summary) in specs) {
                val exact = expectedAssetName(ed, tagName)
                var found: JSONObject? = null
                if (assets != null) {
                    for (i in 0 until assets.length()) {
                        val a = assets.optJSONObject(i) ?: continue
                        val name = a.optString("name", "").trim()
                        val url = a.optString("browser_download_url", "").trim()
                        if (!name.lowercase().endsWith(".apk") || !isAllowedDownloadUrl(url)) continue
                        val upper = name.uppercase()
                        val matches = name.equals(exact, ignoreCase = true) || when (ed) {
                            "lite" -> upper.startsWith("FREE-CODE-LITE-")
                            "hybrid" -> upper.startsWith("FREE-CODE-HYBRID-")
                            else -> upper.startsWith("FREE-CODE-") && !upper.startsWith("FREE-CODE-LITE-") && !upper.startsWith("FREE-CODE-HYBRID-")
                        }
                        if (matches) {
                            found = a
                            break
                        }
                    }
                }
                out.put(JSONObject().apply {
                    put("edition", ed)
                    put("label", label)
                    put("summary", summary)
                    put("available", found != null)
                    put("assetName", found?.optString("name", exact) ?: exact)
                    put("assetSize", found?.optLong("size", 0L) ?: 0L)
                    put("assetSha256", parseSha256Digest(found?.optString("digest", null)).orEmpty())
                    put("downloadUrl", found?.optString("browser_download_url", "") ?: "")
                    put("releaseUrl", releaseUrl)
                })
            }
            return out
        }

        /**
         * Picks the highest semver non-draft release (stable or pre-release) that ships an APK asset.
         */
        fun selectBestRelease(
            releases: JSONArray,
            currentVersion: String,
            edition: String = "full"
        ): ReleaseCandidate? {
            var best: Pair<Semver, ReleaseCandidate>? = null
            for (i in 0 until releases.length()) {
                val obj = releases.optJSONObject(i) ?: continue
                if (obj.optBoolean("draft", false)) continue
                val tag = obj.optString("tag_name", "").trim()
                val semver = parseSemver(tag) ?: continue
                val assets = obj.optJSONArray("assets")
                val asset = selectReleaseApkAsset(assets, edition = edition, tagName = tag) ?: continue
                val downloadUrl = asset.optString("browser_download_url", "").trim()
                val version = tag.removePrefix("v").removePrefix("V")
                val releaseUrl = obj.optString("html_url", "https://github.com/dzshowrav/FREE-CODE/releases/tag/$tag")
                val availableEditions = extractAvailableEditions(assets, tag, releaseUrl)
                val candidate = ReleaseCandidate(
                    tagName = tag,
                    version = version,
                    releaseName = obj.optString("name", tag).ifBlank { tag },
                    releaseUrl = releaseUrl,
                    publishedAt = obj.optString("published_at", ""),
                    changelog = obj.optString("body", ""),
                    isPreRelease = obj.optBoolean("prerelease", false) || semver.preRelease.isNotEmpty(),
                    assetName = asset.optString("name", "app-release.apk"),
                    assetSize = asset.optLong("size", 0L),
                    assetSha256 = parseSha256Digest(asset.optString("digest", null)),
                    downloadUrl = downloadUrl,
                    availableEditionsJson = availableEditions.toString()
                )
                if (best == null || semver > best.first) {
                    best = semver to candidate
                }
            }
            return best?.second
        }

        fun extractActiveGithubToken(vaultJson: String): String? {
            return runCatching {
                val root = JSONObject(vaultJson)
                val activeId = root.optString("activeAccountId", "").trim()
                if (activeId.isEmpty()) return@runCatching null
                val accounts = root.optJSONArray("accounts") ?: return@runCatching null
                for (i in 0 until accounts.length()) {
                    val acc = accounts.optJSONObject(i) ?: continue
                    if (acc.optString("id", "").trim() == activeId) {
                        val token = acc.optString("token", "").trim()
                        return@runCatching token.ifEmpty { null }
                    }
                }
                null
            }.getOrNull()
        }

        fun formatRateLimitMessage(resetHeader: String?, nowMillis: Long): String {
            val resetEpochSec = resetHeader?.trim()?.toLongOrNull()
            if (resetEpochSec != null && resetEpochSec > 0L) {
                val waitSec = resetEpochSec - (nowMillis / 1000L)
                if (waitSec > 0L) {
                    val mins = ((waitSec + 59L) / 60L).coerceAtLeast(1L)
                    return "GitHub rate limit reached. Try again in $mins min."
                }
            }
            return "GitHub rate limit reached. Try again later."
        }

        /**
         * Parses GitHub's public releases.atom feed and selects the highest valid semver release.
         */
        fun selectBestAtomRelease(atomXml: String, edition: String = "lite"): ReleaseCandidate? {
            val entryRegex = Regex("<entry>([\\s\\S]*?)</entry>")
            val idRegex = Regex("<id>[^<]*/([^/<]+)</id>")
            val updatedRegex = Regex("<updated>([^<]+)</updated>")
            val titleRegex = Regex("<title>([^<]+)</title>")
            var best: Pair<Semver, ReleaseCandidate>? = null
            for (match in entryRegex.findAll(atomXml)) {
                val block = match.groupValues[1]
                val tag = idRegex.find(block)?.groupValues?.get(1)?.trim().orEmpty()
                val semver = parseSemver(tag) ?: continue
                val version = tag.removePrefix("v").removePrefix("V")
                val rawTitle = titleRegex.find(block)?.groupValues?.get(1)?.trim().orEmpty().ifBlank { tag }
                val updated = updatedRegex.find(block)?.groupValues?.get(1)?.trim().orEmpty()
                val assetName = expectedAssetName(edition, tag)
                val downloadUrl = "https://github.com/dzshowrav/FREE-CODE/releases/download/$tag/$assetName"
                if (!isAllowedDownloadUrl(downloadUrl)) continue
                val candidate = ReleaseCandidate(
                    tagName = tag,
                    version = version,
                    releaseName = rawTitle,
                    releaseUrl = "https://github.com/dzshowrav/FREE-CODE/releases/tag/$tag",
                    publishedAt = updated,
                    changelog = "",
                    isPreRelease = semver.preRelease.isNotEmpty(),
                    assetName = assetName,
                    assetSize = 0L,
                    assetSha256 = null,
                    downloadUrl = downloadUrl
                )
                if (best == null || semver > best.first) {
                    best = semver to candidate
                }
            }
            return best?.second
        }

        fun sha256File(file: File): String {
            val md = MessageDigest.getInstance("SHA-256")
            val buf = ByteArray(16 * 1024)
            FileInputStream(file).use { inp ->
                while (true) {
                    val n = inp.read(buf)
                    if (n <= 0) break
                    md.update(buf, 0, n)
                }
            }
            return md.digest().joinToString("") { "%02x".format(it) }
        }
    }
}
