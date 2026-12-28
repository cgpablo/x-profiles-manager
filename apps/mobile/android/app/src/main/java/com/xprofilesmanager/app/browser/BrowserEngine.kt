package com.xprofilesmanager.app.browser

import android.content.Context
import android.util.Log
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebExtensionController

/** El motor GeckoView: un único `GeckoRuntime` para toda la app, con las extensiones preparadas. */
object BrowserEngine {
    private const val TAG = "XBrowser"
    private const val HELPER_URI = "resource://android/assets/messaging/"
    private const val HELPER_ID = "xprofiles-helper@local"
    private const val CONTROL_PANEL_ID = "{5cce4ab5-3d47-41b9-af5e-8203eea05245}"
    private const val CONTROL_PANEL_XPI =
        "https://addons.mozilla.org/firefox/downloads/latest/control-panel-for-twitter/latest.xpi"
    // Fork de Control Panel for Twitter empaquetado en la APK (assets/control-panel-fork), ver scripts/bundle-twitter-fork.sh
    private const val FORK_URI = "resource://android/assets/control-panel-fork/"
    private const val FORK_ID = "control-panel-for-twitter-fork@xprofiles.local"
    private const val UBLOCK_ID = "uBlock0@raymondhill.net"
    private const val UBLOCK_XPI = "https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi"
    private const val YOUTUBE_CP_ID = "control-panel-for-youtube@jbscript.dev"
    private const val YOUTUBE_CP_XPI = "https://addons.mozilla.org/firefox/downloads/latest/control-panel-for-youtube/latest.xpi"

    private const val PREFS = "extension_updates"
    private const val KEY_LAST_CHECK = "last_check"
    private const val KEY_USE_FORK = "twitter_use_fork"
    private const val UPDATE_INTERVAL_MS = 12 * 60 * 60 * 1000L

    private var runtime: GeckoRuntime? = null
    private var appContext: Context? = null

    /** Control Panel for Twitter de AMO y el fork integrado: solo uno está activo a la vez (el elegido en los ajustes). */
    private var official: WebExtension? = null
    private var fork: WebExtension? = null
    private var useFork = false
    val usingFork: Boolean get() = useFork

    /** `official` o `fork`, como llega de los ajustes. Si cambia, se activa la extensión elegida y se desactiva la otra. */
    fun setTwitterSource(context: Context, source: String?) {
        val wantFork = source == "fork"
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (wantFork == prefs.getBoolean(KEY_USE_FORK, false)) return
        useFork = wantFork
        prefs.edit().putBoolean(KEY_USE_FORK, wantFork).apply()
        applyTwitterSource()
    }

    private fun applyTwitterSource() {
        val controller = runtime?.webExtensionController ?: return
        val src = WebExtensionController.EnableSource.APP
        if (useFork) {
            controller.ensureBuiltIn(FORK_URI, FORK_ID).accept(
                { ext ->
                    if (ext == null) { Log.e(TAG, "Control Panel fork not available"); return@accept }
                    fork = ext
                    // Solo se apaga la oficial cuando el fork ya está listo: si falla, sigue funcionando la oficial
                    official?.let { controller.disable(it, src) }
                    controller.enable(ext, src).accept(
                        { enabled -> ExtensionBridge.bind(enabled ?: ext) },
                        { err -> Log.e(TAG, "Control Panel fork enable failed", err) }
                    )
                },
                { err -> Log.e(TAG, "Control Panel fork install failed (is it bundled in the APK?)", err) }
            )
        } else {
            fork?.let { controller.disable(it, src) }
            val ext = official ?: return
            controller.enable(ext, src).accept(
                { enabled -> ExtensionBridge.bind(enabled ?: ext) },
                { err -> Log.e(TAG, "Control Panel enable failed", err) }
            )
        }
    }

    private fun officialReady(ext: WebExtension) {
        official = ext
        if (useFork) applyTwitterSource() else ExtensionBridge.bind(ext)
    }

