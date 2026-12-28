/**
 * PlatformAPI: contrato único entre la UI (renderer) y cada plataforma
 * (Electron en desktop, Capacitor en Android).
 *
 * La UI solo depende de esta interfaz. Cada plataforma la implementa y la
 * expone en `window.platformAPI`.
 */

import {
  BrowserProfile,
  AppSettings,
  ProcessInfo,
  ProfileFolder,
  BackupExportOptions,
  BackupInspection,
  BackupRestoreResult,
  PostDraft,
  PostDraftInput,
} from './index';
import type { SharedSet, SyncRemoteChanges, SyncSnapshot, SyncSnapshotOptions } from './sync';

export type PlatformId = 'darwin' | 'win32' | 'linux' | 'android';

/**
 * Qué puede hacer la plataforma actual. La UI oculta lo que no aplique.
 */
export interface PlatformCapabilities {
  /** El usuario configura el ejecutable del navegador (Chrome/Edge/Gecko). */
  browserPaths: boolean;
  /** El usuario elige el directorio donde se guardan los perfiles del navegador. */
  profilesDir: boolean;
  /** Se gestionan ventanas del navegador: enfocar, disposición en mosaico. */
  windowManagement: boolean;
  /** Se puede abrir un directorio del sistema de ficheros desde un perfil. */
  openDirectory: boolean;
  /** Las extensiones se configuran por perfil (si es false, son globales). */
  perProfileExtensions: boolean;
  /** La app puede arrancar sola al iniciar el sistema. */
  autoLaunchOnStartup: boolean;
  /** El navegador es una pantalla propia de la app a la que se puede volver (Android). */
  browserView: boolean;
  /** Se puede rellenar un hilo en el compositor de X (Post Helper). */
  postThread: boolean;
  /** Se puede citar un tweet rellenando el compositor de X (Post Helper). */
  postQuote: boolean;
  /** Se pueden adjuntar imágenes al primer post de Post Helper. */
  postImages: boolean;
  /** Se puede guardar en la cuenta la configuración de Control Panel for Twitter (todas las plataformas). */
  controlPanelConfig: boolean;
  /** Desktop: hay un navegador integrado en la app (Chromium) que se puede elegir como motor. */
  embeddedBrowser?: boolean;
}

/** Imagen adjunta de Post Helper: el contenido va en base64 para poder cruzar el IPC. */
export interface PostImage {
  name: string;
  mime: string;
  data: string;
}

export interface PasswordSummary {
  id: string;
  name: string;
  profileIds: string[];
  createdAt: number;
  updatedAt?: number;
}

export interface MailSummary {
  id: string;
  email: string;
  profileIds: string[];
  createdAt: number;
  updatedAt?: number;
}

export interface PlatformAPI {
  platform: PlatformId;
  capabilities: PlatformCapabilities;

  profiles: {
    getAll: () => Promise<BrowserProfile[]>;
    create: (
      name: string,
      color?: string,
      icon?: string,
      xAccount?: string,
      folderId?: string,
      directoryPath?: string
    ) => Promise<BrowserProfile>;
    update: (profileId: string, updates: Partial<BrowserProfile>) => Promise<BrowserProfile | null>;
    delete: (profileId: string) => Promise<boolean>;
    saveOrder: (profileIds: string[]) => Promise<boolean>;
  };

  launcher: {
    launch: (profileId: string, url?: string) => Promise<ProcessInfo | null>;
    close: (profileId: string) => Promise<boolean>;
    closeAll: () => Promise<number>;
    focusWindow: (profileId: string) => Promise<boolean>;
    getActive: () => Promise<string[]>;
    isActive: (profileId: string) => Promise<boolean>;
    autoLogin: (profileId: string) => Promise<boolean>;
    isLoggedIn: (profileId: string) => Promise<boolean>;
    isOnHomeUrl: (profileId: string) => Promise<boolean>;
    fillPinRecovery: (profileId: string) => Promise<boolean>;
    openChat: (profileId: string) => Promise<boolean>;
    openUrl: (profileId: string, url: string) => Promise<boolean>;
    openThread: (profileId: string, texts: string[], images?: PostImage[]) => Promise<boolean>;
    openQuote: (profileId: string, tweetId: string, text: string, images?: PostImage[]) => Promise<boolean>;
    openReply: (profileId: string, tweetId: string, text: string, images?: PostImage[]) => Promise<boolean>;
  };

  folders: {
    getAll: () => Promise<ProfileFolder[]>;
    create: (name: string, color: string, icon: string) => Promise<ProfileFolder>;
    update: (folderId: string, updates: Partial<ProfileFolder>) => Promise<ProfileFolder>;
    delete: (folderId: string) => Promise<boolean>;
    saveOrder: (folderIds: string[]) => Promise<boolean>;
  };

  settings: {
    get: () => Promise<AppSettings>;
    update: (updates: Partial<AppSettings>) => Promise<AppSettings>;
  };

