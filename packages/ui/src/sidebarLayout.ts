import { t } from './i18n';

/**
 * Elementos de la barra lateral y su orden. Lo que va antes de `folders` se pinta encima del árbol de carpetas
 * y lo que va después, abajo (pegado al final).
 */

export type BuiltinSidebarItemId =
  | 'dashboard'
  | 'folders'
  | 'external-links'
  | 'post-helper'
  | 'password-manager'
  | 'mail-manager'
  | 'shared-accounts'
  | 'character-hub'
  | 'settings';

export type SidebarItemId = string;

export interface SidebarItemInfo {
  id: BuiltinSidebarItemId;
  label: string;
  /** false = siempre visible (sin casilla) */
  hideable: boolean;
}

export const SIDEBAR_ITEMS: SidebarItemInfo[] = [
  { id: 'dashboard', get label() { return t('Dashboard'); }, hideable: true },
  { id: 'folders', get label() { return t('Folders'); }, hideable: false },
  { id: 'post-helper', get label() { return t('Post Helper'); }, hideable: true },
  { id: 'password-manager', get label() { return t('Password Manager'); }, hideable: true },
  { id: 'mail-manager', get label() { return t('Mail Manager'); }, hideable: true },
  { id: 'shared-accounts', get label() { return t('Shared Accounts'); }, hideable: true },
  { id: 'character-hub', get label() { return t('Character Hub'); }, hideable: true },
  { id: 'external-links', get label() { return t('External Links'); }, hideable: true },
  { id: 'settings', get label() { return t('Settings'); }, hideable: false },
];

export const DEFAULT_SIDEBAR_ORDER: SidebarItemId[] = SIDEBAR_ITEMS.map((item) => item.id);

/**
 * Descarta ids desconocidos (también los de enlaces, que ya no forman parte del orden) o repetidos y añade los que
 * falten: los elementos fijos nuevos, justo encima de Settings.
 */
export function normalizeSidebarOrder(saved?: string[] | null): SidebarItemId[] {
  const known = new Set<string>(DEFAULT_SIDEBAR_ORDER);
  const seen = new Set<string>();
  const order: SidebarItemId[] = [];
  for (const id of saved ?? []) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  for (const id of DEFAULT_SIDEBAR_ORDER) {
    if (seen.has(id)) continue;
    const settingsAt = id === 'settings' ? -1 : order.indexOf('settings');
    if (settingsAt === -1) order.push(id);
    else order.splice(settingsAt, 0, id);
  }
  return order;
}
