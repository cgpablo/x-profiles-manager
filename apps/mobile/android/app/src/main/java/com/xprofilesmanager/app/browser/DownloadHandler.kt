package com.xprofilesmanager.app.browser

import android.content.ContentValues
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import android.widget.Toast
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.WebResponse
import java.io.File
import java.io.InputStream
import java.io.OutputStream

/**
 * GeckoView no guarda descargas por su cuenta (p. ej. el "Exportar" de una extensión): la app recibe la respuesta
 * y la escribe en la carpeta Descargas.
 */
object DownloadHandler {
    private const val TAG = "XBrowser"

    val contentDelegate = object : GeckoSession.ContentDelegate {
        override fun onExternalResponse(session: GeckoSession, response: WebResponse) {
            val activity = BrowserHost.activity ?: return
            val name = fileName(response)
            val mime = response.headers["Content-Type"]?.substringBefore(';')?.trim()?.ifEmpty { null } ?: "application/octet-stream"
            val body = response.body ?: return
            Thread {
                val ok = try {
                    body.use { save(activity, name, mime, it) }
                    true
                } catch (e: Exception) {
                    Log.e(TAG, "download failed", e)
                    false
                }
                activity.runOnUiThread {
                    val msg = if (ok) tt("Guardado en Descargas: $name", "Saved to Downloads: $name") else tt("No se pudo guardar $name", "Could not save $name")
                    Toast.makeText(activity, msg, Toast.LENGTH_LONG).show()
                }
            }.start()
        }
    }

    private fun fileName(response: WebResponse): String {
        val disp = response.headers["Content-Disposition"]
        val fromHeader = disp?.let { Regex("filename\\*?=(?:UTF-8'')?\"?([^\";]+)\"?", RegexOption.IGNORE_CASE).find(it)?.groupValues?.get(1) }
        val raw = fromHeader ?: response.uri.substringAfterLast('/').substringBefore('?').takeIf { it.contains('.') && !it.startsWith("blob") }
        return (raw ?: "export-${System.currentTimeMillis()}.json").replace(Regex("[\\\\/:*?\"<>|]"), "_")
    }

    private fun save(activity: android.content.Context, name: String, mime: String, input: InputStream) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            }
            val resolver = activity.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("insert failed")
            resolver.openOutputStream(uri)!!.use { copy(input, it) }
        } else {
            val dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: error("no storage")
            File(dir, name).outputStream().use { copy(input, it) }
        }
    }

    private fun copy(input: InputStream, out: OutputStream) = input.copyTo(out)
}
