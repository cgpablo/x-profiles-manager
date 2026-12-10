/**
 * Carpetas fijas que no son carpetas del usuario: OTHERS (perfiles propios sin carpeta) y SHARED (perfiles que te
 * han compartido y que aún no has movido a una carpeta tuya).
 */

import type { BrowserProfile } from '@xpm/core';

export const UNGROUPED_GROUP = 'ungrouped';
export const SHARED_GROUP = 'shared';

export type UnfiledGroupId = typeof UNGROUPED_GROUP | typeof SHARED_GROUP;

export const UNFILED_GROUPS: Array<{ id: UnfiledGroupId; label: string; color: string }> = [
  { id: UNGROUPED_GROUP, label: 'OTHERS', color: '#6b7280' },
  { id: SHARED_GROUP, label: 'SHARED', color: '#8b5cf6' },
];

export const isUnfiledGroup = (id: unknown): id is UnfiledGroupId => id === UNGROUPED_GROUP || id === SHARED_GROUP;

/** Perfil sin carpeta: los compartidos van a SHARED y el resto a OTHERS. Con carpeta, no está en ninguno. */
export function inUnfiledGroup(profile: BrowserProfile, group: UnfiledGroupId): boolean {
  if (profile.folderId) return false;
  return group === SHARED_GROUP ? !!profile.sharedFrom : !profile.sharedFrom;
}

/** ¿Pertenece el perfil a esa carpeta (de usuario) o a una de las fijas? */
export function inFolder(profile: BrowserProfile, folderId: string | null | undefined): boolean {
  if (isUnfiledGroup(folderId)) return inUnfiledGroup(profile, folderId);
  return profile.folderId === folderId;
}
