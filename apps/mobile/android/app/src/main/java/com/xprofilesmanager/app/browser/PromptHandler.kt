package com.xprofilesmanager.app.browser

import androidx.appcompat.app.AlertDialog
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PromptDelegate
import org.mozilla.geckoview.GeckoSession.PromptDelegate.ChoicePrompt
import org.mozilla.geckoview.GeckoSession.PromptDelegate.PromptResponse

/**
 * GeckoView no dibuja desplegables, alertas ni confirmaciones: los tiene que mostrar la app.
 * Se usa en todas las sesiones, incluidas las de los popups de extensiones.
 */
object PromptHandler {
    private fun copyToCache(activity: android.content.Context, uri: android.net.Uri): java.io.File {
        val resolver = activity.contentResolver
        var name = "upload-${System.currentTimeMillis()}"
        resolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0)?.let { n -> name = n.replace(Regex("[\\\\/:*?\"<>|]"), "_") }
        }
        val dir = java.io.File(activity.cacheDir, "uploads").apply { mkdirs() }
        val file = java.io.File(dir, name)
        resolver.openInputStream(uri)!!.use { input -> file.outputStream().use { input.copyTo(it) } }
        return file
    }

    val delegate = object : PromptDelegate {
        override fun onChoicePrompt(session: GeckoSession, prompt: ChoicePrompt): GeckoResult<PromptResponse>? {
            val activity = BrowserHost.activity ?: return GeckoResult.fromValue(prompt.dismiss())
            val result = GeckoResult<PromptResponse>()
            val flat = mutableListOf<ChoicePrompt.Choice>()
            fun collect(items: Array<ChoicePrompt.Choice>?) {
                items?.forEach { c ->
                    if (c.separator) return@forEach
                    if (c.items != null && c.items!!.isNotEmpty()) collect(c.items) else flat.add(c)
                }
            }
            collect(prompt.choices)
            val labels = flat.map { it.label ?: "" }.toTypedArray()
            val builder = AlertDialog.Builder(activity.themedContext())
            prompt.message?.takeIf { it.isNotEmpty() }?.let { builder.setTitle(it) }
            if (prompt.type == ChoicePrompt.Type.MULTIPLE) {
                val checked = BooleanArray(flat.size) { flat[it].selected }
                builder.setMultiChoiceItems(labels, checked) { _, i, on -> checked[i] = on }
                builder.setPositiveButton(android.R.string.ok) { _, _ ->
                    result.complete(prompt.confirm(flat.filterIndexed { i, _ -> checked[i] }.toTypedArray()))
                }
                builder.setNegativeButton(android.R.string.cancel) { _, _ -> result.complete(prompt.dismiss()) }
            } else {
                builder.setItems(labels) { _, i -> result.complete(prompt.confirm(flat[i])) }
            }
            builder.setOnCancelListener { if (!prompt.isComplete) result.complete(prompt.dismiss()) }
            builder.show()
            return result
        }

        override fun onFilePrompt(session: GeckoSession, prompt: PromptDelegate.FilePrompt): GeckoResult<PromptResponse>? {
            val activity = BrowserHost.activity ?: return GeckoResult.fromValue(prompt.dismiss())
            val result = GeckoResult<PromptResponse>()
            val multiple = prompt.type == PromptDelegate.FilePrompt.Type.MULTIPLE
            activity.pickFiles(prompt.mimeTypes ?: emptyArray(), multiple) { uris ->
                if (uris.isEmpty()) {
                    result.complete(prompt.dismiss())
                    return@pickFiles
                }
                // Gecko no sabe resolver content://: se copian a la caché de la app y se le pasan como file://
                Thread {
                    val files = try {
                        uris.map { copyToCache(activity, it) }
                    } catch (e: Exception) {
                        android.util.Log.e("XBrowser", "file copy failed", e)
                        null
                    }
                    activity.runOnUiThread {
                        when {
                            files == null -> result.complete(prompt.dismiss())
                            multiple -> result.complete(prompt.confirm(activity, files.map { android.net.Uri.fromFile(it) }.toTypedArray()))
                            else -> result.complete(prompt.confirm(activity, android.net.Uri.fromFile(files[0])))
                        }
                    }
                }.start()
            }
            return result
        }

        override fun onAlertPrompt(session: GeckoSession, prompt: PromptDelegate.AlertPrompt): GeckoResult<PromptResponse>? {
            val activity = BrowserHost.activity ?: return GeckoResult.fromValue(prompt.dismiss())
            val result = GeckoResult<PromptResponse>()
            AlertDialog.Builder(activity.themedContext())
                .setMessage(prompt.message)
                .setPositiveButton(android.R.string.ok) { _, _ -> result.complete(prompt.dismiss()) }
                .setOnCancelListener { result.complete(prompt.dismiss()) }
                .show()
            return result
        }

        override fun onButtonPrompt(session: GeckoSession, prompt: PromptDelegate.ButtonPrompt): GeckoResult<PromptResponse>? {
            val activity = BrowserHost.activity ?: return GeckoResult.fromValue(prompt.dismiss())
            val result = GeckoResult<PromptResponse>()
            AlertDialog.Builder(activity.themedContext())
                .setMessage(prompt.message)
                .setPositiveButton(android.R.string.ok) { _, _ ->
                    result.complete(prompt.confirm(PromptDelegate.ButtonPrompt.Type.POSITIVE))
                }
                .setNegativeButton(android.R.string.cancel) { _, _ ->
                    result.complete(prompt.confirm(PromptDelegate.ButtonPrompt.Type.NEGATIVE))
                }
                .setOnCancelListener { result.complete(prompt.dismiss()) }
                .show()
            return result
        }
    }
}
