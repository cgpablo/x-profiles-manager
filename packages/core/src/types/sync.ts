/**
 * Contrato entre el motor de sincronización (que habla con Supabase) y los datos locales de cada plataforma.
 */

import { AppSettings, BrowserProfile, PostDraft, ProfileFolder } from './index';

/** Contraseña con su valor en claro. Solo cruza entre el core y el motor de sincronización, que la cifra antes de subirla. */
export interface SyncedPassword {
  id: string;
  name: string;
  value: string;
  profileIds: string[];
  createdAt: number;
}

export interface SyncedMail {
  id: string;
  email: string;
  profileIds: string[];
  createdAt: number;
}

export interface SyncSnapshot {
  folders: ProfileFolder[];
  profiles: BrowserProfile[];
  settings: AppSettings;
  drafts: PostDraft[];
  /** Solo si se pide: son datos en claro y no hay motivo para moverlos si no se van a sincronizar */
  secrets?: { passwords: SyncedPassword[]; mails: SyncedMail[] };
}

export interface SyncSnapshotOptions {
  includeSecrets?: boolean;
}

/** Campos de un perfil que viajan a la nube. El resto (rutas, sesión de X, extensiones...) es de cada dispositivo. */
export type SyncedProfile = Pick<BrowserProfile, 'id' | 'name' | 'color' | 'icon' | 'createdAt'> &
  Partial<
    Pick<
      BrowserProfile,
      'xAccount' | 'folderId' | 'orderIndex' | 'starred' | 'label' | 'locked' | 'fcInfo' | 'pinPasswordId' | 'imagePath'
    >
  >;

export interface SyncRemoteChanges {
  folders: { upsert: ProfileFolder[]; removeIds: string[] };
  profiles: { upsert: SyncedProfile[]; removeIds: string[] };
  drafts?: { upsert: PostDraft[]; removeIds: string[] };
  passwords?: { upsert: SyncedPassword[]; removeIds: string[] };
  mails?: { upsert: SyncedMail[]; removeIds: string[] };
  /** Solo los ajustes que vienen de la nube: se mezclan con los locales, sin pisar el resto. */
  settings?: Partial<Omit<AppSettings, 'platformPreferences'>> & {
    platformPreferences?: NonNullable<AppSettings['platformPreferences']>;
  };
}
