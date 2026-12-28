/**
 * Types compartidos entre main y renderer
 */

/** De quién viene un perfil compartido y hasta cuándo es válido. */
export interface SharedFrom {
  shareId: string;
  ownerId: string;
  /** Nombre o correo del dueño, para mostrarlo */
  ownerLabel: string;
  /** Caducidad (ms desde epoch). `null` = sin caducidad */
  expiresAt: number | null;
}

export interface PasswordEntry {
  id: string;
  name: string;
  encryptedValue: string; // "iv_hex:data_hex"
  profileIds: string[];
  createdAt: number;
  updatedAt?: number;
  /** Compartida por otra persona: solo sirve para el auto-login de su perfil. No se sincroniza ni se exporta. */
  sharedFrom?: { shareId: string };
}

export interface MailEntry {
  id: string;
  email: string;
  profileIds: string[];
  createdAt: number;
  updatedAt?: number;
  /** Compartido por otra persona. No se sincroniza ni se exporta. */
  sharedFrom?: { shareId: string };
}

/** Borrador del Post Helper: el texto y cómo se dividía en posts. No incluye imágenes adjuntas. */
export interface PostDraft {
  id: string;
  title: string;
  body: string;
  separator?: string;
  marker?: string;
  postLimit?: number;
  /** Perfil con el que se iba a publicar */
  profileId?: string;
  createdAt: number;
  updatedAt: number;
}

/** Lo que se guarda desde la UI. Sin `id` se crea un borrador nuevo; con `id` se actualiza ese. */
export type PostDraftInput = Omit<PostDraft, 'id' | 'createdAt' | 'updatedAt' | 'title'> & {
  id?: string;
  title?: string;
};

export interface FCLink {
  text: string;
  url: string;
}

export interface FCCharacterInfo {
  ig?: string[];
  x?: string[];
  tiktok?: string[];
  sc?: FCLink[];
}

/** Etiqueta de un perfil o una carpeta: lo inactivo se oculta por defecto de la barra lateral y de la vista de carpetas */
export type ProfileLabel = 'active' | 'inactive';

export interface ProfileFolder {
  id: string;
  name: string;
  color: string; // Hex color
  icon: string; // Unicode icon
  createdAt: number;
  order: number; // For sorting
  /** Una carpeta oculta esconde también los perfiles que contiene. Sin etiqueta = activa */
  label?: ProfileLabel;
}

export interface BrowserProfile {
  id: string;
  name: string;
  color: string; // Hex color
  icon: string; // Unicode icon or custom identifier
  imagePath?: string; // Optional: path to custom image/thumbnail
  dataDir: string; // Full path to browser profile directory
  xAccount?: string; // Optional: associated X account
  folderId?: string; // Optional: parent folder ID
  createdAt: number;
  lastAccessed?: number;
  isActive?: boolean;
  orderIndex?: number; // For sorting profiles
  starred?: boolean; // Starred/favourited profile
  label?: ProfileLabel; // Active (default) / inactive
  locked?: boolean; // Locked: hide edit/delete options. undefined or true = locked (default)
  fcInfo?: FCCharacterInfo; // Fan Character info
  directoryPath?: string;  // Optional: filesystem path to open in Finder/Explorer
  hasPassword?: boolean; // True if a password entry is linked to this profile
  hasMail?: boolean;     // True if a mail entry is linked to this profile (runtime-derived)
  xLoggedIn?: boolean;   // Cached X.com login status (updated on launch and after auto-login)
  xLoginCheckedAt?: number; // Timestamp of last login check
  notificationCount?: number; // Notificaciones pendientes de X en este perfil (el número del título de la pestaña)
  notificationsAt?: number; // Cuándo se vio ese número (en este dispositivo o en otro de la cuenta)
  autoLoginClickedAt?: number; // Timestamp the auto-login button was last clicked; suppresses the button for 20 days
  mailEmail?: string;    // The associated email address (runtime-derived)
  pinPasswordId?: string; // Optional: id of a Password Manager entry used as this profile's PIN (recovery) code
  installedExtensions?: {
    ublockOriginLite?: boolean;
    twitterControl?: boolean;
    youtubeControl?: boolean;
  };
  extensionsPromptShown?: boolean; // Flag: have we already shown the extension setup prompt?
  /** Perfil que otra persona ha compartido contigo: solo lectura, caduca y no se sincroniza como tuyo */
  sharedFrom?: SharedFrom;
}

