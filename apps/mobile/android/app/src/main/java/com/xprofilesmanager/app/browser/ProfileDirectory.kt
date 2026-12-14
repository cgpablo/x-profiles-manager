package com.xprofilesmanager.app.browser

/** Perfiles y carpetas (lo mínimo para mostrarlos) que el gestor entrega para el panel lateral del navegador. */
object ProfileDirectory {
    class Entry(
        val id: String,
        val name: String,
        val color: String?,
        val starred: Boolean,
        val account: String?,
        val folderId: String?,
        val badge: Int = 0,
        val username: String? = null,
        val password: String? = null,
        val pin: String? = null,
        /** "active" o "inactive": los inactivos se ocultan por defecto, como en el gestor. */
        val label: String = "active"
    )

    class Folder(val id: String, val name: String, val color: String?, val label: String = "active")

    /** Enlace externo del gestor (solo http o https): en el navegador se abre en una pestaña nueva. */
    class Link(val id: String, val label: String, val url: String)

    @Volatile
    var entries: List<Entry> = emptyList()
        private set

    @Volatile
    var folders: List<Folder> = emptyList()
        private set

    @Volatile
    var links: List<Link> = emptyList()
        private set

    fun interface Listener {
        fun onChanged()
    }

    private val listeners = java.util.concurrent.CopyOnWriteArrayList<Listener>()
    fun addListener(l: Listener) = listeners.add(l)
    fun removeListener(l: Listener) = listeners.remove(l)

    fun set(list: List<Entry>, folderList: List<Folder>, linkList: List<Link> = emptyList()) {
        entries = list
        folders = folderList
        links = linkList
        listeners.forEach { it.onChanged() }
    }
}
