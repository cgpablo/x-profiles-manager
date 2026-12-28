package com.xprofilesmanager.app

import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Descarga el APK de una release de GitHub y lo instala sobre la app con PackageInstaller. Android solo
 * acepta la actualización si va firmada con la misma clave, y entonces conserva los datos.
 * Desde Android 12, si esta app es quien instaló la anterior, la actualización puede hacerse sin confirmar.
 */
@CapacitorPlugin(name = "AppUpdater")
class AppUpdaterPlugin : Plugin() {

    @PluginMethod
    fun install(call: PluginCall) {
        val url = call.getString("url")
        if (url == null || !url.startsWith(ALLOWED_PREFIX)) {
            call.reject("URL de actualización no válida")
            return
        }
        if (!context.packageManager.canRequestPackageInstalls()) {
            val settings = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(settings)
            call.reject("Permite instalar apps desconocidas para RP Buddy y vuelve a intentarlo", "needs-permission")
            return
        }
        InstallResultReceiver.listener = { status, message ->
            notifyListeners("installResult", JSObject().put("status", status).put("message", message))
        }
        Thread {
            try {
                val apk = download(url)
                commit(apk)
                call.resolve()
            } catch (e: Exception) {
                call.reject("No se pudo actualizar: ${e.message}", e)
            }
        }.start()
    }

    private fun download(url: String): File {
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val target = File(dir, "update.apk")
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 30_000
        }
        try {
            check(connection.responseCode == 200) { "El servidor respondió ${connection.responseCode}" }
            val total = connection.contentLengthLong
            var done = 0L
            var lastPercent = -1
            connection.inputStream.use { input ->
                target.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        done += read
                        if (total > 0) {
                            val percent = (done * 100 / total).toInt()
                            if (percent != lastPercent) {
                                lastPercent = percent
                                notifyListeners("progress", JSObject().put("percent", percent))
                            }
                        }
                    }
                }
            }
        } finally {
            connection.disconnect()
        }
        check(target.length() > 0) { "La descarga está vacía" }
        return target
    }

    private fun commit(apk: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setSize(apk.length())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            apk.inputStream().use { input ->
                session.openWrite("update.apk", 0, apk.length()).use { output ->
                    input.copyTo(output)
                    session.fsync(output)
                }
            }
            val intent = Intent(context, InstallResultReceiver::class.java).setAction(InstallResultReceiver.ACTION)
            val pending = PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
            session.commit(pending.intentSender)
        }
    }

    private companion object {
        const val ALLOWED_PREFIX = "https://github.com/cgpablo/x-profiles-manager/releases/"
    }
}
