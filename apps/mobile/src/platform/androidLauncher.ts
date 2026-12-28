import type { BrowserLauncher, BrowserProfile, PostImage, ProcessInfo } from '@xpm/core';
import { ProfileBrowser } from './profileBrowser';

/** Cada cuánto se leen las notificaciones de los perfiles abiertos mientras el gestor está delante. */
const NOTIFICATIONS_POLL_MS = 3_000;
/** Unas notificaciones que nadie ha visto en este tiempo ya no se dan por buenas. */
const NOTIFICATIONS_STALE_MS = 6 * 60 * 60 * 1000;

const freshNotifications = (profile: BrowserProfile): number =>
  profile.notificationsAt !== undefined && Date.now() - profile.notificationsAt < NOTIFICATIONS_STALE_MS
    ? (profile.notificationCount ?? 0)
    : 0;

/**
 * Lanzador de Android: delega en el plugin nativo (GeckoView). Implementa `BrowserLauncher`.
 *
 * El contrato pide `isActive` y `getActive` síncronos, pero hablar con el plugin es asíncrono. Se resuelve con una
 * caché de los perfiles abiertos, que el plugin mantiene al día con el evento `sessionsChanged`, y que se
 * refresca al volver a la pantalla del gestor (mientras el navegador está delante, el WebView está en pausa).
 */
export class AndroidLauncher implements BrowserLauncher {
  private active = new Set<string>();
  private meta = new Map<string, { name: string; color?: string; starred?: boolean; account?: string }>();
  private syncTimer: ReturnType<typeof setTimeout> | undefined;
  /** Lo último que se leyó de cada perfil: un número solo se da por bueno si coincide con la lectura anterior */
  private lastCounts = new Map<string, number>();
  /** Quien guarda las notificaciones de un perfil (los datos locales; de ahí se sincronizan con la cuenta) */
  onNotifications?: (profileId: string, count: number) => void;
  /** Quien guarda la etiqueta que se ha cambiado desde el panel del navegador */
  /** Quien abre la vista del gestor que pidió el navegador */
  onViewRequest?: (view: string) => void;
  onLabelChange?: (profileId: string, label: string) => void;
  /** Quien guarda la carpeta a la que se ha movido un perfil desde el panel del navegador */
  onFolderChange?: (profileId: string, folderId: string) => void;

  /** `exists` consulta la base de datos de perfiles: un perfil que no existe no se puede abrir (como en desktop). */
  constructor(
    private exists: (profileId: string) => boolean,
    private credentialsFor: (profileId: string) => { username?: string; password?: string; pin?: string },
    /** Perfiles y carpetas actuales, para el panel lateral del navegador. */
    private directory: () => { profiles: BrowserProfile[]; folders: Array<{ id: string; name: string; color?: string; label?: string }>; links: Array<{ id: string; label: string; url: string }>; twitterExtensionSource?: 'official' | 'fork' }
  ) {
    void ProfileBrowser.addListener('sessionsChanged', (event) => {
      this.active = new Set(event.profileIds);
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void this.refresh();
      // El gestor pasa a segundo plano (se abre el navegador): el panel lateral necesita lo último
      else this.pushDirectory(0);
    });
    void this.refresh();
    // Con el gestor delante, los perfiles abiertos siguen cargando en segundo plano: se mira su número de vez en cuando
    setInterval(() => {
      if (!document.hidden) void this.pollNotifications();
    }, NOTIFICATIONS_POLL_MS);
  }

  /** Nombre y color de los perfiles, para la barra de perfiles abiertos del navegador. */
  loadProfiles(profiles: BrowserProfile[]): void {
    for (const profile of profiles) this.remember(profile);
    this.pushDirectory();
  }

  private remember(profile: BrowserProfile): void {
    this.meta.set(profile.id, {
      name: profile.name,
      color: profile.color,
      starred: !!profile.starred,
      account: profile.xAccount || undefined,
    });
  }

