import { AppSettings, SidebarLink } from './types';

export const MAX_LINK_LABEL = 30;

/**
 * Enlaces de la barra lateral. La app no trae ninguno: cada usuario añade los suyos (y se sincronizan con su cuenta).
 */
export function getSidebarLinks(prefs: AppSettings['platformPreferences'] | undefined): SidebarLink[] {
  return prefs?.sidebarLinks ?? [];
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