export type BrowserEngine = 'chromium' | 'gecko';

export type ThemePreference = 'system' | 'light' | 'dark' | 'dim';

/** Elemento de la barra lateral que abre una dirección web. Los añade cada usuario. */
export interface SidebarLink {
  /** Identificador estable. Es también la clave del elemento en el orden de la barra lateral */
  id: string;
  label: string;
  /** Solo http o https */
  url: string;
  visible: boolean;
}

/** Configuración exportada de Control Panel for Twitter, tal cual la cargó el usuario */
export interface ControlPanelConfig {
  fileName: string;
  /** Mapa plano de opciones de la extensión (lo que guarda en `storage.local`) */
  config: Record<string, unknown>;
}

export interface AppSettings {
  browserEngine: BrowserEngine;
  /** Desktop: navegador integrado en la app (Chromium, como GeckoView en Android) o externo instalado. Por defecto, externo. */
  browserMode?: 'external' | 'embedded';
  chromePath: string;
  edgePath?: string;
  geckoPath?: string; // Firefox, Zen Browser, LibreWolf, etc.
  profilesDir: string;
  windowLayout?: 'floating' | 'tiled';
  autoLaunchOnStartup?: boolean;
  backupIcons?: boolean;
  theme?: ThemePreference; // default 'dim'
  platformPreferences?: {
    language?: 'en' | 'es'; // UI language (default 'en')
    enableFocusWindows?: boolean; // Enable/disable focus window feature
    developerMode?: boolean; // Show developer options (focus method selector)
    focusMethodWindows?: 'auto' | 'winapi' | 'cdp'; // Windows: which method to use
    extensionsConfig?: {
      ublockOriginLite?: boolean;
      twitterControl?: boolean;
      youtubeControl?: boolean;
    };
    /** Navegador integrado: qué Control Panel for Twitter se carga (por defecto, el oficial) */
    twitterExtensionSource?: 'official' | 'fork';
    showPasswordManager?: boolean; // Show Password Manager in sidebar
    showMailManager?: boolean; // Show Mail Manager in sidebar
    showSharedAccounts?: boolean; // Show Shared Accounts in sidebar (default true)
    showExternalLinks?: boolean; // Show External Links in sidebar (default true)
    showCharacterHub?: boolean; // Show Character Hub in sidebar
    sidebarLinks?: SidebarLink[]; // Enlaces de la barra lateral que ha añadido el usuario (por defecto, ninguno)
    showDashboard?: boolean; // Show Dashboard button in sidebar (default true)
    showPostHelper?: boolean; // Show Post Helper in sidebar (default true)
    sidebarOrder?: string[]; // Order of the sidebar items (see ui/src/sidebarLayout.ts)
    labelFilters?: Record<string, ProfileLabel[]>; // Etiquetas visibles por carpeta/vista (sin entrada: solo activas)
    controlPanelConfig?: ControlPanelConfig; // Configuración de Control Panel for Twitter (se sincroniza con la cuenta)
    youtubeConfig?: ControlPanelConfig; // Configuración de la extensión de YouTube (se sincroniza con la cuenta)
  };
}

export interface ProcessInfo {
  profileId: string;
  pid: number;
  windowHandle?: number; // Windows HWND or other platform window identifier
  startTime: number;
}

export interface IpcRequest {
  type: string;
  payload?: any;
}

export interface IpcResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface BackupExportOptions {
  profileIds?: string[]; // Undefined = export all
  includePasswords?: boolean;
  includeMails?: boolean;
  includeCharacterHub?: boolean;
}

export interface BackupInspection {
  type: 'full' | 'partial';
  exportedAt?: string;
  profiles: Array<{ id: string; name: string; folderId?: string }>;
  folders: ProfileFolder[];
  passwordCount: number;
  mailCount: number;
}

export interface BackupRestoreResult {
  profilesAdded: number;
  profilesSkipped: number;
  foldersAdded: number;
  passwordsAdded: number;
  passwordsSkipped: number;
  mailsAdded: number;
  mailsSkipped: number;
}
