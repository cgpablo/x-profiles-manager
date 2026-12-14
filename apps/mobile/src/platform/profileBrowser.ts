import { registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import type { PostImage } from '@xpm/core';

interface ProfileInfo {
  profileId: string;
  name?: string;
  color?: string;
  /** Solo en memoria nativa: para el autologin desde el menú del navegador */
  username?: string;
  password?: string;
  pin?: string;
}

/** Plugin propio (Kotlin: ProfileBrowserPlugin.kt): el navegador GeckoView de Android. */
export interface ProfileBrowserPlugin {
  launch(options: ProfileInfo & { url?: string }): Promise<{ startTime: number }>;
  focus(options: { profileId: string }): Promise<{ focused: boolean }>;
  close(options: { profileId: string }): Promise<{ closed: boolean }>;
  closeAll(): Promise<{ count: number }>;
  getActive(): Promise<{ profileIds: string[] }>;
  /** Notificaciones pendientes (el número del título de X) de los perfiles abiertos con una página de X cargada. */
  getNotifications(): Promise<{ counts: Record<string, number> }>;
  syncProfiles(options: {
    profiles: Array<{
      id: string;
      name: string;
      color?: string;
      starred?: boolean;
      /** Notificaciones recientes guardadas, para el panel del navegador */
      badge?: number;
      account?: string;
      folderId?: string;
      /** Etiqueta del perfil: active (por defecto) o inactive */
      label?: string;
      /** Solo en memoria nativa */
      username?: string;
      password?: string;
      pin?: string;
    }>;
    folders: Array<{ id: string; name: string; color?: string; label?: string }>;
    /** Enlaces externos del gestor (solo los visibles) */
    links?: Array<{ id: string; label: string; url: string }>;
  }): Promise<void>;
  updateProfile(options: ProfileInfo): Promise<void>;
  isLoggedIn(options: { profileId: string }): Promise<{ value: boolean }>;
  isOnHomeUrl(options: { profileId: string }): Promise<{ value: boolean }>;
  openChat(options: ProfileInfo): Promise<{ value: boolean }>;
  openUrl(options: ProfileInfo & { url: string }): Promise<{ value: boolean }>;
  /** Post Helper: la promesa se resuelve al dejar el hilo escrito en el compositor y se rechaza con el motivo si falla. */
  openThread(options: ProfileInfo & { texts: string[]; images?: PostImage[] }): Promise<{ value: boolean }>;
  openQuote(options: ProfileInfo & { tweetId: string; text: string; images?: PostImage[] }): Promise<{ value: boolean }>;
  openReply(options: ProfileInfo & { tweetId: string; text: string; images?: PostImage[] }): Promise<{ value: boolean }>;
  fillPinRecovery(options: ProfileInfo & { pin?: string }): Promise<{ value: boolean }>;
  autoLogin(options: ProfileInfo & { username: string; password: string }): Promise<{ value: boolean }>;
  addListener(
    eventName: 'sessionsChanged',
    listener: (event: { profileIds: string[] }) => void
  ): Promise<PluginListenerHandle>;
}

export const ProfileBrowser = registerPlugin<ProfileBrowserPlugin>('ProfileBrowser');