  /** Entrega la lista de perfiles al panel lateral del navegador (con un pequeño retardo para agrupar cambios). */
  private pushDirectory(delay = 150): void {
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      const { profiles, folders, links, twitterExtensionSource } = this.directory();
      void ProfileBrowser.syncProfiles({
        profiles: profiles.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          starred: !!p.starred,
          badge: freshNotifications(p),
          account: p.xAccount || undefined,
          folderId: p.folderId || undefined,
          label: p.label ?? 'active',
          fcInfo: p.fcInfo,
          ...this.credentialsFor(p.id),
        })),
        folders: folders.map((f) => ({ id: f.id, name: f.name, color: f.color, label: f.label ?? 'active' })),
        links: links.map((l) => ({ id: l.id, label: l.label, url: l.url })),
        twitterExtensionSource,
      }).catch((error) => console.error('syncProfiles failed', error));
    }, delay);
  }

  /**
   * Lee las notificaciones de los perfiles abiertos. Mientras X carga, el título es provisional, así que un número
   * solo se guarda si es el mismo que en la lectura anterior.
   */
  private async pollNotifications(): Promise<void> {
    try {
      const { counts } = await ProfileBrowser.getNotifications();
      for (const [profileId, count] of Object.entries(counts)) {
        if (this.lastCounts.get(profileId) === count) this.onNotifications?.(profileId, count);
        this.lastCounts.set(profileId, count);
      }
      for (const profileId of [...this.lastCounts.keys()]) if (!(profileId in counts)) this.lastCounts.delete(profileId);
    } catch (error) {
      console.error('Could not read notifications', error);
    }
  }

  async refresh(): Promise<void> {
    // Primero las etiquetas cambiadas en el navegador: así la lista que se entrega después ya las lleva
    try {
      const { changes } = await ProfileBrowser.takeLabelChanges();
      for (const change of changes) this.onLabelChange?.(change.profileId, change.label);
    } catch (error) {
      console.error('Could not read label changes', error);
    }
    try {
      const { changes } = await ProfileBrowser.takeFolderChanges();
      for (const change of changes) this.onFolderChange?.(change.profileId, change.folderId);
    } catch (error) {
      console.error('Could not read folder changes', error);
    }
    try {
      const { view } = await ProfileBrowser.takeRequestedView();
      if (view) this.onViewRequest?.(view);
    } catch (error) {
      console.error('Could not read requested view', error);
    }
    // Al volver del navegador se leen dos veces seguidas: la segunda confirma el número sin esperar al siguiente turno
    void this.pollNotifications().then(() => setTimeout(() => void this.pollNotifications(), 1_000));
    try {
      this.active = new Set((await ProfileBrowser.getActive()).profileIds);
    } catch (error) {
      console.error('Could not refresh active profiles', error);
    }
  }

  private info(profileId: string) {
    const meta = this.meta.get(profileId);
    return { profileId, name: meta?.name, color: meta?.color, ...this.credentialsFor(profileId) };
  }

  async launch(profileId: string, url?: string): Promise<ProcessInfo | null> {
    if (!this.exists(profileId)) return null;
    this.pushDirectory(0);
    const { startTime } = await ProfileBrowser.launch({ ...this.info(profileId), url });
    this.active.add(profileId);
    return { profileId, pid: 0, startTime };
  }

  close(profileId: string): boolean {
    const wasActive = this.active.delete(profileId);
    void ProfileBrowser.close({ profileId }).catch((error) => console.error('close failed', error));
    return wasActive;
  }

  isActive = (profileId: string) => this.active.has(profileId);
  getActive = () => [...this.active];

  async focusWindow(profileId: string): Promise<boolean> {
    this.pushDirectory(0);
    return (await ProfileBrowser.focus({ profileId })).focused;
  }

  async autoLogin(profileId: string, username: string, password: string): Promise<boolean> {
    return (await ProfileBrowser.autoLogin({ ...this.info(profileId), username, password })).value;
  }

  async isLoggedIn(profileId: string): Promise<boolean> {
    return (await ProfileBrowser.isLoggedIn({ profileId })).value;
  }

  async isOnHomeUrl(profileId: string): Promise<boolean> {
    return (await ProfileBrowser.isOnHomeUrl({ profileId })).value;
  }

  async fillPinRecovery(profileId: string, pin: string | null): Promise<boolean> {
    return (await ProfileBrowser.fillPinRecovery({ ...this.info(profileId), pin: pin ?? undefined })).value;
  }

  async openChat(profileId: string): Promise<boolean> {
    if (!this.exists(profileId)) return false;
    return (await ProfileBrowser.openChat(this.info(profileId))).value;
  }

  async openUrl(profileId: string, url: string): Promise<boolean> {
    if (!this.exists(profileId)) return false;
    this.pushDirectory(0);
    const ok = (await ProfileBrowser.openUrl({ ...this.info(profileId), url })).value;
    if (ok) this.active.add(profileId);
    return ok;
  }

  /**
   * Post Helper: el content script de la extensión interna escribe en el compositor de X (sin publicar).
   * Si falla, el plugin rechaza con el motivo y la interfaz lo muestra.
   */
  async openThread(profileId: string, texts: string[], images?: PostImage[]): Promise<boolean> {
    if (!this.exists(profileId)) return false;
    this.pushDirectory(0);
    const ok = (await ProfileBrowser.openThread({ ...this.info(profileId), texts, images })).value;
    if (ok) this.active.add(profileId);
    return ok;
  }

  async openQuote(profileId: string, tweetId: string, text: string, images?: PostImage[]): Promise<boolean> {
    if (!this.exists(profileId)) return false;
    this.pushDirectory(0);
    const ok = (await ProfileBrowser.openQuote({ ...this.info(profileId), tweetId, text, images })).value;
    if (ok) this.active.add(profileId);
    return ok;
  }

  async openReply(profileId: string, tweetId: string, text: string, images?: PostImage[]): Promise<boolean> {
    if (!this.exists(profileId)) return false;
    this.pushDirectory(0);
    const ok = (await ProfileBrowser.openReply({ ...this.info(profileId), tweetId, text, images })).value;
    if (ok) this.active.add(profileId);
    return ok;
  }

  profileSaved(profile: BrowserProfile): void {
    this.remember(profile);
    this.pushDirectory();
    void ProfileBrowser.updateProfile({ profileId: profile.id, name: profile.name, color: profile.color }).catch(() => {});
  }

  profileDeleted(profileId: string): void {
    this.meta.delete(profileId);
    this.pushDirectory();
  }
}
