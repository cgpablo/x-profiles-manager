package com.xprofilesmanager.app.browser

import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.xprofilesmanager.app.NativeTheme
import com.xprofilesmanager.app.R
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView

/**
 * Pantalla del navegador: la sesión de Gecko del perfil activo a pantalla completa, una barra con los perfiles
 * abiertos para cambiar entre ellos, y el panel flotante de las extensiones. Las sesiones no son de esta pantalla
 * (viven en [SessionRegistry]): cerrarla con "Gestor" no cierra los perfiles.
 */
class BrowserActivity : AppCompatActivity() {

    lateinit var geckoView: GeckoView
        private set
    private lateinit var popupView: GeckoView
    private lateinit var popupOverlay: View
    private lateinit var popupPanel: View
    private lateinit var popupTitle: TextView
    private lateinit var chips: LinearLayout
    private lateinit var tabsBar: View
    private lateinit var tabsRow: LinearLayout
    private lateinit var tabsScroll: android.widget.HorizontalScrollView
    private var resumed = false
    private lateinit var panelHost: android.widget.FrameLayout
    private lateinit var divider: View

    // Panel de perfiles: junto a la página (tablet / horizontal) o por encima de ella, como un cajón (móvil en vertical)
    private lateinit var contentArea: android.widget.FrameLayout
    private lateinit var contentRow: android.widget.LinearLayout
    private lateinit var panelDock: android.widget.LinearLayout
    private lateinit var panelScrim: View
    private var panelOverlay: Boolean? = null
    private lateinit var panel: ProfilePanel
    private var panelWidthPx = 0
    private val palette get() = NativeTheme.palette
    private val themeListener = NativeTheme.Listener { runOnUiThread { applyTheme() } }
    private val directoryListener = ProfileDirectory.Listener { runOnUiThread { panel.render() } }

    var currentProfileId: String? = null
        private set
    private var popupSession: GeckoSession? = null
    /** Pestaña abierta en el panel de extensiones: 0 = Control Panel, 1 = uBlock, null = otro panel. */
    private var popupTab: Int? = null
    private val handler = Handler(Looper.getMainLooper())
    private val registryListener = SessionRegistry.Listener { runOnUiThread { onSessionsChanged() } }

