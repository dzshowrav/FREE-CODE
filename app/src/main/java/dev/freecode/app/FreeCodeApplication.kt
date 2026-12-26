package dev.freecode.app

import android.app.Application
import com.termux.shared.logger.Logger
import com.termux.shared.termux.TermuxBootstrap
import com.termux.shared.termux.TermuxConstants
import com.termux.shared.termux.file.TermuxFileUtils
import com.termux.shared.termux.settings.properties.TermuxAppSharedProperties
import com.termux.shared.termux.shell.TermuxShellManager
import com.termux.shared.termux.shell.command.environment.TermuxShellEnvironment
import dev.freecode.app.security.ApiKeyVault

class FreeCodeApplication : Application() {
    override fun onCreate() {
        super.onCreate()

        Logger.setDefaultLogTag("FREE-CODE")
        Logger.setLogLevel(this, Logger.LOG_LEVEL_NORMAL)

        // Install an uncaught-exception wrapper that redacts stored API keys and persists
        // a sanitized crash report locally so diagnostics can surface it after restart.
        val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
        val vault = ApiKeyVault(applicationContext)
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            val safeMsg = vault.redactSecrets(throwable.message ?: "Unhandled exception")
            runCatching {
                val report = buildString {
                    appendLine("time=${System.currentTimeMillis()}")
                    appendLine("thread=${thread.name}")
                    appendLine("exception=${throwable.javaClass.name}: $safeMsg")
                    throwable.stackTrace.take(30).forEach { frame ->
                        appendLine("  at $frame")
                    }
                }
                val file = java.io.File(applicationContext.filesDir, "last_crash.txt")
                file.writeText(vault.redactSecrets(report))
            }
            val sanitized = Throwable(safeMsg, null)
            sanitized.stackTrace = throwable.stackTrace
            previousHandler?.uncaughtException(thread, sanitized)
        }

        // Initialize vendored Termux infrastructure (UI-free) for dev.freecode.app sandbox paths.
        TermuxBootstrap.setTermuxPackageManagerAndVariant(BuildConfig.TERMUX_PACKAGE_VARIANT)
        TermuxAppSharedProperties.init(applicationContext)
        TermuxShellManager.init(applicationContext)

        val accessError = TermuxFileUtils.isTermuxFilesDirectoryAccessible(this, true, true)
        if (accessError == null) {
            TermuxShellEnvironment.init(this)
            TermuxShellEnvironment.writeEnvironmentToFile(this)
        } else {
            Logger.logError("FreeCodeApp", "Files directory inaccessible: ${accessError.message}")
        }
    }
}
