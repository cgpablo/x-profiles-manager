/**
 * Navegador integrado de desktop: la versión de escritorio del navegador GeckoView de Android.
 *
 * Vive dentro de la ventana del gestor, como una pantalla más que se muestra encima de la interfaz y se oculta con
 * "‹ Manager" (no abre ventanas nuevas). Tiene una barra de perfiles abiertos, pestañas por perfil y un panel lateral
 * con la lista de perfiles. Cada pestaña es un `WebContentsView` (Chromium) y cada perfil tiene su propia sesión
 * persistente (cookies y almacenamiento aislados), con Control Panel for Twitter cargado.
 */

import { app, BrowserWindow, clipboard, ipcMain, Menu, nativeImage, nativeTheme, session, shell, WebContents, WebContentsView } from 'electron';
import type { Session } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { NOTIFICATIONS_RENEW_MS } from '@xpm/core';
import type { BrowserProfile } from '@xpm/core';
import type { CdpTarget } from '../threadComposer';
import { data } from '../storageServices';
import { clearExtensionsCache, loadControlPanelExtension, LoadedExtension, updateControlPanelExtension } from './extensions';
import { debuggerTarget } from './cdpFlows';

/** Alto de la barra superior, la de pestañas y la de navegación (deben coincidir con `chrome/chrome.css`). */
const TOP_BAR_HEIGHT = 40;
const TABS_BAR_HEIGHT = 36;
const NAV_BAR_HEIGHT = 52;
const CHROME_HEIGHT = TOP_BAR_HEIGHT + TABS_BAR_HEIGHT + NAV_BAR_HEIGHT;
/** Panel flotante de los ajustes de la extensión (mismas medidas que en Android). */
const POPUP_WIDTH = 440;
const POPUP_HEIGHT = 640;
const POPUP_MARGIN = 12;
const POPUP_HEADER = 48;

type Language = 'en' | 'es';
type Theme = 'light' | 'dark' | 'dim';
const THEME_BACKGROUND: Record<Theme, string> = { dim: '#15202b', dark: '#000000', light: '#f3f4f6' };

