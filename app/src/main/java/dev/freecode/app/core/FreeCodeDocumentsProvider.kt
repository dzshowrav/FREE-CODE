package dev.freecode.app.core

import android.database.Cursor
import android.database.MatrixCursor
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract.Document
import android.provider.DocumentsContract.Root
import android.provider.DocumentsProvider
import android.webkit.MimeTypeMap
import com.termux.shared.termux.TermuxConstants
import dev.freecode.app.R
import java.io.File
import java.io.FileNotFoundException

/**
 * Exposes FREE-CODE's $HOME and workspace directory inside Android's system
 * Files app / SAF picker, mirroring Termux's DocumentsProvider.
 */
class FreeCodeDocumentsProvider : DocumentsProvider() {

    private val baseDir: File
        get() = File(TermuxConstants.TERMUX_HOME_DIR_PATH).apply { mkdirs() }

    override fun onCreate(): Boolean = true

    override fun queryRoots(projection: Array<out String>?): Cursor {
        val result = MatrixCursor(projection ?: DEFAULT_ROOT_PROJECTION)
        val root = baseDir
        result.newRow().apply {
            add(Root.COLUMN_ROOT_ID, ROOT_ID)
            add(Root.COLUMN_DOCUMENT_ID, root.absolutePath)
            add(Root.COLUMN_SUMMARY, "Workspace & Termux Home")
            add(Root.COLUMN_FLAGS, Root.FLAG_SUPPORTS_CREATE or Root.FLAG_SUPPORTS_IS_CHILD or Root.FLAG_LOCAL_ONLY)
            add(Root.COLUMN_TITLE, context?.getString(R.string.app_name) ?: "FREE-CODE")
            add(Root.COLUMN_MIME_TYPES, "*/*")
            add(Root.COLUMN_AVAILABLE_BYTES, root.freeSpace)
            add(Root.COLUMN_ICON, R.mipmap.ic_launcher)
        }
        return result
    }

    override fun queryDocument(documentId: String, projection: Array<out String>?): Cursor {
        val result = MatrixCursor(projection ?: DEFAULT_DOCUMENT_PROJECTION)
        includeFile(result, resolveFile(documentId))
        return result
    }

    override fun queryChildDocuments(
        parentDocumentId: String,
        projection: Array<out String>?,
        sortOrder: String?
    ): Cursor {
        val result = MatrixCursor(projection ?: DEFAULT_DOCUMENT_PROJECTION)
        val parent = resolveFile(parentDocumentId)
        val children = parent.listFiles()?.sortedWith(compareBy<File>({ !it.isDirectory }, { it.name.lowercase() })).orEmpty()
        for (child in children) {
            includeFile(result, child)
        }
        return result
    }

    override fun openDocument(documentId: String, mode: String, signal: CancellationSignal?): ParcelFileDescriptor {
        val file = resolveFile(documentId)
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))
    }

    override fun createDocument(parentDocumentId: String, mimeType: String, displayName: String): String {
        val parent = resolveFile(parentDocumentId)
        val target = File(parent, displayName)
        if (mimeType == Document.MIME_TYPE_DIR) {
            target.mkdirs()
        } else {
            target.parentFile?.mkdirs()
            target.createNewFile()
        }
        return target.absolutePath
    }

    override fun deleteDocument(documentId: String) {
        val target = resolveFile(documentId)
        if (target.isDirectory) target.deleteRecursively() else target.delete()
    }

    override fun isChildDocument(parentDocumentId: String, documentId: String): Boolean {
        return try {
            val parent = resolveFile(parentDocumentId).canonicalPath
            val child = resolveFile(documentId).canonicalPath
            child == parent || child.startsWith("$parent/")
        } catch (_: Throwable) {
            false
        }
    }

    private fun resolveFile(documentId: String): File {
        val root = baseDir.canonicalFile
        val candidate = File(documentId).canonicalFile
        if (candidate.path != root.path && !candidate.path.startsWith("${root.path}/")) {
            throw FileNotFoundException("Outside FREE-CODE home: $documentId")
        }
        return candidate
    }

    private fun includeFile(cursor: MatrixCursor, file: File) {
        val mime = if (file.isDirectory) {
            Document.MIME_TYPE_DIR
        } else {
            val ext = file.extension.lowercase()
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        }
        var flags = 0
        if (file.isDirectory && file.canWrite()) {
            flags = flags or Document.FLAG_DIR_SUPPORTS_CREATE
        } else if (file.canWrite()) {
            flags = flags or Document.FLAG_SUPPORTS_WRITE
        }
        if (file.parentFile?.canWrite() == true && file.canonicalPath != baseDir.canonicalPath) {
            flags = flags or Document.FLAG_SUPPORTS_DELETE
        }
        cursor.newRow().apply {
            add(Document.COLUMN_DOCUMENT_ID, file.absolutePath)
            add(Document.COLUMN_MIME_TYPE, mime)
            add(Document.COLUMN_DISPLAY_NAME, if (file.canonicalPath == baseDir.canonicalPath) "Home" else file.name)
            add(Document.COLUMN_LAST_MODIFIED, file.lastModified())
            add(Document.COLUMN_FLAGS, flags)
            add(Document.COLUMN_SIZE, if (file.isFile) file.length() else 0L)
        }
    }

    companion object {
        private const val ROOT_ID = "freecode_home"
        private val DEFAULT_ROOT_PROJECTION = arrayOf(
            Root.COLUMN_ROOT_ID,
            Root.COLUMN_DOCUMENT_ID,
            Root.COLUMN_SUMMARY,
            Root.COLUMN_FLAGS,
            Root.COLUMN_TITLE,
            Root.COLUMN_MIME_TYPES,
            Root.COLUMN_AVAILABLE_BYTES,
            Root.COLUMN_ICON
        )
        private val DEFAULT_DOCUMENT_PROJECTION = arrayOf(
            Document.COLUMN_DOCUMENT_ID,
            Document.COLUMN_MIME_TYPE,
            Document.COLUMN_DISPLAY_NAME,
            Document.COLUMN_LAST_MODIFIED,
            Document.COLUMN_FLAGS,
            Document.COLUMN_SIZE
        )
    }
}
