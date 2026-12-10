/// <reference types="vite/client" />
/**
 * i18n ligero: el texto en inglés es la clave y `locales/es/*.ts` aporta las traducciones.
 * Si falta una traducción se muestra el inglés.
 */

import { useSyncExternalStore } from 'react';

export type Language = 'en' | 'es';

export const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
];

const STORAGE_KEY = 'language';

const modules = import.meta.glob('./locales/es/*.ts', { eager: true }) as Record<string, { default: Record<string, string> }>;
const es: Record<string, string> = Object.assign({}, ...Object.values(modules).map((m) => m.default));

let current: Language = localStorage.getItem(STORAGE_KEY) === 'es' ? 'es' : 'en';
const listeners = new Set<() => void>();

export function getLanguage(): Language {
  return current;
}

export function setLanguage(lang: Language | undefined) {
  const next: Language = lang === 'es' ? 'es' : 'en';
  if (next === current) return;
  current = next;
  localStorage.setItem(STORAGE_KEY, next);
  document.documentElement.lang = next;
  listeners.forEach((l) => l());
}

/** Traduce `en` al idioma actual. `{nombre}` se sustituye por `params.nombre`. */
export function t(en: string, params?: Record<string, string | number>): string {
  let text = current === 'es' ? es[en] ?? en : en;
  if (params) text = text.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  return text;
}

/** Hook: devuelve `t` y vuelve a renderizar el componente al cambiar el idioma. */
export function useT() {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current
  );
  return t;
}

document.documentElement.lang = current;