  system: {
    getInfo: () => Promise<any>;
    clearAllData: () => Promise<boolean>;
    /**
     * Solo Android: descarga el APK y lo instala sobre la app actual. `onProgress` recibe 0-100.
     * Se rechaza con `needs-permission` si hay que permitir antes "instalar apps desconocidas".
     */
    installUpdate?: (url: string, onProgress?: (percent: number) => void) => Promise<void>;
    selectFile: () => Promise<string>;
    selectDirectory: () => Promise<string>;
    /** Desktop: abre la carpeta donde el navegador integrado guarda los datos de los perfiles. */
    openEmbeddedDataDir?: () => Promise<boolean>;
    /** Desktop: actualización automática (solo activa en Windows con la versión instalada con Setup). */
    autoUpdate?: {
      getState: () => Promise<AutoUpdateState>;
      check: () => Promise<AutoUpdateState>;
      /** Reinicia la app para instalar la actualización ya descargada. */
      install: () => Promise<void>;
      /** Avisa de cada cambio de estado. Devuelve la función para dejar de escuchar. */
      onState: (callback: (state: AutoUpdateState) => void) => () => void;
    };
  };

  dialog: {
    openFile: (options?: { filters?: Array<{ name: string; extensions: string[] }> }) => Promise<string[]>;
    fileToDataUrl: (filePath: string) => Promise<string>;
    /** Guarda un texto como fichero donde elija el usuario. `false` si cancela. Si falta, la UI usa una descarga web. */
    saveTextFile?: (fileName: string, text: string) => Promise<boolean>;
  };

  backup: {
    export: () => Promise<boolean>;
    exportSelected: (
      profileIds: string[],
      options?: Omit<BackupExportOptions, 'profileIds'>
    ) => Promise<boolean>;
    /** Si el usuario cancela, la promesa se rechaza (igual que selectFile/selectDirectory). */
    import: () => Promise<{ filePath: string; inspection: BackupInspection }>;
    restore: (filePath: string, options?: { targetFolderId?: string | null }) => Promise<BackupRestoreResult>;
  };

  icons: {
    backup: (filePath: string) => Promise<string>;
    deleteAll: () => Promise<boolean>;
  };

  shell: {
    openExternal: (url: string) => Promise<boolean>;
    openPath: (filePath: string) => Promise<boolean>;
  };

  /** Borradores del Post Helper (solo texto; se sincronizan con la cuenta) */
  drafts: {
    getAll: () => Promise<PostDraft[]>;
    save: (input: PostDraftInput) => Promise<PostDraft>;
    delete: (id: string) => Promise<boolean>;
  };

  /** Acceso de bajo nivel a los datos locales para el motor de sincronización con la nube. */
  sync: {
    getSnapshot: (options?: SyncSnapshotOptions) => Promise<SyncSnapshot>;
    applyRemote: (changes: SyncRemoteChanges) => Promise<void>;
    applyShared: (shared: SharedSet) => Promise<void>;
    readImage: (path: string) => Promise<Uint8Array | null>;
    saveImage: (fileName: string, data: Uint8Array) => Promise<string>;
  };

  /**
   * Almacén de secretos de este dispositivo (la clave de cifrado de la cuenta). En desktop va cifrado con el
   * llavero del sistema; en Android, en el almacenamiento privado de la app.
   */
  secureStore: {
    get: (key: string) => Promise<string | null>;
    /** `false` si esta plataforma no tiene dónde guardarlo de forma segura */
    set: (key: string, value: string) => Promise<boolean>;
    remove: (key: string) => Promise<void>;
  };

  /**
   * Inicio de sesión con un proveedor OAuth (Google) en el navegador del sistema. Google no permite
   * iniciar sesión dentro de un webview, así que cada plataforma abre el navegador y recoge el retorno.
   */
  auth: {
    /** Prepara la recepción del retorno y devuelve la URL a la que debe volver el proveedor. */
    begin: () => Promise<{ redirectTo: string }>;
    /** Abre `authUrl` en el navegador y espera a la URL de retorno completa (con `code` o `error`). */
    complete: (authUrl: string) => Promise<string>;
  };

  passwords: {
    getAll: () => Promise<PasswordSummary[]>;
    create: (name: string, value: string, profileIds: string[]) => Promise<any>;
    update: (id: string, updates: { name?: string; value?: string; profileIds?: string[] }) => Promise<any>;
    delete: (id: string) => Promise<boolean>;
    getDecryptedForProfile: (profileId: string) => Promise<string | null>;
    getDecryptedById: (id: string) => Promise<string | null>;
  };

  mails: {
    getAll: () => Promise<MailSummary[]>;
    create: (email: string, profileIds: string[]) => Promise<any>;
    update: (id: string, updates: { email?: string; profileIds?: string[] }) => Promise<any>;
    delete: (id: string) => Promise<boolean>;
  };
}


/** Estado de la actualización automática. `enabled: false` si esta instalación no se actualiza sola. */
export interface AutoUpdateState {
  enabled: boolean;
  phase: 'idle' | 'checking' | 'downloading' | 'ready' | 'none' | 'error';
  /** Versión nueva encontrada */
  version?: string;
  /** Progreso de la descarga, 0-100 */
  percent?: number;
  error?: string;
}
