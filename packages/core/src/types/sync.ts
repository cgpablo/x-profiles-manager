/**
 * Contrato entre el motor de sincronización (que habla con Supabase) y los datos locales de cada plataforma.
 */

import { AppSettings, BrowserProfile, ProfileFolder } from './index';

export interface SyncSnapshot {
  folders: ProfileFolder[];
  profiles: BrowserProfile[];
  settings: AppSettings;
}

/** Campos de un perfil que viajan a la nube. El resto (rutas, sesión de X, extensiones...) es de cada dispositivo. */
export type SyncedProfile = Pick<BrowserProfile, 'id' | 'name' | 'color' | 'icon' | 'createdAt'> &
  Partial<Pick<BrowserProfile, 'xAccount' | 'folderId' | 'orderIndex' | 'starred' | 'label' | 'locked' | 'fcInfo'>>;

export interface SyncRemoteChanges {
  folders: { upsert: ProfileFolder[]; removeIds: string[] };
  profiles: { upsert: SyncedProfile[]; removeIds: string[] };
  /** Solo los ajustes que vienen de la nube: se mezclan con los locales, sin pisar el resto. */
  settings?: Partial<Omit<AppSettings, 'platformPreferences'>> & {
    platformPreferences?: NonNullable<AppSettings['platformPreferences']>;
  };
}
