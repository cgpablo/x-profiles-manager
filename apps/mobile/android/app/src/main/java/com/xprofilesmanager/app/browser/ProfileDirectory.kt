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
        val label: String = "active",
        /** Datos del personaje (JSON con ig, x, tiktok y sc), para "Character info" del menú del perfil. */
        val fcInfo: String? = null
    ) {
        fun withLabel(newLabel: String) = Entry(id, name, color, starred, account, folderId, badge, username, password, pin, newLabel, fcInfo)
        fun withFolder(newFolderId: String?) = Entry(id, name, color, starred, account, newFolderId, badge, username, password, pin, label, fcInfo)
    }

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

    /** Cambios de etiqueta hechos desde el navegador que el gestor (JS) aún no ha guardado. */
    private val pendingLabels = linkedMapOf<String, String>()

    /** Cambia la etiqueta de un perfil desde el menú del panel: se ve ya y se guarda en el gestor al volver a él. */
    fun setLabel(profileId: String, label: String) {
        synchronized(pendingLabels) { pendingLabels[profileId] = label }
        entries = entries.map { if (it.id == profileId) it.withLabel(label) else it }
        listeners.forEach { it.onChanged() }
    }

    /** Cambios de carpeta hechos desde el navegador que el gestor (JS) aún no ha guardado. */
    private val pendingFolders = linkedMapOf<String, String>()

    /** Mueve un perfil a otra carpeta desde el menú del panel: se ve ya y se guarda en el gestor al volver a él. */
    fun setFolder(profileId: String, folderId: String) {
        synchronized(pendingFolders) { pendingFolders[profileId] = folderId }
        entries = entries.map { if (it.id == profileId) it.withFolder(folderId) else it }
        listeners.forEach { it.onChanged() }
    }

    fun takePendingFolders(): Map<String, String> = synchronized(pendingFolders) {
        val copy = LinkedHashMap(pendingFolders)
        pendingFolders.clear()
        copy
    }

    @Volatile
    private var requestedView: String? = null

    /** Pide al gestor que abra una de sus vistas al volver a él (p. ej. "post-helper"). */
    fun requestManagerView(view: String) { requestedView = view }

    fun takeRequestedView(): String? = requestedView.also { requestedView = null }

    fun takePendingLabels(): Map<String, String> = synchronized(pendingLabels) {
        val copy = LinkedHashMap(pendingLabels)
        pendingLabels.clear()
        copy
    }

    fun set(list: List<Entry>, folderList: List<Folder>, linkList: List<Link> = emptyList()) {
        // Lo que el gestor aún no ha guardado manda sobre lo que trae la lista
        val pending = synchronized(pendingLabels) { LinkedHashMap(pendingLabels) }
        val pendingMoves = synchronized(pendingFolders) { LinkedHashMap(pendingFolders) }
        entries = if (pending.isEmpty() && pendingMoves.isEmpty()) list else list.map { e ->
            val labelled = pending[e.id]?.let { e.withLabel(it) } ?: e
            pendingMoves[e.id]?.let { labelled.withFolder(it) } ?: labelled
        }
        folders = folderList
        links = linkList
        listeners.forEach { it.onChanged() }
    }
}
