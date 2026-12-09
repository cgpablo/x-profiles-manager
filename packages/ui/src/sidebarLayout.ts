/**
 * Elementos de la barra lateral y su orden. Lo que va antes de `folders` se pinta encima del árbol de carpetas
 * y lo que va después, abajo (pegado al final).
 *
 * Hay elementos fijos de la app y enlaces que añade el usuario (Freedcamp es uno más). Los enlaces se identifican
 * en el orden por su `id`.
 */

export type BuiltinSidebarItemId =
  | 'dashboard'
  | 'folders'
  | 'post-helper'
  | 'password-manager'
  | 'mail-manager'
  | 'character-hub'
  | 'settings';

/** Un elemento fijo (`BuiltinSidebarItemId`) o el id de un enlace del usuario. */
export type SidebarItemId = string;

export interface SidebarItemInfo {
  id: BuiltinSidebarItemId;
  label: string;
  /** false = siempre visible (sin casilla) */
  hideable: boolean;
}

export const SIDEBAR_ITEMS: SidebarItemInfo[] = [
  { id: 'dashboard', label: 'Dashboard', hideable: true },
  { id: 'folders', label: 'Folders', hideable: false },
  { id: 'post-helper', label: 'Post Helper', hideable: true },
  { id: 'password-manager', label: 'Password Manager', hideable: true },
  { id: 'mail-manager', label: 'Mail Manager', hideable: true },
  { id: 'character-hub', label: 'Character Hub', hideable: true },
  { id: 'settings', label: 'Settings', hideable: false },
];

export const DEFAULT_SIDEBAR_ORDER: SidebarItemId[] = SIDEBAR_ITEMS.map((item) => item.id);

const BUILTIN_IDS = new Set<string>(DEFAULT_SIDEBAR_ORDER);
export const isBuiltinSidebarItem = (id: string): id is BuiltinSidebarItemId => BUILTIN_IDS.has(id);

/**
 * Descarta ids desconocidos o repetidos y añade los que falten: los elementos fijos nuevos, al final; los enlaces
 * nuevos, justo encima de Settings (si no, quedarían por debajo de él).
 */
export function normalizeSidebarOrder(saved?: string[] | null, linkIds: string[] = []): SidebarItemId[] {
  const known = new Set<string>([...DEFAULT_SIDEBAR_ORDER, ...linkIds]);
  const seen = new Set<string>();
  const order: SidebarItemId[] = [];
  for (const id of saved ?? []) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  for (const id of DEFAULT_SIDEBAR_ORDER) if (!seen.has(id)) order.push(id);
  const missingLinks = linkIds.filter((id) => !seen.has(id));
  if (missingLinks.length > 0) {
    const at = order.indexOf('settings');
    order.splice(at === -1 ? order.length : at, 0, ...missingLinks);
  }
  return order;
}
