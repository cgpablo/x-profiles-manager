package com.xprofilesmanager.app.browser

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.xprofilesmanager.app.NativeTheme
import com.xprofilesmanager.app.R

/**
 * Panel lateral del navegador: los mismos controles que la cabecera del gestor (favoritos, buscador, cerrar
 * abiertos y copiar la raya) más la lista de perfiles filtrada, para abrir o cambiar de perfil sin volver al gestor.
 */
class ProfilePanel(
    private val context: Context,
    private val onOpen: (String) -> Unit,
    private val onOpenLink: (String) -> Unit
) {

    val view: LinearLayout
    private val list: LinearLayout
    private val favoritesChip: TextView
    private val copyButton: TextView
    private val countValue: TextView
    private var onlyFavorites = false
    private var showFolders = true
    private var showLinks = false
    private val expanded = mutableSetOf<String>()
    private lateinit var foldersTab: android.widget.ImageView
    private lateinit var profilesTab: android.widget.ImageView
    private lateinit var linksTab: android.widget.ImageView
    private lateinit var labelTab: android.widget.ImageView
    private lateinit var sortButton: TextView
    private lateinit var closeAllButton: TextView
    private lateinit var toggleAll: TextView
    private var shownGroupIds: List<String> = emptyList()
    private var sortOrder: String? = null
    private val separators = mutableListOf<View>()
    private val labelPrefs = context.getSharedPreferences("xpm_panel_labels", Context.MODE_PRIVATE)

    /** Etiquetas que se muestran (por defecto solo las activas, como en el gestor). */
    private var visibleLabels: Set<String> = labelPrefs.getStringSet("visible", null)?.toSet() ?: setOf("active")
    private var query = ""
    private var dashCount = 1
    private val dp = context.resources.displayMetrics.density

    private fun px(value: Int) = (value * dp).toInt()

    /** Textos del panel en el idioma de la app, como el panel del navegador de escritorio. */
    private fun tr(key: String): String = (if (NativeTheme.language == "es") ES else EN).getValue(key)

    private val palette get() = NativeTheme.palette

    private fun pill(fill: Int, stroke: Int? = null) = GradientDrawable().apply {
        cornerRadius = 20 * dp
        setColor(fill)
        stroke?.let { setStroke((1 * dp).toInt(), it) }
    }

    private val buttons = mutableListOf<TextView>()
    private lateinit var searchField: EditText
    private lateinit var collapseToggle: android.widget.ImageView
    private lateinit var countLabel: TextView

    private fun button(label: String, width: Int? = null) = TextView(context).apply {
        text = label
        textSize = 14f
        gravity = Gravity.CENTER
        minHeight = px(44)
        minWidth = px(44)
        setPadding(px(14), 0, px(14), 0)
        width?.let { layoutParams = LinearLayout.LayoutParams(px(it), LinearLayout.LayoutParams.WRAP_CONTENT) }
        buttons.add(this)
    }

    /** Colores de los controles fijos del panel; se repite al cambiar el tema. */
    private fun restyle() {
        val c = palette
        view.setBackgroundColor(c.bg)
        buttons.forEach {
            it.setTextColor(c.text)
            it.background = pill(c.surface, c.border)
        }
        collapseToggle.background = pill(c.surface, c.border)
        collapseToggle.setColorFilter(c.text)
        searchField.setHintTextColor(c.muted)
        searchField.setTextColor(c.text)
        searchField.background = pill(c.bar, c.border)
        countLabel.setTextColor(c.primary)
        separators.forEach { it.setBackgroundColor(c.border) }
        updateSearchIcons()
    }

    /** Lupa a la izquierda y, con texto, la X de borrar a la derecha: los mismos iconos que el buscador de la app. */
    private fun updateSearchIcons() {
        val muted = palette.muted
        fun icon(resource: Int, size: Int) = context.getDrawable(resource)?.mutate()?.apply {
            setBounds(0, 0, px(size), px(size))
            setTint(muted)
        }
        val clear = if (searchField.text.isNullOrEmpty()) null else icon(R.drawable.ic_x, 16)
        searchField.setCompoundDrawablesRelative(icon(R.drawable.ic_search_normal, 18), null, clear, null)
    }

    init {
        view = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(12), px(12), px(12), px(12))
        }

        // Pestañas: carpetas / perfiles, con los mismos iconos que el gestor
        val tabs = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        val tabs2 = LinearLayout(context).apply { gravity = Gravity.CENTER }
        fun iconTab(icon: Int, description: String, folders: Boolean) = android.widget.ImageView(context).apply {
            setImageResource(icon)
            contentDescription = description
            scaleType = android.widget.ImageView.ScaleType.CENTER_INSIDE
            setPadding(px(10), px(10), px(10), px(10))
            setOnClickListener { setMode(folders) }
        }
        foldersTab = iconTab(R.drawable.ic_folder, tr("folders"), true)
        profilesTab = iconTab(R.drawable.ic_profile, tr("profiles"), false)
        // Contraer o expandir todas las carpetas que se muestran: contrae si alguna está abierta y, si no, expande
        toggleAll = button("−").apply {
            setPadding(0, 0, 0, 0)
            textSize = 18f
            setOnClickListener {
                if (shownGroupIds.any { it in expanded }) expanded.removeAll(shownGroupIds.toSet()) else expanded.addAll(shownGroupIds)
                render()
            }
        }
        tabs.addView(toggleAll, LinearLayout.LayoutParams(px(44), px(44)))
        tabs.addView(View(context).also { separators.add(it) }, LinearLayout.LayoutParams(px(1), px(18)).apply { marginStart = px(10); marginEnd = px(10) })
        tabs.addView(foldersTab, LinearLayout.LayoutParams(px(44), px(44)).apply { marginEnd = px(8) })
        tabs.addView(profilesTab, LinearLayout.LayoutParams(px(44), px(44)).apply { marginEnd = px(8) })

        // Buscador a todo el ancho
        val searchRow = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        val search = EditText(context).apply {
            hint = tr("search")
            textSize = 15f
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            setSingleLine()
            minHeight = px(44)
            setPadding(px(14), 0, px(14), 0)
            compoundDrawablePadding = px(8)
            // La X de borrar solo está con texto; se pulsa sobre el icono del extremo derecho
            setOnTouchListener { field, event ->
                val clear = (field as EditText).compoundDrawablesRelative[2]
                if (clear != null && event.action == android.view.MotionEvent.ACTION_UP &&
                    event.x >= field.width - field.paddingRight - clear.bounds.width() - px(12)
                ) {
                    field.setText("")
                    true
                } else {
                    false
                }
            }
            // Esc (teclado físico) sale del buscador y borra lo escrito, como en el buscador de la app
            setOnKeyListener { field, keyCode, event ->
                if (keyCode == android.view.KeyEvent.KEYCODE_ESCAPE && event.action == android.view.KeyEvent.ACTION_DOWN) {
                    (field as EditText).setText("")
                    field.clearFocus()
                    (context.getSystemService(Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager)
                        .hideSoftInputFromWindow(field.windowToken, 0)
                    true
                } else {
                    false
                }
            }
            addTextChangedListener(object : TextWatcher {
                override fun afterTextChanged(s: Editable?) {
                    query = s?.toString().orEmpty().trim()
                    updateSearchIcons()
                    render()
                }
                override fun beforeTextChanged(s: CharSequence?, st: Int, c: Int, a: Int) {}
                override fun onTextChanged(s: CharSequence?, st: Int, b: Int, c: Int) {}
            })
        }
        searchField = search
        // En pantallas anchas el contador de rayas va en la misma línea que el buscador; en las estrechas, en una línea propia
        val narrow = context.resources.configuration.screenWidthDp < 600
        val minus = button("−").apply { setOnClickListener { setCount(dashCount - 1) } }
        countValue = TextView(context).apply {
            textSize = 15f
            gravity = Gravity.CENTER
            minWidth = px(24)
        }
        countLabel = countValue
        val plus = button("+").apply { setOnClickListener { setCount(dashCount + 1) } }
        copyButton = button("—").apply { setOnClickListener { copyDash() } }

        val collapsible = mutableListOf<View>(tabs2)
        val collapseButton = android.widget.ImageView(context).apply {
            setImageResource(R.drawable.ic_chevron_up)
            scaleType = android.widget.ImageView.ScaleType.CENTER_INSIDE
            setPadding(px(11), px(11), px(11), px(11))
        }
        collapseToggle = collapseButton
        fun applyCollapsed() {
            val hide = labelPrefs.getBoolean("toolsCollapsed", false)
            collapseButton.rotation = if (hide) 180f else 0f
            collapsible.forEach { it.visibility = if (hide) View.GONE else View.VISIBLE }
            tabs.layoutParams = (tabs.layoutParams as LinearLayout.LayoutParams).apply { bottomMargin = px(if (hide) 12 else 4) }
        }
        collapseButton.setOnClickListener {
            labelPrefs.edit().putBoolean("toolsCollapsed", !labelPrefs.getBoolean("toolsCollapsed", false)).apply()
            applyCollapsed()
        }
        if (narrow) {
            searchRow.addView(search, LinearLayout.LayoutParams(0, -2, 1f))
            searchRow.addView(collapseButton, LinearLayout.LayoutParams(px(44), px(44)).apply { marginStart = px(8) })
            view.addView(searchRow, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(8) })
            val dashRow = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
            listOf(minus, countValue, plus).forEach { dashRow.addView(it) }
            dashRow.addView(copyButton, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = px(8) })
            collapsible.add(dashRow)
            view.addView(dashRow, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(8) })
        } else {
            searchRow.addView(search, LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = px(8) })
            listOf(minus, countValue, plus).forEach { searchRow.addView(it) }
            searchRow.addView(copyButton, LinearLayout.LayoutParams(-2, -2).apply { marginStart = px(8) })
            searchRow.addView(collapseButton, LinearLayout.LayoutParams(px(44), px(44)).apply { marginStart = px(8) })
            collapsible.addAll(listOf(minus, countValue, plus, copyButton))
            view.addView(searchRow, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(8) })
        }
        setCount(1)

        // Debajo: carpetas, perfiles, favoritos y enlaces externos | cerrar abiertos | etiquetas
        fun separator() = View(context).also {
            separators.add(it)
            tabs2.addView(it, LinearLayout.LayoutParams(px(1), px(18)).apply { marginStart = px(8); marginEnd = px(8) })
        }
        favoritesChip = button("★").apply {
            contentDescription = tr("favorites")
            setOnClickListener {
                onlyFavorites = !onlyFavorites
                render()
            }
        }
        tabs.addView(favoritesChip, LinearLayout.LayoutParams(px(44), px(44)).apply { marginEnd = px(8) })
        linksTab = android.widget.ImageView(context).apply {
            setImageResource(R.drawable.ic_link)
            contentDescription = tr("links")
            scaleType = android.widget.ImageView.ScaleType.CENTER_INSIDE
            setPadding(px(12), px(12), px(12), px(12))
            setOnClickListener { showLinks = !showLinks; render() }
        }
        tabs2.addView(linksTab, LinearLayout.LayoutParams(px(44), px(44)))
        separator()
        // Orden por nombre: sin orden -> A→Z -> Z→A, igual que el botón AZ de la vista de carpetas del gestor
        sortButton = button("AZ").apply {
            setPadding(0, 0, 0, 0)
                        setOnClickListener {
                sortOrder = when (sortOrder) { null -> "asc"; "asc" -> "desc"; else -> null }
                render()
            }
        }
        tabs2.addView(sortButton, LinearLayout.LayoutParams(px(44), px(44)).apply { marginEnd = px(8) })
        labelTab = android.widget.ImageView(context).apply {
            setImageResource(R.drawable.ic_tag)
            contentDescription = tr("labels")
            scaleType = android.widget.ImageView.ScaleType.CENTER_INSIDE
            setPadding(px(12), px(12), px(12), px(12))
            setOnClickListener { showLabelMenu() }
        }
        tabs2.addView(labelTab, LinearLayout.LayoutParams(px(44), px(44)))
        separator()
        val closeAll = button("✕").apply {
            closeAllButton = this
            setOnClickListener { SessionRegistry.closeAll() }
        }
        tabs2.addView(closeAll, LinearLayout.LayoutParams(px(44), px(44)))
        view.addView(tabs, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(4) })
        view.addView(tabs2, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(8) })
        applyCollapsed()
        list = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        view.addView(ScrollView(context).apply { addView(list) }, LinearLayout.LayoutParams(-1, 0, 1f))
        render()
    }

    private fun setCount(value: Int) {
        dashCount = value.coerceIn(1, 6)
        countValue.text = dashCount.toString()
    }

    private fun copyDash() {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("dash", "—".repeat(dashCount)))
        copyButton.text = "✓"
        copyButton.postDelayed({ copyButton.text = "—" }, 1200)
    }

    private fun setMode(folders: Boolean) {
        showFolders = folders
        showLinks = false
        render()
    }

    private fun sorted(entries: List<ProfileDirectory.Entry>): List<ProfileDirectory.Entry> = when (sortOrder) {
        "asc" -> entries.sortedWith { a, b -> a.name.compareTo(b.name, ignoreCase = true) }
        "desc" -> entries.sortedWith { a, b -> b.name.compareTo(a.name, ignoreCase = true) }
        else -> entries
    }

    private fun hiddenFolderIds(): Set<String> =
        ProfileDirectory.folders.filter { it.label !in visibleLabels }.map { it.id }.toSet()

    /** Un perfil se muestra si su etiqueta se muestra y no está en una carpeta oculta (una carpeta oculta esconde su contenido). */
    private fun labelShown(entry: ProfileDirectory.Entry): Boolean =
        entry.label in visibleLabels && (entry.folderId == null || entry.folderId !in hiddenFolderIds())

    private fun matches(entry: ProfileDirectory.Entry): Boolean {
        val q = query.lowercase()
        return labelShown(entry) && (!onlyFavorites || entry.starred) &&
            (q.isEmpty() || entry.name.lowercase().contains(q) || (entry.account ?: "").lowercase().contains(q))
    }

    /** Elegir qué etiquetas se muestran (perfiles y carpetas), con cuántos hay de cada una. */
    private fun showLabelMenu() {
        val faces = listOf("active" to ":) ${tr("active")}", "inactive" to ":( ${tr("inactive")}")
        val items = faces.map { (id, name) ->
            val count = ProfileDirectory.entries.count { it.label == id }
            "$name ($count)"
        }.toTypedArray()
        val checked = faces.map { it.first in visibleLabels }.toBooleanArray()
        androidx.appcompat.app.AlertDialog.Builder(context)
            .setTitle(tr("showLabels"))
            .setMultiChoiceItems(items, checked) { _, i, on -> checked[i] = on }
            .setPositiveButton(android.R.string.ok) { _, _ ->
                visibleLabels = faces.filterIndexed { i, _ -> checked[i] }.map { it.first }.toSet()
                labelPrefs.edit().putStringSet("visible", visibleLabels).apply()
                render()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun tabStyle(tab: android.widget.ImageView, selected: Boolean) {
        val c = palette
        tab.background = if (selected) pill(c.primary, c.primary) else pill(c.surface, c.border)
        tab.setColorFilter(if (selected) Color.WHITE else c.muted)
    }

    /** Repinta la lista según la pestaña, el buscador y el filtro de favoritos. */
    fun render() {
        renderList()
        val anyExpanded = shownGroupIds.any { it in expanded }
        toggleAll.text = if (anyExpanded) "−" else "+"
        toggleAll.contentDescription = tr(if (anyExpanded) "collapseAll" else "expandAll")
        toggleAll.isEnabled = showFolders && !showLinks && shownGroupIds.isNotEmpty()
        toggleAll.alpha = if (toggleAll.isEnabled) 1f else 0.35f
    }

    private fun renderList() {
        restyle()
        val c = palette
        favoritesChip.background = if (onlyFavorites) pill(c.favoriteFill, c.favoriteStroke) else pill(c.surface, c.border)
        // Sin enlaces (o con la sección oculta en el gestor) no hay pestaña de enlaces
        val links = ProfileDirectory.links
        linksTab.visibility = if (links.isEmpty()) View.GONE else View.VISIBLE
        if (links.isEmpty()) showLinks = false
        tabStyle(foldersTab, showFolders && !showLinks)
        tabStyle(profilesTab, !showFolders && !showLinks)
        tabStyle(linksTab, showLinks)
        sortButton.text = when (sortOrder) { null -> "AZ"; "asc" -> "A↓"; else -> "Z↓" }
        sortButton.contentDescription = tr(when (sortOrder) { null -> "sortAz"; "asc" -> "sortedAsc"; else -> "sortedDesc" })
        closeAllButton.contentDescription = tr("closeAll")
        androidx.appcompat.widget.TooltipCompat.setTooltipText(closeAllButton, tr("closeAll"))
        searchField.hint = tr("search")
        foldersTab.contentDescription = tr("folders")
        profilesTab.contentDescription = tr("profiles")
        favoritesChip.contentDescription = tr("favorites")
        linksTab.contentDescription = tr("links")
        labelTab.contentDescription = tr("labels")
        sortButton.background = if (sortOrder != null) pill(c.primary, c.primary) else pill(c.surface, c.border)
        sortButton.setTextColor(if (sortOrder != null) Color.WHITE else c.text)
        val labelsCustom = visibleLabels != setOf("active")
        labelTab.background = if (labelsCustom) pill(c.primary, c.primary) else pill(c.surface, c.border)
        labelTab.setColorFilter(if (labelsCustom) Color.WHITE else c.muted)

        list.removeAllViews()
        shownGroupIds = emptyList()
        if (showLinks) {
            val q = query.lowercase()
            val shownLinks = links.filter { q.isEmpty() || it.label.lowercase().contains(q) }
            if (shownLinks.isEmpty()) addEmpty(tr("noLinks")) else shownLinks.forEach { addLinkRow(it) }
            return
        }
        val active = SessionRegistry.ids().toSet()
        val shown = sorted(ProfileDirectory.entries.filter { matches(it) })

        if (!showFolders) {
            if (shown.isEmpty()) addEmpty() else shown.forEach { addProfileRow(it, active, 0) }
            return
        }

        // Carpetas con sus perfiles; sin carpeta van en OTHERS, como en el gestor
        val filtering = query.isNotEmpty() || onlyFavorites
        val groups = buildList {
            add(Triple(OTHERS_ID, "OTHERS", null as String?))
            ProfileDirectory.folders.filter { it.label in visibleLabels }.forEach { add(Triple(it.id, it.name, it.color)) }
        }
        var any = false
        for ((id, name, color) in groups) {
            val folderId = id.takeIf { it != OTHERS_ID }
            val all = ProfileDirectory.entries.filter { (it.folderId ?: "") == (folderId ?: "") }
            val inFolder = sorted(all.filter { matches(it) })
            if (filtering && inFolder.isEmpty()) continue
            if (!filtering && all.isEmpty() && id == OTHERS_ID) continue
            any = true
            shownGroupIds = shownGroupIds + id
            // Al filtrar, las carpetas con resultados se muestran abiertas
            val open = filtering || id in expanded
            addFolderRow(id, name, color, inFolder.size, open)
            if (open) inFolder.forEach { addProfileRow(it, active, 1) }
        }
        if (!any) addEmpty()
    }

    private fun addEmpty(message: String = tr("none")) {
        list.addView(TextView(context).apply {
            text = message
            setTextColor(palette.muted)
            setPadding(px(8), px(16), px(8), px(16))
        })
    }

    private fun addLinkRow(link: ProfileDirectory.Link) {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = px(48)
            setPadding(px(12), px(6), px(12), px(6))
            background = pill(palette.bar)
            setOnClickListener { onOpenLink(link.url) }
        }
        row.addView(android.widget.ImageView(context).apply {
            setImageResource(R.drawable.ic_link)
            setColorFilter(palette.muted)
        }, LinearLayout.LayoutParams(px(16), px(16)).apply { marginEnd = px(12) })
        row.addView(TextView(context).apply {
            text = link.label
            setTextColor(palette.text)
            textSize = 15f
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
        }, LinearLayout.LayoutParams(0, -2, 1f))
        list.addView(row, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(6) })
    }

    private fun addFolderRow(id: String, name: String, color: String?, count: Int, open: Boolean) {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = px(48)
            setPadding(px(10), px(6), px(10), px(6))
            background = pill(palette.bar, palette.border)
            setOnClickListener {
                if (!expanded.add(id)) expanded.remove(id)
                render()
            }
        }
        row.addView(TextView(context).apply {
            text = if (open) "▾" else "▸"
            setTextColor(palette.muted)
            textSize = 16f
            gravity = Gravity.CENTER
        }, LinearLayout.LayoutParams(px(22), -2))
        row.addView(View(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(runCatching { Color.parseColor(color) }.getOrDefault(palette.muted))
            }
        }, LinearLayout.LayoutParams(px(12), px(12)).apply { marginEnd = px(10) })
        row.addView(TextView(context).apply {
            text = name
            setTextColor(palette.text)
            textSize = 15f
            maxLines = 1
        }, LinearLayout.LayoutParams(0, -2, 1f))
        // Contador de perfiles: el mismo cuadrado que en la barra lateral de la app
        row.addView(TextView(context).apply {
            text = count.toString()
            setTextColor(palette.muted)
            textSize = 12f
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                cornerRadius = 3 * dp
                setColor(palette.surface)
            }
        }, LinearLayout.LayoutParams(px(28), px(28)))
        list.addView(row, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(6) })
    }

    /** Menú del perfil (pulsación larga): etiqueta e info del personaje, igual que el menú contextual del gestor. */
    private fun showProfileMenu(entry: ProfileDirectory.Entry, anchor: View) {
        val c = palette
        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            minimumWidth = px(230)
            setPadding(px(6), px(6), px(6), px(6))
            background = GradientDrawable().apply {
                cornerRadius = 14 * dp
                setColor(c.bar)
                setStroke(px(1), c.border)
            }
        }
        val popup = android.widget.PopupWindow(card, LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT, true).apply {
            elevation = 12 * dp
            isOutsideTouchable = true
            setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT))
        }

        fun row(icon: Int?, face: String?, label: String, indent: Boolean = false, current: Boolean = false, trailing: String? = null, onClick: () -> Unit): LinearLayout {
            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = px(44)
                setPadding(px(if (indent) 30 else 12), 0, px(16), 0)
                background = android.graphics.drawable.RippleDrawable(
                    android.content.res.ColorStateList.valueOf(c.surface),
                    null,
                    GradientDrawable().apply { cornerRadius = 10 * dp; setColor(Color.WHITE) }
                )
                setOnClickListener { onClick() }
            }
            val tint = if (current) c.primary else c.text
            if (face != null) {
                row.addView(TextView(context).apply {
                    text = face
                    setTextColor(tint)
                    textSize = 14f
                    gravity = Gravity.CENTER
                    setTypeface(typeface, android.graphics.Typeface.BOLD)
                }, LinearLayout.LayoutParams(px(20), -2))
            } else if (icon != null) {
                row.addView(android.widget.ImageView(context).apply {
                    setImageResource(icon)
                    setColorFilter(tint)
                }, LinearLayout.LayoutParams(px(20), px(20)))
            }
            row.addView(TextView(context).apply {
                text = label
                setTextColor(tint)
                textSize = 14f
                maxLines = 1
                if (current) setTypeface(typeface, android.graphics.Typeface.BOLD)
            }, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = px(14) })
            trailing?.let {
                row.addView(TextView(context).apply {
                    text = it
                    setTextColor(c.muted)
                    textSize = 14f
                })
            }
            return row
        }

        // Etiqueta: se despliega bajo la entrada con las dos opciones (la actual resaltada)
        val labelOptions = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
        val labelRow = row(R.drawable.ic_tag, null, tt("Etiqueta", "Label"), trailing = "▸") {
            labelOptions.visibility = if (labelOptions.visibility == View.VISIBLE) View.GONE else View.VISIBLE
        }
        card.addView(labelRow, LinearLayout.LayoutParams(-1, -2))
        for ((id, face) in listOf("active" to ":)", "inactive" to ":(")) {
            labelOptions.addView(row(null, face, tr(id), indent = true, current = entry.label == id) {
                popup.dismiss()
                if (entry.label != id) {
                    ProfileDirectory.setLabel(entry.id, id)
                    Toast.makeText(context, tr(id), Toast.LENGTH_SHORT).show()
                }
            }, LinearLayout.LayoutParams(-1, -2))
        }
        card.addView(labelOptions, LinearLayout.LayoutParams(-1, -2))

        val info = entry.fcInfo?.let { runCatching { org.json.JSONObject(it) }.getOrNull() }
        val characterLinks = info?.let { characterLinks(it) }.orEmpty()
        if (characterLinks.isNotEmpty()) {
            card.addView(row(R.drawable.ic_bookmarks, null, tt("Info del personaje", "Character info")) {
                popup.dismiss()
                showCharacterInfo(entry, characterLinks)
            }, LinearLayout.LayoutParams(-1, -2))
        }
        // Mover a carpeta: como el menú contextual del gestor, un separador y una sección plegable (cerrada al abrir)
        val folderList = ProfileDirectory.folders
        if (folderList.isNotEmpty()) {
            card.addView(View(context).apply { setBackgroundColor(c.border) }, LinearLayout.LayoutParams(-1, (1 * dp).toInt()).apply { setMargins(0, px(4), 0, px(4)) })
            val moveItems = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
            for (folder in folderList) {
                moveItems.addView(row(R.drawable.ic_folder, null, folder.name, current = entry.folderId == folder.id) {
                    popup.dismiss()
                    if (entry.folderId != folder.id) {
                        ProfileDirectory.setFolder(entry.id, folder.id)
                        Toast.makeText(context, folder.name, Toast.LENGTH_SHORT).show()
                    }
                }, LinearLayout.LayoutParams(-1, -2))
            }
            val moveScroll = android.widget.ScrollView(context).apply {
                visibility = View.GONE
                addView(moveItems)
            }
            val moveTitle = tt("Mover a", "Move to").uppercase()
            val moveHead = TextView(context).apply {
                text = "▸  $moveTitle"
                setTextColor(c.muted)
                textSize = 11f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                letterSpacing = 0.05f
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = px(40)
                setPadding(px(12), 0, px(12), 0)
                setBackgroundColor(c.surface)
                setOnClickListener {
                    val open = moveScroll.visibility != View.VISIBLE
                    moveScroll.visibility = if (open) View.VISIBLE else View.GONE
                    text = "${if (open) "▾" else "▸"}  $moveTitle"
                }
            }
            card.addView(moveHead, LinearLayout.LayoutParams(-1, -2))
            // Con más de unas cuatro carpetas la lista se recorta y se desplaza, como en el gestor
            card.addView(moveScroll, LinearLayout.LayoutParams(-1, if (folderList.size > 3) px(176) else -2))
        }
        popup.showAsDropDown(anchor, px(24), -anchor.height / 2)
    }

    /** Redes y enlaces del personaje como pares (texto a mostrar, dirección), en el orden del gestor. */
    private fun characterLinks(info: org.json.JSONObject): List<Pair<String, String>> {
        fun strings(key: String) = info.optJSONArray(key)?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty().filter { it.isNotEmpty() }
        val result = mutableListOf<Pair<String, String>>()
        strings("ig").forEach { result += "ig · $it" to "https://www.instagram.com/$it/" }
        strings("x").forEach { result += "x · $it" to "https://x.com/$it" }
        strings("tiktok").forEach { result += "tiktok · $it" to "https://www.tiktok.com/@${it.removePrefix("@")}" }
        info.optJSONArray("sc")?.let { a ->
            for (i in 0 until a.length()) {
                val o = a.optJSONObject(i) ?: continue
                val url = o.optString("url")
                if (url.isNotEmpty()) result += "${tt("otros", "others")} · ${o.optString("text").ifEmpty { url }}" to url
            }
        }
        return result
    }

    private fun showCharacterInfo(entry: ProfileDirectory.Entry, links: List<Pair<String, String>>) {
        val c = palette
        val dialog = android.app.Dialog(context)
        dialog.requestWindowFeature(android.view.Window.FEATURE_NO_TITLE)
        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                cornerRadius = 12 * dp
                setColor(c.bar)
                setStroke((1 * dp).toInt(), c.border)
            }
        }
        val header = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(px(16), px(12), px(8), px(12))
        }
        header.addView(TextView(context).apply {
            text = "${entry.name.uppercase()} · ${tt("Info del personaje", "Character info")}"
            setTextColor(c.text)
            textSize = 14f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
        }, LinearLayout.LayoutParams(0, -2, 1f))
        header.addView(TextView(context).apply {
            text = "×"
            setTextColor(c.muted)
            textSize = 22f
            gravity = Gravity.CENTER
            setOnClickListener { dialog.dismiss() }
        }, LinearLayout.LayoutParams(px(40), px(36)))
        card.addView(header, LinearLayout.LayoutParams(-1, -2))
        card.addView(View(context).apply { setBackgroundColor(c.border) }, LinearLayout.LayoutParams(-1, (1 * dp).toInt()))

        val body = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(16), px(14), px(16), px(14))
        }
        // Agrupado por red, como en el gestor: "ig · nombre" -> (ig, nombre)
        val groups = links.groupBy({ it.first.substringBefore(" · ") }, { it })
        for ((kind, items) in groups) {
            val row = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
            row.addView(TextView(context).apply {
                text = kind.uppercase()
                setTextColor(c.muted)
                textSize = 11f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setPadding(0, px(6), 0, 0)
            }, LinearLayout.LayoutParams(px(60), -2))
            val tags = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
            for ((label, url) in items) {
                tags.addView(TextView(context).apply {
                    text = label.substringAfter(" · ")
                    setTextColor(c.text)
                    textSize = 13f
                    setPadding(px(12), px(6), px(12), px(6))
                    background = pill(c.surface, c.border)
                    setOnClickListener {
                        if (url.startsWith("http://") || url.startsWith("https://")) {
                            runCatching { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url))) }
                        }
                    }
                }, LinearLayout.LayoutParams(-2, -2).apply { setMargins(0, 0, 0, px(6)) })
            }
            row.addView(tags, LinearLayout.LayoutParams(0, -2, 1f))
            body.addView(row, LinearLayout.LayoutParams(-1, -2))
        }
        card.addView(android.widget.ScrollView(context).apply { addView(body) }, LinearLayout.LayoutParams(-1, -2))

        dialog.setContentView(card)
        dialog.window?.apply {
            setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT))
            setLayout((context.resources.displayMetrics.widthPixels * 0.9).toInt().coerceAtMost(px(420)), android.view.ViewGroup.LayoutParams.WRAP_CONTENT)
        }
        dialog.show()
    }

    private fun addProfileRow(entry: ProfileDirectory.Entry, active: Set<String>, indent: Int) {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = px(52)
            setPadding(px(10), px(6), px(10), px(6))
            background = pill(if (entry.id in active) palette.rowActive else palette.bar)
            setOnClickListener { onOpen(entry.id) }
            // Pulsación larga: menú del perfil (etiqueta e info del personaje), como el menú contextual del gestor
            setOnLongClickListener { showProfileMenu(entry, it); true }
        }
        val dot = View(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(runCatching { Color.parseColor(entry.color) }.getOrDefault(Color.GRAY))
            }
        }
        row.addView(dot, LinearLayout.LayoutParams(px(14), px(14)).apply { marginEnd = px(10) })
        val texts = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        texts.addView(TextView(context).apply {
            text = (if (entry.starred) "★ " else "") + entry.name
            setTextColor(palette.text)
            textSize = 15f
            maxLines = 1
        })
        entry.account?.takeIf { it.isNotEmpty() }?.let {
            texts.addView(TextView(context).apply {
                text = "@" + it.removePrefix("@")
                setTextColor(palette.muted)
                textSize = 12f
                maxLines = 1
            })
        }
        row.addView(texts, LinearLayout.LayoutParams(0, -2, 1f))
        // Notificaciones: las vivas si el perfil está abierto; si no, las que el gestor guardó (o llegaron de otro dispositivo)
        val unread = SessionRegistry.get(entry.id)?.notifications() ?: entry.badge
        if (unread > 0) {
            row.addView(TextView(context).apply {
                text = if (unread > 99) "99+" else unread.toString()
                setTextColor(Color.WHITE)
                textSize = 11f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                gravity = Gravity.CENTER
                minWidth = px(18)
                setPadding(px(5), 0, px(5), 0)
                background = GradientDrawable().apply { cornerRadius = 9 * dp; setColor(Color.parseColor("#EF4444")) }
            }, LinearLayout.LayoutParams(-2, px(18)).apply { marginStart = px(6); marginEnd = px(6) })
        }
        if (entry.id in active) {
            row.addView(TextView(context).apply {
                text = "●"
                setTextColor(palette.success)
            })
        }
        list.addView(row, LinearLayout.LayoutParams(-1, -2).apply {
            bottomMargin = px(6)
            marginStart = px(16 * indent)
        })
    }

    private companion object {
        const val OTHERS_ID = "__others__"

        val EN = mapOf(
            "folders" to "Folders", "profiles" to "Profiles", "search" to "Search profiles", "favorites" to "Favorites",
            "links" to "External links", "labels" to "Labels", "closeAll" to "Close actives", "active" to "Active",
            "inactive" to "Inactive", "showLabels" to "Show profiles & folders", "collapseAll" to "Collapse all folders",
            "expandAll" to "Expand all folders", "sortAz" to "Sort A→Z", "sortedAsc" to "Sorted A→Z (tap for Z→A)",
            "sortedDesc" to "Sorted Z→A (tap to reset)", "noLinks" to "No links", "none" to "No profiles"
        )
        val ES = mapOf(
            "folders" to "Carpetas", "profiles" to "Perfiles", "search" to "Buscar perfiles", "favorites" to "Favoritos",
            "links" to "Enlaces externos", "labels" to "Etiquetas", "closeAll" to "Cerrar activos", "active" to "Activo",
            "inactive" to "Inactivo", "showLabels" to "Mostrar perfiles y carpetas", "collapseAll" to "Contraer todas las carpetas",
            "expandAll" to "Expandir todas las carpetas", "sortAz" to "Ordenar A→Z", "sortedAsc" to "Ordenado A→Z (toca para Z→A)",
            "sortedDesc" to "Ordenado Z→A (toca para quitar)", "noLinks" to "Sin enlaces", "none" to "Sin perfiles"
        )
    }
}
