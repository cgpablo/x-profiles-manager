/**
 * Navegador integrado de desktop: la versión de escritorio del navegador GeckoView de Android.
 *
 * Vive dentro de la ventana del gestor, como una pantalla más que se muestra encima de la interfaz y se oculta con
 * "‹ Manager" (no abre ventanas nuevas). Tiene una barra de perfiles abiertos, pestañas por perfil y un panel lateral
 * con la lista de perfiles. Cada pestaña es un `WebContentsView` (Chromium) y cada perfil tiene su propia sesión
 * persistente (cookies y almacenamiento aislados), con Control Panel for Twitter cargado.
 */

import { app, BrowserWindow, screen, clipboard, ipcMain, Menu, nativeImage, nativeTheme, session, shell, WebContents, WebContentsView } from 'electron';
import type { Session } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { NOTIFICATIONS_RENEW_MS } from '@xpm/core';
import type { BrowserProfile } from '@xpm/core';
import type { CdpTarget } from '../threadComposer';
import { data } from '../storageServices';
import { clearExtensionsCache, loadControlPanelExtension, loadControlPanelForYoutube, LoadedExtension, updateControlPanelExtension, updateControlPanelForYoutube } from './extensions';
import { debuggerTarget } from './cdpFlows';
import { addPreload } from './preloads';
import { adblockStatus, enableAdblock, setAdblockEnabled, setYoutubeCollapsed, setYoutubeMode, youtubeMode, updateAdblockLists, youtubeStatus } from './adblock';
import { isYouTubeUrl, YOUTUBE_BAR_CSS, YOUTUBE_COMPACT_CSS, YOUTUBE_COMPACT_WITH_BAR_CSS } from './youtubeAds';

/** Alto de la barra superior, la de pestañas y la de navegación (deben coincidir con `chrome/chrome.css`). */
const TOP_BAR_HEIGHT = 40;
const TABS_BAR_HEIGHT = 36;
const NAV_BAR_HEIGHT = 52;
const CHROME_HEIGHT = TOP_BAR_HEIGHT + TABS_BAR_HEIGHT + NAV_BAR_HEIGHT;
/** Panel flotante de los ajustes de la extensión (mismas medidas que en Android). */
const POPUP_WIDTH = 440;
const POPUP_HEIGHT = 640;
const POPUP_MARGIN = 12;
const POPUP_HEADER = 88;
/** Alto de los ajustes propios en la pestaña YouTube; el resto es para los de Control Panel for YouTube. */
const YOUTUBE_APP_HEIGHT = 156;

type Language = 'en' | 'es';
type Theme = 'light' | 'dark' | 'dim';
const THEME_BACKGROUND: Record<Theme, string> = { dim: '#15202b', dark: '#000000', light: '#f3f4f6' };

const TEXT = {
  en: {
    autoLogin: 'Auto login',
    chatPin: 'Chat / PIN',
    extensions: 'Extensions',
    labelMenu: 'Label',
    labelActive: 'Active',
    labelInactive: 'Inactive',
    openDirectory: 'Open directory',
    moveTo: 'Move to',
    characterInfo: 'Character info',
    infoOthers: 'others',
    tabControlPanel: 'Twitter',
    tabUblock: 'Ghostblock',
    tabYoutube: 'YouTube',
    youtubeTitle: 'YouTube',
    youtubeMode: 'Where YouTube opens',
    youtubeCollapse: 'Show or hide',
    youtubeModeWindow: 'Window',
    youtubeModePip: 'Floating',
    youtubeModePanel: 'Side panel',
    youtubeModeTab: 'Tab',
    youtubeModeTabHint: 'A tab in the active profile',
    youtubeModeWindowHint: 'A normal window',
    youtubeModePipHint: 'A small window that stays on top, in the corner of the screen',
    youtubeModePanelHint: 'A small player below the profile list in the side panel',
    miniTitle: 'YouTube',
    extensionSettings: 'Extension settings',
    extensionSettingsVersion: (v: string) => `Extension settings · v${v}`,
    adblockTitle: 'Ghostblock · Ad blocking',
    adblockEnabled: 'Ad blocking',
    adblockHint: 'Blocks ads and trackers on every page except X and YouTube',
    adblockNotReady: 'Lists are not loaded yet (connection needed)',
    adblockLists: 'Filter lists',
    adblockUpdatedPrefix: 'Updated',
    adblockNever: 'Not updated yet',
    adblockUpdating: 'Updating…',
    adblockUpdated: 'Filter lists updated',
    adblockUpdateFailed: 'Could not update the filter lists',
    update: 'Update',
    searching: 'Searching…',
    close: 'Close',
    updateFailed: 'Could not check for updates',
    updated: (v: string) => `Extension updated to version ${v}`,
    upToDate: (v: string) => `You already have the latest version (${v})`,
    noCredentials: 'This profile has no linked username and password',
    openLink: 'New tab',
    openHere: 'Open here',
    copyLink: 'Copy',
    openedInNewTab: 'Opened in a new tab',
    linkCopied: 'Link copied',
    openImage: 'Open image in new tab',
    saveImage: 'Save image as…',
    back: 'Back',
    forward: 'Forward',
    reload: 'Reload',
    inspect: 'Inspect',
  },
  es: {
    autoLogin: 'Iniciar sesión automático',
    chatPin: 'Chat / PIN',
    extensions: 'Extensiones',
    labelMenu: 'Etiqueta',
    labelActive: 'Activo',
    labelInactive: 'Inactivo',
    openDirectory: 'Abrir directorio',
    moveTo: 'Mover a',
    characterInfo: 'Info del personaje',
    infoOthers: 'otros',
    tabControlPanel: 'Twitter',
    tabUblock: 'Ghostblock',
    tabYoutube: 'YouTube',
    youtubeTitle: 'YouTube',
    youtubeMode: 'Dónde se abre YouTube',
    youtubeCollapse: 'Mostrar u ocultar',
    youtubeModeWindow: 'Ventana',
    youtubeModePip: 'Flotante',
    youtubeModePanel: 'Panel lateral',
    youtubeModeTab: 'Pestaña',
    youtubeModeTabHint: 'Una pestaña en el perfil activo',
    youtubeModeWindowHint: 'Una ventana normal',
    youtubeModePipHint: 'Una ventana pequeña que se queda por encima, en la esquina de la pantalla',
    youtubeModePanelHint: 'Un reproductor pequeño debajo de la lista de perfiles, en el panel lateral',
    miniTitle: 'YouTube',
    extensionSettings: 'Ajustes de la extensión',
    extensionSettingsVersion: (v: string) => `Ajustes de la extensión · v${v}`,
    adblockTitle: 'Ghostblock · Bloqueo de anuncios',
    adblockEnabled: 'Bloqueo de anuncios',
    adblockHint: 'Bloquea anuncios y rastreadores en todas las páginas salvo X y YouTube',
    adblockNotReady: 'Las listas aún no están cargadas (hace falta conexión)',
    adblockLists: 'Listas de filtros',
    adblockUpdatedPrefix: 'Actualizadas',
    adblockNever: 'Aún sin actualizar',
    adblockUpdating: 'Actualizando…',
    adblockUpdated: 'Listas de filtros actualizadas',
    adblockUpdateFailed: 'No se pudieron actualizar las listas de filtros',
    update: 'Actualizar',
    searching: 'Buscando…',
    close: 'Cerrar',
    updateFailed: 'No se pudo comprobar la actualización',
    updated: (v: string) => `Extensión actualizada a la versión ${v}`,
    upToDate: (v: string) => `Ya tienes la última versión (${v})`,
    noCredentials: 'Este perfil no tiene usuario y contraseña vinculados',
    openLink: 'Pestaña nueva',
    openHere: 'Abrir aquí',
    copyLink: 'Copiar',
    openedInNewTab: 'Abierto en una pestaña nueva',
    linkCopied: 'Enlace copiado',
    openImage: 'Abrir imagen en una pestaña nueva',
    saveImage: 'Guardar imagen como…',
    back: 'Atrás',
    forward: 'Adelante',
    reload: 'Recargar',
    inspect: 'Inspeccionar',
  },
};

const MENU_WIDTH = 250;
const MENU_ROW = 38;
const MENU_PADDING = 14;

/** Entrada del menú de los tres puntos. */
interface MenuEntry {
  id: string;
  label: string;
  icon?: 'login' | 'chat' | 'tune' | 'folder' | 'folderPlain' | 'tag' | 'bookmarks';
  /** Carita que se pinta en lugar del icono (opciones de etiqueta) */
  face?: string;
  /** La opción asignada actualmente: se resalta */
  current?: boolean;
  /** Submenú: se despliega bajo la entrada al pulsarla */
  children?: MenuEntry[];
  /** Con `children`: se pinta como la sección plegable del menú del gestor (separador y título en mayúsculas), sin icono */
  section?: boolean;
  run?: () => void;
}