    /**
     * GeckoView no actualiza las extensiones por su cuenta: hay que pedirlo. Se hace al arrancar el motor, como
     * mucho cada 12 h, o cuando el usuario lo pide (`force`). `onDone` recibe la versión resultante.
     */
    fun checkForUpdate(force: Boolean, onDone: ((String?) -> Unit)? = null) {
        val controller = runtime?.webExtensionController
        // El fork va dentro de la APK: se actualiza con la app, no desde AMO
        if (useFork) { onDone?.invoke(ExtensionBridge.extension?.metaData?.version); return }
        val ext = official ?: ExtensionBridge.extension
        val prefs = appContext?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (controller == null || ext == null || prefs == null) { onDone?.invoke(null); return }
        val now = System.currentTimeMillis()
        if (!force && now - prefs.getLong(KEY_LAST_CHECK, 0) < UPDATE_INTERVAL_MS) { onDone?.invoke(null); return }
        prefs.edit().putLong(KEY_LAST_CHECK, now).apply()
        controller.update(ext).accept(
            { updated ->
                // Sin actualización disponible, Gecko devuelve null
                if (updated == null) {
                    Log.i(TAG, "Control Panel update check: ${ext.metaData.version}, updated=false")
                    onDone?.invoke(ext.metaData.version)
                    return@accept
                }
                // Como en install(), el objeto de update() llega sin opciones ni acción: se pide de nuevo a list()
                controller.list().accept(
                    { all ->
                        val fresh = all?.firstOrNull { it.id == CONTROL_PANEL_ID } ?: updated
                        officialReady(fresh)
                        Log.i(TAG, "Control Panel update check: ${fresh.metaData.version}, updated=true")
                        onDone?.invoke(fresh.metaData.version)
                    },
                    { err -> Log.e(TAG, "extension list failed after update", err); onDone?.invoke(updated.metaData.version) }
                )
            },
            { err -> Log.e(TAG, "Control Panel update failed", err); onDone?.invoke(null) }
        )
    }

    /** Busca una versión nueva de uBlock Origin (el botón Actualizar de su pestaña). `onDone` recibe la versión resultante. */
    fun updateYoutubeCp(onDone: (String?) -> Unit) {
        val controller = runtime?.webExtensionController
        val ext = youtubeCp
        if (controller == null || ext == null) { onDone(null); return }
        controller.update(ext).accept(
            { updated ->
                if (updated == null) { onDone(ext.metaData.version); return@accept }
                controller.list().accept(
                    { all ->
                        val fresh = all?.firstOrNull { it.id == YOUTUBE_CP_ID } ?: updated
                        youtubeCp = fresh
                        onDone(fresh.metaData.version)
                    },
                    { err -> Log.e(TAG, "extension list failed after Control Panel for YouTube update", err); onDone(updated.metaData.version) }
                )
            },
            { err -> Log.e(TAG, "Control Panel for YouTube update failed", err); onDone(null) }
        )
    }

    fun updateUblock(onDone: (String?) -> Unit) {
        val controller = runtime?.webExtensionController
        val ext = ublock
        if (controller == null || ext == null) { onDone(null); return }
        controller.update(ext).accept(
            { updated ->
                if (updated == null) { onDone(ext.metaData.version); return@accept }
                controller.list().accept(
                    { all ->
                        val fresh = all?.firstOrNull { it.id == UBLOCK_ID } ?: updated
                        ublock = fresh
                        onDone(fresh.metaData.version)
                    },
                    { err -> Log.e(TAG, "extension list failed after uBlock update", err); onDone(updated.metaData.version) }
                )
            },
            { err -> Log.e(TAG, "uBlock Origin update failed", err); onDone(null) }
        )
    }

    var helper: WebExtension? = null
        private set

    /** uBlock Origin, una vez instalado; su página de ajustes es la pestaña «uBlock» del panel de extensiones. */
    var ublock: WebExtension? = null
        private set

    fun ublockOptionsUrl(): String? = ublock?.metaData?.optionsPageUrl?.takeIf { it.isNotEmpty() }

    /** Control Panel for YouTube, una vez instalado; su página de ajustes es la pestaña «YouTube» del panel de extensiones. */
    var youtubeCp: WebExtension? = null
        private set

    fun youtubeCpOptionsUrl(): String? = youtubeCp?.metaData?.optionsPageUrl?.takeIf { it.isNotEmpty() }

    fun currentRuntime(): GeckoRuntime? = runtime

