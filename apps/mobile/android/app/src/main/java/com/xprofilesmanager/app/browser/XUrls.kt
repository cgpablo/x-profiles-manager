package com.xprofilesmanager.app.browser

/** Rutas de X y reglas para saber en qué estado está una sesión (mismas listas que `launcher.ts` de desktop). */
object XUrls {
    const val HOME = "https://x.com"
    const val LOGIN_FLOW = "https://x.com/i/flow/login"
    const val CHAT = "https://x.com/i/chat"
    const val COMPOSE = "https://x.com/compose/post"
    fun status(tweetId: String) = "https://x.com/i/status/$tweetId"
    const val PIN_RECOVERY_PATH = "/i/chat/pin/recovery"

    private val LOGGED_IN_PATHS = listOf("/home", "/notifications", "/messages", "/i/bookmarks", "/i/premium", "/compose/")
    private val HOME_LIKE_PATHS = listOf("/home", "/notifications", "/i/history", "/i/chat")

    fun isX(url: String) = url.contains("x.com") || url.contains("twitter.com")

    /** Páginas de YouTube (también YouTube Music y la versión móvil): se abren en el reproductor pequeño del panel. */
    fun isYouTube(url: String): Boolean {
        val host = runCatching { android.net.Uri.parse(url).host }.getOrNull() ?: return false
        return host == "youtube.com" || host.endsWith(".youtube.com")
    }

    private val TITLE_BADGE = Regex("^\\s*\\((\\d{1,4})\\+?\\)")

    /** X pone las notificaciones pendientes al principio del título: `(3) Home / X`. */
    fun badgeFromTitle(title: String): Int = TITLE_BADGE.find(title)?.groupValues?.get(1)?.toIntOrNull() ?: 0

    fun isLoggedIn(url: String) = isX(url) && LOGGED_IN_PATHS.any { url.contains(it) }

    fun isHomeLike(url: String) = isX(url) && HOME_LIKE_PATHS.any { url.contains(it) }
}
