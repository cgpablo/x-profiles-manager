/**
 * Etiquetas de perfil (activo / inactivo) y qué etiquetas se muestran.
 * Los perfiles inactivos se ocultan por defecto de la barra lateral y de la vista de carpetas.
 */

import { createContext } from 'react';
import type { BrowserProfile, ProfileFolder, ProfileLabel } from '@xpm/core';

export const PROFILE_LABELS: Array<{ id: ProfileLabel; name: string }> = [
  { id: 'active', name: 'Active' },
  { id: 'inactive', name: 'Inactive' },
];

/** Carita que representa cada etiqueta */
export const LABEL_FACE: Record<ProfileLabel, string> = { active: ':)', inactive: ':(' };

export const DEFAULT_VISIBLE_LABELS: ProfileLabel[] = ['active'];

/** Un perfil sin etiqueta cuenta como activo. */
export const labelOf = (profile: Pick<BrowserProfile, 'label'>): ProfileLabel => profile.label ?? 'active';

export const isProfileVisible = (profile: Pick<BrowserProfile, 'label'>, visible: ReadonlySet<ProfileLabel>): boolean =>
  visible.has(labelOf(profile));

/** Una carpeta sin etiqueta cuenta como activa. */
export const folderLabelOf = (folder: Pick<ProfileFolder, 'label'>): ProfileLabel => folder.label ?? 'active';

export const isFolderVisible = (folder: Pick<ProfileFolder, 'label'>, visible: ReadonlySet<ProfileLabel>): boolean =>
  visible.has(folderLabelOf(folder));

/** Ids de las carpetas ocultas por el filtro de etiquetas. */
export function hiddenFolderIds(folders: ProfileFolder[], visible: ReadonlySet<ProfileLabel>): Set<string> {
  return new Set(folders.filter((f) => !isFolderVisible(f, visible)).map((f) => f.id));
}

/** Un perfil se muestra si su etiqueta se muestra Y no está en una carpeta oculta (una carpeta oculta esconde su contenido). */
export const isProfileShown = (
  profile: Pick<BrowserProfile, 'label' | 'folderId'>,
  hiddenFolders: ReadonlySet<string>,
  visible: ReadonlySet<ProfileLabel>
): boolean => isProfileVisible(profile, visible) && !(profile.folderId && hiddenFolders.has(profile.folderId));

/** El filtro es por carpeta: cada carpeta (o vista) tiene su propio conjunto de etiquetas visibles. */
export const ROOT_SCOPE = '__root__';

/** Ámbito del filtro al que pertenece un perfil (su carpeta). */
export const profileScope = (profile: Pick<BrowserProfile, 'folderId'>): string => profile.folderId ?? 'ungrouped';

export interface ProfileLabelFilter {
  labelsFor: (scope: string) => ReadonlySet<ProfileLabel>;
  setLabelsFor: (scope: string, labels: ReadonlySet<ProfileLabel>) => void;
}

const DEFAULT_SET: ReadonlySet<ProfileLabel> = new Set(DEFAULT_VISIBLE_LABELS);

export const ProfileLabelFilterContext = createContext<ProfileLabelFilter>({
  labelsFor: () => DEFAULT_SET,
  setLabelsFor: () => {},
});
