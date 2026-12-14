package com.xprofilesmanager.app.browser

import com.xprofilesmanager.app.NativeTheme

/** Texto en el idioma de la app (el que elige el gestor): español o inglés. */
fun tt(es: String, en: String): String = if (NativeTheme.language == "es") es else en