    /** Debe llamarse desde el hilo principal. */
    @Synchronized
    fun runtime(context: Context): GeckoRuntime {
        runtime?.let { return it }
        appContext = context.applicationContext
        useFork = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_USE_FORK, false)
        val created = GeckoRuntime.create(context.applicationContext)
        runtime = created
        setUpExtensions(created.webExtensionController)
        return created
    }

    private fun setUpExtensions(controller: WebExtensionController) {
        // Las extensiones son globales a todos los perfiles: se aceptan sus permisos al instalarlas
        controller.promptDelegate = object : WebExtensionController.PromptDelegate {
            override fun onInstallPromptRequest(
                extension: WebExtension,
                permissions: Array<String>,
                origins: Array<String>,
                dataCollectionPermissions: Array<String>
            ): GeckoResult<WebExtension.PermissionPromptResponse>? {
                Log.i(TAG, "installing ${extension.metaData.name} perms=${permissions.toList()} origins=${origins.toList()}")
                return GeckoResult.fromValue(WebExtension.PermissionPromptResponse(true, false, false))
            }

            override fun onUpdatePrompt(
                extension: WebExtension,
                newPermissions: Array<String>,
                newOrigins: Array<String>,
                newDataCollectionPermissions: Array<String>
            ): GeckoResult<AllowOrDeny>? {
                Log.i(TAG, "updating ${extension.metaData.name} newPerms=${newPermissions.toList()} newOrigins=${newOrigins.toList()}")
                return GeckoResult.fromValue(AllowOrDeny.ALLOW)
            }
        }

        controller.ensureBuiltIn(HELPER_URI, HELPER_ID).accept(
            { ext ->
                if (ext != null) {
                    helper = ext
                    SessionRegistry.onHelperReady(ext)
                    Log.i(TAG, "helper ready")
                }
            },
            { err -> Log.e(TAG, "helper install failed", err) }
        )

        controller.list().accept(
            { list ->
                val existing = list?.firstOrNull { it.id == UBLOCK_ID }
                if (existing != null) {
                    ublock = existing
                } else {
                    Log.i(TAG, "installing uBlock Origin")
                    controller.install(UBLOCK_XPI).accept(
                        {
                            // Como con Control Panel, el objeto de install() llega sin la URL de opciones: se pide de nuevo a list()
                            controller.list().accept(
                                { all -> ublock = all?.firstOrNull { it.id == UBLOCK_ID } ?: it },
                                { err -> Log.e(TAG, "extension list failed after uBlock install", err) }
                            )
                        },
                        { err -> Log.e(TAG, "uBlock Origin install failed", err) }
                    )
                }
                val youtubeCpInstalled = list?.firstOrNull { it.id == YOUTUBE_CP_ID }
                if (youtubeCpInstalled != null) {
                    youtubeCp = youtubeCpInstalled
                } else {
                    Log.i(TAG, "installing Control Panel for YouTube")
                    controller.install(YOUTUBE_CP_XPI).accept(
                        {
                            // Como con las demás, el objeto de install() llega sin la URL de opciones: se pide de nuevo a list()
                            controller.list().accept(
                                { all -> youtubeCp = all?.firstOrNull { it.id == YOUTUBE_CP_ID } ?: it },
                                { err -> Log.e(TAG, "extension list failed after Control Panel for YouTube install", err) }
                            )
                        },
                        { err -> Log.e(TAG, "Control Panel for YouTube install failed", err) }
                    )
                }
                val installed = list?.firstOrNull { it.id == CONTROL_PANEL_ID }
                if (installed != null) {
                    officialReady(installed)
                    checkForUpdate(force = false)
                } else {
                    Log.i(TAG, "installing Control Panel for Twitter")
                    controller.install(CONTROL_PANEL_XPI).accept(
                        { installedNow ->
                            // El objeto que devuelve install() llega sin la URL de opciones: se pide de nuevo a list()
                            controller.list().accept(
                                { all ->
                                    val ext = all?.firstOrNull { it.id == CONTROL_PANEL_ID } ?: installedNow
                                    ext?.let { officialReady(it) }
                                },
                                { err -> Log.e(TAG, "extension list failed after install", err) }
                            )
                        },
                        { err -> Log.e(TAG, "Control Panel install failed", err) }
                    )
                }
            },
            { err -> Log.e(TAG, "extension list failed", err) }
        )
    }
}
