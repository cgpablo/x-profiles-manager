package com.xprofilesmanager.app.browser

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** Iconos de las pestañas secundarias. GeckoView no los da, así que se pide `/favicon.ico` del sitio y se guarda por dominio. */
object Favicons {
    private val cache = LruCache<String, Bitmap>(64)
    private val missing = HashSet<String>()
    private val pending = HashSet<String>()
    private val executor = Executors.newFixedThreadPool(2)
    private val main = Handler(Looper.getMainLooper())

    private fun hostOf(url: String): String? =
        runCatching { android.net.Uri.parse(url) }.getOrNull()
            ?.takeIf { it.scheme == "https" || it.scheme == "http" }?.host?.takeIf { it.isNotEmpty() }

    fun cached(url: String): Bitmap? = hostOf(url)?.let { cache.get(it) }

    /** Pide el icono del sitio si aún no se tiene; `onLoaded` se llama en el hilo principal cuando llega. */
    fun request(url: String, onLoaded: () -> Unit) {
        val host = hostOf(url) ?: return
        synchronized(this) {
            if (cache.get(host) != null || host in missing || !pending.add(host)) return
        }
        executor.execute {
            val bitmap = runCatching {
                val connection = URL("https://$host/favicon.ico").openConnection() as HttpURLConnection
                connection.connectTimeout = 4000
                connection.readTimeout = 4000
                connection.instanceFollowRedirects = true
                try {
                    if (connection.responseCode == 200) connection.inputStream.use { BitmapFactory.decodeStream(it) } else null
                } finally {
                    connection.disconnect()
                }
            }.getOrNull()
            synchronized(this) {
                pending.remove(host)
                if (bitmap != null) cache.put(host, bitmap) else missing.add(host)
            }
            if (bitmap != null) main.post { onLoaded() }
        }
    }
}
