import { AppSettings, SidebarLink } from './types';

export const FREEDCAMP_LINK_ID = 'freedcamp';
export const MAX_LINK_LABEL = 30;

/** El enlace que traía la app de serie. Sigue siendo un enlace más: se puede editar, ocultar y borrar. */
export const defaultFreedcampLink = (visible: boolean): SidebarLink => ({
  id: FREEDCAMP_LINK_ID,
  label: 'Freedcamp',
  url: 'https://freedcamp.com/dashboard',
  visible,
});

/**
 * Enlaces de la barra lateral. Mientras no se hayan tocado (`sidebarLinks` sin definir) sale el de Freedcamp,
 * visible o no según el antiguo interruptor `showFreedcamp`, para que quien ya lo usaba no note nada.
 */
export function getSidebarLinks(prefs: AppSettings['platformPreferences'] | undefined): SidebarLink[] {
  if (prefs?.sidebarLinks) return prefs.sidebarLinks;
  return [defaultFreedcampLink(prefs?.showFreedcamp ?? false)];
}

/**
 * Valida y normaliza una dirección escrita a mano. Se añade https:// si falta. Solo se admiten http y https:
 * un enlace con otro esquema (javascript:, file:...) no debe poder abrirse desde la barra lateral.
 * Devuelve `null` si no es válida.
 */
export function normalizeLinkUrl(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Descarta enlaces inválidos o repetidos y limpia sus campos. */
export function sanitizeSidebarLinks(links: SidebarLink[]): SidebarLink[] {
  const seen = new Set<string>();
  const out: SidebarLink[] = [];
  for (const link of links) {
    const url = normalizeLinkUrl(link.url);
    const label = link.label.trim().slice(0, MAX_LINK_LABEL);
    if (!link.id || seen.has(link.id) || !url || !label) continue;
    seen.add(link.id);
    out.push({ id: link.id, label, url, visible: !!link.visible });
  }
  return out;
}