/** Lo que el menú de los tres puntos necesita del backend (se inyecta para no importar el core desde aquí). */
export interface BrowserActions {
  autoLogin(profileId: string): Promise<unknown>;
  chatPin(profileId: string): Promise<unknown>;
}
const HOME_URL = 'https://x.com';
const PARTITION_PREFIX = 'xpm-profile-';

const LOGGED_IN_PATHS = ['/home', '/notifications', '/messages', '/i/bookmarks', '/i/premium', '/compose/'];
const HOME_LIKE_PATHS = ['/home', '/notifications', '/i/history', '/i/chat'];

/** X pone las notificaciones pendientes al principio del título: `(3) Home / X`. */
export const badgeFromTitle = (title: string): number => {
  const match = /^\s*\((\d{1,4})\+?\)/.exec(title);
  return match ? Number(match[1]) : 0;
};

/** Unas notificaciones de un perfil cerrado que nadie ha visto en este tiempo ya no se dan por buenas. */
const NOTIFICATIONS_STALE_MS = 6 * 60 * 60 * 1000;
/** Espera antes de anotar el número: al cargar, X pasa por títulos provisionales y no conviene guardarlos. */
const NOTIFICATIONS_SETTLE_MS = 1500;

const isX = (url: string) => url.includes('x.com') || url.includes('twitter.com');

interface Tab {
  id: number;
  view: WebContentsView;
  title: string;
  favicon?: string;
  /** La pestaña principal del perfil: la primera, no se puede cerrar y es donde van los flujos automáticos. */
  main?: boolean;
}

/** Panel flotante con la página de ajustes de la extensión: una cabecera (título, Actualizar, Cerrar) y, debajo, la página. */
interface Popup {
  ps: ProfileSession;
  overlay: WebContentsView;
  content: WebContentsView;
  /** Página de ajustes del bloqueo de anuncios (pestaña uBlock). */
  adblock: WebContentsView;
  /** Página de ajustes del salta-anuncios de YouTube (pestaña YouTube). */
  youtube: WebContentsView;
  /** Página de ajustes de Control Panel for YouTube, bajo los ajustes propios en la pestaña YouTube. */
  cpfy: WebContentsView;
  /** Alto de los ajustes propios: lo comunica la propia página según esté plegada o no. */
  youtubeHeight: number;
  tab: 'cpt' | 'ublock' | 'youtube';
  title: string;
  updating: boolean;
}

interface ProfileSession {
  id: string;
  ses: Session;
  tabs: Tab[];
  activeTabId: number;
  /** URLs de las últimas pestañas cerradas, para reabrirlas con Ctrl/Cmd+Shift+T. */
  closedUrls: string[];
  extension: LoadedExtension | null;
  /** Control Panel for YouTube (pestaña YouTube del panel de extensiones). */
  youtubeExtension: LoadedExtension | null;
  startTime: number;
}

/** Dirección que escribe el usuario -> URL: con esquema tal cual, con pinta de dominio se completa y si no se busca en Google. */
export function urlFromInput(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(text) || text.startsWith('about:')) return text;
  if (!/\s/.test(text) && text.includes('.')) return `https://${text}`;
  return `https://www.google.com/search?q=${encodeURIComponent(text)}`;
}

/** El user agent por defecto de Electron delata a la app (`Electron/x`, nombre de la app): se deja el de Chrome. */
const cleanUserAgent = (ses: Session) =>
  ses.getUserAgent().replace(/\s(Electron|x-profiles-manager|RP Buddy)\/\S+/gi, '');

export class EmbeddedBrowser {
  /** Ventana del gestor, donde se pinta el navegador. */
  private host: BrowserWindow | null = null;
  /** Barra superior, pestañas y panel (HTML propio). Ocupa toda la ventana; las pestañas se pintan encima. */
  private chrome: WebContentsView | null = null;
  /** Si el navegador está delante de la interfaz del gestor. */
  private shown = false;
  private sessions = new Map<string, ProfileSession>();
  private currentId: string | null = null;
  private panelWidth = 0;
  private nextTabId = 1;
  private stateTimer: NodeJS.Timeout | undefined;
  private getMainWindow: () => BrowserWindow | null = () => null;
  private ipcReady = false;
  private actions: BrowserActions | null = null;
  private popup: Popup | null = null;
  private youtubeWindow: BrowserWindow | null = null;
  /** Ventanas de YouTube abiertas y el perfil de cada una (para devolverlas al panel lateral). */
  private youtubeWindows = new Map<number, ProfileSession>();
  /** Reproductor pequeño de YouTube, debajo de la lista del panel lateral. */
  private mini: { view: WebContentsView; ps: ProfileSession } | null = null;
  /** El reproductor del panel ocupa toda la ventana (pantalla completa) y si la ventana estaba a pantalla completa antes. */
  private miniFull = false;
  private miniFullWasFullScreen = false;
  private menu: { view: WebContentsView; entries: MenuEntry[] } | null = null;
  private menuView: WebContentsView | null = null;
  private info: WebContentsView | null = null;
  private postHelper: WebContentsView | null = null;
  private menuClosedAt = 0;
  private appBadge = -1;
  private notificationsTimer: NodeJS.Timeout | undefined;
  private reported = new Map<string, { count: number; at: number }>();

  /** Ventana del gestor, para el botón "‹ Gestor". */
  attachManager(getMainWindow: () => BrowserWindow | null): void {
    this.getMainWindow = getMainWindow;
    nativeTheme.on('updated', () => this.refresh());
    // Mientras hay perfiles abiertos, se renueva de vez en cuando la hora de lectura de las notificaciones
    setInterval(() => { if (this.sessions.size > 0) this.scheduleState(); }, 5 * 60 * 1000).unref();
  }

  attachActions(actions: BrowserActions): void {
    this.actions = actions;
  }

  private language(): Language {
    return data.settings.get().platformPreferences?.language === 'es' ? 'es' : 'en';
  }

  private text() {
    return TEXT[this.language()];
  }

  /** Tema ya resuelto, igual que lo resuelve la interfaz del gestor (`system` sigue al sistema; por defecto, dim). */
  private theme(): Theme {
    const theme = data.settings.get().theme;
    if (theme === 'light' || theme === 'dark' || theme === 'dim') return theme;
    if (theme === 'system') return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    return 'dim';
  }

  private toast(message: string): void {
    this.chrome?.webContents.send('xpm-browser:toast', message);
  }

  // ====== API usada por el lanzador ======

  isActive = (profileId: string) => this.sessions.has(profileId);
  getActive = () => [...this.sessions.keys()];

  async launch(profileId: string, url?: string): Promise<{ startTime: number } | null> {
    if (!data.profiles.get(profileId)) return null;
    if (!this.ensureHost()) return null;

    let ps = this.sessions.get(profileId);
    if (ps) {
      if (url) this.openTab(ps, url);
    } else {
      ps = await this.createSession(profileId);
      this.openTab(ps, url || HOME_URL);
    }
    this.show(profileId);
    return { startTime: ps.startTime };
  }

  close(profileId: string): boolean {
    const ps = this.sessions.get(profileId);
    if (!ps) return false;
    if (this.popup?.ps === ps) this.closePopup();
    if (this.mini?.ps === ps) this.closeMini();
    for (const tab of [...ps.tabs]) this.destroyTab(ps, tab);
    this.sessions.delete(profileId);
    this.reported.delete(profileId);

    if (this.currentId === profileId) {
      this.currentId = [...this.sessions.keys()][0] ?? null;
      if (!this.currentId) this.hide();
    }
    this.applyVisibility();
    this.pushState();
    return true;
  }

  focus(profileId: string): boolean {
    if (!this.sessions.has(profileId)) return false;
    this.show(profileId);
    return true;
  }

  /** Abre la URL en el perfil: lo lanza si no estaba abierto o navega su pestaña activa. */
  async openUrl(profileId: string, url: string): Promise<boolean> {
    const ps = this.sessions.get(profileId);
    if (!ps) return !!(await this.launch(profileId, url));
    this.show(profileId);
    this.focusMain(ps);
    const tab = this.activeTab(ps);
    if (tab) void tab.view.webContents.loadURL(url).catch(() => {});
    else this.openTab(ps, url);
    return true;
  }

  /** URL de la pestaña activa del perfil, o null. */
  activeUrl(profileId: string): string | null {
    const ps = this.sessions.get(profileId);
    const tab = ps && this.activeTab(ps);
    return tab ? tab.view.webContents.getURL() : null;
  }

  private tabUrls(profileId: string): string[] {
    return (this.sessions.get(profileId)?.tabs ?? []).map((t) => t.view.webContents.getURL());
  }

  isLoggedIn(profileId: string): boolean {
    return this.tabUrls(profileId).some((url) => isX(url) && LOGGED_IN_PATHS.some((p) => url.includes(p)));
  }

  isOnHomeUrl(profileId: string): boolean {
    return this.tabUrls(profileId).some((url) => isX(url) && HOME_LIKE_PATHS.some((p) => url.includes(p)));
  }

