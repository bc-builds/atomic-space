package app.atomicspace

import android.content.ContentProvider
import android.content.ContentValues
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileNotFoundException

/** Deja que otra app abra, solo para leer, el archivo que has tocado. No está abierto a nadie más. */
class Prestar : ContentProvider() {
    private fun archivo(uri: Uri): File {
        val f = File(uri.path.orEmpty()).canonicalFile
        if (!f.path.startsWith(Motor.RAIZ.path + "/") || !f.isFile) throw FileNotFoundException()
        return f
    }
    override fun onCreate() = true
    override fun getType(uri: Uri) = tipo(uri.path.orEmpty())
    override fun openFile(uri: Uri, modo: String): ParcelFileDescriptor {
        if (modo != "r") throw FileNotFoundException()
        return ParcelFileDescriptor.open(archivo(uri), ParcelFileDescriptor.MODE_READ_ONLY)
    }
    override fun query(uri: Uri, columnas: Array<String>?, s: String?, a: Array<String>?, o: String?) = archivo(uri).let { f ->
        val c = columnas ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        MatrixCursor(c).apply { addRow(c.map { when (it) { OpenableColumns.DISPLAY_NAME -> f.name; OpenableColumns.SIZE -> f.length(); else -> null } }) }
    }
    override fun insert(uri: Uri, v: ContentValues?): Uri? = null
    override fun delete(uri: Uri, s: String?, a: Array<String>?) = 0
    override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0

    companion object {
        fun uri(f: File): Uri = Uri.Builder().scheme("content").authority("app.atomicspace.prestar").path(f.path).build()
        fun tipo(ruta: String) = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ruta.substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"
    }
}