    private var filePickCallback: ((List<android.net.Uri>) -> Unit)? = null
    private val filePicker = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()) { res ->
        val data = res.data
        val uris = mutableListOf<android.net.Uri>()
        if (res.resultCode == RESULT_OK && data != null) {
            data.data?.let { uris.add(it) }
            data.clipData?.let { clip -> for (i in 0 until clip.itemCount) uris.add(clip.getItemAt(i).uri) }
        }
        android.util.Log.i("XBrowser", "file picked: code=${res.resultCode} uris=$uris callback=${filePickCallback != null}")
        filePickCallback?.invoke(uris)
        filePickCallback = null
    }

    fun pickFiles(mimeTypes: Array<String>, multiple: Boolean, onResult: (List<android.net.Uri>) -> Unit) {
        filePickCallback?.invoke(emptyList())
        filePickCallback = onResult
        android.util.Log.i("XBrowser", "file prompt: types=${mimeTypes.toList()} multiple=$multiple")
        val intent = android.content.Intent(android.content.Intent.ACTION_GET_CONTENT).apply {
            addCategory(android.content.Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(android.content.Intent.EXTRA_ALLOW_MULTIPLE, multiple)
        }
        filePicker.launch(intent)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        NativeTheme.load(this)
        enableEdgeToEdge(
            statusBarStyle = androidx.activity.SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = androidx.activity.SystemBarStyle.dark(Color.TRANSPARENT)
        )
        setContentView(R.layout.activity_browser)
        // La app se dibuja bajo las barras del sistema: se reserva su espacio para que los toques lleguen a la app
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.browserRoot)) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            // Con el teclado (y su fila de sugerencias) abierto, el navegador se encoge para que no tape los campos
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            insets
        }

        geckoView = findViewById(R.id.geckoview)
        popupView = findViewById(R.id.popupView)
        popupOverlay = findViewById(R.id.popupOverlay)
        popupPanel = findViewById(R.id.popupPanel)
        popupTitle = findViewById(R.id.popupTitle)
        chips = findViewById(R.id.chips)
        tabsBar = findViewById(R.id.tabsBar)
        tabsRow = findViewById(R.id.tabsRow)
        tabsScroll = findViewById(R.id.tabsScroll)
        tabsRow.setOnDragListener(reorderListener(tabsRow, "tab") { index ->
            val ps = currentSession()
            val tab = dragTab
            if (ps != null && tab != null) SessionRegistry.moveTab(ps, tab, index)
        })
        chips.setOnDragListener(reorderListener(chips, "chip") { index ->
            dragProfile?.let { SessionRegistry.moveSession(it, index) }
        })
        installRightClick()
        panelHost = findViewById(R.id.panelHost)
        divider = findViewById(R.id.divider)
        // Un enlace del gestor se abre en una pestaña nueva del perfil que se está viendo
        panel = ProfilePanel(this, { openProfile(it) }) { url ->
            currentSession()?.let { SessionRegistry.openTab(it, url, activate = true) }
        }
        // Desliza el panel hacia la derecha (de donde viene) para ocultarlo
        val panelSwipe = SwipeLayout(this, 1) { setPanelOpen(false) }
        panelSwipe.addView(panel.view, android.widget.FrameLayout.LayoutParams(-1, -1))
        // Columna del panel: la lista de perfiles y, debajo, el reproductor pequeño de YouTube (oculto hasta que se abre un enlace)
        panelColumn = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        panelColumn.addView(panelSwipe, LinearLayout.LayoutParams(-1, 0, 1f))
        buildMiniPlayer()
        panelColumn.addView(miniBox, LinearLayout.LayoutParams(-1, -2))
        panelHost.addView(panelColumn, android.widget.FrameLayout.LayoutParams(-1, -1))
        panelHost.addOnLayoutChangeListener { _, l, _, r, _, ol, _, or, _ -> if (r - l != or - ol) updateMiniSize() }
        findViewById<View>(R.id.btnPanel).setOnClickListener { setPanelOpen(panelHost.visibility != View.VISIBLE) }
        setUpPanelDock()
        setUpDivider()
        ProfileDirectory.addListener(directoryListener)
        NativeTheme.addListener(themeListener)
        applyTheme()

        popupOverlay.setOnClickListener { closePopup() }
        findViewById<View>(R.id.btnClosePopup).setOnClickListener { closePopup() }
        findViewById<View>(R.id.btnUpdateExt).setOnClickListener { updateExtension() }
        findViewById<View>(R.id.popupTabCpt).setOnClickListener { showOptionsPage(0) }
        findViewById<View>(R.id.popupTabUblock).setOnClickListener { showOptionsPage(1) }
        findViewById<View>(R.id.popupTabYoutube).setOnClickListener { showOptionsPage(2) }
        findViewById<View>(R.id.btnManager).setOnClickListener { finish() }
        // Post Helper necesita los datos del gestor (viven en su WebView): se vuelve al gestor y se abre allí
        findViewById<View>(R.id.btnPostHelper).setOnClickListener {
            ProfileDirectory.requestManagerView("post-helper")
            finish()
        }
        findViewById<View>(R.id.btnBack).setOnClickListener { currentSession()?.displayed?.goBack() }
        findViewById<View>(R.id.btnForward).setOnClickListener { currentSession()?.displayed?.goForward() }
        findViewById<View>(R.id.btnReload).setOnClickListener { currentSession()?.displayed?.reload() }
        setUpUrlField()
        findViewById<View>(R.id.btnMenu).setOnClickListener { showMenu(it) }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val session = currentSession()
                val tab = session?.activeTab
                val imeVisible = ViewCompat.getRootWindowInsets(window.decorView)?.isVisible(WindowInsetsCompat.Type.ime()) == true
                when {
                    miniFull -> toggleMiniFull()
                    // Con el teclado abierto, Atrás lo oculta antes de navegar o salir
                    imeVisible -> androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).hide(WindowInsetsCompat.Type.ime())
                    popupOverlay.visibility == View.VISIBLE -> closePopup()
                    session != null && tab != null ->
                        if (tab.canGoBack) tab.gecko?.goBack() else SessionRegistry.closeTab(session, tab)
                    session != null && session.canGoBack -> session.gecko.goBack()
                    else -> finish()
                }
            }
        })

        BrowserHost.activity = this
        if (savedWidth() > 0 && getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(KEY_OPEN, false)) setPanelOpen(true)
        SessionRegistry.addListener(registryListener)
        handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent) {
        val requested = intent.getStringExtra(EXTRA_PROFILE_ID)
        when {
            requested != null && SessionRegistry.get(requested) != null -> {
                // Desde el gestor se quiere ver la página principal del perfil
                SessionRegistry.get(requested)?.let { SessionRegistry.focusMain(it) }
                show(requested)
            }
            currentProfileId == null -> onSessionsChanged()
        }
    }

    fun isShowing(profileId: String): Boolean = currentProfileId == profileId && !isFinishing

    /** Si esa sesión de Gecko es la que se ve ahora mismo en pantalla (con la pantalla en primer plano). */
    fun isDisplaying(gecko: GeckoSession): Boolean = resumed && geckoView.session === gecko

    private fun currentSession(): ProfileSession? = currentProfileId?.let { SessionRegistry.get(it) }

    private fun show(profileId: String) {
        val ps = SessionRegistry.get(profileId) ?: return
        currentProfileId = profileId
        showCurrent()
    }

    /** Pone en la vista la sesión que toca del perfil actual (la principal o la pestaña activa). */
    fun showCurrent(force: Boolean = false) {
        val ps = currentSession() ?: return
        val target = ps.displayed
        if (force || geckoView.session !== target) {
            geckoView.releaseSession()
            geckoView.setSession(target)
        }
        // Las acciones de las extensiones necesitan saber cuál es la pestaña activa
        BrowserEngine.currentRuntime()?.webExtensionController?.let { controller ->
            SessionRegistry.all().forEach { p -> p.allGeckos().forEach { controller.setTabActive(it, it === target) } }
        }
        renderChips()
        renderTabs()
        renderNav()
    }

    fun tabsChanged() = runOnUiThread { renderTabs(); renderNav(); renderChips() }

    fun navChanged() = runOnUiThread { renderNav() }

    // ---- Barra de navegación: atrás, adelante, recargar y dirección ----

    private fun setUpUrlField() {
        val field = findViewById<android.widget.EditText>(R.id.urlField)
        field.setOnEditorActionListener { view, actionId, event ->
            val enter = event?.keyCode == android.view.KeyEvent.KEYCODE_ENTER && event.action == android.view.KeyEvent.ACTION_DOWN
            if (actionId == android.view.inputmethod.EditorInfo.IME_ACTION_GO || enter) {
                urlFromInput(view.text.toString())?.let { currentSession()?.displayed?.loadUri(it) }
                view.clearFocus()
                (getSystemService(INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager)
                    .hideSoftInputFromWindow(view.windowToken, 0)
                renderNav()
                true
            } else {
                false
            }
        }
        // Al salir del campo vuelve a enseñar la dirección real de la página
        field.setOnFocusChangeListener { _, focused -> if (!focused) renderNav() }
    }

    /** Dirección y botones de la pestaña que se está viendo (la principal o una secundaria). */
    private fun renderNav() {
        val ps = currentSession() ?: return
        val tab = ps.activeTab
        val url = if (tab != null) tab.url else ps.lastUrl
        val back = if (tab != null) tab.canGoBack else ps.canGoBack
        val forward = if (tab != null) tab.canGoForward else ps.canGoForward
        findViewById<View>(R.id.btnBack).apply { isEnabled = back; alpha = if (back) 1f else 0.35f }
        findViewById<View>(R.id.btnForward).apply { isEnabled = forward; alpha = if (forward) 1f else 0.35f }
        val field = findViewById<android.widget.EditText>(R.id.urlField)
        if (!field.hasFocus()) field.setText(if (url == "about:blank") "" else url)
    }

    /** El registro cambió (se abrió o cerró un perfil): se refresca la barra y, si el activo ya no existe, se cambia. */
    private fun onSessionsChanged() {
        panel.render()
        val ids = SessionRegistry.ids()
        if (ids.isEmpty()) {
            finish()
            return
        }
        val current = currentProfileId
        if (current == null || current !in ids) {
            currentProfileId = null
            show(ids.first())
        } else {
            renderChips()
        }
    }

    /** Se llama justo antes de cerrar una sesión: hay que soltarla de la vista antes. */
    fun detach(ps: ProfileSession) {
        if (currentProfileId == ps.profileId) {
            geckoView.releaseSession()
            currentProfileId = null
        }
    }

    /** La sesión se reabrió tras un fallo del proceso de contenido: se vuelve a poner en la vista. */
    fun reattach(ps: ProfileSession) {
        if (currentProfileId == ps.profileId) showCurrent(force = true)
    }

    // ---- Pestañas secundarias ----

    /**
     * La barra de pestañas está siempre presente (con altura fija) para que la vista de X no cambie de tamaño
     * al pasar de un perfil con pestañas a otro sin ellas. El `+` queda fuera del scroll, siempre a mano.
     */
    private var dragTab: Tab? = null
    private var dragProfile: String? = null

    /** Empieza a arrastrar `view` con una pulsación larga; `kind` distingue pestañas de chips de perfil. */
    private fun startReorder(view: View, kind: String, prepare: () -> Unit): Boolean {
        prepare()
        view.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS)
        return view.startDragAndDrop(android.content.ClipData.newPlainText(kind, kind), View.DragShadowBuilder(view), view, 0)
    }

    /** Recibe el arrastre sobre `row` y avisa de la posición entre los hijos marcados con `kind` donde se ha soltado. */
    private fun reorderListener(row: LinearLayout, kind: String, onDrop: (Int) -> Unit) = View.OnDragListener { _, event ->
        when (event.action) {
            android.view.DragEvent.ACTION_DRAG_STARTED -> event.clipDescription?.label == kind
            android.view.DragEvent.ACTION_DROP -> {
                var index = 0
                for (i in 0 until row.childCount) {
                    val child = row.getChildAt(i)
                    if (child.tag == kind && child !== event.localState && event.x > child.left + child.width / 2f) index++
                }
                onDrop(index)
                true
            }
            else -> true
        }
    }

    private fun renderTabs() {
        val ps = currentSession()
        tabsRow.removeAllViews()
        if (ps == null) return
        val c = palette
        val dp = resources.displayMetrics.density
        var selectedView: View? = null

        fun addTab(label: String, selected: Boolean, dimmed: Boolean, onClick: () -> Unit, onClose: (() -> Unit)?, icon: android.graphics.Bitmap? = null, dragged: Tab? = null, pinned: Boolean = false) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumWidth = (92 * dp).toInt()
                background = GradientDrawable().apply {
                    val r = 10 * dp
                    cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
                    setColor(if (selected) c.surface else Color.TRANSPARENT)
                }
                setOnClickListener { onClick() }
            }
            if (pinned) {
                // Chincheta: la pestaña principal no se cierra ni se mueve
                row.addView(android.widget.ImageView(this).apply {
                    setImageResource(R.drawable.ic_pin)
                    setColorFilter(if (selected) c.text else c.muted)
                    scaleType = android.widget.ImageView.ScaleType.FIT_CENTER
                }, LinearLayout.LayoutParams((13 * dp).toInt(), (13 * dp).toInt()).apply { marginStart = (10 * dp).toInt() })
            }
            if (icon != null) {
                row.addView(android.widget.ImageView(this).apply {
                    setImageBitmap(icon)
                    scaleType = android.widget.ImageView.ScaleType.FIT_CENTER
                }, LinearLayout.LayoutParams((14 * dp).toInt(), (14 * dp).toInt()).apply { marginStart = (10 * dp).toInt() })
            }
            row.addView(TextView(this).apply {
                text = label
                setTextColor(if (selected) c.text else c.muted)
                setTypeface(typeface, if (selected) android.graphics.Typeface.BOLD else android.graphics.Typeface.NORMAL)
                textSize = 13f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                maxWidth = (170 * dp).toInt()
                setPadding(((if (icon != null || pinned) 6 else 14) * dp).toInt(), 0, (if (onClose == null) 14 else 4) * dp.toInt(), 0)
            }, LinearLayout.LayoutParams(-2, -2))
            if (onClose != null) {
                row.addView(android.widget.ImageView(this).apply {
                    setImageResource(R.drawable.ic_close)
                    setColorFilter(c.muted)
                    contentDescription = tt("Cerrar pestaña", "Close tab")
                    setPadding((7 * dp).toInt(), (7 * dp).toInt(), (7 * dp).toInt(), (7 * dp).toInt())
                    setOnClickListener { onClose() }
                }, LinearLayout.LayoutParams((28 * dp).toInt(), (28 * dp).toInt()).apply { marginEnd = (6 * dp).toInt() })
            }
            // Raya de acento bajo la pestaña seleccionada
            val tab = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                alpha = if (dimmed) 0.55f else 1f
            }
            tab.addView(row, LinearLayout.LayoutParams(-2, 0, 1f))
            tab.addView(View(this).apply { setBackgroundColor(if (selected) c.primary else Color.TRANSPARENT) },
                LinearLayout.LayoutParams(-1, (2 * dp).toInt()))
            tabsRow.addView(tab, LinearLayout.LayoutParams(-2, -1).apply { marginEnd = (3 * dp).toInt() })
            // Pestañas secundarias: pulsación larga y arrastrar para cambiarlas de sitio
            if (dragged != null) {
                tab.tag = "tab"
                row.setOnLongClickListener { startReorder(tab, "tab") { dragTab = dragged } }
            }
            if (selected) selectedView = tab
        }

        addTab(tt("Principal", "Main"), ps.activeTab == null, false, { SessionRegistry.selectTab(ps, null) }, null, pinned = true)
        for (tab in ps.tabs.toList()) {
            val title = tab.title.ifEmpty { runCatching { android.net.Uri.parse(tab.url).host }.getOrNull() ?: tt("Pestaña", "Tab") }
            addTab(title, ps.activeTab === tab, tab.gecko == null, { SessionRegistry.selectTab(ps, tab) }, { SessionRegistry.closeTab(ps, tab) }, Favicons.cached(tab.url), tab)
        }
        // El + va justo después de la última pestaña
        tabsRow.addView(TextView(this).apply {
            text = "+"
            setTextColor(c.primary)
            textSize = 20f
            gravity = Gravity.CENTER
            contentDescription = tt("Nueva pestaña", "New tab")
            setOnClickListener { SessionRegistry.openTab(ps, XUrls.HOME, activate = true) }
            // Pulsación larga: pedir la dirección de la pestaña nueva
            setOnLongClickListener {
                performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS)
                showNewTabDialog(ps)
                true
            }
        }, LinearLayout.LayoutParams((36 * dp).toInt(), -1))
        // La pestaña activa siempre a la vista
        selectedView?.let { v -> tabsScroll.post { tabsScroll.smoothScrollTo(maxOf(0, v.left - (24 * dp).toInt()), 0) } }
    }

    /** Dirección que escribe el usuario -> URL: con esquema tal cual, con pinta de dominio se completa y si no se busca en Google. */
    private fun urlFromInput(input: String): String? {
        val text = input.trim()
        if (text.isEmpty()) return null
        if (Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://").containsMatchIn(text)) return text
        if (!text.contains(' ') && text.contains('.')) return "https://$text"
        return "https://www.google.com/search?q=" + android.net.Uri.encode(text)
    }

    /** Pulsación larga en el +: tarjeta con un campo para escribir la dirección de la pestaña nueva. */
    fun showNewTabDialog(ps: ProfileSession) {
        runOnUiThread {
            val c = palette
            val dp = resources.displayMetrics.density
            val dialog = android.app.Dialog(this)
            dialog.requestWindowFeature(android.view.Window.FEATURE_NO_TITLE)

            fun pill(fill: Int, stroke: Int?, radius: Float = 12f) = GradientDrawable().apply {
                cornerRadius = radius * dp
                setColor(fill)
                stroke?.let { setStroke((1 * dp).toInt(), it) }
            }

            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding((20 * dp).toInt(), (18 * dp).toInt(), (20 * dp).toInt(), (20 * dp).toInt())
                background = pill(c.bar, c.border, 18f)
            }
            card.addView(TextView(this).apply {
                text = tt("NUEVA PESTAÑA", "NEW TAB")
                setTextColor(c.muted)
                textSize = 11f
                letterSpacing = 0.08f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
            })

            val field = android.widget.EditText(this).apply {
                setText(XUrls.HOME)
                setSelectAllOnFocus(true)
                setTextColor(c.text)
                setHintTextColor(c.muted)
                hint = tt("Dirección o búsqueda", "Address or search")
                textSize = 14f
                isSingleLine = true
                inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
                imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_GO
                setPadding((12 * dp).toInt(), (10 * dp).toInt(), (12 * dp).toInt(), (10 * dp).toInt())
                background = pill(c.bg, c.border, 10f)
            }
            card.addView(field, LinearLayout.LayoutParams(-1, -2).apply { topMargin = (8 * dp).toInt(); bottomMargin = (14 * dp).toInt() })

            fun open() {
                val url = urlFromInput(field.text.toString()) ?: return
                dialog.dismiss()
                SessionRegistry.openTab(ps, url, activate = true)
            }

            val buttons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            fun button(label: String, primary: Boolean, onClick: () -> Unit) {
                buttons.addView(TextView(this).apply {
                    text = label
                    gravity = Gravity.CENTER
                    textSize = 14f
                    setTypeface(typeface, android.graphics.Typeface.BOLD)
                    setTextColor(if (primary) Color.WHITE else c.text)
                    background = if (primary) pill(c.primary, null, 12f) else pill(c.surface, c.border, 12f)
                    minHeight = (44 * dp).toInt()
                    setOnClickListener { onClick() }
                }, LinearLayout.LayoutParams(0, -2, 1f).apply { if (!primary) marginEnd = (10 * dp).toInt() })
            }
            button(tt("Cancelar", "Cancel"), primary = false) { dialog.dismiss() }
            button(tt("Abrir", "Open"), primary = true) { open() }
            card.addView(buttons, LinearLayout.LayoutParams(-1, -2))

            field.setOnEditorActionListener { _, actionId, _ ->
                if (actionId == android.view.inputmethod.EditorInfo.IME_ACTION_GO) { open(); true } else false
            }

            dialog.setContentView(card)
            dialog.show()
            dialog.window?.apply {
                setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT))
                setLayout(minOf((360 * dp).toInt(), resources.displayMetrics.widthPixels - (40 * dp).toInt()), android.view.WindowManager.LayoutParams.WRAP_CONTENT)
                setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE or android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
            }
            field.requestFocus()
        }
    }

    /** Menú de un enlace (pulsación larga o clic derecho): una tarjeta con el estilo de la app. */
    fun showLinkMenu(ps: ProfileSession, uri: String) {
        runOnUiThread {
            val c = palette
            val dp = resources.displayMetrics.density
            val dialog = android.app.Dialog(this)
            dialog.requestWindowFeature(android.view.Window.FEATURE_NO_TITLE)

            fun pill(fill: Int, stroke: Int?, radius: Float = 12f) = GradientDrawable().apply {
                cornerRadius = radius * dp
                setColor(fill)
                stroke?.let { setStroke((1 * dp).toInt(), it) }
            }

            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding((20 * dp).toInt(), (18 * dp).toInt(), (20 * dp).toInt(), (20 * dp).toInt())
                background = pill(c.bar, c.border, 18f)
            }
            card.addView(TextView(this).apply {
                text = tt("ENLACE", "LINK")
                setTextColor(c.muted)
                textSize = 11f
                letterSpacing = 0.08f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
            })
            card.addView(TextView(this).apply {
                text = uri
                setTextColor(c.text)
                textSize = 13f
                maxLines = 3
                ellipsize = android.text.TextUtils.TruncateAt.MIDDLE
                setPadding((12 * dp).toInt(), (10 * dp).toInt(), (12 * dp).toInt(), (10 * dp).toInt())
                background = pill(c.bg, c.border, 10f)
            }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = (8 * dp).toInt(); bottomMargin = (14 * dp).toInt() })

            // Tres acciones en fila: un círculo con icono y su etiqueta debajo
            val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            fun action(icon: Int, label: String, primary: Boolean, onClick: () -> Unit) {
                val cell = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER_HORIZONTAL
                    setOnClickListener { dialog.dismiss(); onClick() }
                }
                cell.addView(android.widget.ImageView(this).apply {
                    setImageResource(icon)
                    setColorFilter(if (primary) Color.WHITE else c.text)
                    contentDescription = label
                    setPadding((15 * dp).toInt(), (15 * dp).toInt(), (15 * dp).toInt(), (15 * dp).toInt())
                    background = GradientDrawable().apply {
                        shape = GradientDrawable.OVAL
                        setColor(if (primary) c.primary else c.surface)
                        if (!primary) setStroke((1 * dp).toInt(), c.border)
                    }
                }, LinearLayout.LayoutParams((54 * dp).toInt(), (54 * dp).toInt()))
                cell.addView(TextView(this).apply {
                    text = label
                    setTextColor(c.muted)
                    textSize = 12f
                    gravity = Gravity.CENTER
                    maxLines = 2
                }, LinearLayout.LayoutParams(-2, -2).apply { topMargin = (6 * dp).toInt() })
                actions.addView(cell, LinearLayout.LayoutParams(0, -2, 1f))
            }
            action(R.drawable.ic_open_new, tt("Pestaña nueva", "New tab"), primary = true) {
                SessionRegistry.openTab(ps, uri, activate = false)
                Toast.makeText(this, tt("Abierto en una pestaña nueva", "Opened in a new tab"), Toast.LENGTH_SHORT).show()
            }
            action(R.drawable.ic_arrow_forward, tt("Abrir aquí", "Open here"), primary = false) { ps.displayed.loadUri(uri) }
            action(R.drawable.ic_copy, tt("Copiar", "Copy"), primary = false) {
                val clipboard = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
                clipboard.setPrimaryClip(android.content.ClipData.newPlainText("enlace", uri))
                Toast.makeText(this, tt("Enlace copiado", "Link copied"), Toast.LENGTH_SHORT).show()
            }
            card.addView(actions, LinearLayout.LayoutParams(-1, -2))

            dialog.setContentView(card)
            dialog.show()
            dialog.window?.apply {
                setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT))
                setLayout(minOf((340 * dp).toInt(), resources.displayMetrics.widthPixels - (48 * dp).toInt()), android.view.WindowManager.LayoutParams.WRAP_CONTENT)
            }
        }
    }

    // ---- Clic derecho (ratón o touchpad) ----

    private var rightClickGesture = false
    private var synthesizingTouch = false

    /**
     * Android toma el botón secundario del ratón como "Atrás" y Gecko no lo trata como una pulsación larga. Se
     * consume el clic derecho y se reproduce una pulsación larga táctil en ese punto, así abre el mismo menú.
     */
    private fun installRightClick() {
        geckoView.setOnTouchListener { _, event ->
            if (synthesizingTouch) return@setOnTouchListener false
            val isMouse = event.getToolType(0) == MotionEvent.TOOL_TYPE_MOUSE
            when {
                isMouse && event.actionMasked == MotionEvent.ACTION_DOWN &&
                    (event.buttonState and MotionEvent.BUTTON_SECONDARY) != 0 -> {
                    rightClickGesture = true
                    longPressAt(event.x, event.y)
                    true
                }
                rightClickGesture -> {
                    if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
                        rightClickGesture = false
                    }
                    true
                }
                else -> false
            }
        }
    }

    private fun longPressAt(x: Float, y: Float) {
        val downTime = android.os.SystemClock.uptimeMillis()
        fun send(action: Int, eventTime: Long) {
            val event = MotionEvent.obtain(downTime, eventTime, action, x, y, 0)
            event.source = android.view.InputDevice.SOURCE_TOUCHSCREEN
            synthesizingTouch = true
            try {
                geckoView.dispatchTouchEvent(event)
            } finally {
                synthesizingTouch = false
                event.recycle()
            }
        }
        send(MotionEvent.ACTION_DOWN, downTime)
        // Se cancela (no se suelta) tras el tiempo de pulsación larga, para que no cuente como un clic
        handler.postDelayed({
            send(MotionEvent.ACTION_CANCEL, android.os.SystemClock.uptimeMillis())
        }, android.view.ViewConfiguration.getLongPressTimeout() + 300L)
    }

    override fun onResume() {
        super.onResume()
        resumed = true
    }

    override fun onPause() {
        resumed = false
        super.onPause()
    }

    // ---- Tema ----

    /** Contexto con el tema claro u oscuro elegido, para menús y diálogos. */
    fun themedContext(): android.content.Context = androidx.appcompat.view.ContextThemeWrapper(
        this,
        if (palette.light) androidx.appcompat.R.style.ThemeOverlay_AppCompat_Light
        else androidx.appcompat.R.style.ThemeOverlay_AppCompat_Dark
    )

    /** Pinta la pantalla con la paleta del tema elegido en el gestor. */
    private fun applyTheme() {
        val c = palette
        findViewById<View>(R.id.browserRoot).setBackgroundColor(c.bg)
        findViewById<View>(R.id.topBar).setBackgroundColor(c.bar)
        findViewById<android.widget.ImageView>(R.id.btnManager).apply {
            setColorFilter(c.text)
            background = GradientDrawable().apply {
                cornerRadius = 14 * resources.displayMetrics.density
                setColor(c.surface)
                setStroke((1 * resources.displayMetrics.density).toInt(), c.border)
            }
        }
        findViewById<TextView>(R.id.btnMenu).setTextColor(c.text)
        listOf(R.id.btnBack, R.id.btnForward, R.id.btnReload).forEach {
            findViewById<TextView>(it).apply {
                setTextColor(c.text)
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(c.surface)
                    setStroke((1 * resources.displayMetrics.density).toInt(), c.border)
                }
            }
        }
        findViewById<View>(R.id.navBar).setBackgroundColor(c.bg)
        findViewById<android.widget.EditText>(R.id.urlField).apply {
            setTextColor(c.text)
            setHintTextColor(c.muted)
            background = GradientDrawable().apply {
                cornerRadius = 16 * resources.displayMetrics.density
                setColor(c.bar)
                setStroke((1 * resources.displayMetrics.density).toInt(), c.border)
            }
        }
        findViewById<android.widget.ImageView>(R.id.btnPanel).setColorFilter(c.text)
        findViewById<android.widget.ImageView>(R.id.btnPostHelper).setColorFilter(c.text)
        tabsBar.setBackgroundColor(c.bg)
        findViewById<View>(R.id.tabsDivider).setBackgroundColor(c.border)
        divider.setBackgroundColor(c.bar)
        findViewById<View>(R.id.popupPanel).setBackgroundColor(c.bg)
        findViewById<View>(R.id.popupHeader).setBackgroundColor(c.surface)
        popupTitle.setTextColor(c.text)
        // Botones de la cabecera como el resto de la app: píldora con borde (Actualizar, con el color de acento)
        val dpi = resources.displayMetrics.density
        fun pillBackground(fill: Int, stroke: Int) = GradientDrawable().apply {
            cornerRadius = 16 * dpi
            setColor(fill)
            setStroke((1 * dpi).toInt(), stroke)
        }
        findViewById<TextView>(R.id.btnClosePopup).apply {
            setTextColor(c.text)
            background = pillBackground(c.bar, c.border)
        }
        findViewById<TextView>(R.id.btnUpdateExt).apply {
            setTextColor(c.primary)
            background = pillBackground(c.bar, c.primary)
        }
        // Iconos de las barras del sistema legibles sobre el fondo
        androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = c.light
            isAppearanceLightNavigationBars = c.light
        }
        applyStrings()
        panel.render()
        renderChips()
        renderTabs()
    }

    /** Textos de los controles del layout, en el idioma de la app. */
    private fun applyStrings() {
        findViewById<View>(R.id.btnManager).contentDescription = tt("Volver al gestor", "Back to the manager")
        findViewById<View>(R.id.btnPanel).contentDescription = tt("Panel de perfiles", "Profiles panel")
        findViewById<View>(R.id.btnPostHelper).contentDescription = tt("Asistente de posts", "Post Helper")
        findViewById<View>(R.id.btnBack).contentDescription = tt("Atrás", "Back")
        findViewById<View>(R.id.btnForward).contentDescription = tt("Adelante", "Forward")
        findViewById<View>(R.id.btnReload).contentDescription = tt("Recargar", "Reload")
        findViewById<android.widget.EditText>(R.id.urlField).hint = tt("Busca en Google o escribe una dirección", "Search Google or type an address")
        findViewById<TextView>(R.id.btnClosePopup).text = tt("Cerrar", "Close")
        findViewById<TextView>(R.id.popupTabCpt).text = "Twitter"
        findViewById<TextView>(R.id.popupTabUblock).text = "uBlock"
        findViewById<TextView>(R.id.popupTabYoutube).text = "YouTube"
        val update = findViewById<TextView>(R.id.btnUpdateExt)
        if (update.isEnabled) update.text = tt("Actualizar", "Update")
    }

    // ---- Panel lateral de perfiles (ancho ajustable arrastrando el divisor) ----

    private fun savedWidth(): Int =
        getSharedPreferences(PREFS, MODE_PRIVATE).getInt(KEY_WIDTH, (360 * resources.displayMetrics.density).toInt())

    // ---- Abrir el panel deslizando de derecha a izquierda ----
    // Se vigila el gesto en la actividad (antes de que lo reciba la página, sin vistas encima que tapen toques):
    // si empieza en la zona derecha de la pantalla y es claramente horizontal hacia la izquierda, se abre el panel
    // y la página recibe CANCEL.
    private var openGestureTracking = false
    private var openGestureConsuming = false
    private var openGestureStartX = 0f
    private var openGestureStartY = 0f

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        val dp = resources.displayMetrics.density
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                openGestureConsuming = false
                openGestureStartX = ev.rawX
                openGestureStartY = ev.rawY
                // Solo con el panel cerrado, sin ventana emergente y empezando en el 35 % derecho de la pantalla
                openGestureTracking = panelHost.visibility != View.VISIBLE &&
                    popupOverlay.visibility != View.VISIBLE &&
                    ev.rawX > resources.displayMetrics.widthPixels * 0.65f
            }
            MotionEvent.ACTION_MOVE -> if (openGestureTracking && !openGestureConsuming) {
                // Si la barra del divisor ya abrió el panel en este gesto, no se vuelve a abrir
                if (panelHost.visibility == View.VISIBLE) {
                    openGestureTracking = false
                    return super.dispatchTouchEvent(ev)
                }
                val dx = openGestureStartX - ev.rawX
                val dy = Math.abs(ev.rawY - openGestureStartY)
                if (dx > 64 * dp && dx > dy * 2) {
                    openGestureConsuming = true
                    openGestureTracking = false
                    val cancel = MotionEvent.obtain(ev)
                    cancel.action = MotionEvent.ACTION_CANCEL
                    super.dispatchTouchEvent(cancel)
                    cancel.recycle()
                    setPanelOpen(true)
                    return true
                }
                // Si ya va claramente en vertical es un scroll: se deja de vigilar
                if (dy > 32 * dp && dy > Math.abs(dx)) openGestureTracking = false
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> openGestureTracking = false
        }
        if (openGestureConsuming) {
            if (ev.actionMasked == MotionEvent.ACTION_UP || ev.actionMasked == MotionEvent.ACTION_CANCEL) openGestureConsuming = false
            return true
        }
        return super.dispatchTouchEvent(ev)
    }

    private fun setPanelOpen(open: Boolean) {
        if (open) panelWidthPx = savedWidth().coerceIn(minPanel(), maxPanel())
        panelHost.visibility = if (open) View.VISIBLE else View.GONE
        // Junto a la página, la barra del divisor se ve siempre (indica que hay un panel escondido a la derecha). Si el panel va por
        // encima (móvil en vertical) solo se ve con el panel abierto, para ajustar su ancho: abrirlo se hace deslizando.
        divider.visibility = if (open || panelOverlay != true) View.VISIBLE else View.GONE
        panelScrim.visibility = if (open && panelOverlay == true) View.VISIBLE else View.GONE
        if (open) {
            panelHost.layoutParams = panelHost.layoutParams.apply { width = panelWidthPx }
            panel.render()
        }
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(KEY_OPEN, open).apply()
    }

    private fun minPanel() = (220 * resources.displayMetrics.density).toInt()
    private fun maxPanel() = maxOf(minPanel(), (resources.displayMetrics.widthPixels * (if (overlayMode()) 0.88f else 0.7f)).toInt())

    private fun overlayMode() = resources.configuration.screenWidthDp < 600

    /**
     * Agrupa divisor y panel en `panelDock` y lo coloca según el ancho de la pantalla: en móvil en vertical va por encima de
     * la página (que no se deforma) con un velo detrás; si hay sitio, a su lado como siempre.
     */
    private fun setUpPanelDock() {
        val dp = resources.displayMetrics.density
        val browserFrame = findViewById<View>(R.id.browserFrame)
        val row = browserFrame.parent as android.widget.LinearLayout
        val root = row.parent as android.widget.LinearLayout
        val index = root.indexOfChild(row)
        val rowParams = row.layoutParams
        root.removeViewAt(index)
        contentArea = android.widget.FrameLayout(this)
        root.addView(contentArea, index, rowParams)
        contentArea.addView(row, android.widget.FrameLayout.LayoutParams(-1, -1))
        contentRow = row

        row.removeView(divider)
        row.removeView(panelHost)
        panelDock = android.widget.LinearLayout(this).apply { orientation = android.widget.LinearLayout.HORIZONTAL }
        panelDock.addView(divider, android.widget.LinearLayout.LayoutParams((20 * dp).toInt(), -1))
        panelDock.addView(panelHost, android.widget.LinearLayout.LayoutParams(0, -1))

        panelScrim = View(this).apply {
            setBackgroundColor(0x66000000)
            visibility = View.GONE
            setOnClickListener { setPanelOpen(false) }
        }
        contentArea.addView(panelScrim, android.widget.FrameLayout.LayoutParams(-1, -1))
        applyPanelMode()
    }

    private fun applyPanelMode() {
        val overlay = overlayMode()
        if (panelOverlay == overlay) return
        panelOverlay = overlay
        (panelDock.parent as? android.view.ViewGroup)?.removeView(panelDock)
        if (overlay) {
            contentArea.addView(panelDock, android.widget.FrameLayout.LayoutParams(-2, -1, Gravity.END))
        } else {
            contentRow.addView(panelDock, android.widget.LinearLayout.LayoutParams(-2, -1))
        }
        panelDock.elevation = if (overlay) 16 * resources.displayMetrics.density else 0f
        panelScrim.visibility = if (overlay && panelHost.visibility == View.VISIBLE) View.VISIBLE else View.GONE
        divider.visibility = if (panelHost.visibility == View.VISIBLE || !overlay) View.VISIBLE else View.GONE
        if (panelHost.visibility == View.VISIBLE) {
            panelWidthPx = panelWidthPx.coerceIn(minPanel(), maxPanel())
            panelHost.layoutParams = panelHost.layoutParams.apply { width = panelWidthPx }
        }
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        applyPanelMode()
    }

    private fun setUpDivider() {
        val dp = resources.displayMetrics.density
        var downX = 0f
        var moved = false
        var wasClosed = false
        divider.setOnTouchListener { v, event ->
            // Referencia para medir el ancho del panel: el contenedor que ocupa todo el ancho (fila o área superpuesta)
            val container = panelDock.parent as View
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    moved = false
                    wasClosed = panelHost.visibility != View.VISIBLE
                    v.parent.requestDisallowInterceptTouchEvent(true)
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    if (Math.abs(event.rawX - downX) > 8 * dp) moved = true
                    if (panelHost.visibility != View.VISIBLE) {
                        // Panel oculto: arrastrar la barra hacia la izquierda lo abre y sigue como ajuste de ancho
                        if (downX - event.rawX > 12 * dp) setPanelOpen(true) else return@setOnTouchListener true
                    }
                    val loc = IntArray(2)
                    container.getLocationOnScreen(loc)
                    val right = loc[0] + container.width
                    val raw = right - event.rawX - v.width / 2f
                    panelWidthPx = raw.toInt().coerceIn(minPanel() / 2, maxPanel())
                    panelHost.layoutParams = panelHost.layoutParams.apply { width = panelWidthPx }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (panelHost.visibility != View.VISIBLE) {
                        // Un toque sin arrastrar sobre la barra de un panel oculto también lo abre
                        if (wasClosed && !moved && event.actionMasked == MotionEvent.ACTION_UP) setPanelOpen(true)
                    } else if (panelWidthPx < minPanel()) {
                        setPanelOpen(false)
                    } else {
                        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putInt(KEY_WIDTH, panelWidthPx).apply()
                    }
                    true
                }
                else -> false
            }
        }
    }

    /** Abre un perfil desde el panel: cambia a él si ya está abierto; si no, lo abre aquí mismo. */
    private fun openProfile(profileId: String) {
        val entry = ProfileDirectory.entries.firstOrNull { it.id == profileId }
        SessionRegistry.open(this, profileId, entry?.name, entry?.color, null)
        show(profileId)
    }

    private fun renderChips() {
        chips.removeAllViews()
        val dp = resources.displayMetrics.density
        for (ps in SessionRegistry.all()) {
            val selected = ps.profileId == currentProfileId
            val profileColor = ps.color?.let { runCatching { Color.parseColor(it) }.getOrNull() }
            val fill = if (selected) (profileColor ?: palette.primary) else palette.surface
            // Texto oscuro sobre colores claros para que se lea
            val textColor = when {
                !selected -> palette.muted
                androidx.core.graphics.ColorUtils.calculateLuminance(fill) > 0.5 -> Color.parseColor("#111827")
                else -> Color.WHITE
            }
            val chip = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                background = GradientDrawable().apply {
                    cornerRadius = 14 * dp
                    setColor(fill)
                    profileColor?.let { setStroke((1.5f * dp).toInt(), it) }
                }
            }
            val label = TextView(this).apply {
                text = ps.name
                setTextColor(textColor)
                textSize = 12f
                gravity = Gravity.CENTER
                maxLines = 1
                minHeight = (28 * dp).toInt()
                setPadding((11 * dp).toInt(), 0, (2 * dp).toInt(), 0)
                setOnClickListener { show(ps.profileId) }
            }
            val close = android.widget.ImageView(this).apply {
                setImageResource(R.drawable.ic_close)
                setColorFilter(textColor)
                contentDescription = tt("Cerrar perfil", "Close profile")
                setPadding((6 * dp).toInt(), (7 * dp).toInt(), (8 * dp).toInt(), (7 * dp).toInt())
                setOnClickListener { SessionRegistry.close(ps.profileId) }
            }
            chip.addView(label)
            // Notificaciones pendientes del perfil (el número del título de X)
            val unread = ps.notifications()
            if (unread > 0) {
                chip.addView(TextView(this).apply {
                    text = if (unread > 99) "99+" else unread.toString()
                    setTextColor(Color.WHITE)
                    textSize = 10f
                    setTypeface(typeface, android.graphics.Typeface.BOLD)
                    gravity = Gravity.CENTER
                    minWidth = (16 * dp).toInt()
                    setPadding((4 * dp).toInt(), 0, (4 * dp).toInt(), 0)
                    background = GradientDrawable().apply { cornerRadius = 8 * dp; setColor(Color.parseColor("#EF4444")) }
                }, LinearLayout.LayoutParams(-2, (16 * dp).toInt()).apply { marginStart = (4 * dp).toInt() })
            }
            chip.addView(close, LinearLayout.LayoutParams((26 * dp).toInt(), (28 * dp).toInt()))
            // Pulsación larga y arrastrar para cambiar el orden de los perfiles abiertos
            chip.tag = "chip"
            val startDrag = View.OnLongClickListener { startReorder(chip, "chip") { dragProfile = ps.profileId } }
            chip.setOnLongClickListener(startDrag)
            label.setOnLongClickListener(startDrag)
            chips.addView(chip, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginEnd = (6 * dp).toInt() })
        }
    }

    /** Menú de los tres puntos: una tarjeta con el estilo de la app (borde, esquinas redondeadas y los colores del tema). */
    private fun showMenu(anchor: View) {
        val c = palette
        val dp = resources.displayMetrics.density
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            minimumWidth = (230 * dp).toInt()
            setPadding((6 * dp).toInt(), (6 * dp).toInt(), (6 * dp).toInt(), (6 * dp).toInt())
            background = GradientDrawable().apply {
                cornerRadius = 14 * dp
                setColor(c.bar)
                setStroke((1 * dp).toInt(), c.border)
            }
        }
        val popup = android.widget.PopupWindow(card, LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT, true).apply {
            elevation = 12 * dp
            isOutsideTouchable = true
            setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT))
        }

        fun item(icon: Int, label: String, onClick: () -> Unit) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = (44 * dp).toInt()
                setPadding((12 * dp).toInt(), 0, (16 * dp).toInt(), 0)
                background = android.graphics.drawable.RippleDrawable(
                    android.content.res.ColorStateList.valueOf(c.surface),
                    null,
                    GradientDrawable().apply { cornerRadius = 10 * dp; setColor(Color.WHITE) }
                )
                setOnClickListener { popup.dismiss(); onClick() }
            }
            row.addView(android.widget.ImageView(this).apply {
                setImageResource(icon)
                setColorFilter(c.text)
            }, LinearLayout.LayoutParams((20 * dp).toInt(), (20 * dp).toInt()))
            row.addView(TextView(this).apply {
                text = label
                setTextColor(c.text)
                textSize = 14f
                maxLines = 1
            }, LinearLayout.LayoutParams(-2, -2).apply { marginStart = (14 * dp).toInt() })
            card.addView(row, LinearLayout.LayoutParams(-1, -2))
        }

        // Una pestaña de YouTube se puede devolver al reproductor pequeño del panel
        val youtubeTab = currentSession()?.activeTab?.takeIf { XUrls.isYouTube(it.url) }
        if (youtubeTab != null) {
            item(R.drawable.ic_arrow_forward, tt("Enviar al reproductor del panel", "Send to the panel player")) {
                val ps = currentSession() ?: return@item
                val url = youtubeTab.url
                SessionRegistry.closeTab(ps, youtubeTab)
                openMini(ps, url, force = true)
            }
        }
        item(R.drawable.ic_login, tt("Iniciar sesión automático", "Auto login")) { requestAutoLogin() }
        if (!currentSession()?.chatPin.isNullOrEmpty()) {
            item(R.drawable.ic_chat, "Chat / PIN") { currentSession()?.let { XFlows.openChat(it, it.chatPin) } }
        }
        item(R.drawable.ic_tune, tt("Extensiones", "Extensions")) { showOptionsPage() }
        popup.showAsDropDown(anchor, 0, (4 * dp).toInt(), Gravity.END)
    }

    private fun requestAutoLogin() {
        val ps = currentSession() ?: return
        val user = ps.username
        val pass = ps.password
        if (user.isNullOrEmpty() || pass.isNullOrEmpty()) {
            Toast.makeText(this, tt("Este perfil no tiene usuario y contraseña vinculados", "This profile has no linked username and password"), Toast.LENGTH_LONG).show()
            return
        }
        XFlows.startLogin(ps, user, pass) { }
    }

    // ---- Panel flotante de las extensiones ----

    private fun openExtensionPopup() {
        if (popupOverlay.visibility == View.VISIBLE) {
            closePopup()
            return
        }
        val session = currentSession() ?: return
        if (!ExtensionBridge.clickAction(session.displayed)) {
            Toast.makeText(this, tt("La extensión no está disponible todavía", "The extension is not available yet"), Toast.LENGTH_SHORT).show()
        }
    }

    /** La extensión pide un popup: se devuelve una sesión ya abierta y se muestra en el panel flotante. */
    fun newPopupSession(): GeckoResult<GeckoSession> {
        val popup = GeckoSession()
        popup.promptDelegate = PromptHandler.delegate
        popup.contentDelegate = DownloadHandler.contentDelegate
        BrowserEngine.currentRuntime()?.let { popup.open(it) }
        // Gecko no abre esta sesión por su cuenta; y se muestra cuando ya está abierta
        handler.postDelayed({ showPopup(popup, tt("Extensión", "Extension")) }, 400)
        return GeckoResult.fromValue(popup)
    }

    /** Abre la página de ajustes de una extensión en el panel flotante, con pestañas para Control Panel y uBlock. */
    /** `tab`: 0 = Control Panel for Twitter, 1 = uBlock Origin, 2 = Control Panel for YouTube. */
    fun showOptionsPage(tab: Int = 0) {
        val url = when (tab) {
            1 -> BrowserEngine.ublockOptionsUrl()
            2 -> BrowserEngine.youtubeCpOptionsUrl()
            else -> ExtensionBridge.optionsUrl()
        }
        val runtime = BrowserEngine.currentRuntime()
        if (url == null || runtime == null) {
            Toast.makeText(this, tt("La extensión no está disponible todavía", "The extension is not available yet"), Toast.LENGTH_SHORT).show()
            return
        }
        val options = GeckoSession()
        options.promptDelegate = PromptHandler.delegate
        options.contentDelegate = DownloadHandler.contentDelegate
        options.open(runtime)
        options.loadUri(url)
        val title = when (tab) {
            1 -> ublockTitle()
            2 -> youtubeCpTitle()
            else -> optionsTitle()
        }
        showPopup(options, title, showUpdate = true, tab = tab)
    }

    private fun youtubeCpTitle(): String {
        val version = BrowserEngine.youtubeCp?.metaData?.version
        return if (version.isNullOrEmpty()) "" else "v$version"
    }

    private fun ublockTitle(): String {
        val version = BrowserEngine.ublock?.metaData?.version
        return if (version.isNullOrEmpty()) "" else "v$version"
    }

    /** Pestañas del panel (Control Panel / uBlock): la elegida va resaltada con el color de acento. */
    private fun styleTabs(selected: Int) {
        val c = palette
        findViewById<View>(R.id.popupTabs).setBackgroundColor(c.surface)
        listOf(R.id.popupTabCpt to 0, R.id.popupTabUblock to 1, R.id.popupTabYoutube to 2).forEach { (id, index) ->
            findViewById<TextView>(id).apply {
                setTextColor(if (index == selected) c.primary else c.muted)
                background = if (index == selected) {
                    android.graphics.drawable.LayerDrawable(arrayOf(
                        android.graphics.drawable.ColorDrawable(Color.TRANSPARENT),
                        android.graphics.drawable.ColorDrawable(c.primary)
                    )).apply {
                        val h = (2 * resources.displayMetrics.density).toInt()
                        setLayerGravity(1, Gravity.BOTTOM)
                        setLayerHeight(1, h)
                    }
                } else null
            }
        }
    }

    private fun optionsTitle(): String {
        val version = ExtensionBridge.extension?.metaData?.version
        return if (version.isNullOrEmpty()) "" else "v$version" + if (BrowserEngine.usingFork) " (fork)" else ""
    }

    /** Busca una versión nueva de la extensión desde el propio panel de sus ajustes. */
    private fun updateExtension() {
        val button = findViewById<TextView>(R.id.btnUpdateExt)
        val which = popupTab ?: 0
        val before = when (which) {
            1 -> BrowserEngine.ublock?.metaData?.version
            2 -> BrowserEngine.youtubeCp?.metaData?.version
            else -> ExtensionBridge.extension?.metaData?.version
        }
        button.isEnabled = false
        button.text = tt("Buscando…", "Checking…")
        val check: ((String?) -> Unit) -> Unit = { done ->
            when (which) {
                1 -> BrowserEngine.updateUblock(done)
                2 -> BrowserEngine.updateYoutubeCp(done)
                else -> BrowserEngine.checkForUpdate(force = true, onDone = done)
            }
        }
        check { version ->
            runOnUiThread {
                button.isEnabled = true
                button.text = tt("Actualizar", "Update")
                val message = when {
                    version == null -> tt("No se pudo comprobar la actualización", "Could not check for updates")
                    version != before -> tt("Extensión actualizada a la versión $version", "Extension updated to version $version")
                    else -> tt("Ya tienes la última versión ($version)", "You already have the latest version ($version)")
                }
                Toast.makeText(this, message, Toast.LENGTH_LONG).show()
                if (version != null && version != before && popupSession != null) {
                    popupTitle.text = when (which) { 1 -> ublockTitle(); 2 -> youtubeCpTitle(); else -> optionsTitle() }
                    popupSession?.reload()
                }
            }
        }
    }

    private fun showPopup(session: GeckoSession, title: String, showUpdate: Boolean = false, tab: Int? = null) {
        closePopup()
        popupSession = session
        popupTitle.text = title
        findViewById<View>(R.id.btnUpdateExt).visibility = if (showUpdate) View.VISIBLE else View.GONE
        findViewById<View>(R.id.popupTabs).visibility = if (tab != null) View.VISIBLE else View.GONE
        popupTab = tab
        if (tab != null) styleTabs(tab)
        // El panel mide hasta 440x640 dp, pero nunca más que la pantalla (en un móvil estrecho no cabría)
        val dp = resources.displayMetrics.density
        popupPanel.layoutParams = popupPanel.layoutParams.apply {
            width = minOf((440 * dp).toInt(), resources.displayMetrics.widthPixels - (24 * dp).toInt())
            height = minOf((640 * dp).toInt(), resources.displayMetrics.heightPixels - (140 * dp).toInt())
        }
        popupView.setSession(session)
        buildPopupCard(tab)
        popupOverlay.visibility = View.VISIBLE
    }

    private var popupCard: View? = null

    private fun youtubeMode(): String = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_YT_MODE, "panel") ?: "panel"

    /** Ajustes propios sobre la página de la extensión: dónde se abre YouTube (pestaña YouTube). */
    private fun buildPopupCard(tab: Int?) {
        popupCard?.let { (popupPanel as android.view.ViewGroup).removeView(it) }
        popupCard = null
        if (tab != 2) return
        val c = palette
        val dp = resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()
        fun pill(fill: Int, stroke: Int) = GradientDrawable().apply { cornerRadius = 16 * dp; setColor(fill); setStroke(px(1), stroke) }
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(14), px(12), px(14), px(12))
            background = GradientDrawable().apply { cornerRadius = 12 * dp; setColor(c.bar); setStroke(px(1), c.border) }
        }
        fun label(text: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
            this.text = text; textSize = size; setTextColor(color)
            if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
        }
        run {
            val prefs = getSharedPreferences(PREFS, MODE_PRIVATE)
            val head = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
            head.addView(label(tt("Dónde se abre YouTube", "Where YouTube opens"), 14f, c.text, true), LinearLayout.LayoutParams(0, -2, 1f))
            val chevron = label(if (prefs.getBoolean(KEY_YT_COLLAPSED, false)) "▸" else "▾", 18f, c.muted).apply {
                gravity = Gravity.CENTER
                contentDescription = tt("Mostrar u ocultar", "Show or hide")
            }
            head.addView(chevron, LinearLayout.LayoutParams(px(32), px(32)))
            card.addView(head)
            val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            val seg = LinearLayout(this).apply { setPadding(px(3), px(3), px(3), px(3)); background = pill(c.surface, c.border) }
            val hint = label("", 12f, c.muted)
            val modes = listOf(
                Triple("panel", tt("Panel lateral", "Side panel"), tt("Un reproductor pequeño debajo de la lista de perfiles, en el panel lateral", "A small player below the profile list in the side panel")),
                Triple("tab", tt("Pestaña", "Tab"), tt("Una pestaña en el perfil activo", "A tab in the active profile"))
            )
            fun refresh() {
                val current = youtubeMode()
                seg.removeAllViews()
                for ((id, name, h) in modes) {
                    val on = id == current
                    seg.addView(TextView(this).apply {
                        text = name; gravity = Gravity.CENTER; textSize = 13f
                        setTypeface(typeface, android.graphics.Typeface.BOLD)
                        setTextColor(if (on) Color.WHITE else c.muted)
                        background = if (on) pill(c.primary, c.primary) else null
                        setOnClickListener { prefs.edit().putString(KEY_YT_MODE, id).apply(); refresh() }
                    }, LinearLayout.LayoutParams(0, px(36), 1f))
                    if (on) hint.text = h
                }
            }
            refresh()
            body.addView(seg, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(10); bottomMargin = px(8) })
            body.addView(hint)
            body.visibility = if (prefs.getBoolean(KEY_YT_COLLAPSED, false)) View.GONE else View.VISIBLE
            card.addView(body)
            head.setOnClickListener {
                val hide = body.visibility == View.VISIBLE
                body.visibility = if (hide) View.GONE else View.VISIBLE
                chevron.text = if (hide) "▸" else "▾"
                prefs.edit().putBoolean(KEY_YT_COLLAPSED, hide).apply()
            }
        }
        val parent = popupPanel as android.view.ViewGroup
        parent.addView(card, parent.indexOfChild(popupView), LinearLayout.LayoutParams(-1, -2).apply { setMargins(px(10), px(10), px(10), px(4)) })
        popupCard = card
    }

    private fun closePopup() {
        if (popupOverlay.visibility != View.VISIBLE && popupSession == null) return
        popupOverlay.visibility = View.GONE
        popupCard?.let { (popupPanel as android.view.ViewGroup).removeView(it) }
        popupCard = null
        popupView.releaseSession()
        popupSession?.close()
        popupSession = null
    }

    // ---- Reproductor pequeño de YouTube, debajo de la lista del panel ----

    private lateinit var panelColumn: LinearLayout
    private lateinit var miniBox: LinearLayout
    private lateinit var miniView: GeckoView
    private lateinit var miniTitle: TextView
    private lateinit var miniBar: LinearLayout
    private lateinit var miniWindow: TextView
    private lateinit var miniFullButton: TextView
    private lateinit var miniClose: TextView
    private var miniSession: GeckoSession? = null
    private var miniUrl: String = ""
    private var miniProfile: ProfileSession? = null
    private var miniFull = false

    private fun buildMiniPlayer() {
        val dp = resources.displayMetrics.density
        miniBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
        miniBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding((12 * dp).toInt(), 0, (8 * dp).toInt(), 0)
        }
        miniTitle = TextView(this).apply {
            text = "YouTube"
            textSize = 13f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        }
        // Botones como los del resto del panel: píldora con borde
        fun miniButton(label: String, description: String, onClick: () -> Unit) = TextView(this).apply {
            text = label
            textSize = 15f
            gravity = Gravity.CENTER
            contentDescription = description
            setOnClickListener { onClick() }
        }
        miniWindow = miniButton("↗", tt("Abrir en una pestaña", "Open in a tab")) { miniToTab() }
        miniFullButton = miniButton("⛶", tt("Pantalla completa", "Full screen")) { toggleMiniFull() }
        miniClose = miniButton("✕", tt("Cerrar reproductor", "Close player")) { closeMini() }
        miniBar.addView(miniTitle, LinearLayout.LayoutParams(0, -2, 1f))
        for (button in listOf(miniWindow, miniFullButton, miniClose)) {
            miniBar.addView(button, LinearLayout.LayoutParams((44 * dp).toInt(), (36 * dp).toInt()).apply { marginStart = (6 * dp).toInt() })
        }
        miniBox.addView(miniBar, LinearLayout.LayoutParams(-1, (48 * dp).toInt()))
        miniView = GeckoView(this)
        miniBox.addView(miniView, LinearLayout.LayoutParams(-1, (200 * dp).toInt()))
    }

    private fun styleMini() {
        val c = palette
        val dp = resources.displayMetrics.density
        miniBox.setBackgroundColor(if (miniFull) Color.BLACK else c.bg)
        miniBar.setBackgroundColor(c.bg)
        miniTitle.setTextColor(c.text)
        for (button in listOf(miniWindow, miniFullButton, miniClose)) {
            button.setTextColor(c.text)
            button.background = GradientDrawable().apply {
                cornerRadius = 18 * dp
                setColor(c.surface)
                setStroke((1 * dp).toInt(), c.border)
            }
        }
    }

    /** Alto 16:9 según el ancho que tenga el panel en este momento (en pantalla completa ocupa todo el espacio). */
    private fun updateMiniSize() {
        if (!::miniView.isInitialized || miniBox.visibility != View.VISIBLE) return
        if (miniFull) {
            miniView.layoutParams = LinearLayout.LayoutParams(-1, 0, 1f)
            return
        }
        val w = panelHost.width
        if (w <= 0) return
        miniView.layoutParams = LinearLayout.LayoutParams(-1, (w * 9 / 16f).toInt())
    }

    /** Abre YouTube en el reproductor pequeño del panel (con las cookies del perfil). Devuelve false si no se puede. */
    fun openMini(ps: ProfileSession, url: String, force: Boolean = false): Boolean {
        if (!::miniBox.isInitialized) return false
        // Dónde se abre YouTube: en una pestaña del perfil (Ajustes de las extensiones > YouTube) o en el reproductor del panel
        if (!force && youtubeMode() == "tab") {
            SessionRegistry.openTab(ps, url, activate = true, allowMini = false)
            return true
        }
        val runtime = BrowserEngine.currentRuntime() ?: return false
        miniProfile = ps
        miniUrl = url
        val existing = miniSession
        if (existing != null) {
            existing.loadUri(url)
        } else {
            val session = GeckoSession(org.mozilla.geckoview.GeckoSessionSettings.Builder().contextId(ps.profileId).build())
            session.promptDelegate = PromptHandler.delegate
            session.contentDelegate = DownloadHandler.contentDelegate
            session.navigationDelegate = object : GeckoSession.NavigationDelegate {
                override fun onLocationChange(
                    s: GeckoSession,
                    newUrl: String?,
                    perms: MutableList<GeckoSession.PermissionDelegate.ContentPermission>,
                    hasUserGesture: Boolean
                ) {
                    if (newUrl != null) miniUrl = newUrl
                }

                // Un enlace de la propia página de YouTube se abre en el mismo reproductor
                override fun onNewSession(s: GeckoSession, uri: String): GeckoResult<GeckoSession>? {
                    s.loadUri(uri)
                    return GeckoResult.fromValue(null)
                }
            }
            session.open(runtime)
            miniSession = session
            miniView.setSession(session)
            session.loadUri(url)
        }
        miniBox.visibility = View.VISIBLE
        styleMini()
        if (panelHost.visibility != View.VISIBLE) setPanelOpen(true)
        updateMiniSize()
        return true
    }

    /** Pantalla completa: el reproductor sale del panel y ocupa toda la pantalla, sin barras del sistema. Atrás la deshace. */
    private fun toggleMiniFull() {
        if (!::miniBox.isInitialized || miniSession == null) return
        miniFull = !miniFull
        (miniBox.parent as? android.view.ViewGroup)?.removeView(miniBox)
        val controller = androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
        if (miniFull) {
            findViewById<android.view.ViewGroup>(android.R.id.content).addView(miniBox, android.widget.FrameLayout.LayoutParams(-1, -1))
            controller.hide(WindowInsetsCompat.Type.systemBars())
            controller.systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        } else {
            panelColumn.addView(miniBox, LinearLayout.LayoutParams(-1, -2))
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
        styleMini()
        updateMiniSize()
    }

    /** Saca el vídeo del panel y lo abre en una pestaña de la página principal. */
    private fun miniToTab() {
        val ps = miniProfile
        val url = miniUrl
        closeMini()
        if (ps != null && url.isNotEmpty()) SessionRegistry.openTab(ps, url, activate = true, allowMini = false)
    }

    private fun closeMini() {
        if (!::miniBox.isInitialized) return
        if (miniFull) toggleMiniFull()
        miniBox.visibility = View.GONE
        miniView.releaseSession()
        miniSession?.close()
        miniSession = null
    }

    override fun onDestroy() {
        closeMini()
        closePopup()
        geckoView.releaseSession()
        SessionRegistry.removeListener(registryListener)
        ProfileDirectory.removeListener(directoryListener)
        NativeTheme.removeListener(themeListener)
        if (BrowserHost.activity === this) BrowserHost.activity = null
        super.onDestroy()
    }

    companion object {
        const val EXTRA_PROFILE_ID = "profileId"
        private const val PREFS = "browser_panel"
        private const val KEY_WIDTH = "width"
        private const val KEY_OPEN = "open"
        private const val KEY_YT_MODE = "youtube_mode"
        private const val KEY_YT_COLLAPSED = "youtube_mode_collapsed"
    }
}