  /** Destino CDP de la pestaña activa del perfil. */
  activeTarget(profileId: string): CdpTarget | null {
    const ps = this.sessions.get(profileId);
    if (ps) this.focusMain(ps);
    const tab = ps && this.activeTab(ps);
    return tab ? debuggerTarget(tab.view.webContents) : null;
  }

  /** Espera a que la pestaña activa del perfil esté en una URL que contenga `urlPart`. */
  async waitForActiveUrl(profileId: string, urlPart: string, timeoutMs: number): Promise<CdpTarget | null> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const url = this.activeUrl(profileId);
      if (url && url.includes(urlPart)) return this.activeTarget(profileId);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return null;
  }

  /** Borra los datos de navegación de un perfil eliminado. */
  async wipe(profileId: string): Promise<void> {
    this.close(profileId);
    const ses = session.fromPartition(this.partition(profileId));
    await ses.clearStorageData().catch(() => {});
    await ses.clearCache().catch(() => {});
  }

  /** Carpeta donde Chromium guarda cookies y almacenamiento de las sesiones de los perfiles. */
  dataDir(): string {
    return path.join(app.getPath('userData'), 'Partitions');
  }

  async openDataDir(): Promise<boolean> {
    fs.mkdirSync(this.dataDir(), { recursive: true });
    return (await shell.openPath(this.dataDir())) === '';
  }

  /** Cierra todos los perfiles y borra los datos de navegación guardados de todos ellos (y las extensiones descargadas). */
  async clearAllData(): Promise<void> {
    for (const id of [...this.sessions.keys()]) this.close(id);

    const dir = this.dataDir();
    const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.startsWith(PARTITION_PREFIX)) : [];
    for (const name of names) {
      const ses = session.fromPartition(`persist:${name}`);
      await ses.clearStorageData().catch(() => {});
      await ses.clearCache().catch(() => {});
    }
    for (const name of names) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    clearExtensionsCache();
  }

  refresh(): void {
    this.pushState();
  }

  destroy(): void {
    this.closeMini();
    this.closeMenu();
    this.destroyMenuView();
    this.closeInfo();
    this.closePostHelper();
    this.closePopup();
    for (const id of [...this.sessions.keys()]) this.close(id);
    try { this.chrome?.webContents.close(); } catch {}
    this.chrome = null;
    this.host = null;
    this.shown = false;
  }

  // ====== Sesiones y pestañas ======

  private twitterSource = () => (data.settings.get().platformPreferences?.twitterExtensionSource === 'fork' ? 'fork' as const : 'official' as const);

  private partition = (profileId: string) => `persist:${PARTITION_PREFIX}${profileId}`;

  private async createSession(profileId: string): Promise<ProfileSession> {
    const ses = session.fromPartition(this.partition(profileId));
    ses.setUserAgent(cleanUserAgent(ses));
    addPreload(ses, path.join(__dirname, 'chrome', 'pagePreload.js'));
    await enableAdblock(ses);
    const [extension, youtubeExtension] = await Promise.all([loadControlPanelExtension(ses, this.twitterSource()), loadControlPanelForYoutube(ses)]);
    const ps: ProfileSession = {
      id: profileId,
      ses,
      tabs: [],
      activeTabId: 0,
      closedUrls: [],
      extension,
      youtubeExtension,
      startTime: Date.now(),
    };
    this.sessions.set(profileId, ps);
    return ps;
  }

  private activeTab(ps: ProfileSession): Tab | undefined {
    return ps.tabs.find((t) => t.id === ps.activeTabId) ?? ps.tabs[0];
  }

  /** Los flujos automáticos (login, PIN, chat) van siempre en la pestaña principal. */
  private focusMain(ps: ProfileSession): void {
    const main = ps.tabs[0];
    if (!main || ps.activeTabId === main.id) return;
    this.closePopup();
    ps.activeTabId = main.id;
    this.applyVisibility();
    this.pushState();
  }

  /**
   * YouTube se abre en una ventana propia, no en una pestaña: dentro de una pestaña de la app el reproductor se queda
   * parado o da "Se ha producido un error" a los pocos segundos. La ventana comparte la sesión del perfil.
   * Devuelve true si la dirección era de YouTube y se ha abierto así.
   */
  private openYouTubeWindow(ps: ProfileSession, url: string, forceMode?: 'window' | 'pip' | 'panel' | 'tab'): boolean {
    if (!isYouTubeUrl(url)) return false;
    const mode = forceMode ?? youtubeMode();
    // Modo pestaña: no se desvía nada, YouTube se abre como una pestaña más del perfil
    if (mode === 'tab') return false;
    if (mode === 'panel' && this.openYouTubeMini(ps, url)) return true;
    const pip = mode === 'pip';

    // Ventana flotante: en modo pequeña se reutiliza una sola y se deja arriba, en la esquina de la pantalla
    if (pip && this.youtubeWindow && !this.youtubeWindow.isDestroyed()) {
      void this.youtubeWindow.webContents.loadURL(url).catch(() => {});
      this.youtubeWindow.show();
      return true;
    }
    const bounds: Electron.Rectangle = { x: 0, y: 0, width: 1100, height: 760 };
    if (pip) {
      const area = screen.getDisplayMatching(this.host?.getBounds() ?? screen.getPrimaryDisplay().bounds).workArea;
      bounds.width = 480;
      bounds.height = 300;
      bounds.x = area.x + area.width - bounds.width - 16;
      bounds.y = area.y + area.height - bounds.height - 16;
    }
    const window = new BrowserWindow({
      ...(pip ? bounds : { width: bounds.width, height: bounds.height }),
      autoHideMenuBar: true,
      alwaysOnTop: pip,
      webPreferences: {
        session: ps.ses,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: path.join(__dirname, 'chrome', 'youtubeWindowPreload.js'),
      },
    });
    const contentsId = window.webContents.id;
    this.youtubeWindows.set(contentsId, ps);
    window.on('closed', () => this.youtubeWindows.delete(contentsId));
    if (pip) {
      window.setAlwaysOnTop(true, 'floating');
      this.youtubeWindow = window;
      window.on('closed', () => { if (this.youtubeWindow === window) this.youtubeWindow = null; });
    }
    // La barra de arriba (botón de enviar al panel) ocupa sitio; en la ventana pequeña solo interesa el reproductor
    window.webContents.on('did-finish-load', () => {
      if (!isYouTubeUrl(window.webContents.getURL())) return;
      void window.webContents.insertCSS(pip ? YOUTUBE_COMPACT_WITH_BAR_CSS : YOUTUBE_BAR_CSS).catch(() => {});
    });
    window.webContents.setWindowOpenHandler(({ url: target }) => {
      if (/^https?:/.test(target)) void window.webContents.loadURL(target).catch(() => {});
      return { action: 'deny' };
    });
    void window.loadURL(url).catch(() => {});
    return true;
  }

  /** Alto del vídeo del reproductor del panel: 16:9 según el ancho del panel (el borde izquierdo ocupa 1 px). */
  private miniVideoHeight(): number {
    return Math.round(Math.max(0, this.panelWidth - 1) * 9 / 16);
  }

  /** Abre YouTube en el reproductor pequeño del panel lateral. Devuelve false si no se puede (sin ventana del gestor). */
  private openYouTubeMini(ps: ProfileSession, url: string): boolean {
    const host = this.host;
    if (!host || host.isDestroyed()) return false;
    if (this.mini && !this.mini.view.webContents.isDestroyed()) {
      void this.mini.view.webContents.loadURL(url).catch(() => {});
    } else {
      const view = new WebContentsView({
        webPreferences: { session: ps.ses, contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      host.contentView.addChildView(view);
      this.mini = { view, ps };
      // Un enlace de la propia página de YouTube se abre en el mismo reproductor
      view.webContents.setWindowOpenHandler(({ url: target }) => {
        if (/^https?:/.test(target)) void view.webContents.loadURL(target).catch(() => {});
        return { action: 'deny' };
      });
      view.webContents.on('did-finish-load', () => {
        if (isYouTubeUrl(view.webContents.getURL())) void view.webContents.insertCSS(YOUTUBE_COMPACT_CSS).catch(() => {});
      });
      view.webContents.on('before-input-event', (event, input) => {
        if (this.miniFull && input.type === 'keyDown' && input.key === 'Escape') {
          event.preventDefault();
          this.setMiniFull(false);
        }
      });
      void view.webContents.loadURL(url).catch(() => {});
    }
    // El reproductor solo se ve con el panel abierto: si está cerrado, la interfaz lo abre
    this.chrome?.webContents.send('xpm-browser:showPanel');
    this.layout();
    this.applyVisibility();
    this.pushState();
    return true;
  }

  /** Pantalla completa del reproductor del panel: ocupa toda la ventana de la app, que pasa a pantalla completa. */
  private setMiniFull(on: boolean): void {
    const mini = this.mini;
    const host = this.host;
    if (!host || host.isDestroyed() || (on && !mini) || this.miniFull === on) return;
    this.miniFull = on;
    if (on) {
      this.miniFullWasFullScreen = host.isFullScreen();
      // Volver a añadirla la deja por encima de todo lo demás
      host.contentView.addChildView(mini!.view);
      if (!this.miniFullWasFullScreen) host.setFullScreen(true);
    } else if (!this.miniFullWasFullScreen) {
      host.setFullScreen(false);
    }
    this.layout();
    this.applyVisibility();
    if (on) mini!.view.webContents.focus();
  }

  /** Saca el vídeo del panel y lo abre en una ventana normal, por donde iba. */
  private miniToWindow(): void {
    const mini = this.mini;
    if (!mini) return;
    const url = mini.view.webContents.getURL();
    const ps = mini.ps;
    this.closeMini();
    if (url) this.openYouTubeWindow(ps, url, 'window');
  }

  private closeMini(): void {
    const mini = this.mini;
    if (!mini) return;
    this.setMiniFull(false);
    this.mini = null;
    try { this.host?.contentView.removeChildView(mini.view); } catch {}
    try { mini.view.webContents.close(); } catch {}
    this.layout();
    this.pushState();
  }

  private openTab(ps: ProfileSession, url: string, activate = true): Tab | undefined {
    if (ps.tabs.length > 0 && this.openYouTubeWindow(ps, url)) return undefined;
    this.closePopup();
    const view = new WebContentsView({
      webPreferences: { session: ps.ses, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const tab: Tab = { id: this.nextTabId++, view, title: '', main: ps.tabs.length === 0 };
    ps.tabs.push(tab);
    this.host!.contentView.addChildView(view);
    this.wireTab(ps, tab);
    if (activate || tab.main) ps.activeTabId = tab.id;
    this.layout();
    this.applyVisibility();
    void view.webContents.loadURL(url).catch(() => {});
    this.pushState();
    return tab;
  }

  private destroyTab(ps: ProfileSession, tab: Tab): void {
    ps.tabs = ps.tabs.filter((t) => t.id !== tab.id);
    try { this.host?.contentView.removeChildView(tab.view); } catch {}
    try { tab.view.webContents.close(); } catch {}
  }

  private selectTab(ps: ProfileSession, tabId: number): void {
    if (!ps.tabs.some((t) => t.id === tabId)) return;
    this.closePopup();
    ps.activeTabId = tabId;
    this.applyVisibility();
    this.pushState();
    this.activeTab(ps)?.view.webContents.focus();
  }

  private closeTab(ps: ProfileSession, tabId: number): void {
    const tab = ps.tabs.find((t) => t.id === tabId);
    if (!tab || tab.main) return;
    const closedUrl = tab.view.webContents.getURL();
    if (/^https?:/.test(closedUrl)) ps.closedUrls.push(closedUrl);
    this.destroyTab(ps, tab);
    if (ps.activeTabId === tabId) ps.activeTabId = ps.tabs[0].id;
    this.applyVisibility();
    this.pushState();
  }

  private wireTab(ps: ProfileSession, tab: Tab): void {
    const contents = tab.view.webContents;
    const changed = () => this.scheduleState();

    contents.setWindowOpenHandler(({ url, features }) => {
      // YouTube va a donde diga el modo elegido (ventana, flotante o panel), lleve tamaño o no; en modo pestaña, a una pestaña
      if (this.openYouTubeWindow(ps, url)) return { action: 'deny' };
      if (isYouTubeUrl(url) && youtubeMode() === 'tab') {
        this.openTab(ps, url);
        return { action: 'deny' };
      }
      // Las ventanas emergentes de verdad (con tamaño: inicio de sesión con Google/Apple) se quedan como ventanas: necesitan
      // `opener`. Un enlace con solo `noopener,noreferrer` (los de X) no es una emergente: va directo a una pestaña, sin
      // crear una ventana que luego haya que cerrar
      if (features && /(^|[,\s])(width|height|popup)\b/i.test(features)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: { parent: this.host ?? undefined, autoHideMenuBar: true },
        };
      }
      if (/^https?:|^about:blank$/.test(url)) this.openTab(ps, url);
      else if (/^(mailto|tel):/.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });

    // Una ventana emergente que acaba en YouTube (p. ej. un enlace t.co de X) se cambia por la ventana de YouTube de la app
    contents.on('did-create-window', (popup) => {
      const reroute = (event: Electron.Event, target: string) => {
        if (!isYouTubeUrl(target)) return;
        // En modo pestaña, la emergente (p. ej. un enlace t.co de X) se cambia por una pestaña del perfil
        const handled = youtubeMode() === 'tab' ? !!this.openTab(ps, target) : this.openYouTubeWindow(ps, target);
        if (handled) {
          event.preventDefault();
          if (!popup.isDestroyed()) popup.close();
        }
      };
      popup.webContents.on('will-navigate', (event, target) => reroute(event, target));
      popup.webContents.on('will-redirect', (event, target) => reroute(event, target));
    });
    // Un enlace a YouTube (también a través de t.co) desde otra web se abre en su ventana, no en esta pestaña
    const toYouTube = (event: Electron.Event, target: string) => {
      if (!isYouTubeUrl(target) || isYouTubeUrl(contents.getURL()) || !this.openYouTubeWindow(ps, target)) return;
      event.preventDefault();
      // Si era una pestaña recién abierta solo para ese enlace (p. ej. un t.co), no se deja vacía
      if (!tab.main && contents.navigationHistory.length() <= 1) setImmediate(() => this.closeTab(ps, tab.id));
    };
    contents.on('will-navigate', (event, target) => toYouTube(event, target));
    contents.on('will-redirect', (event, target) => toYouTube(event, target));
    contents.on('page-title-updated', (_event, title) => {
      tab.title = title;
      changed();
    });
    contents.on('page-favicon-updated', (_event, favicons) => {
      tab.favicon = favicons[0];
      changed();
    });
    for (const event of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']) {
      contents.on(event as any, changed);
    }
    contents.on('before-input-event', (event, input) => {
      if (this.shortcut(ps, input)) event.preventDefault();
    });
    contents.on('context-menu', (_event, params) => this.pageMenu(ps, tab, params));
    contents.on('render-process-gone', () => {
      tab.title = 'Crashed';
      changed();
    });
  }

  /** Atajos del navegador (Ctrl en Windows, Cmd en macOS). Devuelve true si se ha consumido la tecla. */
  private shortcut(ps: ProfileSession, input: Electron.Input): boolean {
    if (input.type !== 'keyDown') return false;
    const tab = this.activeTab(ps);
    const key = input.key.toLowerCase();
    const reload = () => {
      if (input.shift) tab?.view.webContents.reloadIgnoringCache();
      else tab?.view.webContents.reload();
    };
    if (key === 'f5' && !input.alt) {
      reload();
      return true;
    }
    if (key === 'tab' && input.control && !input.alt && !input.meta) {
      const index = ps.tabs.findIndex((t) => t.id === tab?.id);
      const next = (index + (input.shift ? -1 : 1) + ps.tabs.length) % ps.tabs.length;
      this.selectTab(ps, ps.tabs[next].id);
      return true;
    }
    const mod = process.platform === 'darwin' ? input.meta : input.control;
    if (!mod || input.alt) return false;
    if (/^[1-9]$/.test(key)) {
      // Ctrl/Cmd + 1…9: cambia al perfil abierto que ocupa ese puesto en la barra de perfiles
      const id = [...this.sessions.keys()][Number(key) - 1];
      if (id) this.show(id);
      return true;
    }
    switch (key) {
      case 't':
        if (input.shift) {
          const url = ps.closedUrls.pop();
          if (url) this.openTab(ps, url);
          return true;
        }
        this.chrome?.webContents.focus();
        this.chrome?.webContents.send('xpm-browser:newTabDialog');
        return true;
      case 'w':
        if (tab) this.closeTab(ps, tab.id);
        return true;
      case 'r':
        reload();
        return true;
      case 'l':
        this.chrome?.webContents.focus();
        this.chrome?.webContents.send('xpm-browser:focusUrl');
        return true;
      case '[':
        tab?.view.webContents.navigationHistory.goBack();
        return true;
      case ']':
        tab?.view.webContents.navigationHistory.goForward();
        return true;
      default:
        return false;
    }
  }

  private pageMenu(ps: ProfileSession, tab: Tab, params: Electron.ContextMenuParams): void {
    const contents = tab.view.webContents;
    const t = this.text();
    const items: Electron.MenuItemConstructorOptions[] = [];
    if (params.linkURL) {
      items.push(
        {
          label: t.openLink,
          click: () => {
            this.openTab(ps, params.linkURL, false);
            this.toast(t.openedInNewTab);
          },
        },
        { label: t.openHere, click: () => void contents.loadURL(params.linkURL).catch(() => {}) },
        {
          label: t.copyLink,
          click: () => {
            clipboard.writeText(params.linkURL);
            this.toast(t.linkCopied);
          },
        },
        { type: 'separator' }
      );
    }
    if (params.mediaType === 'image' && params.srcURL) {
      items.push(
        { label: t.openImage, click: () => this.openTab(ps, params.srcURL) },
        { label: t.saveImage, click: () => contents.downloadURL(params.srcURL) },
        { type: 'separator' }
      );
    }
    if (params.isEditable) {
      items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' });
    } else if (params.selectionText) {
      items.push({ role: 'copy' });
    } else {
      items.push(
        { label: t.back, enabled: contents.navigationHistory.canGoBack(), click: () => contents.navigationHistory.goBack() },
        { label: t.forward, enabled: contents.navigationHistory.canGoForward(), click: () => contents.navigationHistory.goForward() },
        { label: t.reload, click: () => contents.reload() }
      );
    }
    items.push({ type: 'separator' }, { label: t.inspect, click: () => contents.inspectElement(params.x, params.y) });
    Menu.buildFromTemplate(items).popup({ window: this.host ?? undefined });
  }

  // ====== Capa dentro de la ventana del gestor ======

  private show(profileId: string): void {
    if (this.popup && this.popup.ps.id !== profileId) this.closePopup();
    this.currentId = profileId;
    if (!this.ensureHost()) return;
    const host = this.host!;
    if (host.isMinimized()) host.restore();
    host.show();
    host.focus();
    this.shown = true;
    this.chrome?.setVisible(true);
    this.layout();
    this.applyVisibility();
    this.pushState();
    const ps = this.sessions.get(profileId);
    const tab = ps && this.activeTab(ps);
    tab?.view.webContents.focus();
  }

  /** Devuelve la interfaz del gestor al primer plano (el navegador y sus perfiles siguen abiertos). */
  private hide(): void {
    this.setMiniFull(false);
    this.closeMenu();
    this.closePostHelper();
    this.closePopup();
    this.shown = false;
    this.chrome?.setVisible(false);
    this.applyVisibility();
    const host = this.host;
    if (host && !host.isDestroyed()) {
      if (host.isMinimized()) host.restore();
      host.show();
      host.focus();
      host.webContents.focus();
    }
  }

  /** Prepara la capa del navegador en la ventana del gestor. Null si el gestor no tiene ventana. */
  private ensureHost(): BrowserWindow | null {
    const main = this.getMainWindow();
    if (!main || main.isDestroyed()) return null;
    if (this.host === main && this.chrome) return main;

    // La ventana del gestor es otra (se ha recreado): lo que quedara de la anterior ya no existe
    if (this.host !== main) this.destroy();
    this.registerIpc();

    const chrome = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'chrome', 'chromePreload.js'),
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    chrome.setBackgroundColor('#0B1220');
    chrome.setVisible(false);
    main.contentView.addChildView(chrome);
    void chrome.webContents.loadFile(path.join(__dirname, 'chrome', 'index.html'));

    main.on('resize', () => this.layout());
    chrome.webContents.on('did-finish-load', () => this.pushState());
    chrome.webContents.on('before-input-event', (event, input) => {
      const ps = this.currentId ? this.sessions.get(this.currentId) : undefined;
      if (ps && this.shortcut(ps, input)) event.preventDefault();
    });

    this.host = main;
    this.chrome = chrome;
    this.ensureMenuView(main);
    this.layout();
    return main;
  }

  private layout(): void {
    const host = this.host;
    if (!host || host.isDestroyed()) return;
    const [width, height] = host.getContentSize();
    this.chrome?.setBounds({ x: 0, y: 0, width, height });
    this.postHelper?.setBounds({ x: 0, y: 0, width, height });
    const bounds = {
      x: 0,
      y: CHROME_HEIGHT,
      width: Math.max(0, width - this.panelWidth),
      height: Math.max(0, height - CHROME_HEIGHT),
    };
    for (const ps of this.sessions.values()) for (const tab of ps.tabs) tab.view.setBounds(bounds);
    if (this.mini && this.miniFull) {
      this.mini.view.setBounds({ x: 0, y: 0, width, height });
    } else if (this.mini) {
      const h = this.miniVideoHeight();
      this.mini.view.setBounds({ x: width - this.panelWidth + 1, y: Math.max(CHROME_HEIGHT, height - h), width: Math.max(0, this.panelWidth - 1), height: h });
    }
    this.layoutPopup();
  }

  private applyVisibility(): void {
    for (const ps of this.sessions.values()) {
      const active = this.activeTab(ps);
      for (const tab of ps.tabs) tab.view.setVisible(this.shown && ps.id === this.currentId && tab === active);
    }
    this.mini?.view.setVisible(this.shown && (this.panelWidth > 0 || this.miniFull));
  }

  // ====== Estado hacia la interfaz de la ventana ======

  /** Notificaciones pendientes de una pestaña, según el título que pone X. */
  private tabBadge(tab: Tab): number {
    const contents = tab.view.webContents;
    if (contents.isDestroyed()) return 0;
    return badgeFromTitle(tab.title || contents.getTitle());
  }

  private profileBadge(ps: ProfileSession): number {
    return ps.tabs.reduce((sum, tab) => sum + this.tabBadge(tab), 0);
  }

  /** Notificaciones que se enseñan de un perfil: las vivas si está abierto; si no, las guardadas mientras sean recientes. */
  private shownBadge(profile: BrowserProfile): number {
    const live = this.sessions.get(profile.id);
    if (live) return this.profileBadge(live);
    const fresh = profile.notificationsAt !== undefined && Date.now() - profile.notificationsAt < NOTIFICATIONS_STALE_MS;
    return fresh ? profile.notificationCount ?? 0 : 0;
  }

  /** El icono de la app (Dock en macOS, barra de tareas en Windows) enseña el total de todos los perfiles. */
  private updateAppBadge(profiles: BrowserProfile[]): void {
    const total = profiles.reduce((sum, profile) => sum + this.shownBadge(profile), 0);
    if (total === this.appBadge) return;
    this.appBadge = total;
    try { app.setBadgeCount(total); } catch {}
    if (process.platform === 'win32') void this.setWindowsOverlay(total);
  }

  /**
   * Guarda en cada perfil abierto sus notificaciones (se sincronizan con los demás dispositivos y se ven en sus tarjetas).
   * Solo cuenta si hay una pestaña de X ya cargada: antes se podría guardar un 0 que no es real.
   */
  private reportNotifications(): void {
    const now = Date.now();
    let wrote = false;
    for (const ps of this.sessions.values()) {
      const settled = ps.tabs.some((tab) => {
        const contents = tab.view.webContents;
        return !contents.isDestroyed() && isX(contents.getURL()) && !contents.isLoading() && !!(tab.title || contents.getTitle());
      });
      if (!settled) continue;
      const count = this.profileBadge(ps);
      const last = this.reported.get(ps.id);
      if (last && last.count === count && now - last.at < NOTIFICATIONS_RENEW_MS) continue;
      this.reported.set(ps.id, { count, at: now });
      if (data.profiles.setNotifications(ps.id, count, now)) wrote = true;
    }
    if (wrote) this.pushState();
  }

  /** Windows no tiene número en el icono: se dibuja un círculo rojo y se pone como superposición. */
  private async setWindowsOverlay(total: number): Promise<void> {
    const host = this.host;
    if (!host || host.isDestroyed()) return;
    if (total === 0) {
      host.setOverlayIcon(null, '');
      return;
    }
    const label = total > 99 ? '99+' : String(total);
    try {
      const dataUrl: string = await this.chrome!.webContents.executeJavaScript(`(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 32;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(16, 16, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold ' + (${JSON.stringify(label)}.length > 2 ? 15 : ${JSON.stringify(label)}.length > 1 ? 19 : 23) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(${JSON.stringify(label)}, 16, 17);
        return canvas.toDataURL('image/png');
      })()`);
      host.setOverlayIcon(nativeImage.createFromDataURL(dataUrl), `${total}`);
    } catch {}
  }

  private scheduleState(): void {
    clearTimeout(this.stateTimer);
    this.stateTimer = setTimeout(() => this.pushState(), 60);
  }

  private pushState(): void {
    const profiles = data.profiles.getAll();
    this.updateAppBadge(profiles);
    clearTimeout(this.notificationsTimer);
    this.notificationsTimer = setTimeout(() => this.reportNotifications(), NOTIFICATIONS_SETTLE_MS);
    const chrome = this.chrome;
    if (!chrome || chrome.webContents.isDestroyed() || chrome.webContents.isLoading()) return;

    const byId = new Map(profiles.map((p) => [p.id, p]));
    const current = this.currentId ? this.sessions.get(this.currentId) : undefined;
    const active = current && this.activeTab(current);
    const contents: WebContents | undefined = active?.view.webContents;
    const url = contents?.getURL() ?? '';
    const theme = this.theme();
    chrome.setBackgroundColor(THEME_BACKGROUND[theme]);

    // Enlaces externos del gestor (Ajustes > barra lateral): solo los marcados como visibles, y ninguno si la sección está oculta
    const prefs = data.settings.get().platformPreferences;
    const links = prefs?.showExternalLinks === false
      ? []
      : (prefs?.sidebarLinks ?? []).filter((l) => l.visible).map(({ id, label, url }) => ({ id, label, url }));

    chrome.webContents.send('xpm-browser:state', {
      theme,
      links,
      language: this.language(),
      currentProfileId: this.currentId,
      mini: !!this.mini,
      open: [...this.sessions.keys()].map((id) => ({
        id,
        name: byId.get(id)?.name ?? id,
        color: byId.get(id)?.color,
        badge: this.profileBadge(this.sessions.get(id)!),
      })),
      tabs: (current?.tabs ?? []).map((tab) => ({
        id: tab.id,
        title: tab.title || tab.view.webContents.getTitle() || tab.view.webContents.getURL() || 'New tab',
        favicon: tab.favicon,
        active: tab === active,
        main: !!tab.main,
      })),
      url: url === 'about:blank' ? '' : url,
      loading: contents?.isLoading() ?? false,
      canGoBack: contents?.navigationHistory.canGoBack() ?? false,
      canGoForward: contents?.navigationHistory.canGoForward() ?? false,
      showPostHelper: data.settings.get().platformPreferences?.showPostHelper !== false,
      directory: {
        folders: data.folders.getAll().map((f) => ({ id: f.id, name: f.name, color: f.color, label: f.label ?? 'active' })),
        profiles: profiles.map((p) => ({
          id: p.id,
          label: p.label ?? 'active',
          name: p.name,
          color: p.color,
          account: p.xAccount,
          starred: !!p.starred,
          folderId: p.folderId,
          active: this.sessions.has(p.id),
          badge: this.shownBadge(p),
        })),
      },
    });
  }

  // ====== IPC desde la interfaz de la ventana ======

  private registerIpc(): void {
    if (this.ipcReady) return;
    this.ipcReady = true;

    ipcMain.on('xpm-menu', (event, action: string, payload?: string) => {
      const menu = this.menu;
      if (!menu || event.sender !== menu.view.webContents) return;
      if (action === 'size') {
        const height = Math.round(Number(payload) || 0);
        if (height > 0) menu.view.setBounds({ ...menu.view.getBounds(), height });
        return;
      }
      const entry = action === 'select' ? menu.entries.flatMap((e) => [e, ...(e.children ?? [])]).find((e) => e.id === payload) : undefined;
      this.closeMenu();
      entry?.run?.();
    });

    ipcMain.on('xpm-modal:close', (event) => {
      if (this.postHelper && event.sender === this.postHelper.webContents) this.closePostHelper();
    });

    ipcMain.on('xpm-info', (event, action: string, payload?: unknown) => {
      const info = this.info;
      if (!info || event.sender !== info.webContents) return;
      if (action === 'size') {
        const height = Math.round(Number(payload) || 0);
        if (height > 0) info.setBounds({ ...info.getBounds(), height: Math.min(height, 480) });
      } else if (action === 'open') {
        if (typeof payload === 'string' && /^https?:\/\//i.test(payload)) void shell.openExternal(payload);
        this.closeInfo();
      } else if (action === 'close') {
        this.closeInfo();
      }
    });

    ipcMain.on('xpm-popup', (event, action: string, payload?: unknown) => {
      const popup = this.popup;
      if (!popup || event.sender !== popup.overlay.webContents) return;
      if (action === 'close') this.closePopup();
      else if (action === 'update') void this.updateExtension();
      else if (action === 'tab' && (payload === 'cpt' || payload === 'ublock' || payload === 'youtube')) this.setPopupTab(payload);
    });

    ipcMain.on('xpm-youtube-window', (event, action: string) => {
      const ps = this.youtubeWindows.get(event.sender.id);
      if (!ps || action !== 'toPanel') return;
      const url = event.sender.getURL();
      // Si no se puede abrir en el panel (sin ventana del gestor), la ventana se queda como está
      if (!this.openYouTubeMini(ps, url)) return;
      BrowserWindow.fromWebContents(event.sender)?.close();
    });

    ipcMain.handle('xpm-youtube', (event, action: string, payload?: unknown) => {
      const popup = this.popup;
      if (!popup || event.sender !== popup.youtube.webContents) return null;
      if (action === 'height') {
        popup.youtubeHeight = Math.max(48, Math.min(320, Math.round(Number(payload)) || YOUTUBE_APP_HEIGHT));
        this.layoutPopup();
      } else if (action === 'setCollapsed') setYoutubeCollapsed(!!payload);
      else if (action === 'setMode' && (payload === 'window' || payload === 'pip' || payload === 'panel' || payload === 'tab')) setYoutubeMode(payload);
      return this.youtubePanelState();
    });

    ipcMain.handle('xpm-adblock', async (event, action: string, payload?: unknown) => {
      const popup = this.popup;
      if (!popup || event.sender !== popup.adblock.webContents) return null;
      const t = this.text();
      if (action === 'set') setAdblockEnabled(!!payload);
      return {
        ...adblockStatus(),
        theme: this.theme(),
        labels: {
          enabled: t.adblockEnabled,
          hint: t.adblockHint,
          notReady: t.adblockNotReady,
          lists: t.adblockLists,
          updatedPrefix: t.adblockUpdatedPrefix,
          neverUpdated: t.adblockNever,
        },
      };
    });

    ipcMain.on('xpm-browser', (event, action: string, payload?: any) => {
      if (!this.chrome || event.sender !== this.chrome.webContents) return;
      const ps = this.currentId ? this.sessions.get(this.currentId) : undefined;
      const tab = ps && this.activeTab(ps);
      const contents = tab?.view.webContents;

      switch (action) {
        case 'manager':
          this.hide();
          break;
        case 'switchProfile':
          if (this.sessions.has(payload)) this.show(payload);
          break;
        case 'closeProfile':
          this.close(payload);
          break;
        case 'launchProfile':
          void this.launch(payload)
            .then(() => this.sessions.has(payload) && this.show(payload))
            .catch((error) => console.error('[Embedded] launch failed:', error));
          break;
        case 'selectTab':
          if (ps) this.selectTab(ps, payload);
          break;
        case 'closeTab':
          if (ps) this.closeTab(ps, payload);
          break;
        case 'openLink':
          // Los enlaces del gestor se abren en una pestaña nueva del perfil que se está viendo
          if (ps && typeof payload === 'string' && /^https?:\/\//i.test(payload)) this.openTab(ps, payload);
          break;
        case 'newTab':
          if (ps) this.openTab(ps, HOME_URL);
          break;
        case 'moveTab': {
          const from = ps ? ps.tabs.findIndex((t) => t.id === payload?.id) : -1;
          if (ps && from > 0) {
            // La principal es siempre la primera: las demás se colocan a partir de la posición 1
            const to = Math.max(1, Math.min(ps.tabs.length - 1, Number(payload.index) || 0));
            const [moved] = ps.tabs.splice(from, 1);
            ps.tabs.splice(to, 0, moved);
            this.pushState();
          }
          break;
        }
        case 'moveProfile': {
          const entries = [...this.sessions.entries()];
          const from = entries.findIndex(([id]) => id === payload?.id);
          if (from >= 0) {
            const [moved] = entries.splice(from, 1);
            entries.splice(Math.max(0, Math.min(entries.length, Number(payload.index) || 0)), 0, moved);
            this.sessions = new Map(entries);
            this.pushState();
          }
          break;
        }
        case 'newTabUrl': {
          const url = urlFromInput(String(payload ?? ''));
          if (ps && url) this.openTab(ps, url);
          break;
        }
        case 'miniClose':
          this.closeMini();
          break;
        case 'miniWindow':
          this.miniToWindow();
          break;
        case 'miniFull':
          this.setMiniFull(!this.miniFull);
          break;
        case 'closeAll':
          for (const id of [...this.sessions.keys()]) this.close(id);
          break;
        case 'navigate': {
          const url = urlFromInput(String(payload ?? ''));
          if (url && ps && this.openYouTubeWindow(ps, url)) break;
          if (url && contents) {
            void contents.loadURL(url).catch(() => {});
            contents.focus();
          }
          break;
        }
        case 'back':
          contents?.navigationHistory.goBack();
          break;
        case 'forward':
          contents?.navigationHistory.goForward();
          break;
        case 'reload':
          if (contents?.isLoading()) contents.stop();
          else contents?.reload();
          break;
        case 'panelWidth':
          this.panelWidth = Math.max(0, Math.min(Math.round((this.host?.getContentSize()[0] ?? 0) * 0.7), Number(payload) || 0));
          this.layout();
          this.applyVisibility();
          break;
        case 'postHelper':
          if (this.postHelper) this.closePostHelper();
          else this.openPostHelper();
          break;
        case 'profileMenu':
          if (payload && typeof payload.id === 'string') this.showProfileMenu(payload.id, Number(payload.x) || 0, Number(payload.y) || 0);
          break;
        case 'menu':
          // Pulsar el botón con el menú abierto lo cierra (el menú ya se cerró solo al perder el foco)
          if (this.menu || Date.now() - this.menuClosedAt < 300) this.closeMenu();
          else if (ps) this.showMenu(ps);
          break;
      }
    });
  }

  private showMenu(ps: ProfileSession): void {
    const t = this.text();
    const profile = data.profiles.get(ps.id);
    const entries: MenuEntry[] = [
      { id: 'login', label: t.autoLogin, icon: 'login', run: () => void this.runAction(() => this.actions?.autoLogin(ps.id)) },
    ];
    if (profile?.pinPasswordId) {
      entries.push({ id: 'chat', label: t.chatPin, icon: 'chat', run: () => void this.runAction(() => this.actions?.chatPin(ps.id)) });
    }
    entries.push({ id: 'extension', label: t.extensions, icon: 'tune', run: () => this.openOptionsPanel(ps) });
    this.openMenu(entries);
  }

  /** Menú contextual de un perfil de la lista lateral: etiqueta, directorio e info del personaje (como en el gestor). */
  private showProfileMenu(profileId: string, x: number, y: number): void {
    const t = this.text();
    const profile = data.profiles.get(profileId);
    if (!profile) return;
    const current = profile.label ?? 'active';
    const entries: MenuEntry[] = [
      {
        id: 'label',
        label: t.labelMenu,
        icon: 'tag',
        children: ([['active', ':)', t.labelActive], ['inactive', ':(', t.labelInactive]] as const).map(([id, face, label]) => ({
          id: `label:${id}`,
          label,
          face,
          current: current === id,
          run: () => {
            if (current === id) return;
            data.profiles.update(profileId, { label: id });
            this.pushState();
            this.notifyManager();
          },
        })),
      },
    ];
    const info = profile.fcInfo;
    if ((info?.ig?.length ?? 0) > 0 || (info?.x?.length ?? 0) > 0 || (info?.tiktok?.length ?? 0) > 0 || (info?.sc?.length ?? 0) > 0) {
      entries.push({ id: 'info', label: t.characterInfo, icon: 'bookmarks', run: () => this.openCharacterInfo(profileId) });
    }
    if (profile.directoryPath) {
      entries.push({ id: 'directory', label: t.openDirectory, icon: 'folder', run: () => void shell.openPath(profile.directoryPath!) });
    }
    const folders = data.folders.getAll();
    if (folders.length > 0) {
      entries.push({
        id: 'move',
        label: t.moveTo,
        section: true,
        children: folders.map((folder) => ({
          id: `move:${folder.id}`,
          label: folder.name,
          icon: 'folderPlain' as const,
          current: profile.folderId === folder.id,
          run: () => {
            if (profile.folderId === folder.id) return;
            data.profiles.update(profileId, { folderId: folder.id });
            this.pushState();
            this.notifyManager();
          },
        })),
      });
    }
    this.openMenu(entries, { x, y });
  }

  /** Avisa a la interfaz del gestor de que los datos han cambiado (p. ej. la etiqueta de un perfil). */
  private notifyManager(): void {
    const main = this.getMainWindow();
    if (main && !main.isDestroyed()) main.webContents.send('xpm:data-changed');
  }

  /** Menú desplegable con el estilo de la app (los menús nativos del sistema no siguen el tema). */
  private openMenu(entries: MenuEntry[], anchor?: { x: number; y: number }): void {
    const host = this.host;
    if (!host) return;
    this.closeMenu();

    const view = this.ensureMenuView(host);
    view.setBackgroundColor(THEME_BACKGROUND[this.theme()]);
    const [width] = host.getContentSize();
    const height = entries.length * MENU_ROW + MENU_PADDING;
    const [, windowHeight] = host.getContentSize();
    view.setBounds({
      x: anchor ? Math.max(0, Math.min(anchor.x, width - MENU_WIDTH - 8)) : Math.max(0, width - MENU_WIDTH - 8),
      y: anchor ? Math.max(0, Math.min(anchor.y, windowHeight - height - 8)) : TOP_BAR_HEIGHT - 4,
      width: MENU_WIDTH,
      height,
    });
    // Volver a añadirla la sube al primer plano
    host.contentView.addChildView(view);
    view.setVisible(true);
    this.menu = { view, entries };

    const send = () => view.webContents.send('xpm-menu:state', {
      theme: this.theme(),
      items: entries.map(({ id, label, icon, face, current, children, section }) => ({
        id,
        label,
        icon,
        face,
        current,
        section,
        children: children?.map((c) => ({ id: c.id, label: c.label, icon: c.icon, face: c.face, current: c.current })),
      })),
    });
    // Si la vista aún se está cargando (primer uso justo al arrancar), se espera a que termine
    if (view.webContents.isLoading()) view.webContents.once('did-finish-load', send);
    else send();
    view.webContents.focus();
  }

  /** La vista del menú se crea y carga una sola vez (oculta): crearla en cada apertura tardaba en Windows. */
  private ensureMenuView(host: BrowserWindow): WebContentsView {
    if (this.menuView && !this.menuView.webContents.isDestroyed()) return this.menuView;
    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'chrome', 'menuPreload.js'),
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    view.setBorderRadius(12);
    view.setVisible(false);
    host.contentView.addChildView(view);
    void view.webContents.loadFile(path.join(__dirname, 'chrome', 'menu.html'));
    this.menuView = view;
    return view;
  }

  /** Datos del personaje de un perfil (Instagram, X, TikTok y otros enlaces), como el modal "Character info" del gestor. */
  private openCharacterInfo(profileId: string): void {
    const host = this.host;
    const profile = data.profiles.get(profileId);
    if (!host || !profile) return;
    this.closeInfo();
    const t = this.text();

    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'chrome', 'infoPreload.js'),
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    view.setBackgroundColor(THEME_BACKGROUND[this.theme()]);
    view.setBorderRadius(12);
    const [width, height] = host.getContentSize();
    const w = Math.min(420, width - 24);
    view.setBounds({ x: Math.round((width - w) / 2), y: Math.round(height / 4), width: w, height: 160 });
    host.contentView.addChildView(view);
    this.info = view;

    view.webContents.on('did-finish-load', () => {
      view.webContents.send('xpm-info:state', {
        theme: this.theme(),
        title: `${profile.name.toUpperCase()} · ${t.characterInfo}`,
        info: profile.fcInfo,
        others: t.infoOthers,
      });
      view.webContents.focus();
    });
    void view.webContents.loadFile(path.join(__dirname, 'chrome', 'info.html'));
  }

  /** Post Helper como modal: la propia interfaz del gestor (`?view=post-helper`) en una vista que cubre la ventana. */
  private openPostHelper(): void {
    const host = this.host;
    if (!host) return;
    this.closeMenu();
    this.closeInfo();

    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload.js'),
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    view.setBackgroundColor('#00000000');
    const [width, height] = host.getContentSize();
    view.setBounds({ x: 0, y: 0, width, height });
    host.contentView.addChildView(view);
    this.postHelper = view;

    view.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    if (app.isPackaged) {
      void view.webContents.loadFile(path.join(__dirname, '..', '..', 'renderer', 'index.html'), { query: { view: 'post-helper' } });
    } else {
      void view.webContents.loadURL('http://localhost:3000/?view=post-helper');
    }
    view.webContents.once('did-finish-load', () => view.webContents.focus());
  }

  private closePostHelper(): void {
    const view = this.postHelper;
    if (!view) return;
    this.postHelper = null;
    try { this.host?.contentView.removeChildView(view); } catch {}
    try { view.webContents.close(); } catch {}
    this.chrome?.webContents.focus();
  }

  private closeInfo(): void {
    const info = this.info;
    if (!info) return;
    this.info = null;
    try { this.host?.contentView.removeChildView(info); } catch {}
    try { info.webContents.close(); } catch {}
  }

  private closeMenu(): void {
    const menu = this.menu;
    if (!menu) return;
    this.menu = null;
    this.menuClosedAt = Date.now();
    try { menu.view.setVisible(false); } catch {}
  }

  private destroyMenuView(): void {
    const view = this.menuView;
    if (!view) return;
    this.menuView = null;
    try { this.host?.contentView.removeChildView(view); } catch {}
    try { view.webContents.close(); } catch {}
  }

  /** Ejecuta una acción del menú y enseña el motivo si falla (como el aviso de Android). */
  private async runAction(action: () => Promise<unknown> | undefined): Promise<void> {
    try {
      await action();
    } catch (error: any) {
      const message = String(error?.message ?? error);
      const missing = /No X account configured|No password linked/.test(message);
      this.toast(missing ? this.text().noCredentials : message);
    }
  }

  // ====== Panel flotante de los ajustes de la extensión ======

  private popupTitle(ps: ProfileSession): string {
    return ps.extension?.version ? `v${ps.extension.version}${ps.extension.fork ? ' (fork)' : ''}` : '';
  }

  private openOptionsPanel(ps: ProfileSession): void {
    const url = ps.extension?.optionsUrl;
    const host = this.host;
    if (!host) return;
    this.closePopup();

    const overlay = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'chrome', 'popupPreload.js'),
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    overlay.setBackgroundColor(THEME_BACKGROUND[this.theme()]);
    const content = new WebContentsView({
      webPreferences: { session: ps.ses, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const adblock = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'chrome', 'adblockPreload.js'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    adblock.setBackgroundColor(THEME_BACKGROUND[this.theme()]);
    const youtube = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'chrome', 'youtubePreload.js'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    youtube.setBackgroundColor(THEME_BACKGROUND[this.theme()]);
    const cpfy = new WebContentsView({
      webPreferences: { session: ps.ses, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    host.contentView.addChildView(overlay);
    host.contentView.addChildView(content);
    host.contentView.addChildView(adblock);
    host.contentView.addChildView(youtube);
    host.contentView.addChildView(cpfy);

    const popup: Popup = { ps, overlay, content, adblock, youtube, cpfy, youtubeHeight: YOUTUBE_APP_HEIGHT, tab: url ? 'cpt' : 'ublock', title: this.popupTitle(ps), updating: false };
    this.popup = popup;

    for (const view of [overlay, content, adblock, youtube, cpfy]) {
      view.webContents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape') {
          event.preventDefault();
          this.closePopup();
        }
      });
    }
    // Un enlace de la página de ajustes se abre como pestaña, no dentro del panel
    for (const page of [content, cpfy]) {
      page.webContents.setWindowOpenHandler(({ url: target }) => {
        if (/^https?:/.test(target)) this.openTab(ps, target);
        return { action: 'deny' };
      });
    }
    overlay.webContents.on('did-finish-load', () => this.pushPopupState());
    void overlay.webContents.loadFile(path.join(__dirname, 'chrome', 'popup.html'));
    if (url) void content.webContents.loadURL(url).catch(() => {});
    void adblock.webContents.loadFile(path.join(__dirname, 'chrome', 'adblock.html'));
    void youtube.webContents.loadFile(path.join(__dirname, 'chrome', 'youtube.html'));
    if (ps.youtubeExtension?.optionsUrl) void cpfy.webContents.loadURL(ps.youtubeExtension.optionsUrl).catch(() => {});
    this.layoutPopup();
    this.popupView(popup).webContents.focus();
  }

  private youtubePanelState() {
    const t = this.text();
    return {
      ...youtubeStatus(),
      theme: this.theme(),
      labels: {
        modeTitle: t.youtubeMode,
        collapse: t.youtubeCollapse,
        modeWindow: t.youtubeModeWindow,
        modePip: t.youtubeModePip,
        modePanel: t.youtubeModePanel,
        modeTab: t.youtubeModeTab,
        modeHint: { window: t.youtubeModeWindowHint, pip: t.youtubeModePipHint, panel: t.youtubeModePanelHint, tab: t.youtubeModeTabHint },
      },
    };
  }

  /** La página que se está viendo en el panel, según la pestaña. */
  private popupView(popup: Popup): WebContentsView {
    return popup.tab === 'cpt' ? popup.content : popup.tab === 'ublock' ? popup.adblock : popup.cpfy;
  }

  private setPopupTab(tab: 'cpt' | 'ublock' | 'youtube'): void {
    const popup = this.popup;
    if (!popup || popup.tab === tab) return;
    popup.tab = tab;
    this.layoutPopup();
    this.popupView(popup).webContents.focus();
  }

  private closePopup(): void {
    const popup = this.popup;
    if (!popup) return;
    this.popup = null;
    for (const view of [popup.overlay, popup.content, popup.adblock, popup.youtube, popup.cpfy]) {
      try { this.host?.contentView.removeChildView(view); } catch {}
      try { view.webContents.close(); } catch {}
    }
    const ps = this.currentId ? this.sessions.get(this.currentId) : undefined;
    (ps && this.activeTab(ps))?.view.webContents.focus();
  }

  /** Rectángulo del panel dentro de la zona del navegador: arriba a la derecha, sin salirse en ventanas pequeñas. */
  private popupGeometry() {
    const [width, height] = this.host!.getContentSize();
    const area = { x: 0, y: CHROME_HEIGHT, width: Math.max(0, width - this.panelWidth), height: Math.max(0, height - CHROME_HEIGHT) };
    const panelWidth = Math.max(0, Math.min(POPUP_WIDTH, area.width - 2 * POPUP_MARGIN));
    const panelHeight = Math.max(POPUP_HEADER, Math.min(POPUP_HEIGHT, area.height - 2 * POPUP_MARGIN));
    const panel = { x: area.width - panelWidth - POPUP_MARGIN, y: POPUP_MARGIN, width: panelWidth, height: panelHeight };
    return { area, panel };
  }

  private layoutPopup(): void {
    const popup = this.popup;
    if (!popup || !this.host || this.host.isDestroyed()) return;
    const { area, panel } = this.popupGeometry();
    const x = area.x + panel.x;
    const y = area.y + panel.y;
    popup.overlay.setBounds({ x, y, width: panel.width, height: POPUP_HEADER });
    const body = { x, y: y + POPUP_HEADER, width: panel.width, height: Math.max(0, panel.height - POPUP_HEADER) };
    popup.content.setBounds(body);
    popup.adblock.setBounds(body);
    // Pestaña YouTube: los ajustes propios arriba y, debajo, los de Control Panel for YouTube
    const appHeight = Math.min(popup.youtubeHeight, body.height);
    popup.youtube.setBounds({ ...body, height: appHeight });
    popup.cpfy.setBounds({ ...body, y: body.y + appHeight, height: Math.max(0, body.height - appHeight) });
    popup.content.setVisible(popup.tab === 'cpt');
    popup.adblock.setVisible(popup.tab === 'ublock');
    popup.youtube.setVisible(popup.tab === 'youtube');
    popup.cpfy.setVisible(popup.tab === 'youtube');
    this.pushPopupState();
  }

  private pushPopupState(): void {
    const popup = this.popup;
    if (!popup || !this.host || popup.overlay.webContents.isDestroyed()) return;
    const t = this.text();
    popup.overlay.webContents.send('xpm-popup:state', {
      theme: this.theme(),
      title: popup.tab === 'cpt' ? popup.title : popup.tab === 'ublock' ? '' : popup.ps.youtubeExtension?.version ? `v${popup.ps.youtubeExtension.version}` : '',
      tab: popup.tab,
      showUpdate: true,
      updating: popup.updating,
      labels: { update: t.update, searching: t.searching, close: t.close, tabCpt: t.tabControlPanel, tabUblock: t.tabUblock, tabYoutube: t.tabYoutube },
    });
  }

  /** Busca una versión nueva de la extensión desde el propio panel de sus ajustes. */
  private async updateExtension(): Promise<void> {
    const popup = this.popup;
    if (!popup || popup.updating) return;
    const t = this.text();
    popup.updating = true;
    this.pushPopupState();

    // En la pestaña uBlock, actualizar es volver a descargar las listas de filtros
    if (popup.tab === 'ublock') {
      this.toast((await updateAdblockLists()) ? t.adblockUpdated : t.adblockUpdateFailed);
      if (this.popup === popup) {
        popup.updating = false;
        this.pushPopupState();
      }
      return;
    }

    // En la pestaña YouTube, actualizar es buscar una versión nueva de Control Panel for YouTube
    if (popup.tab === 'youtube') {
      const beforeYoutube = popup.ps.youtubeExtension?.version;
      const result = await updateControlPanelForYoutube(popup.ps.ses, popup.ps.youtubeExtension);
      popup.ps.youtubeExtension = result.extension;
      this.toast(result.version === null ? t.updateFailed : result.version !== beforeYoutube ? t.updated(result.version) : t.upToDate(result.version));
      if (this.popup !== popup) return;
      popup.updating = false;
      if (result.version && result.version !== beforeYoutube && result.extension?.optionsUrl) {
        void popup.cpfy.webContents.loadURL(result.extension.optionsUrl).catch(() => {});
      }
      this.pushPopupState();
      return;
    }

    const before = popup.ps.extension?.version;
    const { extension, version } = await updateControlPanelExtension(popup.ps.ses, popup.ps.extension, this.twitterSource());
    popup.ps.extension = extension;
    this.toast(version === null ? t.updateFailed : version !== before ? t.updated(version) : t.upToDate(version));

    if (this.popup !== popup) return;
    popup.updating = false;
    if (version && version !== before && extension?.optionsUrl) {
      popup.title = this.popupTitle(popup.ps);
      void popup.content.webContents.loadURL(extension.optionsUrl).catch(() => {});
    }
    this.pushPopupState();
  }
}

export const embeddedBrowser = new EmbeddedBrowser();

app.on('before-quit', () => embeddedBrowser.destroy());