const TEXT = {
  en: {
    autoLogin: 'Auto login',
    chatPin: 'Chat / PIN',
    extensionSettings: 'Extension settings',
    extensionSettingsVersion: (v: string) => `Extension settings · v${v}`,
    update: 'Update',
    searching: 'Searching…',
    close: 'Close',
    updateFailed: 'Could not check for updates',
    updated: (v: string) => `Extension updated to version ${v}`,
    upToDate: (v: string) => `You already have the latest version (${v})`,
    noCredentials: 'This profile has no linked username and password',
    openLink: 'Open link in new tab',
    copyLink: 'Copy link address',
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
    extensionSettings: 'Ajustes de la extensión',
    extensionSettingsVersion: (v: string) => `Ajustes de la extensión · v${v}`,
    update: 'Actualizar',
    searching: 'Buscando…',
    close: 'Cerrar',
    updateFailed: 'No se pudo comprobar la actualización',
    updated: (v: string) => `Extensión actualizada a la versión ${v}`,
    upToDate: (v: string) => `Ya tienes la última versión (${v})`,
    noCredentials: 'Este perfil no tiene usuario y contraseña vinculados',
    openLink: 'Abrir enlace en una pestaña nueva',
    copyLink: 'Copiar dirección del enlace',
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
  icon: 'login' | 'chat' | 'tune';
  run: () => void;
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
}

/** Panel flotante con la página de ajustes de la extensión: una cabecera (título, Actualizar, Cerrar) y, debajo, la página. */
interface Popup {
  ps: ProfileSession;
  overlay: WebContentsView;
  content: WebContentsView;
  title: string;
  updating: boolean;
}

interface ProfileSession {
  id: string;
  ses: Session;
  tabs: Tab[];
  activeTabId: number;
  extension: LoadedExtension | null;
  startTime: number;
}

/** Dirección que escribe el usuario -> URL: con esquema tal cual, con pinta de dominio se completa y si no se busca en X. */
export function urlFromInput(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(text) || text.startsWith('about:')) return text;
  if (!/\s/.test(text) && text.includes('.')) return `https://${text}`;
  return `https://x.com/search?q=${encodeURIComponent(text)}`;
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
  private menu: { view: WebContentsView; entries: MenuEntry[] } | null = null;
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
    this.closeMenu();
    this.closePopup();
    for (const id of [...this.sessions.keys()]) this.close(id);
    try { this.chrome?.webContents.close(); } catch {}
    this.chrome = null;
    this.host = null;
    this.shown = false;
  }

  // ====== Sesiones y pestañas ======

  private partition = (profileId: string) => `persist:${PARTITION_PREFIX}${profileId}`;

  private async createSession(profileId: string): Promise<ProfileSession> {
    const ses = session.fromPartition(this.partition(profileId));
    ses.setUserAgent(cleanUserAgent(ses));
    ses.setPreloads([path.join(__dirname, 'chrome', 'pagePreload.js')]);
    const ps: ProfileSession = {
      id: profileId,
      ses,
      tabs: [],
      activeTabId: 0,
      extension: await loadControlPanelExtension(ses),
      startTime: Date.now(),
    };
    this.sessions.set(profileId, ps);
    return ps;
  }

  private activeTab(ps: ProfileSession): Tab | undefined {
    return ps.tabs.find((t) => t.id === ps.activeTabId) ?? ps.tabs[0];
  }

  private openTab(ps: ProfileSession, url: string): Tab {
    this.closePopup();
    const view = new WebContentsView({
      webPreferences: { session: ps.ses, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const tab: Tab = { id: this.nextTabId++, view, title: '' };
    ps.tabs.push(tab);
    this.host!.contentView.addChildView(view);
    this.wireTab(ps, tab);
    ps.activeTabId = tab.id;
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

  private closeTab(ps: ProfileSession, tabId: number): void {
    const tab = ps.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (ps.tabs.length === 1) {
      void tab.view.webContents.loadURL(HOME_URL).catch(() => {});
      return;
    }
    const index = ps.tabs.indexOf(tab);
    this.destroyTab(ps, tab);
    if (ps.activeTabId === tabId) ps.activeTabId = ps.tabs[Math.min(index, ps.tabs.length - 1)].id;
    this.applyVisibility();
    this.pushState();
  }

  private wireTab(ps: ProfileSession, tab: Tab): void {
    const contents = tab.view.webContents;
    const changed = () => this.scheduleState();

    contents.setWindowOpenHandler(({ url, features }) => {
      // Las ventanas emergentes con tamaño (inicio de sesión con Google/Apple) se quedan como ventanas: necesitan `opener`
      if (features) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: { parent: this.host ?? undefined, autoHideMenuBar: true },
        };
      }
      if (/^https?:|^about:blank$/.test(url)) this.openTab(ps, url);
      else if (/^(mailto|tel):/.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });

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
    const mod = process.platform === 'darwin' ? input.meta : input.control;
    if (!mod || input.alt) return false;
    const tab = this.activeTab(ps);
    switch (input.key.toLowerCase()) {
      case 't':
        this.openTab(ps, 'about:blank');
        this.chrome?.webContents.focus();
        this.chrome?.webContents.send('xpm-browser:focusUrl');
        return true;
      case 'w':
        if (tab) this.closeTab(ps, tab.id);
        return true;
      case 'r':
        if (input.shift) tab?.view.webContents.reloadIgnoringCache();
        else tab?.view.webContents.reload();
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
        { label: t.openLink, click: () => this.openTab(ps, params.linkURL) },
        { label: t.copyLink, click: () => clipboard.writeText(params.linkURL) },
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
    this.closeMenu();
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
    this.layout();
    return main;
  }

  private layout(): void {
    const host = this.host;
    if (!host || host.isDestroyed()) return;
    const [width, height] = host.getContentSize();
    this.chrome?.setBounds({ x: 0, y: 0, width, height });
    const bounds = {
      x: 0,
      y: CHROME_HEIGHT,
      width: Math.max(0, width - this.panelWidth),
      height: Math.max(0, height - CHROME_HEIGHT),
    };
    for (const ps of this.sessions.values()) for (const tab of ps.tabs) tab.view.setBounds(bounds);
    this.layoutPopup();
  }

  private applyVisibility(): void {
    for (const ps of this.sessions.values()) {
      const active = this.activeTab(ps);
      for (const tab of ps.tabs) tab.view.setVisible(this.shown && ps.id === this.currentId && tab === active);
    }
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
      })),
      url: url === 'about:blank' ? '' : url,
      loading: contents?.isLoading() ?? false,
      canGoBack: contents?.navigationHistory.canGoBack() ?? false,
      canGoForward: contents?.navigationHistory.canGoForward() ?? false,
      directory: {
        folders: data.folders.getAll().map((f) => ({ id: f.id, name: f.name, color: f.color })),
        profiles: profiles.map((p) => ({
          id: p.id,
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
      const entry = action === 'select' ? menu.entries.find((e) => e.id === payload) : undefined;
      this.closeMenu();
      entry?.run();
    });

    ipcMain.on('xpm-popup', (event, action: string) => {
      const popup = this.popup;
      if (!popup || event.sender !== popup.overlay.webContents) return;
      if (action === 'close') this.closePopup();
      else if (action === 'update') void this.updateExtension();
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
          if (ps && ps.tabs.some((t) => t.id === payload)) {
            this.closePopup();
            ps.activeTabId = payload;
            this.applyVisibility();
            this.pushState();
            this.activeTab(ps)?.view.webContents.focus();
          }
          break;
        case 'closeTab':
          if (ps) this.closeTab(ps, payload);
          break;
        case 'openLink':
          // Los enlaces del gestor se abren en una pestaña nueva del perfil que se está viendo
          if (ps && typeof payload === 'string' && /^https?:\/\//i.test(payload)) this.openTab(ps, payload);
          break;
        case 'newTab':
          if (ps) this.openTab(ps, 'about:blank');
          break;
        case 'navigate': {
          const url = urlFromInput(String(payload ?? ''));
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
          this.panelWidth = Math.max(0, Math.min(600, Number(payload) || 0));
          this.layout();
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
    if (ps.extension?.optionsUrl) {
      entries.push({ id: 'extension', label: t.extensionSettings, icon: 'tune', run: () => this.openOptionsPanel(ps) });
    }
    this.openMenu(entries);
  }

  /** Menú desplegable con el estilo de la app (los menús nativos del sistema no siguen el tema). */
  private openMenu(entries: MenuEntry[]): void {
    const host = this.host;
    if (!host) return;
    this.closeMenu();

    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'chrome', 'menuPreload.js'),
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    view.setBackgroundColor(THEME_BACKGROUND[this.theme()]);
    view.setBorderRadius(12);
    const [width] = host.getContentSize();
    view.setBounds({
      x: Math.max(0, width - MENU_WIDTH - 8),
      y: TOP_BAR_HEIGHT - 4,
      width: MENU_WIDTH,
      height: entries.length * MENU_ROW + MENU_PADDING,
    });
    host.contentView.addChildView(view);
    this.menu = { view, entries };

    view.webContents.on('did-finish-load', () => {
      view.webContents.send('xpm-menu:state', {
        theme: this.theme(),
        items: entries.map(({ id, label, icon }) => ({ id, label, icon })),
      });
      view.webContents.focus();
    });
    void view.webContents.loadFile(path.join(__dirname, 'chrome', 'menu.html'));
  }

  private closeMenu(): void {
    const menu = this.menu;
    if (!menu) return;
    this.menu = null;
    this.menuClosedAt = Date.now();
    try { this.host?.contentView.removeChildView(menu.view); } catch {}
    try { menu.view.webContents.close(); } catch {}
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
    const t = this.text();
    return ps.extension?.version ? t.extensionSettingsVersion(ps.extension.version) : t.extensionSettings;
  }

  private openOptionsPanel(ps: ProfileSession): void {
    const url = ps.extension?.optionsUrl;
    const host = this.host;
    if (!url || !host) return;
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
    host.contentView.addChildView(overlay);
    host.contentView.addChildView(content);

    const popup: Popup = { ps, overlay, content, title: this.popupTitle(ps), updating: false };
    this.popup = popup;

    for (const view of [overlay, content]) {
      view.webContents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape') {
          event.preventDefault();
          this.closePopup();
        }
      });
    }
    // Un enlace de la página de ajustes se abre como pestaña, no dentro del panel
    content.webContents.setWindowOpenHandler(({ url: target }) => {
      if (/^https?:/.test(target)) this.openTab(ps, target);
      return { action: 'deny' };
    });
    overlay.webContents.on('did-finish-load', () => this.pushPopupState());
    void overlay.webContents.loadFile(path.join(__dirname, 'chrome', 'popup.html'));
    void content.webContents.loadURL(url).catch(() => {});
    this.layoutPopup();
    content.webContents.focus();
  }

  private closePopup(): void {
    const popup = this.popup;
    if (!popup) return;
    this.popup = null;
    for (const view of [popup.overlay, popup.content]) {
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
    popup.content.setBounds({ x, y: y + POPUP_HEADER, width: panel.width, height: Math.max(0, panel.height - POPUP_HEADER) });
    this.pushPopupState();
  }

  private pushPopupState(): void {
    const popup = this.popup;
    if (!popup || !this.host || popup.overlay.webContents.isDestroyed()) return;
    const t = this.text();
    popup.overlay.webContents.send('xpm-popup:state', {
      theme: this.theme(),
      title: popup.title,
      updating: popup.updating,
      labels: { update: t.update, searching: t.searching, close: t.close },
    });
  }

  /** Busca una versión nueva de la extensión desde el propio panel de sus ajustes. */
  private async updateExtension(): Promise<void> {
    const popup = this.popup;
    if (!popup || popup.updating) return;
    const t = this.text();
    popup.updating = true;
    this.pushPopupState();

    const before = popup.ps.extension?.version;
    const { extension, version } = await updateControlPanelExtension(popup.ps.ses, popup.ps.extension);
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
