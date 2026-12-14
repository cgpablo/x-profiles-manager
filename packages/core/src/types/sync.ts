/**
 * Contrato entre el motor de sincronización (que habla con Supabase) y los datos locales de cada plataforma.
 */

import { AppSettings, BrowserProfile, PostDraft, ProfileFolder, ProfileLabel, SharedFrom, SidebarLink } from './index';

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

/** Perfil compartido por otra persona, tal como lo recibe el destinatario. */
export interface SharedProfileData {
  id: string;
  name: string;
  color: string;
  icon: string;
  xAccount?: string;
  fcInfo?: BrowserProfile['fcInfo'];
  imagePath?: string;
  pinPasswordId?: string;
  createdAt: number;
  sharedFrom: SharedFrom;
  /** Carpeta y orden que el destinatario le ha dado (se sincroniza entre sus dispositivos) */
  folderId?: string;
  orderIndex?: number;
  label?: ProfileLabel;
}

export interface SharedPlacement {
  id: string;
  shareId: string;
  folderId?: string;
  orderIndex?: number;
  label?: ProfileLabel;
}

export interface SharedPasswordData {
  id: string;
  name: string;
  value: string;
  profileIds: string[];
  shareId: string;
}

export interface SharedMailData {
  id: string;
  email: string;
  profileIds: string[];
  shareId: string;
}

/** Todo lo que otras personas tienen compartido contigo ahora mismo. Es el conjunto completo, no un cambio. */
export interface SharedSet {
  profiles: SharedProfileData[];
  passwords: SharedPasswordData[];
  mails: SharedMailData[];
}

export interface SyncSnapshot {
  folders: ProfileFolder[];
  profiles: BrowserProfile[];
  settings: AppSettings;
  drafts: PostDraft[];
  /** Perfiles compartidos contigo que hay ahora en este dispositivo (no forman parte de `profiles`) */
  sharedProfileIds: string[];
  /** Carpeta y orden de cada perfil compartido en este dispositivo */
  sharedPlacements: SharedPlacement[];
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

/** Notificaciones pendientes de un perfil tal como se vieron en algún dispositivo de la cuenta. */
export interface SyncedNotification {
  profileId: string;
  count: number;
  observedAt: number;
}

export interface SyncRemoteChanges {
  folders: { upsert: ProfileFolder[]; removeIds: string[] };
  profiles: { upsert: SyncedProfile[]; removeIds: string[] };
  drafts?: { upsert: PostDraft[]; removeIds: string[] };
  sidebarLinks?: { upsert: SidebarLink[]; removeIds: string[] };
  notifications?: { upsert: SyncedNotification[]; removeIds: string[] };
  passwords?: { upsert: SyncedPassword[]; removeIds: string[] };
  mails?: { upsert: SyncedMail[]; removeIds: string[] };
  /** Solo los ajustes que vienen de la nube: se mezclan con los locales, sin pisar el resto. */
  settings?: Partial<Omit<AppSettings, 'platformPreferences'>> & {
    platformPreferences?: NonNullable<AppSettings['platformPreferences']>;
  };
}
